$ErrorActionPreference = 'Stop'
$container = 'eyekart-demo-db'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $repo

function Invoke-DemoCommand {
    param([string]$Name, [string[]]$Arguments)
    & $Name @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Name exited with $LASTEXITCODE" }
}

$existing = & docker container ls -a --filter "name=^/${container}$" --format '{{.Names}}'
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop before launching the demo.' }
if (!$existing) {
    Invoke-DemoCommand docker @('run','--detach','--name',$container,'--restart','unless-stopped',
        '--publish','127.0.0.1:55432:5432','--env','POSTGRES_DB=eyekart_demo',
        '--env','POSTGRES_PASSWORD=eyekart-local-only','--volume',
        'eyekart-demo-pgdata:/var/lib/postgresql/data','postgres:16')
} else {
    Invoke-DemoCommand docker @('start',$container)
}

for ($tries = 0; $tries -lt 30; $tries++) {
    & docker exec $container pg_isready -q -U postgres -d eyekart_demo
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 1
}
if ($tries -eq 30) { throw 'The demo PostgreSQL instance did not become ready.' }

$env:NODE_ENV = 'development'
$env:EYEKART_MODE = 'demo'
$env:MPESA_ENVIRONMENT = 'DISABLED'
$env:STORAGE_PROVIDER = 'LOCAL'
$env:DB_SSL = 'false'
$env:DB_HOST = '127.0.0.1'
$env:DB_NAME = 'eyekart_demo'
$env:DB_USER = 'postgres'
$env:DB_PORT = '55432'
$env:DB_PASSWORD = 'eyekart-local-only'
$env:HOST = '127.0.0.1'
$env:PORT = '3000'

Invoke-DemoCommand npm.cmd @('ci','--ignore-scripts','--prefix','server')
Invoke-DemoCommand npm.cmd @('run','db:migrate')
Invoke-DemoCommand npm.cmd @('run','db:seed')
Write-Host 'EyeKart demo admin: http://127.0.0.1:3000/admin'
Invoke-DemoCommand npm.cmd @('start')
