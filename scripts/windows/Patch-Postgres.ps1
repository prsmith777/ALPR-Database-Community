#requires -Version 5.1
param([Parameter(Mandatory=$true)][ValidateRange(1,2147483647)][int]$MaintenanceProcessId,
    [ValidatePattern('^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$')][string]$UpdateRequestId,
    [switch]$Recover)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Setup-Helpers.ps1')

# Setup owns its private payload. An in-app update must instead match the
# protected worker request, the installed release path and the maintenance lock.
$record = Assert-ExistingSetup -MaintenanceProcessId $MaintenanceProcessId -UpdateRequestId $UpdateRequestId -Recover:$Recover
if ($UpdateRequestId) {
    $release = Split-Path -Parent $PSScriptRoot
    $manifest = Get-Content -LiteralPath (Join-Path $release 'windows-package.json') -Raw | ConvertFrom-Json
    $expected = Join-Path $record.installRoot ('releases\' + $manifest.version + '-' + $manifest.commit.Substring(0,12) + '\host')
    if ($PSScriptRoot -ne $expected) { throw 'Unexpected installed package location' }
    $archive = Assert-SetupDirectory (Join-Path $record.dataRoot ('management\updates\postgres-' + $UpdateRequestId + '.zip'))
    $stageId = $UpdateRequestId.Replace('-','')
} else {
    if ($Recover) { throw 'Recovery requires the owning update request' }
    $work = Assert-SetupWorkRoot (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
    if ($PSScriptRoot -ne (Join-Path $work 'payload\host')) { throw 'Unexpected Setup package location' }
    $archive = Assert-SetupDirectory (Join-Path $work 'postgresql.zip')
    $stageId = [guid]::NewGuid().ToString('N')
}
if ((Get-Service -Name ALPRCommunityApp).Status -ne 'Stopped') { throw 'Stop the app before updating PostgreSQL' }
$db = Assert-SetupDirectory (Join-Path $record.dataRoot 'management\postgres')
if ((Get-Content -LiteralPath (Join-Path $db 'PG_VERSION') -Raw).Trim() -ne '17') { throw 'Unexpected database major version' }
$pin = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'setup-prerequisites.json') | ConvertFrom-Json).postgresql
$parent = Assert-SetupDirectory (Join-Path $record.installRoot 'prerequisites')
$stage = Assert-SetupDirectory (Join-Path $parent ('pg-update-' + $stageId))
$journal = Join-Path $stage 'switch.pending'
if (!$Recover) {
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $pin.sha256) { throw 'PostgreSQL archive checksum mismatch' }
    $from = Get-SetupPostgresVersion $record.pgBin
    $target = [version]$pin.version
    if ($target.Major -ne 17 -or $target -le $from) { throw 'Refusing a PostgreSQL downgrade or major upgrade' }
    Expand-SetupArchive $archive $stage 'postgresql'
    $newBin = Join-Path $stage 'pgsql\bin'
    if ((Get-SetupPostgresVersion $newBin) -ne $target) { throw 'PostgreSQL package version mismatch' }
    foreach ($name in @('pg_ctl.exe','pg_dump.exe','pg_restore.exe','psql.exe','pg_controldata.exe')) {
        if (-not (Test-Path -LiteralPath (Join-Path $newBin $name) -PathType Leaf)) { throw 'Incomplete PostgreSQL package' }
    }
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
$stopDatabase = {
    $service = Get-Service -Name ALPRCommunityDatabase
    if ($service.Status -ne 'Stopped') { Stop-Service -InputObject $service -WarningAction SilentlyContinue }
    $service.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(120))
    if (Test-Path -LiteralPath (Join-Path $db 'postmaster.pid')) { throw 'PostgreSQL has not fully stopped' }
}
$startDatabase = {
    Start-Service -Name ALPRCommunityDatabase -WarningAction SilentlyContinue
    (Get-Service -Name ALPRCommunityDatabase).WaitForStatus('Running',[TimeSpan]::FromSeconds(120))
}
if ($Recover) {
    # The service persisted this request before starting the worker. If it
    # exited mid-swap, put the known previous programs back before app recovery.
    $from = [version](Get-Content -LiteralPath (Assert-SetupDirectory $journal) -Raw)
    if ($from.Major -ne 17) { throw 'Invalid PostgreSQL recovery record' }
    $previous = Assert-SetupDirectory (Join-Path $stage 'previous')
    $live = Assert-SetupDirectory (Join-Path $parent 'postgresql')
    if (Test-Path -LiteralPath $previous) {
        if ((Get-SetupPostgresVersion (Join-Path $previous 'bin')) -ne $from) { throw 'Unexpected recovery version' }
        & $stopDatabase
        if (Test-Path -LiteralPath $live) { [IO.Directory]::Move($live,(Join-Path $stage 'interrupted')) }
        [IO.Directory]::Move($previous,$live)
    }
    if ((Get-Service -Name ALPRCommunityDatabase).Status -ne 'Running') { & $startDatabase }
    Assert-RunningVersion $from
    Remove-Item -LiteralPath $journal
    return
}
Assert-RunningVersion $from
if ($UpdateRequestId) { [IO.File]::WriteAllText($journal,$from.ToString()) }
try {
    Switch-SetupPostgres $parent $stage $stopDatabase $startDatabase { Assert-RunningVersion $target }
} catch {
    $failure = $_
    if ($UpdateRequestId) {
        Assert-RunningVersion $from
        Remove-Item -LiteralPath $journal
    }
    throw $failure
}
if ($UpdateRequestId) { Remove-Item -LiteralPath $journal }
@{ previous=$from.ToString(); installed=$target.ToString(); previousFolder=(Split-Path -Leaf $stage) } | ConvertTo-Json -Compress
