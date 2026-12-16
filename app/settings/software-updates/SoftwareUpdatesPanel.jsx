"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  CheckCircle2,
  DownloadCloud,
  Loader2,
  RefreshCw,
  RotateCcw,
  ServerCog,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { requestSoftwareUpdate } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { confirmationForCommunityUpdate } from "@/lib/community-update-shape.mjs";
import {
  availableReleaseLabel,
  shouldReloadForRunningRelease,
  softwareUpdateWorkflow,
  softwareUpdateReloadUrl,
} from "@/lib/software-update-browser.mjs";

const MANUAL_CHECKS = Object.freeze([
  "I signed in successfully.",
  "Dashboard and database search work.",
  "A test plate read was ingested.",
  "Plate and vehicle images display.",
  "ALPR remained healthy after a restart.",
]);

const COMMUNITY_RELEASE_BASE_URL = "https://github.com/prsmith777/ALPR-Database-Community/releases/tag/";
const WINDOWS_UPDATE_GUIDE_URL = "https://github.com/prsmith777/ALPR-Database-Community/blob/main/docs/WINDOWS_NATIVE.md#native-maintenance";
const COMMUNITY_UPDATE_GUIDE_URL = "https://github.com/prsmith777/ALPR-Database-Community/blob/main/docs/UPDATES.md";

const ROLLBACK_STATES = new Set([
  "applying",
  "apply-failed",
  "validating",
  "validation-failed",
  "ready-for-acceptance",
  "accepted",
  "rolling-back",
  "rollback-failed",
]);

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function StatusBadge({ snapshot, workflow }) {
  if (!snapshot.agent.online) {
    return <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">Agent offline</span>;
  }
  if (snapshot.busy) {
    return <span className="rounded-full bg-blue-500/15 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-300">Operation in progress</span>;
  }
  if (workflow.pendingAcceptance) {
    return <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">Acceptance required</span>;
  }
  return <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">Ready</span>;
}

function WorkflowBanner({ snapshot, state, workflow, activeUpdateTag }) {
  if (snapshot.deploymentProfile === "windows-native" && !snapshot.agent.online) {
    return (
      <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <p className="font-semibold">Windows update service is offline</p>
        <p className="mt-2 text-sm text-muted-foreground">Run the latest Community Windows installer once to enable updates on an older installation. It preserves your database, images and settings. If updates were already enabled, check the ALPR Community Updater service. <a href={WINDOWS_UPDATE_GUIDE_URL} target="_blank" rel="noreferrer" className="underline">Windows update instructions</a></p>
      </div>
    );
  }
  if (!snapshot.agent.online) {
    return (
      <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200"><TriangleAlert className="h-5 w-5" /> Host update agent is offline</p>
        <p className="mt-2 text-sm text-muted-foreground">Start the restricted host agent before checking, installing, accepting, or rolling back an update.</p>
      </div>
    );
  }
  if (snapshot.busy) {
    return (
      <div role="status" className="rounded-lg border border-blue-500/40 bg-blue-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-blue-800 dark:text-blue-200"><Loader2 className="h-5 w-5 animate-spin" /> Update operation in progress</p>
        <p className="mt-2 text-sm text-muted-foreground">Keep this page open. ALPR may restart, and the page will reconnect automatically.</p>
      </div>
    );
  }
  if (workflow.pendingAcceptance) {
    return (
      <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200"><TriangleAlert className="h-5 w-5" /> Update installed — acceptance required</p>
        <p className="mt-2 text-sm text-foreground"><strong>{activeUpdateTag}</strong> passed Technical system checks. Complete the five real-use checks below, then select <strong>Accept update</strong>. {snapshot.postgres?.available ? "You can update PostgreSQL below before accepting. Run the real-use checks after the database restarts." : "Accept or roll back this release before installing another application version."}</p>
      </div>
    );
  }
  if (workflow.technicalChecksFailed) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-destructive"><TriangleAlert className="h-5 w-5" /> Technical system checks need attention</p>
        <p className="mt-2 text-sm text-foreground">Run the checks again after correcting the reported problem, or roll back to the previous release.</p>
      </div>
    );
  }
  if (workflow.unfinishedUpdate) {
    return (
      <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200"><TriangleAlert className="h-5 w-5" /> Finish the current update first</p>
        <p className="mt-2 text-sm text-foreground">The previous update is still recorded as <strong>{state?.updaterStatus || "unfinished"}</strong>. Complete its required action or roll it back before installing another release.</p>
      </div>
    );
  }
  if (workflow.acceptedNow) {
    return (
      <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-5 w-5" /> {activeUpdateTag} accepted — update complete</p>
        <p className="mt-2 text-sm text-muted-foreground">The release is now complete. Its previous-version rollback copy remains available for the configured retention period.</p>
      </div>
    );
  }
  if (workflow.updateAvailable) {
    return (
      <div role="status" className="rounded-lg border border-blue-500/40 bg-blue-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-blue-800 dark:text-blue-200"><DownloadCloud className="h-5 w-5" /> {state.targetTag} is ready to install</p>
        <p className="mt-2 text-sm text-muted-foreground">Review the target below. ALPR will create a verified rollback backup before changing the installed release.</p>
      </div>
    );
  }
  if (state?.operation === "check" && state?.phase === "succeeded") {
    return (
      <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-5 w-5" /> ALPR is up to date</p>
        <p className="mt-2 text-sm text-muted-foreground">No newer stable Community release is available.</p>
      </div>
    );
  }
  return (
    <div role="status" className="rounded-lg border bg-muted/30 p-4">
      <p className="font-semibold">Start by checking for updates</p>
      <p className="mt-2 text-sm text-muted-foreground">Checking is read-only. Nothing is installed and ALPR is not restarted.</p>
    </div>
  );
}

