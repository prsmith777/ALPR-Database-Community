import { spawn } from "node:child_process";
import { open } from "node:fs/promises";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";

const events = "camera_input_events";
const passages = "camera_input_passages";
const invalid = () => new Error("Cannot verify expired camera input receipts against the rollback backup");

// pg_dump uses text COPY with escaped tabs/newlines. Stream one record at a
// time. Never execute dump SQL or forward payloads, names or arbitrary text.
export async function* receiptMetadata(source, counts) {
  const rows = new Map();
  let table, columns;
  for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
    if (!table) {
      if (!line.startsWith("COPY ")) continue;
      const header = /^COPY public\.(camera_input_events|camera_input_passages) \(([a-z_, 0-9]+)\) FROM stdin;$/.exec(line);
      if (!header || rows.has(header[1])) throw invalid();
      table = header[1];
      rows.set(table, 0);
      columns = header[2].split(", ");
      const fields = table === events ? ["id", "status", "processed_at"] : ["last_event_id", "finalized", "read_id"];
      if (!fields.every(field => columns.includes(field))) throw invalid();
      continue;
    }
    if (line === "\\.") { table = null; continue; }
    const values = line.split("\t");
    if (values.length !== columns.length) throw invalid();
    rows.set(table, rows.get(table) + 1);
    const get = name => values[columns.indexOf(name)];
    const id = table === events ? get("id") : get("last_event_id");
    let processed = "\\N";
    if (table === passages) {
      // Protect the last event of an unfinished passage even if its live
      // foreign key has already been cleared by ON DELETE SET NULL.
      if (get("finalized") === "t" || get("read_id") !== "\\N" || id === "\\N") continue;
    } else if (["processed", "ignored"].includes(get("status"))) {
      const date = get("processed_at");
      if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,6})?[+-]\d\d(?::\d\d)?$/.test(date)) processed = date;
    }
    if (!/^[1-9]\d{0,18}$/.test(id)) throw invalid();
    yield id + "\t" + processed + "\n";
  }
  if (table || ![events, passages].every(name => rows.has(name) && String(rows.get(name)) === String(counts[name]))) throw invalid();
}

async function* verificationSql(source, counts) {
  yield "BEGIN;\nCREATE TEMP TABLE receipt_check(id bigint, processed_at timestamptz) ON COMMIT DROP;\nCOPY receipt_check FROM STDIN;\n";
  yield* receiptMetadata(source, counts);
  yield "\\.\n";
  yield "SELECT count(*), count(*) FILTER (WHERE c.processed_at IS NULL OR c.processed_at >= statement_timestamp() - interval '7 days') " +
    "FROM receipt_check c LEFT JOIN public.camera_input_events e USING (id) WHERE e.id IS NULL;\nROLLBACK;\n";
}

function completed(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(invalid()));
  });
}

// Called only for a deficit after the caller has verified the dump checksum.
// No restored objects, credentials or camera payloads are written to disk.
export async function checkReceiptLoss(losses, counts, dumpPath, { root, pgBin, port, password }) {
  const loss = losses.find(item => item.table === events);
  if (!loss || losses.length !== 1 || loss.target === "missing" || counts[passages] === undefined) return null;
  const file = await open(dumpPath, "r");
  const start = (program, args, stdin, env) => {
    const options = { windowsHide: true, stdio: [stdin, "pipe", "ignore"] };
    return pgBin
      ? spawn(pgBin + "/" + program + ".exe", args, { ...options, env })
      : spawn("docker", ["compose", "exec", "-T", "db", program, ...args], { ...options, cwd: root });
  };
  let restore, sql;
  try {
    restore = start("pg_restore", ["--data-only", "--schema=public", "--table=" + events, "--table=" + passages,
      "--no-owner", "--no-privileges", "--file=-"], file.fd);
    sql = start("psql", ["-XqAt", "--set", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
      ...(pgBin ? ["-h", "127.0.0.1", "-p", port] : [])], "pipe", pgBin ? { ...process.env, PGPASSWORD: password } : undefined);
    let output = "";
    sql.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
    await Promise.all([completed(restore), completed(sql), pipeline(restore.stdout, source => verificationSql(source, counts), sql.stdin)]);
    const result = /^(\d+)\|0$/.exec(output.trim());
    if (!result || BigInt(result[1]) < BigInt(loss.source) - BigInt(loss.target)) return null;
    return { table: events, expired: Number(result[1]) };
  } catch {
    throw invalid();
  } finally {
    restore?.kill();
    sql?.kill();
    await file.close();
  }
}
