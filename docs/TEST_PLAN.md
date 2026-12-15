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
| Every server file copied into the containers | the check in DEPLOYMENT.md §9 | prints nothing |
| Reference docs current | `npm --prefix server run docs:generate` then `git diff docs/` | no unexpected changes |

## 2. Smoke test after each deployment (about 20 minutes)

1. `/api/health` returns ok; System health shows database connected, documents readable, no new errors.
2. Sign in as reception at each location; the location chooser appears for multi-location users.
3. Register a test patient; search for them by name and number.
4. Book an appointment, move it, open **History** — the move shows with your name and time. In **Waiting room**,
   check the patient in, call them in and complete the visit.
5. Add a red flag; it shows on the patient card and the Dashboard; resolve it with a note.
6. Record a pain score and plan reviews (2/4/12 weeks); the review appears on the Dashboard when due.
7. Order medicines with a purchase order and receive it in Purchases; stock increases. Write and print a prescription; validate it in Dispensing, then dispense it from a batch; stock decreases. Write off
   one unit as damaged; it shows under Pharmacy → Adjustments.
8. Create an invoice, take a payment (receipt number), print it; Finance → Daily receipts shows it.
9. At the second location: invoice number uses that location's series; the location price applies.
10. Record a purchase; the batch quantity increases. Reports load for this month.
11. Open the test patient: Clinical history summary loads; record a physio session (Treatments, type Physiotherapy,
    pain 6 → 3); print the prescription and a letter (Discharge → Write a letter) on the letterhead.
12. Reports for this month: KPI tiles, Clinician utilisation, Therapist utilisation and Outcome summary load.
13. Audit log shows the above actions; System health shows no new errors.

## 3. Role tests (before go-live and after permission changes)

For each role in [PERMISSIONS.md](PERMISSIONS.md), sign in as a test user with only that role and confirm: the menu shows
only permitted pages; a forbidden page or API call is refused (403); the main task of the role works end to end.
`npm --prefix server run smoke` exercises the roles against a running test API.

## 4. Feature acceptance (clinic sign-off)

Use the test patients only. Each row has an id for the result sheet in section 6.

