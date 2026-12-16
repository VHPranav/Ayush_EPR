# API reference

_Generated 2026-12-16 from the route declarations in `server/*.js` by `server/gen-docs.mjs`. Do not edit by hand: change the source and regenerate._

All endpoints are under `/api` and take and return JSON. Sign in with `POST /api/auth/login` and send the returned token as `Authorization: Bearer <token>`.

The session carries the chosen clinic location; location-specific lists (appointments, stock, invoices…) are filtered to it.

Errors are `{ "error": "message" }` with a 4xx/5xx status. Every response has an `X-Request-Id` header; server errors are logged with it (System health).

"Access" is the permission needed (see PERMISSIONS.md); "signed in" means any staff session. Patient data reads and every change are written to the audit log.


## activity

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/activity/mine` | signed in | GET /api/activity/mine: the patients the signed-in user worked on in the last 14 days (from their own audit entries), most recent first, with the last thing they changed (or looked at). Any signed-in user; only their own entries. |

## alerts

| Method | Path | Access | Notes |
|---|---|---|---|
| PATCH | `/api/alerts/:id` | `chart.write` | PATCH /api/alerts/:id { active: false, resolution } resolves; { active: true } brings it back. |
| GET | `/api/alerts/active` | `clinical.read` | GET /api/alerts/active: active red flags of patients seen at this location (or registered there), critical first. |

## appointments

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/appointments` | `appointments.read` | Every appointment starting in [from, to) for the calendar view (all statuses; the UI fades cancelled ones). |
| DELETE | `/api/appointments/:id` | `appointments.write` | DELETE /api/appointments/:id?scope=following: removes an appointment booked by mistake (or it and the later ones of its series). A visit that took place, has an invoice or payment, or was booked online is kept: cancel it instead. A scheduled one is first marked cancelled so the online booking system |
| PUT | `/api/appointments/:id` | `appointments.write` |  |
| GET | `/api/appointments/:id/history` | `appointments.read` |  |

## assessment-scales

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/assessment-scales` | `clinical.read` | GET /api/assessment-scales (?all=1 includes retired ones) |
| POST | `/api/assessment-scales` | `templates.write` |  |
| PUT | `/api/assessment-scales/:id` | `templates.write` | PUT /api/assessment-scales/:id: edit, or { active: false } to retire / { active: true } to bring back. |

## audit

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/audit` | `audit.read` | Filters: ?q= (user, action, table or record), ?action=, ?from=YYYY-MM-DD, ?to=YYYY-MM-DD, ?limit= (default 500, max 5000 for export). |
| POST | `/api/audit/print` | signed in | POST /api/audit/print { kind, recordId?, patientId?, title? }: written whenever something is printed. |

## auth

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/auth/change-password` | signed in |  |
| POST | `/api/auth/location` | signed in | POST /api/auth/location { locationId }: switch the signed-in session to another of the user's locations. |
| POST | `/api/auth/login` | signed in |  |
| POST | `/api/auth/logout` | signed in |  |
| POST | `/api/auth/verify-password` | signed in | Re-checks the signed-in user's password, e.g. before a tablet handed to a patient returns to the EPR. Shares the failed-login throttle so it cannot be used to guess passwords. |

## billing

| Method | Path | Access | Notes |
|---|---|---|---|
| PUT | `/api/billing/:id` | `billing.write` |  |
| POST | `/api/billing/:id/apply-deposit` | `billing.write` | POST /api/billing/:id/apply-deposit { amount }: pays (part of) an invoice from the patient's deposit at its location. |
| PUT | `/api/billing/:id/fiscal` | `billing.write` | The fiscal invoice issued for this pre-invoice in the clinic's fiscal software (number, IKOF, JIKR). |
| POST | `/api/billing/:id/payments` | `billing.write` | POST /api/billing/:id/payments { amount, method, reference? }: money received; the invoice is paid once nothing is owed. |
| GET | `/api/billing/:id/receipts` | `billing.read` | GET /api/billing/:id/receipts: payments and refunds of one invoice. |
| POST | `/api/billing/:id/refunds` | `billing.write` | POST /api/billing/:id/refunds { amount, method, reason }: asks for money to be paid back on an invoice, at most what was paid less refunds already made or waiting. Nothing is paid until another person approves it. |
| GET | `/api/billing/catalog` | `billing.write` | Price list for the invoice pick-lists: treatments (consultations included) at their fixed rate, and medicines at their selling price (one entry per medicine; the newest priced batch wins). Read-only, for whoever writes invoices. |
| GET | `/api/billing/invoices` | `billing.read` | All invoices across patients (with totals) for Finance and Management; ?status=OPEN\|PAID\|VOID, ?q= invoice no., patient name or UHID. |

## calendar-blocks

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/calendar-blocks` | `appointments.read` | GET /api/calendar-blocks?from=&to=: meetings and lunch at this location starting in [from, to). |
| POST | `/api/calendar-blocks` | `appointments.write` | POST /api/calendar-blocks { kind, title?, providerUser?, startsAt, durationMinutes, note?, alsoAt?, confirmClash? } |
| DELETE | `/api/calendar-blocks/:id` | `appointments.write` | DELETE /api/calendar-blocks/:id?scope=following: this one, or this one and the later ones of its series. |
| PUT | `/api/calendar-blocks/:id` | `appointments.write` | PUT /api/calendar-blocks/:id { startsAt?, durationMinutes?, providerUser?, kind?, title?, note?, confirmClash? } |

