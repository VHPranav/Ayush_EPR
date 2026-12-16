# Ease-of-use review: pack for the clinic

For: Sandra Globarevic and Dr. Prabodh Raghavan.
Time: about 30 minutes per department, 3 hours in all. It can be split over several days.

## Why

The EPR should be easy for every department: reception, doctors, therapists, pharmacy, billing and administration. You know how each of these jobs is done in the clinic. Please do each job below in the EPR, as the person in that department would, and write down where it was slow or confusing.

## Before you start

1. Use the EPR as usual (live, or the test copy if Pranav gives you one).
2. **Use a test patient only.** In Appointments, register a new patient named **TEST Review Patient** (any phone number). Do every job on this patient. Do not use a real patient.
3. If you can, do the therapist and reception jobs on a **tablet**, as they would be done in the clinic.
4. Keep this page open, or print it, and fill in the answers as you go.

## For every job, answer three questions

| | Question | Answer with |
|---|---|---|
| Q1 | Was it easy? | Easy / OK / Hard |
| Q2 | Where did you get stuck or have to search? | A few words, the page name, a screenshot if you can |
| Q3 | What should change? | A few words, or "nothing" |

There are no wrong answers. "I did not know where to click" is the most useful answer of all.

## The jobs

### 1. Reception / front desk

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 1.1 | Register TEST Review Patient and book an appointment for tomorrow at 10:00 | Appointments | | | |
| 1.2 | Move the appointment to 11:00, then cancel it with a reason | Appointments | | | |
| 1.3 | Book a new appointment for today and check the patient in | Appointments, then Waiting room | | | |
| 1.4 | Find the patient again by phone number | Search bar at the top | | | |
| 1.5 | See what is booked for today (doctors and treatment rooms) | Dashboard, Room schedule | | | |

### 2. Doctor

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 2.1 | Record the initial exam (complaint, history, vitals) | Patient > Initial exam | | | |
| 2.2 | Record the clinical assessment and diagnosis, and sign it | Patient > Doctor | | | |
| 2.3 | Record the Ayurveda assessment (Prakriti, Vikriti, pariksha) | Patient > More > Ayurveda assessment | | | |
| 2.4 | Write a prescription with one herbal medicine and one treatment | Patient > Prescription | | | |
| 2.5 | Make a treatment plan (Panchakarma, yoga, diet) | Patient > Treatment plan | | | |
| 2.6 | Print a consultation report and a letter | Patient > Documents; Patient > Discharge > Letters | | | |
| 2.7 | Look at everything recorded for the patient so far | Patient > Clinical history summary, Record | | | |

### 3. Therapists (yoga, physiotherapy, speech, neuro-rehabilitation, Panchakarma)

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 3.1 | Find today's sessions for your room | Room schedule | | | |
| 3.2 | Book the treatment from 2.4 for tomorrow in a room | Patient > Treatments | | | |
| 3.3 | Record a physiotherapy session (pain before and after, notes) | Patient > Treatments | | | |
| 3.4 | See what was done in the patient's previous sessions | Patient > Treatments | | | |

### 4. Pharmacy

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 4.1 | Check the prescription from 2.4 | Dispensing | | | |
| 4.2 | Dispense the medicine from a stock batch | Dispensing | | | |
| 4.3 | Add a new stock batch for a medicine on the medicine list | Pharmacy > Stock | | | |
| 4.4 | Find who received a given batch | Pharmacy > Dispensed | | | |

### 5. Billing / finance

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 5.1 | Make an invoice for the consultation and one treatment, with a 10 % discount | Patient > Billing | | | |
| 5.2 | Take a cash payment and print the receipt | Patient > Billing | | | |
| 5.3 | Ask for a 10 € refund; the other administrator approves it | Billing, then Finance | | | |
| 5.4 | See today's takings | Finance | | | |

### 6. Administration

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 6.1 | Change the prescription letterhead text, then change it back | Settings | | | |
| 6.2 | Add a staff user, then deactivate them | Users | | | |
| 6.3 | Check when the last backup was taken | System health | | | |
| 6.4 | Find who opened TEST Review Patient's record today | Audit | | | |

### 7. Everyone

| # | Job | Where to start | Q1 | Q2 | Q3 |
|---|---|---|---|---|---|
| 7.1 | Open the Dashboard. Is your own work easy to find? | Dashboard | | | |
| 7.2 | Anything else that is slow or confusing that was not asked here | | | | |

## Problems we already found: please confirm

We went through every page before this review. These are the problems we found (details in USABILITY_REVIEW.md). For each, tick whether it should be fixed.

| # | Problem | Fix it now | Later | Not needed |
|---|---|---|---|---|
| B1 | Billing with a patient open shows all clinic invoices first; "New invoice" is far down the page. | | | |
| T1 | Treatments: "Record or book a session" is far down the page, below programmes and previous sessions. | | | |
| T2 | Treatments: "Previous sessions" shows every session; show only the last 5 with "Show all". | | | |
| P1 | Prescriptions with treatments only (no medicines) appear in the Dispensing queue. | | | |
| P2 | Dispensing: four tick boxes on each prescription make the queue long. | | | |
| X1 | Dashboard has 13 cards; let each person hide or reorder them, or order them by role. | | | |
| D1 | Vitals are entered on Initial exam and again on the Doctor page; no units on the Doctor page. | | | |
| D2 | Doctor page side panel: status labels are cut off. | | | |
| D3 | Clinical modules: 21 fields have no label, only a hint that disappears when typing. | | | |
| D4 | Clinical modules is one long page; add a menu at the top to jump to a section. | | | |
| R1 | Appointments on a tablet: only about 2 hours of the calendar are visible. | | | |
| R2 | Registration address hint says "PIN code"; should be "postal code". | | | |
| R3 | Dates are written in three different styles; use DD.MM.YYYY everywhere. | | | |
| R4 | Some phone numbers were saved as "undefined …"; list them for correction. | | | |
| B2 | Invoice list rows are tall and the invoice number wraps. | | | |
| B3 | A 0.00 € invoice (price forgotten) saves without a warning. | | | |
| A1 | On a tablet the menu shows about 25 icons with no names. | | | |
| A2 | On a tablet some buttons and links are small to tap. | | | |
| A3 | Patient merge: the two search boxes have no label. | | | |
| D5 | Doctor page, Clinical history summary and Record show history in different layouts (explained in the manual). | | | |

## When you are done

Send the filled-in page (or photos of it, or a list in WhatsApp) to the developer. Each item marked **Fix it now** will be fixed one by one and shown to you before the next one.
