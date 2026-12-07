# Ayush EPR — User manual

For reception, doctors, therapists, nurses, pharmacy and finance staff. What you see depends on your role: if a menu
item is missing, you do not have that permission (ask the administrator). Everything you open or change is recorded
in the audit log under your name, so never share your login.

## 1. Signing in

1. Open the EPR address in the browser and sign in with your own username and password.
2. If you work at more than one clinic (e.g. Montenegro and London), choose the location. Appointments, stock, prices
   and invoices you see are those of that location. Change it later from the location button at the top.
3. Sign out when you leave the computer. A session ends by itself after a period of inactivity.

## 2. Finding and opening a patient

- **Search** at the top (Ctrl+K): name, phone or patient number (e.g. `4080/2026`).
- **Patients** (Front desk) lists today's and recent patients; **New patient** registers one.
- An opened patient appears as a tab at the top; you can keep several open and switch between them. The patient card on
  the right shows age, contacts, **red flags** (red box) and **allergies**. Always check them.
- Patient pages: Record, Initial exam, Doctor, Prescription, Therapy sessions, Billing, Documents and, under **More**,
  Progress & reviews, Red flags & privacy, Clinical modules, Timeline, Discharge, Visits & corrections.
- If you leave a form unsaved and switch patient, the EPR asks first. Unsaved text is not kept.
- **Duplicate patients** (Front desk): if the same person was registered twice, open Duplicate patients. Possible
  duplicates (same phone, same email, or same name and date of birth) are listed; or pick the two records yourself.
  **Compare**, choose the record to keep, give the reason and **Request merge**. A second, senior person (medical director
  or manager) checks and **Approves** it. Everything on the duplicate — appointments, notes, prescriptions, invoices,
  documents — then moves to the kept record, and empty details are copied over. The duplicate is archived, never deleted:
  its old number still opens the kept record (shown as "Also 1234/2026" on the patient card). A merge cannot be undone in
  the EPR, so check carefully. Portal links sent for the duplicate stop working.

## 3. Front desk

**Registering**: New patient → fill in identity and contacts → Save. The patient number is given automatically.
Before saving, the EPR looks for a patient already registered with the same phone (in any format) or email, the same
name (with the same or no date of birth) or the same surname and date of birth, and asks first. Open the existing record
if it is the same person.
The **Intake form (tablet)** opens full screen so the patient can fill in their own details and history.

**Appointments**: Calendar view (click + or a free slot to book with a doctor or a therapist; click an appointment for details) or List view (book for
the open patient). In the list, **Complete** and **Cancel** change status; **History** shows every change to the
appointment — moves, change of doctor, cancellations — with who made it and when ("Online booking sync" = changed by Waflo).

**Waiting room** (Front desk): today's patients at your location in four columns — Expected, Waiting, In consultation
and Finished. When a patient arrives press **Check in** (they join the waiting list in arrival order, with the minutes
they have waited: amber after 20, red after 40). When the doctor is ready, **Call in**; after the visit, **Complete**.
**No-show** records a patient who did not come; **Undo** and **Back to waiting** correct a mistake. Red flags show on the
card. Doctors can filter to **Only my patients**. The list refreshes itself every 20 seconds. **Waiting-room screen**
opens a full-screen view for a TV in the waiting room: it shows only initials and patient numbers, never full names.
The Dashboard shows how many are waiting now. The same steps are available from an appointment in the calendar.

**Room schedule**: therapy rooms and therapists by day; book and move sessions.

**Billing** (open patient): add treatments, medicines and programmes to an invoice, then issue it.
- **Take payment** records a payment (cash, card, bank transfer…) and prints a receipt number (`R n/year`).
- **Refund** (Finance role) records money returned (`RF n/year`).
- Invoice numbers follow the location's series (`PR 12/2026` main clinic, e.g. `PR-LDN 3/2026` London).
- **Details** shows lines, payments and receipts; **Print** prints the invoice. Printing is recorded in the audit log.

**Finance**: Daily receipts (what was taken today, by method — for the till close) and the Financial summary (invoiced,
received, refunded, still owed) for a period. Both print.

## 4. Clinical work