## client-errors

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/client-errors` | signed in |  |

## cross-location-access

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/cross-location-access` | signed in | GET / PUT /api/cross-location-access: the clinic's choice (read by everyone signed in, so the screens can explain it). |
| PUT | `/api/cross-location-access` | `users.manage` |  |
| POST | `/api/cross-location-access/:patientId` | `patients.view` | POST /api/cross-location-access/:patientId { reason, note }: give the reason to open a patient from another location. |

## departments

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/departments` | signed in | GET /api/departments: open departments (?all=1 for administrators: also closed ones), with how many staff, rooms at the current location and services belong to each. |
| POST | `/api/departments` | `users.manage` |  |
| PUT | `/api/departments/:id` | `users.manage` | PUT /api/departments/:id { name, description, sortOrder, active }: active false closes it (links are kept). |

## document-templates

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/document-templates` | `clinical.read` |  |
| PUT | `/api/document-templates` | `templates.write` |  |

## documents

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/documents/:id/download` | `documents.read` |  |

## drafts

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/drafts/mine` | `clinical.write` | GET /api/drafts/mine: the signed-in user's unsigned drafts on every patient, newest first (dashboard). |

## duplicate-flags

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/duplicate-flags` | `patients.view` | Possible duplicates found after registration (migration 046; today: patients who registered on the intake tablet). GET /api/duplicate-flags[?patientId=]  Open warnings, newest first; the matched records still active are listed. |
| POST | `/api/duplicate-flags/:id/not-duplicate` | `patients.merge` | POST /api/duplicate-flags/:id/not-duplicate { note? }  Staff checked: a different person. The warning goes. |

## exam-templates

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/exam-templates` | `clinical.read` |  |
| POST | `/api/exam-templates` | `templates.write` |  |

## finance

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/finance/ageing` | `reports.read` | GET /api/finance/ageing: open invoices at this location that are still owed, grouped by how old they are today (days since the invoice date), oldest first. |
| GET | `/api/finance/daily` | `billing.read` | GET /api/finance/daily?date=YYYY-MM-DD: the day's payments and refunds at this location, with totals per method. |
| GET | `/api/finance/discounts` | `reports.read` | GET /api/finance/discounts?from=&to=: invoices with a discount at this location in the period: how much, how (per line, on the whole invoice), why and who gave it. Void invoices are left out. |
| GET | `/api/finance/summary` | `reports.read` | GET /api/finance/summary?from=&to=: invoiced, received, refunded and owed at this location, by category and month. |

## health

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/health` | public |  |

## herbal-products

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/herbal-products` | `products.read` |  |
| POST | `/api/herbal-products` | `products.write` |  |
| DELETE | `/api/herbal-products/:id` | `products.write` |  |
| PUT | `/api/herbal-products/:id` | `products.write` |  |

## intake-forms

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/intake-forms` | `intake.write` | POST /api/intake-forms  { patientId?, answers, signature } Without patientId a new patient is registered from the answers (needs patients.register as well). |