### 4.1 Front desk and appointments

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| FD-1 | Calendar | Book 60 min, book over it, drag to move and resize, lunch / clinic meeting, repeat every day and weekday, delete one and "this and following", delete a completed / invoiced / online booking, no-show | 60 min shown and blocks the slot; clash asks; lunch and meetings warn and hide online slots; series created and deleted; protected visits refused; no-show struck through; Waflo told "cancelled" on delete |
| FD-2 | Appointments | Reschedule by staff and by Waflo | History shows both, with who and when |
| FD-18 | Appointment rooms | Book a test appointment 10:00–10:30 in a room; book another in the same room at 10:15; the same in another room; a therapy session in the first room 10:20–10:40; cancel the first appointment and book again | The second is refused ("… is already booked 10:00–10:30 (appointment)") with no "book anyway"; another room is fine; the session is refused; after cancelling, the room is free; the details, the calendar card and the dashboard's upcoming appointments show the room; Room schedule shows the appointment in blue in that room's column (cancelled ones only with "Show cancelled"); blocking the room for that time lists the appointment under "Already booked". Automated: integration test "rooms" | |
| FD-3 | New patient from calendar | "Book an appointment", then "New patient" in the booking window (also when a patient is already open): name, mobile, age 42, location; again with the same mobile; age 200; then the tablet form for that patient with a real date of birth | Patient registered with an estimated date of birth ("DOB estimated", age about 42) and booked in the slot; duplicate warning on the same mobile; age refused; tablet form starts with an empty date and the real date replaces the estimate |
| FD-4 | Past bookings | Book a past slot in week view, a past day in month view, a past meeting; move an appointment to an earlier past time; edit the reason of a past appointment | Each asks to confirm and then saves (audit shows backdated); without confirmation nothing is saved; editing without moving does not ask |
| FD-5 | Booking checks | New patient with mobile 12345, with letters, with 069 123 456; book a second patient at a time already taken with Any available; book the same patient twice at one time with two doctors | Short number and letters refused with a message under the field; 069 123 456 accepted; both double bookings warn with the booked patient's name and ask Book anyway? |
| FD-6 | Waiting room | Check in, call in, back to waiting, complete, no-show; second computer and the waiting-room screen | Times and order correct; other computer updates within 20 s; screen shows initials only; online booking sync receives checked_in once and completed |
| FD-7 | Intake tablet | Two or three patients in the list, submit each; leave one form with Staff | Next form opens without password; after the last one a blank new-patient form opens without password, while Back to the EPR and choosing an existing patient need it; answers on Doctor page, Recent history and Timeline; list kept after leaving |
| FD-8 | Intake form checks | Next with an empty name, "Test9 Alpha", one word; no date of birth; phone 123; weight with letters or 900; Yes to allergies with nothing written; Yes to smoking with no amount; sleep 30 hours | Each stops on that question with a red outline and a message in English and Montenegrin; letters cannot be typed in weight; correct answers go on to the next step |
| FD-9 | Patient merge | Two test records of one person: request, approve by a second person, reject, cancel | Requester cannot approve; all linked records on the kept record; old number opens it; nothing can be added to the duplicate; all steps in the audit log |
| FD-10 | Portal | Create link, open on a phone, change preferences, revoke, expired link | Correct data only (no notes/red flags); staff see the change; revoked/expired link refused |
| FD-11 | Dashboard: today's treatments | Book three sessions today (one with a programme, one with a therapist, one cancelled); mark one done; open the Dashboard; sign in as that therapist | Two sessions in time order with patient, therapy, room, therapist, programme and status; "1 done · 1 to come"; the cancelled one is not listed; Only mine shows just the therapist's; clicking opens the patient's Treatments page |
| FD-12 | Dashboard: ongoing programmes | Enrol a test patient in a 3-day programme starting today; mark one session done; one older programme past its end date left open; a completed programme | Running programme with "Day 1 of 3", "sessions 1 of N done", sessions today and "no doctor review yet"; the old one shows Ended, not closed; the completed one is not listed; clicking opens the patient's Treatments page |
| FD-13 | Dashboard: prescriptions awaiting dispensing | As the pharmacist (or Super Administrator), with several issued prescriptions: one validated, one queried with a note, one for a test patient with an allergy | "Prescriptions awaiting dispensing" lists them oldest first with Rx number, prescriber, medicines, how long waiting; Not reviewed / Validated / Queried (query note shown); a red Allergies label (hover shows the allergens); a row opens Dispensing; after dispensing one, it leaves the list. Not shown to roles without dispensing | |
| FD-14 | Dashboard: your prescriptions waiting | As a doctor with issued, undispensed prescriptions; the pharmacist queries one with a note | "Your prescriptions waiting" lists only that doctor's prescriptions not yet dispensed; the queried one is first with "Queried", who queried and the note, and the card shows "1 queried by the pharmacist"; a row opens the patient's Prescription page; the card is hidden when nothing is waiting and for roles that do not prescribe | |
| FD-15 | Dashboard: outstanding invoices and payments | As reception or finance: two open test invoices of 50; take a part payment of 20 in cash on one and 15 by card on the other | **Outstanding** drops by 35 (it is what is still owed, not the invoice totals; Billing shows the same); **Open invoices** shows "Received today 35.00 €, Cash 20.00 € · Card 15.00 €" and an **Owed** column of 30.00 € and 35.00 €; **Daily receipts** opens Finance with the same totals | |
| FD-16 | Dashboard: recent activity | As Super Administrator, manager, medical director or auditor: open a test patient's chart, edit something, sign out, fail one sign-in on purpose, sign in again | "Recent activity" lists the latest entries newest first with time, user, action, patient UHID, location and details; the header counts events and failed sign-ins in the last 24 h (failed one in red, "Failed" label on the row); **Patient records**, **Changes** and **Sign-ins** filter the list; a record opened from another location shows "Patient at …"; screens with no patient (lists, reports, the dashboard itself) are not in the feed but are in the audit log; **Open audit log** opens the full log. Not shown to other roles | |
| FD-17 | Dashboard: your recent activity | Sign in as a doctor (or reception); open test patient A's chart; write a note for test patient B; sign in as another user | "Your recent activity" shows B first with what you did ("Added clinical note" or similar) and when, then A with "Opened patient chart"; the action count; clicking a row opens that patient. The other user sees only their own patients, not yours; patients older than 14 days drop off; the card is hidden for a user with no recent patient activity | |

