# Community product roadmap

Last reviewed: December 16, 2026

## Reliable upgrades and integration setup

Community v0.1.60 tracks ordered database migrations with completion markers and
checksums, preserving existing updater entry points and rollback safeguards.
Completed cleanup does not replay, and Blue Iris v2 direction events are preserved.
Blue Iris setup binds ALPR aliases to explicit recording short IDs, refreshes the
camera list and requires an explicit read owner when several records match.
Home Assistant uses revocable, expiring read-only displays with camera scopes and
exact parent origins; the inactive IP bypass controls are retired. See
[Home Assistant displays](HOME_ASSISTANT.md) and [Database migrations](../migrations/README.md).

## Axis camera recognition

Community v0.1.59 adds per-camera recognition sources under Settings >
Integrations > Camera Inputs. Existing Blue Iris cameras continue automatically.
AXIS License Plate Verifier can send HTTP push, MQTT, or both, with configurable
camera identity, broker/topic, images, ROI, direction labels and passage timing.
Durable receipts support retry, transport deduplication and later corrections
while preserving original observations and human review. Recognition remains
independent of recording. Real Axis camera/firmware validation remains outstanding;
see [Camera inputs](CAMERA_INPUTS.md) for supported formats and setup.

Community v0.1.62 adds camera input deletion for Axis and Blue Iris, including
automatically discovered Blue Iris cameras. Deletion stops imports and cancels
unfinished work while preserving saved plate history and images. Deleted inputs
stay hidden; explicitly adding the camera again creates a fresh input identity.

## Adjustable table columns

Community v0.1.58 adds draggable header dividers to Recognition Feed and Plate
Database. Each table remembers its widths separately in the current browser.
Keyboard resizing, individual resets and Reset widths are available. Narrow text
uses ellipses and full-value hover text; minimum widths preserve controls and
wider tables scroll horizontally. Actions starts as a compact menu and expands
to individual icons when the column is wide enough. Mobile cards retain their
existing layout.

## Plate review and State/Country

Community v0.1.57 enables batch correction and recurring misread aliases by
default for administrators, with the existing preview and unchanged-plate
safeguards. Long tag menus scroll within the available viewport, including
inside the image detail modal.

Settings → General can enable the State/Country column in Recognition Feed and
Plate Database. It is off by default. Operators and administrators can type a
manual value or select a previously entered value. Metadata is shared by reads
of the same effective plate, audited, and preserved in normal database backups.
State/Country is not inferred from OCR.

## Docker-to-Windows migration export

Community v0.1.56 adds source-selecting export for Original/Community Docker
installations on Windows and Linux. Windows Setup exposes export before native
installation; Linux uses `./alpr-community migrate export-docker`. Both produce
the same verified logical backup, with source profile/record-count review, image
and authentication preservation, and restoration of the selected app's original
running state. Native imports continue to require an empty target and do not
merge histories. See [migration procedure](DOCKER_TO_WINDOWS_MIGRATION.md).

Automated validation covers Original PostgreSQL 13/17 and Community PostgreSQL 17
Docker exports, named volumes and bind mounts, and a Linux-created backup restored
into native Windows PostgreSQL. The Windows graphical exporter compiles, but a
real Windows Docker Desktop source export remains a field-test limitation.
GitHub Releases records publication and the exact release assets.

## Native Windows is available

Stable Community releases include a native Windows 10 22H2 x64 and Windows 11
x64 installer alongside the Linux application. The same application, database
schema, authentication, integrations and models run on both platforms.
Windows Setup installs verified prerequisites and automatic services, supports
fresh installation, portable Linux/Windows migration and retained-data recovery,
and updates existing installations without uninstalling. Windows Setup offers
application and local database port selection for side-by-side Docker migration.
Settings → General can change the native application and private PostgreSQL
ports later, with conflict checks, verified service restart and interrupted-change
recovery. Database port changes keep browser and Blue Iris addresses unchanged;
updates, software rollback and retained-data reinstall preserve both ports.

