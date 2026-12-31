# Runs the tests for the GitHub build and shows why they failed. Arguments go to dotnet test.
dotnet test Erp.Core.Tests @args | Tee-Object -Variable lines
$code = $LASTEXITCODE
# The log needs a sign-in; the messages of a run do not
$text = ($lines | Where-Object { $_ -notmatch '^\s*at (System|Xunit|InvokeStub)' }) -join "`n"
if ($code) {
  $failures = [regex]::Matches($text, '(?ms)^\s+Failed \S.*?(?=^\s+Failed \S|\z)|^[^\n]*error [A-Z]+\d+[^\n]*$')
  foreach ($failure in $failures | Select-Object -First 9) {
    $message = $failure.Value.Trim()
    $message = $message.Substring(0, [Math]::Min(3000, $message.Length))
    Write-Output "::error::$($message.Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A'))"
  }
}
exit $code