## investigations

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/investigations/:id/cancel` | `chart.write` | POST /api/investigations/:id/cancel { reason }: a request no longer needed (only while waiting for its result). |
| POST | `/api/investigations/:id/result` | `chart.write` | POST /api/investigations/:id/result { resultDate, summary, abnormal, documentId }: the result of a request (or a correction of it before a doctor has reviewed it). The report is a document already on the patient's record. |
| POST | `/api/investigations/:id/review` | `investigations.review` | POST /api/investigations/:id/review { note }: a doctor has seen the result. |
| GET | `/api/investigations/pending` | `clinical.read` | GET /api/investigations/pending: for the dashboard, investigations still open for patients registered at this location: requests waiting for their result (oldest first) and results waiting for a doctor's review (abnormal first). |

## letter-templates

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/letter-templates` | `clinical.read` |  |
| PUT | `/api/letter-templates` | `templates.write` | PUT { templates: [{ id?, name, en: { subject, body }, me: { subject, body } }] }: the whole list, in order. |

## locations

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/locations` | signed in | GET /api/locations: the active locations (?all=1, for administrators: also those no longer in use, with staff counts). |
| POST | `/api/locations` | `users.manage` |  |
| PUT | `/api/locations/:id` | `users.manage` | PUT /api/locations/:id  { name, code, address, country, active } |
| GET | `/api/locations/:id/overview` | `users.manage` | GET /api/locations/:id/overview: one location at a glance: its staff, rooms, services (offered or not, with the location's price beside the clinic rate) and a few counts. Read-only; editing stays on the Users and Treatment Master pages. |

## me

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/me` | signed in |  |

## medicines

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/medicines` | signed in |  |
| POST | `/api/medicines` | `products.write` |  |
| PATCH | `/api/medicines/:id` | `products.write` |  |
| POST | `/api/medicines/import` | `products.write` | POST /api/medicines/import: adds a master entry for every medicine name in stock (batches not linked to the list yet) and every herbal product that is not in the list yet (same name + formulation + strength), so the clinic starts from what it already has. |

## other

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/healthz` | public |  |

