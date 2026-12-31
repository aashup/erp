# Starts the API with the demo data on http://127.0.0.1:8000. Only for the GitHub build: it uses the PHP and MySQL of that machine.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$work = "$env:RUNNER_TEMP\erp-server"
New-Item -ItemType Directory $work, "$work\ini" | Out-Null

'pdo_mysql', 'gd', 'intl', 'zip', 'fileinfo', 'sodium' | ForEach-Object { "extension=$_" } | Set-Content "$work\ini\erp.ini"
# The empty part keeps the usual folder
$env:PHP_INI_SCAN_DIR = ";$work\ini"
$settings = @{
  APP_ENV = 'local'; APP_KEY = 'base64:' + [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  DB_CONNECTION = 'mysql'; DB_HOST = '127.0.0.1'; DB_PORT = '3306'; DB_DATABASE = 'erp'; DB_USERNAME = 'root'; DB_PASSWORD = ''
  CACHE_STORE = 'file'; QUEUE_CONNECTION = 'sync'; SESSION_DRIVER = 'array'; TELESCOPE_ENABLED = 'false'
}
foreach ($name in $settings.Keys) { Set-Item "env:$name" $settings[$name] }

mysqld --no-defaults --initialize-insecure "--datadir=$work\data"
# Without redirected output, so that each gets a console of its own: the one of this step closes with it, and what runs in it
Start-Process mysqld '--no-defaults', "--datadir=$work\data", '--bind-address=127.0.0.1', '--port=3306', "--log-error=$work\mysql.log" -WindowStyle Hidden

Push-Location "$PSScriptRoot\..\..\api"
composer install --no-interaction --prefer-dist --no-progress
for ($try = 1; ; $try++) {
  try { mysql --no-defaults -h 127.0.0.1 -u root -e 'CREATE DATABASE erp'; break }
  catch { if ($try -eq 30) { Get-Content "$work\mysql.log" -Tail 20; throw }; Start-Sleep 1 }
}
php artisan migrate --seed --force
Start-Process php 'artisan', 'serve', '--host=127.0.0.1', '--port=8000', '--no-reload' -WindowStyle Hidden
Pop-Location
Invoke-WebRequest http://127.0.0.1:8000/up -MaximumRetryCount 20 -RetryIntervalSec 1 | Select-Object StatusCode
