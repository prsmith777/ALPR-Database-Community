import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { existsSync } from "node:fs";
import { verifyWindowsSetupInstall } from "../scripts/test-windows-setup-install.mjs";
import { verifyWindowsSetupStartup } from "../scripts/test-windows-setup-startup.mjs";
import { verifyWindowsSetupUninstall } from "../scripts/test-windows-setup-uninstall.mjs";

const powershell = process.platform === "win32" ? path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : null;
const root = path.resolve(import.meta.dirname, "..");
const compiler = process.env.ALPR_ISCC_PATH || path.join(root, ".native-dependencies/inno-6.7.3/ISCC.exe");

test("actual uninstall completes without accessing the destroyed progress window", {
  skip: process.platform !== "win32" || !existsSync(compiler),
}, async () => {
  assert.equal((await verifyWindowsSetupUninstall({ compiler })).verified, true);
  const source = await readFile(path.join(root, "scripts/windows/CommunitySetup.iss"), "utf8");
  const broken = source.replace("  if CurUninstallStep = usDone then", `  if CurUninstallStep = usPostUninstall then begin
    UninstallProgressForm.ProgressBar.Style := npbstNormal;
    UninstallProgressForm.ProgressBar.Position := UninstallProgressForm.ProgressBar.Max;
  end;
  if CurUninstallStep = usDone then`);
  assert.notEqual(broken, source);
  await assert.rejects(verifyWindowsSetupUninstall({ compiler, sourceText: broken }), /Could not call proc/);
});

test("actual uninstall preserves program files when ownership or service removal fails", {
  skip: process.platform !== "win32" || !existsSync(compiler),
}, async () => {
  for (const failure of ["check", "remove"]) {
    assert.equal((await verifyWindowsSetupUninstall({ compiler, failure })).verified, true);
  }
});
test("compiled wizard startup passes and catches the original date separator type mismatch", {
  skip: process.platform !== "win32" || !existsSync(compiler),
}, async (t) => {
  const verified = await verifyWindowsSetupStartup({ compiler });
  assert.equal(verified.verified, true);
  const fixture = await mkdtemp(path.join(os.tmpdir(), "alpr-inno-regression-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const source = await readFile(path.join(root, "scripts/windows/CommunitySetup.iss"), "utf8");
  const originalBug = source.replace("GetDateTimeString('yyyymmddhhnnss', #0, #0)", "GetDateTimeString('yyyymmddhhnnss', '', '')");
  assert.notEqual(originalBug, source, "The regression fixture must restore the original bug");
  const sourceFile = path.join(fixture, "broken-startup.iss");
  await writeFile(sourceFile, originalBug);
  await assert.rejects(verifyWindowsSetupStartup({ compiler, sourceFile }), /Type Mismatch/);
});
function ps(script, env = {}) {
  const environment={...process.env};
  for (const [name,value] of Object.entries(env)) {
    for (const existing of Object.keys(environment)) {
      if (existing.toUpperCase() === name.toUpperCase()) delete environment[existing];
    }
    environment[name]=value;
  }
  // A PowerShell 7 build shell must not replace inbox PowerShell's module path.
  delete environment.PSModulePath;
  return spawnSync(powershell, ["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script], {
    cwd:root, env:environment,encoding:"utf8",windowsHide:true,
  });
}
test("backup process reports the real success or failure with redirected output on PowerShell 5.1", {skip:!powershell}, async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), "alpr-backup-exit-"));
  t.after(() => rm(fixture, {recursive:true,force:true}));
  const child = path.join(fixture,"child.ps1");
  await writeFile(child,"param([int]$Code)\nWrite-Output 'backup child finished'\nStart-Sleep -Milliseconds 400\nexit $Code\n");
  const result = ps(`. ./scripts/windows/Setup-Helpers.ps1
    $ErrorActionPreference='Stop'
    foreach ($expected in @(0,7)) {
      $p=Start-Process -FilePath $env:ALPR_TEST_POWERSHELL -ArgumentList @('-NoProfile','-File',('"'+$env:ALPR_TEST_CHILD+'"'),'-Code',$expected) -PassThru -WindowStyle Hidden -RedirectStandardOutput ($env:ALPR_TEST_CHILD+'.out') -RedirectStandardError ($env:ALPR_TEST_CHILD+'.err')
      $script:pumps=0
      $actual=Wait-SetupChildProcess $p { $script:pumps++ }
      if ($actual -ne $expected -or $script:pumps -eq 0) { throw 'Child exit status or responsive progress wait failed' }
      if ((Get-Content -LiteralPath ($env:ALPR_TEST_CHILD+'.out') -Raw).Trim() -ne 'backup child finished') { throw 'Child output was not drained' }
    }
    Write-Output 'Success and failure correctly distinguished'`, {ALPR_TEST_CHILD:child,ALPR_TEST_POWERSHELL:powershell});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/Success and failure correctly distinguished/);
});

