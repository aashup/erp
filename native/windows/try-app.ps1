# Installs the built app, opens it from the Start menu, and checks that the sign-in page shows and stays.
# For the GitHub build: it closes a running ERP X. Leaves dist\screen.png.
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/screen.ps1

$from = Get-Date
$data = "$env:LOCALAPPDATA\com.erp.native"
try {
  $setup = Start-Process "$PSScriptRoot\dist\ERP-X-Setup.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -PassThru
  if (!$setup.WaitForExit(180000)) { throw 'The installer did not finish in 3 minutes.' }
  if ($setup.ExitCode) { throw "The installer ended with code $($setup.ExitCode)." }

  # The installer opens the app; the test wants its own start
  Start-Sleep 5
  Get-Process ErpX -ErrorAction Ignore | Stop-Process -Force
  Start-Sleep 1
  $app = Start-Process "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\ERP X.lnk" -PassThru

  $wanted = 'Email', 'Password', 'Sign In'
  $names = @()
  $waited = [Diagnostics.Stopwatch]::StartNew()
  do {
    Start-Sleep 1
    if ($app.HasExited) { throw "The app closed by itself with code 0x$($app.ExitCode.ToString('X8'))." }
    $window = Window $app
    if ($window) {
      $names = @(Elements $window | ForEach-Object Name | Where-Object { $_ } | Select-Object -Unique)
    }
    $missing = @($wanted | Where-Object { $_ -notin $names })
  } while ($missing -and $waited.Elapsed.TotalSeconds -lt 60)
  $seconds = [Math]::Round($waited.Elapsed.TotalSeconds)
  if (!$window) { throw 'No window after 60 seconds.' }
  if ($missing) { throw "Not on the screen after 60 seconds: $($missing -join ', '). There is: $($names -join ' | ')" }

  Start-Sleep 20
  if ($app.HasExited) { throw "The app closed by itself after it had opened, with code 0x$($app.ExitCode.ToString('X8'))." }
  if (Test-Path "$data\errors.log") { throw 'The app wrote errors.' }
  SaveScreen "$PSScriptRoot\dist\screen.png"
  Message notice "Installed and opened in $seconds s. Window '$($window.Current.Name)', $($window.Current.BoundingRectangle). On it: $($names -join ' | ')"
}
catch {
  Message error "$_`n$($_.ScriptStackTrace)"
  ShowErrors $from
  try { SaveScreen "$PSScriptRoot\dist\screen.png" } catch { Message error "No screenshot: $_" }
  exit 1
}
