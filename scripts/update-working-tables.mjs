// Only these four tables shrink during normal sign-in or direction processing.
// Job tables that retain status, audit/ingress history, camera receipts and all
// other tables stay in the protected set. Receipt expiry needs its own ID proof.
const workingTables = new Set([
  "user_sessions",
  "login_attempt_limits",
  "vehicle_direction_reevaluation_queue",
  "vehicle_direction_backfill_failures",
]);

// The Docker updater checks the tables that can shrink at runtime once more
// after migration, before starting the app. Windows checks the entire schema.
export function monitoredCounts(counts) {
  return Object.fromEntries(Object.entries(counts)
    .filter(([name]) => workingTables.has(name) || name === "camera_input_events"));
}

export function classifyCountLosses(decreases, { workersRunning = false } = {}) {
  const losses = [], completedWorkingRows = [];
  for (const decrease of decreases) {
    const expected = workersRunning === true && workingTables.has(decrease.table)
      && /^\d+$/.test(String(decrease.target));
    (expected ? completedWorkingRows : losses).push(decrease);
  }
  return { losses, completedWorkingRows };
}