test("graphical setup scripts parse with inbox PowerShell 5.1", {skip:!powershell}, () => {
  const result = ps("$failures=0; foreach ($file in Get-ChildItem -LiteralPath (Join-Path $PWD 'scripts/windows') -Filter '*.ps1') { $tokens=$null; $errors=$null; [System.Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$tokens,[ref]$errors) | Out-Null; $failures += @($errors).Count; $errors | ForEach-Object { Write-Output $_.Message } }; if($failures){exit 1}");
  assert.equal(result.status,0,result.stdout+result.stderr);
});
test("setup and native installer validate paths below hidden Windows directories", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-hidden-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const result=ps(". ./scripts/windows/Setup-Helpers.ps1; $hidden=Join-Path $env:ALPR_TEST_ROOT 'hidden'; [void][IO.Directory]::CreateDirectory($hidden); [IO.File]::SetAttributes($hidden,([IO.FileAttributes]::Directory -bor [IO.FileAttributes]::Hidden)); $child=Join-Path $hidden 'new-install'; [void](Assert-SetupDirectory $child); $tokens=$null; $errors=$null; $ast=[Management.Automation.Language.Parser]::ParseFile((Join-Path $PWD 'scripts/windows/Install.ps1'),[ref]$tokens,[ref]$errors); $function=$ast.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-LocalPath'},$true); Invoke-Expression $function.Extent.Text; function Get-Volume { return [pscustomobject]@{FileSystem='NTFS'} }; [void](Assert-LocalPath $child); Write-Output 'Hidden ancestors verified by both installers'",{ALPR_TEST_ROOT:fixture});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/Hidden ancestors verified/);
});
test("setup payload verification rejects substitution, tampering and extra files", {skip:!powershell}, async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(),"alpr-setup-payload-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  await writeFile(path.join(fixture,"Install.ps1"),"# fixture");
  const hash = createHash("sha256").update("# fixture").digest("hex");
  const manifest={formatVersion:1,source:"https://github.com/prsmith777/ALPR-Database-Community",platform:"win32",arch:"x64",files:{"Install.ps1":hash}};
  const bytes=JSON.stringify(manifest);
  await writeFile(path.join(fixture,"windows-package.json"),bytes);
  const sha=createHash("sha256").update(bytes).digest("hex");
  const command=". ./scripts/windows/Setup-Helpers.ps1; Test-SetupPayload $env:ALPR_TEST_PACKAGE $env:ALPR_TEST_MANIFEST";
  const env={ALPR_TEST_PACKAGE:fixture,ALPR_TEST_MANIFEST:sha};
  const valid=ps(command,env);
  assert.equal(valid.status,0,valid.stdout+valid.stderr);
  assert.notEqual(ps(command,{...env,ALPR_TEST_MANIFEST:"0".repeat(64)}).status,0);
  await writeFile(path.join(fixture,"Install.ps1"),"# changed");
  assert.notEqual(ps(command,env).status,0);
  await writeFile(path.join(fixture,"Install.ps1"),"# fixture");
  await writeFile(path.join(fixture,"extra.txt"),"unexpected");
  assert.notEqual(ps(command,env).status,0);
});
test("prerequisite archives reject traversal before extracting any file", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-archive-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const result=ps("Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem; . ./scripts/windows/Setup-Helpers.ps1; $file=Join-Path $env:ALPR_TEST_ROOT 'bad.zip'; $archive=[IO.Compression.ZipFile]::Open($file,[IO.Compression.ZipArchiveMode]::Create); $stream=$archive.CreateEntry('../outside.txt').Open(); $stream.Dispose(); $archive.Dispose(); try { Expand-SetupArchive $file (Join-Path $env:ALPR_TEST_ROOT 'output') 'ffmpeg'; exit 3 } catch { if($_.Exception.Message -notmatch 'Unsafe'){throw}; if(Test-Path -LiteralPath (Join-Path $env:ALPR_TEST_ROOT 'output')){exit 4}; Write-Output 'Traversal rejected without extraction' }",{ALPR_TEST_ROOT:fixture});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/Traversal rejected/);
});
test("Windows update extraction includes hidden files and rejects links and case collisions before extraction",{skip:!powershell},async t=>{
 const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-update-unzip-"));t.after(()=>rm(fixture,{recursive:true,force:true}));
 const result=ps(`Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
 $ErrorActionPreference='Stop'
 foreach($kind in @('valid','link','collision','traversal')) {
  $folder=Join-Path $env:ALPR_TEST_ROOT $kind;[void][IO.Directory]::CreateDirectory($folder)
  $archive=Join-Path $folder 'update.zip';$target=Join-Path $folder 'package'
  $zip=[IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
  $entry=$zip.CreateEntry('app/.next/BUILD_ID');$stream=$entry.Open();$stream.WriteByte(65);$stream.Dispose()
  if($kind -eq 'link'){$entry.ExternalAttributes=0x400}
  if($kind -eq 'collision'){$stream=$zip.CreateEntry('APP/.NEXT/build_id').Open();$stream.Dispose()}
  if($kind -eq 'traversal'){$stream=$zip.CreateEntry('../outside').Open();$stream.Dispose()}
  $zip.Dispose()
  if($kind -eq 'valid'){
   & ./scripts/windows/Expand-Update.ps1 $archive $target
   if((Get-Content -LiteralPath (Join-Path $target 'app/.next/BUILD_ID') -Raw) -ne 'A'){throw 'Hidden build files were lost'}
  } else {
   $rejected=$false
   try{& ./scripts/windows/Expand-Update.ps1 $archive $target}catch{$rejected=$true}
   if(!$rejected -or (Test-Path -LiteralPath $target)){throw 'Unsafe archive was extracted'}
  }
 }
 Write-Output 'Update archives verified'`,{ALPR_TEST_ROOT:fixture});
 assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/Update archives verified/);
});
test("PostgreSQL extraction includes runtime files and excludes other applications", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-pgzip-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const result=ps("Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem; . ./scripts/windows/Setup-Helpers.ps1; $archive=[IO.Compression.ZipFile]::Open((Join-Path $env:ALPR_TEST_ROOT 'pg.zip'),[IO.Compression.ZipArchiveMode]::Create); foreach($name in @('pgsql/bin/postgres.exe','pgsql/lib/runtime.dll','pgsql/share/sample.conf','pgsql/pgAdmin4/unused.txt')){ $stream=$archive.CreateEntry($name).Open(); $stream.Dispose() }; $archive.Dispose(); Expand-SetupArchive (Join-Path $env:ALPR_TEST_ROOT 'pg.zip') (Join-Path $env:ALPR_TEST_ROOT 'output') 'postgresql'",{ALPR_TEST_ROOT:fixture});
  assert.equal(result.status,0,result.stdout+result.stderr);
  for(const name of ["bin/postgres.exe","lib/runtime.dll","share/sample.conf"]) await readFile(path.join(fixture,"output","pgsql",name));
  await assert.rejects(readFile(path.join(fixture,"output","pgsql","pgAdmin4","unused.txt")),{code:"ENOENT"});
});
test("setup cleanup refuses a directory outside its recorded private workspace", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-cleanup-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  await mkdir(path.join(fixture,"keep"));
  await writeFile(path.join(fixture,"keep","important.txt"),"retained");
  const result=ps("& ./scripts/windows/Setup.ps1 -Operation cleanup -WorkRoot (Join-Path $env:ALPR_TEST_ROOT 'keep')",{ALPR_TEST_ROOT:fixture});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Unexpected\s+private\s+Setup\s+workspace/);
  assert.equal(await readFile(path.join(fixture,"keep","important.txt"),"utf8"),"retained");
});
test("setup cleanup removes only its recorded attempt and preserves sibling data", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-owned-cleanup-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const work=path.join(fixture,"ALPR Community Setup","20260101000000-123");
  const retained=path.join(fixture,"ALPR Community","management");
  await mkdir(work,{recursive:true});
  await mkdir(retained,{recursive:true});
  await writeFile(path.join(retained,"important.txt"),"retained");
  await writeFile(path.join(work,"setup-state.json"),JSON.stringify({workRoot:work,formatVersion:1}));
  await writeFile(path.join(work,"administrator-password.txt"),"temporary-fixture-password");
  const result=ps("& ./scripts/windows/Setup.ps1 -Operation cleanup -WorkRoot $env:ALPR_TEST_WORK",{
    ProgramData:fixture,ALPR_TEST_WORK:work,
  });
  assert.equal(result.status,0,result.stdout+result.stderr);
  await assert.rejects(readFile(path.join(work,"setup-state.json")),{code:"ENOENT"});
  assert.equal(await readFile(path.join(retained,"important.txt"),"utf8"),"retained");
});
test("setup creates private scratch directories and rejects a foreign owner", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-private-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const result=ps(". ./scripts/windows/Setup-Helpers.ps1; $folder=Join-Path $env:ALPR_TEST_ROOT 'private'; Protect-SetupDirectory $folder; $acl=Get-Acl -LiteralPath $folder; if(-not $acl.AreAccessRulesProtected){throw 'Inheritance not protected'}; $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]); if(@($rules | Where-Object { $_.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544',$sid) }).Count){throw 'Unexpected directory access'}; $foreign=New-Object Security.AccessControl.DirectorySecurity; $foreign.SetOwner((New-Object Security.Principal.SecurityIdentifier('S-1-1-0'))); function Get-Acl { return $foreign }; try { Protect-SetupDirectory $folder; exit 3 } catch { if($_.Exception.Message -notmatch 'another Windows account'){throw}; Write-Output 'Private creation and foreign ownership rejection passed' }",{ALPR_TEST_ROOT:fixture});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/foreign ownership rejection passed/);
});
test("uninstall rejects foreign service ownership before stopping either service", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-setup-uninstall-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const programs=path.join(fixture,"programs"),programData=path.join(fixture,"data");
  const installRoot=path.join(programs,"ALPR Community"),dataRoot=path.join(programData,"ALPR Community");
  const pgBin=path.join(installRoot,"prerequisites","postgresql","bin");
  await mkdir(pgBin,{recursive:true});
  await mkdir(path.join(dataRoot,"management"),{recursive:true});
  await writeFile(path.join(installRoot,"installation.json"),JSON.stringify({installRoot,dataRoot,pgBin,profile:"windows-native"}));
  const result=ps("$env:ProgramFiles=$env:ALPR_TEST_PROGRAMS; $env:ProgramData=$env:ALPR_TEST_DATA; $global:stopped=$false; function Get-CimInstance { param($ClassName,$Filter); if($Filter -match 'App'){ return [pscustomobject]@{PathName=('\"' + $env:ProgramFiles + '\\ALPR Community\\services\\ALPRCommunityApp.exe\"')} }; return [pscustomobject]@{PathName='\"C:\\OtherApplication\\pg_ctl.exe\" runservice'} }; function Stop-Service { $global:stopped=$true; throw 'Unexpected stop' }; try { & ./scripts/windows/Uninstall.ps1; exit 3 } catch { if($_.Exception.Message -notmatch 'different installation'){throw}; if($global:stopped){exit 4}; Write-Output 'Ownership refused before service changes' }",{
    ALPR_TEST_PROGRAMS:programs,ALPR_TEST_DATA:programData,
  });
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/Ownership refused/);
  await readFile(path.join(installRoot,"installation.json"));
});
test("graphical setup pins each prerequisite and its build compiler", async () => {
  const pins=JSON.parse(await readFile(path.join(root,"scripts/windows/setup-prerequisites.json"),"utf8"));
  for(const name of ["postgresql","ffmpeg","visualCpp","compiler"]){
    assert.match(pins[name].url,/^https:\/\//);
    assert.match(pins[name].sha256,/^[0-9a-f]{64}$/);
  }
  assert.equal(pins.postgresql.version,"17.12");
  // The previous gyan.dev package URL returned 404 while the identical release asset remained available.
  assert.equal(pins.ffmpeg.version,"8.1.2");
  assert.equal(pins.ffmpeg.url,"https://github.com/GyanD/codexffmpeg/releases/download/8.1.2/ffmpeg-8.1.2-essentials_build.zip");
  assert.equal(pins.ffmpeg.sha256,"db580001caa24ac104c8cb856cd113a87b0a443f7bdf47d8c12b1d740584a2ec");
  assert.match(pins.visualCpp.url,/^https:\/\/download\.visualstudio\.microsoft\.com\//);
});

test("Setup retries transient failures, checks the download hash and keeps private URLs out of errors", {skip:!powershell}, async t => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), "alpr-download-"));
  t.after(() => rm(fixture, {recursive:true,force:true}));
  const file = path.join(fixture, "source.zip");
  await writeFile(file, "fixture");
  const result = ps(`
    . ./scripts/windows/Setup-Helpers.ps1
    function Start-Sleep {}
    function Open-SetupDownload {
        $script:tries++
        if ($script:tries -eq 1 -or $mode -eq 'timeout') {
            throw [Net.WebException]::new('private server message',[Net.WebExceptionStatus]::Timeout)
        }
        return [Net.WebRequest]::Create([Uri]$env:ALPR_TEST_FILE).GetResponse()
    }
    $pin = @{version='8.1.2';url='https://example.org/file?private-token';sha256=(Get-FileHash $env:ALPR_TEST_FILE).Hash}
    foreach ($mode in 'success','timeout','mismatch') {
        $script:tries = 0
        if ($mode -eq 'mismatch') { $pin.sha256 = '0' * 64 }
        try {
            Get-SetupDownload $pin ($env:ALPR_TEST_FILE + '.out') 'FFmpeg'
            if ($mode -ne 'success' -or $script:tries -ne 2) { throw 'Unexpected download success' }
        } catch {
            if ($mode -eq 'success' -or $script:tries -ne 3) { throw }
            Write-Output $_.Exception.Message
        }
    }`, {ALPR_TEST_FILE:file});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /FFmpeg 8\.1\.2 from example\.org \(Timeout\)/);
  assert.match(result.stdout, /FFmpeg 8\.1\.2 from example\.org \(SHA-256 checksum mismatch\)/);
  assert.doesNotMatch(result.stdout + result.stderr, /private-token|private server message/);
});


