import { createHash } from "node:crypto";
import { open, readFile, rm, statfs } from "node:fs/promises";
import path from "node:path";
import { assertRealDirectory } from "./windows-deployment.mjs";
import { hashFile } from "./windows-native-package.mjs";

const MAX_BYTES = 1024 ** 3;

// The request supplies neither a URL nor a version. Only a verified release
// may select the exact EDB archive, and only within the managed major.
export function planPostgresUpdate(server, pin) {
  if (!/^17\d{4}$/.test(server) || !/^17\.(0|[1-9]\d{0,3})$/.test(pin?.version) ||
      !/^[0-9a-f]{64}$/.test(pin.sha256) ||
      !/^https:\/\/get\.enterprisedb\.com\/postgresql\/postgresql-17\.\d+-\d+-windows-x64-binaries\.zip$/.test(pin.url) ||
      !pin.url.includes("postgresql-" + pin.version + "-")) {
    throw new Error("Unsupported bundled PostgreSQL version or archive");
  }
  return Number(server) < 170000 + Number(pin.version.split(".")[1]);
}

export async function downloadPostgres(pin, file, progress, get = fetch) {
  const response = await get(pin.url, { redirect: "error", signal: AbortSignal.timeout(15 * 60_000) });
  const length = Number(response.headers.get("content-length"));
  if (response.status !== 200 || !response.body || length > MAX_BYTES) throw new Error("PostgreSQL archive unavailable");
  const handle = await open(file, "wx");
  try {
    let total = 0, previous = -1;
    const hash = createHash("sha256");
    for await (const bytes of response.body) {
      total += bytes.length;
      if (total > MAX_BYTES) throw new Error("PostgreSQL archive exceeds size limit");
      hash.update(bytes);
      await handle.writeFile(bytes);
      const percent = Math.floor(total * 100 / length);
      if (length > 0 && percent > previous && percent <= 100) {
        progress("Downloading PostgreSQL " + pin.version + " (" + percent + "%). ALPR is still running.");
        previous = percent;
      }
    }
    if (!total || (length && total !== length) || hash.digest("hex") !== pin.sha256) {
      throw new Error("PostgreSQL archive checksum mismatch");
    }
  } finally { await handle.close(); }
}

function workerPaths(deployment, id) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) throw new Error("Invalid database update identity");
  const work = path.join(deployment.data,"management","updates");
  return { work, archive: path.join(work, "postgres-" + id + ".zip") };
}

function invokePatch(deployment, release, id, recovering = false) {
  const ps = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  return deployment.run(ps, ["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",
    path.join(release,"host","Patch-Postgres.ps1"), "-MaintenanceProcessId", String(process.pid),
    "-UpdateRequestId", id, ...(recovering ? ["-Recover"] : [])]);
}

export async function recoverPostgres(deployment, id) {
  workerPaths(deployment,id);
  const stage = path.join(deployment.root,"prerequisites","pg-update-" + id.replaceAll("-",""));
  try { await readFile(path.join(stage,"switch.pending"),"utf8"); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  await assertRealDirectory(stage);
  invokePatch(deployment,deployment.currentPath,id,true);
}

// Download and checksum before downtime. The script checks the archive again,
// verifies ownership of the stopped service, and probes the actual cluster.
export async function withPostgresUpdate(deployment, release, id, progress, apply, options = {}) {
  const { work, archive } = workerPaths(deployment,id);
  await assertRealDirectory(work);
  const pin = JSON.parse(await readFile(path.join(release,"host","setup-prerequisites.json"),"utf8")).postgresql;
  const server = deployment.sql("SHOW server_version_num");
  if (!planPostgresUpdate(server,pin)) return apply(null);
  const disk = await statfs(deployment.root);
  if (disk.bavail * disk.bsize < 1024 ** 3) throw new Error("Insufficient space for PostgreSQL staging");
  progress("Downloading and verifying PostgreSQL " + pin.version + " before stopping ALPR.");
  try {
    await downloadPostgres(pin,archive,progress,options.fetch);
    if (await hashFile(archive) !== pin.sha256) throw new Error("PostgreSQL archive verification failed");
    return await apply((staged) => {
      progress("Installing PostgreSQL " + pin.version + " and verifying the database service.");
      const result = JSON.parse(invokePatch(deployment,staged,id));
      if (result.installed !== pin.version) throw new Error("Unexpected PostgreSQL result");
      return result;
    });
  } finally { await rm(archive,{force:true}); }
}