function WorkflowSteps({ workflow }) {
  const steps = ["Check", "Install", "Technical system checks", "Accept"];
  return (
    <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="Software update progress">
      {steps.map((label, index) => {
        const number = index + 1;
        const done = workflow.complete || number < workflow.currentStep;
        const current = !workflow.complete && number === workflow.currentStep;
        return (
          <li
            key={label}
            aria-current={current ? "step" : undefined}
            className={`border-t-4 pt-2 text-sm ${done ? "border-emerald-500 text-emerald-700 dark:text-emerald-300" : current ? "border-primary font-semibold text-foreground" : "border-muted text-muted-foreground"}`}
          >
            {done ? <CheckCircle2 className="mr-1 inline h-4 w-4" /> : null}{number}. {label}
          </li>
        );
      })}
    </ol>
  );
}

function ConfirmationAction({ title, description, operation, target = null, databaseOnly = false, buttonLabel, variant = "default", disabled, onSubmit }) {
  const confirmation = confirmationForCommunityUpdate(operation, target);
  // Older Windows agents accept only exact-tag requests. Keep the human
  // confirmation specific to the operation that will actually run.
  const phrase = databaseOnly ? "UPDATE POSTGRESQL" : confirmation;
  const [value, setValue] = useState("");
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div>
        <h3 className="font-medium">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <label className="block text-xs font-medium text-muted-foreground">
        Type <code className="select-all font-mono text-foreground">{phrase}</code> to continue.
      </label>
      <Input value={value} onChange={(event) => setValue(event.target.value)} autoComplete="off" spellCheck={false} />
      <Button
        type="button"
        variant={variant}
        disabled={disabled || value !== phrase}
        onClick={() => {
          onSubmit({ operation, target, confirmation: databaseOnly ? confirmation : value });
          setValue("");
        }}
      >
        {operation === "rollback" ? <RotateCcw /> : operation === "cleanup" ? <Trash2 /> : <DownloadCloud />}
        {buttonLabel}
      </Button>
    </div>
  );
}

