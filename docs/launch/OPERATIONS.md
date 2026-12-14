# Spexlens controlled prelaunch

**Stop before each unapproved production change.** This runbook supersedes the earlier GO 07 deployment instructions. Domain availability authorizes neither transactions nor indexing. Do not merge, change provider settings, run production migrations, import, provision, deploy or alter DNS without explicit approval covering that action. No additional purchase, registrar transfer, nameserver change or new Render service is required.

## 1. Record the starting point

- In Render open the existing **eyekart-web** web service. Confirm the actual service URL, plan, region, connected repository, branch, deployment SHA, environment keys, manual deployment setting and Blueprint auto-sync state. Save the working configuration securely, including a way to restore secret values. A settings or environment save can itself trigger deployment. Disable automatic deployment and Blueprint auto-sync before any approved merge.
- In Neon identify the exact project, branch, database, Postgres major version, storage and restore window. In Hostinger hPanel open **Domains → spexlens.com → DNS / Nameservers → DNS records**. Verify that these nameservers actually serve the domain. Export or capture the current zone, including TTLs and forwarding rules. If DNS is hosted elsewhere, change only the authoritative zone.
- Rehearse against an isolated database. Use only approved catalog data and no real patient data in tests. Never promote a demo database. Confirm the migration history agrees with the candidate and review any existing data, especially users, grants, scheduled jobs and pricing. A clean production database must receive no demo seed.

## 2. Back up, restore and migrate

Use a private operator machine with matching PostgreSQL client tools, Node 22 and the approved checkout. Use direct, unpooled Neon endpoints with verified TLS for administrative work. Configure libpq service entries named `spexlens_source` and `spexlens_restore` with `sslmode=verify-full` and trusted CA roots, and use restricted password files. The restore target must be an **empty, separate, private** database. Protect dumps like production, encrypt at rest, and never commit them. Stop writers during the final snapshot and migration window.

```bash
set -eu
umask 077
backup="$(mktemp -d)/before-launch.dump"
pg_dump --dbname='service=spexlens_source' --format=custom --no-owner --no-acl --file="$backup"
pg_restore --list "$backup" >/dev/null
pg_restore --dbname='service=spexlens_restore' --no-owner --no-acl --single-transaction --exit-on-error "$backup"
```

Confirm source and restored row counts, totals and grants. Retain the verified dump in secure storage and record the restore point. Stop on any mismatch. No paid branch is required. If no safe restore target exists, pause before production changes.

From the repository root load the production-like settings from section 4 privately, initially with DATABASE_URL pointing to the **restore** target. Check migration SQL for pricing changes, especially lens prices, and obtain approval for actual rates. Run the following on the isolated restore first. Repeat only the migration and checks against the verified production target after approval.

```bash
npm ci --prefix server --omit=dev --ignore-scripts
node server/src/db/schema.js
```

Compare `SELECT * FROM eyekart_schema_migrations ORDER BY version;` with the candidate. Confirm `SELECT count(*) FROM eyekart_demo_dataset;` is zero. Check the migrated users, products, order totals and reservations. Stop on checksum drift. Never reset the ledger, run db:seed, set --seed or put migration commands in Render build/start.

## 3. Administrator and catalog

Reuse an existing trusted ADMIN with enrolled MFA when available. For first setup only, confirm the operator's identity and business mailbox out of band. Never elevate an existing customer record. Run from a private, unrecorded Bash terminal with the production settings above. Use a new unique password from a password manager. The script refuses an existing admin or duplicate email and uses the application's own password hash. Keep provisioning separate from the public web process.

```bash
(
  set -eu
  set +x
  read -rp 'Verified operator email: ' OWNER_EMAIL
  read -rp 'Operator full name: ' OWNER_NAME
  read -rsp 'Unique password (20–128 characters): ' PW
  echo
  printf '%s' "$PW" | OWNER_EMAIL="$OWNER_EMAIL" OWNER_NAME="$OWNER_NAME" node -e '
    const {withTransaction,closePool}=require("./server/src/db/pool");
    const {hashPassword}=require("./server/src/services/authService");
    const email=process.env.OWNER_EMAIL.trim().toLowerCase();
    const name=process.env.OWNER_NAME.trim();
    const password=require("node:fs").readFileSync(0,"utf8");
    (async()=>{
      if(process.env.NODE_ENV!=="production" || process.env.EYEKART_MODE!=="live" ||
         !/^[a-f0-9]{64}$/i.test(process.env.STAFF_MFA_KEY||"") ||
         !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name ||
         password.length<20 || password.length>128) throw Error();
      const hash=await hashPassword(password);
      await withTransaction(async db=>{
        await db.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
        if((await db.query("SELECT 1 FROM users WHERE role=$1 OR lower(email)=$2",["ADMIN",email])).rowCount) throw Error();
        await db.query("INSERT INTO users(email,full_name,password_hash,role) VALUES($1,$2,$3,$4)",[email,name,hash,"ADMIN"]);
      });
    })().catch(()=>{console.error("Bootstrap failed. Inspect target and existing admins.");process.exitCode=1}).finally(closePool)'
  unset PW
  node server/scripts/provision-staff-mfa.js "$OWNER_EMAIL"
)
```

Save the enrollment URI directly into the operator's authenticator. Store single-use recovery codes offline, apart from the password. If enrollment failed after account creation, rerun just the MFA CLI for that operator. Do not replace an existing factor without approval. Test /admin login with a current TOTP and verify logout invalidates access. Keep STAFF_MFA_KEY stable across deploys and restores.