## patient-merges

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/patient-merges` | `patients.merge` | GET /api/patient-merges?status=REQUESTED\|ALL |
| POST | `/api/patient-merges` | `patients.merge` | POST /api/patient-merges { keepId, duplicateId, reason } |
| POST | `/api/patient-merges/:id/approve` | `patients.merge_approve` | POST /api/patient-merges/:id/approve { note? }  Carries out the merge. The approver must not be the requester. |
| POST | `/api/patient-merges/:id/cancel` | `patients.merge` | POST /api/patient-merges/:id/cancel  The requester withdraws the request (or an approver clears it). |
| POST | `/api/patient-merges/:id/reject` | `patients.merge_approve` | POST /api/patient-merges/:id/reject { note } |
| GET | `/api/patient-merges/candidates` | `patients.merge` | GET /api/patient-merges/candidates Pairs of active records that look like the same person: same mobile number, same email, or the same name with the same (or a missing) date of birth. Pairs with an open request are left out. |
| GET | `/api/patient-merges/compare` | `patients.merge` | GET /api/patient-merges/compare?keep=&duplicate=  Both records side by side with what is linked to each. |

## patient-programmes

| Method | Path | Access | Notes |
|---|---|---|---|
| PATCH | `/api/patient-programmes/:id` | `sessions.write` | PATCH /api/patient-programmes/:id { status: 'COMPLETED' \| 'CANCELLED', notes? } Cancelling also cancels the sessions not yet given; completing leaves any still planned as they are. |
| GET | `/api/patient-programmes/:id/reviews` | `clinical.read` | ── Doctor review of a running programme ──────────────────────────────────── Therapies still to come (planned, from today) and every review so far. |
| POST | `/api/patient-programmes/:id/reviews` | `prescriptions.write` | POST /api/patient-programmes/:id/reviews { tolerance, progress, decision, changes? } decision CONTINUE: no change. STOP: every session still to come is cancelled and the programme is marked stopped. MODIFY: changes, applied to sessions still planned from today on: { type: 'STOP_THERAPY', treatment } |

## patients

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/patients` | `patients.view` |  |
| POST | `/api/patients` | `patients.register` |  |
| GET | `/api/patients/:id` | `patients.view` |  |
| PATCH | `/api/patients/:id` | `patients.register` |  |
| PATCH | `/api/patients/:id/${resource}/:recordId` | signed in |  |
| GET | `/api/patients/:id/administrations` | `clinical.read` |  |
| POST | `/api/patients/:id/administrations` | `chart.write` |  |
| GET | `/api/patients/:id/alerts` | `patients.view` |  |
| POST | `/api/patients/:id/alerts` | `chart.write` |  |
| GET | `/api/patients/:id/allergies` | `allergies.read` |  |
| POST | `/api/patients/:id/allergies` | `allergies.write` |  |
| POST | `/api/patients/:id/appointments` | `appointments.write` | POST { appointmentAt, durationMinutes?, type?, reason?, providerUser?, alsoAt?: [ISO times of the repeats], confirmClash? } With alsoAt the booking repeats (e.g. every day): all are made together as one series, or none when one clashes and staff have not confirmed. |
| GET | `/api/patients/:id/billable` | `billing.write` | What this patient received since their last invoice, so it can be added to a new invoice in one step: medicines handed over at the pharmacy and completed therapy sessions, each with its current rate. |
| GET | `/api/patients/:id/billing` | `billing.read` |  |
| POST | `/api/patients/:id/billing` | `billing.write` |  |
| GET | `/api/patients/:id/care-plans` | `clinical.read` |  |
| POST | `/api/patients/:id/care-plans` | `chart.write` |  |
| POST | `/api/patients/:id/clinical-documents` | `clinical.write` | POST /api/patients/:id/clinical-documents { kind, language, notes?, preview? } preview: returns the PDF only. Otherwise the PDF is saved to the patient's documents (also needs documents.write). |
| POST | `/api/patients/:id/clinical-records` | `clinical.write` |  |
| GET | `/api/patients/:id/contacts` | `contacts.read` |  |
| POST | `/api/patients/:id/contacts` | `contacts.write` |  |
| GET | `/api/patients/:id/corrections` | `patients.view` |  |
| GET | `/api/patients/:id/deposits` | `billing.read` | ── Deposits ──────────────────────────────────────────────────────────────── GET /api/patients/:id/deposits: balance at this location and every entry (deposits, use on invoices, returns). |
| POST | `/api/patients/:id/deposits` | `billing.write` | POST /api/patients/:id/deposits { amount, method, reference?, note? }: money paid in advance. |
| POST | `/api/patients/:id/deposits/return` | `billing.write` | POST /api/patients/:id/deposits/return { amount, method, reason }: asks to pay back unused deposit (needs approval). |
| GET | `/api/patients/:id/discharge` | `clinical.read` |  |
| POST | `/api/patients/:id/discharge` | `discharge.write` |  |
| POST | `/api/patients/:id/discharge-summaries` | `discharge.write` |  |
| GET | `/api/patients/:id/dispensing` | signed in | A patient's dispensing history: every medicine line handed out (batch, expiry, quantity, who, where), newest first, plus the prescriptions with medicines that are still waiting at the pharmacy. |
| GET | `/api/patients/:id/documents` | `documents.read` |  |
| POST | `/api/patients/:id/documents` | `documents.write` |  |
| GET | `/api/patients/:id/drafts` | `clinical.write` |  |
| DELETE | `/api/patients/:id/drafts/:section` | `clinical.write` |  |
| PUT | `/api/patients/:id/drafts/:section` | `clinical.write` |  |
| GET | `/api/patients/:id/encounters` | `clinical.read` |  |
| POST | `/api/patients/:id/encounters` | `chart.write` |  |
| POST | `/api/patients/:id/encounters/:recordId/close` | `chart.write` |  |
| GET | `/api/patients/:id/exams` | `clinical.read` |  |
| POST | `/api/patients/:id/exams` | `chart.write` |  |
| GET | `/api/patients/:id/export` | `users.manage` |  |
| GET | `/api/patients/:id/investigations` | `clinical.read` |  |
| POST | `/api/patients/:id/investigations` | `chart.write` |  |
| GET | `/api/patients/:id/letters` | `clinical.read` | Letters (referral, certificates…) written from a letter template; saved as written and printed on the letterhead. |
| POST | `/api/patients/:id/letters` | `discharge.write` |  |
| GET | `/api/patients/:id/medication-reconciliation` | `medrec.read` |  |
| POST | `/api/patients/:id/medication-reconciliation` | `chart.write` |  |
| GET | `/api/patients/:id/outcomes` | `clinical.read` |  |
| POST | `/api/patients/:id/outcomes` | `outcomes.write` | A score on a standard scale (scaleId: domain, name and unit come from the scale and the score must be in its range), or a free-text outcome (domain required). Optional: timepoint, patient-reported, the session or review it belongs to. |
| GET | `/api/patients/:id/portal-links` | `patients.view` |  |
| POST | `/api/patients/:id/portal-links` | `patients.register` |  |
| GET | `/api/patients/:id/prescribed-treatments` | `clinical.read` | GET /api/patients/:id/prescribed-treatments: the treatments written in the patient's prescriptions (not cancelled) with how many sessions were prescribed (times a day × days; none for "As required") and how many are booked, done or missed, so reception and therapists can see what is still to schedul |
| POST | `/api/patients/:id/prescriptions` | `prescriptions.write` |  |
| POST | `/api/patients/:id/prescriptions/:recordId/cancel` | `prescriptions.write` |  |
| POST | `/api/patients/:id/prescriptions/:recordId/shipping-documents` | `products.read` | POST /api/patients/:id/prescriptions/:recordId/shipping-documents { date?, sinceYear?, days, distributor?, items: [{ lineId, quantity, mfgDate?, bestBefore? }] } |
| GET | `/api/patients/:id/privacy` | `patients.view` |  |
| PUT | `/api/patients/:id/privacy` | `patients.register` |  |
| GET | `/api/patients/:id/problems` | `clinical.read` |  |
| POST | `/api/patients/:id/problems` | `chart.write` |  |
| GET | `/api/patients/:id/programmes` | `clinical.read` | ── A patient's programmes ────────────────────────────────────────────────── |
| POST | `/api/patients/:id/programmes` | `sessions.write` | POST /api/patients/:id/programmes { programmeId, startDate, therapistId?, price?, notes? } Books every therapy of the programme. A room or therapist that is taken (or blocked) at that time is left empty on that session and reported back, so the booking never fails half-way and the gaps can be fixed  |
| GET | `/api/patients/:id/progress` | `clinical.read` | GET /api/patients/:id/progress: every scored scale with its scores over time, baseline, latest and the change. |
| GET | `/api/patients/:id/referrals` | `clinical.read` |  |
| POST | `/api/patients/:id/referrals` | `chart.write` |  |
| GET | `/api/patients/:id/reviews` | `clinical.read` | GET /api/patients/:id/reviews: the patient's review points with how many scores were recorded at each. |
| POST | `/api/patients/:id/reviews` | `outcomes.write` | POST /api/patients/:id/reviews { startDate, weeks?: number[], enrolmentId? } plans the reviews from a start date; or { dueDate, label } adds a single review. |
| GET | `/api/patients/:id/timeline` | `clinical.read` |  |
| GET | `/api/patients/:id/timeline/:eventId` | `clinical.read` |  |
| GET | `/api/patients/:id/treatment-sessions` | `clinical.read` |  |
| POST | `/api/patients/:id/treatment-sessions` | `sessions.write` |  |
| GET | `/api/patients/export` | `users.manage` | GET /api/patients/export  -> CSV (UTF-8 with BOM so Excel shows č, ć, đ, š, ž), the same columns the import reads. |
| POST | `/api/patients/import` | `users.manage` | POST /api/patients/import  { rows: [{ uhid?, name, dob?, sex?, phone?, … }], dryRun?: boolean, skipDuplicates?: boolean } dryRun checks the rows and changes nothing; otherwise every row without an error is imported in one transaction. |
| GET | `/api/patients/possible-duplicates` | `patients.register` | GET /api/patients/possible-duplicates?name=&dob=&phone=&email=  Checked before registering a new patient. |

