# Ayush EPR — Security and data protection

How patient data is protected, and what the hosting provider and clinic must provide. See also
[SECURITY_CHECKLIST.md](../SECURITY_CHECKLIST.md) and [PRODUCTION_READINESS.md](../PRODUCTION_READINESS.md).

## Encryption

| Where | How | Responsibility |
|---|---|---|
| In transit (browser ↔ server) | HTTPS only (TLS certificates via Caddy or the hosting proxy); HSTS | Application + hosting |
| Database and document files at rest | **Encrypted disks/volumes at the hosting level** (e.g. LUKS, encrypted cloud volumes / managed database encryption). The application does not encrypt individual columns. | Hosting provider — must be confirmed in writing before live data |
| Backups | AES-256-GCM encrypted bundles (`backup.sh`), key kept separately offline; authenticated on restore and by `verify-backup.mjs` | Application + clinic (key custody) |
| Passwords | Salted hashes; never stored or logged in clear | Application |
| Waflo connector keys | Stored hashed; webhook secret encrypted with `INTEGRATION_ENCRYPTION_KEY` | Application + hosting (secret custody) |

Encryption at rest is a hosting requirement rather than an application feature because the database and the document
storage must both be covered, including temporary files and snapshots; full-volume encryption does that consistently.

## Access control and accountability

- Individual accounts, role-based permissions enforced by the API on every request ([PERMISSIONS.md](PERMISSIONS.md)).
- Sessions expire; sign-in is per location.
- Audit log of reads of patient charts, every change, prints, exports and corrections; the audit log cannot be altered
  through the application, and saved clinical records reject updates and deletes at database level.
- Duplicate patient records are merged only with a reason and a second person's approval; the duplicate is archived, not
  deleted, and the merge (with what moved) is in the audit log. Saved clinical records stay unchanged apart from their
  patient link, which only an approved merge may change.
- Appointment change history records who moved or cancelled an appointment, including online bookings.
- **Patient portal**: access only with a private random link (192-bit token) created by staff for one patient. The token
  is in the part of the address after `#`, so it is not sent to servers in the URL or in referrer headers; only its
  SHA-256 hash is stored. Links expire (1–90 days), can be revoked, and wrong tokens are rate-limited per address.
  The portal is read-only except for contact preferences, never shows notes or red flags, and every view is audited.

## Patient rights (GDPR)

- **Access / portability**: complete export per patient (administrators), logged.
- **Contact and sharing preferences**: recorded per patient (Red flags & privacy).
- **Rectification**: corrections with reason and history (Visits & corrections).
- **Erasure and retention**: medical records are subject to retention law; deletion is a decision for the clinic and its
  legal adviser and is not performed by staff in the EPR.

## Monitoring and incidents

- Errors are logged without request bodies or query strings (System health; server JSON logs).
- The hosting provider must monitor uptime, disk space, certificate expiry and backup jobs, and alert a named person.
- Suspected breach: preserve logs, inform the clinic's data protection lead immediately; notification duties apply
  within 72 hours under GDPR.
