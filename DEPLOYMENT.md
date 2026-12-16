# AYUSH EPR — Client deployment guide

Two ways to host the EPR:
- **Render** (the current live system): sections 8–10. Render builds the app from GitHub.
- **The clinic's own server with Docker Compose**: sections 1–7.

## 1. Install (once)
Docker Desktop / Docker Engine on the server. Copy this folder to it.

## 2. Configure
- Mac/Linux: `deploy/scripts/setup-env.sh` (creates `.env` with random secrets and prints the first admin password).
- Windows: copy `.env.example` to `.env`, replace every `CHANGE_ME` with long random values (`START_AYUSH_EPR.bat` checks this).
- Keep a private copy of `.env`. Losing `PASSWORD_SALT` locks everyone out.

## 3. Start
`docker compose up -d --build` (or `START_AYUSH_EPR.bat`). Open http://localhost:3000, sign in as the admin from `.env`,
then delete `ADMIN_PASSWORD` from `.env`. Create staff under **Administration > Users**.

## 4. HTTPS (required for real patient data)
Point a DNS name at the server, set `DOMAIN=` in `.env`, and start with the overlay:
`docker compose -f docker-compose.yml -f deploy/caddy/docker-compose.https.yml up -d --build`
Certificates are automatic. (Or use your own reverse proxy to 127.0.0.1:3000; keep `TRUST_PROXY` at the number of proxies in front of the API plus the web app.) Open ports 80/443 only.

## 5. Encrypted backups (daily)
Install Node.js 22+ on the backup host. Provision a separate, private key directory, then run:

```sh
node deploy/scripts/backup-crypto.mjs keygen /secure/offline-backup.key
deploy/scripts/backup.sh /secure/offline-backup.key
```

Keep the key in a separate approved vault and rehearse its retrieval. Losing it prevents recovery.
The job briefly stops web/API writers, captures a consistent database + documents snapshot, includes `.env` and migration
history inside the encrypted bundle, and restarts the app. It uses authenticated AES-256-GCM encryption and restrictive
file permissions. Schedule a clinic-approved maintenance window. Configure the scheduler to alert on a nonzero exit code.
Copy `.ayushbak` files to approved encrypted off-server storage; a local copy alone is insufficient. Retention is explicit;
the script does not automatically delete recovery points. The old Windows `.bat` backup is plaintext and is for synthetic
UAT data only; use the encrypted workflow from WSL/Linux or an approved equivalent for live data.

On an isolated recovery host with the matching checkout, Docker stack and provisioned `.env`:

```sh
deploy/scripts/restore-encrypted.sh /recovery/backup.ayushbak /secure/offline-backup.key
```

The script authenticates the backup and validates checksums before stopping writers. It requires the backed-up password
salt, restores the database in one transaction, replaces documents, and restarts the app. On restore failure, writers
stay stopped for investigation. Database and filesystem restoration are not a single atomic operation; rerun the complete
restore after resolving failure. Verify charts, document contents, logins, audit history and migration status before traffic.
Old `restore.sh` supports legacy plaintext archives only; never run it while staff are writing records.

**Verify every backup** (schedule it right after `backup.sh`; alert on a nonzero exit code):

```sh
node deploy/scripts/verify-backup.mjs /backups/ayush_<time>.ayushbak /secure/offline-backup.key --status-file /backups/verify-status.json
```

It authenticates and decrypts the bundle, checks every manifest checksum, the dump format, the documents archive, the
migrations and the password salt. Weekly, add `--restore-test` (Docker): the database is restored into a throwaway
`postgres:16` container with no network, and patients, records, migrations and document files are checked. The live
installation is never touched. This does not replace the full restore rehearsal on a separate host.

## 6. Health and logs
`curl http://localhost:3000/api/health` · `docker compose logs -f server`

