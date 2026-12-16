# Usability review: each department's point of view

Status: **Step 1, internal walkthrough (developer).** The clinic review pack is USABILITY_REVIEW_PACK.md. The clinic review with Sandra and Dr. Prabodh is still to be done (Step 2). Nothing here has been changed in the EPR yet. Fixes are made only after the clinic agrees (Step 3).

## How this was checked

- Every page in the sidebar and every patient tab, opened in a browser at **desktop width (1440 px)** and **tablet width (768 px)**, with test data only (patient "Test History Summary").
- An automatic check on each page for: horizontal overflow, fields with no label, buttons or links smaller than 32 px, and page length.
- The everyday jobs of each department done by hand on the test patient.
- Not checked: a phone-sized screen, a real touch tablet, screen readers, Montenegrin wording, and live data volumes (live has more patients and invoices than local).

Severity:

| Level | Meaning |
|---|---|
| **Blocks** | Staff can get stuck or record something wrong. |
| **Slows** | The job can be done, but takes extra scrolling, clicks or searching. |
| **Cosmetic** | Looks or wording only. |

## Good already

- No page scrolls sideways at tablet width.
- Patient header and tabs are the same on every patient page, so staff always know which patient is open.
- Search bar (top) finds patients by name, number or phone from anywhere.
- Doctor forms save drafts automatically and warn before leaving with unsaved changes.
- Error messages say what to fix ("Give the reason for the discount", "This time has already passed").

## Findings by department

### 1. Reception / front desk

Jobs walked: register a new patient, book an appointment, move and cancel it, check the queue, take a payment.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| R1 | On tablet the patient header and tabs take about 300 px, so the appointment calendar shows only about 2 hours of the day. | Slows | Collapse the patient header to one line on narrow screens, or hide it on the Appointments page. |
| R2 | Registration address placeholder says "Street, city, state, PIN code" (Indian wording). | Cosmetic | "Street, city, postal code". |
| R3 | Dates are shown in three styles on different pages: 11/1/2027, 18/01/2027 and 15/12/2026. | Cosmetic | One format everywhere: DD.MM.YYYY (the Montenegrin convention, already used in printouts). |
| R4 | One test patient has the phone stored as "undefined 89076544321" (made before the phone check was added). `joinPhone` still writes "undefined" if a form ever sends no country code. | Cosmetic (data) | Default the code to the clinic's country code when missing; list existing bad phone numbers for the clinic to correct. |

### 2. Doctor

Jobs walked: initial exam, clinical assessment, Ayurveda assessment, prescription, treatment plan, clinical documents.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| D1 | Vitals (BP, pulse, temperature) are entered on both Initial exam and the Doctor page, and the Doctor page fields have no units. | Slows | Show the latest exam vitals on the Doctor page (read-only, with units) and enter vitals in one place. |
| D2 | The "Recent history" badges in the Doctor page side panel are cut off ("To dispen…"). | Cosmetic | Let the badge wrap or shorten the label. |
| D3 | Clinical modules has 21 fields with only a placeholder and no label (Problem / diagnosis, Allergen, Reaction, Medicine, Dose, Route, Frequency, Scale, Score, Referred to, Goals…). The hint disappears as soon as typing starts. | Slows | Add short visible labels above these fields. |
| D4 | Clinical modules is one long page (vitals, problems, allergies, reconciliation, investigations, outcomes, referral, care plan, about 3,000 px). Investigations sits in the middle. | Slows | Add a small jump-menu at the top of the page. |
| D5 | The Doctor page, Clinical history summary and Patient record each show history in a different layout. | Cosmetic | Keep as is; explain the difference in the user manual (already done) and in the review. |

### 3. Therapists (yoga, physiotherapy, speech, neuro-rehabilitation)

Jobs walked: find today's session, record it, book the next one.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| T1 | On the Treatments page, "Record or book a session" starts about 2,500 px down, below Retreats & programmes, Prescribed treatments and Previous sessions. On a tablet in the therapy room the therapist must scroll far for the job they do most. | Slows | Put "Record or book a session" first, or add a "Record session" button at the top that jumps to it. |
| T2 | "Previous sessions" lists every session; with a long programme the list will push the form further down. | Slows | Show the last 5 with "Show all". |

### 4. Pharmacy

Jobs walked: check a prescription, dispense from a batch, look up dispensing history.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| P1 | Prescriptions with treatments only and no medicines ("No medicines on this prescription") still appear in the Dispensing queue and ask for pharmacist checks. | Slows | Leave treatment-only prescriptions out of the Dispensing queue (and out of the Dashboard "awaiting dispensing" count). |
| P2 | Each prescription card has four checkboxes, so the queue is long (30 waiting locally). | Slows | Collapse checked cards; or one "All checks done" tick with the four items listed. |

### 5. Billing / finance

Jobs walked: create an invoice with a discount, take a payment, request and approve a refund, print a receipt.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| B1 | With a patient open, the Billing page first shows **all clinic invoices** (about 4,000 px), then "New invoice" for this patient far below. The page also says "To create an invoice, open a patient first" even when a patient is open. Staff testing this task got lost here. | **Blocks** | With a patient open: show this patient's New invoice and invoices first; move "All invoices" below or behind a tab. Remove the message when a patient is open. |
| B2 | Invoice list rows are tall (three buttons stacked) and the invoice number wraps. | Cosmetic | Put the actions in one row or a "…" menu; keep the number on one line. |
| B3 | A 0.00 € invoice (price not filled in) saves without a warning. | Slows | Ask "Total is 0.00 €, create anyway?". |

### 6. Administration

Jobs walked: Settings, Users, Locations, System health, backups, audit log.

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| A1 | On tablet the sidebar shows about 25 icons with no labels. | Slows | Show labels on hover/tap, or group the admin icons under one "Administration" entry on narrow screens. |
| A2 | Small tap targets at tablet width (smaller than 32 px): Users page 81, Patient record 36, Dashboard 18, Clinical history summary 13. | Slows (tablet) | Larger padding for links and icon buttons below 1024 px. |
| A3 | Patient merge has two search boxes with no label. | Cosmetic | Label them "Keep this patient" and "Merge this patient into it". |

### All departments: Dashboard

| # | Finding | Severity | Suggested fix |
|---|---|---|---|
| X1 | The Dashboard now has 13 cards (about 5,500 px): appointments, refunds, awaiting dispensing, drafts, prescriptions, today's treatments, programmes, to schedule, investigations, red flags, reviews, your activity, recent activity. Everyone sees all of them, so each person's own work is far down. | Slows | Let each user collapse or reorder cards (remembered per user), or order them by role: reception first sees appointments and refunds, the doctor sees drafts, investigations and reviews. |

## Summary

| Severity | Count | Items |
|---|---|---|
| Blocks | 1 | B1 |
| Slows | 12 | R1, D1, D3, D4, T1, T2, P1, P2, B3, A1, A2, X1 |
| Cosmetic | 7 | R2, R3, R4, D2, D5, B2, A3 |

Suggested first fixes, if the clinic agrees: **B1** (Billing order), **T1** (therapist form first), **P1** (no treatment-only prescriptions in pharmacy), **X1** (Dashboard per user), **D3** (labels in Clinical modules).
