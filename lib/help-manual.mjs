export const HELP_ROLE_LABELS = Object.freeze({
  administrator: "Administrator",
  operator: "Operator",
  viewer: "Viewer",
  auditor: "Auditor",
});

export const HELP_ALL_ROLES = Object.freeze(Object.keys(HELP_ROLE_LABELS));
const allRoles = () => [...HELP_ALL_ROLES];

export const HELP_MANUAL = Object.freeze({
  title: "ALPR Database Community User Guide",
  shortTitle: "User Guide",
  description: "A practical guide to using, configuring, and safely administering the portable Community application.",
  manualVersion: "3.36",
  updatedAt: "December 22, 2026",
  coverageBaseline: "Published clean-history Community release with portable configuration and no private deployment controls.",
  filename: "ALPR-Database-Community-User-Guide.pdf",
  sections: [
    {
      id: "getting-started",
      title: "Getting started",
      summary: "Complete a first sign-in, separate the application password from the database password, and verify the empty installation.",
      roles: allRoles(),
      keywords: ["login", "password", "navigation", "first run"],
      blocks: [{
        type: "steps",
        title: "First sign-in",
        items: [
          "After a guided fresh install, open the address printed by the installer, leave the username blank, and enter the administrator password you chose. The generated database password is not a login password.",
          "If prompted, replace a temporary password before using any other page. Save the new application password in your password manager.",
          "Confirm that Dashboard, Recognition Feed, and Database open. A new installation should contain no sample plate reads or test images.",
          "Use the desktop sidebar or mobile menu to open only the pages allowed by your role.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Keep credentials and evidence private",
        text: "Never include passwords, session cookies, API keys, broker credentials, database credentials, real plate numbers, or camera images in screenshots, logs, issue reports, or Git commits.",
      }],
    },
    {
      "id": "windows-installation",
      "title": "Install, back up, and move ALPR on Windows",
      "summary": "Use the graphical Windows installer, select the correct setup option, sign in, connect other devices, and keep a portable backup.",
      "pageBreakBefore": true,
      "roles": [
        "administrator"
      ],
      "keywords": [
        "Windows 10",
        "Windows 11",
        "installer",
        "Setup",
        "backup",
        "migration",
        "LAN",
        "first login",
        "virtual machine"
      ],
      "blocks": [
        {
          "type": "bullets",
          "title": "Before you start",
          "items": [
            "Use Windows 10 22H2 x64 (build 19045) or Windows 11 x64, a local NTFS drive, internet access, and a Windows account that can approve an administrator prompt. Home and Pro have been exercised; Enterprise and Education have not been separately tested. Server, ARM64, 32-bit Windows and LTSC are outside the supported target.",
            "Windows Setup installs the required components and automatic services. Docker, WSL, Python and developer tools are not required. Keep free disk space for growing images and a recovery backup.",
            "A Windows VM uses the same installer. Open the official GitHub release in the VM browser and download there to avoid VNC clipboard and file-transfer problems."
          ]
        },
        {
          "type": "steps",
          "title": "Install Windows Community",
          "items": [
            "On the target computer, open the latest stable Community GitHub release. Under Assets, download ALPR-Community-VERSION-Windows-x64-Setup.exe. The Source code downloads and Update.zip are not the graphical installer; the matching .sha256 file verifies the download.",
            "Run Setup and approve the Windows administrator prompt. Start with an empty database creates a fresh installation. Move an existing ALPR database and images imports a verified portable backup. Restore the ALPR data already on this computer reconnects retained data after uninstall. Update ALPR already installed on this computer updates an existing installation.",
            "On Connection ports, normally keep application port 3000 and local database port 5433. If Docker ALPR already uses 3000 on this computer, choose an unused application port such as 3001. Setup checks both ports; updates and retained-data recovery keep their saved ports.",
            "For a fresh installation or migration, choose and confirm an ALPR administrator password of 12 to 128 characters. Select Allow access from other devices on my local network if Blue Iris, cameras or another computer will connect. Update and retained-data recovery preserve the existing password and network preference.",
            "Wait for Finish; Setup downloads verified prerequisites and checks the running application. If a prerequisite requests a Windows restart, restart and run Setup again. Leave Open ALPR selected or use the desktop shortcut. The default local address is http://localhost:3000; Setup and shortcuts use your selected application port.",
            "During first-time setup, leave Username blank and enter the ALPR administrator password chosen in Setup. An existing named user keeps using its username and password. Open Settings > Release and verify the installed version."
          ]
        },
        {
          "type": "bullets",
          "title": "Connect Blue Iris and another computer",
          "items": [
            "Use the ALPR computer's LAN address and configured application port from another device. localhost refers to the computer using the browser, so it cannot reach a different VM. Local-network access must be enabled; PostgreSQL remains local.",
            "Configure the sender with the ingestion API key from Settings > Security. Updates preserve this key. Regenerate it only when you intend to change every sender.",
            "For direction and ReID, save the camera front/rear direction profile first. Then select and save the recorded whole-vehicle source for each direction in Settings > Vehicle Setup. Use the LPR camera or an overview camera, save the timing offset and tolerance, and check frame diagnostics. Plate-only images cannot provide whole-vehicle ReID evidence."
          ]
        },
        {
          "type": "steps",
          "title": "Create a portable native Windows backup",
          "items": [
            "For native Windows Community only, open ALPR Migration Backup from Windows Start and approve the administrator prompt. This shortcut does not export a Docker installation. Choose a private backup location and confirm the brief ingestion pause.",
            "Wait for the verified backup confirmation. The tool pauses the owned ALPR service, verifies the database and file bundle, and restarts the service. Copy the entire backup folder, including migration-backup.json and its manifests, to a separate protected destination.",
            "Keep periodic separate backups for disaster recovery. Normal software updates already create their own verified recovery backup and do not require a manual migration export each time."
          ]
        },
        {
          "type": "steps",
          "title": "Move Linux or Windows data to a new Windows computer",
          "items": [
            "For Docker Desktop on Windows, run Setup, choose Move an existing ALPR database and images, and select Back up original Docker ALPR. Select the original Docker app and database, review their source version and plate-read count, and confirm the export. This works before installing Community. The native Windows backup shortcut is a different tool.",
            "For Docker on Linux, run ./alpr-community migrate export-docker from a prepared current Community checkout on the source host. Review the original source and counts, then copy the entire completed backup folder to Windows. For non-Docker Linux databases use the advanced portable backup procedure. A SQL dump alone is incomplete.",
            "Pause Blue Iris ingestion and other database/image writers before exporting and keep ingestion paused until Windows import is verified. The exporter returns the selected Docker app to its original running/stopped state but does not control Blue Iris. If ingestion resumed, export again for cutover to include later reads. If native Community already contains records, preserve its separate backup and plan a clean target; import never merges histories.",
            "Native Windows creates its own PostgreSQL 17 cluster under C:\\ProgramData\\ALPR Community\\management\\postgres, normally at 127.0.0.1:5433. A logical backup import does not modify the source Docker PostgreSQL 13 database or its port mappings. Databases are independent after the import; new records are not synchronized.",
            "Copy the completed folder to the new computer. Pause source ingestion, run Setup, choose Move an existing ALPR database and images, and select the folder containing migration-backup.json. This requires an empty destination.",
            "Choose the destination setup administrator password. Named accounts and ingestion keys are retained; the compatibility administrator uses the newly chosen password and old browser sessions are invalidated.",
            "Verify sign-in, records, representative images, settings and one controlled new read before switching Blue Iris to the Windows destination. Keep the source and backup until you accept the move. Setup does not shut down the source or switch camera traffic."
          ]
        },
        {
          "type": "note",
          "tone": "warning",
          "title": "Keep private data and recovery copies",
          "text": "Backups contain private plate data, images, settings and authentication information. Keep them protected. If Setup or backup fails, retain the existing installation, data, recovery folders and indicated support log. If antivirus blocks a file, keep the warning and filename for support and leave antivirus enabled. The installer is currently unsigned."
        }
      ]
    },
    {
      id: "roles-and-access",
      title: "Users, roles, and access",
      summary: "Create named users, apply least privilege, reset passwords, and manage the ingestion API key.",
      roles: allRoles(),
      keywords: ["roles", "users", "permissions", "api key", "security"],
      settingsViews: ["/settings/security"],
      blocks: [{
        type: "bullets",
        title: "Built-in roles",
        items: [
          "Administrator manages configuration, integrations, users, maintenance, and audit data.",
          "Operator reviews reads and manages known plates and tags without system-administration access.",
          "Viewer has read-only plate access.",
          "Auditor has read-only plate access plus exports and audit visibility.",
        ],
      }, {
        type: "steps",
        title: "Create and maintain named users",
        items: [
          "Open Settings > Security. If the installation still uses the compatibility administrator, create the first named administrator with the current administrator password.",
          "Add each person separately, choose the lowest role that fits, and issue a unique temporary password of at least eight characters.",
          "The user changes that temporary password at first sign-in. An administrator can later reset it after confirming with the administrator's own password.",
          "Deleting a user requires the exact username and the administrator's password. Do not share one named administrator account among several people.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "API-key lifecycle",
        text: "The API key authenticates ingestion clients such as Blue Iris. Regenerating it immediately invalidates the old key, so update every sender before expecting new reads. Do not use the API key as a browser login password.",
      }],
    },
    {
      id: "general-settings",
      title: "General settings",
      summary: "Set display time and planning thresholds without mistaking them for deletion policies.",
      roles: ["administrator"],
      keywords: ["record limit", "retention", "time format", "planning", "state", "country"],
      settingsViews: ["/settings/general"],
      blocks: [{
        type: "bullets",
        title: "What these settings do",
        items: [
          "Record-limit planning threshold is used by the read-only maintenance preview. It does not delete plate reads.",
          "Image-retention planning period is also a preview input. It does not delete source images.",
          "Time Format changes displayed local times between 12-hour and 24-hour presentation; stored timestamps remain unchanged.",
          "Show State/Country column is off by default. Enable it to display manual plate metadata in the Recognition Feed and Plate Database. Operators and administrators can enter a new value or choose a previously saved entry from the Previous entries dropdown. The value is shared by reads of the same effective plate; blank input clears it. ALPR does not infer this value from OCR.",
          "Save settings before leaving the page.",
          "On native Windows, the Windows connection ports card includes the browser and Blue Iris application port. Enter an unused whole-number port between 1024 and 65535 and select Change application port and restart. Finish any pending software update first. The updater checks the port, preserves network access, updates shortcuts and verifies the restarted listener; a failed or interrupted change restores the previous port.",
          "Local PostgreSQL port changes the private database listener under General. Select an unused port between 1024 and 65535, different from the application port, and choose Change PostgreSQL port and restart. ALPR verifies the database and restarts both services; browser and Blue Iris URLs, credentials, records and images stay the same. Failed or interrupted changes restore the original configuration. Later updates, software rollback and retained-data reinstall preserve the selected port.",
          "After changing the application port, open ALPR at the new address using the reconnect link and update the port in every Blue Iris destination URL. Your API key and database connection stay the same. If this setting is inactive after updating from an older release, restart Windows once to load the new updater capability.",
        ],
      }],
    },
    {
      id: "database-settings",
      title: "Database settings",
      summary: "Understand when the database connection fields are usable and when to leave them alone.",
      roles: ["administrator"],
      keywords: ["database host", "database password", "postgresql", "connection"],
      settingsViews: ["/settings/database"],
      blocks: [{
        type: "bullets",
        title: "Connection fields",
        items: [
          "Database Host & Port, Database Name, and Database User identify the PostgreSQL service used by the application.",
          "Native Windows fields marked Managed by Windows Setup come from protected installation/service settings. The database connection is read-only here; you do not need a .env file. Change the application port or local PostgreSQL port under General; the updater coordinates the protected service configuration.",
          "On Linux, a field marked Managed in .env is read-only in the browser because the host environment overrides stored Settings. Change that value in the private .env file and restart ALPR.",
          "The standard Docker installation keeps Database Password in .env. Installations using an external PostgreSQL service can also manage Host & Port, Name, and User there.",
          "When Database Password is not environment-managed, it is replacement-only. Leaving it blank preserves the saved password; entering a value replaces it.",
          "Change database connection values only when deliberately moving to another PostgreSQL service or following the migration guide.",
          "An incorrect host, name, user, or password can prevent the application from starting. Create a verified backup before changing a working connection.",
        ],
      }],
    },
    {
      id: "plate-matching-settings",
      title: "Plate Matching settings",
      summary: "Tune fuzzy matching conservatively and test changes before using them in searches or rules.",
      roles: ["administrator"],
      keywords: ["fuzzy", "ocr groups", "transposition", "insert delete", "profile"],
      settingsViews: ["/settings/plate-matching"],
      blocks: [{
        type: "steps",
        title: "Tune and test a profile",
        items: [
          "Set Minimum characters for fuzzy matching high enough to avoid broad matches on short plates.",
          "Use comma-separated OCR-equivalent groups only for characters your cameras commonly confuse, such as 0 and O.",
          "For each profile, limit ordinary differences and OCR-equivalent differences. Enable added/missing characters or adjacent swaps only when needed.",
          "Use Test the profiles with a search value and a stored candidate. Confirm the result before saving production changes.",
          "Use Reset defaults only when you intend to discard the current tuning.",
        ],
      }],
    },
    {
      id: "review-corrections-settings",
      title: "Review & Corrections settings",
      summary: "Create narrowly scoped recurring OCR aliases without rewriting historical evidence.",
      roles: ["administrator"],
      keywords: ["alias", "recurring misread", "camera scope", "correction"],
      settingsViews: ["/settings/review-corrections"],
      blocks: [{
        type: "steps",
        title: "Create a recurring misread alias",
        items: [
          "Enter the value the camera reads in Camera reads and the intended plate in Resolve as.",
          "Use Camera scope when the OCR mistake belongs to one camera; leave it blank only when the alias is valid for every camera.",
          "Record a reason, save the alias, and review the Plate aliases list.",
          "Remove an alias that begins producing false matches. The original OCR observation and audit history remain available.",
        ],
      }],
    },
    {
      id: "dashboard",
      title: "Dashboard",
      summary: "Review recent activity by time window and camera.",
      roles: allRoles(),
      keywords: ["dashboard", "metrics", "camera"],
      blocks: [{
        type: "bullets",
        title: "Dashboard controls",
        items: [
          "Choose one or more cameras or leave the camera filter empty to include all cameras.",
          "Change the time window to update totals, charts, top plates, and tag distribution.",
          "Select a metric or chart segment to open the matching Recognition Feed results.",
          "Community does not expose a speed column because this edition has no radar detector input.",
        ],
      }],
    },
    {
      id: "recognition-feed",
      title: "Recognition Feed",
      summary: "Inspect accepted reads, images, direction, confidence, and review state.",
      roles: allRoles(),
      keywords: ["live feed", "recognition", "images", "direction review"],
      blocks: [{
        type: "note",
        tone: "info",
        title: "Feed loading and vehicle identity",
        text: "Recognition Feed uses set-based identity checks and one consistent database snapshot. Community uses native ReID V2 for all installations. After updating, test page navigation, filters, the next results page, and both image views. An identity can temporarily disappear when its evidence changes; it must be revalidated. If loading remains slow, report the release, page size, filter types, and approximate delay without sharing plates, images, or credentials.",
      }, {
        type: "bullets",
        title: "Review reads",
        items: [
          "Filter by plate, camera, date, confidence, tags, or review status.",
          "On mobile, expand Search options and tap Open filters. Swipe inside the Tags or Cameras dropdown to reach every option, select the values you need, then tap Apply Filters. Use Close to dismiss the filter panel.",
          "In the Recognition Feed and Plate Database desktop tables, drag the divider at the right of a column heading to change its width. Widths are saved separately for each table in this browser. Double-click a divider to reset that column, or choose Reset widths to restore the full layout. Keyboard users can focus a divider and use Left/Right arrows (Shift for larger steps), Home for the minimum or End for the maximum.",
          "Narrow text columns use an ellipsis; hover over the value to see its full text. Minimum widths keep controls usable, and wider tables scroll horizontally. Actions starts as a compact menu with full action names; widen that column to show the individual icons. Mobile cards keep their existing layout.",
          "Date and hour filters use the installation's configured IANA time zone, selected during setup. Enter the local calendar date and local clock hour you want to review; do not convert them to UTC. The same rule applies to Database filters and exports.",
          "Open an image to inspect the plate capture and any available local vehicle view. A blank image area means no source image was supplied or the referenced file is unavailable.",
          "Operators and administrators can confirm a read or correct one read without losing evidence of the original OCR value.",
          "Use Review vehicle direction to label a clear vehicle capture as Front view or Rear view. Do not label an ambiguous, obstructed, or unsuitable nighttime image.",
        ],
      }],
    },
    {
      id: "database-review",
      title: "Database review and corrections",
      summary: "Correct OCR safely while preserving audit evidence.",
      roles: allRoles(),
      keywords: ["correction", "review", "audit", "database search"],
      blocks: [{
        type: "steps",
        title: "Correct one read",
        items: [
          "Open the exact read from Recognition Feed or Database.",
          "Compare the image with the observed plate before entering a correction.",
          "For administrators, Batch-correct matching effective plates and Remember as a recurring misread start enabled on each new correction. Review the scope and preview affected reads before saving a batch. Turn off either option when it does not apply. Operators retain single-read correction.",
          "Save the corrected value; the original observation and review history remain available.",
          "Use a recurring alias only after the same camera-specific OCR mistake repeats and the mapping is unambiguous.",
        ],
      }],
    },
    {
      id: "known-plates-and-tags",
      title: "Known plates, monitored plates, and tags",
      summary: "Name recurring vehicles and organize investigation context.",
      roles: allRoles(),
      keywords: ["known plates", "monitored", "tags"],
      blocks: [{
        type: "bullets",
        title: "Organize records",
        items: [
          "Known Plates can attach a display name and notes to a recurring effective plate.",
          "Monitored Plates replaces the separate Watchlist page and records reason and priority without deleting any read.",
          "Tags can be applied to vehicles or individual reads and used as filters.",
          "Names, notes, reasons, and tags are sensitive local metadata; include them in backup and disclosure planning.",
        ],
      }],
    },
    {
      id: "exports",
      title: "Exports",
      summary: "Create bounded CSV or JSON investigations.",
      roles: ["administrator", "auditor"],
      keywords: ["export", "csv", "json"],
      blocks: [{
        type: "steps",
        title: "Export the exact filtered investigation",
        items: [
          "Apply the required plate, camera, tag, review, and date filters.",
          "Preview the scope before creating an export.",
          "Store the downloaded file as sensitive data because it may contain real plates and timestamps.",
        ],
      }],
    },
    {
      id: "vehicle-search",
      title: "Vehicle image similarity search",
      summary: "Use local visual similarity as review evidence, not proof of identity.",
      roles: allRoles(),
      keywords: ["vehicle", "visual search", "find similar", "reid"],
      blocks: [{
        type: "bullets",
        title: "Safe visual search",
        items: [
          "Community uses ReID V2 exclusively. Eligible whole-vehicle images are automatically cataloged, cropped, and analyzed in the background; no conversion campaign or identity-mode setting is needed.",
          "Vehicle Search ranks locally stored visual evidence and does not contact an external recognition provider.",
          "Plate-only images and display fallbacks are excluded from identity evidence. Empty search results can mean there are no eligible images yet, processing is unfinished, or evidence changed.",
          "Use Profiles for evidence-backed vehicle histories and Needs Review for identity-processing exceptions. Same, Different, and Unsure reviews must reflect the actual vehicle evidence, never the score alone.",
          "Cosine similarity may rank candidates but never proves that two observations are the same vehicle.",
          "Primary Vehicle Search deliberately omits profile-agreement context so a current profile cannot bias visual review.",
          "Users with plate-review permission can record Same vehicle, Different vehicle, or Unsure directly in Vehicle Search. Same may merge exact-current profiles; Different or Unsure withdraws a prior merge made from that pair. Scores alone never merge identities.",
          "OpenVINO, ReID code, and pinned models run inside the application image; they are not separately installed on the host.",
        ],
      }],
    },
    {
      id: "vehicle-setup",
      title: "Vehicle Setup and direction",
      summary: "Define camera directions and a recorded whole-vehicle image source for ReID.",
      roles: ["administrator"],
      keywords: ["front view", "rear view", "eastbound", "westbound", "motion_a>b", "direction confidence"],
      settingsViews: ["/settings/vehicle-intelligence"],
      blocks: [{
        type: "bullets",
        title: "Automatic vehicle processing",
        items: [
          "Recorded vehicle frame retrieval shows the earlier Blue Iris stage: queued, ready, ambiguous, unavailable, nighttime-skipped, and failed frames, plus recent failure reasons. Refresh status updates both stages.",
          "The Vehicle processing card shows queued, processing, complete, and failed crop-analysis jobs. Refresh status to load current counts; they start after a usable crop exists.",
          "Pause image processing stops new cataloging, cropping, and analysis work; in-flight work can finish. Resume image processing restarts background work.",
          "Retry failed jobs requeues at most 100 failed crop-analysis jobs. Repeated failures should be diagnosed from application logs; do not repeatedly retry missing or corrupt source images.",
          "Upgrades retain original plate reads, image files, users, tags, and corrections while retiring obsolete derived indexes. Reprocessing can take time. Use the normal verified-backup updater, not manual identity SQL.",
        ],
      }, {
        type: "steps",
        title: "Configure a camera direction profile",
        items: [
          "First ingest at least one read from the camera. Cameras appear here only after they have plate-read history.",
          "Choose the camera. Front-view direction label means the travel direction represented when the vehicle's front is visible; Rear-view direction label means the direction represented when its rear is visible. Use site language such as Eastbound/Westbound or Entering/Exiting.",
          "Use different, non-empty front and rear labels. Set the minimum confidence between 50% and 95%.",
          "Enable Direction classification only after the labels are correct. The local ReID fallback needs at least three clear Front view and three clear Rear view training observations for that camera.",
          "If using Blue Iris crossings, enable Blue Iris zone-crossing direction and map an exact reverse pair such as MOTION_A>B and MOTION_B>A.",
          "Blue Iris direction diagnostics shows received, mapped, unknown, and unmapped crossings for the selected camera, including older reads. Refresh direction status after a new read.",
          "Use Front/rear direction training and Load training examples to label current vehicle crops. Label controls are enabled only after each crop loads. Refresh if the crop changed; old or nighttime crops cannot be submitted as fresh training.",
          "Save the profile and verify a new live read. A mapped crossing can set direction immediately; otherwise eligible images may use the local ReID fallback.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Nighttime and ambiguous images fail closed",
        text: "Monochrome nighttime captures can show Unavailable nighttime, and weak evidence can remain Unknown or Pending. Do not force a label merely to remove a status.",
      }, {
        type: "steps",
        title: "Choose a whole-vehicle image source",
        items: [
          "Save the camera direction profile first. Connect Blue Iris, refresh its camera inventory, and enable recording for the source camera.",
          "In Vehicle images for ReID, choose This LPR camera for each saved travel direction if its recordings show the entire vehicle. Select its Blue Iris recording camera explicitly; the ALPR name may differ from the Blue Iris display name or short ID. No overview camera is required in that case.",
          "Otherwise choose Overview camera, select its Blue Iris camera, and set the timing offset from the plate read in seconds.",
          "Set Timing tolerance (seconds) between 0.25 and 3. This is the recording window before and after the offset time; each direction saves its own tolerance.",
          "Each direction reports Not saved yet, Unsaved changes, or Saved and enabled. A displayed default is not an active mapping until it is saved.",
          "Enable the source, save each direction, and verify a new plate read. Existing reads are not automatically retried when the mapping changes.",
          "Plate-only alert JPEGs do not supply vehicle identity evidence. A recording must contain one unambiguous, complete vehicle in color; clipped, ambiguous, and monochrome frames remain unavailable.",
        ],
      }],
    },
    {
      id: "notification-rules",
      title: "Notification rules",
      summary: "Build explicit conditions and actions for MQTT, Pushover, email, and signed webhooks.",
      roles: ["administrator"],
      keywords: ["notifications", "rule", "condition", "action", "draft"],
      blocks: [{
        type: "steps",
        title: "Guarded activation",
        items: [
          "Configure and test the destination integration before building a rule.",
          "Create the rule conditions and at least one action, then save a disabled draft first.",
          "Use the rule preview against recent real reads and verify both matches and non-matches.",
          "Enable a rule only when its selected channels report ready. Review delivery activity after the next matching read.",
        ],
      }],
    },
    {
      id: "camera-inputs",
      title: "Camera inputs: Blue Iris and Axis",
      summary: "Choose each camera's plate recognition source and configure Axis HTTP push or MQTT without enrolling existing Blue Iris cameras again.",
      roles: ["administrator"],
      keywords: ["Axis", "ALPV", "camera inputs", "HTTP", "MQTT", "plate image", "source credential", "Axis queue", "import delay"],
      settingsViews: ["/settings/integrations/camera-inputs"],
      blocks: [{ type: "steps", title: "Connect a camera input", items: [
        "Open Settings > Integrations > Camera Inputs. Existing Blue Iris cameras appear automatically after a read and keep their current alert actions. Add camera input offers Blue Iris or Axis License Plate Verifier per camera.",
        "For Blue Iris, use the exact camera name sent in its alert JSON and retain the API-key-protected /api/plate-reads destination. Blue Iris recording and playback settings remain separate from recognition.",
        "For Axis, enter a permanent camera name and its serial number or MAC address. Choose HTTP push or MQTT. HTTP and MQTT together is an advanced option; matching events are deduplicated.",
        "For HTTP push, save the input, copy its destination URL and generated source credential, then configure Axis Integration > Push events. Basic authentication uses the source ID as username and generated credential as password. Use a camera-reachable ALPR address, New/Update/Lost events, included images, and the camera Event buffer.",
        "For MQTT, select or add a broker, enter its incoming AllPlates topic filter, and use QoS 1 on both the camera publication and ALPR subscription. Keep Retain set to None. ALPR uses a separate persistent client ID and checks the camera identity in every event.",
        "Choose immediate processing for fast initial reads and later corrections, or finalized processing to wait for Lost with a 30-second inactivity fallback. Immediate alerts use the first recognition and are not repeated for corrections. Optional ROI ID filtering and in/out direction labels apply per camera.",
        "Save and use Test MQTT to verify broker access, then Listen for event to inspect a real or camera-generated test event, plate image, time, direction, and processing state. Camera test events are real imports. Keep sample plate values out of production when testing.",
      ] },{ type: "paragraph", text: "If the feed is behind, check Axis queue and Oldest in Camera Inputs. The count includes pending events, active imports and retries. If the count and age keep rising, imports are falling behind. Last event is when ALPR received an event. Last imported shows when it last saved a read or correction. Import delay measures the time between receipt and that save." },{ type: "paragraph", text: "The Recognition Feed shows the camera capture time. If the queue is empty, compare the camera and server clocks, then use Listen for event. In finalized mode a passage can still be waiting for Lost or the inactivity timeout. Leave the input in place while it catches up. Deleting it cancels queued work." },{ type: "paragraph", text: "Use Delete input in a camera's Actions or configuration form, then confirm its name. ALPR stops new imports, revokes its HTTP credential and disconnects MQTT. Queued detections and unfinished passages are cancelled; saved plate history, direction observations and images are kept. Deleted inputs do not reappear automatically from history. Add camera input can reuse the name and device identity with fresh credentials; a deleted Blue Iris name stays blocked until explicitly added again." },{ type: "note", tone: "info", title: "Delivery and evidence", text: "HTTP success and MQTT QoS 1 acknowledgment follow durable receipt. Broker persistence is needed for ALPR disconnects; MQTT cannot recover events never delivered to the broker. Original plate observations and later corrections are retained separately, and human corrections remain authoritative. Event observations are retained for seven days; saved images use application storage. Source credentials are shown only when generated; rotating one requires updating the camera." }],
    },
    {
      id: "mqtt",
      title: "MQTT integration",
      summary: "Configure brokers, camera topics, payload behavior, tests, and delivery activity.",
      roles: ["administrator"],
      keywords: ["mqtt", "broker", "topic", "qos", "retain", "activity"],
      settingsViews: ["/settings/integrations/mqtt", "/settings/integrations/mqtt/cameras", "/settings/integrations/mqtt/activity"],
      blocks: [{
        type: "steps",
        title: "Safely configure MQTT",
        items: [
          "In Brokers, add a display name, host or IP, port, optional username/password, client ID, and TLS choice. Leave a replacement password blank when editing to preserve the saved password.",
          "In Cameras & Topics, set the base topic, camera topic template, local timezone, default QoS, and local time format. Retained messages are off by default and are not recommended for plate events.",
          "Enable the broker, the required cameras, and global MQTT publishing only after the topic preview is correct.",
          "In Test & Activity, select a broker and camera identity, queue a non-sensitive test, and confirm its delivery status before activating an MQTT notification action.",
        ],
      }],
    },
    {
      id: "pushover",
      title: "Pushover integration",
      summary: "Configure credentials and delivery defaults, review usage, and send a direct test.",
      roles: ["administrator"],
      keywords: ["pushover", "application token", "user key", "priority", "usage"],
      settingsViews: ["/settings/integrations/pushover", "/settings/integrations/pushover/defaults", "/settings/integrations/pushover/usage", "/settings/integrations/pushover/test"],
      blocks: [{
        type: "steps",
        title: "Configure and test Pushover",
        items: [
          "In Connection, enter the Pushover application token and user key, enable Pushover, and save. Blank credential fields preserve saved values; the clear checkboxes remove them.",
          "In Defaults, choose the title, priority from -2 through 2, and sound used when a rule does not override them.",
          "Review Usage before relying on high-volume rules.",
          "In Test, enter a non-sensitive sample plate and send a direct test. Tests bypass rules and do not create a plate read.",
        ],
      }],
    },
    {
      id: "email",
      title: "Email integration",
      summary: "Configure SMTP transport and sender identity, then verify a recipient with a direct test.",
      roles: ["administrator"],
      keywords: ["email", "smtp", "tls", "sender", "recipient"],
      settingsViews: ["/settings/integrations/email", "/settings/integrations/email/sender", "/settings/integrations/email/test"],
      blocks: [{
        type: "steps",
        title: "Configure and test email",
        items: [
          "In SMTP Connection, enter the host and port. Add a username and password when required; leave both blank only for a trusted relay.",
          "Use implicit TLS for services that require it, commonly on port 465. Keep Verify TLS certificate enabled unless a controlled local service has a documented exception.",
          "In Sender Identity, set the From address and From name, then save and enable email.",
          "In Test, enter a recipient and send a direct test. Tests bypass rules and do not create a plate read.",
        ],
      }],
    },
    {
      id: "webhook",
      title: "Webhook integration",
      summary: "Deliver HMAC-signed JSON while keeping private-network and HTTP exceptions explicit.",
      roles: ["administrator"],
      keywords: ["webhook", "hmac-sha256", "x-alpr-signature", "private network", "http"],
      settingsViews: ["/settings/integrations/webhook", "/settings/integrations/webhook/safety", "/settings/integrations/webhook/test"],
      blocks: [{
        type: "steps",
        title: "Configure and test a webhook",
        items: [
          "In Signing & Delivery, enter a signing secret and request timeout, enable webhooks, and save. The receiver verifies the raw request body using X-ALPR-Signature; each request also includes an event ID and idempotency key.",
          "Keep HTTPS required. Allow unencrypted HTTP only on a network you control.",
          "Allow private-network targets only when the destination must use 10.x, 172.16-31.x, or 192.168.x. Loopback and other special-use targets remain blocked.",
          "In Test, enter the exact destination URL and send a direct test before adding it to a notification rule.",
        ],
      }],
    },
    {
      id: "blue-iris",
      title: "Blue Iris integration",
      summary: "Configure read-only Blue Iris access, authenticated plate ingestion, image retrieval, and ordered zone crossings.",
      roles: ["administrator"],
      keywords: ["blue iris", "api/plate-reads", "x-api-key", "alert_jpeg", "trigger_type", "motion_a>b"],
      settingsViews: ["/settings/blue-iris"],
      blocks: [{
        type: "bullets",
        title: "Two credential directions",
        items: [
          "Settings > Blue Iris stores the Blue Iris host, username, and password that ALPR uses for read-only camera, alert, playback, and frame-retrieval requests.",
          "On Windows, an environment-managed Blue Iris field refers to protected service configuration. Unmarked fields remain editable. On Linux, a Blue Iris field marked Managed in .env is read-only in the browser. Change it in the host's private .env file and restart ALPR; unmarked fields remain editable in Settings.",
          "Settings > Security supplies the ALPR API key that Blue Iris uses when it posts a plate read to ALPR. Send it in x-api-key or Authorization: Bearer; never put it in a URL or query string.",
          "Changing one credential direction does not update the other. Regenerating the ALPR API key requires updating the Blue Iris action.",
        ],
      }, {
        type: "steps",
        title: "Configure the ALPR connection to Blue Iris",
        items: [
          "Open Settings > Blue Iris. Enter the Blue Iris hostname or IP and include :port when it is not port 80.",
          "Enter a Blue Iris user that can list cameras, search alerts, and retrieve playback frames. Set the request timeout from 2 through 30 seconds.",
          "Keep the timeline export profile between 0 and 3. Set the minimum overview export width and height; exports below that resolution fail closed instead of saving a low-resolution Vehicle View.",
          "Save, run the read-only connection test, and select a camera and local plate-read time. Blue Iris alert tolerance and ALPR read tolerance are separate settings. Choose the exact persisted ALPR read that will own the image; multiple matching reads require an explicit choice. Frame sampling uses that read and its timestamp. The test does not change Blue Iris recordings.",
        ],
      }, {
        type: "steps",
        title: "Create the Blue Iris plate-read action",
        items: [
          "In the Blue Iris camera alert actions, add an HTTP/HTTPS Web Request action that POSTs to http://ALPR_HOST:PORT/api/plate-reads. Blue Iris 5 and 6 place trigger and zone controls differently; version 6 moved more configuration under Zones.",
          "Add Content-Type: application/json and x-api-key: YOUR_ALPR_API_KEY as request headers.",
          "Use this JSON payload, substituting the address and key rather than changing field names: {\"ai_dump\":&JSON,\"Image\":\"&ALERT_JPEG\",\"camera\":\"&CAM\",\"ALERT_PATH\":\"&ALERT_PATH\",\"ALERT_CLIP\":\"&ALERT_CLIP\",\"timestamp\":\"&ALERT_TIME\",\"trigger_type\":\"&TYPE\"}",
          "Trigger one non-sensitive test event and verify a new read, camera name, timestamp, and image in Recognition Feed. An HTTP success alone is not sufficient verification.",
        ],
      }, {
        type: "bullets",
        title: "Ordered crossing and direction troubleshooting",
        items: [
          "Blue Iris uses A>B for an ordered zone crossing and A-B for a bidirectional zone relationship. ALPR direction mapping requires exact ordered values such as MOTION_A>B and the exact reverse MOTION_B>A.",
          "In Settings > Vehicle Setup, map each ordered trigger to the semantic label that applies at that camera. The two triggers must be an exact reverse pair.",
          "A Blue Iris 6 composite such as Motion_A>B,Zone A,Zone B is accepted when the valid ordered crossing is first. Conflicting crossing evidence fails closed.",
          "If no mapped crossing arrives, direction can remain Unknown or use the local ReID fallback after sufficient labeled Front view and Rear view examples exist.",
          "For Blue Iris action syntax and version-specific screen locations, consult the vendor manual at https://blueirissoftware.com/BlueIris.PDF.",
        ],
      }],
    },
    {
      id: "home-assistant",
      title: "Home Assistant integration",
      summary: "Create revocable read-only iframe displays with limited camera access.",
      roles: ["administrator"],
      keywords: ["home assistant", "iframe", "read-only", "display", "revoke", "whitelist"],
      settingsViews: ["/settings/home-assistant"],
      blocks: [{
        type: "steps",
        title: "Configure a read-only display",
        items: [
          "Open Settings > Home Assistant. The legacy IP whitelist is retired and cannot bypass authentication.",
          "Enter a display name and the exact Home Assistant origin, including http:// or https:// and the port. Dashboard paths and wildcards are not accepted.",
          "Choose one camera or all cameras, then choose an expiration of 1 to 90 days. Create the link and copy it immediately into a Home Assistant webpage card. The credential is displayed once; keep it private.",
          "The display shows up to 25 recent reads and their images from the last 24 hours. A read can remain listed when its image is unavailable. The display cannot open settings, modify records, use normal application APIs or create an administrator session.",
          "Use HTTPS for ALPR when Home Assistant uses HTTPS. Display credentials do not depend on third-party cookies. Access from an unapproved iframe origin is blocked.",
          "Revoke a display to stop subsequent data and image requests. The display clears on its next refresh; information already viewed cannot be recalled. A normal browser still requires ALPR login.",
        ],
      }],
    },
    {
      id: "storage-and-privacy",
      title: "Storage & Privacy",
      summary: "Read capacity, monitoring, cleanup, and outbound-data controls without confusing observations with deletion.",
      roles: ["administrator"],
      keywords: ["storage", "monitoring", "cleanup", "privacy", "reconciliation", "derived orphan"],
      settingsViews: ["/settings/data-privacy", "/settings/data-privacy/monitoring", "/settings/data-privacy/cleanup", "/settings/data-privacy/privacy"],
      blocks: [{
        type: "bullets",
        title: "Storage Overview",
        items: [
          "Storage Overview reports the capacity of the drive holding ALPR images, application-managed categories, PostgreSQL size, recent ingestion, capture references, vehicle-analysis state, and capacity projections.",
          "Refresh and all measurements are read-only. The filesystem total can include unrelated data that shares the mount.",
        ],
      }, {
        type: "bullets",
        title: "Monitoring & Alerts",
        items: [
          "Set warning and critical percentages, check interval, stale interval, and alert cooldown.",
          "Email maintenance alerts require a ready Email integration. Webhook maintenance alerts require an enabled Webhook integration and signing secret.",
          "The maintenance webhook destination is write-only: enter it only to test or replace the saved value.",
        ],
      }, {
        type: "steps",
        title: "Cleanup",
        items: [
          "Open Settings → Storage & Privacy → Cleanup. Start a scan or use the latest successful scan. The file count grows as the scanner walks the folders. Checking database paths comes next. The scan is read-only. Planning thresholds never delete plate reads or source images.",
          "Under Minimum file age, choose the number of days to keep generated files and save it. Run cleanup preview to see the count and estimated size of eligible generated images under derived/. The broader scan totals can be much larger.",
          "Select Review and confirm cleanup. Type DELETE DERIVED ORPHANS within 15 minutes and choose Start background cleanup. Only the files covered by this preview are considered. Cleanup skips files that changed or acquired references.",
          "You can leave the page. Return to see files checked, skipped and removed, and space reclaimed. Stop cleanup finishes the current batch. It cannot undo previous deletions. A new scan follows cleanup. If a scan fails, check folder access and scan again before previewing.",
          "Automatic cleanup is optional and separately approved. It waits at least 24 hours between runs and uses its own minimum age of at least seven days. Each run takes up to 100 files or 1 GiB and stops accepting files after five minutes. For a large backlog, use the manual preview. After an automatic failure, complete a fresh successful scan before acknowledging the suspension.",
          "PostgreSQL maintenance is observability-only. The application does not run VACUUM, ANALYZE, backup, or restore from this page.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Cleanup boundary",
        text: "Guarded cleanup cannot delete original plate images, active references, database rows, or files outside its confirmed generated-derived candidate set.",
      }, {
        type: "bullets",
        title: "Privacy",
        items: [
          "Community does not send usage telemetry or upload plate images or annotations for model training.",
          "Pushover, MQTT, Email, signed webhooks, Blue Iris, and Home Assistant communicate only when you configure and use them.",
          "Software-update checks contact the Community release source only when the separate host update service is configured and an administrator checks for updates.",
        ],
      }],
    },
    {
      id: "release-and-updates",
      title: "Release information and Software Updates",
      summary: "Identify the installed build and use the guided check, install, Technical system checks, accept, rollback, and cleanup workflow.",
      roles: ["administrator"],
      keywords: ["release", "software updates", "accept update", "rollback", "Technical system checks", "validation", "update service"],
      settingsViews: ["/settings/release", "/settings/software-updates"],
      blocks: [{
        type: "bullets",
        title: "Release page",
        items: [
          "Settings > Release shows the installed application version, source revision, release notes, and the public releases link.",
          "Use this page when reporting a problem so the exact installed build can be identified without exposing credentials.",
        ],
      }, {
        type: "steps",
        title: "Install and accept a Linux update",
        items: [
          "Fresh Linux installations and activated migrations from v0.1.53 set up the restricted host update service automatically on systemd hosts, including startup after reboot. Setup may request sudo permission for that one-time setting. Existing matching helpers are preserved.",
          "For an older installation or if helper setup needs attention, run ./alpr-community agent install as the normal installation owner. It enables startup after reboot and verifies the running service heartbeat. A helper failure keeps ALPR and its data; hosts without systemd can use the terminal updater or an existing agent supervisor.",
          "If the installed host is v0.1.43 or earlier, follow the one-time maintenance-launcher instructions in the GitHub Community update guide. A failed native update must be rolled back first; keep its backup and do not edit the recorded counts.",
          "Select Check for updates. Install only the exact stable target shown by the page; installation creates a verified database/configuration backup before building and starting the tagged image.",
          "The image build retries bounded transient OpenVINO download failures. If the build still fails before database migration begins, the updater restores the exact previous tag, environment, and application automatically without replacing the unchanged database. Review the failure, correct host DNS or network access, and check again.",
          "Installation automatically runs Technical system checks for database readiness, the exact image, application health, protected row counts, and storage inventory. The native transition permits only explicitly recorded derived-data retirements; original data and Blue Iris direction observations remain protected. Run them again only after correcting a reported problem or when support asks you to do so.",
          "Signing in can clear old sessions and login limits. Background workers also finish direction tasks. ALPR records these temporary decreases separately while checking expired Axis receipts against the original backup.",
          "If Docker v0.1.66 or v0.1.67 is blocked on user_sessions, login_attempt_limits, direction work or camera_input_events, follow Recovering a blocked Docker update in the GitHub Community update guide. Keep the original backup. After the terminal check passes, return here to accept the current version and install the new one.",
          "When the page says Update installed — acceptance required, manually confirm sign-in, Dashboard and Database search, a test plate read, plate and vehicle images, and health after a restart. Accept update becomes available only after every checkbox is selected and no operation is running.",
          "Technical system checks and acceptance are separate. Accepting completes the current update, permits future installations, and retains one rollback generation until its deadline. The page blocks a newer installation until the current release is accepted or rolled back.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Rollback discards newer records",
        text: "Rollback restores the pre-update database, configuration, source release, and application runtime. Records written after the update snapshot are discarded. Use Rollback storage cleanup only after the host-enforced retention deadline.",
      }, {
        type: "steps",
        title: "Install and accept a Windows update",
        items: [
          "Open Settings > Software Updates and select Check for updates. Review the stable version, then confirm Install. The separate Windows updater verifies the package and models, creates a recovery backup, restarts ALPR and runs technical validation.",
          "Leave the page open while it reconnects after restart. Complete the listed real-use checks for sign-in, records, ingestion, images and enabled integrations, then select Accept update. The current update must be accepted or rolled back before another can be installed.",
          "Passwords, API key, settings, records, images, ports and network preference carry forward. Do not uninstall ALPR or create a manual migration export for each update. Keep separate periodic backups for disaster recovery.",
          "Windows users upgrading from 0.1.64 or earlier should return to Settings > Software Updates after the app restarts. If Update PostgreSQL appears, type UPDATE POSTGRESQL and click the button. Only the database programs change.",
          "Allow downtime for a verified database backup and service restart. Check the running PostgreSQL version, sign in, view an older image and check new reads. A successful database patch stays installed after application rollback. Future Windows releases can install bundled PostgreSQL 17 patches with the app.",
          "If the Windows update service is unavailable, run the latest graphical Setup once and choose Update ALPR already installed on this computer. Keep the existing password and data. Verify Settings > Release after Finish; the installer title alone is not proof of the running version.",
          "A failed browser update attempts verified automatic rollback. Keep the indicated support log and all recovery files if an error remains. Updates skip unchanged verified database SQL, check every table before restarting workers and retain affected table counts if validation fails.",
        ],
      }],
    },
    {
      id: "system-logs",
      title: "System logs and audit evidence",
      summary: "Investigate request IDs without exposing payloads or credentials.",
      roles: ["administrator", "auditor"],
      keywords: ["logs", "audit", "request id"],
      blocks: [{
        type: "bullets",
        title: "Investigate safely",
        items: [
          "Filter by request ID, read ID, level, source, and time window.",
          "Operational receipts intentionally omit passwords, API keys, image bytes, and request bodies.",
          "Treat exported incident evidence as sensitive and store it outside the source repository.",
        ],
      }],
    },
    {
      id: "deployment-and-security",
      title: "Deployment, migration, and security",
      summary: "Install host prerequisites, protect persistent data, apply exact-tag updates, and migrate supported databases.",
      roles: ["administrator"],
      keywords: ["docker", "compose", "node.js 24", "git", "postgresql 17", "backup", "migration", "security", "Windows 10", "Windows 11"],
      blocks: [{
        type: "bullets",
        title: "Supported host paths",
        items: [
          "For a new empty deployment, use the verified release bootstrap on a listed x86-64 Ubuntu, Debian, RHEL, Rocky Linux, AlmaLinux, CentOS Stream, or Fedora release. Ubuntu Server 24.04 LTS remains the simplest recommended VM target. The bootstrap installs Git, Docker Engine, Compose, Buildx, and private Node.js 24, then checks out an exact stable tag and runs ./alpr-community install with health and empty-database proof.",
          "Native Windows uses a graphical installer and separate application, database and update services, with no Docker or WSL. Setup downloads verified PostgreSQL and FFmpeg components and asks you to choose an administrator password for a new installation. Existing installations update in place with their existing password. Persistent data stays outside release directories; follow docs/WINDOWS_INSTALL.md for the step-by-step guide and docs/WINDOWS_NATIVE.md for advanced backup preparation, UI updates and recovery.",
          "The exact automatic matrix is Ubuntu 22.04, 24.04, and 26.04; Debian 12 and 13; current RHEL, Rocky Linux, and AlmaLinux 8, 9, and 10; CentOS Stream 9 and 10; and Fedora 43 and 44. Fedora is usable but not preferred for a long-lived server because of its short support cycle. Other x86-64 Linux versions use the read-only compatibility preflight and manual package path. Native Windows Docker and ARM hosts are not currently supported installation targets.",
          "OpenVINO, ReID, and pinned visual models are bundled in the application image rather than installed on the host. Fresh installs and updates run real CPU inference before accepting a newly built image.",
          "If the v0.1.36 bootstrap stopped immediately after cloning with Existing Community checkout is not clean, review and preserve the reported directory by moving it aside, then use the newest verified bootstrap. Git cannot distinguish that empty-index state from deliberate staged deletion of every tracked file, so current bootstraps refuse to overwrite or automatically repair it.",
          "Bootstrap release tests execute the real base-package adapter in disposable Ubuntu 24.04, Debian 12, Rocky Linux 9, and AlmaLinux 9 containers. Those checks do not reproduce systemd, enforcing SELinux, or the first Docker group login; Ubuntu Server 24.04 remains the most thoroughly exercised target.",
          "Docker must be a local Linux x86-64 daemon reached through a Unix socket. Remote SSH or TCP contexts cannot serve the required local bind mounts. Keep at least 20 GiB free at the checkout and 10 GiB free on Docker's data-root filesystem.",
          "Compatibility depends on the Linux guest and Docker Compose, not whether the VM host is Unraid, Proxmox, Hyper-V, VMware, or another hypervisor.",
        ],
      }, {
        type: "bullets",
        title: "Backups and exact releases",
        items: [
          "Keep .env, auth, config, storage, logs, and database backups out of Git.",
          "Release discovery fetches canonical main explicitly, including installations originally cloned with a tag-only Git refspec, and accepts only stable tags proven to belong to that branch.",
          "The Linux host updater retains one compressed database/configuration rollback generation, never copies the image library, and never gives the application container Docker host access. Windows creates its protected native recovery backup; a portable migration backup separately includes the image library.",
          "Each image build removes its isolated temporary builder. Docker can still retain unused engine-side build cache after loading the final image. On a Docker host dedicated to ALPR, first confirm no build or update is running, inspect docker system df, and use docker builder prune --all --force only for unused build cache. Do not use broad system, image, or volume prune commands as an ALPR update step.",
          "Rollback verifies its recorded backup, recreates the public schema, and restores partitioned tables, access grants, extensions, objects, and exact source row counts inside one database transaction. It does not re-run migrations that could add absent seed data.",
        ],
      }, {
        type: "steps",
        title: "Migrate an existing ALPR Database installation",
        items: [
          "First update the original installation to the pinned v0.1.9 schema baseline. Earlier arbitrary schemas are not accepted for direct Community migration.",
          "On a separate target from the supported Linux matrix, use bootstrap migration-preparation mode, then run ./alpr-community migrate wizard. That mode also installs PostgreSQL 17 clients, rsync, and OpenSSH from the appropriate APT or RPM repositories.",
          "The wizard creates the PostgreSQL 17 target, performs the guarded logical database migration, copies and checksums local or SSH image storage, and starts an outbound-isolated target for review.",
          "The wizard resumes completed checkpoints and stores no passwords. Stop the source only when prompted, review the isolated target, accept it, and explicitly activate outbound networking.",
          "Do not blindly copy auth, config, or .env secrets. Review integrations before activation because activation permits outbound notifications and Blue Iris access. The wizard never deletes the retained source.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Post-migration validation",
        text: "Validate health, named-user sign-in, ingestion, search, row counts, storage reconciliation, image display, image persistence after restart, and every enabled integration before retiring the source.",
      }],
    },
    {
      id: "support-and-feedback",
      title: "Support, feedback, and security reports",
      summary: "Choose the correct public or private GitHub channel and protect sensitive ALPR data.",
      roles: allRoles(),
      keywords: ["support", "feedback", "bug", "feature", "discussion", "security"],
      blocks: [{
        type: "bullets",
        title: "Where to report",
        items: [
          "Use GitHub Discussions for setup questions, general feedback, and help from the Community.",
          "Use the structured GitHub bug form for a reproducible application problem and the feature form for a proposed improvement.",
          "Use GitHub private vulnerability reporting for a suspected security flaw. Never publish unpatched vulnerability details in an issue or discussion.",
          "Include the version from Settings > Release, the page and action involved, expected versus actual behavior, and sanitized reproduction steps.",
        ],
      }, {
        type: "note",
        tone: "warning",
        title: "Public reports must be sanitized",
        text: "Issues and discussions are public. Remove credentials, real license plates, camera images, private addresses, database contents, and identifying metadata before posting.",
      }],
    },
    {
      id: "planned-features",
      title: "Planned features that are not available yet",
      summary: "Distinguish Community roadmap ideas from supported behavior.",
      pageBreakBefore: true,
      roles: allRoles(),
      keywords: ["roadmap", "planned"],
      blocks: [{
        type: "bullets",
        title: "Outside the current Community boundary",
        items: [
          "Browser-managed software updates require the separate restricted host agent; native Windows Docker and appliance-specific update adapters remain planned rather than supported.",
          "Radar traffic correlation, speed columns, AI assistant endpoints, and TPMS prototypes are not included.",
          "Additional visual-identity administration requires separate portability and privacy review; native processing and evidence-backed profiles are included.",
        ],
      }],
    },
  ],
});

export function manualSearchText(section) {
  const values = [section.title, section.summary, ...(section.keywords || [])];
  for (const block of section.blocks || []) {
    values.push(block.title, block.text, block.scenario, block.result);
    values.push(...(block.items || []), ...(block.steps || []));
  }
  return values.filter(Boolean).join(" ").toLowerCase();
}