## pharmacy

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/pharmacy/adjustments` | `pharmacy.read` | GET /api/pharmacy/adjustments?from=&to=&stockId=: this location's adjustments, newest first. |
| GET | `/api/pharmacy/dispensed` | `pharmacy.read` | GET /api/pharmacy/dispensed?from&to&q&batch: every medicine line dispensed from this location's stock, newest first. q matches the patient (name or number), the medicine or the prescription number; batch finds every patient who received a batch (recall). Up to 2000 lines. |
| GET | `/api/pharmacy/queue` | `pharmacy.write` | Prescriptions waiting to be dispensed, oldest first, with each patient's active allergies for the safety check. |
| GET | `/api/pharmacy/stock` | `pharmacy.read` |  |
| POST | `/api/pharmacy/stock` | `pharmacy.write` |  |
| DELETE | `/api/pharmacy/stock/:id` | `pharmacy.write` |  |
| PUT | `/api/pharmacy/stock/:id` | `pharmacy.write` |  |
| POST | `/api/pharmacy/stock/:id/adjust` | `pharmacy.write` | POST /api/pharmacy/stock/:id/adjust { change, reason, note }: change is signed (−5 writes off five units). |

## portal

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/portal/privacy` | public | POST /api/portal/privacy { token, privacy }: the patient sets their contact and data-sharing preferences. |
| POST | `/api/portal/view` | public | POST /api/portal/view { token }: the patient's read-only summary (public; the private link's token is the credential). |

