# Ayush EPR — Administrator guide

For the clinic's EPR administrator (Super Administrator role). Installation, updates and backups are in
[DEPLOYMENT.md](../DEPLOYMENT.md); who may do what is in [PERMISSIONS.md](PERMISSIONS.md).

Menu names below are from the left sidebar. Settings and who may change them:

| Setting | Where | Who may change it |
|---|---|---|
| Users, roles, locations, departments of staff | Administration → Users | Super Administrator |
| Locations, departments, records from other locations | Administration → Locations & departments | Super Administrator |
| Prescription letterhead and doctor line | Clinical → Prescription → Prescription settings | Super Administrator |
| Invoice details per location | Front desk → Billing → Invoice settings | Super Administrator |
| Treatments, categories, prices, scales | Pharmacy & catalogue → Treatment Master | Super Administrator and doctors |
| Document, discharge and letter templates | Clinical → Doctor (or Documents) → Clinical documents | Super Administrator and doctors |
| KPI targets and meaningful change | Front desk → Reports → KPI targets | Super Administrator, Manager, Medical Director |
| Online booking hours, Waflo connector | Administration → Waflo integration | Super Administrator, Manager |

## Settings — Administration → Settings

One page lists the clinic's configuration, grouped: **Clinic and documents** (letterhead and prescription text,
invoice seller and bank details, document and letter templates), **Clinical** (review schedule, assessment scales, KPI
targets), **Services and prices** (treatments, rooms, programmes, medicines, herbal products), **Locations and people**
(locations, departments, cross-location access, users) and **Integration and system** (timezone, Waflo, system health,
audit). Each row shows the current value in short, when and by whom it was last changed (for settings that keep this),
the page where it is changed, and **Open** to go there. Rows marked **Check** need attention, for example a timezone
other than Europe/Podgorica or a default country code other than +382. Each user sees only the settings they may change.
**Edit here** changes a setting without leaving the page (and without opening a patient): the letterhead and
prescription text, the invoice seller details, the review schedule and assessment scales open under their row; the
document and letter templates open over the page. The other settings are changed on their own pages through **Open**.
**Print configuration** prints every setting on the page (grouped, with its current value, where it is changed and
when it was last changed, and any **Check** warning) for the clinic's records or a handover; **Export CSV** downloads
the same list. Print one after changing the clinic's setup and keep it with the clinic's records. The print lists only
the settings of the user who prints it, so print it as a Super Administrator.

## Users and roles

**Administration → Users**
- Create one account per person; never shared accounts. Give the roles they need (a person may have several).
- Choose the locations each user works at. Super Administrators may use every location.
- Deactivate leavers on their last day (their history stays). Reset a password from the user's row.
- Give each user their **departments** too; the location overview lists staff with them.
- The header under a user's name shows only "Super Administrator" for Super Administrators (hover for all their roles).
- Only users with a role that may record treatment sessions (therapists, see PERMISSIONS.md) and who work at the
  location can be chosen as the therapist of a session there.
- Roles: Super Administrator, Medical Director (oversight, read-only clinical), Doctor / Ayurveda Physician / Modern
  Medical Consultant, Nurse, Panchakarma / Yoga Therapist, Physiotherapist, Dietitian, Pharmacist, Reception, Finance,
  Manager, Auditor. The full matrix is generated from the code in PERMISSIONS.md.

## Locations

**Administration → Locations & departments**: add a clinic (name, code, address, country). **Invoice series** sets that location's
invoice prefix (e.g. `PR-LDN`); the main location uses `PR`. Closing a location stops sign-in there; its records stay.

Per-location settings:
- **Prices**: Treatment Master → a treatment → "Price at <location>" when it differs from the standard rate.
- **Invoice details** (seller, bank, footer): Billing → Invoice settings → "Only <location>" to give a location its own
  details, or "All locations" for the shared ones.
- **Stock** is held per location; purchases and dispensing use the signed-in location.
- **Services offered**: Treatment Master → a treatment → offered at each location. A service not offered at a location
  is not listed in prescriptions, programmes or sessions there.

**View** on a location opens its overview: staff (with roles and departments), rooms, and each service with the clinic
rate, the location price and whether it is offered. It only shows; change staff on the Users page and services and
prices in Treatment Master.