### 4.2 Clinical record and documents

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| CL-1 | Doctor assessment | Doctor page: chief complaints, history, Diagnosis / assessment, Differential diagnosis, Clinical Correlation (Findings, Impression); sign; open an older assessment | No Ayurveda boxes on the Doctor page; saved assessment in the Patient record and Clinical history summary; an older assessment with separate modern and Ayurveda findings shows them in the one Findings box |
| CL-1a | Doctor page automatic draft | Doctor page: type in Chief complaints and wait 3 s; reload the page (or open it on another computer); press Discard draft; type again, wait, then Sign and save; reopen the Doctor page. Also sign in as another doctor and open the same patient | Bar shows "Draft saved hh:mm · not signed yet"; after reload the text is back with "Your unsigned draft from … was restored"; Discard draft empties it back to the signed record; after signing the record holds the text and no draft is restored; the other doctor does not see the draft; audit log shows Started / Discarded a draft. Automated: integration test "clinical drafts" | |
| CL-1b | Automatic drafts on the other forms | Repeat CL-1a on Initial exam, Ayurveda assessment, Treatment plan and a new Clinical note (not a correction); then open the Dashboard | Each shows "Draft saved … · not signed yet" and is restored after reload; Dashboard "Unsigned drafts" lists each with the form and time and opens that page; correcting an older note does not remove the draft of a new one; signing each form removes its draft from the list | |
| CL-2 | Ayurveda assessment | Test patient: open More > Ayurveda assessment, choose Prakriti, Agni, Ama, type Vikriti, Nadi, Jihwa and a diagnosis, save; save again with a change | Saved as signed with date and author; the older one listed under Earlier Ayurveda assessments; shows in Patient record (Ayurveda filter) and Clinical history summary |
| CL-3 | Clinical history summary | Test patient with allergies, Initial exam medicines, reconciled medicine, nurse vitals, a doctor assessment | Tab shows all allergies, both medicine lists, latest vitals with source and author, every doctor assessment, Ayurveda assessment and initial exam in full, and a vitals table |
| CL-4 | Treatment plan | Treatment Master: TEST therapies with category Panchakarma, Yoga, Physiotherapy. Test patient with a doctor and Ayurveda assessment: More > Treatment plan, add one Panchakarma and one Yoga therapy, diet, lifestyle, goals, review date, save; save again with a change | Top card shows the latest diagnosis and Prakriti; each part suggests only its category and fills frequency and duration; saved signed with the assessments it was based on; earlier plan listed; shows in Patient record and Clinical history summary |
| CL-5 | Prescription | Test patient: herbal capsules and herbal tablets, a medicine, a treatment; print in English and Montenegrin | Clinic letterhead (Ayush, email, web, Dr. Prabodh Raghavan); "Oral administration of herbal tablets: Take 2 tablets…" and the Montenegrin "biljnih tableta"; treatments listed |
| CL-6 | Clinical documents | Test patient with an assessment, allergy and prescription: preview and save each of the three documents in English and Montenegrin; patient without any assessment; edit a template; therapist | PDFs on the letterhead with the patient's own data and correct Montenegrin letters; saved one appears in Documents (REPORT) and opens; no assessment gives a clear message; edited title used on the next document; therapist can preview only; creation in the audit log |
| CL-7 | Plan and Ayurveda in PDFs | Same test patient: Documents > Treatment plan, Preview in English and Montenegrin; Consultation report Preview | Plan PDF shows diagnosis, Prakriti/Vikriti, goals, Panchakarma, Yoga, diet, lifestyle, review date from the saved plan; consultation report shows the Ayurveda diagnosis from the Ayurveda assessment page |
| CL-8 | Discharge summary template | Doctor > Clinical documents > Edit templates > Discharge summary: change the English and Crnogorski title, opening and closing; Discharge page, print a saved summary in each language; empty title | Print on the clinic letterhead with the template's title, opening and closing; headings and patient details in the chosen language; an empty title is refused |
| CL-9 | Letter templates | Clinical documents > Letter templates: open each of the four, both languages; add "TEST letter", save, reopen, remove it, save; a template without a name or English text | Four templates in English and Crnogorski with placeholders; the added template is kept and then removed; missing name or English text refused |
| CL-10 | Letters | Test patient > Discharge > Write a letter: Referral letter in English with a recipient, save, Print / PDF; again in Crnogorski; save with no text; Clinical history summary | Subject and text filled with the patient's name, date of birth, patient number, diagnosis and doctor; saved letter listed with its language; print on the letterhead with labels in the letter's language (Datum, Pacijent, Potpis); empty text refused; letters listed on the summary |
| CL-13 | Investigation requests | Test patient > More > Clinical modules > Investigations: request a CBC (routine, with reason and lab) and an MRI (urgent); print the CBC request in English and Crnogorski; cancel the MRI without and with a reason | Both show "Requested" (MRI also "Urgent"); the print has the letterhead, patient, allergies, test, reason, urgency, lab, date and requesting doctor in the chosen language; cancelling needs a reason, then "Cancelled by … : reason" and no more print or cancel; the audit log shows Requested / Printed / Cancelled. Automated: integration test "investigations" | |
| CL-14 | Investigation results and review | Test patient: upload a report on Documents; on a Requested investigation press **Add result**, give the date, a summary, tick Abnormal and choose the report; then **Correct result**; then **Mark reviewed** with a note. Try a future date, no summary and no report, and Mark reviewed as a nurse | Shows Result received + Abnormal, "entered by …" and a Report link that opens the file; after review "Reviewed by … on …: note" and no more Correct result; future date / empty result refused; a nurse has no Mark reviewed button (API 403); audit log shows Recorded / Corrected / Reviewed investigation result. Automated: integration test "investigation results" | |
| CL-15 | Open investigations on the dashboard, summary and record | With the test patient's investigations from CL-13/CL-14 (one Requested, one Result received with Abnormal, one Reviewed, one Cancelled): open the Dashboard, then the patient's Clinical history summary and Patient record | Dashboard "Investigations" lists only the Requested and Result received ones: Result received first as **To review** with Abnormal, then **Awaiting result** with days waiting; the counts "N to review · M awaiting result" match; **Only mine** keeps only yours; clicking a row opens Clinical modules for that patient. The summary's Investigations card and the record (filter Investigations) show all four with status, result, report and review. Automated: integration test "investigation results" | |
| CL-11 | Safety | Red flag lifecycle, privacy preferences, export | Visible everywhere until resolved; export complete and logged |
| CL-12 | Progress | Scores on each scale, out-of-range value | Out of range refused; charts correct; reviews due/overdue correct |