Review owner-approved product descriptions, imagery rights, lens rates, SKU mappings, actual available stock and prices before exposure. Prefer individual admin changes for existing records. The catalog-only importer can overwrite prices and reactivate archived SKUs. It takes a trusted, reviewed .json array of catalog products, never arbitrary uploaded code. Leave CATALOG_IMPORT_CONFIRMED unset. Use a private snapshot and compare the plan with existing records before separately authorizing the write.

```bash
node server/src/db/seedCatalog.js --dry-run --source "$APPROVED_SOURCE"
# After explicit approval of the exact same source and target only
node server/src/db/seedCatalog.js --confirm-live --source "$APPROVED_SOURCE"
```

Verify inventory in /admin. Public /api/products must remain blocked during prelaunch. Do not fill an empty catalog with fixtures for readiness.

## 4. Render service

Use [render.yaml](../../render.yaml) as a reference for the **existing** service. Repository root, Node 22, build `cd server && npm ci --omit=dev --ignore-scripts`, start `node server/src/server.js`, readiness path `/ready`. Use the committed frontend bundles from the CI-verified SHA. No pre-deploy script. Select **Manual Deploy → Deploy a specific commit** only for an explicitly approved revision.

- Use all fixed values in the blueprint, especially production, live, PRELAUNCH=true, DB_SSL=true, TRUST_PROXY=1, clinical intake off, storage disabled, M-Pesa disabled and Google disabled. Remove demo overrides, permissive TLS flags and development mailbox settings. Do not schedule notification jobs, expose test providers or load real integration keys.
- Supply the pooled Neon DATABASE_URL via Render secrets. Maintain distinct, securely backed up SESSION_SECRET, COOKIE_SECRET and STAFF_MFA_KEY. For missing values only, generate each independently with `openssl rand -hex 32` in private. Never regenerate existing keys during a routine deploy.
- Set CORS_ORIGIN initially to `https://eyekart-web.onrender.com,https://spexlens.com` after verifying the Render hostname. No trailing slashes, wildcard or localhost. The app also includes RENDER_EXTERNAL_URL when supplied. Keep PUBLIC_DOMAIN_CONNECTED=false until HTTPS is verified.
- Before DNS changes verify /health and /ready return 200, /robots.txt disallows crawling, site responses include noindex, private endpoints refuse anonymous requests and prelaunch restrictions survive a page refresh. Confirm authenticated browser cookies are host-only, Secure, HttpOnly and SameSite=Lax. Attempt a foreign-origin cookie write in isolation and require rejection. Free services may sleep and delay the first request. Local files are ephemeral. Do not promise continuous worker operation on a sleeping instance.

## 5. Root domain and www

In Render **Settings → Custom Domains** add **spexlens.com first**. Render automatically adds www with a redirect to the apex. Confirm both names and check the exact target shown by Render. If Render asks for an ownership TXT token, use only its displayed name and value. At Hostinger update just the conflicting web records for these two names.

| Type | Name | Points to | TTL seconds |
| --- | --- | --- | --- |
| A | @ | 216.24.57.1 | 300 |
| CNAME | www | eyekart-web.onrender.com | 300 |

Use the minimum supported TTL if 300 is unavailable. If the existing Render hostname differs, use the service's actual hostname for www. Replace obsolete parking/forwarding and conflicting A, AAAA or alias records only at these names. Render uses IPv4. Preserve MX, TXT, DKIM, SPF, DMARC, unrelated subdomains and nameservers. If a non-web record conflicts with www CNAME, stop for review. If restrictive CAA exists, ensure issuance is permitted for letsencrypt.org and pki.goog without deleting unrelated policy.

In Render verify both names and wait for certificates. Confirm from outside the provider network, without disabling TLS verification.

```bash
dig +short spexlens.com A
dig +short www.spexlens.com CNAME
curl -fsS https://spexlens.com/ready
curl -fsSI https://spexlens.com/
curl -fsSIL http://www.spexlens.com/
curl -fsSIL https://www.spexlens.com/
curl -fsS https://spexlens.com/robots.txt
```

Require valid certificates on both names, final 200 on the HTTPS apex, preserved paths, no redirect loops and indexing still off. After approval set PUBLIC_DOMAIN_CONNECTED=true, PUBLIC_SITE_ORIGIN=https://spexlens.com and CORS_ORIGIN=https://spexlens.com. Clear stale PUBLIC_WEBSITE_URL overrides. Verify the same browser checks again on the apex. Users must sign in afresh on the new host. Keep PRELAUNCH=true. The optional [Google authorization](../google/LAUNCH.md) uses `https://spexlens.com/api/admin/google/oauth/callback` only after separate approval.

## 6. Rollback

On a failed readiness check, surprise writes, broken permissions or checkout exposure, stop cutover. Keep workers disabled and suspend writes. With rollback approval restore the exact prior working Render SHA and its environment only if compatible with the migrated schema and safe on the public host. Otherwise withdraw the domain from the candidate and restore the saved DNS records with their old TTLs. Do not remove the current TLS mapping until caches have expired. For database recovery restore into a fresh private target, reconcile all writes since the snapshot, verify counts and grant least-privilege access before repointing the service. Preserve the original database. Repeat readiness, TLS, authentication and noindex checks. Record timestamps and SHAs without secrets.

Provider references: [Render DNS](https://render.com/docs/configure-other-dns), [custom domains and certificates](https://render.com/docs/custom-domains), [blueprints](https://render.com/docs/blueprint-spec).
