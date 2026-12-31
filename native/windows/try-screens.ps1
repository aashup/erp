# Signs in to the test server with the installed app that try-app.ps1 left open, and opens every screen.
# Leaves a picture and the texts of each in dist\screens.
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/screen.ps1

$server = '127.0.0.1:8000'
$from = Get-Date
$pictures = "$PSScriptRoot\dist\screens"
New-Item -ItemType Directory $pictures -Force | Out-Null

# The name in the sidebar, and the heading of its main column if the demo data must give it rows
$screens = [ordered]@{
  'POS' = $true; 'Bills' = 'Customer'; 'Purchase Invoices' = 'Vendor'; 'Purchase Orders' = 'Vendor'
  'Items' = 'Name'; 'Stock' = 'Item'; 'Batches' = 'Item'; 'Stock Entry' = $false; 'Movements' = 'Item'; 'Godowns' = 'Name'; 'Categories' = 'Name'
  'Vouchers' = 'Ledgers'; 'Payments' = 'Party'; 'Ledgers' = 'Name'; 'Chart of Accounts' = 'Name'; 'Audit Trail' = 'Record'
  'Ledger Statement' = $false; 'Cash Book' = 'Narration'; 'Bank Book' = 'Narration'; 'Day Book' = 'Particulars'; 'Trial Balance' = 'Name'; 'Profit & Loss' = 'Name'; 'Balance Sheet' = 'Name'
  'Employees' = 'Name'; 'Payroll Runs' = 'Month'; 'Departments' = 'Name'; 'Salary Components' = 'Name'
  'Waiting' = $false; 'Settings' = $false
}
$empty = 'Nothing found', 'No bills found', 'No items found', 'No entries in this period.'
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

# The demo users' password, from the seed data
$password = [regex]::Match((Get-Content "$PSScriptRoot\..\..\api\database\factories\UserFactory.php" -Raw), "Hash::make\('([^']+)'\)").Groups[1].Value

# The demo data has no staff
function AddStaff {
  $json = @{ ContentType = 'application/json'; Headers = @{ Accept = 'application/json' } }
  $token = (Invoke-RestMethod "http://$server/api/v1/login" -Method Post @json -Body (@{ email = 'admin@demo.com'; password = $password; device_name = 'Test' } | ConvertTo-Json)).data.token
  $json.Headers.Authorization = "Bearer $token"
  function Add($path, $data) { (Invoke-RestMethod "http://$server/api/v1/$path" -Method Post @json -Body ($data | ConvertTo-Json)).data }
  $department = Add 'departments' @{ name = 'Shop' }
  $designation = Add 'designations' @{ name = 'Clerk'; department_id = $department.id }
  $null = Add 'employees' @{ name = 'Asha Rao'; department_id = $department.id; designation_id = $designation.id; joining_date = '2026-04-01' }
  $null = Add 'salary-component-definitions' @{ name = 'Food'; type = 'earning' }
}

