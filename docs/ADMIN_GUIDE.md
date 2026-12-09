# Ayush EPR — Administrator guide

For the clinic's EPR administrator (Super Administrator role). Installation, HTTPS and backups are in
[DEPLOYMENT.md](../DEPLOYMENT.md); who may do what is in [PERMISSIONS.md](PERMISSIONS.md).

## Users and roles

**Administration → Users**
- Create one account per person; never shared accounts. Give the roles they need (a person may have several).
- Choose the locations each user works at. Super Administrators may use every location.
- Deactivate leavers on their last day (their history stays). Reset a password from the user's row.
- Roles: Super Administrator, Medical Director (oversight, read-only clinical), Doctor / Ayurveda Physician / Modern
  Medical Consultant, Nurse, Panchakarma / Yoga Therapist, Physiotherapist, Dietitian, Pharmacist, Reception, Finance,
  Manager, Auditor. The full matrix is generated from the code in PERMISSIONS.md.

## Locations

**Administration → Locations**: add a clinic (name, code, address, country). **Invoice series** sets that location's
invoice prefix (e.g. `PR-LDN`); the main location uses `PR`. Closing a location stops sign-in there; its records stay.

Per-location settings:
- **Prices**: Treatment Master → a treatment → "Price at <location>" when it differs from the standard rate.
- **Invoice details** (seller, bank, footer): Billing → Invoice settings → "Only <location>" to give a location its own
  details, or "All locations" for the shared ones.
- **Stock** is held per location; purchases and dispensing use the signed-in location.

## Catalogue and clinical settings

- **Treatment Master**: treatments, prices, and the **assessment scales** used on Progress (name, range, unit, whether
  higher is better). Retire a scale instead of deleting it. **Review weeks** sets the standard review schedule (e.g. 2, 4, 12).
- **Retreats & programmes**, **Herbal products**, exam templates and prescription settings.

## Monitoring — Administration → System health

- **Errors · 24 hours**: server failures and errors in staff browsers, with page, user and time. **Details** shows the
  technical message and request id — send it to the developer with the time. Errors are kept 90 days.
- **Database / Documents**: connected, size; document storage readable.
- **Last backup**: age of the newest encrypted backup (set `BACKUP_DIR` on the server). Amber after 26 hours.
- **Waflo deliveries**: events waiting for the CRM; "failed" ones need attention in Waflo integration.
- External monitoring (the server down entirely) must be done outside the EPR: see DEPLOYMENT.md §6.

Server logs: one JSON line per failed (5xx) or slow (> 3 s, `SLOW_REQUEST_MS`) request, with request id, path, status
and time. No patient details or query strings are logged.

## Backups

Daily encrypted backup (`deploy/scripts/backup.sh`), copied off the server, and checked after every run:

```sh
node deploy/scripts/verify-backup.mjs /backups/ayush_….ayushbak /secure/offline-backup.key --status-file /backups/verify-status.json
```

Weekly (or after each update) add `--restore-test`: it restores the database into a throwaway container and checks
patients, records, migrations and document files, without touching the live system. Alert on a nonzero exit code.
Rehearse a full restore on a separate machine at least twice a year (DEPLOYMENT.md §5).

## Audit and privacy

- **Administration → Audit**: who opened or changed which record, printed what, exported what. Auditors can read it.
- **Subject access request**: open the patient → Red flags & privacy → Download all data. Send uploaded documents
  separately. The export is logged.
- Patient privacy preferences are on the same page. Deletion of a patient record is a legal decision; it is not done in the EPR.
- **Duplicate patients**: reception and doctors ask for a merge; the medical director or a manager approves it, and the
  approver must be a different person from the one who asked. The duplicate is archived with a link to the kept record;
  nothing is deleted. Audit entries: REQUEST_PATIENT_MERGE, MERGE_PATIENT (on the kept record, with the list of what moved),
  MERGED_INTO_OTHER_RECORD (on the duplicate), REJECT_PATIENT_MERGE, CANCEL_PATIENT_MERGE. Nothing new can be added to a
  merged duplicate, including by the online booking sync (Waflo bookings for the old record go to the kept one).

## Updates

Back up first, then update (DEPLOYMENT.md §7). Database changes are applied automatically on start. After an update,
check System health, sign in as a test user of each main role and run the smoke steps in [TEST_PLAN.md](TEST_PLAN.md).

## Reference documents

`npm --prefix server run docs:generate` regenerates PERMISSIONS.md, API.md and DATA_DICTIONARY.md (the dictionary
needs `DATABASE_URL` of a test database — never the live one).
