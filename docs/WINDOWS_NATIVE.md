# Native Windows installation

This implementation belongs to ALPR Database Community. Windows and Linux use
the same application, version, database schema, authentication, integrations,
and AI models. Their installation and maintenance operations differ.

The native Windows package requires no Docker or WSL. Tagged Community releases
produce stable installers; branch builds are marked preview. Download the
Windows setup executable and its checksum from the matching GitHub release.

For installation without a terminal, start with the
[step-by-step Windows guide](WINDOWS_INSTALL.md). This document contains the
administrator, architecture, migration and maintainer details.

## Targets and current evidence

Native Windows is a stable Community installation path. Release 0.1.51 updates
were confirmed by operators on Windows 10 Pro 22H2 and Windows 11 Home on
October 7, 2026. Those confirmations are distinct from independent attestation
of an exact running commit on each desktop.

| Target | Coverage | Scope |
| --- | --- | --- |
| Windows 10 22H2 x64, build 19045 | Pro VM installation, sign-in, Settings, LAN access, Blue Iris ingestion and earlier-build restart checks; operator-confirmed 0.1.51 upgrade | Other desktop editions and integration combinations require further coverage |
| Windows 11 x64 | Home installation, earlier-build reboot and repair, protected service accounts/ACLs, loopback database, portable backup and operator-confirmed 0.1.51 upgrade | Broader real-camera integration coverage continues |
| Home, Pro, Enterprise, Education | Same desktop installer; no edition-specific feature dependency | Enterprise and Education have not been separately tested |

The exact final 0.1.51 package passed all three CPU model probes, chosen-password
sign-in, all 28 Settings routes, ingestion/images, direction/timing persistence
and graceful Live Feed shutdown. Compiled Setup, rollback, retained-data
reinstall and the public update download/complete manifest were verified.
Populated actual Windows SCM tests used prior 0.1.47 and target 0.1.50 application
packages with the corrected updater scripts whose hashes matched 0.1.51.
All 105 synthetic direction observations were preserved by that corrected update.
Security/platform CI passed; its Windows Server runner supplements desktop
checks and is not an additional supported installation target.

Earlier Windows 10 checks exercised overview crops, embeddings and one
repeat-vehicle comparison. That demonstrates the workflow, not general ReID
accuracy. Overnight availability observation is optional and cannot establish
absence of memory leaks. Long-running resource checks and wider integration
coverage remain ongoing work, not unfinished publication gates.

Windows Server, ARM64, 32-bit Windows and LTSC are outside the supported target.
The installer rejects Server, ARM64, 32-bit PowerShell, older Windows 10 builds,
network shares, reparse-point roots and non-NTFS volumes. Windows 10 compatibility
does not extend Microsoft's Windows 10 support period.

Services use normal automatic startup with a PostgreSQL readiness check. There
is no fixed two-minute delay. The shared UI requires Chrome/Edge 111 or newer
or Firefox 128 or newer; use a current supported browser.

## Graphical setup

The Windows setup executable is the user-facing installation path. It includes
the Community application, Node, WinSW, recognition models, and a graphical
password screen. Users do not need a terminal, Docker, WSL, or developer tools.

For a new installation:

1. Open the [latest stable release](https://github.com/prsmith777/ALPR-Database-Community/releases/latest)
   on the target Windows computer or VM and download
   `ALPR-Community-VERSION-Windows-x64-Setup.exe` from **Assets**.
2. Double-click it and approve the Windows administrator prompt.
3. Choose **Start with an empty database**, or choose **Move an existing ALPR
   database and images** and select its verified migration backup folder.
   For migration, pause ingestion on the old installation before continuing.
4. Choose and confirm an ALPR administrator password, then click **Install**.
   Select **Allow access from other devices on my local network** if cameras
   or another computer will connect to ALPR.
5. Wait for setup to finish. Click **Finish** to open ALPR in the browser.
   Sign in with that password; leave the username blank on the initial login.

An internet connection is required. Setup downloads PostgreSQL 17.12 and FFmpeg
8.1.2 directly from their publishers using fixed versions and SHA-256 checksums.
It installs the Microsoft Visual C++ x64 runtime when needed, verifying its
checksum and Microsoft signature. If that component requires a reboot, restart
Windows and run setup again. PostgreSQL and FFmpeg are copied into the protected
application directory, so users do not need to maintain separate tool folders.

Setup checks the OS, package inventory, ports, and all three recognition models
before creating ALPR services or its database. Download/extraction scratch space
is private to the installer and removed when it exits. The chosen password is
passed through a private temporary file rather than a command-line argument.
Downloads show their actual percentage when the server supplies a size.
Extraction, database restore, service startup, and removal show animated progress
with the current operation because those steps have no reliable percentage.

An **ALPR Database Community** shortcut opens the application. Windows **Apps &
features** can remove the app and its services while preserving plate records,
images, settings, and backups in `C:\ProgramData\ALPR Community`. Run Setup again
and select **Restore the ALPR data already on this computer** to reconnect data
kept after uninstall. Setup selects this option automatically when protected
recovery metadata is present and program files have been removed. Existing
passwords, API key, image files, settings, ports and network preference are kept.
The password and migration pages are skipped for this mode.

Before recovery, Setup verifies ownership, local paths, PostgreSQL 17, a cleanly
stopped database and available ports. It refuses an older application version.
A checksum-verified cold database copy, authentication, settings and installation
metadata are kept under `management\reinstall-backups` before database migrations
or service registration. Allow free disk space for this backup. Images stay in
their existing storage directory. A failed setup preserves the data and backup
for diagnosis; do not delete either to work around an error.

For an existing installation, Setup selects **Update ALPR already installed on
this computer**. This creates a verified recovery backup, updates the application
in place, and enables **Settings → Software Updates**. Keep your existing password;
no uninstall, manual database export, or new API key is required. This mode
requires a newer application version and refuses unrelated services or data.

The setup executable is currently unsigned. Windows may show an unknown-publisher
or SmartScreen prompt. Verify the download against the published SHA-256 checksum.
Signing is separate from the preview/stable release channel.

The setup build executes a compiled startup probe before producing the installer.
It creates the real password controls and temporary workspace name, then exits
before installation. The probe includes no payload or installation actions and
requires no administrator privileges. It also runs on Windows Server CI without
changing the desktop OS requirements of the delivered installer. This catches
script runtime errors that successful Inno compilation alone cannot detect;
actual VM installation, service, reboot, and uninstall acceptance remain separate.

The setup build also installs and removes a disposable, non-elevated fixture
using the actual uninstall event handlers. It waits for Inno's second phase and
checks the log for runtime errors as well as checking file removal and retained
data. Regression coverage reproduces the former progress-window error after
removal, and checks that failed ownership or service-removal checks preserve
program files. Uninstall returns to normal file-removal progress before Inno
destroys the window; post-uninstall events do not access its controls.

The runtime test signs in with the chosen password and requests every Settings
page with the build checkout made unavailable. Release metadata uses a static
JSON import so the standalone bundle carries its version rather than resolving
package.json from the maintainer's machine.

### PostgreSQL 17 maintenance

Verify a separate restorable backup and review the [PostgreSQL upgrade notes](UPDATES.md#preparing-for-v0167).
Allow downtime and disk space for the recovery dump and program copies.
Finish any previous application update first.

1. In **Settings → Software Updates**, check for updates and install v0.1.67.
2. If upgrading from 0.1.64 or earlier, the old updater installs the app first.
   After restart, look for **Bundled PostgreSQL** on the same page. If offered,
   type **UPDATE POSTGRESQL** and select **Update PostgreSQL**.
   This step leaves the app version and its
   rollback copy unchanged. You can also run it after accepting the app update.
3. Check the running version, sign-in, older images and new reads before
   accepting the app update. If the download fails, check the updater log and
   retry. If service recovery fails, preserve the logs, backups and program
   copies for administrator recovery.

From 0.1.65 onward the Windows worker also applies newer bundled PostgreSQL 17
patches with application updates. It verifies the pinned archive, stops ALPR,
verifies a backup, swaps the server programs and checks the original data
directory, server version and table counts. On a startup or version check
failure it restores the previous programs. App rollback leaves a successful
minor server patch installed. Database-only dumps are retained separately
under the protected management backups directory.

Graphical Setup still updates an older installation and installs PostgreSQL
on new systems. External servers and major upgrades require separate planning.

### Supervised Settings repair

For an already-installed preview with the Settings packaging defect, a maintainer
can build a separate graphical repair from a verified fixed package and the exact
previous package:

~~~powershell
node scripts/build-windows-repair.mjs 'dist\FIXED_PACKAGE' 'dist\INSTALLED_PACKAGE'
~~~

Users double-click that repair executable, approve elevation, and click **Repair**.
It verifies the exact installed source commit and every target checksum, requires
an unchanged version, schema, and migration file, stages the new code, records the
previous protected installation metadata, and restarts only the application.
It preserves the password, configuration, images and database. It runs no schema
migration or database restore. A failed startup restores the previous application
selection and checks that its service owns the listener. Both code releases and
the protected repair record remain available. This supervised repair does not
replace the planned general upgrade, reinstallation, or repair workflow.

## Local network access

Localhost is the default. Selecting network access listens on all IPv4 interfaces
and creates one owned Windows firewall rule for the application port (normally
3000), TCP, with remote addresses restricted to `LocalSubnet` and edge traversal
blocked. It applies to all Windows network profiles so the same home network
works even when Windows labels it Public; it does not change that profile.
The database remains on loopback and no database firewall rule is created.
This option is for a local network; it does not set up internet access or HTTPS.

For an already-installed supervised preview, the maintainer can build the small
graphical tool with `node scripts/build-windows-network.mjs` from clean source.
It requires the original preview commit in Git history to pin the existing
uninstaller checksum. Users double-click `ALPR-Network-Access-...exe`, approve
elevation, leave **Allow other computers and cameras on my local network**
selected, and click **Apply**. The tool displays the addresses to open from
other devices. Choose **Only this computer** and apply again to disable access.

The tool verifies release checksums and service ownership under the shared
maintenance lock. It refuses pending updates and unexpected firewall rules,
preserves credentials and stored data, and restarts only the application.
It verifies health, process ownership and listener binding after the change.
If the change fails, it restores the previous binding and firewall state.
It also upgrades the exact original preview's uninstall script so uninstall
removes the owned LAN rule. No database migration or restore runs.

Automated tests use isolated fixtures and mocked service/firewall commands;
compiled wizard startup also runs without installation or elevation. Actual
desktop elevation, firewall enforcement and access from another LAN device
remain acceptance checks on Windows 10 and Windows 11.

## Build a preview

On Windows x64 with Node.js 24 and Yarn Classic:

~~~powershell
yarn install --frozen-lockfile --ignore-scripts
node scripts/install-openvino-runtime.mjs
yarn test
yarn typecheck
yarn lint
yarn test:sanitize
yarn package:windows --preview
yarn package:windows:setup --package 'dist\alpr-community-VERSION-COMMIT-windows-x64' --preview
~~~

Replace the setup command's package path with the directory printed by the native
package build. The setup builder downloads a checksum-pinned Inno Setup 6.7.3
compiler in portable mode into the build cache. It does not install a compiler
or ALPR services on the build machine. The output in `dist\setup` includes the
single setup executable, its SHA-256 sidecar, and a build record identifying the
payload commit and prerequisite pins. Build setup from the same clean source
commit as its native package.

Packaging always rebuilds the application and embeds the exact source commit
and preview/stable channel. Stable packages require a clean exact version tag.
The preview records its base commit and the checksums of all shipped files;
uncommitted development changes are explicitly labeled preview.

The output under dist contains the standalone app, the build's Node.exe,
checksum-pinned WinSW 2.12.0, native OpenVINO DLLs, all three AI models,
the installer, fixed service control, schema, migrations, and maintenance CLI.
The packaging gate runs CPU inference for detection, embedding, and attributes
using the final bundled Node.exe and loads Sharp, bcrypt, pg, and MQTT there.
Dependency licenses and third-party source links accompany the package.

The graphical installer acquires PostgreSQL and FFmpeg automatically. The
unwrapped native package also supports the operator workflow below with existing
prerequisites. Signed distribution and release asset publishing remain release
work.

## Operator installation from the native package

Use a clean test VM initially. Install PostgreSQL 17 command-line tools and an
FFmpeg distribution containing ffmpeg.exe and ffprobe.exe. Install the Microsoft
Visual C++ x64 runtime required by OpenVINO if its DLL loading probe reports it
missing. PostgreSQL's installer may create its own database service; ALPR creates
a separate cluster and service, defaulting to loopback port 5433.

Open a 64-bit PowerShell window in the verified package directory:

Extract the package into a short path, such as C:\ALPR-downloads. The installer
refuses file paths beyond inbox PowerShell's legacy path limit before mutation.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1 -CheckOnly -AllowPreview -FfmpegBin 'C:\Tools\ffmpeg\bin'
~~~

CheckOnly verifies OS, files, package hashes, prerequisites, unused installation
locations, available ports, and model inference. It does not initialize a
database, create directories, register services, or modify firewall rules.

This execution policy applies only to the installer process. It does not change
the machine or user policy.

After those checks pass, run the same command in an elevated PowerShell window
without CheckOnly. Use AllowPreview only for an explicitly trusted development
package. Verify a distributed package against its maintainer-provided checksum
before running any installer or bundled executable.

Defaults:

| Resource | Location |
| --- | --- |
| Application and replaceable releases | C:\Program Files\ALPR Community |
| Authentication/configuration/images/logs | C:\ProgramData\ALPR Community |
| Private database, backups, initial login | Data root\management |
| Application service | ALPRCommunityApp, LocalService with service SID |
| Database service | ALPRCommunityDatabase, NetworkService with service SID |
| Application listener | 127.0.0.1:3000 |
| Database listener | 127.0.0.1:5433 |

InstallRoot, DataRoot, PgBin, FfmpegBin, AppPort, and DatabasePort are configurable.
The release and data roots must be separate and unused. The app service has read
access to code and modification rights only on its own runtime directories.
Database files and rollback backups exclude the app service. Secrets are
generated locally and stored under protected NTFS ACLs, never in source.

The app uses normal automatic startup with a dependency on the database service.
Its launcher immediately tests an authenticated, read-only PostgreSQL query and
starts ALPR as soon as that succeeds. A failed check is retried once per second,
with connection/query timeouts and a total startup budget of 60 seconds. Failure
exits the launcher so Windows can retry the application service after 10 seconds.
Stopping during readiness cancels the wait without launching ALPR. There is no
unconditional boot delay.
WinSW sends Ctrl+C and allows 60 seconds for Next.js to shut down. Application/service
logs and PostgreSQL logs have bounded rotation. Initial administrator login is
saved in management\initial-login.txt, accessible to Administrators; store the
password and delete that file after first sign-in.

Localhost is the default. `ListenOnNetwork` deliberately changes the app listener
to `0.0.0.0` and creates the local-subnet application firewall rule described
above. Network access requires this explicit installer selection. An operator
must separately configure HTTPS and access controls for use beyond a local LAN.

A failed install stops only services it registered and preserves its data and
private installer-error.txt for diagnosis. It does not delete an existing
installation or database. CheckOnly refuses an already-used installation.

## Native maintenance

Starting with v0.1.48, Windows uses the shared **Settings → Software Updates**
workflow:

1. Select **Check for updates** and review the stable Community release.
2. Confirm **Install** for that version. ALPR downloads and verifies its Windows
   package while the current application keeps running, then pauses ALPR to
   create and verify a recovery backup before migrating and restarting.
3. Leave the page open; it reconnects after restart. Complete the real-use checks
   and select **Accept update**. Rollback remains available with an explicit
   warning that it discards writes made after the backup.

Older installations need to run the latest graphical installer (v0.1.49 or newer) once
using its existing-installation update option. Fresh installs include the updater.
An offline updater is reported on the page, with Windows-specific instructions.

`ALPRCommunityUpdater` runs separately from the application, starts automatically
at boot, and continues publishing progress while the application is stopped.
Only authenticated ALPR administrators can submit browser requests. The service
accepts the same fixed operations and exact confirmations as Linux; requests
cannot specify executables, command arguments, download URLs, or filesystem paths.
Code, backups, updater logs, locks, and claimed requests are protected from the
application account. Its inbox permits request-file creation but no subdirectories;
the application can read service-owned status and heartbeat files.

Only newer, published, stable releases from this Community repository are accepted.
Windows update ZIPs and metadata have GitHub-provided SHA-256 digests; metadata
also pins the source tag's commit, package manifest, and archive. Downloads are
bounded and restricted to GitHub HTTPS hosts. Extraction rejects traversal,
links, case collisions, and oversized archives before writing package files.
The complete package is checked and its native models probed before stopping ALPR.

When migration or technical validation fails, the UI updater attempts verified
automatic rollback. Writes during an unsuccessful update may be discarded.
Private recovery records allow interrupted operations to be recovered after a
service restart without replaying the original install request. A live maintenance
process is never replaced. Preserve all data and recovery files if recovery fails.

Accepted backups are kept for at least 14 days. A subsequent update archives the
previous backup record without deleting its files, so another release does not
require uninstalling or manually discarding a recovery copy. The current update
must still be accepted or rolled back before another installation.

Maintainers publish the `ALPR-Community-VERSION-Windows-x64-Update.zip` and `.json`
assets generated by `yarn package:windows:update --package VERIFIED_PACKAGE`
alongside the graphical installer. These assets are required before publishing
the release; preview packages are refused by browser discovery.

For administrator troubleshooting, local maintenance commands remain available
from an elevated PowerShell window:

~~~powershell
$env:ALPR_WINDOWS_INSTALLATION = 'C:\Program Files\ALPR Community\installation.json'
$node = 'C:\Program Files\ALPR Community\runtime\node.exe'
$maintenance = 'C:\Program Files\ALPR Community\host\windows-maintenance.mjs'
& $node $maintenance status
~~~

A Windows update requires an already-extracted, newer, trusted package and the
independently obtained SHA-256 of its windows-package.json. It verifies every
file and stages/probes the package before stopping the existing app.

~~~powershell
$env:ALPR_UPDATE_ACKNOWLEDGE = 'ALPR_UPDATE_APPROVED'
& $node $maintenance update --package 'C:\ALPR-downloads\verified-package' --manifest-sha256 'MAINTAINER_PROVIDED_64_HEX_MANIFEST_HASH'
& $node $maintenance validate
~~~

The update records a custom-format PostgreSQL dump, dump checksum, exact table
counts, auth/configuration checksums, and each stored image's checksum before
migration. Auth/configuration and images stay outside releases. Technical checks
require healthy startup, the target version/commit, nondecreasing table counts,
and preservation of every pre-update stored image.
The controller also verifies the Windows service process tree and TCP listener
owner against the target release's Node.exe.

After verifying sign-in, search, ingestion, images, integrations, and restart:

~~~powershell
$env:ALPR_UPDATE_ACCEPTANCE = 'ALPR_UPDATE_ACCEPTED'
& $node $maintenance accept
~~~

Rollback discards database writes made after the pre-update dump. Confirm that
decision before setting its acknowledgement:

~~~powershell
$env:ALPR_UPDATE_ROLLBACK = 'ALPR_UPDATE_ROLLBACK'
& $node $maintenance rollback
~~~

Rollback verifies the dump/private files before stopping the app, restores the
public schema in one PostgreSQL transaction, preserves native directory ACLs,
restores auth/configuration and installation metadata, selects the previous
release, and checks exact table counts and retained images.

The local CLI requires cleaning the previous generation before another update.
The UI preserves that generation separately, as described above. Cleanup removes
only updater-owned recovery artifacts; it leaves releases and live data in place.

~~~powershell
$env:ALPR_UPDATE_CLEANUP = 'ALPR_UPDATE_CLEANUP'
& $node $maintenance cleanup
~~~

A failed backup restarts the existing app when possible. Local CLI updates require
explicit validation or rollback after migration failure; browser updates also
attempt automatic recovery. Concurrent maintenance is refused. Do not delete
maintenance locks or backup state while a process may still be running.

## Cross-platform import

The graphical setup imports a portable **folder**, containing:

- `postgres.dump` and its source-schema, PostgreSQL-version, row-count, and
  SHA-256 verification manifest;
- `storage/images`, `storage/thumbnails`, and `storage/derived`, where present;
- optional `config/settings.yaml` and `auth/auth.json`;
- `migration-backup.json`, sealing the exact file inventory and checksums.

Supported sources match the Linux wizard: Original ALPR v0.1.9-compatible or
Community v0.1.20 and later, on PostgreSQL 13 or 17. Unknown schemas, links,
Windows-invalid filenames, changed backups, and existing destination data are
refused. Copy the entire completed folder to Windows, including the manifests.
Do not copy PostgreSQL's physical data directory between operating systems.

For Docker sources on Windows or Linux, prefer the
[Docker source exporter](DOCKER_TO_WINDOWS_MIGRATION.md). It displays the source
profile and record count and produces this verified bundle without requiring a
native Windows installation first. The advanced endpoint procedure below remains
available for non-Docker Linux sources.

### Create the backup on Linux

This step is performed by the source administrator. Keep the original database
and storage, stop its ALPR app, ingestion, jobs, and other writers, and leave
PostgreSQL running. Use a separate current Community checkout with Node.js 24
and PostgreSQL 17 client tools. Confirm the actual source endpoint and mounted
storage/config/auth paths before running the export. The database password
must be supplied privately through the environment, never in a command argument.

~~~bash
export ALPR_MIGRATION_SOURCE_HOST='SOURCE_DATABASE_HOST'
export ALPR_MIGRATION_SOURCE_PORT='SOURCE_DATABASE_PORT'
export ALPR_MIGRATION_SOURCE_DATABASE='postgres'
export ALPR_MIGRATION_SOURCE_USER='postgres'
read -rsp 'Source database password: ' ALPR_MIGRATION_SOURCE_PASSWORD; echo
export ALPR_MIGRATION_SOURCE_PASSWORD
export ALPR_MIGRATION_SOURCE_SSLMODE='prefer'
export ALPR_MIGRATION_SOURCE_QUIESCED='ALPR_SOURCE_QUIESCED'
export ALPR_MIGRATION_DUMP_PATH='/PRIVATE_BACKUP_PARENT/postgres.dump'
node scripts/postgres-major-migration.mjs dump
node scripts/community-migration-bundle.mjs create \
  --dump "$ALPR_MIGRATION_DUMP_PATH" \
  --storage '/ABSOLUTE_SOURCE_STORAGE' \
  --config '/ABSOLUTE_SOURCE_CONFIG/settings.yaml' \
  --auth '/ABSOLUTE_SOURCE_AUTH/auth.json' \
  --output '/PRIVATE_BACKUP_PARENT/alpr-windows-migration'
unset ALPR_MIGRATION_SOURCE_PASSWORD
~~~

Use a new, private backup parent outside the checkout. Replace the endpoint and
absolute path placeholders; omit `--config` or `--auth` only when that file does
not exist. If the Linux app uses `BLUEIRIS_*` environment overrides, supply those
same effective values privately to the bundle command so its connection and
password are preserved. Supply the source's IANA `TZ` value to preserve its
installation time zone. The Linux `.env` and old database credentials are not
copied into the Windows installation. Treat the completed backup as private:
it contains plate data, credentials, integration keys, and password hashes.

### Create the backup on Windows

On a native installation that includes this feature, open **ALPR Migration
Backup** from Start, approve elevation, choose the backup location, and confirm
the brief ingestion pause. The tool stops the owned ALPR service, creates and
verifies the dump and file bundle under the shared maintenance lock, and restarts
the source service. Before importing elsewhere, pause source ingestion again.
Never run both targets as live ingestion destinations during the move.

### Restore and cut over

Run Setup on a fresh Windows target. Select **Move an existing ALPR database and
images**, choose the completed backup folder, and confirm source ingestion is
paused. Choose the destination administrator password and network access.
Setup stages and re-verifies the folder before creating its local database.

Import restores the dump transactionally, checks exact table inventories/counts
and source schema before upgrading, applies current migrations, and validates
record preservation using the normal native ReID retirement policy. It copies
and checks image hashes, normalizes legacy display paths, and refuses missing
referenced image files. Stored integration keys and named accounts are preserved;
the setup administrator password becomes the one chosen in Setup. Old browser
sessions are invalidated. Windows owns fresh database credentials and NTFS ACLs.
ALPR starts only after validation. A failed import preserves target data and its
private `management/migration-state.json` diagnostic without starting the app.

Check sign-in, representative images, reads/tags, camera settings, and a controlled
new ingestion on Windows. Review integration destinations before permitting
notifications. Switch Blue Iris's ALPR destination only after those checks;
keep the Linux source and backup until you have accepted the Windows installation.
The Windows import does not change the Linux system or switch camera traffic.
Records written to Windows after cutover are not present in the old Linux source.

## Maintainer validation checklist

For packaging, service, migration or integration changes, use the applicable
checks below on Windows 10 22H2 x64 and Windows 11 x64. Record the exact package,
test boundary and outcome; do not imply that isolated or earlier-build checks
cover every desktop edition and real integration.

1. Install with unused paths, including paths containing spaces. Confirm
   non-admin prerequisite checking, invalid-platform refusal, dependency
   failure refusal, and port-conflict refusal before mutation.
   Exercise the graphical setup with a normal Windows account, administrator
   elevation, chosen-password login, component downloads, cancellation,
   restart-required handling, shortcuts, and uninstall with retained data.
2. Verify app and database service accounts, service SIDs, NTFS ACL inheritance,
   protected secrets/backups, and absence of write access to code from the app.
3. Reboot; confirm database/app startup order, health, and graceful stop/restart.
   Enable local network access and verify signed-in use from another device;
   disable it and verify remote refusal with localhost still working. Confirm
   uninstall removes only the owned firewall rule and preserves stored data.
4. Sign in and ingest synthetic reads with images. Exercise search, dashboard,
   exports, all three AI models, and file/media retrieval.
5. Exercise a real Blue Iris camera, MQTT, and FFmpeg timeline export against
   operator-authorized test endpoints. Validate a Linux-to-Windows logical import.
6. Apply a newer Windows package. Verify backup, migration, acceptance/retention,
   corrupted-package refusal, interrupted backup, migration/start failure,
   transactional rollback, and preservation of protected data.
7. Pass the unchanged Linux CI and Docker runtime gates.

Windows CI provides build/unit/package evidence; its Windows Server runner
does not establish desktop behavior. Record applicable checks for each relevant
release and distinguish isolated automated tests from operator desktop reports.
Current stable-release evidence is summarized at the top of this document.

## Isolated Windows service acceptance

Run `scripts/test-windows-scm-runtime.mjs` in an elevated Windows desktop session
with a new package, an actual prior-version package, PostgreSQL 17 binaries,
FFmpeg binaries and an output JSON path. The test copies installer scripts into
a UUID-owned fixture and substitutes only fixed service identifiers. It uses
actual SCM, WinSW, LocalService and NetworkService accounts, service SID ACLs,
random loopback ports, protected installation metadata and the production
controller for start/stop and listener attestation. Working ALPR services and
data are excluded. It exercises version upgrade, transactional rollback,
uninstall, retained-data reinstall, password/API-key and settings preservation,
image checksums and verified recovery backups. Failed fixtures are kept for
diagnosis; cleanup checks service executable ownership before removing them.

### Retrying an interrupted Windows update

Use graphical Setup v0.1.49 or newer and keep the existing installation and data. A verified complete release copy is reused; an incomplete copy is preserved in the private releases directory before a replacement is prepared. Setup stops on reported update errors and requires the expected release and its owned running listener before showing completion. Do not treat the version in the setup window title alone as proof that the application was updated; verify Settings → Release afterward.

### Windows refuses to move a staged release folder

If the support log shows `EPERM`, `EACCES` or `EBUSY` while renaming a release folder, Windows has blocked that filesystem operation. The error alone does not identify a locking process or distinguish a temporary lock from a persistent permission denial. Use graphical Setup v0.1.50 or newer: it retries sharing/access failures for up to 30 seconds while rechecking the selected release and refusing links, then stops safely if access remains blocked. This preparation occurs before stopping the application or modifying the database. Keep the support log and existing release copies for diagnosis. Do not delete your database, uninstall ALPR, or disable antivirus to work around this error.

### Row-count validation during updates

The updater compares verified source and target SQL files. When both schema and
migrations are identical, it keeps the existing database schema instead of
replaying historical cleanup statements. Before starting the new application,
it checks every table against the stopped-source snapshot. Missing tables and
decreased counts stop the update and trigger recovery.

After startup, completed direction reevaluation/failure work and expired login
limits/sessions may legitimately reduce those four working tables. This is
allowed only after the stopped-application checkpoint passed. If camera receipt
counts fall after startup, the verified backup must show that every missing ID
was completed over seven days ago and was not needed by an unfinished passage.
All other table counts and all stored-file hashes remain protected. A missing working table
still fails validation. Failed before/after counts and affected table names are
kept in the protected updater state even after automatic rollback.

## Application and database port selection

The graphical installer provides Connection ports for fresh installations and
migrations. Defaults are application 3000 and loopback PostgreSQL 5433; both
must be different unused ports between 1024 and 65535. To keep Docker ALPR on
3000 during verification, choose 3001 for native Community. The database is a
separate PostgreSQL 17 cluster under `C:\ProgramData\ALPR Community\management\postgres`;
a logical import does not modify Docker PostgreSQL or its published ports.
Records are independent after import. Setup does not automatically renumber ports.

Settings → General → Windows connection ports lets you change the application port later
through the privileged updater. It checks ownership and port availability, uses
the shared maintenance lock, retains a private recovery journal, preserves the
network preference, updates the owned firewall rule and shortcuts, and attests
the restarted listener. Failed or interrupted changes restore the previous port.
Blue Iris destinations must be changed to the new application port; the API key
and database port are unchanged. Updates, retained-data recovery and application
rollback preserve the current application port and network preference. When
upgrading through the UI from a release whose updater does not advertise this
capability, restart Windows once to activate it.

The same card provides **Local PostgreSQL port** for the private native database.
Enter an unused whole-number port between 1024 and 65535, different from the
application port, then select **Change PostgreSQL port and restart**. Finish or
recover a pending software update first. PostgreSQL and ALPR briefly stop while
the updater saves a protected configuration recovery copy, changes the listener
and ALPR connection together, and verifies authenticated database and application
health. PostgreSQL remains bound to 127.0.0.1. Your browser address, Blue Iris URLs,
API key, credentials, records and images stay the same. Failed or interrupted
changes restore the exact previous PostgreSQL configuration. Updates, software
rollback and retained-data reinstall preserve the selected database port. This
control changes only the native cluster; it does not change Docker PostgreSQL.

Keep this page open while services restart. A port conflict is reported without
stopping ALPR. If automatic recovery needs administrator assistance, preserve
the installation and protected updater logs; do not delete configuration files
or reinstall with an empty database. After updating from a release without the
database-port capability, restart Windows once to activate the control.

### Recovering a blocked v0.1.66 validation

Normally Windows rolls back an unsuccessful installation automatically. In that
case check for the next release in **Settings → Software Updates**. Use this
one-time repair only when v0.1.66 is still installed and repeating Technical
system checks or accepting it fails solely on `camera_input_events`.

Keep the current backup. Wait for maintenance to finish. In an administrator
PowerShell window, run the following from a local folder with space to unpack
the official Windows update. It verifies the archive, pauses the updater
service, repeats the checks, and replaces only the two validation modules on
success. The application stays on v0.1.66.

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $base = 'https://github.com/prsmith777/ALPR-Database-Community/releases/download/v0.1.67'
  $name = 'ALPR-Community-0.1.67-Windows-x64-Update'
  $meta = Invoke-RestMethod "$base/$name.json"
  if ($meta.tag -ne 'v0.1.67' -or $meta.channel -ne 'stable' -or $meta.archive.name -ne "$name.zip") { throw 'Unexpected release' }
  $work = New-Item -Type Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString('N')))
  $zip = Join-Path $work.FullName "$name.zip"
  Invoke-WebRequest "$base/$name.zip" -OutFile $zip -UseBasicParsing
  if ((Get-FileHash -Algorithm SHA256 $zip).Hash -ne $meta.archive.sha256) { throw 'Checksum mismatch' }
  $tool = Join-Path $work.FullName 'tools'
  Expand-Archive -LiteralPath $zip -DestinationPath $tool
  $env:ALPR_WINDOWS_INSTALLATION = "$env:ProgramFiles\ALPR Community\installation.json"
  & "$tool\runtime\node.exe" "$tool\host\windows-enable-updates.mjs" $tool $meta.manifestSha256 --recover-axis
  if ($LASTEXITCODE) { throw 'Keep your backup and contact support.' }
  Write-Output "Verified. You can remove the temporary download folder $work."
}
```

After success, refresh **Software Updates**. Confirm the real-use checks,
accept v0.1.66 and install v0.1.67 through the app. If another check fails,
keep the rollback folder and contact support before taking further action.
