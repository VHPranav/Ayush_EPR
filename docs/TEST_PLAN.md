# Ayush EPR — Test plan

Use only synthetic patients ("Test …") on test servers. Never copy live patient data to a test or development system.

## 1. Automated checks (every change)

| Check | Command | Expected |
|---|---|---|
| Permission and import unit tests | `npm --prefix server test` | all pass |
| API + database integration tests (own throwaway database) | `npm --prefix server run test:integration` | all pass |
| Backup encryption round trip / tamper | `node --test deploy/scripts/backup-crypto.test.mjs` | all pass |
| Web type check | `cd web && npx tsc --noEmit -p .` | no errors |
| Web lint | `cd web && npx eslint .` | no errors or warnings |
| Production build | `cd web && npx next build` | builds |
| Reference docs current | `npm --prefix server run docs:generate` then `git diff docs/` | no unexpected changes |

## 2. Smoke test after each deployment (about 15 minutes)

1. `/api/health` returns ok; System health shows database connected, documents readable, no new errors.
2. Sign in as reception at each location; the location chooser appears for multi-location users.
3. Register a test patient; search for them by name and number.
4. Book an appointment, move it, open **History** — the move shows with your name and reason.
5. Add a red flag; it shows on the patient card and the Dashboard; resolve it with a note.
6. Record a pain score and plan reviews (2/4/12 weeks); the review appears on the Dashboard when due.
7. Write and print a prescription; dispense it from a batch; stock decreases.
8. Create an invoice, take a payment (receipt number), print it; Finance → Daily receipts shows it.
9. At the second location: invoice number uses that location's series; the location price applies.
10. Record a purchase; the batch quantity increases. Reports load for this month.
11. Audit log shows the above actions; System health shows no new errors.

## 3. Role tests (before go-live and after permission changes)

For each role in [PERMISSIONS.md](PERMISSIONS.md), sign in as a test user with only that role and confirm: the menu shows
only permitted pages; a forbidden page or API call is refused (403); the main task of the role works end to end.
`npm --prefix server run smoke` exercises the roles against a running test API.

## 4. Feature acceptance (clinic sign-off)

| Area | Scenario | Pass criteria |
|---|---|---|
| Finance | Part payment, full payment, refund, daily close | Totals match receipts; refund needs Finance role; still owed correct |
| Progress | Scores on each scale, out-of-range value | Out of range refused; charts correct; reviews due/overdue correct |
| Reports | Month with known data | Counts and revenue match the source lists |
| Pharmacy | Purchase, dispensing, expiry, other location's batch | Batches per location; other location's batch refused |
| Locations | Prices and invoice series per location | Correct price and number at each location |
| Safety | Red flag lifecycle, privacy preferences, export | Visible everywhere until resolved; export complete and logged |
| Appointments | Reschedule by staff and by Waflo | History shows both, with who and why |
| Portal | Create link, open on a phone, change preferences, revoke, expired link | Correct data only (no notes/red flags); staff see the change; revoked/expired link refused |
| Monitoring | Force a browser error (test system) | Appears in System health with page and user |
| Backup | Backup, verify, restore test, full restore on another machine | Verify passes; restored charts/documents match |

Record tester, date, result and any defect for each row. Defects are fixed and retested before sign-off.

## 5. Non-functional

- Two staff editing the same patient: the second save is refused or warned, nothing is lost.
- Slow connection: pages show loading states; no duplicate invoices or payments on double click.
- Printing on the clinic's real printers (invoice, prescription, labels, reports).
- Browser support: current Chrome, Edge and Safari; tablet for the intake form.
