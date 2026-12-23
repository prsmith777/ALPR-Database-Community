import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { communityUpdaterInternals as updater, runUpdaterCommand } from "../scripts/community-updater.mjs";
import { windowsMaintenanceInternals } from "../scripts/windows-maintenance.mjs";
import { classifyCountLosses, monitoredCounts } from "../scripts/update-working-tables.mjs";
import { compareMinimumCounts } from "../scripts/native-reid-upgrade-policy.mjs";

const working = ["user_sessions", "login_attempt_limits", "vehicle_direction_reevaluation_queue", "vehicle_direction_backfill_failures"];
const protectedTables = ["plate_reads", "plates", "camera_inputs", "camera_input_passages", "users", "user_roles",
  "api_credentials", "integration_ingress_receipts", "audit_events", "vehicle_direction_observations",
  "vehicle_image_crop_jobs", "logging_retention_previews", "maintenance_cleanup_tokens", "unknown_queue"];
const before = Object.fromEntries([...working, ...protectedTables, "camera_input_events"].map(name => [name, 3]));
const after = { ...before, ...Object.fromEntries(working.map(name => [name, 0])) };

test("both platforms keep working rows strict during migration and report runtime decreases independently of Axis receipts", () => {
  const current = { ...after, camera_input_events: 2 };
  const decreases = compareMinimumCounts(before, current);
  assert.deepEqual(classifyCountLosses(decreases).losses, decreases);
  assert.deepEqual(windowsMaintenanceInternals.countValidation(before, current).losses, decreases);
  const options = { workersRunning: true };
  const comparison = classifyCountLosses(decreases, options);
  assert.deepEqual(windowsMaintenanceInternals.countValidation(before, current, options), comparison);
  assert.deepEqual(comparison.completedWorkingRows.map(item => item.table), working);
  assert.deepEqual(comparison.losses, [{ table: "camera_input_events", source: 3, target: 2 }]);
  for (const table of Object.keys(before)) {
    const missing = { ...after };
    delete missing[table];
    assert.deepEqual(classifyCountLosses(compareMinimumCounts(before, missing), options).losses,
      [{ table, source: 3, target: "missing" }]);
  }
});

test("Docker checks all five counts before starting workers and requires a checkpoint from new updaters", () => {
  const state = { current: {tag:"v0.1.68"}, target: {tag:"v0.1.69"}, backup: { counts: before } };
  assert.equal(updater.runningWorkingRowsAllowed(state), false);
  const stopped = count => updater.checkStoppedCounts(() => String(count), ".", state);
  assert.throws(() => stopped(2), /stopped: user_sessions.*camera_input_events/);
  assert.deepEqual(stopped(3), { passed:true, counts:monitoredCounts(before) });
  assert.equal(updater.runningWorkingRowsAllowed({ ...state, stoppedValidation:stopped(3) }), true);
  assert.equal(updater.runningWorkingRowsAllowed({ ...state, current:{tag:"v0.1.66"}, stoppedValidation:{passed:false} }), false);
});

test("Docker revalidates a failed legacy update without changing backup counts or accepting the release", async t => {
  const temp = await mkdtemp(join(tmpdir(), "alpr-validate-working-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, "app"), directory = join(temp, "backup"), dumpPath = join(directory, "postgres.dump");
  await mkdir(root);
  await mkdir(directory);
  await writeFile(join(root, ".env"), "APP_PORT=3000\n");
  await writeFile(dumpPath, "fixture");
  const counts = { ...before, schema_migrations: 1, vehicle_reid_control: 1 };
  const live = { ...counts, ...after, user_sessions: 1 };
  const state = {
    formatVersion: updater.FORMAT_VERSION, status: "validation-failed",
    current: { tag: "v0.1.63" }, target: { tag: "v0.1.66", image: "fixture" },
    backup: { counts, storage: {files:0,bytes:0}, dumpPath, dumpSha256:createHash("sha256").update("fixture").digest("hex"),
      identityUpgrade: {formatVersion:1,native:true,directionRetirements:{}} },
  };
  const runner = (command,args) => {
    assert.equal(command, "docker");
    if (args.includes("pg_isready")) return "";
    if (args[0] === "inspect") return "fixture";
    if (args[1] === "ps") return "app";
    const sql = args.at(-1);
    if (sql.startsWith("SELECT tablename")) return Object.keys(live).join("\n");
    const table = sql.match(/FROM public\."([a-z_]+)"/)?.[1];
    if (table) return String(live[table]);
    if (sql.includes("schema_migrations") || sql.includes("vehicle_reid_control")) return "t";
    throw new Error(sql);
  };
  const validate = () => runUpdaterCommand(["validate"], {ALPR_UPDATER_BACKUP_DIR:directory},
    {root, runner, logger:{log() {}}, healthCheck:async () => ({status:"ok"})});
  for (const [from, to] of [["v0.1.63","v0.1.66"],["v0.1.66","v0.1.67"],["v0.1.66","v0.1.68"],["v0.1.67","v0.1.68"]]) {
    state.current.tag = from;
    state.target.tag = to;
    await updater.writePrivateJson(updater.statePathFor(directory),state);
    const result = await validate();
    assert.equal(result.status, "ready-for-acceptance");
    assert.deepEqual(result.backup, state.backup);
    assert.equal(result.validation.completedWorkingRows.length, 4);
  }
  for (const table of protectedTables) {
    live[table]--;
    await assert.rejects(validate(), new RegExp("counts decreased: " + table + "$"));
    live[table]++;
  }
  delete live.user_sessions;
  await assert.rejects(validate(), /counts decreased: user_sessions/);
  await writeFile(dumpPath, "changed");
  await assert.rejects(validate(), /backup checksum/);
});