## portal-links

| Method | Path | Access | Notes |
|---|---|---|---|
| DELETE | `/api/portal-links/:id` | `patients.register` |  |

## prescription-treatments

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/prescription-treatments/:id/book` | `sessions.write` | POST /api/prescription-treatments/:id/book { startDate, times: ['09:00', …], durationMinutes, roomId?, therapistId?, sessionType?, sessions? } books the sessions of a prescribed treatment still to schedule, one per time a day from the start date. sessions: how many to book (default: all still to sch |

## prescriptions

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/prescriptions/:id/dispense` | `pharmacy.write` |  |
| POST | `/api/prescriptions/:id/review` | `pharmacy.write` | POST /api/prescriptions/:id/review { decision: VALIDATED \| QUERIED, note }: the pharmacist's check before dispensing. A query needs a note for the prescriber. Validating again after a query clears it. |
| GET | `/api/prescriptions/mine/waiting` | `prescriptions.write` | GET /api/prescriptions/mine/waiting: the signed-in prescriber's prescriptions not yet dispensed, those the pharmacist queried first (then oldest first), for the doctor's dashboard. Read-only: an issued prescription cannot be edited, so the doctor answers a query by writing a corrected one. |

## programmes

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/programmes` | signed in | ── Templates ─────────────────────────────────────────────────────────────── |
| POST | `/api/programmes` | `treatments.write` |  |
| PUT | `/api/programmes/:id` | `treatments.write` | PUT /api/programmes/:id  (the same body as POST; { active: false } alone removes it from use) |
| GET | `/api/programmes/ongoing` | `clinical.read` | ── Programmes running now at this location (Dashboard) ───────────────────── Active enrolments that have started; one that is past its end date but not yet closed is listed too (ended: true). |

## providers

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/providers` | `appointments.write` | Who an appointment can be booked with: doctors, then therapists (kind tells them apart). Doctors and therapists who work at the location the user is working in (staff with no location assigned count as working at the main one), with the departments they belong to. |

## purchase-orders

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/purchase-orders` | `pharmacy.read` | GET /api/purchase-orders?status=OPEN\|ALL: this location's orders, newest first. OPEN = still expecting goods. |
| POST | `/api/purchase-orders` | `pharmacy.write` | POST /api/purchase-orders { supplierId, orderDate?, expectedDate?, notes?, items: [{ medicineName, form, strength, quantity, unit, unitCost }] } |
| POST | `/api/purchase-orders/:id/${action}` | `pharmacy.write` |  |

## purchases

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/purchases` | `pharmacy.read` | GET /api/purchases?from=&to=: purchases received at this location, newest first, with their lines. |
| POST | `/api/purchases` | `pharmacy.write` | POST /api/purchases { supplierId, purchaseDate, supplierReference, notes, items: [{ medicineName, batchNo, expiryDate, quantity, unit, unitCost, salePrice, form, strength, reorderLevel, stockId? }] }. Each line is added to the matching batch at this location (same medicine and batch number), or beco |