Settings → Software Updates provides stable release discovery, verified
downloads, recovery backups, progress, restart, validation, acceptance and
rollback through a separate restricted Windows service. Release 0.1.51 updates
were confirmed by operators on Windows 10 Pro and Windows 11 Home on October 7,
2026. Packaged runtime/model tests, populated service update/rollback/reinstall
tests and security/platform CI passed. The affected desktops' exact running
commits were not independently re-attested after those operator confirmations.
See [Windows installation](WINDOWS_INSTALL.md) and
[validation scope](WINDOWS_NATIVE.md#targets-and-current-evidence).

This roadmap distinguishes capabilities that are available now from work that
may be considered later. It is not a promise of dates. GitHub Releases and the
changelog are the source of truth for a specific installed version.

## Published Community baseline

The Community repository was created from a reviewed source snapshot with no
inherited Git history. Every release gate requires:

- no credentials, password hashes, session data, database dumps, private LAN
  addresses, personal screenshots, or production-derived imagery;
- no private deployment scripts or operator-specific unrestricted host tools;
- no fixed installation-specific camera, radar, or network configuration;
- persistent authentication, configuration, logs, images, and database data;
- PostgreSQL 17 fresh-install validation and guarded PostgreSQL 13 or 17 imports
  from a recognized Original ALPR v0.1.9 or Community v0.1.20-plus baseline;
- passing sanitation, unit, lint, type, build, runtime-image, migration, and
  isolated-container checks applicable to the release.

## Available now

### Core ALPR workflow

- API-key-authenticated plate ingestion, including Blue Iris JSON and image
  macros;
- AXIS License Plate Verifier HTTP/MQTT input with scoped credentials, durable
  event receipts, configurable source selection and connection diagnostics;
- an event-driven Recognition Feed, searchable database, dashboard, tags,
  known and monitored plates, audited corrections, recurring OCR aliases, and
  bounded CSV/JSON exports;
- named users with Administrator, Operator, Viewer, and Auditor roles;
- configurable fuzzy plate-matching profiles with an interactive profile test;
- no radar-dependent speed fields in Community.

Recognition Feed, Database, and export date/hour filters use the installation's
configured IANA time zone. Users select local calendar dates and clock hours;
the browser must not pre-convert those values to UTC.

Version 0.1.43 makes ReID V2 the only Community identity pipeline. Fresh installs
automatically catalog eligible vehicle images, create crops, and compute local
embeddings and attributes. Vehicle Setup exposes processing status, pause/resume,
and bounded retries. Recognition Feed retains the set-based, consistent-snapshot
performance repair. Original plate reads and image files are retained on upgrade.
See [vehicle identity](VEHICLE_IDENTITY.md) and [feed performance](REID_FEED_PERFORMANCE.md).

### Vehicle images and direction

- locally stored vehicle views, local OpenVINO/ReID inference, canonical visual
  similarity search, and vehicle profiles;
- per-camera front/rear semantic labels and confidence thresholds;
- per-direction recorded vehicle sources with editable timing offsets and 0.25–3
  second tolerances, explicit save state, and frame/direction diagnostics;
- manual Front view and Rear view training labels plus local ReID fallback;
- optional Blue Iris ordered-zone crossing mappings with fail-closed handling
  for missing, ambiguous, conflicting, and unsuitable nighttime evidence;
- read-only Blue Iris camera, alert, playback, and best-frame retrieval tests.

Visual similarity and direction are review aids, not identity proof.

### Notifications and integrations

- draft-first notification rules with preview and explicit activation;
- MQTT brokers, per-camera topics, test messages, and delivery activity;
- Pushover credentials, defaults, usage, and direct tests;
- SMTP email transport, sender identity, and direct tests;
- HMAC-SHA256-signed webhooks with explicit HTTP and private-network policy;
- revocable, camera-scoped read-only Home Assistant displays with exact embedding origins.

Integrations are inactive until an administrator supplies endpoints and
credentials and enables them. They do not require extra ALPR host packages.

### Storage, privacy, and operations

- application storage, PostgreSQL, image-index, and growth observations;
- configurable capacity and scheduler-liveness alerts through a ready email or
  webhook integration;
- resumable read-only scans and confirmed background cleanup of unused
  generated images with live progress and cancellation between batches,
- optional separately approved automatic derived-orphan cleanup with a circuit
  breaker; it cannot delete source images or plate-read rows;
- local-only operation by default, no usage telemetry, and no upload of plate
  images or annotations for model training;
- in-app release identity, searchable Help Center, downloadable PDF guide,
  GitHub Discussions, structured issue forms, and private vulnerability
  reporting.

### Installation, migration, and updates

- native Windows 10 22H2 x64 and Windows 11 x64 graphical Setup with verified
  PostgreSQL/FFmpeg prerequisites, bundled models and automatic application,
  database and restricted updater services;
- native Windows fresh install, portable Linux/Windows backup import,
  retained-data recovery, in-place updates and browser-managed acceptance and
  rollback, with protected persistent data, preserved credentials/settings,
  recovery backups and optional local-network access;
- Docker Compose deployment on x86-64 Linux with PostgreSQL 17;
- fail-closed APT and RPM bootstrap adapters for selected maintained Ubuntu,
  Debian, RHEL, Rocky Linux, AlmaLinux, CentOS Stream, and Fedora x86-64
  releases, including Git, Docker Engine, Compose, Buildx, private Node.js 24,
  and migration-only PostgreSQL 17 client utilities;
- executable control-flow coverage plus real disposable-container base-package
  tests for Ubuntu 24.04, Debian 12, Rocky Linux 9, and AlmaLinux 9; other
  listed releases have adapter-routing coverage but are not represented as
  complete clean-host installations;
- guided fresh installation with collision checks, generated database
  credentials, a user-selected administrator password, forgiving plain-language
  prompts, detected browser addresses, empty-database proof, persistent storage,
  and narrow failed-install recovery;
- bundled OpenVINO, ReID code, and pinned models with real CPU inference checks
  on each final image;
- an automated resumable migration wizard that creates a separate PostgreSQL
  17 target, imports a recognized Original or Community database, copies and
  checksums local or SSH image storage, and starts an outbound-isolated review
  target without deleting the source;
- exact-tag updates on standard Linux hosts and Linux VMs, available through
  both `./alpr-community` and a restricted browser-to-host service;
- automatic per-user Linux helper setup for fresh installations and activated
  migrations on systemd hosts, including startup after reboot, verified service
  heartbeats, preservation of matching helpers and a manual recovery path;
- bounded transient OpenVINO download retries plus automatic restoration of
  the exact previous application when an apply failure occurs before database
  migration, without replacing the unchanged database;
- v0.1.44 native-update validation with exact stopped-source retirement evidence,
  fresh updater processes, and a one-time maintenance launcher for older hosts;
  PostgreSQL tests exercise real dumps, migrations, transactional rollback, and
  retry while Git/image/application lifecycle boundaries are simulated;
- verified database/configuration backups, guided Technical system checks,
  explicit real-use acceptance, exact rollback, and a one-generation rollback
  policy. The browser workflow keeps the required next action prominent and
  blocks a newer installation until the current release is accepted or rolled
  back;
- isolated temporary image builders plus documented inspection and dedicated-
  host cleanup for Docker Engine build cache that can remain after an image is
  loaded.

The Linux guest and Docker environment determine compatibility, not the
hypervisor. Supported Linux VMs on Unraid, Proxmox, VMware, Hyper-V,
VirtualBox, TrueNAS, and similar servers use the same path.

## Intentionally not shipped

- production data, real plates, sample plate reads, or sample images in a fresh
  installation;
- runtime test fixtures in the production application image;
- private deployment credentials or operator-specific host automation;
- radar traffic correlation, speed columns, AI-assistant endpoints, or the
  TPMS prototype;
- automatic deletion driven by record-limit or image-retention planning values;
- unrestricted Docker socket access from the application container;
- automatic source shutdown, traffic switching, or source deletion during
  migration;
- native Windows Docker, ARM images, or appliance-specific installers.

Synthetic fixtures remain development and validation tools only. They are not
downloaded into a new user's database or image library.

## Prioritized later work

1. Keep the in-app manual synchronized with every visible Settings route and
   expand task-specific troubleshooting as real Community feedback arrives.
2. Add narrowly scoped, clearly reported ALPR build-cache maintenance when it
   can be implemented without pruning unrelated projects on a shared Docker
   daemon.
3. Continue performance and reliability regression coverage for ingestion,
   live views, image processing, notifications, updates, migration, and
   rollback.
4. Maintain the explicit Linux package matrix as upstream Docker and
   PostgreSQL repositories add or retire distribution releases. Unsupported
   hosts will continue to receive read-only compatibility results and manual
   prerequisite guidance.
5. Expand native Windows coverage across more desktop editions, clean-machine
   migrations and real integrations. Improve installer signing/reputation and
   support-report collection; the current stable installer is unsigned.
   Continue long-running resource and ReID accuracy evaluation separately from
   functional release checks.
6. Consider advanced visual-search or ReID administration only after it is
   portable, documented, default-off, privacy-reviewed, and recoverable.

ARM support is deferred and has no committed release. New roadmap work must not
weaken the sanitation, least-privilege, transactional restore, rollback, or
outbound-isolation guarantees already shipped.
