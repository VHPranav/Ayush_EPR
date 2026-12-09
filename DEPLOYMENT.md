# AYUSH EPR — Client deployment guide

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

## Roles
Defined in `server/permissions.js`; run `npm --prefix server test` after changing them, and `npm --prefix server run docs:generate`
to refresh `docs/PERMISSIONS.md`, `docs/API.md` and `docs/DATA_DICTIONARY.md`. Staff and administrator guides are in `docs/`.

## Verification status of this update
The current source changes are checked with isolated PostgreSQL/API regressions, role checks, frontend static checks,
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