**Departments** (same page): add, rename, close or reopen. They are the same at every location. Put staff in them on
the Users page; give rooms and services a department in Treatment Master.

**Records from other locations** (same page). Patient records are shared by all locations. This setting decides what
happens when someone opens a patient registered at another location, unless the patient has an appointment or session
at the user's own location:

| Choice | What happens |
|---|---|
| Open (default) | The record opens. The Audit log marks it "Patient at <location>". |
| Ask for a reason | The user picks a reason (continuing care, emergency, administration, other + note). It is kept in the Audit log and lasts 12 hours for that user and patient. |
| Super Administrator and Medical Director only | Everyone else is refused; the refusal is in the Audit log. |

A patient at the user's own location always opens. Changing the setting is in the Audit log.

## Catalogue and clinical settings

- **Treatment Master**: treatments, prices, and the **assessment scales** used on Progress (name, range, unit, whether
  higher is better). Retire a scale instead of deleting it. **Review weeks** sets the standard review schedule (e.g. 2, 4, 12).
- **Treatment categories.** Give every therapy one of these categories, spelled exactly:
  **Panchakarma**, **Yoga** or **Physiotherapy**. The Treatment plan page suggests therapies by category; sessions get
  their type (and the yoga or physio fields) from it; Reports count sessions by it. Other categories (e.g.
  Consultation) are fine for other services. Remove "TEST …" therapies once the real ones are in.
- **Medicines** (Pharmacy & catalogue): run **Import from stock and herbal products** once, then complete each
  medicine's formulation, strength and ingredients, merge look-alikes (archive the extra one) and remove "Test …"
  medicines. Doctors and pharmacists can change the list.
- **Retreats & programmes**, **Herbal products**, exam templates.
- **Rooms** (Treatment Master → Rooms, per location): add every consultation room and treatment room. Rooms are used
  for therapy sessions (Room schedule) and, optionally, for appointments; one room never holds two bookings at the same
  time. Close a room instead of deleting it. Room and session times are compared in the clinic's time zone, the one set
  for online booking (Administration → Integration), so keep that set to the clinic's zone (e.g. Europe/Podgorica).
- **Prescription settings** (Clinical → Prescription, Super Administrator): the letterhead lines and doctor line, in
  English and Montenegrin. Prescriptions, clinical documents, discharge summaries and letters all print with it.

## Templates

Clinical → Doctor (or Documents) → **Clinical documents**:
- **Edit templates**: title, opening and closing of the Consultation report, Treatment plan and **Discharge summary**,
  in English and Crnogorski.
- **Letter templates**: Referral letter, Medical certificate, Sick leave / fitness for work and To whom it may concern
  to start with. Add, change or remove templates. Words in braces are filled in from the record when a letter is
  written: {patient_name}, {dob}, {uhid}, {sex}, {date}, {doctor}, {diagnosis}, {recipient}. Removing a template does
  not remove letters already written.

The Montenegrin texts supplied with the EPR are a starting point; have them checked by the clinic.
Template changes are in the Audit log.

## Reports and KPI targets

**Reports** (Super Administrator, Manager, Finance, Medical Director) shows clinician and therapist utilisation, room
use, programme completion, an outcome summary and, for users with more than one location, all locations side by side.

**Reports → KPI targets** (Super Administrator, Manager, Medical Director):
- Switch each KPI on or off and set its target (attendance, no-show rate, utilisation, programme completion,
  patients improved, new patients, money received). The KPI tiles at the top of Reports show each one as Met or Not met.
- **Meaningful change** per outcome scale: how many points a score must move to count as improved (e.g. Pain 2).
  Blank counts any change.
The targets supplied with the EPR are examples; set the clinic's own.

## Monitoring — Administration → System health

- **Errors · 24 hours**: server failures and errors in staff browsers, with page, user and time. **Details** shows the
  technical message and request id — send it to the developer with the time. Errors are kept 90 days.
- **Database / Documents**: connected, size; document storage readable.
- **Last backup**: on an own server with `BACKUP_DIR` set, the newest encrypted backup file there (amber after 26 hours).
  Otherwise (Render) the newest entry in the **Backups** log below, amber when older than the backup policy.