**System health** (Administration menu, administrators): errors of the last 24 hours / 7 days (server failures and
errors in staff browsers, kept 90 days in `system_errors`), database and document storage, Waflo delivery queue and the
age of the newest backup. To show the backup age, mount the backup folder read-only into the server container and set
`BACKUP_DIR` to it. The API writes one JSON log line per failed (5xx) or slow request (`SLOW_REQUEST_MS`, default 3000)
with a request id that is also returned in the `X-Request-Id` header; no request bodies or query strings are logged.
The container `/healthz` check now requires database connectivity and readable/writable document storage.

Run from the project root after DNS/HTTPS are configured:

```sh
node deploy/scripts/check-production.mjs https://epr.example.com /path/to/backups
```

This read-only probe checks HTTPS, public health, key response headers, configuration basics and backup freshness. It returns
nonzero on failure for your scheduler/monitor. It does not configure alerts or prove restore success. Configure disk-space,
certificate-expiry, database-failure and off-server backup monitoring in the hosting system and test alert delivery.

## 7. Updating
Take a database and documents backup first, then `git pull` (or copy new files) and `docker compose up -d --build`.
The API applies pending SQL files in `server/migrations/` before accepting requests. Each migration runs in a transaction;
applied filenames and checksums are stored in `schema_migrations`. Startup stops if a migration fails, or an applied file
has been changed or removed. Never edit an applied migration: add a new numbered file. `schema.sql` is the single baseline
for fresh installations; existing installations receive changes through migrations.

The dispensing update adds a batch/quantity ledger. It does not invent stock movements for prescriptions already marked
dispensed. Reconcile existing physical stock before recording new dispensing. Staff must choose the actual batches and
quantities handed over; dispensing, stock deductions, the ledger and the audit event commit together.

New notes are stored once in `clinical_records`. Historical `clinical_notes` entries are preserved; old mirrored duplicates
are not automatically deleted or merged because they have no reliable source-record link.

After restoring an older backup, restart the API (`docker compose restart server`) so pending migrations run before staff resume work.

## 8. Render hosting (current live system)

The live EPR runs on Render, set up from `render.yaml` (a Render Blueprint). It has two parts:

