# Installs the built app, opens it from the Start menu, and checks that the sign-in page shows and stays.
# For the GitHub build: it closes a running ERP X. Leaves dist\screen.png.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms, UIAutomationClient, UIAutomationTypes

# The log needs a sign-in; the messages of a run do not
function Message($kind, $text) {
  $text = $text.Substring(0, [Math]::Min(3000, $text.Length))
  Write-Output "::$kind::$($text.Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A'))"
}

function SaveScreen {
  $area = [Windows.Forms.SystemInformation]::VirtualScreen
  $image = [Drawing.Bitmap]::new($area.Width, $area.Height)
  $canvas = [Drawing.Graphics]::FromImage($image)
  $canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
  $image.Save("$PSScriptRoot\dist\screen.png")
  $canvas.Dispose()
  $image.Dispose()
}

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
    $mine = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty, $app.Id)
    $window = [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $mine)
    if ($window) {
      $names = @($window.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ } | Select-Object -Unique)
    }
    $missing = @($wanted | Where-Object { $_ -notin $names })
  } while ($missing -and $waited.Elapsed.TotalSeconds -lt 60)
  $seconds = [Math]::Round($waited.Elapsed.TotalSeconds)
  if (!$window) { throw 'No window after 60 seconds.' }
  if ($missing) { throw "Not on the screen after 60 seconds: $($missing -join ', '). There is: $($names -join ' | ')" }

  Start-Sleep 20
  if ($app.HasExited) { throw "The app closed by itself after it had opened, with code 0x$($app.ExitCode.ToString('X8'))." }
  if (Test-Path "$data\errors.log") { throw 'The app wrote errors.' }
  SaveScreen
  Message notice "Installed and opened in $seconds s. Window '$($window.Current.Name)', $($window.Current.BoundingRectangle). On it: $($names -join ' | ')"
}
catch {
  Message error "$_`n$($_.ScriptStackTrace)"
  if (Test-Path "$data\errors.log") { Message error (Get-Content "$data\errors.log" -Raw) }
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 2; StartTime = $from } -ErrorAction Ignore |
    Where-Object { $_.Message -match 'ErpX' } | Select-Object -First 3 | ForEach-Object { Message error $_.Message }
  try { SaveScreen } catch { Message error "No screenshot: $_" }
  exit 1
}
