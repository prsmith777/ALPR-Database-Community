import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import pins from "../scripts/windows/setup-prerequisites.json" with { type:"json" };
import { windowsPostgresStatus } from "../lib/software-update-postgres.mjs";
import { planPostgresUpdate, downloadPostgres } from "../scripts/windows-postgres-update.mjs";
import { performWindowsUpdateRequest } from "../scripts/windows-update-worker.mjs";
import { runWindowsUpdater } from "../scripts/windows-maintenance.mjs";

const pin = pins.postgresql;
const commit = "b".repeat(40);
const current = {version:"0.1.65",commit};
function request(target = "v0.1.65") {
  return {formatVersion:1,id:randomUUID(),createdAt:new Date().toISOString(),
    operation:"update",target,confirmation:"INSTALL " + target};
}
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(),"alpr-pg-update-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  return root;
}

test("Windows reports the running server independently of the app version",async()=>{
  const snapshot={deploymentProfile:"windows-native"};
  const query = async () => ({rows:[{server_version_num:"170010"}]});
  assert.deepEqual(await windowsPostgresStatus(snapshot,()=>({query})),
    {installed:"17.10",target:pin.version,available:true});
  assert.equal((await windowsPostgresStatus(snapshot,()=>({query:async()=>({rows:[{server_version_num:"170012"}]})}))).available,false);
  assert.equal((await windowsPostgresStatus({...snapshot,busy:true},assert.fail)).available,false);
  assert.equal(await windowsPostgresStatus({deploymentProfile:"linux-docker"},assert.fail),null);
  assert.equal((await windowsPostgresStatus(snapshot,()=>{throw Error("offline")})).available,false);
});

test("only a verified same-major EDB upgrade qualifies, never a downgrade",()=>{
  assert.equal(planPostgresUpdate("170010",pin),true);
  assert.equal(planPostgresUpdate("170012",pin),false);
  assert.equal(planPostgresUpdate("170013",pin),false);
  assert.equal(planPostgresUpdate("170012",{...pin,version:"17.13",url:pin.url.replace("17.12","17.13")}),true);
  for (const other of [{version:"18.1"},{version:"17.13"},{sha256:"bad"},{url:pin.url+"?other"},{url:pin.url.replace("https","http")}]) {
    assert.throws(()=>planPostgresUpdate("170010",{...pin,...other}));
  }
  assert.throws(()=>planPostgresUpdate("160012",pin));
});

test("database download rejects redirects, excessive size, truncation and checksum changes",async t=>{
  const root=await fixture(t);
  const file=()=>path.join(root,randomUUID());
  for (const response of [new Response(null,{status:302}),new Response("zip",{headers:{"content-length":"9999999999"}}),
      new Response("zip",{headers:{"content-length":"9"}}),new Response("invalid")]) {
    await assert.rejects(downloadPostgres(pin,file(),()=>{},async()=>response));
  }
  const target=file();
  await downloadPostgres({...pin,sha256:createHash("sha256").update("zip").digest("hex")},target,()=>{},async(url,options)=>{
    assert.equal(options.redirect,"error");assert.equal(url,pin.url);return new Response("zip");
  });
  assert.equal(await readFile(target,"utf8"),"zip");
});

test("exact installed tag runs the refreshed database worker without app discovery",async()=>{
  const deployment={current,currentPath:"active"};
  const result=await performWindowsUpdateRequest(request(),{},{
    deployment,findRelease:assert.fail,
    withPostgresUpdate:async(_,dir,id,progress,apply)=>{assert.equal(dir,"active");return apply(()=>{});},
    runUpdater:async(args,env,options)=>{
      assert.deepEqual(args,["update"]);assert.equal(options.databaseOnly,true);
      return {status:"ready-for-acceptance",postgres:{installed:"17.12"},backup:{dumpSha256:"verified"}};
    }});
  assert.equal(result.updaterStatus,"ready-for-acceptance");
  assert.equal(result.rollbackPresent,true);assert.match(result.message,/17\.12/);
  await assert.rejects(performWindowsUpdateRequest({...request(),confirmation:""}, {}, {deployment}), /confirm/);
});

test("next app release supplies its verified database patch before migration",async t=>{
  const data=await fixture(t);
  const target="v0.1.66";
  const patch=()=>{};
  const result=await performWindowsUpdateRequest(request(target),{},{
    deployment:{current,data},findRelease:async()=>({tag:target,manifestSha256:"hash"}),
    download:async()=>path.join(data,"candidate"),
    withPostgresUpdate:async(_,root,id,progress,apply)=>{assert.equal(root,path.join(data,"candidate"));return apply(patch);},
    runUpdater:async(args,env,options)=>{
      assert.equal(options.patchBundledPostgres,patch);assert.equal(options.automaticRecovery,true);
      assert.equal(args[2],path.join(data,"candidate"));
      return {status:"ready-for-acceptance",target:{tag:target}};
    }});
  assert.equal(result.targetTag,target);
});

test("database-only backup is verified before patch, preserving app rollback on success and failure",async t=>{
  for(const failure of ["none","dump","switch","loss","pending"]) {
    const data=await fixture(t), steps=[];
    const backupRoot=path.join(data,"backups");
    await mkdir(backupRoot);
    const state={status:failure==="pending"?"applying":"accepted",backup:{id:"previous",dumpSha256:"original"}};
    const file=path.join(backupRoot,"updater-state.json");
    await writeFile(file,JSON.stringify(state));
    const installationFile=path.join(data,"installation.json");
    const installation={current:"0.1.65-"+commit.slice(0,12),pgBin:data};
    await writeFile(installationFile,JSON.stringify(installation));
    const deployment={data,backupRoot,installation,installationFile,current,currentPath:"selected",
      health:async()=>({status:"ok"}), attest:async()=>({current:installation.current,commit,status:"Running",listenerOwned:true}),
      service:op=>steps.push(op),sql:()=>"1000",
      counts:async()=>({plate_reads:failure==="loss" && steps.includes("patch")?"1":"119"}),
      pg:(cmd,args)=>{steps.push(cmd);writeFileSync(args.at(-1),"fixture");},
      run:()=>{steps.push("verify");if(failure==="dump")throw Error("bad dump");}};
    const operation=runWindowsUpdater(["update"],{}, {deployment,confirmed:true,databaseOnly:true,
      patchBundledPostgres:root=>{steps.push("patch");assert.equal(root,"selected");
        if(failure==="switch")throw Error("swap failed");return {installed:"17.12"};}});
    if(failure==="none")assert.equal((await operation).postgres.installed,"17.12");
    else await assert.rejects(operation,/bad dump|swap failed|counts decreased|pending application/);
    assert.deepEqual(steps,failure==="pending"?[]:["stop","pg_dump","verify",...(failure==="dump"?[]:["patch"]),"start"]);
    assert.deepEqual(JSON.parse(await readFile(file,"utf8")),state);
  }
});
