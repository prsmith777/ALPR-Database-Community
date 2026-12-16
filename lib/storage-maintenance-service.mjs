import { getMaintenanceJobStatus } from "./maintenance-repository.mjs";
import { getStorageReconciliationStatus } from "./storage-reconciliation-repository.mjs";
export { requestStorageScan, cancelStorageCleanup } from "./storage-cleanup.mjs";
import { getPool } from "./db.js";
import { getConfig } from "./settings.js";
import { emailConfigurationState } from "./email-notifications.mjs";
import { webhookConfigurationState } from "./webhook-notifications.mjs";
import { getStorageHealth } from "./storage-health-runtime.mjs";
import { deliverStorageMaintenanceEmailTest } from "./storage-maintenance-email.mjs";
import { deliverStorageMaintenanceWebhookTest } from "./storage-maintenance-webhook.mjs";
import { MaintenanceAlertRepository } from "./maintenance-alert-repository.mjs";
import {
  acknowledgeAutomaticCleanupFailure,
  getAutomaticCleanupApproval,
  setAutomaticCleanupApproval,
} from "./automatic-storage-cleanup.mjs";
import { getPostgresMaintenanceObservability } from "./postgres-maintenance-observability.mjs";
import {
  createStorageCleanupPreview,
  queueStorageCleanup,
  getStorageCleanupOverview,
  STORAGE_CLEANUP_CONFIRMATION,
} from "./storage-cleanup.mjs";
import {
  clearStorageMaintenanceWebhook,
  getMaintenanceRuntimeState,
  getStorageMaintenanceConfig,
  publicStorageMaintenanceConfig,
  replaceStorageMaintenanceWebhook,
  saveStorageMaintenanceConfig,
} from "./storage-maintenance-repository.mjs";
import {
  automaticCleanupDecision,
  isMaintenanceSchedulerDisabled,
  runtimeLiveness,
  storageSeverity,
} from "./storage-maintenance-policy.mjs";

async function getCleanupHealth(pool) {
  // The cleanup view only needs the scheduler and inventory. Full storage
  // measurements also count plate reads and walk the image tree.
  const query = (sql, args) => pool.query(sql, args);
  const [maintenance, reconciliation] = await Promise.all([
    getMaintenanceJobStatus({ query }), getStorageReconciliationStatus({ query }),
  ]);
  return { maintenance, reconciliation, measuredAt: new Date().toISOString() };
}

export async function getStorageMaintenanceOverview(view = "storage") {
  const pool = await getPool();
  const [settings, health, runs, alerts, runtime, automatic, postgresMaintenance, applicationConfig] = await Promise.all([
    getStorageMaintenanceConfig({ executor: pool }),
    view === "cleanup" ? getCleanupHealth(pool) : getStorageHealth(),
    getStorageCleanupOverview({ executor: pool }),
    new MaintenanceAlertRepository({ pool }).overview(),
    getMaintenanceRuntimeState({ executor: pool, runtimeName: "maintenance-scheduler" }),
    getAutomaticCleanupApproval({ executor: pool }),
    getPostgresMaintenanceObservability({ executor: pool }).catch((error) => ({
      available: false,
      error: String(error?.message || "PostgreSQL statistics are unavailable").slice(0, 500),
      executionEnabled: false,
    })),
    getConfig(),
  ]);
  const currentSeverity = storageSeverity(health.filesystem?.usedPercent, settings);
  const schedulerDisabled = isMaintenanceSchedulerDisabled(health);
  return {
    settings: publicStorageMaintenanceConfig(settings),
    health: { ...health, severity: currentSeverity },
    severity: currentSeverity,
    breakdown: health.breakdown || null,
    jobs: {
      retention: health.maintenance || null,
      reconciliation: health.reconciliation || null,
      scheduler: schedulerDisabled ? {
        status: "disabled",
        ageSeconds: null,
        workerId: runtime?.worker_id || null,
        startedAt: runtime?.started_at || null,
        heartbeatAt: runtime?.heartbeat_at || null,
        lastError: null,
      } : runtime ? {
        workerId: runtime.worker_id,
        startedAt: runtime.started_at,
        heartbeatAt: runtime.heartbeat_at,
        lastError: runtime.last_error,
        ...runtimeLiveness(runtime.heartbeat_at, { staleAfterSeconds: settings.staleAfterSeconds }),
      } : { status: "missing", ageSeconds: null },
    },
    runs,
    cleanupPreview: runs.find((run) => run.mode === "preview") || null,
    alerts,
    automaticCleanup: {
      ...automatic,
      ...automaticCleanupDecision(automatic),
    },
    postgresMaintenance,
    integrations: {
      email: emailConfigurationState(applicationConfig?.notifications?.email || {}),
      webhook: webhookConfigurationState(applicationConfig?.notifications?.webhook || {}),
    },
    confirmationPhrase: STORAGE_CLEANUP_CONFIRMATION,
  };
}

export async function updateStorageMaintenanceSettings({ input, actor } = {}) {
  return publicStorageMaintenanceConfig(await saveStorageMaintenanceConfig({ config: input, actor }));
}

export async function replaceStorageMaintenanceWebhookDestination({ webhookUrl, actor } = {}) {
  return replaceStorageMaintenanceWebhook({ webhookUrl, actor });
}

export async function clearStorageMaintenanceWebhookDestination({ actor } = {}) {
  return clearStorageMaintenanceWebhook({ actor });
}

export async function testStorageMaintenanceWebhookDestination({
  webhookUrl = "",
  loadMaintenanceConfig = getStorageMaintenanceConfig,
  loadApplicationConfig = getConfig,
  deliverTest = deliverStorageMaintenanceWebhookTest,
} = {}) {
  const maintenance = await loadMaintenanceConfig();
  const application = await loadApplicationConfig();
  return deliverTest({
    webhookUrl,
    savedWebhookUrl: maintenance.webhookUrl,
    applicationConfig: application,
  });
}

export async function testStorageMaintenanceEmailRecipients({
  recipients = [],
  loadApplicationConfig = getConfig,
  deliverTest = deliverStorageMaintenanceEmailTest,
} = {}) {
  const application = await loadApplicationConfig();
  return deliverTest({ recipients, applicationConfig: application });
}

export async function runStorageMaintenancePreview({ actor } = {}) {
  const settings = await getStorageMaintenanceConfig();
  return createStorageCleanupPreview({
    actor,
    graceSeconds: settings.orphanGraceSeconds,
  });
}

export async function getStorageCleanupProgress() {
  const pool = await getPool();
  const [reconciliation, runs] = await Promise.all([
    getStorageReconciliationStatus({ query: (sql, args) => pool.query(sql, args), includeFindings: false }),
    getStorageCleanupOverview({ executor: pool }),
  ]);
  return { reconciliation, execution: runs.find(run => run.mode === "execute") || null };
}

export async function executeStorageCleanup({ previewToken, confirmation, actor } = {}) {
  return queueStorageCleanup({
    previewToken,
    confirmation,
    actor,
  });
}

export async function updateAutomaticCleanupApproval({ input, actor } = {}) {
  return setAutomaticCleanupApproval({
    actor,
    enabled: input?.enabled === true,
    confirmation: String(input?.confirmation || ""),
    intervalSeconds: input?.intervalSeconds,
    graceSeconds: input?.graceSeconds,
  });
}

export async function acknowledgeAutomaticCleanup({ confirmation, actor } = {}) {
  return acknowledgeAutomaticCleanupFailure({ actor, confirmation });
}

export { STORAGE_CLEANUP_CONFIRMATION };
