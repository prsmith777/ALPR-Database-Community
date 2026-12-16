import packageJson from "../package.json" with { type: "json" };

import builtReleaseMetadata from "./built-release-metadata.mjs";
import { HELP_MANUAL } from "./help-manual.mjs";

export const CURRENT_RELEASE_NOTES = Object.freeze({
  title: "Background cleanup and installation fixes",
  publishedAt: "2026-12-16",
  items: Object.freeze([
    "Open Settings → Storage & Privacy → Cleanup to scan, preview and confirm one background cleanup. Track reclaimed space or stop after the current batch. Existing automatic approvals keep their limits.",
    "Speed up large scans and file checks with indexed database references. The migration runs automatically. Allow extra time and disk space on first startup.",
    "Fix Windows Setup when the FFmpeg download returns 404. Setup identifies the failed prerequisite and checks the download before installation.",
    "Update security dependencies including Next.js 15.5.31. Use PostgreSQL 17.12 in bundled Compose and Windows Setup. On Windows, use graphical Setup for this upgrade to update the bundled database. The in-app updater only updates the application.",
    "See User Guide 3.32 for cleanup steps and the update guide for PostgreSQL maintenance.",
  ]),
});

function boundedText(value, fallback, maxLength = 80) {
  const text = String(value ?? "").trim();
  if (!text || /[\r\n\0]/.test(text)) return fallback;
  return text.slice(0, maxLength);
}

export function normalizeReleaseSha(value) {
  const sha = String(value ?? "").trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha : null;
}

export function releaseShaFromImage(value) {
  const image = String(value ?? "").trim();
  const match = image.match(/:([0-9a-f]{7,40})$/i);
  return normalizeReleaseSha(match?.[1]);
}

export function getReleaseInfo(env = process.env, buildMetadata = builtReleaseMetadata) {
  const explicitSha = normalizeReleaseSha(env.ALPR_RELEASE_SHA);
  const imageSha = releaseShaFromImage(env.ALPR_RELEASE_IMAGE || env.ALPR_APP_IMAGE);
  const builtSha = normalizeReleaseSha(buildMetadata?.gitSha);

  return {
    version: boundedText(packageJson.version, "unknown", 40),
    manualVersion: boundedText(HELP_MANUAL.manualVersion, "unknown", 40),
    manualUpdatedAt: boundedText(HELP_MANUAL.updatedAt, "unknown", 80),
    gitSha: explicitSha || imageSha || builtSha || null,
    channel: boundedText(
      env.ALPR_RELEASE_CHANNEL,
      boundedText(buildMetadata?.channel, "self-hosted", 40),
      40
    ),
    source: explicitSha
      ? "environment"
      : imageSha
        ? "commit-pinned image"
        : builtSha
          ? "built commit"
          : "not provided",
    notes: CURRENT_RELEASE_NOTES,
    readOnly: true,
  };
}

export const releaseInfoInternals = Object.freeze({ boundedText });