## queue

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/queue` | `appointments.read` | Reception waiting queue: the day's appointments at this location with arrival and consultation times. ?from=&to= are the start and end of the clinic day in the browser's time zone (at most two days apart). |

## reception

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/reception/followups` | `appointments.read` |  |

## refund-requests

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/refund-requests` | `billing.read` | GET /api/refund-requests?status=REQUESTED\|ALL&patientId=: this location's requests, waiting ones first. |
| POST | `/api/refund-requests/:id/approve` | `billing.refund` | POST /api/refund-requests/:id/approve { note? }: a second person approves; the money is recorded as paid back now. |
| POST | `/api/refund-requests/:id/cancel` | `billing.write` | POST /api/refund-requests/:id/cancel: the person who asked withdraws the request. |
| POST | `/api/refund-requests/:id/reject` | `billing.refund` | POST /api/refund-requests/:id/reject { note }: a second person refuses, saying why. |

## reports

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/reports/kpi-settings` | `reports.read` | KPI targets and the meaningful change of each outcome scale. |
| PUT | `/api/reports/kpi-settings` | `reports.manage` |  |
| GET | `/api/reports/kpis` | `reports.read` |  |
| GET | `/api/reports/locations` | `reports.read` | GET /api/reports/locations?from&to: the key figures of every location the user works at, side by side. A Super Administrator sees every open location; others only the ones assigned to them. |
| GET | `/api/reports/outcomes` | `reports.read` | GET /api/reports/outcomes?from&to: the outcome summary in detail. For each scale: the totals, split by the programme the patient was on in the period and by the kind of sessions they had (Panchakarma, Yoga…), and the patients themselves (names only for users who may read clinical records). A patient |
| GET | `/api/reports/pharmacy` | `pharmacy.read` | GET /api/reports/pharmacy?from=&to=: stock value and expiry now, purchases and dispensing in the period. |

## resource-blocks

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/resource-blocks` | `appointments.read` | Availability: times a room (maintenance, cleaning) or a therapist (leave, training) cannot be booked. GET /api/resource-blocks?date=YYYY-MM-DD |
| POST | `/api/resource-blocks` | `sessions.write` | POST /api/resource-blocks { roomId \| userId, dateFrom, dateTo?, startTime?, endTime?, reason } One block per day from dateFrom to dateTo (at most 60 days), so leave of several days is one step. |
| DELETE | `/api/resource-blocks/:id` | `sessions.write` |  |

## reviews

| Method | Path | Access | Notes |
|---|---|---|---|
| PATCH | `/api/reviews/:id` | `outcomes.write` | PATCH /api/reviews/:id { status?, notes?, dueDate? } |
| GET | `/api/reviews/due` | `appointments.read` | GET /api/reviews/due?days=14: reviews still to do at this location, overdue first. kind SCALE is a scored review point; kind PLAN (only for users who can read clinical records) is an active treatment plan whose latest signed version has a review date in that window, for patients registered at this l |

## room-appointments

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/room-appointments` | `appointments.read` | GET /api/room-appointments?date=YYYY-MM-DD: appointments booked in a room at this location on that (clinic) day, with their clinic-local start and end, for the Room schedule. |

## rooms

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/rooms` | signed in | GET /api/rooms (?all=1 includes rooms no longer in use) |
| POST | `/api/rooms` | `treatments.write` |  |
| PUT | `/api/rooms/:id` | `treatments.write` |  |

## settings

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/settings/invoice` | `billing.read` |  |
| PUT | `/api/settings/invoice` | `users.manage` |  |
| DELETE | `/api/settings/invoice/location` | `users.manage` | DELETE /api/settings/invoice/location: this location goes back to the clinic-wide seller details. |
| GET | `/api/settings/overview` | signed in |  |
| GET | `/api/settings/patient-number` | `patients.view` |  |
| PUT | `/api/settings/patient-number` | `users.manage` |  |
| GET | `/api/settings/prescription` | `prescriptions.read` |  |
| PUT | `/api/settings/prescription` | `users.manage` |  |
| GET | `/api/settings/reviews` | `clinical.read` | Review schedule (weeks after the start of treatment). |
| PUT | `/api/settings/reviews` | `users.manage` |  |