- **Backups**: the backup log. Every **Download backup** is added on its own. Use **Record a backup or drill** for
  backups made elsewhere: a Render database backup you checked (Render → database → Recovery), a manual database
  export, a server backup (backup.sh), or a **restore drill** (a backup restored on a test machine to prove it works;
  it does not count as a backup). Give when, where the backup is kept (or where it was restored) and whether it was
  checked. **A backup is overdue after N days** (default 7, 1–90) sets when Last backup turns amber on System health
  and the Dashboard, and when Settings marks Backups with Check.
- **Waflo deliveries**: events waiting for the CRM; "failed" ones need attention in Waflo integration.
- External monitoring (the server down entirely) must be done outside the EPR: see DEPLOYMENT.md §6.

Server logs: one JSON line per failed (5xx) or slow (> 3 s, `SLOW_REQUEST_MS`) request, with request id, path, status
and time. No patient details or query strings are logged.

## Backups

**Live system on Render:** see DEPLOYMENT.md §10 (Render database backups, an export before each deploy with a
migration, and the documents disk). The rest of this section is for an own-server installation.

**Download backup (System health, Super Administrators):** makes a backup of the whole database and all uploaded
documents on the server and downloads it as one encrypted file (`ayush_….ayushbak`). Type a passphrase of 12 or more
characters twice; the file is encrypted with it (AES-256-GCM) and the passphrase is not stored anywhere, so without it
no one can open the backup. Keep the passphrase apart from the file (for example in the clinic's password safe) and
store the file on an encrypted drive or approved storage, never on a shared computer. It can take a minute for a large
database; one backup is made at a time. Each download is in the audit log (BACKUP_DOWNLOAD). Take one before every
update with a database change and at least weekly.

Check a downloaded backup on any computer with Node.js, without touching the live system: put the passphrase alone in
a text file (`pass.txt`) and run `node deploy/scripts/verify-backup.mjs ayush_….ayushbak pass.txt` (it must end with
VERIFIED). Add `--restore-test-local --pg-bin "<PostgreSQL bin folder>"` to also restore it into a throwaway database
on that computer (PostgreSQL of the live database's version or newer, no Docker needed). Delete `pass.txt` afterwards.
Restore is in DEPLOYMENT.md §10. Do a **restore drill** every 6 months and after a major update (DEPLOYMENT.md §11) and
record it under System health → Backups.

Daily encrypted backup (`deploy/scripts/backup.sh`), copied off the server, and checked after every run:

```sh
node deploy/scripts/verify-backup.mjs /backups/ayush_….ayushbak /secure/offline-backup.key --status-file /backups/verify-status.json
```

Weekly (or after each update) add `--restore-test`: it restores the database into a throwaway container and checks
patients, records, migrations and document files, without touching the live system. Alert on a nonzero exit code.
Rehearse a full restore on a separate machine at least twice a year (DEPLOYMENT.md §5).

## Audit and privacy

- **Administration → Audit**: who opened or changed which record, printed what, exported what, and from which
  location. **Only records opened from another location** lists those openings (with the reason, when one was asked).
  Export CSV for a period. Auditors can read it.
- **Subject access request**: open the patient → Red flags & privacy → Download all data. Send uploaded documents
  separately. The export is logged.
- Patient privacy preferences are on the same page. Deletion of a patient record is a legal decision; it is not done in the EPR.
- **Duplicate patients**: reception and doctors ask for a merge; the medical director or a manager approves it, and the
  approver must be a different person from the one who asked. The duplicate is archived with a link to the kept record;
  nothing is deleted. Audit entries: REQUEST_PATIENT_MERGE, MERGE_PATIENT (on the kept record, with the list of what moved),
  MERGED_INTO_OTHER_RECORD (on the duplicate), REJECT_PATIENT_MERGE, CANCEL_PATIENT_MERGE. Nothing new can be added to a
  merged duplicate, including by the online booking sync (Waflo bookings for the old record go to the kept one).

## Updates

Back up first, then update (Render: DEPLOYMENT.md §9; own server: §7). Database changes are applied automatically on start. After an update,
check System health, sign in as a test user of each main role and run the smoke steps in [TEST_PLAN.md](TEST_PLAN.md).

## Reference documents

`npm --prefix server run docs:generate` regenerates PERMISSIONS.md, API.md and DATA_DICTIONARY.md (the dictionary
needs `DATABASE_URL` of a test database — never the live one).
