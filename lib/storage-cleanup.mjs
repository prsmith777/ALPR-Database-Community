import { createHash, randomBytes } from "node:crypto";
import { lstat, realpath, unlink } from "node:fs/promises";
import path from "node:path";

import { isPathInside, resolveStoragePath } from "./storage-path.mjs";
import { normalizeStorageRelativePath } from "./storage-reconciliation.mjs";
import {
  STORAGE_CLEANUP_LOCK_NAME,
  unlockAndReleaseStorageCleanupClient,
} from "./storage-maintenance-lock.mjs";

export const STORAGE_CLEANUP_CONFIRMATION = "DELETE DERIVED ORPHANS";
export const STORAGE_CLEANUP_TOKEN_TTL_SECONDS = 900;
export const STORAGE_CLEANUP_JOB = "storage-cleanup";
export { STORAGE_CLEANUP_LOCK_NAME };

const REFERENCE_CHECK_SQL = `
  SELECT EXISTS (
    SELECT 1 FROM public.plate_reads WHERE REPLACE(image_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.plate_reads WHERE REPLACE(thumbnail_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.plate_reads WHERE REPLACE(vehicle_image_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.vehicle_overview_candidates WHERE REPLACE(frame_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.vehicle_image_assets WHERE REPLACE(storage_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.vehicle_image_derivatives WHERE REPLACE(storage_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.camera_input_passages WHERE REPLACE(scene_image_path, E'\\\\', '/') = $1
    UNION ALL
    SELECT 1 FROM public.camera_input_passages WHERE REPLACE(scene_thumbnail_path, E'\\\\', '/') = $1
  ) AS referenced`;

async function getDefaultPool() {
  return (await import("./db.js")).getPool();
}

