import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nativeRunner, loadWindowsDeployment, fileInventory } from "./windows-deployment.mjs";
import { hashFile, listPackageFiles, verifyWindowsPackage } from "./windows-native-package.mjs";
import { runWindowsUpdater } from "./windows-maintenance.mjs";
import {changeWindowsDatabasePort} from "./windows-database-port.mjs";
import {changeWindowsApplicationPort} from "./windows-application-port.mjs";
import { enableWindowsUpdates } from "./windows-enable-updates.mjs";

// Actual SCM integration test, deliberately isolated from the product service
// namespace. Only fixed service identifiers are substituted in copied scripts;
// SCM start/stop, service accounts, SID ACLs, WinSW and listener attestation are real.
// Run elevated on a disposable Windows desktop, using two real release packages.
const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [targetArg, previousArg, pgArg, ffArg, reportArg] = process.argv.slice(2);
if (!reportArg) throw new Error("Usage: test-windows-scm-runtime.mjs TARGET_PACKAGE PREVIOUS_PACKAGE PG_BIN FFMPEG_BIN REPORT_JSON");
const [target, previous, pgBin, ffBin, reportFile] = [targetArg, previousArg, pgArg, ffArg, reportArg].map(p => path.resolve(p));
const psExe = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
const q = value => "'" + value.replaceAll("'", "''") + "'";
function ps(code) {
  const env = { ...process.env }; delete env.PSModulePath;
  return nativeRunner(psExe, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "$ErrorActionPreference='Stop';" + code], { env, timeout: 240_000 });
}
assert.equal(ps("$p=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent());$p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)"), "True", "Approve the administrator prompt for this isolated SCM test");
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_OS, "Windows");
// The GitHub pwsh shell supplies PS7 module paths. Use the Windows PowerShell
// system module directory for the nested 5.1 processes in this isolated fixture.
process.env.PSModulePath = path.join(path.dirname(psExe), "Modules");
const id = randomUUID().replaceAll("-", "");
const names = { app: "ALPRTestApp" + id, database: "ALPRTestDatabase" + id, updater:"ALPRTestUpdater"+id };
const root = path.join(process.env.ProgramData, "ALPR SCM Acceptance", id);
const programs = path.join(root, "programs"), commonData = path.join(root, "data");
const installRoot = path.join(programs, "ALPR Community"), dataRoot = path.join(commonData, "ALPR Community");
const installationFile = path.join(installRoot, "installation.json");
const report = { startedAt: new Date().toISOString(), scope: "Isolated service names, roots and loopback ports; working ALPR services and data are never targeted", boundary: "Real Windows SCM, WinSW, LocalService/NetworkService, service SID ACLs and production service-controller logic", status: "running" };
const substitute = text => text.replaceAll("ALPRCommunityApp", names.app).replaceAll("ALPRCommunityDatabase", names.database).replaceAll("ALPRCommunityUpdater",names.updater);
async function freePort() {
  const server = net.createServer(); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
async function installerPackage(source, folder) {
  await cp(source, folder, { recursive: true, errorOnExist: true, force: false });
  for (const name of ["Database-Port.ps1","Application-Port.ps1","Install.ps1", "Setup-Helpers.ps1", "Patch-Postgres.ps1", "Network-Helpers.ps1", "Service-Control.ps1","Update-Service.ps1","Pause-Updates.ps1","Enable-Updates.ps1","Expand-Update.ps1"]) {
    const destination = name === "Install.ps1" ? path.join(folder, name) : path.join(folder, "host", name);
    if (source===previous && process.env.SOURCE==="0.1.63" && name==="Patch-Postgres.ps1") continue;
    let script=substitute(await readFile(destination,"utf8"));
    // Server 2025 is a disposable test host. Keep the desktop-only product
    // check intact in the source, production installer and release artifacts.
    if (name === "Install.ps1") script = script.replace("$os.ProductType -ne 1", "$os.ProductType -ne 3");
    if (name === "Patch-Postgres.ps1") {
      script = script.replace(". (Join-Path $PSScriptRoot", () => "$env:ProgramData=" + q(commonData) + ";$env:ProgramFiles=" + q(programs) + ";\n. (Join-Path $PSScriptRoot");
    }
    if(["Application-Port.ps1","Database-Port.ps1"].includes(name)) {
      script=script.replace('"$env:ProgramData\\ALPR Community"',q(dataRoot));
      script=script.replace("[Environment]::GetFolderPath('CommonDesktopDirectory')",q(path.join(root,"shortcuts/desktop")));
      script=script.replace("[Environment]::GetFolderPath('CommonPrograms')",q(path.join(root,"shortcuts/programs")));
    }
    await writeFile(destination,script);
  }
  const manifest = JSON.parse(await readFile(path.join(folder, "windows-package.json"), "utf8"));
  manifest.files = {};
  for (const name of (await listPackageFiles(folder)).filter(name => name !== "windows-package.json")) manifest.files[name] = await hashFile(path.join(folder, ...name.split("/")));
  await writeFile(path.join(folder, "windows-package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await verifyWindowsPackage(folder, { allowPreview: true });
  return folder;
}
function install(folder, reuse = false) {
  const output = ps("& " + q(path.join(folder, "Install.ps1")) + " -AllowPreview -CopyPrerequisites -InstallRoot " + q(installRoot) + " -DataRoot " + q(dataRoot) + " -PgBin " + q(reuse ? process.env.SCM_TARGET_BIN : pgBin) + " -FfmpegBin " + q(ffBin) + " -AppPort " + appPort + " -DatabasePort " + dbPort + (reuse ? " -ReuseRetainedData" : " -ListenOnNetwork"));
  return writeFile(path.join(root, reuse ? "reinstall.log" : "install.log"), output);
}
const appPort = await freePort(), dbPort = await freePort();
async function signedInActions(deployment) {
  const base="http://127.0.0.1:"+deployment.installation.environment.PORT;
  const selected=path.join(deployment.releaseRoot,deployment.installation.current,"app");
  const actions=JSON.parse(await readFile(path.join(selected,".next/server/server-reference-manifest.json"),"utf8"));
  const actionId=name=>Object.entries(actions.node).find(([,value])=>value.exportedName === name)?.[0];
  const login=new FormData();login.set("$ACTION_ID_"+actionId("loginAction"),"");login.set("username","");login.set("password",deployment.installation.environment.ADMIN_PASSWORD);
  const response=await fetch(base+"/login",{method:"POST",headers:{origin:base},body:login});
  const cookie=response.headers.getSetCookie().find(value=>value.startsWith("session="))?.split(";")[0];
  assert.ok(cookie,"Isolated installation must accept its existing administrator password");
  return async(input,expectedPhase="succeeded")=>{
    if (input.operation==="inspect") {
      const status=await fetch(base+"/api/software-updates/status",{headers:{cookie}});
      assert.equal(status.status,200);
      const json=await status.json();
      const pg=json.snapshot.postgres;
      assert.equal(pg.installed,input.installed);
      assert.equal(pg.available,input.installed==="17.10");
      const ui=await fetch(base+"/settings/software-updates",{headers:{cookie}});
      const html=await ui.text();
      assert.ok(html.includes("Bundled PostgreSQL"));
      assert.equal(html.includes("UPDATE POSTGRESQL"),pg.available);
      return pg;
    }
    console.log("Windows Settings operation: "+input.operation);
    const isPort=["app-port","database-port"].includes(input.operation);
    const portAction=input.operation === "database-port" ? "requestWindowsDatabasePort" : "requestWindowsApplicationPort";
    const result=await fetch(base+(isPort?"/settings/general":"/settings/software-updates"),{method:"POST",headers:{origin:base,cookie,"next-action":actionId(isPort?portAction:"requestSoftwareUpdate"),"content-type":"text/plain;charset=UTF-8",accept:"text/x-component"},body:JSON.stringify([isPort?(input.operation === "database-port"?input.databasePort:input.appPort):input])});
    const text=await result.text();assert.equal(result.status,200);
    const value=text.split("\n").filter(line=>/^\d+:\{/.test(line)).map(line=>{try{return JSON.parse(line.slice(line.indexOf(":")+1));}catch{return null;}}).find(value=>typeof value?.success === "boolean");
    assert.ok(value,"Real HTTP server action must return its result");assert.equal(value.success,true,value.error);
    let lastMessage;
    for(let attempt=0;attempt<1200;attempt++){
      const state=JSON.parse(await readFile(path.join(dataRoot,"update-control/state.json"),"utf8"));
      if(state.requestId === value.request.requestId && state.message !== lastMessage){console.log(state.message);lastMessage=state.message;}
      if(state.requestId === value.request.requestId && ["succeeded","failed"].includes(state.phase)){assert.equal(state.phase,expectedPhase,state.message);return state;}
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    throw new Error("Windows UI operation did not finish within its acceptance deadline");
  };
}
async function installFixtureReleaseSource(candidate) {
  // Simulate GitHub responses in this private, namespaced fixture only. The
  // production discovery/download functions, ZIP extraction, worker, SCM and
  // HTTP server actions remain under test. No custom URL option ships to users.
  const archive=path.join(root,"fixture-update.zip");
  ps("Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::CreateFromDirectory("+q(candidate)+","+q(archive)+",[IO.Compression.CompressionLevel]::Optimal,$false)");
  const manifest=JSON.parse(await readFile(path.join(candidate,"windows-package.json"),"utf8"));
  const {windowsUpdateAssetNames}=await import("./windows-update-release.mjs");
  const names=windowsUpdateAssetNames("v"+manifest.version);
  const {stat}=await import("node:fs/promises");
  const source="https://github.com/prsmith777/ALPR-Database-Community",tag="v"+manifest.version;
  const metadata={formatVersion:1,updaterProtocol:1,source,tag,channel:"stable",commit:manifest.commit,manifestSha256:await hashFile(path.join(candidate,"windows-package.json")),archive:{name:names.archive,sha256:await hashFile(archive),sizeBytes:(await stat(archive)).size}};
  const metadataFile=path.join(root,"fixture-update.json");await writeFile(metadataFile,JSON.stringify(metadata));
  const assets=[{name:names.archive,digest:"sha256:"+metadata.archive.sha256,size:metadata.archive.sizeBytes},{name:names.metadata,digest:"sha256:"+await hashFile(metadataFile),size:(await stat(metadataFile)).size}].map(asset=>({...asset,state:"uploaded",browser_download_url:`${source}/releases/download/${tag}/${asset.name}`}));
  const release={tag_name:tag,html_url:`${source}/releases/tag/${tag}`,draft:false,prerelease:false,assets};
  const mock=`import {readFile} from 'node:fs/promises';
export async function fixtureFetch(url){
 if(url.endsWith('/releases/latest') || url.endsWith('/releases/tags/${tag}'))return Response.json(${JSON.stringify(release)});
 if(url.endsWith('/${names.metadata}'))return new Response(await readFile(${JSON.stringify(metadataFile)}));
 if(url.endsWith('/${names.archive}'))return new Response(await readFile(${JSON.stringify(archive)}));
 if(url.endsWith('/git/ref/tags/${tag}'))return Response.json({ref:'refs/tags/${tag}',object:{type:'commit',sha:'${manifest.commit}'}});
 throw new Error('Unexpected fixture release URL');
}`;
  await writeFile(path.join(installRoot,"host/fixture-release.mjs"),mock);
  const worker=path.join(installRoot,"host/windows-update-worker.mjs");
  const original=await readFile(worker,"utf8");
  const changed=original.replace('import { findWindowsUpdate, downloadWindowsUpdate } from "./windows-update-release.mjs";',
    'import { findWindowsUpdate as realFind, downloadWindowsUpdate as realDownload } from "./windows-update-release.mjs";\nimport {fixtureFetch} from "./fixture-release.mjs";\nconst findWindowsUpdate=(current,target)=>realFind(current,target,{fetch:fixtureFetch});\nconst downloadWindowsUpdate=(candidate,destination,options)=>realDownload(candidate,destination,{...options,fetch:fixtureFetch});');
  assert.notEqual(changed,original);await writeFile(worker,changed);
  return {gitHubResponses:"isolated fixture",archiveSha256:metadata.archive.sha256};
}
let deployment;
try {
  ps(". " + q(path.join(checkout, "scripts/windows/Setup-Helpers.ps1")) + ";Protect-SetupDirectory " + q(root));
  // Node canonicalizes every ancestor. Unlike Program Files/ProgramData,
  // the deliberately private fixture scaffold has no default service-account
  // read access. Grant directory-only access; product roots retain their own
  // service-SID ACLs and private files do not inherit these account grants.
  ps("foreach($p in @(" + [root, programs, commonData].map(q).join(",") + ")){[void][IO.Directory]::CreateDirectory($p);$acl=Get-Acl -LiteralPath $p;foreach($sid in @('S-1-5-19','S-1-5-20')){$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)),'ReadAndExecute','None','None','Allow')))};Set-Acl -LiteralPath $p -AclObject $acl}");
  report.publicationHelperSourceSha256 = await hashFile(path.join(checkout,"scripts/windows-deployment.mjs"));
  report.updateServiceSourceSha256 = await hashFile(path.join(checkout,"scripts/windows-update-service.mjs"));
  report.installerSourceSha256 = await hashFile(path.join(checkout, "scripts/windows/Install.ps1"));
  report.databasePortHelperSourceSha256 = await hashFile(path.join(checkout,"scripts/windows/Database-Port.ps1"));
  report.databasePortControllerSourceSha256 = await hashFile(path.join(checkout,"scripts/windows-database-port.mjs"));
  report.recoveryHelperSourceSha256 = await hashFile(path.join(checkout, "scripts/windows/Setup-Helpers.ps1"));
  const older = await verifyWindowsPackage(previous, { allowPreview: true });
  const newer = await verifyWindowsPackage(target, { allowPreview: true });
  assert.notEqual(older.version, newer.version, "Use distinct real release versions for the update test");
  report.packages = { from: { version: older.version, commit: older.commit }, to: { version: newer.version, commit: newer.commit } };
  const combined=process.env.SOURCE==="0.1.65-pg10";
  const currentPg=process.env.SOURCE==="0.1.65" || process.env.SOURCE.startsWith("0.1.66") || process.env.SOURCE==="0.1.67";
  const initial = await installerPackage(previous, path.join(root, "initial-package"));
  assert.equal(older.commit, process.env.PREVIOUS);
  assert.equal(newer.commit, process.env.CANDIDATE);
  const work=path.join(commonData,"ALPR Community Setup","20261216000000-"+process.pid);
  await mkdir(work,{recursive:true});
  await cp(process.env.SCM_PATCH_ZIP, path.join(work,"postgresql.zip"));
  const candidate=await installerPackage(target,path.join(work,"payload"));
  const fixtureManifest=JSON.parse(await readFile(path.join(candidate,"windows-package.json"),"utf8"));
  assert.equal(fixtureManifest.version,"0.1.68");
  fixtureManifest.channel="stable";await writeFile(path.join(candidate,"windows-package.json"),JSON.stringify(fixtureManifest));
  console.log("Installing isolated services using the real prior-version application...");
  await install(initial);
  deployment = await loadWindowsDeployment(installationFile, { allowPreview: true });
  await deployment.health(); await deployment.attest();
  const security = JSON.parse(ps("$a=Get-CimInstance Win32_Service -Filter " + q("Name='" + names.app + "'") + ";$d=Get-CimInstance Win32_Service -Filter " + q("Name='" + names.database + "'") + ";$s=Get-ItemProperty " + q("HKLM:\\SYSTEM\\CurrentControlSet\\Services\\" + names.app) + ";@{app=$a.StartName;database=$d.StartName;start=$s.Start;delayed=[bool]$s.DelayedAutoStart}|ConvertTo-Json -Compress"));
  assert.match(security.app, /LocalService$/i); assert.match(security.database, /NetworkService$/i);
  assert.equal(security.start, 2); assert.equal(security.delayed, false);
  report.serviceSecurity = security;
  await writeFile(path.join(dataRoot, "config/settings.yaml"), "general:\n  maxRecords: 9876\n");
  await mkdir(path.join(dataRoot, "storage/images"), { recursive: true });
  await writeFile(path.join(dataRoot, "storage/images/recovery.jpg"), "synthetic SCM recovery image");
  deployment.sql("INSERT INTO public.plates(plate_number,occurrence_count) VALUES ('SCMTEST1',1); INSERT INTO public.plate_reads(plate_number,camera_name,image_path,\"timestamp\") VALUES ('SCMTEST1','Isolated SCM fixture','images/recovery.jpg',CURRENT_TIMESTAMP);");
  // A populated native database can retain unbound historical direction
  // predictions. Replaying identical SQL used to delete them and roll back.
  deployment.service("stop");
  deployment.sql(`INSERT INTO public.plate_reads(plate_number,camera_name,timestamp)
    SELECT 'CNT'||(1+((n-1)%99)), 'Count validation fixture', CURRENT_TIMESTAMP+n*interval '1 second'
    FROM generate_series(1,119) n;
    INSERT INTO public.vehicle_direction_observations
      (read_id,camera_key,embedding_model,classifier_version,profile_version,status,orientation)
    SELECT id,'count validation fixture','canonical-crop-direction-v2','canonical-crop-orientation-knn-v2',1,'collecting','unknown'
    FROM public.plate_reads WHERE camera_name='Count validation fixture' ORDER BY id LIMIT 15;
    INSERT INTO public.vehicle_direction_observations
      (read_id,camera_key,embedding_model,classifier_version,profile_version,status,orientation,orientation_confidence,direction_label)
    SELECT id,'count validation fixture','blue-iris-zone-crossing','blue-iris-zone-crossing-v1',1,'ready','front',1,'toward'
    FROM public.plate_reads WHERE camera_name='Count validation fixture'
      AND id NOT IN (SELECT read_id FROM public.vehicle_direction_observations) ORDER BY id LIMIT 90;`);
  const directionsBefore = deployment.sql("SELECT json_agg(row_to_json(observation) ORDER BY read_id)::text FROM public.vehicle_direction_observations observation;");
  assert.equal(deployment.sql("SELECT count(*) FROM public.vehicle_direction_observations;"), "105");
  deployment.service("start"); await deployment.health();
  await fetch("http://127.0.0.1:" + appPort + "/api/verify-session", { method: "POST", headers: { "content-type": "application/json" }, body: '{"sessionId":"invalid"}' });
  const authFile = path.join(dataRoot, "auth/auth.json"), settingsFile = path.join(dataRoot, "config/settings.yaml");
  const auth = JSON.parse(await readFile(authFile, "utf8")), settings = await hashFile(settingsFile), images = await fileInventory(path.join(dataRoot, "storage"));
  console.log("Verifying an incomplete and then complete release-copy retry against real SCM services...");
  const occupied=path.join(deployment.releaseRoot,fixtureManifest.version+"-"+newer.commit.slice(0,12));
  await mkdir(occupied);await writeFile(path.join(occupied,"interrupted-copy.txt"),"preserve incomplete prior attempt");
  const prepared=await deployment.stage(candidate);
  assert.equal(await readFile(path.join(prepared.preserved,"interrupted-copy.txt"),"utf8"),"preserve incomplete prior attempt");
  assert.equal((await deployment.stage(candidate)).reused,true);
  assert.equal((await deployment.attest()).commit,older.commit);
  report.stagingRetry={incompleteCopyPreserved:true,completeCopyVerifiedAndReused:true,priorServiceRemainedSelected:true};
  const req = tag=>({operation:"update",target:tag,confirmation:"INSTALL "+tag});
  if (process.env.SOURCE==="0.1.66-stuck") {
    deployment.service("stop");
    deployment.sql(`INSERT INTO public.camera_inputs(id,camera_name,source,transport,device_id,credential_hash,store_images)
VALUES('67676767-0000-4000-8000-000000000067','Receipt recovery','axis','http','AABBCCDDEE67',repeat('b',64),false);
INSERT INTO public.camera_input_events(input_id,fingerprint,payload,transport,status,received_at,processed_at)
SELECT '67676767-0000-4000-8000-000000000067',md5('expired'||i::text),'{}','http',
case when i%2=0 then 'processed' else 'ignored' end,now()-interval '9 days',
case when i=101 then now() else now()-interval '8 days' end from generate_series(1,101) i;`);
    deployment.sql(`INSERT INTO public.users(username,display_name,password_hash,status,deleted_at) VALUES ('retired-test','Retired fixture','disabled','disabled',CURRENT_TIMESTAMP);
      INSERT INTO public.user_sessions(user_id,token_hash,created_at,expires_at)
        SELECT id,repeat(n::text,64),now()-interval '2 days',now()-interval '1 day'
        FROM public.users CROSS JOIN generate_series(1,3) n WHERE username='retired-test';
      INSERT INTO public.login_attempt_limits(subject_hash,failed_attempts) VALUES (repeat('d',64),1);`);
    const id=Date.now()+"-"+older.commit.slice(0,12);
    const saved=path.join(deployment.backupRoot,id);
    await mkdir(saved,{recursive:true});
    const dump=path.join(saved,"postgres.dump");
    const counts=await deployment.counts();
    deployment.pg("pg_dump", ["--format=custom","--no-owner","--no-privileges","--file",dump]);
    const privateFiles={};
    for(const name of ["auth","config"]){
      await cp(path.join(dataRoot,name),path.join(saved,name),{recursive:true});
      privateFiles[name]=await fileInventory(path.join(saved,name));
    }
    await cp(installationFile,path.join(saved,"installation.json"));
    const state={formatVersion:1,profile:"windows-native",status:"validating",
      target:{tag:"v0.1.66",version:older.version,commit:older.commit,name:deployment.installation.current,channel:older.channel},
      current:{tag:"v0.1.65"},migration:{validation:{passed:true}},
      backup:{id,counts,storage:await fileInventory(path.join(dataRoot,"storage")),privateFiles,dumpSha256:await hashFile(dump),installationSha256:await hashFile(installationFile)}};
    const record=path.join(deployment.backupRoot,"updater-state.json");
    await writeFile(record,JSON.stringify(state));
    deployment.service("start");await deployment.health();
    for(let i=0;i<45 && (await deployment.counts()).camera_input_events!=="1";i++) await new Promise(resolve=>setTimeout(resolve,1000));
    assert.equal((await deployment.counts()).camera_input_events,"1");
    deployment.sql("DELETE FROM public.user_sessions WHERE expires_at <= CURRENT_TIMESTAMP; DELETE FROM public.login_attempt_limits WHERE subject_hash=repeat('d',64);");
    const {pathToFileURL}=await import("node:url");
    const installed=await import(pathToFileURL(path.join(installRoot,"host/windows-maintenance.mjs")));
    await assert.rejects(installed.runWindowsUpdater(["validate"],process.env,{deployment,allowPreview:true}),/camera_input_events/);
    assert.equal(JSON.parse(await readFile(record,"utf8")).status,"validation-failed");
    const result=await enableWindowsUpdates(candidate,await hashFile(path.join(candidate,"windows-package.json")),{...process.env,ALPR_WINDOWS_INSTALLATION:installationFile},false,true);
    assert.equal(result.validation.receiptCheck.expired,100);
    for (const table of ["user_sessions","login_attempt_limits"]) assert.ok(result.validation.completedWorkingRows.some(row=>row.table===table));
    console.log("Windows recovery verified both expired receipts and changed session/throttle counts.");
    assert.equal(result.backup.dumpSha256,state.backup.dumpSha256);
    for(let i=0;i<45;i++){
      const view=JSON.parse(await readFile(path.join(dataRoot,"update-control/state.json"),"utf8"));
      if(view.updaterStatus==="ready-for-acceptance")break;
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    const checked=await signedInActions(deployment);
    assert.equal((await checked({operation:"accept",confirmation:"I COMPLETED THE MANUAL CHECKS"})).updaterStatus,"accepted");
    console.log("v0.1.66 validation failed as expected; verified 100 expired receipts, preserved backup, accepted through signed-in app.");
  }
  const oldActions=await signedInActions(deployment);
  assert.equal(deployment.sql("SHOW server_version_num"),currentPg?"170012":"170010");
  const originalDir=deployment.sql("SHOW data_directory");
  await installFixtureReleaseSource(candidate);
  const tag="v"+fixtureManifest.version;
  assert.equal((await oldActions({operation:"check"})).targetTag,tag);
  const update=await oldActions(req(tag));
  assert.equal(update.updaterStatus,"ready-for-acceptance");
  deployment=await loadWindowsDeployment(installationFile,{allowPreview:true});
  await deployment.health();assert.equal((await deployment.attest()).commit,newer.commit);
  const accept={operation:"accept",confirmation:"I COMPLETED THE MANUAL CHECKS"};
  const early=process.env.SOURCE==="0.1.63";
  if(early)assert.equal((await (await signedInActions(deployment))(accept)).updaterStatus,"accepted");
  const inspect=()=>runWindowsUpdater(["status"],{},{deployment,confirmed:true,allowPreview:true});
  const state=await inspect();
  assert.equal(state.migration.mode,(process.env.SOURCE.startsWith("0.1.66") || process.env.SOURCE==="0.1.67")?"unchanged":"required");
  assert.equal(state.validation.counts.vehicle_direction_observations,"105");
  assert.equal(deployment.sql("SELECT count(*) FROM public.schema_migrations WHERE version='2026121701_axis_queue'"),"1");
  assert.equal(deployment.sql("SELECT count(*) FROM pg_indexes WHERE indexname IN ('idx_camera_input_passage_last_event','idx_camera_input_open_passages','idx_camera_input_pending_order','idx_camera_input_pending_car')"),"4");
  if (currentPg) {
    assert.equal(deployment.sql("SHOW server_version_num"),"170012");
    console.log("Already patched PostgreSQL retained.");
  } else if (!combined) {
    assert.equal(deployment.sql("SHOW server_version_num"),"170010");
    console.log("Prior updater refreshed its worker. Requesting database-only update.");
    const installedActions=await signedInActions(deployment);
    await installedActions({operation:"inspect",installed:"17.10"});
    const patch=await installedActions(req(tag));
    assert.match(patch.message,/PostgreSQL 17.12 is running/);
    assert.deepEqual(await inspect(),state);
    assert.equal(patch.rollbackPresent,true);
  } else {
    assert.equal(state.postgres.installed,"17.12");
    console.log("Combined app and PostgreSQL upgrade passed.");
  }
  assert.equal(deployment.sql("SHOW server_version_num"),"170012");
  await (await signedInActions(deployment))({operation:"inspect",installed:"17.12"});
  assert.equal(deployment.sql("SHOW data_directory"),originalDir);
  assert.equal(deployment.sql("SELECT count(*) FROM pg_indexes WHERE indexname LIKE 'idx_cleanup_%'"),"11");
  assert.equal(deployment.sql("SELECT json_agg(row_to_json(observation) ORDER BY read_id)::text FROM public.vehicle_direction_observations observation;"),directionsBefore);
  assert.equal(await hashFile(settingsFile),settings);
  assert.equal(JSON.parse(await readFile(authFile,"utf8")).apiKey,auth.apiKey);
  assert.deepEqual(await fileInventory(path.join(dataRoot,"storage")),images);
  report.postgresPatch={from:currentPg?"17.12":"17.10",installed:"17.12",combined,observations:105,unchangedDataDirectory:true,originalBackupPreserved:true};
  if(!early)assert.equal((await (await signedInActions(deployment))(accept)).updaterStatus,"accepted");
  console.log("Verified database version, data, settings, credentials, images and acceptance.");
  deployment.sql("INSERT INTO public.plates(plate_number,occurrence_count) VALUES ('POSTUPDATE',0)");
  const rb=await (await signedInActions(deployment))({operation:"rollback",confirmation:"ROLL BACK AND DISCARD NEW WRITES"});
  assert.equal(rb.updaterStatus,"rolled-back");
  deployment=await loadWindowsDeployment(installationFile,{allowPreview:true});
  await deployment.health();assert.equal(deployment.current.version,older.version);
  assert.equal(deployment.sql("SHOW server_version_num"),"170012");
  assert.equal(deployment.sql("SELECT count(*) FROM public.plates WHERE plate_number='POSTUPDATE'"),"0");
  assert.equal(deployment.sql("SELECT count(*) FROM public.plate_reads WHERE plate_number='SCMTEST1'"),"1");
  report.upgradeRollback={status:"passed",originalApplication:true,databasePatchRetained:true};
  report.status = "passed"; console.log("Application rollback with updated PostgreSQL passed.");
} catch (error) {
  report.status = "failed"; report.error = error.stack?.slice(-12000); console.error(report.error); process.exitCode = 1;
  try {
    const record = JSON.parse(await readFile(installationFile, "utf8"));
    report.serviceLogs = {};
    for (const suffix of ["err.log", "out.log", "wrapper.log"]) {
      let text = await readFile(path.join(dataRoot, "logs", names.app + "." + suffix), "utf8").catch(() => "");
      for (const secret of [record.environment.DB_PASSWORD, record.environment.ADMIN_PASSWORD]) if (secret) text = text.replaceAll(secret, "[fixture credential]");
      report.serviceLogs[suffix] = text.slice(-10000);
      const log=await readFile(path.join(dataRoot,"management/updates/logs",names.updater+"."+suffix),"utf8").catch(()=>"");
      for(const line of log.split("\n").filter(s=>/Error:|failed|CategoryInfo|.ps1 :|FullyQualified|denied|unexpected|at .*windows-/i.test(s)).slice(-15)){
        if(!/password|token|secret|api.?key|credential/i.test(line))console.log(line.slice(0,220));
      }
    }
  } catch { /* a pre-install refusal has no owned service logs */ }
} finally {
  try {
    // Never target an arbitrary service by name alone. Both exact executable
    // roots must belong to the UUID fixture before stopping or deleting it.
    ps("foreach($name in @(" + q(names.updater)+","+q(names.app) + "," + q(names.database) + ")){$s=Get-CimInstance Win32_Service -Filter (\"Name='\"+$name+\"'\");if($s){if($s.PathName -notlike " + q('*' + installRoot + '*') + "){throw 'Foreign service ownership; refusing cleanup'};Stop-Service -Name $name -ErrorAction Stop;& $env:SystemRoot\\System32\\sc.exe delete $name;if($LASTEXITCODE){throw 'SCM cleanup failed'}}}");
    const record=JSON.parse(await readFile(installationFile,"utf8"));
    const cleanupPort=Number(record.environment.PORT);assert.ok(Number.isInteger(cleanupPort)&&cleanupPort>=1024&&cleanupPort<=65535);
    ps(". " + q(path.join(root, "initial-package/host/Network-Helpers.ps1")) + ";Remove-AlprNetworkRule " + cleanupPort);
    report.cleanup = "owned test services removed";
  } catch (error) { report.cleanup = "preserved for diagnosis: " + error.message; process.exitCode = 1; }
  report.completedAt = new Date().toISOString(); await writeFile(reportFile, JSON.stringify(report, null, 2) + "\n");
  if (report.status === "passed" && report.cleanup === "owned test services removed") {
    assert.equal(path.dirname(root), path.join(process.env.ProgramData, "ALPR SCM Acceptance"));
    assert.match(path.basename(root), /^[a-f0-9]{32}$/); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } else { console.error("Owned test files preserved at " + root); }
}