- **Initial exam** and **Doctor**: assessments, diagnosis and plan. Saved records are signed and cannot be silently
  changed; corrections are made as amendments with a reason (Visits & corrections).
  - The Doctor page has an optional **Differential diagnosis** box under the modern diagnosis.
  - **Ayurveda Assessment**: Prakriti, Vikriti, Agni, Ama, **Koshta**, **Ojas**, **Nidra**, **Dhatu** and **Srotas**,
    and the **Ashtavidha Pariksha** as eight boxes (Nadi, Mutra, Mala, Jihwa, Shabda, Sparsha, Drik, Akriti).
    **Ashtavidha notes** keeps anything else (older assessments written as one text show there). All of them show in
    the Patient record.
- **Prescription**: medicines and therapies. The pharmacy sees it for dispensing; it can be printed.
- **Therapy sessions**: record each session given.
- **Clinical modules**: problems, outcomes, investigations, referrals, care plans.
- **Progress & reviews**:
  - *Record scores* on the scales (pain 0–10, sleep, stress, WHO-5, weight, blood pressure…), choose the timepoint
    (baseline, during, end, follow-up) and whether the patient reported it.
  - *Review points*: plan reviews at the clinic's standard weeks (e.g. 2, 4 and 12 weeks after the start) or a single
    date. Mark them done or missed. Due reviews appear on the Dashboard.
  - The charts show each scale over time.
- **Discharge**: discharge summary for the patient and their doctor. **Print / PDF** prints a saved summary on the
  clinic letterhead (choose "Save as PDF" in the print dialog for a file); the print is recorded in the audit log.
- **Timeline**: everything about the patient in date order.

## 5. Red flags and privacy

Open the patient → More → **Red flags & privacy**.
- **Add red flag** for anything everyone must see before treating (e.g. "chest pain on exertion — refer before
  Panchakarma"). Critical flags are red. The flag shows on every screen of the patient and on the Dashboard until it is
  **Resolved** with a note saying how it was dealt with.
- **Privacy and contact preferences**: record how the patient may be contacted (phone, SMS/WhatsApp, email, reminders),
  whether letters may go to their GP, newsletters, anonymised research and photos. Respect these before contacting them.
- **Patient portal link**: choose how long it works (7–90 days) → **Create link** → **Copy link** and send it to the
  patient only (e.g. by SMS or email they confirmed). The link is shown once. With it the patient sees, on their phone and
  without an account, their upcoming appointments, prescriptions, allergies, invoices and planned reviews, and can change
  their contact preferences (shown here as "by the patient (portal)"). Notes and red flags are never shown. **Revoke** a
  link at once if it was sent to the wrong person; the list shows when each link was opened.
- **Data export (GDPR)** — administrators only: downloads everything held on the patient as one file for a subject access
  request. The export is logged.

## 6. Pharmacy

- **Dispensing**: each prescription first needs the pharmacist's review. Tick the checks (patient and allergies, doses,
  interactions, prescription complete) and press **Validate**, or write a note and press **Query prescriber** if
  something must be checked — a queried prescription stays in the list, marked Queried, until it is validated.
  Then **Dispense**: pick the batches actually handed over for each prescription line. Stock is deducted at once.
- **Pharmacy → Stock**: batches per location with expiry and quantity. "Storage place" is the shelf.
  **Adjust** writes stock off or corrects it with a reason: expired, damaged, lost, returned to supplier (remove);
  found in count, returned by patient (add); count correction or other (either way, with a note). Every adjustment,
  and every change of quantity made with **Edit**, is listed under **Adjustments** with who did it and the quantity
  before and after. Adjustments cannot be changed or deleted; correct a mistake with another adjustment.
- **Purchases**: record a delivery from a supplier (number `NAB n/year`); quantities are added to the batch, or a new
  batch is created.
- **Suppliers**: the supplier list. **Report**: stock value, expiring soon, low stock, purchases and dispensing.

## 7. Dashboard and reports

The **Dashboard** shows today's appointments, red flags, reviews due, open invoices and stock alerts for your role.
Administrators also see when the **last backup** was written (green when within a day; details in System health).
**Reports** (managers, finance, medical director): appointments and attendance, sessions, new patients, revenue,
programme sales, therapist and room use, outcomes — for any period up to a year, printable.

## 8. If something goes wrong

- A message at the bottom explains most problems (e.g. a missing field). Fix it and save again.
- "Something went wrong" page: press **Try again**. The error is recorded automatically for the administrator; tell them
  the time and what you were doing.
- If the EPR is unavailable, follow the clinic's paper downtime procedure and enter the records afterwards.
