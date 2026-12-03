# Run the EyeKart demonstration on Windows

Use PowerShell with Git, Node 22 and Docker Desktop running Linux containers. Use the integration branch from GitHub. The commands create a Docker volume named `eyekart-demo-pgdata` so edits survive a container restart.
After cloning the integration branch, run `./docs/enterprise/Start-EyeKartDemo.ps1` from PowerShell for the automated launch. The steps below also work separately.

```powershell
git clone --branch enterprise/integration https://github.com/ORAM15/EyeKart.git EyeKart
Set-Location EyeKart
docker run --detach --name eyekart-demo-db --restart unless-stopped `
  --publish 127.0.0.1:55432:5432 --env POSTGRES_DB=eyekart_demo `
  --env POSTGRES_PASSWORD=eyekart-local-only `
  --volume eyekart-demo-pgdata:/var/lib/postgresql/data postgres:16
docker exec eyekart-demo-db pg_isready -U postgres -d eyekart_demo
npm.cmd ci --ignore-scripts --prefix server
$env:NODE_ENV = 'development'
$env:EYEKART_MODE = 'demo'
$env:MPESA_ENVIRONMENT = 'DISABLED'
$env:STORAGE_PROVIDER = 'LOCAL'
$env:DB_SSL = 'false'
$env:DB_HOST = '127.0.0.1'
$env:DB_NAME = 'eyekart_demo'
$env:DB_PORT = '55432'
$env:DB_PASSWORD = 'eyekart-local-only'
$env:HOST = '127.0.0.1'
$env:PORT = '3000'
npm.cmd run db:migrate --prefix server
npm.cmd run db:seed --prefix server
npm.cmd start --prefix server
```

Wait for `pg_isready` to report that PostgreSQL accepts connections before running migrations. For a later session, use `docker start eyekart-demo-db` if the container is stopped, set the environment variables again and run `npm.cmd start --prefix server`. Seed is idempotent and preserves administration edits.

Open `http://127.0.0.1:3000/admin`. Use the synthetic credentials in [STATUS.md](STATUS.md). In a second PowerShell window, `Invoke-RestMethod http://127.0.0.1:3000/ready` should report `ready: true` and `mode: demo`.

To run the automated suite, create a separate disposable database and use its test settings. The suite recreates its own EyeKart tables.

```powershell
docker exec eyekart-demo-db createdb -U postgres eyekart_test
$env:TEST_DB_PORT = '55432'
$env:TEST_DB_PASSWORD = 'eyekart-local-only'
npm.cmd test --prefix server
```

The hosted Codex portal requires an authenticated owner session. Use the local instructions if the portal reports 503 even while the in-environment `/ready` probe succeeds.