### 4.3 Treatments and programmes

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| TR-1 | Yoga and physio sessions | Test patient > Treatments: choose Session type Physiotherapy, fill body region, pain before 7 and after 4, exercises, save; choose Yoga, fill asanas and pranayama, save; try pain 11 | Type-specific fields appear for the chosen type; saved sessions show the type and their fields; pain outside 0–10 is refused; a session with no type still saves |
| TR-2 | Sessions in record, summary and progress | Same patient: Treatments type buttons; Patient record; Clinical history summary; More > Progress & reviews | Type buttons show only that type; record and summary show the type and its fields; the physio pain before / after appear on the Pain (NRS 0–10) chart, and change when the session is saved again |
| TR-3 | Programme review | Running programme: continue; modify (stop, replace, add past the end); stop; review by a therapist | Only sessions from today change; end date extends; stopped programme cancels the rest and cannot be cancelled or reviewed again; therapist refused; each review in the audit log |

### 4.4 Pharmacy

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| PH-1 | Pharmacy | Purchase, dispensing, expiry, other location's batch | Batches per location; other location's batch refused |
| PH-2 | Pharmacist review | Dispense without validating; query with a note; validate; dispense | Dispensing refused until validated; query note shows; both steps in the audit log |
| PH-3 | Purchase orders | Order from a supplier (with low-stock lines), print, receive in two deliveries, receive more than ordered, wrong supplier, close and cancel | Numbers PO n/year; order partly received then received; over-receipt and wrong supplier refused; stock and purchase history correct; close/cancel need a reason |
| PH-4 | Stock adjustments | Write-off (expired, damaged), add (found), count correction without note, remove more than on hand, edit quantity | Reason direction enforced; note required for correction/other; never below zero; edit recorded as batch edit; ledger shows user and before/after |

### 4.5 Finance

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| FI-1 | Finance | Part payment, full payment, refund, daily close | Totals match receipts; refund needs Finance role; still owed correct |
| FI-2 | Deposits and refund approval | Take a deposit, pay an invoice from it, ask for a refund and a deposit return, approve as the same person and as a second person, reject, withdraw | DEP/DR/RF numbers; same person cannot approve; reject needs a reason; deposit cannot go below zero; daily and summary totals count deposit money once |
| FI-3 | Financial reports | Financial summary for a period with several services; Money owed with invoices of different ages, part paid, fully paid and void | Income by service matches the invoice lines of the period; each open invoice in the right age group with the right amount still owed; paid and void invoices not listed; totals match; print works |