test("retained reinstall validates protected metadata and rejects substituted roots and unclean clusters", {skip:!powershell}, async (t) => {
  const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-retained-data-"));
  t.after(()=>rm(fixture,{recursive:true,force:true}));
  const result=ps(`. ./scripts/windows/Setup-Helpers.ps1;
    $root=Join-Path $env:ALPR_TEST_ROOT 'code'; $data=Join-Path $env:ALPR_TEST_ROOT 'data';
    Protect-SetupDirectory $data; Protect-SetupDirectory (Join-Path $data 'management');
    [void][IO.Directory]::CreateDirectory((Join-Path $data 'management/postgres'));
    [IO.File]::WriteAllText((Join-Path $data 'management/postgres/PG_VERSION'),'17');
    $record=@{formatVersion=1;profile='windows-native';installRoot=$root;dataRoot=$data;pgBin=(Join-Path $root 'prerequisites/postgresql/bin');current='0.1.47-aaaaaaaaaaaa';environment=@{ALPR_DATA_DIR=$data;DB_NAME='postgres';DB_USER='postgres';DB_HOST='127.0.0.1:5433';PORT='3000';HOSTNAME='127.0.0.1';DB_PASSWORD='fixture';ADMIN_PASSWORD='fixture'}};
    $metadata=Join-Path $data 'management/uninstalled-installation.json';
    [IO.File]::WriteAllText($metadata,($record|ConvertTo-Json)); [void](Get-RetainedSetup $root $data);
    $record.dataRoot='C:/UnrelatedData';[IO.File]::WriteAllText($metadata,($record|ConvertTo-Json));
    try {[void](Get-RetainedSetup $root $data);throw 'Expected identity refusal'}catch{if($_.Exception.Message -notmatch 'identity is invalid'){throw}};
    $record.dataRoot=$data;[IO.File]::WriteAllText($metadata,($record|ConvertTo-Json));
    [IO.File]::WriteAllText((Join-Path $data 'management/postgres/postmaster.pid'),'123');
    try {[void](Get-RetainedSetup $root $data);throw 'Expected running database refusal'}catch{if($_.Exception.Message -notmatch 'cleanly stopped'){throw}};
    Remove-Item -LiteralPath (Join-Path $data 'management/postgres/postmaster.pid');
    $acl=Get-Acl -LiteralPath $metadata;$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier('S-1-1-0')),'Write','Allow')));Set-Acl -LiteralPath $metadata -AclObject $acl;
    try {[void](Get-RetainedSetup $root $data);throw 'Expected writable metadata refusal'}catch{if($_.Exception.Message -notmatch 'writable by another account'){throw}};
    Write-Output 'Retained data ownership, identity and running-cluster refusals passed'`,{ALPR_TEST_ROOT:fixture});
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.match(result.stdout,/refusals passed/);
});

