// Runs the real HTTP receiver, queue and ingestion service against a throwaway
// database. No physical cameras, broker, external integrations or web server.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import pg from "pg";
import sharp from "sharp";
import { CameraInputRuntime } from "../lib/camera-inputs/runtime.mjs";
import { createAxisReceiver } from "../lib/camera-inputs/http.mjs";

const url = new URL(process.env.ALPR_AXIS_TEST_SERVER_URL || "about:blank");
assert.ok(
  ["postgres:", "postgresql:"].includes(url.protocol) &&
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
    url.port &&
    !url.search,
  "Provide ALPR_AXIS_TEST_SERVER_URL with an isolated local PostgreSQL server and explicit port",
);
const rounds = Number(process.env.AXIS_STRESS_ROUNDS ?? 12);
const spacing = Number(process.env.AXIS_STRESS_INTERVAL_MS ?? 2000);
const detailed = process.env.AXIS_STRESS_DETAIL === "1";
assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 1000);
assert.ok(Number.isInteger(spacing) && spacing >= 0 && spacing <= 60000);
const cameras = 30;
const history = 100000;
const database = "axis_stress_" + randomBytes(8).toString("hex");
const dir = await mkdtemp(path.join(tmpdir(), "axis-stress-"));
const admin = new pg.Client({ connectionString: url.href });
let pool,
  runtime,
  summary,
  created = false;
const times = [];
const errors = [];
const p95 = (values) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

