# Waflo integration API

Files changed for the administrative connector, clinic billing currency, scheduling, webhook delivery, and regression coverage.

- `CHANGES.md`
- `DEPLOYMENT.md`
- `README_START_HERE.txt`
- `SECURITY_CHECKLIST.md`
- `server/integration-currency.js`
- `server/integration-currency.test.js`
- `server/integration.test.js`
- `server/migrations/010_integration_api.sql`
- `server/permissions.js`
- `server/permissions.test.js`
- `server/server.js`
- `server/waflo-admin.js`
- `server/waflo-checks.js`
- `server/waflo.js`
- `web/app/(app)/integration/page.tsx`
- `web/components/app-shell.tsx`
- `web/components/appointment-calendar.tsx`
- `web/lib/api.ts`
- `web/lib/auth.tsx`
- `web/lib/demo/permissions.json`
- `web/lib/format.ts`
- `web/lib/print.ts`
- `web/lib/types.ts`

## Phone matching, no-show status, and appointments entered in the EPR

- `server/migrations/013_integration_phone_noshow_sync.sql`
  - `integration_phone` understands national-format numbers (`07983 988172`, `020 7946 0958`) using the clinic's default
    country code, so existing patients are matched from WhatsApp numbers instead of getting a duplicate record. Existing
    patients are re-normalised (the new-lead event is paused for this backfill).
  - A no-show is reported as `no_show` instead of `cancelled`.
  - Appointments entered directly in the EPR now produce an `appointment_synced` event that includes the patient's phone
    (only for patients with a phone). Appointments made through the integration keep `appointment_status_changed`.
- `server/waflo.js`: `GET /appointments/:id` reports `no_show`.
- `server/waflo-checks.js`: contract checks for phone normalisation, `no_show`, and `appointment_synced`.