test("compiled setup cannot finish after a failed or unverified application installation",{
  skip:process.platform!=="win32"||!existsSync(compiler),
},async()=>{
  for(const failure of ["none","exit","error-zero","missing-completion","missing-port"])assert.equal((await verifyWindowsSetupInstall({compiler,failure})).verified,true);
  const source=await readFile(path.join(root,"scripts/windows/CommunitySetup.iss"),"utf8");
  const broken=source.replace(" or (LastError <> '') or (not OperationComplete) or (InstalledAppPort < 1024)","");assert.notEqual(broken,source);
  await assert.rejects(verifyWindowsSetupInstall({compiler,failure:"error-zero",sourceText:broken}),/incorrectly reported success/);
});
test("setup completion requires the expected selected release and its owned running listener",{skip:!powershell},async t=>{
 const fixture=await mkdtemp(path.join(os.tmpdir(),"alpr-completion-"));t.after(()=>rm(fixture,{recursive:true,force:true}));
 const payload=path.join(fixture,"payload"),installed=path.join(fixture,"installed");await mkdir(payload);await mkdir(path.join(installed,"host"),{recursive:true});
 const commit="b".repeat(40),current="0.1.49-"+commit.slice(0,12);
 await writeFile(path.join(payload,"windows-package.json"),JSON.stringify({version:"0.1.49",commit}));
 const record={installRoot:installed,current:"0.1.47-aaaaaaaaaaaa",environment:{PORT:"3001",DB_HOST:"127.0.0.1:5434"}};await writeFile(path.join(installed,"installation.json"),JSON.stringify(record));
 const controller=path.join(installed,"host/Service-Control.ps1");
 const check=()=>ps('. ./scripts/windows/Setup-Helpers.ps1; Test-InstalledSetupPayload $env:ALPR_TEST_PAYLOAD $env:ALPR_TEST_INSTALL',{ALPR_TEST_PAYLOAD:payload,ALPR_TEST_INSTALL:installed});
 assert.notEqual(check().status,0);
 await writeFile(path.join(installed,"installation.json"),JSON.stringify({...record,current}));
 await writeFile(controller,"param([string]$Operation)\nWrite-Output '"+JSON.stringify({current,commit,status:"Running",listenerOwned:false})+"'\n");
 assert.notEqual(check().status,0);
 await writeFile(controller,"param([string]$Operation)\nWrite-Output '"+JSON.stringify({current,commit,status:"Running",listenerOwned:true})+"'\n");
 const result=check();assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/ALPR_SETUP_PORT:3001/);
});