## stats

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/stats/patients` | `patients.view` | Registration counts for the dashboard, computed over all patients (the directory list is capped at 100). |

## suppliers

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/suppliers` | `pharmacy.read` |  |
| POST | `/api/suppliers` | `pharmacy.write` |  |
| PUT | `/api/suppliers/:id` | `pharmacy.write` | PUT /api/suppliers/:id: edit, or { active } alone to stop / resume using the supplier. |

## system

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/api/system/backup` | `users.manage` |  |
| PUT | `/api/system/backup-policy` | `users.manage` | PUT { maxAgeDays }: how old the last backup may be before it is shown as overdue. |
| GET | `/api/system/backups` | `users.manage` | GET: the backup log, newest first (last 100). POST: record a backup made outside the EPR, or a restore drill. |
| POST | `/api/system/backups` | `users.manage` |  |
| GET | `/api/system/health` | `users.manage` |  |

## therapists

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/therapists` | signed in | GET /api/therapists: staff at this location who can be booked as the therapist of a session. |

## therapy-schedule

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/therapy-schedule` | `appointments.read` | GET /api/therapy-schedule?date=YYYY-MM-DD: every therapy session of the day, with patient, room and therapist. |

## treatment-master

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/treatment-master` | `treatments.read` | rate is the standard price; location_rate is this location's own price, when it has one. offered_here is false when the location the user works in does not offer the service (pick lists hide it; Treatment Master shows it). |
| POST | `/api/treatment-master` | `treatments.write` |  |
| DELETE | `/api/treatment-master/:id` | `treatments.delete` |  |
| PUT | `/api/treatment-master/:id` | `treatments.write` |  |
| PUT | `/api/treatment-master/:id/location-price` | `treatments.write` | PUT /api/treatment-master/:id/location-price { rate }: this location's own price; rate null/empty goes back to the standard rate. |
| PUT | `/api/treatment-master/:id/offered` | `treatments.write` | PUT /api/treatment-master/:id/offered { offered }: whether the location the user works in offers this service. |

## treatment-sessions

| Method | Path | Access | Notes |
|---|---|---|---|
| PATCH | `/api/treatment-sessions/:id` | `sessions.write` | PATCH /api/treatment-sessions/:id: change a planned session (move it, change room or therapist, cancel it, or record it as done). Completed and cancelled sessions are part of the record and stay as they are. |

## treatments

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/treatments/to-schedule` | `clinical.read` | GET /api/treatments/to-schedule: for the Dashboard, what doctors prescribed in the last 180 days for patients of this location that is not scheduled yet: treatment lines with sessions still to book ("As required" ones with none booked) and prescribed programmes nobody enrolled the patient in. Oldest |

## users

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/users` | `users.manage` |  |
| POST | `/api/users` | `users.manage` |  |
| PUT | `/api/users/:id` | `users.manage` |  |
| PUT | `/api/users/:id/departments` | `users.manage` | PUT /api/users/:id/departments { departmentIds: [...] } (may be empty). |
| PUT | `/api/users/:id/locations` | `users.manage` | PUT /api/users/:id/locations { locationIds: [...] }: where a staff member works. |
| POST | `/api/users/:id/reset-password` | `users.manage` |  |

## Waflo connector API

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/api/integration/v1/appointments/:id` | connector key (Waflo) |  |
| GET | `/api/integration/v1/doctors` | connector key (Waflo) |  |
| GET | `/api/integration/v1/doctors/:id/slots` | connector key (Waflo) |  |
| GET | `/api/integration/v1/events` | connector key (Waflo) |  |
| GET | `/api/integration/v1/health` | connector key (Waflo) |  |
| GET | `/api/integration/v1/patients/lookup` | connector key (Waflo) |  |
| GET | `/api/integration/v1/services` | connector key (Waflo) |  |
