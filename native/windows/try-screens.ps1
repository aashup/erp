# Signs in to the test server with the installed app that try-app.ps1 left open, and opens every screen.
# Leaves a picture and the texts of each in dist\screens.
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/screen.ps1

$server = '127.0.0.1:8000'
$from = Get-Date
$pictures = "$PSScriptRoot\dist\screens"
New-Item -ItemType Directory $pictures -Force | Out-Null

# The name in the sidebar, and whether the demo data must give it rows
$screens = [ordered]@{
  'POS' = $true; 'Bills' = $true; 'Purchase Invoices' = $true; 'Purchase Orders' = $true
  'Items' = $true; 'Stock' = $true; 'Batches' = $true; 'Stock Entry' = $false; 'Movements' = $true; 'Godowns' = $true; 'Categories' = $false
  'Vouchers' = $true; 'Payments' = $true; 'Ledgers' = $true; 'Chart of Accounts' = $true; 'Audit Trail' = $true
  'Ledger Statement' = $false; 'Cash Book' = $true; 'Bank Book' = $true; 'Day Book' = $true; 'Trial Balance' = $true; 'Profit & Loss' = $true; 'Balance Sheet' = $true
  'Employees' = $true; 'Payroll Runs' = $true; 'Departments' = $true; 'Salary Components' = $true
  'Waiting' = $false; 'Settings' = $false
}
$bad = 'Something went wrong|Cannot reach the server|Needs a connection|did not answer|Offline:|Not allowed|No permission'

$app = Get-Process ErpX
$null = $app.Handle

function Look {
  if ($app.HasExited) { throw "The app closed by itself with code 0x$($app.ExitCode.ToString('X8'))." }
  Elements (Window $app)
}

# Reads the window until the test finds what it wants there
function WaitFor($what, $test, $seconds = 30) {
  $waited = [Diagnostics.Stopwatch]::StartNew()
  do {
    $all = @(Look)
    $found = & $test $all
    if ($found) { return $found }
    Start-Sleep -Milliseconds 300
  } while ($waited.Elapsed.TotalSeconds -lt $seconds)
  throw "Not after $seconds seconds: $what. There is: $(($all | ForEach-Object Name | Where-Object { $_ } | Select-Object -Unique) -join ' | ')"
}

function Named($name, $type) {
  $test = { param($all) $all | Where-Object { $_.Name -eq $name -and $_.Type -eq $type } | Select-Object -First 1 }.GetNewClosure()
  (WaitFor "$type '$name'" $test).Element
}

# Items far down the sidebar do not exist until it is scrolled to them
function Sidebar($name) {
  foreach ($percent in -1, 0, 25, 50, 75, 100) {
    $all = @(Look)
    if ($percent -ge 0) {
      $pane = $all | Where-Object { $_.X -lt $edge -and $_.Element.GetSupportedPatterns().ProgrammaticName -contains 'ScrollPatternIdentifiers.Pattern' -and (Pattern $_.Element 'Scroll').Current.VerticallyScrollable } | Select-Object -First 1
      if ($pane) { (Pattern $pane.Element 'Scroll').SetScrollPercent(-1, $percent); Start-Sleep -Milliseconds 400; $all = @(Look) }
    }
    $item = $all | Where-Object { $_.Name -eq $name -and $_.Type -eq 'ListItem' -and $_.X -lt $edge } | Select-Object -First 1
    if ($item) { return $item.Element }
  }
  throw 'It is not in the sidebar.'
}

$failed = $false
$lines = @()
try {
  # The password is only typed once the app shows the test server
  $expander = WaitFor 'the server address' { param($all) $all | Where-Object { $_.Name -like 'Server address:*' -and $_.Element.GetSupportedPatterns().ProgrammaticName -contains 'ExpandCollapsePatternIdentifiers.Pattern' } | Select-Object -First 1 }
  (Pattern $expander.Element 'ExpandCollapse').Expand()
  $address = WaitFor 'the address box' { param($all) $all | Where-Object { $_.Type -eq 'Edit' -and (Pattern $_.Element 'Value').Current.Value -like 'https://*' } | Select-Object -First 1 }
  (Pattern $address.Element 'Value').SetValue("http://$server")
  (Pattern (Named 'Save' 'Button') 'Invoke').Invoke()
  $null = WaitFor 'the test server' { param($all) $all | Where-Object { $_.Name -eq "Server address: $server" } }

  # The demo users' password, from the seed data
  $password = [regex]::Match((Get-Content "$PSScriptRoot\..\..\api\database\factories\UserFactory.php" -Raw), "Hash::make\('([^']+)'\)").Groups[1].Value
  (Pattern (Named 'Email' 'Edit') 'Value').SetValue('admin@demo.com')
  (Pattern (Named 'Password' 'Edit') 'Value').SetValue($password)
  (Pattern (Named 'Sign In' 'Button') 'Invoke').Invoke()
  $first = WaitFor 'the first sync' { param($all) if (($all.Name -contains 'Online') -and ($all.Name -like 'Last sync*')) { $all | Where-Object { $_.Name -eq 'POS' -and $_.Type -eq 'ListItem' } | Select-Object -First 1 } } 90
  # Where the sidebar ends
  $edge = $first.X + 200

  $number = 0
  foreach ($name in $screens.Keys) {
    $number++
    try {
      (Pattern (Sidebar $name) 'SelectionItem').Select()
      $state = @{}
      $wanted = {
        param($all)
        $state.Content = @($all | Where-Object { $_.X -ge $edge -and $_.X -lt 1e6 })
        $state.Rows = @($state.Content | Where-Object { $_.Type -in 'ListItem', 'DataItem', 'TreeItem' }).Count
        $titled = $name -eq 'POS' -or $state.Content.Name -contains $name
        $titled -and ($state.Rows -or !$screens[$name])
      }.GetNewClosure()
      $problem = $null
      try { $null = WaitFor 'its title and rows' $wanted 20 } catch { $problem = "$_" -replace '\. There is:.*' }
      # Time for a late answer or fault
      Start-Sleep 1
      $null = & $wanted @(Look)
      $texts = @($state.Content.Name | Where-Object { $_ } | Select-Object -Unique)
      $shown = $texts -cmatch $bad
      if ($shown) { $problem = "$problem It says: $($shown -join ' | ')" }
    }
    catch { $problem = "$_"; $texts = @(); if ($app.HasExited) { throw } }
    SaveScreen ("$pictures\{0:00} $name.png" -f $number)
    $texts | Set-Content ("$pictures\{0:00} $name.txt" -f $number)
    if ($problem) { $failed = $true }
    $line = "$(if ($problem) { "FAULT $name`: $problem" } else { "ok $name" }) [$($state.Rows) rows] $($texts -join ' | ')"
    $lines += $line.Substring(0, [Math]::Min(420, $line.Length))
  }
  if (Test-Path "$env:LOCALAPPDATA\com.erp.native\errors.log") { throw 'The app wrote errors.' }
}
catch {
  $failed = $true
  $lines += "$_`n$($_.ScriptStackTrace)"
  try { SaveScreen "$pictures\stopped.png" } catch { }
}
# GitHub shows ten messages of a step
for ($i = 0; $i -lt $lines.Count; $i += 7) { Message notice ($lines[$i..($i + 6)] -join "`n") }
if ($failed) {
  ShowErrors $from
  Message error 'Not every screen is right.'
  exit 1
}