export default function SoftwareUpdatesPanel({ initialSnapshot, release }) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [error, setError] = useState(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [manualChecks, setManualChecks] = useState(() => MANUAL_CHECKS.map(() => false));
  const [pending, startTransition] = useTransition();
  const reloadingForRelease = useRef(false);

  const refresh = useCallback(async () => {
    if (reloadingForRelease.current) return;
    try {
      const response = await fetch("/api/software-updates/status", {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Software update status request failed");
      const result = await response.json();
      if (!result?.success || !result.snapshot) throw new Error("Software update status response is invalid");

      if (shouldReloadForRunningRelease(release.version, result.release?.version)) {
        reloadingForRelease.current = true;
        window.location.replace(softwareUpdateReloadUrl(window.location.href, result.release.version));
        return;
      }

      setSnapshot(result.snapshot);
      setReconnecting(false);
    } catch {
      setReconnecting(true);
    }
  }, [release.version]);

  useEffect(() => {
    const timer = window.setInterval(refresh, 4_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const submit = useCallback((input) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await requestSoftwareUpdate(input);
        if (!result.success) setError(result.error);
        await refresh();
      } catch {
        setReconnecting(true);
      }
    });
  }, [refresh]);

  const state = snapshot.state;
  const workflow = softwareUpdateWorkflow(state);
  const target = state?.targetTag || null;
  const available = availableReleaseLabel(state);
  const activeUpdateTag = state?.activeUpdateTag || `v${release.version}`;
  const releaseTag = workflow.unfinishedUpdate || workflow.acceptedNow
    ? activeUpdateTag
    : target || state?.currentTag || `v${release.version}`;
  const lastCheckedAt = state?.operation === "check" && state?.completedAt
    ? state.completedAt
    : null;
  const disabled = pending || snapshot.busy || !snapshot.agent.online;
  const canAccept = workflow.pendingAcceptance;
  const canValidate = workflow.technicalChecksAvailable;
  const canRollback = state?.rollbackPresent && ROLLBACK_STATES.has(state?.updaterStatus);
  const canCleanup = state?.rollbackPresent && (state?.updaterStatus === "accepted" || state?.updaterStatus === "rolled-back");
  const checksComplete = useMemo(() => manualChecks.every(Boolean), [manualChecks]);
  const acceptDisabledReason = !snapshot.agent.online
    ? snapshot.deploymentProfile === "windows-native"
      ? "The Windows updater service is offline. Start it before accepting the update."
      : "The host update agent is offline. Start it before accepting the update."
    : snapshot.busy || pending
      ? "Wait for the current update operation to finish."
      : !checksComplete
        ? "Select all five checks before accepting the update."
        : null;

  return (
    <div className="max-w-5xl space-y-6">
      <WorkflowBanner snapshot={snapshot} state={state} workflow={workflow} activeUpdateTag={activeUpdateTag} />

      {snapshot.postgres && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bundled PostgreSQL</CardTitle>
            <CardDescription aria-live="polite">
              {snapshot.busy ? state?.message || "Waiting for the update service."
                : !snapshot.postgres.installed ? "Unable to verify the running PostgreSQL 17 version."
                : snapshot.postgres.available
                  ? `Running ${snapshot.postgres.installed}. PostgreSQL ${snapshot.postgres.target} is available.`
                  : `Running PostgreSQL ${snapshot.postgres.installed}. No database update needed.`}
            </CardDescription>
          </CardHeader>
          {snapshot.postgres.available && (
            <CardContent className="space-y-3">
              <p className="text-sm">You can update the database here without reinstalling ALPR. Allow time for a backup and a restart. New reads pause while ALPR is offline.</p>
              {workflow.unfinishedUpdate && !workflow.pendingAcceptance ? (
                <p className="text-sm">Finish or recover the current application update first.</p>
              ) : (
                <ConfirmationAction
                  title={`Update PostgreSQL to ${snapshot.postgres.target}`}
                  description="ALPR verifies the download, backs up the database and checks that the same database restarts. This preserves your existing application rollback copy."
                  databaseOnly
                  operation="update"
                  target={`v${release.version}`}
                  buttonLabel="Update PostgreSQL"
                  disabled={disabled}
                  onSubmit={submit}
                />
              )}
            </CardContent>
          )}
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Update progress</CardTitle><CardDescription>Complete each step in order. The page will identify the next required action.</CardDescription></CardHeader>
        <CardContent><WorkflowSteps workflow={workflow} /></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2"><ServerCog className="h-5 w-5" /> Update service</CardTitle>
            <StatusBadge snapshot={snapshot} workflow={workflow} />
          </div>
          <CardDescription>
            {snapshot.deploymentProfile === "windows-native"
              ? "Windows updates include any newer bundled PostgreSQL 17 patch supplied with the selected release. ALPR verifies downloads and creates a recovery backup before restarting."
              : "The web application can request only fixed update operations. A restricted worker on the Linux host owns Git, Docker, backups, migrations, and service restarts."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Installed</p><p className="mt-1 font-mono font-semibold">v{release.version}</p></div>
            <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Latest stable</p><p className="mt-1 font-mono font-semibold">{available}</p></div>
            <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Last checked</p><p className="mt-1 text-sm font-medium">{formatDate(lastCheckedAt)}</p></div>
            <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Agent last seen</p><p className="mt-1 text-sm font-medium">{formatDate(snapshot.agent.lastSeenAt)}</p></div>
          </div>
          <div className="rounded-md border bg-muted/30 p-4 text-sm text-muted-foreground">
            <p>Updates run only when an administrator starts them. Checking for updates does not install or restart anything.</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <a className="font-medium text-primary underline-offset-4 hover:underline" href={`${COMMUNITY_RELEASE_BASE_URL}${releaseTag}`} target="_blank" rel="noreferrer">View {releaseTag} release notes</a>
              <a className="font-medium text-primary underline-offset-4 hover:underline" href={snapshot.deploymentProfile === "windows-native" ? WINDOWS_UPDATE_GUIDE_URL : COMMUNITY_UPDATE_GUIDE_URL} target="_blank" rel="noreferrer">Open the Community update guide</a>
            </div>
          </div>
          {!snapshot.agent.online && snapshot.deploymentProfile !== "windows-native" ? <p className="text-sm text-muted-foreground">On the ALPR host, run <code className="font-mono">./alpr-community agent install</code>. This recovery command also enables startup after reboot and verifies the helper. See the update guide if setup needs attention.</p> : null}
          {reconnecting ? (
            <div className="rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-700 dark:text-blue-300">ALPR may be restarting. This page will reconnect automatically.</div>
          ) : null}
          <Button type="button" variant="outline" disabled={disabled || !workflow.canCheck} onClick={() => submit({ operation: "check" })}>
            {pending || snapshot.busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Check for updates
          </Button>
          {!workflow.canCheck ? <p className="text-sm text-muted-foreground">Finish the current update before checking for another release.</p> : null}
        </CardContent>
      </Card>

      {state ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Latest operation</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-start gap-2">
              {state.phase === "failed" ? <TriangleAlert className="mt-0.5 h-4 w-4 text-destructive" /> : state.phase === "succeeded" ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /> : <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-blue-600" />}
              <div><p className="font-medium capitalize">{state.operation || "Update"}: {state.phase}</p><p className="mt-1 text-muted-foreground">{state.message}</p></div>
            </div>
            {state.completedAt ? <p className="text-xs text-muted-foreground">Completed {formatDate(state.completedAt)}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {error ? <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{error}</div> : null}

      {canValidate && !canAccept ? (
        <Card>
          <CardHeader><CardTitle>Technical system checks</CardTitle><CardDescription>Check database readiness, the exact running release, application health, row counts, and storage inventory. Passing these checks does not accept the release.</CardDescription></CardHeader>
          <CardContent><Button type="button" variant="outline" disabled={disabled} onClick={() => submit({ operation: "validate" })}><ShieldCheck /> Run Technical system checks again</Button></CardContent>
        </Card>
      ) : null}

      {workflow.canInstall ? (
        <Card>
          <CardHeader><CardTitle>Install {target}</CardTitle><CardDescription>{snapshot.deploymentProfile === "windows-native"
            ? "ALPR creates a verified recovery backup before installing the selected Windows release and any bundled PostgreSQL 17 patch. A successful PostgreSQL patch remains installed after an application rollback. If installation or technical checks fail, ALPR restores the previous release and pre-update database automatically. Writes during an unsuccessful update may be discarded. Complete the real-use checks after installation, then accept the update."
            : "A verified database/configuration backup is created before the exact tagged image is built, installed, restarted, and checked. When installation finishes, return to this page and accept the update after completing the five real-use checks. After acceptance, one rollback generation is retained for the configured retention period."}</CardDescription></CardHeader>
          <CardContent>
            <ConfirmationAction title="Install available update" description="ALPR will be briefly unavailable while the host backs up, migrates, restarts, and runs Technical system checks." operation="update" target={target} buttonLabel={`Install ${target}`} disabled={disabled} onSubmit={submit} />
          </CardContent>
        </Card>
      ) : null}

      {canAccept ? (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" /> Finish accepting {activeUpdateTag}</CardTitle><CardDescription>Technical system checks passed. Confirm these five real-use checks, then accept the release to complete the update and unlock future installations.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {MANUAL_CHECKS.map((label, index) => (
                <label key={label} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={manualChecks[index]} onChange={(event) => setManualChecks((current) => current.map((value, itemIndex) => itemIndex === index ? event.target.checked : value))} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <Button type="button" disabled={Boolean(acceptDisabledReason)} onClick={() => submit({ operation: "accept", confirmation: confirmationForCommunityUpdate("accept") })}><CheckCircle2 /> Accept update</Button>
            {acceptDisabledReason ? <p role="status" className="text-sm text-muted-foreground">{acceptDisabledReason}</p> : null}
            <div className="border-t pt-4">
              <p className="mb-2 text-sm font-medium">Troubleshooting only</p>
              <Button type="button" variant="outline" disabled={disabled} onClick={() => submit({ operation: "validate" })}><ShieldCheck /> Run Technical system checks again</Button>
              <p className="mt-2 text-sm text-muted-foreground">Use this only after correcting a reported problem or when support asks you to repeat the checks.</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {canRollback ? (
        <Card className="border-amber-500/40">
          <CardHeader><CardTitle>Rollback</CardTitle><CardDescription>Restore the previous application release, database and configuration. Records written after the update snapshot will be discarded.</CardDescription></CardHeader>
          <CardContent><ConfirmationAction title="Restore the previous release" description="Use this if validation or real-use checks reveal a problem." operation="rollback" buttonLabel="Roll back" variant="destructive" disabled={disabled} onSubmit={submit} /></CardContent>
        </Card>
      ) : null}

      {canCleanup ? (
        <Card>
          <CardHeader><CardTitle>Rollback storage</CardTitle><CardDescription>{state.rollbackEligibleUntil ? `The one-generation rollback copy is retained until ${formatDate(state.rollbackEligibleUntil)}.` : "Remove a rollback copy only when its retention window has ended."}</CardDescription></CardHeader>
          <CardContent><ConfirmationAction title="Remove retained rollback copy" description="The host enforces the retention deadline and removes only updater-owned artifacts." operation="cleanup" buttonLabel="Remove rollback copy" variant="outline" disabled={disabled} onSubmit={submit} /></CardContent>
        </Card>
      ) : null}
    </div>
  );
}