try {
  await admin.connect();
  await admin.query("CREATE DATABASE " + database);
  created = true;
  Object.assign(process.env, {
    DB_HOST: url.host,
    DB_NAME: database,
    DB_USER: decodeURIComponent(url.username || "postgres"),
    DB_PASSWORD: decodeURIComponent(url.password || "test-only"),
    ALPR_CONFIG_FILE_PATH: path.join(dir, "settings.yaml"),
    ALPR_AUTH_FILE_PATH: path.join(dir, "auth.json"),
    ALPR_LOG_DIR: path.join(dir, "logs"),
    STORAGE_PATH: path.join(dir, "storage"),
  });
  const { getPool } = await import("../lib/db.js");
  pool = await getPool();
  const q = (text, args) => pool.query(text, args);
  assert.equal(
    (await q("SELECT current_database() AS db")).rows[0].db,
    database,
  );
  await q(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  await q("SET search_path TO public");
  const migrations = await readFile(
    new URL("../migrations.sql", import.meta.url),
    "utf8",
  );
  const split = migrations.indexOf("-- 0079_2026121701_axis_queue.sql");
  assert.ok(split > 0);
  await q(migrations.slice(0, split));
  const { processPlateRead, processCameraDirection } =
    await import("../lib/plate-read-ingestion.js");
  const { default: storage } = await import("../lib/fileStorage.js");
  runtime = new CameraInputRuntime({
    pool,
    storage,
    ingest: processPlateRead,
    notifyDirection: processCameraDirection,
    mqttConnect: () => {
      throw new Error("Unexpected external connection");
    },
    logger: { error: (message, data) => errors.push([message, data.code]) },
  });
  const repository = runtime.repository;
  const sources = [];
  for (let i = 0; i < cameras; i++) {
    sources.push(
      await repository.save({
        camera_name: "Axis " + i,
        source: "axis",
        transport: "http",
        device_id: "AABBCCDDEE" + String(i).padStart(2, "0"),
        processing_mode: i % 2 ? "immediate" : "final",
      }),
    );
  }
  // Seed an old installation with expired receipts that still have a foreign
  // key from each passage. Migrate in place and verify a second run is safe.
  await q(
    `INSERT INTO camera_input_events(input_id,fingerprint,payload,transport,status,processed_at,received_at)
    SELECT $1,md5(i::text),'{}','http','processed',now()-interval '8 days',now()-interval '8 days'
    FROM generate_series(1,$2::int) i`,
    [sources[0].input.id, history],
  );
  await q(`INSERT INTO camera_input_passages(id,input_id,car_id,source_camera,first_capture,last_capture,last_event_id,last_state,finalized)
    SELECT gen_random_uuid(),input_id,id::text,'history',received_at,received_at,id,'lost',true FROM camera_input_events`);
  await q("ANALYZE camera_input_events; ANALYZE camera_input_passages");
  await q(migrations);
  await q(migrations);
  assert.equal(
    (await q("SELECT count(*)::int AS n FROM camera_input_passages")).rows[0].n,
    history,
  );
  async function frame(width, height) {
    // Noise exercises larger, less compressible payloads without using real photos.
    const image = detailed
      ? sharp(randomBytes(width * height * 3), {
          raw: { width, height, channels: 3 },
        })
      : sharp({
          create: { width, height, channels: 3, background: "#79a3ae" },
        });
    return (await image.jpeg().toBuffer()).toString("base64");
  }
  const plate = await frame(320, 96);
  const scene = await frame(640, 360);
  const receive = createAxisReceiver({
    repository,
    wake: () => runtime.wake(),
  });
  let peak = 0,
    oldest = 0,
    peakImports = 0,
    blueCount = 0,
    duplicatePosts = 0;
  const sample = async () => {
    const rows = await repository.queueStatus();
    assert.equal(rows.length, cameras);
    peakImports = Math.max(peakImports, runtime.inFlight.size);
    const count = rows.reduce((n, row) => n + row.pending_count, 0);
    peak = Math.max(peak, count);
    oldest = Math.max(
      oldest,
      ...rows.map((row) => Number(row.oldest_pending_ms)),
    );
    return count;
  };
  async function passage({ input, credential }, i, round) {
    const base = Date.now();
    const id = round * cameras + i;
    for (const [offset, state] of ["new", "update", "lost"].entries()) {
      const body = JSON.stringify({
        carState: state,
        carID: String(id),
        plateText: (offset ? "AX" : "ZZ") + id,
        plateConfidence: 94,
        capture_timestamp: String(base + offset),
        carMoveDirection: "in",
        camera_info: { SerialNumber: input.device_id },
        ImageArray: [
          { ImageType: "plate", BinaryImage: plate },
          { ImageType: "vehicle", BinaryImage: scene },
        ],
      });
      const send = () =>
        receive(
          new Request("http://localhost/api/camera-inputs/axis/" + input.id, {
            method: "POST",
            headers: {
              "x-api-key": credential,
              "Content-Type": "application/json",
            },
            body,
          }),
          input.id,
        );
      const response = await send();
      assert.equal(response.status, 200);
      assert.equal((await response.json()).duplicate, false);
      if (offset === 1 && i % 5 === 0) {
        const duplicate = await send();
        assert.equal(duplicate.status, 200);
        assert.equal((await duplicate.json()).duplicate, true);
        duplicatePosts++;
      }
    }
  }
  async function blue(i) {
    const start = performance.now();
    const response = await processPlateRead({
      plate_number: "BI" + i,
      camera: "Blue Iris " + (i % 6),
      Image: plate,
      timestamp: new Date().toISOString(),
    });
    assert.equal(response.status, 201);
    blueCount++;
    times.push(performance.now() - start);
  }
  const start = performance.now();
  const carryOver = [];
  runtime.start();
  for (let round = 0; round < rounds; round++) {
    const target = start + round * spacing;
    if (target > performance.now()) await sleep(target - performance.now());
    if (round > 0) carryOver.push(await sample());
    const jobs = sources.map((source, i) => passage(source, i, round));
    for (let i = 0; i < 12; i++) jobs.push(blue(round * 12 + i));
    const results = await Promise.allSettled(jobs);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    await sample();
  }
  const sent = performance.now();
  while (await sample()) {
    assert.ok(
      performance.now() - sent < 180000,
      "Backlog failed to drain in three minutes",
    );
    await sleep(100);
  }
  await runtime.stop();
  const drained = performance.now();
  assert.deepEqual(errors, []);
  const passages = rounds * cameras;
  const events = (
    await q(
      `SELECT count(*)::int AS n, count(DISTINCT read_id)::int AS linked,
      count(*) FILTER (WHERE status<>'processed' OR read_id IS NULL OR attempts>0
      OR payload ? 'image' OR payload ? 'sceneImage')::int AS bad,
      round((percentile_cont(0.95) WITHIN GROUP (ORDER BY
        EXTRACT(EPOCH FROM (processed_at-received_at))*1000))::numeric)::int AS p95
    FROM camera_input_events WHERE id>$1`,
      [history],
    )
  ).rows[0];
  assert.equal(events.n, passages * 3);
  assert.equal(events.bad, 0);
  assert.equal(events.linked, passages);
  const saved = (
    await q(`SELECT p.car_id,p.finalized,p.last_state,p.scene_image_path,r.plate_number,r.image_path,
    r.thumbnail_path,r.timestamp=p.first_capture AS original_time
    FROM camera_input_passages p JOIN plate_reads r ON r.id=p.read_id`)
  ).rows;
  assert.equal(saved.length, passages);
  for (const row of saved) {
    assert.equal(row.plate_number, "AX" + row.car_id);
    assert.ok(row.finalized && row.last_state === "lost" && row.original_time);
    for (const file of [
      row.image_path,
      row.thumbnail_path,
      row.scene_image_path,
    ]) {
      assert.ok(
        file &&
          (await stat(path.join(process.env.STORAGE_PATH, file))).size > 0,
      );
    }
  }
  assert.equal(blueCount, rounds * 12);
  assert.equal(duplicatePosts, rounds * 6);
  const counts = (
    await q(`SELECT count(*)::int AS n,
      count(*) FILTER (WHERE camera_name LIKE 'Blue Iris %' AND image_path IS NOT NULL)::int AS blue
    FROM plate_reads`)
  ).rows[0];
  assert.equal(counts.n, passages + blueCount);
  assert.equal(counts.blue, blueCount);
  const blueFiles = await q(`SELECT image_path,thumbnail_path FROM plate_reads
    WHERE camera_name LIKE 'Blue Iris %'`);
  for (const row of blueFiles.rows) {
    for (const file of [row.image_path, row.thumbnail_path]) {
      assert.ok(file && (await stat(path.join(process.env.STORAGE_PATH, file))).size > 0);
    }
  }
  assert.equal(
    (
      await q(
        "SELECT count(*)::int AS n FROM camera_input_events WHERE id<=$1",
        [history],
      )
    ).rows[0].n < history,
    true,
  );
  const status = await repository.queueStatus();
  assert.ok(
    status.every(
      (x) =>
        x.pending_count === 0 &&
        x.oldest_pending_ms === null &&
        x.last_imported_at &&
        x.last_import_delay_ms != null,
    ),
  );
  assert.ok(peakImports > 1 && peakImports <= 4);
  summary = {
    cameras,
    rounds,
    spacing,
    history,
    axisJpegBytes:
      Buffer.byteLength(plate, "base64") + Buffer.byteLength(scene, "base64"),
    axisEvents: events.n,
    axisPassages: passages,
    duplicatePosts,
    blueReads: blueCount,
    elapsedMs: Math.round(drained - start),
    drainAfterSendMs: Math.round(drained - sent),
    sampledPeakPending: peak,
    emptyBetweenRounds: carryOver.filter(count => count === 0).length,
    maxCarryOver: Math.max(0, ...carryOver),
    sampledOldestMs: oldest,
    peakImports,
    receiptToProcessedP95Ms: events.p95,
    blueP95Ms: Math.round(p95(times)),
    pending: 0,
  };
} finally {
  try {
    await runtime?.stop();
    await pool?.end();
    if (created) {
      // DROP DATABASE handles autovacuum. Only live application sessions
      // indicate a leaked connection after draining the pool.
      const deadline = Date.now() + 5000;
      while (
        (
          await admin.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND backend_type='client backend'",
            [database],
          )
        ).rowCount
      ) {
        if (Date.now() > deadline)
          throw new Error("A test database connection was not released");
        await sleep(50);
      }
      await admin.query("DROP DATABASE " + database);
    }
  } finally {
    await admin.end();
    await rm(dir, { force: true, recursive: true, maxRetries: 3 });
  }
}
console.log("PASS Axis load", JSON.stringify(summary));