test("production installer handlers compile, including Docker export and UTF-8 result paths", {
  skip: process.platform !== "win32" || !existsSync(compiler),
}, async () => {
  const { verifyWindowsSetupCompilation } = await import("../scripts/test-windows-setup-compile.mjs");
  assert.deepEqual(await verifyWindowsSetupCompilation({ compiler }), { verified: true, executed: false });
});

test("PostgreSQL Setup preserves both program trees and reverts on a failed health check", { skip: !powershell }, async t => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), "alpr-pg17-swap-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const result = ps(`
    $ErrorActionPreference='Stop'
    . ./scripts/windows/Setup-Helpers.ps1
    [void][scriptblock]::Create((Get-Content -Raw ./scripts/windows/Patch-Postgres.ps1))
    $parent = $env:ALPR_TEST_DIR
    $active = Join-Path $parent 'postgresql'
    [void][IO.Directory]::CreateDirectory($active)
    [IO.File]::WriteAllText((Join-Path $active 'version'),'17.10')
    foreach ($fail in @($true, $false)) {
      $stage = Join-Path $parent ('pg-update-' + [guid]::NewGuid().ToString('N'))
      $new = Join-Path $stage 'pgsql'
      [void][IO.Directory]::CreateDirectory($new)
      [IO.File]::WriteAllText((Join-Path $new 'version'),'17.12')
      $script:running=$true
      try {
        Switch-SetupPostgres $parent $stage { $script:running=$false } { $script:running=$true } {
          if (!(Test-Path -LiteralPath (Join-Path $active 'version')) -or !$script:running) { throw 'no server' }
          if ($fail) { throw 'intentional probe failure' }
        }
      } catch { if (!$fail -or $_.Exception.Message -ne 'intentional probe failure') { throw } }
      if (!$script:running) { throw 'service was not restarted' }
      $expected = if ($fail) { '17.10' } else { '17.12' }
      if ((Get-Content (Join-Path $active 'version')) -ne $expected) { throw 'incorrect active version' }
      $preserved = if ($fail) { 'failed' } else { 'previous' }
      if (!(Test-Path -LiteralPath (Join-Path $stage $preserved))) { throw 'program copy missing' }
    }
    Write-Output 'both program trees preserved'
  `, { ALPR_TEST_DIR: fixture });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /both program trees preserved/);
});
