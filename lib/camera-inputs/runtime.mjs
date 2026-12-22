import { readCommunityUpdateControlSnapshot } from "../community-update-control.mjs";
import { CameraInputRepository } from "./repository.mjs";
import { AxisEventProcessor } from "./processor.mjs";
import {
  AXIS_MAX_BODY_BYTES,
  InputError,
  topicMatches,
  deviceKey,
} from "./axis.mjs";

export function buildSubscriberOptions(input) {
  return {
    clientId: `alpr-axis-${input.id}`,
    username: input.username || undefined,
    password: input.password || undefined,
    clean: false,
    protocolVersion: 4,
    reconnectPeriod: 5000,
    connectTimeout: 10000,
    keepalive: 30,
    rejectUnauthorized: true,
    resubscribe: false,
  };
}
export class CameraInputRuntime {
  constructor({
    pool,
    mqttConnect,
    ingest,
    storage,
    publish,
    notifyDirection,
    logger = console,
    schedule = setTimeout,
    cancel = clearTimeout,
  }) {
    this.pool = pool;
    this.repository = new CameraInputRepository(pool);
    this.processor = new AxisEventProcessor({
      pool,
      ingest,
      storage,
      publish,
      notifyDirection,
      logger,
    });
    this.mqttConnect = mqttConnect;
    this.logger = logger;
    this.schedule = schedule;
    this.cancel = cancel;
    this.started = false;
    this.inFlight = new Map();
    this.jobs = new Map();
    this.timers = new Map();
    this.requests = new Set();
    this.clients = new Map();
    this.stopped = false;
  }
  async handlePacket(input, packet) {
    if (!topicMatches(input.topic_filter, String(packet.topic))) return;
    const payload = packet.payload;
    if (!payload || payload.byteLength > AXIS_MAX_BODY_BYTES)
      throw new InputError("MQTT event is too large", 413);
    let parsed;
    try {
      parsed = JSON.parse(payload.toString("utf8"));
    } catch {
      throw new InputError("Invalid MQTT JSON");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new InputError("Expected an Axis event object");
    const current = await this.repository.get(input.id);
    const eventDevice =
      parsed.message?.data?.MACAddress ??
      parsed.camera_info?.SerialNumber ??
      parsed.camera_info?.MACAddress;
    // A wildcard filter may legitimately include other cameras' events.
    if (
      eventDevice &&
      current?.device_id &&
      deviceKey(eventDevice) !== current.device_id
    )
      return;

    const received = await this.repository.receive(current, parsed, "mqtt", {
      retained: packet.retain === true,
    });
    this.wake();
    return received;
  }
  async sync() {
    const inputs = await this.repository.mqttInputs();
    const wanted = new Set();
    for (const input of inputs) {
      wanted.add(input.id);
      const identity = JSON.stringify([
        input.broker,
        input.port,
        input.username,
        input.password,
        input.use_tls,
        input.broker_enabled,
        input.topic_filter,
        input.qos,
        input.device_id,
      ]);
      let existing = this.clients.get(input.id);
      if (existing && existing.identity !== identity) {
        await new Promise((resolve) => existing.client.end(true, {}, resolve));
        this.clients.delete(input.id);
        existing = null;
      }
      if (!input.broker_enabled) {
        await this.repository.status(
          input.id,
          "disabled",
          "The selected broker is disabled.",
        );
        continue;
      }
      if (existing) continue;
      // The broker host is stored separately from credentials. Do not accept a URL
      // that could override transport security or inject another credential.
      if (/[\s/@?#]/.test(input.broker) || input.broker.includes("://")) {
        await this.repository.status(
          input.id,
          "error",
          "Use a broker hostname or IP without a URL scheme.",
        );
        continue;
      }
      const host = input.broker.includes(":")
        ? `[${input.broker.replace(/^\[|\]$/g, "")}]`
        : input.broker;
      let client;
      try {
        client = this.mqttConnect(
          `${input.use_tls ? "mqtts" : "mqtt"}://${host}:${input.port}`,
          buildSubscriberOptions(input),
        );
      } catch {
        await this.repository.status(
          input.id,
          "error",
          "Unable to create MQTT connection. Check broker settings.",
        );
        continue;
      }
      this.clients.set(input.id, { client, identity, topicFilter: input.topic_filter });
      // MQTT.js invokes handleMessage before PUBACK for QoS 1. Persist before
      // acknowledging; disconnect on transient failures so the broker can retry.
      client.handleMessage = (packet, callback) => {
        this.handlePacket(input, packet).then(
          () => callback(),
          async (error) => {
            if (error instanceof InputError) {
              await this.repository
                .status(input.id, "receiving", error.message)
                .catch(() => {});
              callback();
              return;
            }
            this.logger.error?.("axis_mqtt_receipt_failed", {
              inputId: input.id,
              code: error?.code || "DATABASE_ERROR",
            });
            client.stream?.destroy();
            callback(error);
          },
        );
      };
      client.on("connect", () => {
        client.subscribe(
          input.topic_filter,
          { qos: input.qos },
          (error, granted) => {
            const refused =
              error || !granted?.length || granted.some((item) => item.qos > 1);
            this.repository
              .status(
                input.id,
                refused ? "error" : "subscribed",
                refused
                  ? "Broker refused the subscription. Check topic permissions."
                  : null,
              )
              .catch(() => {});
          },
        );
      });
      client.on("error", () => {
        this.repository
          .status(
            input.id,
            "error",
            "MQTT connection failed. Check broker, credentials and TLS.",
          )
          .catch(() => {});
      });
      client.on("offline", () => {
        this.repository.status(input.id, "reconnecting", null).catch(() => {});
      });
    }
    for (const [id, entry] of this.clients)
      if (!wanted.has(id)) {
        if (entry.client.connected && entry.topicFilter) {
          // Retire this subscription, while keeping ordinary app shutdown
          // persistent so the broker can still queue events during outages.
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 2000);
            entry.client.unsubscribe(entry.topicFilter, () => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
        await new Promise((resolve) => entry.client.end(true, {}, resolve));
        this.clients.delete(id);
      }
  }
  // Each job has its own non-overlapping schedule. Neither an MQTT reconnect
  // nor receipt expiry may hold up the HTTP queue.
  scheduleJob(name, delay) {
    if (this.stopped || !this.started) return;
    if (this.jobs.has(name)) {
      this.requests.add(name);
      return;
    }
    const pending = this.timers.get(name);
    if (pending?.delay === 0) return;
    if (pending) this.cancel(pending.timer);
    const timer = this.schedule(() => {
      this.timers.delete(name);
      if (this.stopped) return;
      const task = this.runJob(name);
      this.jobs.set(name, task);
    }, delay);
    timer?.unref?.();
    this.timers.set(name, { timer, delay });
  }
  async runJob(name) {
    let delay = 1000;
    try {
      if (name === "sync") {
        await this.sync();
        delay = 10000;
      } else if (name === "expire") {
        const count = await this.expire();
        delay = count === 100 ? 1000 : 60000;
      } else if (name === "finalize") {
        await this.finalize();
      } else {
        await this.dispatch();
      }
    } catch (error) {
      this.logger.error?.("camera_input_runtime_retry", {
        job: name, code: error?.code || "RUNTIME_ERROR",
      });
    } finally {
      this.jobs.delete(name);
      this.scheduleJob(name, this.requests.delete(name) ? 0 : delay);
    }
  }
  async dispatch() {
    // Each import can hold a passage lock connection and a separate write
    // transaction. Leave headroom in the shared 20-connection pool.
    const capacity = 4 - this.inFlight.size;
    if (capacity <= 0) return;
    const events = await this.repository.claimBatch(capacity, [...this.inFlight.keys()]);
    for (const event of events) {
      const task = this.importEvent(event).finally(() => {
        this.inFlight.delete(event.input_id);
        this.wake();
      });
      this.inFlight.set(event.input_id, task);
    }
  }
  async importEvent(event) {
    try {
      if (this.stopped || !(await this.processor.process(event))) {
        await this.repository.defer(event);
      }
    } catch (error) {
      this.logger.error?.("axis_event_processing_failed", {
        eventId: event.id, code: error?.code || "PROCESSING_ERROR",
      });
      try {
        await this.repository.fail(event);
      } catch (retryError) {
        // Crash recovery will reclaim the receipt after the lease expires.
        this.logger.error?.("axis_event_retry_failed", {
          eventId: event.id, code: retryError?.code || "DATABASE_ERROR",
        });
      }
    }
  }
  async finalize() {
    const stale = (await this.pool.query(
      `SELECT events.id,events.input_id,jsonb_build_object('carId',passages.car_id) AS payload
       FROM public.camera_input_passages passages
       JOIN public.camera_input_events events ON events.id=passages.last_event_id
       JOIN public.camera_inputs inputs ON inputs.id=passages.input_id
       WHERE passages.read_id IS NULL AND NOT passages.finalized AND inputs.enabled
         AND inputs.processing_mode='final' AND passages.last_seen<now()-INTERVAL '30 seconds'
         AND NOT EXISTS (SELECT 1 FROM public.camera_input_events waiting
           WHERE waiting.input_id=passages.input_id AND waiting.status='pending'
             AND COALESCE(waiting.queue_car_id,waiting.payload->>'carId')=passages.car_id
             AND (waiting.passage_id IS NULL OR waiting.passage_id=passages.id))
       ORDER BY passages.last_seen, passages.id LIMIT 20`,
    )).rows;
    for (const event of stale) {
      if (this.stopped) return;
      await this.processor.process(event, { finalize: true });
    }
  }
  async expire() {
    // An older update worker can still be validating the replacement app.
    // Leave receipts alone until that worker finishes its count comparison.
    const { state } = await readCommunityUpdateControlSnapshot();
    if (state?.phase === "running" && ["update", "validate", "accept"].includes(state.operation)) return 0;
    const result = await this.pool.query(
      `DELETE FROM public.camera_input_events WHERE id IN (
         SELECT events.id FROM public.camera_input_events events WHERE events.status<>'pending'
           AND events.processed_at<now()-INTERVAL '7 days'
           AND NOT EXISTS(SELECT 1 FROM public.camera_input_passages passages
             WHERE passages.last_event_id=events.id AND NOT passages.finalized AND passages.read_id IS NULL)
           ORDER BY events.processed_at,events.id LIMIT 100 FOR UPDATE OF events SKIP LOCKED)`,
    );
    return result.rowCount;
  }
  wake() {
    this.scheduleJob("queue", 0);
  }
  start() {
    if (this.started || this.stopped) return this;
    this.started = true;
    for (const job of ["queue", "sync", "finalize", "expire"]) this.scheduleJob(job, 0);
    return this;
  }
  async stop() {
    this.stopped = true;
    for (const { timer } of this.timers.values()) this.cancel(timer);
    this.timers.clear();
    await Promise.allSettled(this.jobs.values());
    await Promise.allSettled(this.inFlight.values());
    await Promise.allSettled(
      [...this.clients.values()].map(
        ({ client }) => new Promise((resolve) => client.end(true, {}, resolve)),
      ),
    );
    this.clients.clear();
  }
}

const STATE = Symbol.for("alpr.camera-input-runtime.v1");
export function wakeCameraInputs(stateHost = globalThis) {
  stateHost[STATE]?.then((runtime) => runtime.wake()).catch(() => {});
}
export function refreshCameraInputs(stateHost = globalThis) {
  stateHost[STATE]?.then((runtime) => {
    runtime.scheduleJob("sync", 0);
    runtime.wake();
  }).catch(() => {});
}
export async function startCameraInputRuntime({
  loadDependencies,
  stateHost = globalThis,
} = {}) {
  if (!stateHost[STATE]) {
    stateHost[STATE] = (async () => {
      const dependencies = loadDependencies
        ? await loadDependencies()
        : await loadDefaultDependencies();
      const runtime = new CameraInputRuntime(dependencies).start();
      return runtime;
    })().catch((error) => {
      delete stateHost[STATE];
      throw error;
    });
  }
  return stateHost[STATE];
}
async function loadDefaultDependencies() {
  const [
    { getPool },
    mqtt,
    { processPlateRead, processCameraDirection },
    { default: storage },
    { publishPlateReadChanges },
  ] = await Promise.all([
    import("../db.js"),
    import("mqtt"),
    import("../plate-read-ingestion.js"),
    import("../fileStorage.js"),
    import("../sse.js"),
  ]);
  return {
    pool: await getPool(),
    mqttConnect: mqtt.connect ?? mqtt.default.connect,
    ingest: processPlateRead,
    storage,
    publish: publishPlateReadChanges,
    notifyDirection: processCameraDirection,
  };
}
