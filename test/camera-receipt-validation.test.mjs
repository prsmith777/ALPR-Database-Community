import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { checkReceiptLoss, receiptMetadata } from "../scripts/camera-receipt-validation.mjs";

const counts = { camera_input_events: "5", camera_input_passages: "3" };
const time = "2026-12-01 10:15:32.000001+00";
const dump = [
  "SET search_path = public;",
  "COPY public.camera_input_events (payload, id, status, processed_at) FROM stdin;",
  '{"test":"\\\\n\\\\t"}\t1\tprocessed\t' + time,
  "{}\t2\tpending\t" + time,
  "{}\t3\tignored\t" + time,
  "{}\t4\tprocessed\t\\N",
  "{}\t9223372036854775807\tprocessed\tinvalid",
  "\\.",
  "COPY public.camera_input_passages (last_event_id, finalized, read_id) FROM stdin;",
  "1\tf\t\\N", "2\tt\t\\N", "3\tf\t4", "\\.",
].join("\n");
async function extract(input) {
  const result = [];
  for await (const line of receiptMetadata(Readable.from([input]), counts)) result.push(line);
  return result;
}
test("backup metadata carries only validated IDs and completion times, protecting open passages and pending receipts", async () => {
  assert.deepEqual(await extract(dump), [
    "1\t" + time + "\n", "2\t\\N\n", "3\t" + time + "\n", "4\t\\N\n", "9223372036854775807\t\\N\n", "1\t\\N\n",
  ]);
});
test("incomplete or unsupported camera backups fail closed", async () => {
  for (const bad of [dump.slice(0, -2), dump.replace("processed_at", "unknown"), dump.replace("1\tf\t\\N\n", ""),
    dump.replace("\t2\tpending", "\t\\.\tpending"), dump + "\n" + dump]) {
    await assert.rejects(extract(bad), /Cannot verify/);
  }
});
test("missing tables and unrelated losses cannot qualify for receipt expiry", async () => {
  const receipt = { table: "camera_input_events", source: 5, target: 4 };
  for (const losses of [[], [{ ...receipt, target: "missing" }], [receipt, { table: "plate_reads" }], [{ table: "camera_input_passages" }]]) {
    assert.equal(await checkReceiptLoss(losses, counts, "unused", {}), null);
  }
});
