$ErrorActionPreference = 'Stop'
$root = $env:SYNC_NATIVE_SERVICE_ROOT
$evidence = $env:SYNC_QUALIFICATION_OUTPUT
$data = Join-Path $root 'desktop-pg'
$control = Join-Path $root 'pg-control'
$ctl = Join-Path $env:PGBIN 'pg_ctl.exe'
New-Item -ItemType Directory -Path $control,$evidence | Out-Null
if (Test-Path "$data/postmaster.pid") { throw 'Unexpected existing cluster' }
if (Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue) { throw 'Fixture PG port already in use' }
$node = (Get-Command node).Source
$test = Start-Process -FilePath $node -ArgumentList @('--test','desktop-notes.test.ts') -WorkingDirectory (Join-Path $env:GITHUB_WORKSPACE 'fixtures/powersync-node') -RedirectStandardOutput "$evidence/desktop-test.stdout" -RedirectStandardError "$evidence/desktop-test.stderr" -PassThru
$script:pgProcess = $null
$records = @()
function Stop-Cluster {
  if (Test-Path "$data/postmaster.pid") {
    & $ctl stop -D $data -w -t 30 -m fast
    if ($LASTEXITCODE) { throw 'Native pg_ctl stop failed' }
  }
  if (Test-Path "$data/postmaster.pid") { throw 'Postmaster PID file retained' }
  if ($script:pgProcess) {
    $script:pgProcess.Refresh()
    if (-not $script:pgProcess.WaitForExit(10000)) { throw 'Postmaster did not exit' }
    $script:pgProcess = $null
  }
  if (Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue) { throw 'PostgreSQL listener retained' }
}
try {
  # Only this finite, fixed local fixture protocol is admitted. No arbitrary
  # command or path from the test process is executed.
  $deadline = [DateTime]::UtcNow.AddMinutes(8)
  for ($seq=1; $seq -le 4; $seq++) {
    $action = if ($seq % 2 -eq 1) { 'start' } else { 'stop' }
    $key = "pg-$seq-$action"
    $request = Join-Path $control "$key.request"
    while (-not (Test-Path $request)) {
      $test.Refresh()
      if ($test.HasExited) { throw "Desktop test exited before $key" }
      if ([DateTime]::UtcNow -ge $deadline) { throw "Deadline awaiting $key" }
      Start-Sleep -Milliseconds 100
    }
    if ((Get-Content $request -Raw).Trim() -ne $action) { throw 'Unexpected control request' }
    if ($action -eq 'start') {
      if ($script:pgProcess -or (Test-Path "$data/postmaster.pid")) { throw 'Duplicate native start' }
      & $ctl start -D $data -l "$evidence/postgres-$seq.log" -w -t 45
      if ($LASTEXITCODE) { throw 'Native pg_ctl start failed' }
      $pgid = [int](Get-Content "$data/postmaster.pid" -TotalCount 1)
      $script:pgProcess = Get-Process -Id $pgid
      $listeners = @(Get-NetTCPConnection -LocalPort 55432 -State Listen)
      if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or $listeners[0].OwningProcess -ne $pgid) { throw 'Wrong native PostgreSQL listener' }
      $records += @{sequence=$seq; action=$action; pid=$pgid; loopback=$true}
    } else {
      if (-not $script:pgProcess) { throw 'No owned native cluster to stop' }
      $pgid = $script:pgProcess.Id
      Stop-Cluster
      $records += @{sequence=$seq; action=$action; pid=$pgid; exited=$true}
    }
    $records | ConvertTo-Json -Depth 4 | Set-Content "$evidence/native-pg-lifecycle.json"
    'ok' | Set-Content "$control/$key.tmp"
    Move-Item "$control/$key.tmp" "$control/$key.done"
  }
  if (-not $test.WaitForExit(60000)) { throw 'Desktop test did not exit after cleanup' }
  if ($test.ExitCode) { throw "Native desktop test exit $($test.ExitCode)" }
  if (-not (Test-Path "$evidence/packaged-electron-notes.json")) { throw 'Missing connected native packaged evidence' }
} finally {
  try {
    if (-not $test.HasExited) {
      # A failed fixture must not outlive this runner step.
      $test.Kill($true)
      $test.WaitForExit()
    }
  } finally {
    Stop-Cluster
    Get-Content "$evidence/desktop-test.stdout" -ErrorAction SilentlyContinue
    Get-Content "$evidence/desktop-test.stderr" -ErrorAction SilentlyContinue
  }
}