### 4.6 Reports and KPIs

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| RE-1 | Reports | Month with known data | Counts and revenue match the source lists |
| RE-2 | Clinician utilisation | Reports, this month: compare one doctor's row with Appointments (filtered by that doctor) and their records; give the doctor weekly hours in Online booking and reload; Print | Appointments, attended, no-show and cancelled match; records and prescriptions match; available hours follow the weekly hours when set; the print includes the table |
| RE-3 | Therapist sessions by type | Reports, a period with yoga and physio sessions by one therapist | Under Done: the count per type; "Pain 8 → 5 (1 session)" for physio sessions with both pain scores; same in the print |
| RE-4 | Programme completion | Reports, a period with programmes: one completed, one stopped, one active | One row per programme; completion 50% for 1 completed + 1 stopped; the rows add up to the Programme sales pills; sessions and attendance match the patients' Treatments pages; same in the print |
| RE-5 | Outcome summary | Patient with Pain 6 (day 1) and a physio session pain 5 → 2 (day 3); another with only one physio session 8 → 5; Reports for that month | Pain: 2 patients, 6 → 2 (−4) and 8 → 5 (−3), 100% improved; split by Physiotherapy sessions and by programme; Patients list shows both; same in the print; Outcomes card shows the same figures |
| RE-6 | KPI targets | Reports > KPI targets as Super Admin: set no-show 150; switch on Received with no target; Pain meaningful change 20; then Pain 3.5 and save; open as Finance | The three are refused with a message; with Pain 3.5 a patient 6 → 2 counts as improved and 8 → 5 as unchanged in the Outcome summary; Finance sees the page but cannot change it |
| RE-7 | KPI tiles | Reports for a month with data; switch one KPI off in KPI targets; change the no-show target above the actual | Each switched-on KPI shows actual, target and Met / Not met / No data; the switched-off one is gone; the no-show tile turns to Met; "x of y met" updates; the print lists the KPIs first |
| RE-8 | All locations report | Super Administrator, Reports, December; compare the current location's column with the cards above; then sign in as a user with one location | One column per open location; the current location's figures equal the cards and KPI tiles; the card is hidden for a single location |

### 4.7 Locations and access

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| LO-1 | Locations | Prices and invoice series per location | Correct price and number at each location |
| LO-2 | Location overview | Locations & departments, View on each location; then give a service a location price and switch one off in Treatment Master and view again | Staff, rooms and services of that location; Super Administrators marked "(all locations)"; the location price and "Not offered" shown |
| LO-3 | Departments | Add, rename, close and reopen a department; put a test user, a room and a service in it; mark a service not offered in London; a doctor who works only in London | Duplicate name refused; counts correct; closed department cannot be chosen; service hidden from London invoice and prescription lists but still in Montenegro; London doctor only on the London calendar; changes in the audit log |
| LO-4 | Records from other locations | Locations page: each of the three choices; a test doctor working at two locations switches to the second and opens a test patient registered at the first; Super Administrator does the same | Open: opens. Ask for a reason: window; "Other" without details refused; after a reason the patient opens and stays open; the reason is in the Audit log. Restricted: refused with a message. Super Administrator always opens. Patient search shows the other location's name |
| LO-5 | Other-location record access (audit) | Super Administrator: open a test patient at the main location; switch to a second location and open the same patient; Audit log, tick "Only records opened from another location" | Both entries show the working location; only the second is marked "Patient at {main location}" and listed by the filter |
| LO-6 | Location access (automated) | `npm run test:integration`, subtest "location access: own locations only, per-location records and records from other locations" | Passes: a user cannot switch to a location not given to them; a session at another location cannot be changed; Open / Ask for a reason / Restricted each behave as below (including a patient booked at the user's location, a reason given by one user not letting in another, and sign-in coming first) |

### 4.8 System

| Id | Area | Scenario | Pass criteria |
|---|---|---|---|
| AD-1 | Monitoring | Force a browser error (test system) | Appears in System health with page and user |
| AD-2 | Backup | Backup, verify, restore test, full restore on another machine | Verify passes; restored charts/documents match |

Defects are fixed and retested before sign-off.

## 5. Non-functional

- Two staff editing the same patient: the second save is refused or warned, nothing is lost.
- Slow connection: pages show loading states; no duplicate invoices or payments on double click.
- Printing on the clinic's real printers (invoice, prescription, labels, reports).
- Browser support: current Chrome, Edge and Safari; tablet for the intake form.

## 6. Result sheet (clinic acceptance)

Copy this table into a spreadsheet; one row per id from section 4 (and per role in section 3). Write the defect
number and what happened when a row fails; retest after the fix and record the retest on the same row.

| Id | Tester | Date | Pass / Fail | Defect and what happened | Retest date | Retest result |
|---|---|---|---|---|---|---|
| FD-1 | | | | | | |
| FD-2 | | | | | | |
| … | | | | | | |

Sign-off: the clinic's Medical Director and the Super Administrator sign when every row passes, or each open defect
is accepted in writing with a date for its fix.
