import pins from "../scripts/windows/setup-prerequisites.json" with { type: "json" };

// Report what is actually running, including after a legacy updater installs
// a new app without touching the server. Only the worker can perform a patch.
export async function windowsPostgresStatus(snapshot, getPool) {
  if (snapshot.deploymentProfile !== "windows-native") return null;
  const target = pins.postgresql.version;
  const unknown = { target, installed: null, available: false };
  if (snapshot.busy) return unknown;
  try {
    const pool = await getPool();
    const { rows } = await pool.query("SHOW server_version_num");
    const raw = rows[0]?.server_version_num;
    if (!/^17\d{4}$/.test(raw)) return unknown;
    const minor = Number(raw.slice(2));
    return { installed: "17." + minor, target, available: minor < Number(target.split(".")[1]) };
  } catch { return unknown; }
}
