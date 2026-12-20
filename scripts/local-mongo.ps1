$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$folder = (New-Item -ItemType Directory -Force (Join-Path $project '.local/mongo')).FullName
$log = Join-Path $folder 'mongo.log'
$mongo = Get-Command mongod -ErrorAction Stop
$open = Get-NetTCPConnection -LocalPort 27018 -State Listen -ErrorAction SilentlyContinue
if (-not $open) {
    Start-Process $mongo.Source -WindowStyle Hidden -ArgumentList @('--dbpath', ('"' + $folder + '"'), '--port','27018','--replSet','rs0','--bind_ip','127.0.0.1','--logpath',('"' + $log + '"'))
}
Push-Location $project
try { node scripts/init-replica.mjs } finally { Pop-Location }
