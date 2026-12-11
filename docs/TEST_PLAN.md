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
4. Book an appointment, move it, open **History** — the move shows with your name and reason. In **Waiting room**,
   check the patient in, call them in and complete the visit.
5. Add a red flag; it shows on the patient card and the Dashboard; resolve it with a note.
6. Record a pain score and plan reviews (2/4/12 weeks); the review appears on the Dashboard when due.
7. Order medicines with a purchase order and receive it in Purchases; stock increases. Write and print a prescription; validate it in Dispensing, then dispense it from a batch; stock decreases. Write off
   one unit as damaged; it shows under Pharmacy → Adjustments.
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
| Clinician utilisation | Reports, this month: compare one doctor's row with Appointments (filtered by that doctor) and their records; give the doctor weekly hours in Online booking and reload; Print | Appointments, attended, no-show and cancelled match; records and prescriptions match; available hours follow the weekly hours when set; the print includes the table |
| Therapist sessions by type | Reports, a period with yoga and physio sessions by one therapist | Under Done: the count per type; "Pain 8 → 5 (1 session)" for physio sessions with both pain scores; same in the print |
| Programme completion | Reports, a period with programmes: one completed, one stopped, one active | One row per programme; completion 50% for 1 completed + 1 stopped; the rows add up to the Programme sales pills; sessions and attendance match the patients' Treatments pages; same in the print |
| Pharmacy | Purchase, dispensing, expiry, other location's batch | Batches per location; other location's batch refused |
| Financial reports | Financial summary for a period with several services; Money owed with invoices of different ages, part paid, fully paid and void | Income by service matches the invoice lines of the period; each open invoice in the right age group with the right amount still owed; paid and void invoices not listed; totals match; print works |
| Deposits and refund approval | Take a deposit, pay an invoice from it, ask for a refund and a deposit return, approve as the same person and as a second person, reject, withdraw | DEP/DR/RF numbers; same person cannot approve; reject needs a reason; deposit cannot go below zero; daily and summary totals count deposit money once |
| Purchase orders | Order from a supplier (with low-stock lines), print, receive in two deliveries, receive more than ordered, wrong supplier, close and cancel | Numbers PO n/year; order partly received then received; over-receipt and wrong supplier refused; stock and purchase history correct; close/cancel need a reason |
| Pharmacist review | Dispense without validating; query with a note; validate; dispense | Dispensing refused until validated; query note shows; both steps in the audit log |
| Stock adjustments | Write-off (expired, damaged), add (found), count correction without note, remove more than on hand, edit quantity | Reason direction enforced; note required for correction/other; never below zero; edit recorded as batch edit; ledger shows user and before/after |
| Programme review | Running programme: continue; modify (stop, replace, add past the end); stop; review by a therapist | Only sessions from today change; end date extends; stopped programme cancels the rest and cannot be cancelled or reviewed again; therapist refused; each review in the audit log |
| Doctor assessment | Fill Differential diagnosis, Koshta, Ojas, Nidra, Dhatu, Srotas and the eight Ashtavidha boxes; open an older assessment | All show in the Patient record; older free-text Ashtavidha still shown |
| Clinical documents | Test patient with an assessment, allergy and prescription: preview and save each of the three documents in English and Montenegrin; patient without any assessment; edit a template; therapist | PDFs on the letterhead with the patient's own data and correct Montenegrin letters; saved one appears in Documents (REPORT) and opens; no assessment gives a clear message; edited title used on the next document; therapist can preview only; creation in the audit log |
| Locations | Prices and invoice series per location | Correct price and number at each location |
| Departments | Add, rename, close and reopen a department; put a test user, a room and a service in it; mark a service not offered in London; a doctor who works only in London | Duplicate name refused; counts correct; closed department cannot be chosen; service hidden from London invoice and prescription lists but still in Montenegro; London doctor only on the London calendar; changes in the audit log |
| Safety | Red flag lifecycle, privacy preferences, export | Visible everywhere until resolved; export complete and logged |
| Appointments | Reschedule by staff and by Waflo | History shows both, with who and why |
| New patient from calendar | "Book an appointment", then "New patient" in the booking window (also when a patient is already open): name, mobile, age 42, location; again with the same mobile; age 200; then the tablet form for that patient with a real date of birth | Patient registered with an estimated date of birth ("DOB estimated", age about 42) and booked in the slot; duplicate warning on the same mobile; age refused; tablet form starts with an empty date and the real date replaces the estimate |
| Past bookings | Book a past slot in week view, a past day in month view, a past meeting; move an appointment to an earlier past time; edit the reason of a past appointment | Each asks to confirm and then saves (audit shows backdated); without confirmation nothing is saved; editing without moving does not ask |
| Booking checks | New patient with mobile 12345, with letters, with 069 123 456; book a second patient at a time already taken with Any available; book the same patient twice at one time with two doctors | Short number and letters refused with a message under the field; 069 123 456 accepted; both double bookings warn with the booked patient's name and ask Book anyway? |
| Calendar | Book 60 min, book over it, drag to move and resize, lunch / clinic meeting, repeat every day and weekday, delete one and "this and following", delete a completed / invoiced / online booking, no-show | 60 min shown and blocks the slot; clash asks; lunch and meetings warn and hide online slots; series created and deleted; protected visits refused; no-show struck through; Waflo told "cancelled" on delete |
| Intake form checks | Next with an empty name, "Test9 Alpha", one word; no date of birth; phone 123; weight with letters or 900; Yes to allergies with nothing written; Yes to smoking with no amount; sleep 30 hours | Each stops on that question with a red outline and a message in English and Montenegrin; letters cannot be typed in weight; correct answers go on to the next step |
| Ayurveda assessment | Test patient: open More > Ayurveda assessment, choose Prakriti, Agni, Ama, type Vikriti, Nadi, Jihwa and a diagnosis, save; save again with a change | Saved as signed with date and author; the older one listed under Earlier Ayurveda assessments; shows in Patient record (Ayurveda filter) and Clinical history summary |
| Yoga and physio sessions | Test patient > Treatments: choose Session type Physiotherapy, fill body region, pain before 7 and after 4, exercises, save; choose Yoga, fill asanas and pranayama, save; try pain 11 | Type-specific fields appear for the chosen type; saved sessions show the type and their fields; pain outside 0–10 is refused; a session with no type still saves |
| Sessions in record, summary and progress | Same patient: Treatments type buttons; Patient record; Clinical history summary; More > Progress & reviews | Type buttons show only that type; record and summary show the type and its fields; the physio pain before / after appear on the Pain (NRS 0–10) chart, and change when the session is saved again |
| Treatment plan | Treatment Master: TEST therapies with category Panchakarma, Yoga, Physiotherapy. Test patient with a doctor and Ayurveda assessment: More > Treatment plan, add one Panchakarma and one Yoga therapy, diet, lifestyle, goals, review date, save; save again with a change | Top card shows the latest diagnosis and Prakriti; each part suggests only its category and fills frequency and duration; saved signed with the assessments it was based on; earlier plan listed; shows in Patient record and Clinical history summary |
| Plan and Ayurveda in PDFs | Same test patient: Documents > Treatment plan, Preview in English and Montenegrin; Consultation report Preview | Plan PDF shows diagnosis, Prakriti/Vikriti, goals, Panchakarma, Yoga, diet, lifestyle, review date from the saved plan; consultation report shows the Ayurveda diagnosis from the Ayurveda assessment page |
| Clinical history summary | Test patient with allergies, Initial exam medicines, reconciled medicine, nurse vitals, a doctor assessment | Tab shows all allergies, both medicine lists, latest vitals with source and author, every doctor assessment, Ayurveda assessment and initial exam in full, and a vitals table |
| Intake tablet | Two or three patients in the list, submit each; leave one form with Staff | Next form opens without password; after the last one a blank new-patient form opens without password, while Back to the EPR and choosing an existing patient need it; answers on Doctor page, Recent history and Timeline; list kept after leaving |
| Waiting room | Check in, call in, back to waiting, complete, no-show; second computer and the waiting-room screen | Times and order correct; other computer updates within 20 s; screen shows initials only; online booking sync receives checked_in once and completed |
| Patient merge | Two test records of one person: request, approve by a second person, reject, cancel | Requester cannot approve; all linked records on the kept record; old number opens it; nothing can be added to the duplicate; all steps in the audit log |
| Portal | Create link, open on a phone, change preferences, revoke, expired link | Correct data only (no notes/red flags); staff see the change; revoked/expired link refused |
| Monitoring | Force a browser error (test system) | Appears in System health with page and user |
| Backup | Backup, verify, restore test, full restore on another machine | Verify passes; restored charts/documents match |

Record tester, date, result and any defect for each row. Defects are fixed and retested before sign-off.

## 5. Non-functional

- Two staff editing the same patient: the second save is refused or warned, nothing is lost.
- Slow connection: pages show loading states; no duplicate invoices or payments on double click.
- Printing on the clinic's real printers (invoice, prescription, labels, reports).
- Browser support: current Chrome, Edge and Safari; tablet for the intake form.
