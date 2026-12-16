#requires -Version 5.1
param([Parameter(Mandatory=$true)][ValidateRange(1,2147483647)][int]$MaintenanceProcessId)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Setup-Helpers.ps1')

# This entry point belongs to graphical Setup. Only its own protected
# workspace, verified package and stopped, installer-owned app are accepted.
$work = Assert-SetupWorkRoot (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
if ($PSScriptRoot -ne (Join-Path $work 'payload\host')) { throw 'Unexpected Setup package location' }
$record = Assert-ExistingSetup -MaintenanceProcessId $MaintenanceProcessId
if ((Get-Service -Name ALPRCommunityApp).Status -ne 'Stopped') { throw 'Stop the app before updating PostgreSQL' }
$db = Assert-SetupDirectory (Join-Path $record.dataRoot 'management\postgres')
if ((Get-Content -LiteralPath (Join-Path $db 'PG_VERSION') -Raw).Trim() -ne '17') { throw 'Unexpected database major version' }
$pin = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'setup-prerequisites.json') | ConvertFrom-Json).postgresql
$archive = Assert-SetupDirectory (Join-Path $work 'postgresql.zip')
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $pin.sha256) { throw 'PostgreSQL archive checksum mismatch' }
$from = Get-SetupPostgresVersion $record.pgBin
$target = [version]$pin.version
if ($target.Major -ne 17 -or $target -le $from) { throw 'Refusing a PostgreSQL downgrade or major upgrade' }
$parent = Assert-SetupDirectory (Join-Path $record.installRoot 'prerequisites')
$stage = Join-Path $parent ('pg-update-' + [guid]::NewGuid().ToString('N'))
Expand-SetupArchive $archive $stage 'postgresql'
$newBin = Join-Path $stage 'pgsql\bin'
if ((Get-SetupPostgresVersion $newBin) -ne $target) { throw 'PostgreSQL package version mismatch' }
foreach ($name in @('pg_ctl.exe','pg_dump.exe','pg_restore.exe','psql.exe','pg_controldata.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $newBin $name) -PathType Leaf)) { throw 'Incomplete PostgreSQL package' }
}
if ($record.environment.DB_HOST -notmatch '^127\.0\.0\.1:(\d{4,5})$') { throw 'Expected the managed loopback database' }
$port = [int]$Matches[1]
function Assert-RunningVersion([version]$Version) {
    $env:PGPASSWORD = $record.environment.DB_PASSWORD
    try {
        $actual = & (Join-Path $record.pgBin 'psql.exe') -X -w -h 127.0.0.1 -p $port -U postgres -d postgres -Atc "SELECT current_setting('server_version_num'), current_setting('data_directory')"
        $expected = [string](170000 + $Version.Minor) + '|' + $db
        if ($LASTEXITCODE -ne 0 -or !$actual -or $actual.Replace('/','\') -ne $expected) { throw 'PostgreSQL version or data directory could not be verified' }
    } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
}
Assert-RunningVersion $from
Switch-SetupPostgres $parent $stage {
    $service = Get-Service -Name ALPRCommunityDatabase
    if ($service.Status -ne 'Stopped') { Stop-Service -InputObject $service -WarningAction SilentlyContinue }
    $service.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(120))
    if (Test-Path -LiteralPath (Join-Path $db 'postmaster.pid')) { throw 'PostgreSQL has not fully stopped' }
} {
    Start-Service -Name ALPRCommunityDatabase -WarningAction SilentlyContinue
    (Get-Service -Name ALPRCommunityDatabase).WaitForStatus('Running',[TimeSpan]::FromSeconds(120))
} {
    Assert-RunningVersion $target
}
@{ previous=$from.ToString(); installed=$target.ToString(); previousFolder=(Split-Path -Leaf $stage) } | ConvertTo-Json -Compress