| Render part | What it is |
|---|---|
| Database `ayush-epr-db` | PostgreSQL 16, Frankfurt |
| Web service `ayush-epr-api` | One container built from `Dockerfile.render`. `deploy/render/start.mjs` starts the API (127.0.0.1:4000, private) and the web app (Render's public port 10000) together. The web app passes `/api` to the API. If either stops, the service stops and Render restarts it. |

The public address is the service's custom domain (Render → service → Settings → Custom Domains).
Render's health check calls `/api/health`, which goes through the web app and the API to the database.

**Environment variables** (Render → service → Environment):

| Variable | Value | Note |
|---|---|---|
| `DATABASE_URL` | from the database | Set by the Blueprint |
| `PASSWORD_SALT` | random, generated once | **Never change or regenerate it.** Every password stops working. Keep a private copy with the other secrets. |
| `PORT` / `API_PORT` | 10000 / 4000 | |
| `NODE_ENV` | production | |
| `TRUST_PROXY` | 2 | Render's proxy plus the web app |
| `SESSION_HOURS` | 8 | Sign-in lasts this long |
| `MAX_UPLOAD_MB` | 20 | |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | first administrator | Only for the first sign-in. Delete `ADMIN_PASSWORD` afterwards. |
| `INTEGRATION_ENCRYPTION_KEY` | 32 random bytes, base64 | Needed for the Waflo connector. Keep it with the secrets; changing it breaks the stored connector keys. |

**Plan.** `render.yaml` uses the free plan, which is for demos only. On it the service sleeps after 15 minutes
(the next visit waits about a minute), the database expires after 30 days, and uploaded documents are lost on every
restart or deploy. **Before real patient data is kept**, check in the Render dashboard that:
- the web service is on a paid plan;
- a disk is mounted at `/app/api/storage`;
- the database is on a paid plan with backups.

## 9. Updating the Render system

Render deploys `feature/clinic-requests-2` automatically on every push. If auto-deploy is off: Render → service →
Manual Deploy → Deploy latest commit.

Before pushing:
1. Run the automated checks in [docs/TEST_PLAN.md](docs/TEST_PLAN.md) §1.
2. **A new server file must be copied into the container.** `Dockerfile.render` (and `Dockerfile`) list each
   `server/*.js` file by name. A file missing from the list still builds, but the API stops at start with
   `ERR_MODULE_NOT_FOUND` and the service goes down. Check with:

   ```sh
   for f in $(grep -ho "from '\./[a-z-]*\.js'" $(ls server/*.js | grep -v "test\|gen-docs\|smoke") | sort -u | sed "s/from '\.\///;s/'//"); do
     grep -q "server/$f" Dockerfile.render || echo "missing in Dockerfile.render: $f"
     grep -q "server/$f" Dockerfile || echo "missing in Dockerfile: $f"
   done
   ```

   It prints nothing when both lists are complete.
3. **If the change has a new migration** (`server/migrations/0NN_*.sql`), back up the database first (section 10).

After pushing, watch Render → service → Events / Logs:
- `Applied database migration: 0NN_….sql` for each new migration;
- `AYUSH EPR API listening on port 4000`;
- `Your service is live`.

While the service starts, a line like `Failed to proxy http://127.0.0.1:4000/api/health … ECONNREFUSED` can appear
once: the web app was ready a few seconds before the API. It is harmless if "API listening" and "live" follow.
`[start] api stopped` means the API crashed: read the lines above it.

Then sign in, press Ctrl+Shift+R once to load the new version, and run the smoke test in TEST_PLAN.md §2.

**Rollback.** Render → service → Events → an earlier successful deploy → Rollback. A rollback does not undo a
migration that has run. If the new version changed the database, restore the backup taken before the deploy, or fix
forward with a new commit.

## 10. Backups on Render

`deploy/scripts/backup.sh` (section 5) needs Docker Compose and does not run on Render. Instead:
- **Database:** on a paid database plan, Render keeps daily backups (Render → database → Recovery). Before a deploy with
  a migration, also take a manual export (Render → database → Export, or `pg_dump -Fc` with the database's
  *External Database URL* from an approved, encrypted machine). Store exports encrypted and off Render.
- **Documents:** uploaded files are on the service's disk at `/app/api/storage`. Without a disk they are lost on every
  deploy. Copy them with the database export.
- **Download backup** (System health, Super Administrator): the database (`pg_dump`) and the documents in one
  passphrase-encrypted file, made on the service itself. `Dockerfile.render` installs Alpine's current
  `postgresql-client` for it; it must be the same major version as the database or newer (a newer pg_dump backs up an
  older database; an older one fails with "server version mismatch"). The backup's manifest records the pg_dump version:
  restore it with that PostgreSQL version or newer (verify-backup.mjs shows it under "Made with").
- **Restoring a downloaded backup:** on an approved, encrypted machine, write the passphrase alone to a file and run
  `node deploy/scripts/verify-backup.mjs backup.ayushbak pass.txt`. Then decrypt it
  (`node deploy/scripts/backup-crypto.mjs decrypt backup.ayushbak bundle.tar pass.txt`, `tar -xf bundle.tar`) and restore
  `database.dump` into an empty database with `pg_restore --no-owner --exit-on-error --single-transaction -d <URL>`;
  unpack `documents.tar` into the service's storage disk. The service's PASSWORD_SALT must equal the one in
  `environment.env`, or no one can sign in. On an own server, `restore-encrypted.sh` accepts the same file and pass file.
- Never copy live data to a development or test system.

## 11. Restore drill (every 6 months, and after a major update)

A backup is only proven when it has been restored. Do this on an approved, encrypted computer, never on the live system,
and never copy the restored data anywhere else. It takes about 30 minutes for the current database size.

| # | Who | Step | Done when |
|---|---|---|---|
| 1 | Super Administrator | System health → **Download backup** with a new passphrase; write the passphrase to `pass.txt` on the drill computer | The `.ayushbak` file is on the drill computer |
| 2 | Operator | Install PostgreSQL of the same major version as the live database (or newer) and Node.js 22; check out this repository | `pg_restore --version` works |
| 3 | Operator | `node deploy/scripts/verify-backup.mjs ayush_….ayushbak pass.txt --restore-test-local --pg-bin "<PostgreSQL bin folder>"` (or `--restore-test` with Docker) | It ends with **VERIFIED**: decrypted, checksums, dump, documents, migrations, a real restore into a throwaway database, the patient / record / invoice counts, and a file for every document |
| 4 | Super Administrator | Compare the restored counts with the live system (Dashboard, Reports): patients and documents should match the day of the backup | Counts match |
| 5 | Operator | For a full rehearsal, restore into an empty database and start the app against it with the backed-up PASSWORD_SALT (§10 restore steps); sign in, open two test charts and one document | Sign-in works; the charts and document open |
| 6 | Super Administrator | System health → Backups → **Record a backup or drill** → Restore drill: when, the drill computer, "The restore worked" ticked, a note with the counts and any problem | The drill is in the backup log; Settings shows the date of the last restore drill |
| 7 | Operator | Delete the restored data, the decrypted files and `pass.txt` from the drill computer | Nothing of the backup is left except the encrypted file in approved storage |

If any step fails, the backups cannot be relied on: record the drill with the problem in the note, tell the clinic and
the developer the same day, and fix it before the next update.

## Roles
Defined in `server/permissions.js`; run `npm --prefix server test` after changing them, and `npm --prefix server run docs:generate`
to refresh `docs/PERMISSIONS.md`, `docs/API.md` and `docs/DATA_DICTIONARY.md`. Staff and administrator guides are in `docs/`.

## Verification status of this update
Each change on `feature/clinic-requests-2` is checked with the unit and integration tests (TEST_PLAN.md §1), web type
check and lint, and local browser tests with synthetic patients, then deployed to Render. Clinic acceptance (TEST_PLAN.md
§4) is done by the clinic and is not yet complete.
Earlier note: the source changes were checked with isolated PostgreSQL/API regressions, role checks, frontend static checks,
builds and local browser exercises. The new backup encryption format has round-trip, wrong-key and tamper tests.
Docker is unavailable in the current development environment: the updated Compose stack and new backup/restore scripts
still require a complete target-host rehearsal. Previous container tests recorded for an earlier revision do not certify
this release. Public DNS/certificates, Windows deployment, real printers and clinic workflow acceptance remain unverified.
See `PRODUCTION_READINESS.md` for the release gates and UAT script.

## Notes
- `DOMAIN` must be in `.env` for the HTTPS overlay (compose refuses to start the overlay without it).
- If ports 3000, 80 or 443 are already used on the server, change them in `docker-compose.yml` (or an override file) before starting.
- `restore.sh` needs the stack running (it restores into the running database). Stop staff from using the system while it runs.

## Waflo CRM

Run `npm run install:all` and `npm run dev` locally. The API applies migration 010 on startup. In deployment, expose the EPR through public HTTPS and route `/api/integration/v1` to Express. Keep database and API process ports private. Provide a persistent `INTEGRATION_ENCRYPTION_KEY` in the API environment (32 random bytes encoded as base64). Back it up with the deployment secrets.

In **Waflo integration**, a manager or super admin selects a doctor and saves weekly hours, breaks, leave, timezone and the consultation fee in minor units. Super admins choose the clinic currency before issuing any invoice. EUR is the default. Currency precision comes from the fixed ISO 4217 maintenance table published 2026-09-17. JPY fees are whole yen.

A super admin creates a connector key and copies it into Waflo, generates the webhook secret and copies it into the connector, enters the CRM HTTPS webhook URL and enables delivery. Use **Send test event** with a configured doctor and inspect the delivery log. During rotation, install the replacement key before revoking the old one. Coordinate webhook secret rotation with Waflo. Failed deliveries retry up to eight attempts with exponential delays, then appear as dead in the log. Polling reads the same stored events. Waflo should deduplicate by event_id.