$failed = $false
$lines = @()
$wide = @()
try {
  AddStaff
  # The password is only typed once the app shows the test server
  $expander = WaitFor 'the server address' { param($all) $all | Where-Object { $_.Name -like 'Server address:*' -and $_.Element.GetSupportedPatterns().ProgrammaticName -contains 'ExpandCollapsePatternIdentifiers.Pattern' } | Select-Object -First 1 }
  (Pattern $expander.Element 'ExpandCollapse').Expand()
  $address = WaitFor 'the address box' { param($all) $all | Where-Object { $_.Type -eq 'Edit' -and (Pattern $_.Element 'Value').Current.Value -like 'https://*' } | Select-Object -First 1 }
  (Pattern $address.Element 'Value').SetValue("http://$server")
  (Pattern (Named 'Save' 'Button') 'Invoke').Invoke()
  $null = WaitFor 'the test server' { param($all) $all | Where-Object { $_.Name -eq "Server address: $server" } }

  (Pattern (Named 'Email' 'Edit') 'Value').SetValue('admin@demo.com')
  (Pattern (Named 'Password' 'Edit') 'Value').SetValue($password)
  (Pattern (Named 'Sign In' 'Button') 'Invoke').Invoke()
  $first = WaitFor 'the first sync' { param($all) if (($all.Name -contains 'Online') -and ($all.Name -like 'Last sync*')) { $all | Where-Object { $_.Name -eq 'POS' -and $_.Type -eq 'ListItem' } | Select-Object -First 1 } } 90
  # Where the sidebar ends
  $edge = $first.X + 200
  $end = [Windows.Forms.SystemInformation]::VirtualScreen.Right

  $number = 0
  foreach ($name in $screens.Keys) {
    $number++
    $state = @{}
    try {
      (Pattern (Sidebar $name) 'SelectionItem').Select()
      $wanted = {
        param($all)
        $state.Content = @($all | Where-Object { $_.X -ge $edge -and $_.X -lt 1e6 })
        $labels = @($state.Content | Where-Object { $_.Type -eq 'Text' -and $_.Name })
        # A row is a wide button with several texts on it; the goods of the POS are list items
        $state.Rows = @($state.Content | Where-Object {
          $row = $_
          $row.Type -eq 'ListItem' -or ($row.Type -eq 'Button' -and $row.Right - $row.X -gt 200 -and
            @($labels | Where-Object { $_.X -ge $row.X -and $_.Right -le $row.Right -and $_.Y -ge $row.Y -and $_.Bottom -le $row.Bottom }).Count -gt 1)
        }).Count
        $state.CutOff = @($labels | Where-Object { $_.Right -gt $end } | ForEach-Object Name)
        # A column without room is not there for a screen reader either
        $main = $screens[$name] -isnot [string] -or ($labels | Where-Object { $_.Name -eq $screens[$name] -and $_.Right - $_.X -ge 60 })
        $state.Main = $main
        $titled = $name -eq 'POS' -or $state.Content.Name -contains $name
        $titled -and $main -and (!$screens[$name] -or ($state.Rows -and !($state.Content.Name | Where-Object { $_ -in $empty })))
      }.GetNewClosure()
      $problem = $null
      try { $null = WaitFor 'its title and rows' $wanted 20 } catch { $problem = "$_" -replace '(?s)\. There is:.*'; if (!$state.Main) { $problem += " The column '$($screens[$name])' is missing." } }
      # Time for a late answer or fault
      Start-Sleep 1
      $null = & $wanted @(Look)
      $texts = @($state.Content.Name | Where-Object { $_ } | Select-Object -Unique)
      $shown = $texts -cmatch $bad
      # In a table that scrolls sideways that is right
      if ($state.CutOff -and ($state.Content | Where-Object { $_.Element.GetSupportedPatterns().ProgrammaticName -contains 'ScrollPatternIdentifiers.Pattern' -and (Pattern $_.Element 'Scroll').Current.HorizontallyScrollable })) {
        $wide += $name
        $state.CutOff = $null
      }
      if ($state.CutOff) { $problem = "$problem Past the edge of the window: $($state.CutOff -join ' | ')." }
      # The buttons of a row stay in sight, also in a table that scrolls sideways
      $away = @($state.Content | Where-Object { $_.Type -eq 'Button' -and $_.Right - $_.X -le 60 -and $_.Right -gt $end } | ForEach-Object Name | Select-Object -Unique)
      if ($away) { $problem = "$problem Buttons past the edge of the window: $($away -join ' | ')." }
      if ($name -eq 'POS' -and @($state.Content | Where-Object { $_.Type -eq 'ListItem' } | ForEach-Object { [Math]::Round($_.X) } | Select-Object -Unique).Count -lt 2) { $problem = "$problem The goods stand in one column." }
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
if ($wide) { $lines += "Scroll sideways in this window: $($wide -join ', ')" }
# GitHub shows ten messages of a step
for ($i = 0; $i -lt $lines.Count; $i += 7) { Message notice ($lines[$i..($i + 6)] -join "`n") }
if ($failed) {
  ShowErrors $from
  Message error 'Not every screen is right.'
  exit 1
}
