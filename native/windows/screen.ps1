# Shared by try-app.ps1 and try-screens.ps1: reads the open app as a screen reader does.
Add-Type -AssemblyName System.Drawing, System.Windows.Forms, UIAutomationClient, UIAutomationTypes

# The log needs a sign-in; the messages of a run do not
function Message($kind, $text) {
  $text = $text.Substring(0, [Math]::Min(3000, $text.Length))
  Write-Output "::$kind::$($text.Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A'))"
}

function SaveScreen($path) {
  $area = [Windows.Forms.SystemInformation]::VirtualScreen
  $image = [Drawing.Bitmap]::new($area.Width, $area.Height)
  $canvas = [Drawing.Graphics]::FromImage($image)
  $canvas.CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
  $image.Save($path)
  $canvas.Dispose()
  $image.Dispose()
}

function Window($app) {
  $mine = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty, $app.Id)
  [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', $mine)
}

# Everything in the window, read in one go
function Elements($window) {
  $cache = [Windows.Automation.CacheRequest]::new()
  foreach ($property in 'Name', 'ControlType', 'BoundingRectangle') { $cache.Add([Windows.Automation.AutomationElement]::"${property}Property") }
  $active = $cache.Activate()
  try { $found = $window.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) } finally { $active.Dispose() }
  foreach ($element in $found) {
    [pscustomobject]@{
      Name = $element.Cached.Name
      Type = $element.Cached.ControlType.ProgrammaticName -replace '^ControlType\.'
      X = $element.Cached.BoundingRectangle.X
      Y = $element.Cached.BoundingRectangle.Y
      Right = $element.Cached.BoundingRectangle.Right
      Bottom = $element.Cached.BoundingRectangle.Bottom
      Element = $element
    }
  }
}

function Pattern($element, $name) { $element.GetCurrentPattern(("Windows.Automation.${name}Pattern" -as [type])::Pattern) }

# What the app and Windows wrote about a fault
function ShowErrors($from) {
  $log = "$env:LOCALAPPDATA\com.erp.native\errors.log"
  if (Test-Path $log) { Message error (Get-Content $log -Raw) }
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 2; StartTime = $from } -ErrorAction Ignore |
    Where-Object { $_.Message -match 'ErpX' } | Select-Object -First 3 | ForEach-Object { Message error $_.Message }
}
