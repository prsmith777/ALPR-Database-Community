"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BellRing, Clock3, Mail, Play, ShieldCheck, Webhook } from "lucide-react";

import {
  clearStorageMaintenanceWebhookDestination,
  acknowledgeAutomaticStorageCleanupFailure,
  previewStorageCleanup,
  readStorageCleanupProgress,
  startStorageScan,
  stopStorageCleanup,
  replaceStorageMaintenanceWebhookDestination,
  runConfirmedStorageCleanup,
  saveStorageMaintenanceSettings,
  setAutomaticStorageCleanupApproval,
  testStorageMaintenanceEmailRecipients,
  testStorageMaintenanceWebhookDestination,
} from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatHydrationSafeDateTime,
  useHydrationSafeTimeZone,
} from "@/lib/hydration-safe-date.mjs";

function formatBytes(value) {
  if (!Number.isFinite(value)) return "Unavailable";
  if (value === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const amount = value / 1024 ** unit;
  return `${amount.toFixed(amount >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDate(value, timeZone) {
  return formatHydrationSafeDateTime(value, {
    fallback: "Not available",
    timeZone,
  });
}

function formatDuration(value) {
  if (!Number.isFinite(value)) return "Not available";
  if (value < 1000) return `${value} ms`;
  const seconds = Math.round(value / 1000);
  if (seconds < 60) return `${seconds} sec`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} sec`;
}

function noticeClass(kind) {
  return kind === "error"
    ? "border-destructive/40 text-destructive"
    : "border-emerald-500/40 text-emerald-700 dark:text-emerald-300";
}

export default function StorageMaintenancePanel({ overview, canManage, canApproveAutomaticCleanup = false, view = "all" }) {
  const router = useRouter();
  const timeZone = useHydrationSafeTimeZone();
  const settings = overview?.settings || {};
  const scheduler = overview?.jobs?.scheduler || {};
  const [progress, setProgress] = useState(null);
  const [requested, setRequested] = useState(null);
  const [progressError, setProgressError] = useState(false);
  const job = progress ? progress.reconciliation : overview?.jobs?.reconciliation;
  const scan = job?.run;
  const lastCleanup = progress ? progress.execution : overview?.runs?.find(run => run.mode === "execute");
  const active = ["queued", "running"].includes(lastCleanup?.status);
  const stopping = active && lastCleanup?.configuration?.cancelRequested;
  const used = scan && lastCleanup?.sourceReconciliationRunId === scan.runId;
  const scanning = scan?.status === "running";
  const scanRequested = requested != null && requested === (scan?.runId || 0);
  const ready = scan?.status === "completed" && !scan.errorCount && !active && !used && !scanRequested;
  const savedDays = (settings.orphanGraceSeconds ?? 604800) / 86400;
  const processed = lastCleanup?.result?.processed || 0;
  const deleted = lastCleanup?.result?.counts?.deleted || 0;
  const skipped = Object.entries(lastCleanup?.result?.counts || {}).reduce(
    (sum, [status, count]) => status.startsWith("skipped-") ? sum + count : sum, 0
  );
  const alertStates = overview?.alerts?.states || [];
  const alertDeliveries = overview?.alerts?.deliveries || [];
  const suppressedAlerts = alertStates.reduce(
    (total, item) => total + (Number(item.suppressedCount) || 0),
    0
  );
  const failedAlert = alertDeliveries.find((item) => item.status === "dead") || null;
  const automatic = overview?.automaticCleanup || {};
  const automaticApproval = automatic.approval || null;
  const automaticState = automatic.state || null;
  const automaticGraceDays = Math.round(
    (automaticApproval?.graceSeconds ?? automatic?.limits?.minimumGraceSeconds ?? 604800) / 86400
  );
  const automaticIntervalHours = Math.round(
    (automaticApproval?.intervalSeconds ?? automatic?.limits?.minimumIntervalSeconds ?? 86400) / 3600
  );
  const postgres = overview?.postgresMaintenance || {};
  const emailIntegration = overview?.integrations?.email || {};
  const webhookIntegration = overview?.integrations?.webhook || {};
  const emailReady = emailIntegration.enabled === true && emailIntegration.configured === true;
  const webhookReady = webhookIntegration.enabled === true && webhookIntegration.configured === true;
  const [policy, setPolicy] = useState({
    warningPercent: String(settings.warningPercent ?? 80),
    criticalPercent: String(settings.criticalPercent ?? 90),
    checkMinutes: String(Math.round((settings.checkIntervalSeconds ?? 3600) / 60)),
    staleMinutes: String(Math.round((settings.staleAfterSeconds ?? 10800) / 60)),
    cooldownMinutes: String(Math.round((settings.alertCooldownSeconds ?? 21600) / 60)),
    orphanGraceDays: String(Math.round((settings.orphanGraceSeconds ?? 604800) / 86400)),
    emailEnabled: settings.emailEnabled === true,
    emailRecipients: (settings.emailRecipients || []).join(", "),
    webhookEnabled: settings.webhookEnabled === true,
  });
  const [webhookConfigured, setWebhookConfigured] = useState(settings.webhookConfigured === true);
  const [webhookReplacement, setWebhookReplacement] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [automaticConfirmation, setAutomaticConfirmation] = useState("");
  const [acknowledgement, setAcknowledgement] = useState("");
  const [message, setMessage] = useState(null);
  const [emailMessage, setEmailMessage] = useState(null);
  const [webhookMessage, setWebhookMessage] = useState(null);
  const [isPending, startTransition] = useTransition();
  const showMonitoring = view === "all" || view === "monitoring";
  const showCleanup = view === "all" || view === "cleanup";

  const [expired, setExpired] = useState(false);
  const reviewing = ready && preview && preview.scanId === scan.runId && !expired && Number(policy.orphanGraceDays) === savedDays;
  const fastRefresh = active || scanning || scanRequested || Boolean(used);
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => {
      setExpired(true);
      setDialogOpen(false);
      setConfirmation("");
    }, Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview]);

  // Poll only scan counters and the last execution. Measuring the disk and
  // database on every refresh would slow the job we are monitoring.
  useEffect(() => {
    if (!showCleanup || !canManage) return;
    let disposed = false;
    let timer;
    async function refresh() {
      if (!document.hidden) {
        try {
          const result = await readStorageCleanupProgress();
          if (disposed) return;
          if (result.success) setProgress(result.data);
          setProgressError(!result.success);
        } catch {
          if (!disposed) setProgressError(true);
        }
      }
      if (!disposed) timer = setTimeout(refresh, fastRefresh ? 5000 : 30000);
    }
    timer = setTimeout(refresh, fastRefresh ? 1000 : 30000);
    return () => { disposed = true; clearTimeout(timer); };
  }, [showCleanup, canManage, fastRefresh]);

  function controlJob(stop) {
    setMessage(null);
    startTransition(async () => {
      const result = stop ? await stopStorageCleanup(lastCleanup.id) : await startStorageScan();
      if (!result.success) {
        setMessage({ kind: "error", text: result.error });
        return;
      }
      setPreview(null);
      if (!stop) setRequested(scan?.runId || 0);
      else setProgress({ reconciliation: job, execution: {
        ...lastCleanup, configuration: { ...lastCleanup.configuration, cancelRequested: true }
      } });
    });
  }

  const nextExpectedCheck = useMemo(() => {
    if (!scheduler.heartbeatAt || !settings.checkIntervalSeconds) return null;
    return new Date(
      new Date(scheduler.heartbeatAt).getTime() + settings.checkIntervalSeconds * 1000
    ).toISOString();
  }, [scheduler.heartbeatAt, settings.checkIntervalSeconds]);

  function updatePolicy(key, value) {
    setPolicy((current) => ({ ...current, [key]: value }));
  }

  function savePolicy(event) {
    event.preventDefault();
    setMessage(null);
    startTransition(async () => {
      const result = await saveStorageMaintenanceSettings({
        warningPercent: Number(policy.warningPercent),
        criticalPercent: Number(policy.criticalPercent),
        checkIntervalSeconds: Number(policy.checkMinutes) * 60,
        staleAfterSeconds: Number(policy.staleMinutes) * 60,
        alertCooldownSeconds: Number(policy.cooldownMinutes) * 60,
        orphanGraceSeconds: Number(policy.orphanGraceDays) * 86400,
        emailEnabled: policy.emailEnabled,
        emailRecipients: policy.emailRecipients
          .split(/[;,\n]/)
          .map((value) => value.trim())
          .filter(Boolean),
        webhookEnabled: policy.webhookEnabled,
        cleanupEnabled: false,
        automaticCategories: [],
      });
      if (!result.success) {
        setMessage({ kind: "error", text: result.error });
        return;
      }
      setPreview(null);
      setMessage({ kind: "success", text: "Storage maintenance settings saved." });
      router.refresh();
    });
  }

  function replaceWebhook() {
    setWebhookMessage(null);
    startTransition(async () => {
      const result = await replaceStorageMaintenanceWebhookDestination({
        webhookUrl: webhookReplacement.trim(),
      });
      if (!result.success) {
        setWebhookMessage({ kind: "error", text: result.error });
        return;
      }
      setWebhookConfigured(result.data.webhookConfigured === true);
      setWebhookReplacement("");
      setWebhookMessage({ kind: "success", text: "Maintenance webhook destination replaced." });
      router.refresh();
    });
  }

  function testEmail() {
    setEmailMessage(null);
    startTransition(async () => {
      const result = await testStorageMaintenanceEmailRecipients({
        recipients: policy.emailRecipients,
      });
      if (!result.success) {
        setEmailMessage({ kind: "error", text: result.error });
        return;
      }
      setEmailMessage({
        kind: "success",
        text: `SMTP accepted ${result.data.acceptedCount} test recipient(s); ${result.data.rejectedCount} rejected.`,
      });
    });
  }

  function testWebhook() {
    setWebhookMessage(null);
    startTransition(async () => {
      const result = await testStorageMaintenanceWebhookDestination({
        webhookUrl: webhookReplacement.trim(),
      });
      if (!result.success) {
        setWebhookMessage({ kind: "error", text: result.error });
        return;
      }
      setWebhookMessage({
        kind: "success",
        text: result.data.usedSavedDestination
          ? "Test delivered to the saved maintenance webhook destination."
          : "Test delivered to the replacement destination; it has not been saved.",
      });
    });
  }

  function clearWebhook() {
    if (!window.confirm("Clear the saved maintenance webhook destination and disable webhook maintenance alerts? Queued deliveries will be retired, but a request already in flight may still finish.")) return;
    setWebhookMessage(null);
    startTransition(async () => {
      const result = await clearStorageMaintenanceWebhookDestination();
      if (!result.success) {
        setWebhookMessage({ kind: "error", text: result.error });
        return;
      }
      setWebhookConfigured(false);
      setWebhookReplacement("");
      updatePolicy("webhookEnabled", false);
      setWebhookMessage({ kind: "success", text: "Maintenance webhook destination cleared and alerts disabled." });
      router.refresh();
    });
  }

  function createPreview() {
    setMessage(null);
    startTransition(async () => {
      const result = await previewStorageCleanup();
      if (!result.success) {
        setMessage({ kind: "error", text: result.error });
        return;
      }
      setExpired(false);
      setPreview(result.data);
      setConfirmation("");
    });
  }

  function executePreview() {
    if (!reviewing) return;
    setMessage(null);
    startTransition(async () => {
      const result = await runConfirmedStorageCleanup({ previewToken: preview.previewToken, confirmation });
      setDialogOpen(false);
      setPreview(null);
      setConfirmation("");
      if (!result.success) {
        setMessage({ kind: "error", text: result.error });
        return;
      }
      setProgress({ reconciliation: job, execution: {
        id: result.data.runId, status: result.data.status, triggerType: "manual",
        candidateCount: preview.candidateCount, sourceReconciliationRunId: preview.scanId,
        configuration: { background: true }, reclaimedBytes: 0,
      } });
    });
  }

  function activateAutomaticCleanup() {
    setMessage(null);
    startTransition(async () => {
      const result = await setAutomaticStorageCleanupApproval({
        enabled: true,
        confirmation: automaticConfirmation,
        intervalSeconds: 86400,
        graceSeconds: Math.max(7, savedDays) * 86400,
      });
      if (!result.success) { setMessage({ kind: "error", text: result.error }); return; }
      setAutomaticConfirmation("");
      setMessage({ kind: "success", text: `Automatic derived-orphan cleanup approved as revision ${result.data.revision}.` });
      router.refresh();
    });
  }

  function disableAutomaticCleanup() {
    setMessage(null);
    startTransition(async () => {
      const result = await setAutomaticStorageCleanupApproval({ enabled: false });
      if (!result.success) { setMessage({ kind: "error", text: result.error }); return; }
      setMessage({ kind: "success", text: "Automatic derived-orphan cleanup disabled." });
      router.refresh();
    });
  }

  function acknowledgeAutomaticFailure() {
    setMessage(null);
    startTransition(async () => {
      const result = await acknowledgeAutomaticStorageCleanupFailure({ confirmation: acknowledgement });
      if (!result.success) { setMessage({ kind: "error", text: result.error }); return; }
      setAcknowledgement("");
      setMessage({ kind: "success", text: "Automatic cleanup suspension acknowledged after fresh reconciliation." });
      router.refresh();
    });
  }

  return (
    <div className="max-w-5xl space-y-4">
      {showMonitoring && (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <BellRing className="h-5 w-5 text-primary" aria-hidden="true" />
                Storage monitoring policy
              </CardTitle>
              <CardDescription className="mt-2">
                Configure capacity health, scheduler liveness, and rate-limited maintenance destinations.
              </CardDescription>
            </div>
            <Badge variant={overview?.severity === "critical" ? "destructive" : "secondary"}>
              {overview?.severity || "unknown"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form className="space-y-5" onSubmit={savePolicy}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-2">
                <Label htmlFor="storage-warning">Warning %</Label>
                <Input id="storage-warning" type="number" min="1" max="98.9" step="0.1" value={policy.warningPercent} onChange={(event) => updatePolicy("warningPercent", event.target.value)} disabled={!canManage || isPending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="storage-critical">Critical %</Label>
                <Input id="storage-critical" type="number" min="2" max="99.9" step="0.1" value={policy.criticalPercent} onChange={(event) => updatePolicy("criticalPercent", event.target.value)} disabled={!canManage || isPending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="storage-check-minutes">Check every (min)</Label>
                <Input id="storage-check-minutes" type="number" min="1" max="1440" value={policy.checkMinutes} onChange={(event) => updatePolicy("checkMinutes", event.target.value)} disabled={!canManage || isPending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="storage-stale-minutes">Stale after (min)</Label>
                <Input id="storage-stale-minutes" type="number" min="2" max="10080" value={policy.staleMinutes} onChange={(event) => updatePolicy("staleMinutes", event.target.value)} disabled={!canManage || isPending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="storage-cooldown-minutes">Alert cooldown (min)</Label>
                <Input id="storage-cooldown-minutes" type="number" min="5" max="43200" value={policy.cooldownMinutes} onChange={(event) => updatePolicy("cooldownMinutes", event.target.value)} disabled={!canManage || isPending} />
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-medium"><Mail className="h-4 w-4" aria-hidden="true" />Email alerts</div>
                  <Badge variant={emailReady ? "secondary" : "outline"}>{emailReady ? "Ready" : "Setup required"}</Badge>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={policy.emailEnabled} onChange={(event) => updatePolicy("emailEnabled", event.target.checked)} disabled={!canManage || isPending || (!emailReady && !policy.emailEnabled)} />
                  Send maintenance alerts through the configured SMTP integration
                </label>
                {!emailReady && <p className="text-xs text-muted-foreground">Enable and complete the <Link href="/settings/integrations/email" className="text-primary underline-offset-4 hover:underline">Email integration</Link> before enabling maintenance email alerts.</p>}
                <Label htmlFor="storage-alert-recipients">Recipients</Label>
                <Input id="storage-alert-recipients" type="text" value={policy.emailRecipients} onChange={(event) => updatePolicy("emailRecipients", event.target.value)} placeholder="owner@example.com, ops@example.com" disabled={!canManage || isPending} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={testEmail} disabled={!canManage || isPending || !emailReady || !policy.emailRecipients.trim()}>Test email</Button>
                </div>
                {emailMessage && (
                  <p className={`rounded-md border p-3 text-sm ${noticeClass(emailMessage.kind)}`} role="status">
                    {emailMessage.text}
                  </p>
                )}
              </div>
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-medium"><Webhook className="h-4 w-4" aria-hidden="true" />Webhook alerts</div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={webhookReady ? "secondary" : "outline"}>{webhookReady ? "Integration ready" : "Setup required"}</Badge>
                    <Badge variant="outline">{webhookConfigured ? "Destination configured" : "No destination"}</Badge>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={policy.webhookEnabled} onChange={(event) => updatePolicy("webhookEnabled", event.target.checked)} disabled={!canManage || isPending || (!webhookReady && !policy.webhookEnabled) || (!webhookConfigured && !policy.webhookEnabled)} />
                  Send HMAC-signed maintenance JSON through the configured webhook integration
                </label>
                {!webhookReady && <p className="text-xs text-muted-foreground">Enable the <Link href="/settings/integrations/webhook" className="text-primary underline-offset-4 hover:underline">Webhook integration</Link> and configure its signing secret before setting a maintenance destination.</p>}
                <Label htmlFor="storage-alert-webhook-replacement">Maintenance-specific destination URL</Label>
                <Input id="storage-alert-webhook-replacement" type="url" value={webhookReplacement} onChange={(event) => setWebhookReplacement(event.target.value)} placeholder="https://automation.example.com/alpr-maintenance" autoComplete="off" disabled={!canManage || isPending || !webhookReady} />
                <p className="text-xs text-muted-foreground">
                  The saved URL is write-only and is never returned to this page. Enter a URL only to test or replace it.
                </p>
                <p className="text-xs text-muted-foreground">
                  Replace uses the new destination for queued alerts; Clear retires them. A request already in flight during either change may still finish at the prior destination.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={replaceWebhook} disabled={!canManage || isPending || !webhookReady || !webhookReplacement.trim()}>Replace</Button>
                  <Button type="button" variant="outline" size="sm" onClick={testWebhook} disabled={!canManage || isPending || !webhookReady || (!webhookConfigured && !webhookReplacement.trim())}>Test</Button>
                  <Button type="button" variant="outline" size="sm" onClick={clearWebhook} disabled={!canManage || isPending || !webhookConfigured}>Clear</Button>
                </div>
                {webhookMessage && (
                  <p className={`rounded-md border p-3 text-sm ${noticeClass(webhookMessage.kind)}`} role="status">
                    {webhookMessage.text}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm">
              Monitoring policy saves never activate deletion. Cleanup safety and approval remain separate on the Cleanup tab.
            </div>

            <Button type="submit" disabled={!canManage || isPending}>
              {isPending ? "Saving" : "Save monitoring policy"}
            </Button>
          </form>
        </CardContent>
      </Card>
      )}

      {view !== "storage" && message && (
        <p role="status" className={`rounded-md border p-3 text-sm ${noticeClass(message.kind)}`}>{message.text}</p>
      )}

      {showCleanup && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />Free up space</CardTitle>
            <CardDescription>
              Remove unused generated images under <code>derived/</code>. Plate reads, original photos, thumbnails and backups stay in place.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            {progressError && <p role="alert" className="text-destructive">Progress could not refresh. Retrying automatically.</p>}
            {!canManage && <p>Ask an administrator with maintenance access to run cleanup.</p>}
            <section className="space-y-2">
              <h3 className="font-semibold">1. Scan storage</h3>
              {scanRequested ? <p role="status">Scan requested. The scheduler normally starts it within a minute. You can leave this page.</p>
                : scanning ? (
                  <div role="status" className="space-y-1">
                    <p className="font-medium">{scan.phase === "filesystem" ? "Scanning files" : "Checking database paths"} · {scan.filesScanned.toLocaleString()} files · {scan.referencesChecked.toLocaleString()} paths checked</p>
                    <p>{scan.orphanFiles.toLocaleString()} possible unused files ({formatBytes(scan.orphanBytes)}) so far. Totals grow as the scan progresses. Database path checks start after the file count. This scan deletes nothing.</p>
                  </div>
                ) : scan?.status === "failed" || scan?.errorCount > 0 ? (
                  <p className="text-destructive">Scan incomplete or affected by errors ({scan.errorCount}). Check storage access and the scan details below, then scan again.</p>
                ) : used ? <p>{active ? "This cleanup uses the last completed scan." : "The last scan has already been used. Waiting for a new scan."}</p>
                  : ready ? <p>Scan completed {formatDate(scan.completedAt, timeZone)} · {scan.filesScanned.toLocaleString()} files checked. You can preview now.</p>
                    : <p>Scan for unused files first. You can leave this page while the scan runs.</p>}
              {job?.enabled === false && <p className="text-destructive">The storage scanner is disabled. Enable it to start a new scan.</p>}
              <Button type="button" variant="outline" disabled={!canManage || !job?.enabled || isPending || scanning || active || scanRequested} onClick={() => controlJob(false)}>
                {scan ? "Scan again" : "Start scan"}
              </Button>
            </section>
            <section className="space-y-2 border-t pt-4">
              <h3 className="font-semibold">2. Preview eligible files</h3>
              <p>Only generated files at least {savedDays} {savedDays === 1 ? "day" : "days"} old with no database references qualify. The preview deletes nothing.</p>
              {Number(policy.orphanGraceDays) !== savedDays && <p>Save your age change below before previewing.</p>}
              <Button type="button" variant="outline" disabled={!canManage || isPending || !ready || Number(policy.orphanGraceDays) !== savedDays} onClick={createPreview}>
                <Play className="mr-2 h-4 w-4" aria-hidden="true" />Run cleanup preview
              </Button>
              {preview && !reviewing && <p>The preview expired or the scan changed. Run another preview when the scan is ready.</p>}
              {reviewing && <p className="rounded-md bg-muted p-3 font-medium" role="status">
                {preview.candidateCount ? <>{preview.candidateCount.toLocaleString()} eligible files · Up to {formatBytes(preview.candidateBytes)} recoverable. Expires {formatDate(preview.expiresAt, timeZone)}.</>
                  : "Nothing to remove. Files may still be in use, too new, or outside the generated images folder."}
              </p>}
            </section>
            <section className="space-y-2 border-t pt-4">
              <h3 className="font-semibold">3. Confirm and track cleanup</h3>
              <p>One confirmation covers the preview. Cleanup runs in small batches in the background even if you close this page. Changed or newly referenced files are skipped.</p>
              {!active && <Button type="button" variant="destructive" disabled={!canManage || isPending || !reviewing || !preview?.candidateCount} onClick={() => setDialogOpen(true)}>
                Review and confirm cleanup
              </Button>}
              {lastCleanup && <div className="space-y-2 rounded-lg border p-3" role="status">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{lastCleanup.triggerType === "manual" ? "Manual" : "Automatic"} cleanup #{lastCleanup.id}</span>
                  <Badge variant={lastCleanup.status === "failed" ? "destructive" : "secondary"}>{stopping ? "Stopping" : active && processed ? "In progress" : lastCleanup.status}</Badge>
                </div>
                {lastCleanup.configuration?.background && <>
                  <progress aria-label="Cleanup progress" className="w-full accent-primary" value={processed} max={lastCleanup.candidateCount || 1} />
                  <p>{processed.toLocaleString()} of {lastCleanup.candidateCount.toLocaleString()} checked · {deleted.toLocaleString()} removed · {skipped.toLocaleString()} skipped</p>
                </>}
                <p>Reclaimed {formatBytes(lastCleanup.reclaimedBytes)}{lastCleanup.completedAt && <> · {formatDate(lastCleanup.completedAt, timeZone)} · {formatDuration(lastCleanup.durationMs)}</>}</p>
                {lastCleanup.lastError && <p className="text-destructive">{lastCleanup.lastError}</p>}
                {active && lastCleanup.configuration?.background && <>
                  <Button type="button" variant="outline" disabled={!canManage || stopping || isPending} onClick={() => controlJob(true)}>Stop cleanup</Button>
                  <p className="text-muted-foreground">Stopping finishes the current batch. Files already removed cannot be restored here.</p>
                </>}
              </div>}
            </section>
          </CardContent>
        </Card>
      )}

      {showCleanup && (
      <Card>
        <CardHeader>
          <CardTitle>Minimum file age</CardTitle>
          <CardDescription>Set the minimum file age for a manual preview. Existing automatic approvals keep their own minimum age.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={savePolicy}>
            <div className="max-w-xs space-y-2">
              <Label htmlFor="storage-orphan-grace">Minimum age in days</Label>
              <Input id="storage-orphan-grace" type="number" min="1" max="365" value={policy.orphanGraceDays} onChange={(event) => updatePolicy("orphanGraceDays", event.target.value)} disabled={!canManage || isPending} />
            </div>
            <p className="rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm">
              After saving, run a new preview to see which files qualify.
            </p>
            <Button type="submit" disabled={!canManage || isPending}>
              {isPending ? "Saving" : "Save minimum age"}
            </Button>
          </form>
        </CardContent>
      </Card>
      )}

      {showCleanup && (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Automatic derived-orphan cleanup</CardTitle>
              <CardDescription className="mt-2">Default off, separately approved, and independent from manual cleanup.</CardDescription>
            </div>
            <Badge variant={automaticState?.circuitBreakerOpen ? "destructive" : automatic.enabled ? "secondary" : "outline"}>
              {automaticState?.circuitBreakerOpen ? "Suspended" : automatic.enabled ? "Approved" : "Disabled"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-muted-foreground">Approval revision</p><p className="font-medium">{automaticApproval?.revision ?? "None"}</p></div>
            <div><p className="text-muted-foreground">Approved by user</p><p className="font-medium">{automaticApproval?.actorUserId ?? "Not approved"}</p></div>
            <div><p className="text-muted-foreground">Next eligible run</p><p className="font-medium">{formatDate(automaticState?.nextRunAt, timeZone)}</p></div>
            <div><p className="text-muted-foreground">Source reconciliation</p><p className="font-medium">{automaticState?.sourceReconciliationRunId ?? "Not used"}</p></div>
            <div><p className="text-muted-foreground">Approved minimum age</p><p className="font-medium">{automaticApproval?.enabled ? automaticGraceDays + " days" : "No active approval"}</p></div>
            <div><p className="text-muted-foreground">Minimum interval</p><p className="font-medium">{automaticIntervalHours} hour(s)</p></div>
          </div>
          <p>{automatic.reason}</p>
          {automatic.enabled && !ready && <p>Automatic cleanup waits for an unused, error-free scan and its next eligible run.</p>}
          <p className="text-xs text-muted-foreground">
            Automatic cleanup handles up to 100 files or 1 GiB per run, with at least {automaticIntervalHours} hours between runs. It stops taking new files after five minutes. For a large backlog, use the manual preview above. Automatic cleanup requires a successful scan from the last eight days and checks file safety and database references again before deletion.
          </p>
          {!automaticApproval?.enabled && !automaticState?.circuitBreakerOpen && (
            <div className="space-y-2 rounded-md border p-3">
              <p>Approving now sets a minimum age of {Math.max(7, savedDays)} days and an interval of 24 hours.</p>
              <Label htmlFor="automatic-cleanup-confirmation">Type {automatic.activationConfirmation}</Label>
              <Input id="automatic-cleanup-confirmation" value={automaticConfirmation} onChange={(event) => setAutomaticConfirmation(event.target.value)} disabled={!canApproveAutomaticCleanup || isPending} autoComplete="off" />
              <Button type="button" variant="destructive" onClick={activateAutomaticCleanup} disabled={!canApproveAutomaticCleanup || isPending || automaticConfirmation !== automatic.activationConfirmation}>Activate automatic derived-orphan cleanup</Button>
            </div>
          )}
          {automaticApproval?.enabled && (
            <Button type="button" variant="outline" onClick={disableAutomaticCleanup} disabled={!canApproveAutomaticCleanup || isPending}>Disable automatic cleanup</Button>
          )}
          {automaticState?.circuitBreakerOpen && (
            <div className="space-y-2 rounded-md border border-destructive/40 p-3">
              <p className="text-destructive">{automaticState.circuitBreakerReason || "Cleanup stopped on a failure."}</p>
              <p className="text-xs text-muted-foreground">A new successful reconciliation must finish after this suspension before acknowledgement succeeds.</p>
              <Label htmlFor="automatic-cleanup-acknowledgement">Type {automatic.acknowledgementConfirmation}</Label>
              <Input id="automatic-cleanup-acknowledgement" value={acknowledgement} onChange={(event) => setAcknowledgement(event.target.value)} disabled={!canApproveAutomaticCleanup || isPending} autoComplete="off" />
              <Button type="button" variant="destructive" onClick={acknowledgeAutomaticFailure} disabled={!canApproveAutomaticCleanup || isPending || acknowledgement !== automatic.acknowledgementConfirmation}>Acknowledge suspension</Button>
            </div>
          )}
          {!canApproveAutomaticCleanup && <p className="text-xs text-muted-foreground">Only Administrators with the automatic-cleanup approval permission can change this state.</p>}
        </CardContent>
      </Card>
      )}

      {showCleanup && (
      <Card>
        <CardHeader>
          <CardTitle>PostgreSQL maintenance observability</CardTitle>
          {postgres.serverVersion && <p className="text-sm">Running PostgreSQL {postgres.serverVersion}</p>}
          <CardDescription>Read-only statistics. This application does not execute VACUUM, ANALYZE, backup, or restore commands.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {postgres.available ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div><p className="text-muted-foreground">Dead tuples</p><p className="font-medium">{postgres.deadTuples?.toLocaleString?.() ?? 0}</p></div>
                <div><p className="text-muted-foreground">Live tuples</p><p className="font-medium">{postgres.liveTuples?.toLocaleString?.() ?? 0}</p></div>
                <div><p className="text-muted-foreground">Last autovacuum</p><p className="font-medium">{formatDate(postgres.lastAutovacuumAt, timeZone)}</p></div>
                <div><p className="text-muted-foreground">Last autoanalyze</p><p className="font-medium">{formatDate(postgres.lastAutoanalyzeAt, timeZone)}</p></div>
                <div><p className="text-muted-foreground">Transaction ID age</p><p className="font-medium">{postgres.transactionIdAge?.toLocaleString?.() ?? "Unavailable"} / {postgres.freezeMaxAge?.toLocaleString?.() ?? "Unavailable"}</p></div>
              </div>
              {(postgres.tables || []).filter((table) => table.needsAttention).map((table) => (
                <p key={`${table.schema}.${table.table}`} className="rounded-md border border-amber-500/40 p-2 text-amber-700 dark:text-amber-300">
                  {table.schema}.{table.table}: {table.deadTuples.toLocaleString()} dead tuples ({table.deadPercent}%).
                </p>
              ))}
            </>
          ) : <p className="text-muted-foreground">PostgreSQL statistics are unavailable.</p>}
        </CardContent>
      </Card>
      )}

      {showCleanup && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-primary" aria-hidden="true" />Maintenance runtime</CardTitle>
            <CardDescription>Heartbeat and recent alert-delivery state.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Scheduler</span><Badge variant={scheduler.status === "stale" || scheduler.status === "missing" ? "destructive" : "secondary"}>{scheduler.status || "unknown"}</Badge></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Last heartbeat</span><span className="text-right font-medium">{formatDate(scheduler.heartbeatAt, timeZone)}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Next expected check</span><span className="text-right font-medium">{formatDate(nextExpectedCheck, timeZone)}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Tracked alert states</span><span className="font-medium">{alertStates.length}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Suppressed repeats</span><span className="font-medium">{suppressedAlerts}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Pending/retrying alerts</span><span className="font-medium">{alertDeliveries.filter((item) => ["pending", "retry", "processing"].includes(item.status)).length}</span></div>
            <div className="flex justify-between gap-4"><span className="text-muted-foreground">Dead alert deliveries</span><span className="font-medium">{alertDeliveries.filter((item) => item.status === "dead").length}</span></div>
            {scheduler.lastError && <p className="rounded-md border border-destructive/40 p-3 text-destructive">{scheduler.lastError}</p>}
            {failedAlert?.lastError && <p className="rounded-md border border-destructive/40 p-3 text-destructive">Alert delivery failed: {failedAlert.lastError}</p>}
            <p className="text-xs text-muted-foreground">
              A stale loop can be detected while the application is alive. Application service or computer outages still need an external uptime monitor.
            </p>
          </CardContent>
        </Card>
      )}

      {showCleanup && <Dialog open={dialogOpen && Boolean(reviewing)} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" />Confirm derived-file cleanup</DialogTitle>
            <DialogDescription>
              Permanently remove up to {preview?.candidateCount?.toLocaleString() || 0} unused generated files ({formatBytes(preview?.candidateBytes)}) from preview #{preview?.runId}. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="storage-cleanup-confirmation">
              Type {preview?.confirmationPhrase || overview?.confirmationPhrase}
            </Label>
            <Input id="storage-cleanup-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" disabled={isPending} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={isPending}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={executePreview} disabled={!canManage || isPending || !reviewing || confirmation !== preview?.confirmationPhrase}>
              {isPending ? "Starting cleanup" : "Start background cleanup"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </div>
  );
}