function tokenHash(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

function actorId(actor) {
  const value = Number(actor?.id);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function safeError(error) {
  return String(error?.message || error || "Storage cleanup failed").slice(0, 2000);
}

async function acquireTransactionCleanupLock(client) {
  const result = await client.query(
    "SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked",
    [STORAGE_CLEANUP_LOCK_NAME]
  );
  if (!result.rows?.[0]?.locked) throw new Error("Another storage cleanup operation is already running");
}

function normalizeDerivedCandidate(item = {}) {
  const relativePath = normalizeStorageRelativePath(item.relative_path ?? item.relativePath);
  if (!relativePath.startsWith("derived/")) throw new Error("Only derived-file orphans can be cleaned up manually");
  const sizeBytes = Number(item.size_bytes ?? item.observed_size_bytes ?? item.observedSizeBytes);
  const modifiedAt = new Date(item.modified_at ?? item.observed_modified_at ?? item.observedModifiedAt);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || Number.isNaN(modifiedAt.getTime())) {
    throw new Error("Cleanup candidate metadata is invalid");
  }
  return { relativePath, sizeBytes, modifiedAt: modifiedAt.toISOString() };
}

async function withTransaction(pool, operation) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = await operation(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

// A completed scan is immutable. Pin its id, final finding id and age cutoff
// in the preview. Only aggregate counts cross the request boundary.
export async function createStorageCleanupPreview({
  pool, actor = null, now = new Date(), graceSeconds = 604_800,
  tokenFactory = () => randomBytes(32).toString("hex"),
} = {}) {
  const database = pool || await getDefaultPool();
  const current = new Date(now);
  const grace = Math.max(86_400, Number(graceSeconds) || 604_800);
  const cutoff = new Date(current.getTime() - grace * 1000);
  return withTransaction(database, async client => {
    const { rows: [summary] } = await client.query(
      `WITH scan AS (SELECT * FROM public.storage_reconciliation_runs ORDER BY id DESC LIMIT 1)
       SELECT scan.id, COUNT(item.id) AS files, COALESCE(SUM(item.size_bytes),0) AS bytes,
              COALESCE(MAX(item.id),0) AS last_id
       FROM scan LEFT JOIN public.storage_reconciliation_items item ON item.run_id = scan.id
         AND item.finding_type = 'orphan-file' AND item.relative_path LIKE 'derived/%'
         AND item.modified_at < scan.scan_started_at AND item.modified_at <= $1
       WHERE scan.status = 'completed' AND scan.error_count = 0 AND scan.completed_at IS NOT NULL
       GROUP BY scan.id`, [cutoff]);
    if (!summary) throw new Error("Wait for the latest storage scan to finish without errors, then run the preview again.");
    const candidateCount = Number(summary.files);
    const candidateBytes = Number(summary.bytes);
    const configuration = { categories: ["derived"], graceSeconds: grace, cutoff, lastId: summary.last_id };
    const { rows: [run] } = await client.query(
      `INSERT INTO public.maintenance_runs (
         job_name, trigger_type, mode, status, actor_user_id, source_reconciliation_run_id,
         candidate_count, candidate_bytes, configuration, result
       ) VALUES ($1, 'manual', 'preview', 'previewed', $2, $3, $4, $5, $6,
         '{"destructive":false,"sourceReconciliationRequired":true}') RETURNING id`,
      [STORAGE_CLEANUP_JOB, actorId(actor), summary.id, candidateCount, candidateBytes, configuration]);
    const runId = Number(run.id);
    const previewToken = tokenFactory();
    const expiresAt = new Date(current.getTime() + STORAGE_CLEANUP_TOKEN_TTL_SECONDS * 1000);
    await client.query(
      `INSERT INTO public.maintenance_cleanup_tokens (token_hash, preview_run_id, confirmation_phrase, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash(previewToken), runId, STORAGE_CLEANUP_CONFIRMATION, expiresAt]);
    await client.query(
      `INSERT INTO public.audit_events (actor_user_id, source, event_type, resource_type, resource_id, outcome, metadata)
       VALUES ($1, 'browser', 'maintenance.storage_cleanup_previewed', 'maintenance-run', $2, 'succeeded', $3)`,
      [actorId(actor), String(runId), { candidateCount, candidateBytes, categories: ["derived"] }]);
    return {
      runId, scanId: Number(summary.id), previewToken, confirmationPhrase: STORAGE_CLEANUP_CONFIRMATION,
      expiresAt: expiresAt.toISOString(), candidateCount, candidateBytes, categories: ["derived"], destructive: false,
    };
  });
}

async function claimCleanupExecution({ pool, previewToken, confirmation, actor, now }) {
  if (confirmation !== STORAGE_CLEANUP_CONFIRMATION) throw new Error("Type " + STORAGE_CLEANUP_CONFIRMATION + " to confirm cleanup");
  return withTransaction(pool, async client => {
    const { rows: [token] } = await client.query(
      `SELECT token.preview_run_id, token.confirmation_phrase, token.expires_at,
              preview.candidate_count, preview.candidate_bytes, preview.configuration,
              preview.source_reconciliation_run_id AS scan_id
       FROM public.maintenance_cleanup_tokens token
       JOIN public.maintenance_runs preview ON preview.id = token.preview_run_id
       WHERE token.token_hash = $1 AND token.consumed_at IS NULL
         AND preview.actor_user_id IS NOT DISTINCT FROM $2::bigint
         AND preview.mode = 'preview' AND preview.job_name = 'storage-cleanup'
       FOR UPDATE OF token`, [tokenHash(previewToken), actorId(actor)]);
    if (!token) throw new Error("Cleanup preview token is invalid or has already been used");
    if (new Date(token.expires_at) <= new Date(now)) throw new Error("Cleanup preview token has expired");
    if (token.confirmation_phrase !== confirmation || !token.scan_id || !token.configuration?.cutoff ||
        !(Number(token.candidate_count) > 0)) throw new Error("Create a new preview with eligible files.");
    const policy = await client.query("SELECT orphan_grace_seconds FROM public.storage_maintenance_config WHERE singleton = TRUE FOR SHARE");
    if (Number(policy.rows[0]?.orphan_grace_seconds) > token.configuration.graceSeconds) {
      throw new Error("Create a new preview with eligible files.");
    }
    await acquireTransactionCleanupLock(client);
    await client.query("SELECT pg_advisory_xact_lock(hashtext('alpr_storage_scan_start'))");
    const { rows: [job] } = await client.query(
      `INSERT INTO public.maintenance_runs (
         job_name, trigger_type, mode, status, actor_user_id, preview_run_id, source_reconciliation_run_id,
         candidate_count, candidate_bytes, configuration
       ) SELECT $1::varchar, 'manual', 'execute', 'queued', $2, $3, $4::bigint, $5, $6, $7
       WHERE $4 = (SELECT id FROM public.storage_reconciliation_runs ORDER BY id DESC LIMIT 1)
       AND EXISTS (SELECT 1 FROM public.storage_reconciliation_runs WHERE id = $4
          AND status = 'completed' AND error_count = 0 AND completed_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.maintenance_runs WHERE job_name = $1 AND mode = 'execute'
          AND (status IN ('queued','running') OR source_reconciliation_run_id = $4))
       RETURNING id`,
      [STORAGE_CLEANUP_JOB, actorId(actor), token.preview_run_id, token.scan_id,
        token.candidate_count, token.candidate_bytes, { ...token.configuration, background: true, automatic: false }]);
    if (!job) throw new Error("A cleanup is already active or the scan has changed. Refresh and use a fresh scan.");
    await client.query("UPDATE public.maintenance_cleanup_tokens SET consumed_at = CURRENT_TIMESTAMP WHERE token_hash = $1", [tokenHash(previewToken)]);
    await client.query(
      `INSERT INTO public.audit_events (actor_user_id, source, event_type, resource_type, resource_id, outcome, metadata)
       VALUES ($1, 'browser', 'maintenance.storage_cleanup_started', 'maintenance-run', $2, 'succeeded', $3)`,
      [actorId(actor), String(job.id), { previewRunId: token.preview_run_id, candidateCount: token.candidate_count, automatic: false }]);
    return { runId: Number(job.id), status: "queued" };
  });
}

async function assertNoSymlinkComponents({ storagePath, relativePath, fileLstat }) {
  const root = path.resolve(storagePath);
  const rootInfo = await fileLstat(root);
  if (rootInfo?.isSymbolicLink?.()) throw new Error("Storage root cannot be a symbolic link");
  let current = root;
  for (const segment of relativePath.split("/")) {
    current = path.join(current, segment);
    const info = await fileLstat(current);
    if (info?.isSymbolicLink?.()) throw new Error("Cleanup paths cannot contain symbolic links");
  }
}

export async function validateAndDeleteCleanupCandidate({
  query,
  storagePath,
  item,
  fileLstat = lstat,
  resolveRealPath = realpath,
  removeFile = unlink,
} = {}) {
  const candidate = normalizeDerivedCandidate(item);
  const fullPath = resolveStoragePath(storagePath, candidate.relativePath, ["derived"]);
  const derivedRoot = path.join(storagePath, "derived");
  let before;
  try {
    await assertNoSymlinkComponents({ storagePath, relativePath: candidate.relativePath, fileLstat });
    before = await fileLstat(fullPath);
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "skipped-missing", reclaimedBytes: 0 };
    throw error;
  }
  if (!before?.isFile?.() || before?.isSymbolicLink?.()) return { status: "skipped-unsafe", reclaimedBytes: 0 };
  if (Number(before.nlink || 1) !== 1) return { status: "skipped-unsafe", reclaimedBytes: 0 };
  if (Number(before.size) !== candidate.sizeBytes || new Date(before.mtime).getTime() !== new Date(candidate.modifiedAt).getTime()) {
    return { status: "skipped-changed", reclaimedBytes: 0 };
  }
  const [realRoot, realCandidate] = await Promise.all([resolveRealPath(derivedRoot), resolveRealPath(fullPath)]);
  if (!isPathInside(realRoot, realCandidate)) return { status: "skipped-unsafe", reclaimedBytes: 0 };
  const reference = await query(REFERENCE_CHECK_SQL, [candidate.relativePath]);
  if (Boolean(reference.rows?.[0]?.referenced)) return { status: "skipped-referenced", reclaimedBytes: 0 };
  const finalCheck = await fileLstat(fullPath);
  if (
    !finalCheck?.isFile?.() || finalCheck?.isSymbolicLink?.() ||
    Number(finalCheck.nlink || 1) !== 1 ||
    Number(finalCheck.size) !== candidate.sizeBytes ||
    new Date(finalCheck.mtime).getTime() !== new Date(candidate.modifiedAt).getTime() ||
    (before.dev != null && finalCheck.dev != null && before.dev !== finalCheck.dev) ||
    (before.ino != null && finalCheck.ino != null && before.ino !== finalCheck.ino)
  ) {
    return { status: "skipped-changed", reclaimedBytes: 0 };
  }
  await removeFile(fullPath);
  return { status: "deleted", reclaimedBytes: candidate.sizeBytes };
}

export async function processCleanupCandidateTransaction({
  client,
  runId,
  item,
  storagePath,
  completedAt = () => new Date(),
  deleteCandidate = validateAndDeleteCleanupCandidate,
  lockTimeoutMs = null,
  statementTimeoutMs = null,
} = {}) {
  if (!client || typeof client.query !== "function") throw new Error("Cleanup candidate processing requires a database client");
  const applyTimeouts = async () => {
    if (!Number.isFinite(lockTimeoutMs) && !Number.isFinite(statementTimeoutMs)) return;
    const lockBudget = Math.max(1, Math.floor(Number(lockTimeoutMs) || 1));
    const statementBudget = Math.max(lockBudget, Math.floor(Number(statementTimeoutMs) || lockBudget));
    await client.query(
      "SELECT set_config('lock_timeout', $1, TRUE), set_config('statement_timeout', $2, TRUE)",
      [`${lockBudget}ms`, `${statementBudget}ms`]
    );
  };
  let outcome = null;
  try {
    await client.query("BEGIN");
    await applyTimeouts();
    await client.query(
      "LOCK TABLE public.plate_reads, public.vehicle_image_assets, public.vehicle_image_derivatives, public.vehicle_overview_candidates, public.camera_input_passages IN SHARE MODE"
    );
    outcome = await deleteCandidate({
      query: (text, values) => client.query(text, values),
      storagePath,
      item,
    });
    await client.query(
      `UPDATE public.maintenance_cleanup_items SET
         status = $3, reclaimed_bytes = $4, error = $5, completed_at = $6
       WHERE run_id = $1 AND id = $2`,
      [runId, item.id, outcome.status, outcome.reclaimedBytes || 0, outcome.error || null, completedAt()]
    );
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    const reconciliationRequired = outcome?.status === "deleted";
    const message = reconciliationRequired
      ? `Post-unlink bookkeeping failed; reconciliation is required: ${safeError(error)}`
      : safeError(error);
    try {
      await client.query("BEGIN");
      await applyTimeouts();
      await client.query(
        `UPDATE public.maintenance_cleanup_items SET
           status = 'failed', reclaimed_bytes = $3, error = $4, completed_at = $5
         WHERE run_id = $1 AND id = $2`,
        [runId, item.id, reconciliationRequired ? Number(item.observed_size_bytes || 0) : 0, message, completedAt()]
      );
      await client.query("COMMIT");
    } catch (bookkeepingError) {
      try { await client.query("ROLLBACK"); } catch {}
      const combined = new Error(`${message}; failure status could not be persisted: ${safeError(bookkeepingError)}`);
      combined.cause = error;
      throw combined;
    }
    return {
      status: "failed",
      reclaimedBytes: reconciliationRequired ? Number(item.observed_size_bytes || 0) : 0,
      error: message,
      reconciliationRequired,
    };
  }
}

export async function queueStorageCleanup({ pool, previewToken, confirmation, actor, now = new Date() }) {
  return claimCleanupExecution({ pool: pool || await getDefaultPool(), previewToken, confirmation, actor, now });
}

const ACTIVE_MANUAL = `job_name = 'storage-cleanup' AND mode = 'execute' AND trigger_type = 'manual'
  AND status IN ('queued','running') AND configuration @> '{"background":true}'`;

export async function cancelStorageCleanup({ pool, runId, actor }) {
  const database = pool || await getDefaultPool();
  return withTransaction(database, async client => {
    const updated = await client.query(
      `UPDATE public.maintenance_runs SET configuration = configuration || '{"cancelRequested":true}'::jsonb
       WHERE id = $1 AND ${ACTIVE_MANUAL} RETURNING id`, [runId]);
    if (!updated.rowCount) throw new Error("This cleanup is no longer active. Refresh to see its result.");
    await client.query(
      `INSERT INTO public.audit_events (actor_user_id, source, event_type, resource_type, resource_id, outcome)
       VALUES ($1,'browser','maintenance.storage_cleanup_cancel_requested','maintenance-run',$2,'succeeded')`,
      [actorId(actor), String(runId)]);
    return { status: "stopping" };
  });
}

export async function requestStorageScan({ pool, actor }) {
  return withTransaction(pool || await getDefaultPool(), async client => {
    const result = await client.query(
      `UPDATE public.maintenance_job_state SET next_run_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE job_name = 'storage-reconciliation' AND mode = 'dry-run' AND enabled
       AND NOT EXISTS (SELECT 1 FROM public.storage_reconciliation_runs WHERE status='running')
       AND NOT EXISTS (SELECT 1 FROM public.maintenance_runs WHERE ${ACTIVE_MANUAL}) RETURNING job_name`);
    if (!result.rowCount) throw new Error("A scan or cleanup is active, or the storage scanner is disabled.");
    await client.query(`INSERT INTO public.audit_events (actor_user_id,source,event_type,resource_type,outcome)
      VALUES ($1,'browser','maintenance.storage_scan_requested','storage','succeeded')`, [actorId(actor)]);
    return { status: "requested" };
  });
}

// Read only the next page of a closed, immutable inventory. A new scan cannot
// add files to an approved job. The cursor advances only after a durable outcome.
const PAGE_SQL = `
  SELECT item.id AS finding_id, item.relative_path, item.size_bytes, item.modified_at
  FROM public.storage_reconciliation_items item
  JOIN public.storage_reconciliation_runs scan ON scan.id = item.run_id
  WHERE item.run_id = $1 AND scan.status = 'completed' AND scan.error_count = 0
    AND item.finding_type = 'orphan-file' AND item.relative_path LIKE 'derived/%'
    AND item.modified_at < scan.scan_started_at AND item.modified_at <= $2
    AND item.id > $3 AND item.id <= $4
  ORDER BY item.id LIMIT $5`;

async function finishPage(client, run, progress, failure, now) {
  await client.query("BEGIN");
  const { rows: [current] } = await client.query(
    "SELECT configuration FROM public.maintenance_runs WHERE id = $1 FOR UPDATE", [run.id]);
  const done = progress.processed === Number(run.candidate_count);
  const status = failure ? "failed" : done ? "completed" : current.configuration.cancelRequested ? "cancelled" : "queued";
  const terminal = status !== "queued";
  const result = { ...progress, reconciliationRequired: Boolean(failure) };
  await client.query(
    `UPDATE public.maintenance_runs SET status=$2, completed_at=$3, duration_ms=$4,
       reclaimed_bytes=$5, failure_count=$6, last_error=$7, result=$8, updated_at=CURRENT_TIMESTAMP
     WHERE id=$1`,
    [run.id, status, terminal ? now : null, Math.max(0, now - new Date(run.started_at)),
      progress.reclaimedBytes, failure ? 1 : 0, failure || null, result]);
  if (terminal) {
    await client.query(
      `INSERT INTO public.audit_events (actor_user_id, source, event_type, resource_type, resource_id, outcome, reason, metadata)
       VALUES ($1,'system','maintenance.storage_cleanup_executed','maintenance-run',$2,$3,$4,$5)`,
      [run.actor_user_id, String(run.id), failure ? "failed" : "succeeded", failure || null, { ...result, status }]);
    await client.query(`UPDATE public.maintenance_job_state SET next_run_at=CURRENT_TIMESTAMP
      WHERE job_name='storage-reconciliation' AND mode='dry-run'`);
  }
  await client.query("COMMIT");
  return { ...result, runId: Number(run.id), status, failureCount: failure ? 1 : 0 };
}

export async function runManualCleanupBatch({
  pool, storagePath, now = () => new Date(), batchSize = 100,
  deleteCandidate = validateAndDeleteCleanupCandidate, runId = null,
} = {}) {
  if (!storagePath) throw new Error("Storage cleanup requires a storage path");
  const database = pool || await getDefaultPool();
  const client = await database.connect();
  let locked = false;
  let run;
  let progress;
  try {
    const pending = await client.query(`SELECT id FROM public.maintenance_runs WHERE ${ACTIVE_MANUAL}
      AND status='queued' AND ($1::bigint IS NULL OR id=$1) ORDER BY id LIMIT 1`, [runId]);
    if (!pending.rowCount) return { status: "idle" };
    const lock = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [STORAGE_CLEANUP_LOCK_NAME]);
    locked = Boolean(lock.rows[0].locked);
    if (!locked) return { status: "busy" };
    const claim = await client.query(`UPDATE public.maintenance_runs SET status='running',
      started_at=COALESCE(started_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP
      WHERE id=$1 AND status='queued' RETURNING *`, [pending.rows[0].id]);
    run = claim.rows[0];
    if (!run) return { status: "busy" };
    progress = { processed: 0, cursor: "0", reclaimedBytes: 0, counts: {}, ...run.result };
    if (!run.configuration.cancelRequested) {
      const limit = Math.min(100, Math.max(1, Number.parseInt(batchSize, 10) || 100));
      const page = await client.query(PAGE_SQL, [run.source_reconciliation_run_id, run.configuration.cutoff,
        progress.cursor, run.configuration.lastId, limit]);
      if (!page.rowCount || progress.processed + page.rowCount > Number(run.candidate_count)) {
        throw new Error("The saved scan no longer matches this preview. Run a new scan.");
      }
      const started = performance.now();
      for (const finding of page.rows) {
        const item = normalizeDerivedCandidate(finding);
        const inserted = await client.query(
          `INSERT INTO public.maintenance_cleanup_items (run_id, relative_path, category, observed_size_bytes, observed_modified_at)
           VALUES ($1,$2,'derived',$3,$4) RETURNING *`, [run.id, item.relativePath, item.sizeBytes, item.modifiedAt]);
        const outcome = await processCleanupCandidateTransaction({
          client, runId: run.id, item: inserted.rows[0], storagePath, completedAt: now,
          deleteCandidate, lockTimeoutMs: 1000, statementTimeoutMs: 5000,
        });
        progress.cursor = finding.finding_id;
        progress.processed++;
        progress.reclaimedBytes += outcome.reclaimedBytes || 0;
        progress.counts[outcome.status] = (progress.counts[outcome.status] || 0) + 1;
        if (outcome.status === "failed") throw new Error(outcome.error || "Cleanup stopped on a file error.");
        if (performance.now() - started >= 500) break;
      }
    }
    return await finishPage(client, run, progress, null, now());
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (!run || !progress) throw error;
    try {
      return await finishPage(client, run, progress, safeError(error), now());
    } catch (failure) {
      await client.query("ROLLBACK").catch(() => {});
      throw failure;
    }
  } finally {
    if (locked) {
      const error = await unlockAndReleaseStorageCleanupClient(client);
      if (error) throw error;
    } else client.release();
  }
}

// The command-line integration probe needs to wait for completion. The UI
// only queues the approved job and polls the stored progress.
export async function executeStorageCleanupPreview(options = {}) {
  const job = await queueStorageCleanup({ ...options, now: options.now?.() });
  let result;
  do {
    result = await runManualCleanupBatch({ ...options, runId: job.runId });
  } while (result.status === "queued");
  return result;
}

export async function getStorageCleanupOverview({ executor } = {}) {
  const database = executor || await getDefaultPool();
  const result = await database.query(
    `SELECT id, trigger_type, mode, status, actor_user_id, preview_run_id,
            source_reconciliation_run_id,
            started_at, completed_at, duration_ms, candidate_count, candidate_bytes,
            reclaimed_bytes, failure_count, last_error, configuration, result, created_at
     FROM public.maintenance_runs WHERE job_name = $1
     ORDER BY (mode = 'execute' AND status IN ('queued','running')) DESC, (mode = 'execute') DESC, created_at DESC, id DESC LIMIT 20`,
    [STORAGE_CLEANUP_JOB]
  );
  return (result.rows || []).map((row) => ({
    id: Number(row.id), triggerType: row.trigger_type, mode: row.mode, status: row.status,
    actorUserId: row.actor_user_id == null ? null : Number(row.actor_user_id),
    previewRunId: row.preview_run_id == null ? null : Number(row.preview_run_id),
    sourceReconciliationRunId: row.source_reconciliation_run_id == null ? null : Number(row.source_reconciliation_run_id),
    startedAt: row.started_at, completedAt: row.completed_at,
    durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
    candidateCount: Number(row.candidate_count), candidateBytes: Number(row.candidate_bytes),
    reclaimedBytes: Number(row.reclaimed_bytes), failureCount: Number(row.failure_count),
    lastError: row.last_error, configuration: row.configuration || {}, result: row.result || {},
    createdAt: row.created_at,
  }));
}

export async function recoverInterruptedStorageCleanupRuns({ executor, now = new Date(), staleMinutes = 30 } = {}) {
  const database = executor || await getDefaultPool();
  if (typeof database.connect !== "function") throw new Error("Interrupted cleanup recovery requires a database pool");
  const client = await database.connect();
  let locked = false;
  const message = "Cleanup execution stopped before completion; run storage reconciliation before another cleanup.";
  try {
    const lock = await client.query(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [STORAGE_CLEANUP_LOCK_NAME]
    );
    locked = Boolean(lock.rows?.[0]?.locked);
    if (!locked) return [];
    const result = await client.query(
    `WITH interrupted AS (
       UPDATE public.maintenance_runs SET
         status = 'failed', completed_at = $1::timestamptz,
         duration_ms = GREATEST(0, EXTRACT(EPOCH FROM ($1::timestamptz - started_at)) * 1000)::bigint,
         failure_count = GREATEST(failure_count, 1), last_error = $3,
         result = result || '{"reconciliationRequired":true}'::jsonb,
         updated_at = $1::timestamptz
       WHERE job_name = $2 AND mode = 'execute' AND status = 'running'
         AND started_at < $1::timestamptz - make_interval(mins => $4::integer)
         AND updated_at < $1::timestamptz - make_interval(mins => $4::integer)
       RETURNING id, actor_user_id, trigger_type, configuration,
                 source_reconciliation_run_id, started_at
     ), automatic_interrupted AS (
       SELECT * FROM interrupted
       WHERE trigger_type = 'scheduled'
          OR configuration @> '{"automatic":true}'::jsonb
     ), marked_items AS (
       UPDATE public.maintenance_cleanup_items item SET
         status = 'failed', error = $3, completed_at = $1::timestamptz
       FROM interrupted WHERE item.run_id = interrupted.id AND item.status = 'candidate'
       RETURNING item.run_id
     ), automatic_breaker AS (
       UPDATE public.storage_cleanup_automatic_state state SET
         next_run_at = NULL,
         last_run_id = automatic.id,
         source_reconciliation_run_id = automatic.source_reconciliation_run_id,
         circuit_breaker_open = TRUE,
         circuit_breaker_opened_at = $1::timestamptz,
         circuit_breaker_reason = $3,
         circuit_breaker_run_id = automatic.id,
         acknowledged_at = NULL,
         acknowledged_by_user_id = NULL,
         acknowledged_run_id = NULL,
         acknowledgement_reconciliation_run_id = NULL,
         updated_at = $1::timestamptz
       FROM (
         SELECT * FROM automatic_interrupted ORDER BY id DESC LIMIT 1
       ) automatic
       WHERE state.category = 'derived-orphans'
       RETURNING state.category
     ), reconciliation_due AS (
       UPDATE public.maintenance_job_state SET
         next_run_at = CURRENT_TIMESTAMP, status = 'idle', updated_at = CURRENT_TIMESTAMP
       WHERE job_name = 'storage-reconciliation' AND mode = 'dry-run'
         AND EXISTS (SELECT 1 FROM interrupted)
       RETURNING job_name
     ), interruption_audit AS (
       INSERT INTO public.audit_events (
         actor_user_id, source, event_type, resource_type, resource_id,
         outcome, reason, metadata
       )
       SELECT interrupted.actor_user_id, 'system',
         'maintenance.storage_cleanup_interrupted', 'maintenance-run',
         interrupted.id::text, 'failed', $3,
         jsonb_build_object('reconciliationRequired', true)
       FROM interrupted
       RETURNING resource_id
     ), automatic_suspension_audit AS (
       INSERT INTO public.audit_events (
         source, event_type, resource_type, resource_id, outcome, reason, metadata
       )
       SELECT 'system', 'maintenance.automatic_cleanup_suspended',
         'maintenance-run', automatic.id::text, 'failed', $3,
         jsonb_build_object(
           'reconciliationRequired', true,
           'sourceReconciliationRunId', automatic.source_reconciliation_run_id,
           'recoveredAfterInterruption', true
         )
       FROM automatic_interrupted automatic
       RETURNING resource_id
     )
     SELECT id FROM interrupted`,
    [now, STORAGE_CLEANUP_JOB, message, Math.max(5, Math.min(1440, Number(staleMinutes) || 30))]
    );
    return (result.rows || []).map((row) => Number(row.id));
  } finally {
    if (locked) {
      const unlockError = await unlockAndReleaseStorageCleanupClient(client);
      if (unlockError) throw unlockError;
    } else {
      client.release();
    }
  }
}

export const storageCleanupInternals = Object.freeze({
  REFERENCE_CHECK_SQL,
  assertNoSymlinkComponents,
  actorId,
  claimCleanupExecution,
  normalizeDerivedCandidate,
  processCleanupCandidateTransaction,
  safeError,
  tokenHash,
});
