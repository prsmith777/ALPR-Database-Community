import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { CameraInputRuntime } from "../lib/camera-inputs/runtime.mjs";
import { formatDelay } from "../lib/camera-inputs/delay.mjs";

test("independent slots refill while another input, MQTT and expiry are blocked", async () => {
  const timers = new Set();
  const runtime = new CameraInputRuntime({
    pool: {},
    schedule(callback, delay) {
      const timer = { callback, delay };
      timers.add(timer);
      return timer;
    },
    cancel: (timer) => timers.delete(timer),
  });
  async function runReady() {
    for (const timer of [...timers]) {
      if (timer.delay === 0 && timers.delete(timer)) timer.callback();
    }
    await flush();
  }
  const gates = Array.from({ length: 6 }, () => Promise.withResolvers());
  const maintenance = Promise.withResolvers();
  let expired = 0;
  runtime.expire = async () => {
    expired++;
    await maintenance.promise;
    return 100;
  };
  runtime.sync = () => maintenance.promise;
  runtime.finalize = async () => {};
  const pending = gates.map((_, id) => ({ id, input_id: id === 5 ? 0 : id }));
  const started = [];
  runtime.repository.claimBatch = async (limit, busy) => {
    const ready = pending
      .filter((e) => !busy.includes(e.input_id))
      .slice(0, limit);
    for (const e of ready) pending.splice(pending.indexOf(e), 1);
    return ready;
  };
  runtime.processor.process = async (event) => {
    started.push(event.id);
    await gates[event.id].promise;
    return true;
  };
  runtime.start();
  runtime.wake();
  await runReady();
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.equal(expired, 1);
  gates[2].resolve();
  await flush();
  await runReady();
  assert.deepEqual(
    started,
    [0, 1, 2, 3, 4],
    "no one-second idle poll between jobs",
  );
  gates[4].resolve();
  await flush();
  await runReady();
  assert.equal(started.length, 5, "same camera cannot overtake its first job");
  gates[0].resolve();
  await flush();
  await runReady();
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5]);
  assert.equal(expired, 1);
  let stopped = false;
  const closing = runtime.stop().then(() => {
    stopped = true;
  });
  maintenance.resolve();
  await flush();
  assert.equal(stopped, false, "shutdown waits for outstanding work");
  for (const gate of gates) gate.resolve();
  await closing;
  assert.equal(timers.size, 0);
  assert.equal(runtime.inFlight.size, 0);
});

test("lock contention defers just its own lease, errors take the retry path", async () => {
  const runtime = new CameraInputRuntime({ pool: {}, logger: {} });
  const deferred = [],
    failed = [];
  runtime.repository.defer = async (event) => deferred.push(event.id);
  runtime.repository.fail = async (event) => failed.push(event.id);
  runtime.processor.process = async (event) => {
    if (event.id === 2) throw new Error("transient failure");
    return event.id === 3;
  };
  await Promise.all([1, 2, 3].map((id) => runtime.importEvent({ id })));
  assert.deepEqual(deferred, [1]);
  assert.deepEqual(failed, [2]);
});

test("Axis delays distinguish missing data, subsecond results and long queues", () => {
  assert.equal(formatDelay(null), "—");
  assert.equal(formatDelay("0"), "<1s");
  assert.equal(formatDelay(5300), "5s");
  assert.equal(formatDelay("75500"), "1m 15s");
  assert.equal(formatDelay(3780000), "1h 3m");
});
