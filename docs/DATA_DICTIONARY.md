# Data dictionary

_Generated 2026-12-16 from the database schema (migrations applied) by `server/gen-docs.mjs`. Do not edit by hand: change the source and regenerate._

Every table in the EPR database. Times are `timestamptz` (stored in UTC, shown in the clinic time zone); dates are calendar dates; money is `numeric(12,2)` in the clinic currency. PK = primary key, → = references.

## Tables

- [`allergies`](#allergies): Patient allergies and intolerances (shown as warnings).
- [`app_settings`](#app_settings): Clinic-wide settings stored as JSON by key (invoice details, review weeks, prescription text, clinical document templates…).
- [`appointment_changes`](#appointment_changes): History of every change to an appointment (time, doctor, length, status), with who and why.
- [`appointments`](#appointments): Booked visits per patient, location and doctor; series_id groups bookings made with repeat.
- [`assessment_scales`](#assessment_scales): Scored scales used to track progress (pain, sleep, WHO-5…), with ranges.
- [`audit_log`](#audit_log): Append-only log of who read or changed what, when and from where.
- [`backup_log`](#backup_log): Backups taken or checked, and restore drills (System health).
- [`billing_accounts`](#billing_accounts): Invoices: number/series, status, totals, location.
- [`billing_items`](#billing_items): Lines of an invoice.
- [`calendar_blocks`](#calendar_blocks): Staff time on the calendar that is not a patient visit (meeting, lunch) for one doctor/therapist or the whole clinic; it blocks bookings and online slots.
- [`care_plans`](#care_plans): Care plans and goals.
- [`chart_changes`](#chart_changes): Correction history of patient demographics, allergies and problems.
- [`clinical_drafts`](#clinical_drafts): Unsigned drafts of the structured clinical forms, saved automatically; one per patient, form and author; removed when the record is signed.
- [`clinical_notes`](#clinical_notes): Older free-text notes (kept for history).
- [`clinical_records`](#clinical_records): Signed clinical records: assessments, notes, vitals, with versions.
- [`departments`](#departments): Clinic-wide departments (Consultation, Panchakarma, Yoga…). Staff, treatment rooms and treatments can belong to one.
- [`deposit_entries`](#deposit_entries): Patient deposit money (append-only): deposits taken (DEP n/year), amounts used on invoices, and deposits paid back (DR n/year).
- [`deposit_year_sequence`](#deposit_year_sequence): Last deposit and deposit-return number used in each year.
- [`discharge_summaries`](#discharge_summaries): Discharge summaries.
- [`dispensing_items`](#dispensing_items): Batches and quantities handed over per prescription line (stock ledger).
- [`doctor_availability`](#doctor_availability): Online-booking settings per doctor (speciality, fee).
- [`doctor_hours`](#doctor_hours): Weekly working hours per doctor.
- [`doctor_leave`](#doctor_leave): Leave and absences of doctors.
- [`documents`](#documents): Uploaded patient files (metadata; files are in document storage).
- [`duplicate_flags`](#duplicate_flags): Possible duplicate patients found after registration (intake tablet), until merged or marked not a duplicate.
- [`encounters`](#encounters): Visits (OPD/IPD) that clinical entries attach to.
- [`enquiries`](#enquiries): Enquiries and leads before registration.
- [`exam_results`](#exam_results): Results of examination templates.
- [`exam_templates`](#exam_templates): Configurable examination forms.
- [`herbal_products`](#herbal_products): Herbal product catalogue.
- [`integration_idempotency`](#integration_idempotency): Waflo API idempotency keys.
- [`integration_keys`](#integration_keys): Waflo connector keys (hashed).
- [`integration_outbox`](#integration_outbox): Events waiting for / delivered to Waflo.
- [`integration_settings`](#integration_settings): Waflo integration settings and clinic currency.
- [`investigations`](#investigations): Lab and imaging orders and results.
- [`invoice_series_sequence`](#invoice_series_sequence): Invoice number counter per series and year.
- [`invoice_year_sequence`](#invoice_year_sequence): Invoice number counter per year (main series).
- [`letters`](#letters): Letters written for patients.
- [`locations`](#locations): Clinic locations (Montenegro, London…), invoice series prefix.
- [`medication_administration`](#medication_administration): Medicines given to in-patients.
- [`medication_reconciliation`](#medication_reconciliation): Medicines the patient already takes.
- [`medicine_master`](#medicine_master): Medicine catalogue.
- [`outcomes`](#outcomes): Outcome measures and scale scores, with timepoints.
- [`patient_alerts`](#patient_alerts): Red flags and alerts on a patient, until resolved.
- [`patient_contacts`](#patient_contacts): Next of kin and other contacts.
- [`patient_merges`](#patient_merges): Requests to merge a duplicate patient record into another, with reason, second-person approval and what moved.
- [`patient_number_sequence`](#patient_number_sequence): Patient number counter.
- [`patient_privacy`](#patient_privacy): Patient contact and data-sharing preferences (GDPR).
- [`patient_problems`](#patient_problems): Problem list / diagnoses.
- [`patient_programmes`](#patient_programmes): Programmes and retreats sold to a patient.
- [`patients`](#patients): Registered patients (demographics). Not updated directly: changes go through corrections.
- [`payments`](#payments): Older payment records.
- [`pharmacy_stock`](#pharmacy_stock): Medicine batches in stock per location (expiry, quantity, supplier).
- [`portal_links`](#portal_links): Private expiring links for the patient portal (only a hash of the token is stored).
- [`prescription_medicines`](#prescription_medicines): Medicines on a prescription.
- [`prescription_treatments`](#prescription_treatments): Therapies on a prescription.
- [`prescriptions`](#prescriptions): Prescriptions.
- [`programme_items`](#programme_items): Contents of a programme.
- [`programme_reviews`](#programme_reviews): Doctor reviews of a running programme: day, tolerance, progress, decision (continue, modify, stop) and the session changes it made. Append-only.
- [`programmes`](#programmes): Retreats and treatment programmes.
- [`purchase_items`](#purchase_items): Lines of a stock purchase (receipt from a supplier).
- [`purchase_order_items`](#purchase_order_items): Lines of a purchase order: medicine, quantity ordered and quantity received so far.
- [`purchase_order_year_sequence`](#purchase_order_year_sequence): Last purchase order number used in each year.
- [`purchase_orders`](#purchase_orders): Orders to suppliers (PO n/year): supplier, dates, status from ordered to received, closed or cancelled with a reason.
- [`purchase_year_sequence`](#purchase_year_sequence): Purchase number counter.
- [`purchases`](#purchases): Stock purchases from suppliers.
- [`receipt_year_sequence`](#receipt_year_sequence): Receipt number counter.
- [`receipts`](#receipts): Payments and refunds received against invoices.
- [`referrals`](#referrals): Referrals in and out.
- [`refund_requests`](#refund_requests): Refunds and deposit returns waiting for a second person to approve; who asked, who decided and when.
- [`resource_blocks`](#resource_blocks): Room/therapist blocks in the schedule.
- [`review_points`](#review_points): Planned progress reviews (2/4/12 weeks…).
- [`roles`](#roles): Staff roles.
- [`schema_migrations`](#schema_migrations): Applied database migrations and checksums.
- [`sessions`](#sessions): Staff sign-in sessions (location, expiry).
- [`stock_adjustments`](#stock_adjustments): Append-only ledger of stock write-offs and corrections (expired, damaged, lost, returned, count corrections, batch edits) with reason, quantity before and after, and who made it.
- [`suppliers`](#suppliers): Suppliers of medicines and products.
- [`system_errors`](#system_errors): Error log for monitoring (server failures and browser errors), kept 90 days.
- [`treatment_location_prices`](#treatment_location_prices): Treatment prices that differ at a location.
- [`treatment_location_unavailable`](#treatment_location_unavailable): Services (treatment master entries) that a location does not offer; every other service is offered everywhere.
- [`treatment_master`](#treatment_master): Treatments and therapies with standard prices.
- [`treatment_rooms`](#treatment_rooms): Therapy rooms.
- [`treatment_sessions`](#treatment_sessions): Therapy sessions given.
- [`uhid_year_sequence`](#uhid_year_sequence): Older patient-number counter.
- [`user_departments`](#user_departments): Which departments each staff member belongs to.
- [`user_locations`](#user_locations): Which locations a user works at.
- [`user_roles`](#user_roles): Roles of each user.
- [`users`](#users): Staff accounts.

### allergies

Patient allergies and intolerances (shown as warnings).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| allergen | text |  |  |  |
| reaction | text | yes |  |  |
| severity | text | yes |  |  |
| status | text | yes | 'ACTIVE'::text |  |
| recorded_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |

### app_settings

Clinic-wide settings stored as JSON by key (invoice details, review weeks, prescription text, clinical document templates…).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| key | text |  |  | PK |
| value | jsonb |  |  |  |
| updated_by | uuid | yes |  | → users.user_id |
| updated_at | timestamp with time zone |  | now() |  |

### appointment_changes

History of every change to an appointment (time, doctor, length, status), with who and why.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| change_id | uuid |  | gen_random_uuid() | PK |
| appointment_id | uuid |  |  | → appointments.appointment_id |
| changed_by | uuid | yes |  | → users.user_id |
| changed_at | timestamp with time zone |  | now() |  |
| old_at | timestamp with time zone | yes |  |  |
| new_at | timestamp with time zone | yes |  |  |
| old_provider | uuid | yes |  |  |
| new_provider | uuid | yes |  |  |
| old_duration | integer | yes |  |  |
| new_duration | integer | yes |  |  |
| old_status | text | yes |  |  |
| new_status | text | yes |  |  |
| reason | text | yes |  |  |

### appointments

Booked visits per patient, location and doctor; series_id groups bookings made with repeat.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| appointment_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| appointment_at | timestamp with time zone |  |  |  |
| provider_user | uuid | yes |  | → users.user_id |
| type | text | yes |  |  |
| reason | text | yes |  |  |
| reception_reminder | boolean |  | true |  |
| status | text |  | 'SCHEDULED'::text |  |
| created_by | uuid | yes |  | → users.user_id |
| duration_minutes | integer |  | 30 |  |
| external_source | text | yes |  |  |
| external_id | text | yes |  |  |
| mode | text | yes |  |  |
| integration_status | text | yes |  |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| checked_in_at | timestamp with time zone | yes |  |  |
| consultation_started_at | timestamp with time zone | yes |  |  |
| completed_at | timestamp with time zone | yes |  |  |
| series_id | uuid | yes |  |  |
| room_id | uuid | yes |  | → treatment_rooms.room_id |

### assessment_scales

Scored scales used to track progress (pain, sleep, WHO-5…), with ranges.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| scale_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| domain | text |  |  |  |
| min_score | numeric |  | 0 |  |
| max_score | numeric |  | 10 |  |
| higher_is_better | boolean | yes |  |  |
| unit | text | yes |  |  |
| patient_reported | boolean |  | false |  |
| description | text | yes |  |  |
| active | boolean |  | true |  |
| sort_order | integer |  | 0 |  |
| created_at | timestamp with time zone |  | now() |  |

### audit_log

Append-only log of who read or changed what, when and from where.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| audit_id | bigint |  | nextval('audit_log_audit_id_seq'::regclass) | PK |
| event_time | timestamp with time zone |  | now() |  |
| user_id | uuid | yes |  | → users.user_id |
| session_id | uuid | yes |  |  |
| action | text |  |  |  |
| table_name | text | yes |  |  |
| record_id | text | yes |  |  |
| ip_address | inet | yes |  |  |
| user_agent | text | yes |  |  |
| details | jsonb | yes |  |  |

### backup_log

Backups taken or checked, and restore drills (System health).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| log_id | uuid |  | gen_random_uuid() | PK |
| kind | text |  |  |  |
| taken_at | timestamp with time zone |  |  |  |
| recorded_by | uuid | yes |  | → users.user_id |
| file_name | text | yes |  |  |
| bytes | bigint | yes |  |  |
| stored_where | text | yes |  |  |
| verified | boolean | yes |  |  |
| note | text | yes |  |  |
| created_at | timestamp with time zone |  | now() |  |

### billing_accounts

Invoices: number/series, status, totals, location.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| account_date | date |  | CURRENT_DATE |  |
| payer_type | text | yes |  |  |
| invoice_number | text | yes |  |  |
| status | text | yes | 'OPEN'::text |  |
| subtotal | numeric | yes | 0 |  |
| discount | numeric | yes | 0 |  |
| tax | numeric | yes | 0 |  |
| total | numeric | yes | 0 |  |
| notes | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |
| seq_year | integer | yes |  |  |
| seq_no | integer | yes |  |  |
| issued_at | timestamp with time zone | yes |  |  |
| due_date | date | yes |  |  |
| period_from | date | yes |  |  |
| period_to | date | yes |  |  |
| place | text | yes |  |  |
| buyer | jsonb | yes |  |  |
| seller | jsonb | yes |  |  |
| fiscal_number | text | yes |  |  |
| fiscal_ikof | text | yes |  |  |
| fiscal_jikr | text | yes |  |  |
| appointment_id | uuid | yes |  | → appointments.appointment_id |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| seq_prefix | text |  | 'PR'::text |  |
| discount_reason | text | yes |  |  |
| invoice_discount_type | text | yes |  |  |
| invoice_discount_value | numeric | yes |  |  |

### billing_items

Lines of an invoice.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| account_id | uuid |  |  | → billing_accounts.id |
| description | text |  |  |  |
| category | text | yes |  |  |
| quantity | numeric | yes | 1 |  |
| unit_price | numeric | yes | 0 |  |
| amount | numeric | yes | 0 |  |
| created_at | timestamp with time zone | yes | now() |  |
| unit | text | yes |  |  |
| discount_pct | numeric |  | 0 |  |
| vat_rate | numeric | yes |  |  |
| vat_amount | numeric |  | 0 |  |
| invoice_discount | numeric |  | 0 |  |

### calendar_blocks

Staff time on the calendar that is not a patient visit (meeting, lunch) for one doctor/therapist or the whole clinic; it blocks bookings and online slots.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| block_id | uuid |  | gen_random_uuid() | PK |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| kind | text |  |  |  |
| title | text | yes |  |  |
| provider_user | uuid | yes |  | → users.user_id |
| starts_at | timestamp with time zone |  |  |  |
| duration_minutes | integer |  |  |  |
| series_id | uuid | yes |  |  |
| note | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| updated_by | uuid | yes |  | → users.user_id |
| updated_at | timestamp with time zone | yes |  |  |

### care_plans

Care plans and goals.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| plan_type | text | yes |  |  |
| goals | jsonb | yes |  |  |
| interventions | jsonb | yes |  |  |
| monitoring | jsonb | yes |  |  |
| review_date | date | yes |  |  |
| status | text | yes | 'ACTIVE'::text |  |
| author_id | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |

### chart_changes

Correction history of patient demographics, allergies and problems.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| change_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| resource | text |  |  |  |
| record_id | uuid |  |  |  |
| before_data | jsonb |  |  |  |
| after_data | jsonb |  |  |  |
| reason | text |  |  |  |
| changed_by | uuid |  |  | → users.user_id |
| changed_at | timestamp with time zone |  | now() |  |

### clinical_drafts

Unsigned drafts of the structured clinical forms, saved automatically; one per patient, form and author; removed when the record is signed.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| draft_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| section | text |  |  |  |
| user_id | uuid |  |  | → users.user_id |
| payload | jsonb |  |  |  |
| created_at | timestamp with time zone |  | now() |  |
| updated_at | timestamp with time zone |  | now() |  |

### clinical_notes

Older free-text notes (kept for history).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| note_type | text |  |  |  |
| note_text | text |  |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### clinical_records

Signed clinical records: assessments, notes, vitals, with versions.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| record_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| section | text |  |  |  |
| payload | jsonb |  |  |  |
| authored_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| version | integer |  | 1 |  |
| amended_from | uuid | yes |  | → clinical_records.record_id |
| amendment_reason | text | yes |  |  |
| signed_at | timestamp with time zone | yes |  |  |

### departments

Clinic-wide departments (Consultation, Panchakarma, Yoga…). Staff, treatment rooms and treatments can belong to one.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| department_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| description | text | yes |  |  |
| active | boolean |  | true |  |
| sort_order | integer |  | 0 |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### deposit_entries

Patient deposit money (append-only): deposits taken (DEP n/year), amounts used on invoices, and deposits paid back (DR n/year).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| entry_id | uuid |  | gen_random_uuid() | PK |
| entry_number | text | yes |  |  |
| patient_id | uuid |  |  | → patients.patient_id |
| location_id | uuid |  |  | → locations.location_id |
| kind | text |  |  |  |
| amount | numeric |  |  |  |
| method | text | yes |  |  |
| reference | text | yes |  |  |
| note | text | yes |  |  |
| account_id | uuid | yes |  | → billing_accounts.id |
| receipt_id | uuid | yes |  | → receipts.receipt_id |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### deposit_year_sequence

Last deposit and deposit-return number used in each year.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### discharge_summaries

Discharge summaries.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| discharge_id | uuid |  | gen_random_uuid() | PK |
| id | uuid | yes |  |  |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| summary_date | date | yes | CURRENT_DATE |  |
| admission_date | date | yes |  |  |
| discharge_date | date |  | CURRENT_DATE |  |
| attending_provider | text | yes |  |  |
| discharge_status | text | yes |  |  |
| reason | text | yes |  |  |
| final_diagnosis | text | yes |  |  |
| clinical_course | text | yes |  |  |
| procedures | text | yes |  |  |
| discharge_medicines | text | yes |  |  |
| diet_lifestyle | text | yes |  |  |
| followup_plan | text | yes |  |  |
| warning_signs | text | yes |  |  |
| remarks | text | yes |  |  |
| admission_summary | text | yes |  |  |
| diagnoses | jsonb | yes |  |  |
| procedures_data | jsonb | yes |  |  |
| medicines | jsonb | yes |  |  |
| treatment_course | text | yes |  |  |
| condition_at_discharge | text | yes |  |  |
| warnings | text | yes |  |  |
| signed_at | timestamp with time zone | yes |  |  |
| author_id | uuid | yes |  | → users.user_id |
| authored_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| version | integer |  | 1 |  |

### dispensing_items

Batches and quantities handed over per prescription line (stock ledger).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| prescription_id | uuid |  |  | → prescriptions.prescription_id |
| prescription_medicine_id | uuid |  |  | → prescription_medicines.row_id |
| stock_id | uuid |  |  | → pharmacy_stock.stock_id |
| quantity | numeric |  |  |  |
| dispensed_by | uuid |  |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### doctor_availability

Online-booking settings per doctor (speciality, fee).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| doctor_id | uuid |  |  | PK → users.user_id |
| speciality | text |  | ''::text |  |
| slot_minutes | integer |  | 30 |  |
| fee_minor | bigint |  | 0 |  |
| notice_minutes | integer |  | 0 |  |
| horizon_days | integer |  | 60 |  |

### doctor_hours

Weekly working hours per doctor.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| doctor_id | uuid |  |  | PK → doctor_availability.doctor_id |
| weekday | integer |  |  | PK |
| starts | time without time zone |  |  | PK |
| ends | time without time zone |  |  |  |
| is_break | boolean |  | false | PK |

### doctor_leave

Leave and absences of doctors.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| doctor_id | uuid |  |  | PK → doctor_availability.doctor_id |
| starts | timestamp with time zone |  |  | PK |
| ends | timestamp with time zone |  |  |  |
| reason | text |  | ''::text |  |

### documents

Uploaded patient files (metadata; files are in document storage).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| document_type | text |  | 'OTHER'::text |  |
| file_name | text |  |  |  |
| storage_key | text |  |  |  |
| mime_type | text | yes |  |  |
| uploaded_by | uuid | yes |  | → users.user_id |
| uploaded_at | timestamp with time zone |  | now() |  |
| title | text | yes |  |  |
| report_date | date | yes |  |  |

### duplicate_flags

Possible duplicate patients found after registration (intake tablet), until merged or marked not a duplicate.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| flag_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| matches | jsonb |  |  |  |
| source | text |  |  |  |
| created_at | timestamp with time zone |  | now() |  |
| resolved_at | timestamp with time zone | yes |  |  |
| resolved_by | uuid | yes |  | → users.user_id |
| resolution | text | yes |  |  |

### encounters

Visits (OPD/IPD) that clinical entries attach to.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| encounter_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_type | text |  |  |  |
| started_at | timestamp with time zone |  | now() |  |
| ended_at | timestamp with time zone | yes |  |  |
| provider_user | uuid | yes |  | → users.user_id |
| status | text |  | 'OPEN'::text |  |

### enquiries

Enquiries and leads before registration.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| phone_normalized | text |  |  |  |
| source | text |  |  |  |
| status | text |  |  |  |

### exam_results

Results of examination templates.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| template_id | uuid | yes |  | → exam_templates.id |
| findings | jsonb |  |  |  |
| examiner_id | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |

### exam_templates

Configurable examination forms.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| specialty | text | yes |  |  |
| fields | jsonb |  |  |  |
| active | boolean | yes | true |  |
| created_at | timestamp with time zone | yes | now() |  |

### herbal_products

Herbal product catalogue.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| code | text |  |  |  |
| code_key | text |  |  |  |
| name | text |  |  |  |
| product_type | text |  |  |  |
| ingredients | text |  | ''::text |  |
| product_use | text |  | ''::text |  |
| way_of_use | text |  | ''::text |  |
| manufacturer | text |  | ''::text |  |
| certificate | text |  | ''::text |  |
| msds | jsonb |  | '{}'::jsonb |  |
| active | boolean |  | true |  |
| updated_by | uuid | yes |  | → users.user_id |
| updated_at | timestamp with time zone |  | now() |  |

### integration_idempotency

Waflo API idempotency keys.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| key_id | uuid |  |  | PK → integration_keys.id |
| token | text |  |  | PK |
| fingerprint | text |  |  |  |
| status | integer | yes |  |  |
| response | jsonb | yes |  |  |
| created_at | timestamp with time zone |  | now() |  |

### integration_keys

Waflo connector keys (hashed).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| key_hash | bytea |  |  |  |
| prefix | text |  |  |  |
| scopes | _text |  |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| last_used_at | timestamp with time zone | yes |  |  |
| revoked_at | timestamp with time zone | yes |  |  |

### integration_outbox

Events waiting for / delivered to Waflo.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| event_id | uuid |  |  | PK |
| event_key | text | yes |  |  |
| payload | jsonb |  |  |  |
| created_at | timestamp with time zone |  | clock_timestamp() |  |
| attempts | integer |  | 0 |  |
| next_attempt | timestamp with time zone | yes | now() |  |
| delivered_at | timestamp with time zone | yes |  |  |
| last_code | text | yes |  |  |
| seq | bigint | yes |  |  |
| published_at | timestamp with time zone | yes |  |  |

### integration_settings

Waflo integration settings and clinic currency.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| singleton | boolean |  | true | PK |
| billing_currency | text |  | 'EUR'::text |  |
| currency_locked | boolean |  | false |  |
| default_country_code | text |  | '91'::text |  |
| timezone | text |  | 'Asia/Kolkata'::text |  |
| webhook_url | text | yes |  |  |
| encrypted_secret | bytea | yes |  |  |
| enabled | boolean |  | false |  |

### investigations

Lab and imaging orders and results.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| investigation_type | text | yes |  |  |
| test_name | text |  |  |  |
| requested_date | date | yes |  |  |
| result_date | date | yes |  |  |
| result_summary | text | yes |  |  |
| result_data | jsonb | yes |  |  |
| abnormal_flag | boolean | yes | false |  |
| ordered_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| status | text |  | 'REQUESTED'::text |  |
| urgency | text |  | 'ROUTINE'::text |  |
| reason | text | yes |  |  |
| lab | text | yes |  |  |
| document_id | uuid | yes |  | → documents.id |
| result_by | uuid | yes |  | → users.user_id |
| reviewed_by | uuid | yes |  | → users.user_id |
| reviewed_at | timestamp with time zone | yes |  |  |
| review_note | text | yes |  |  |
| cancelled_by | uuid | yes |  | → users.user_id |
| cancelled_at | timestamp with time zone | yes |  |  |
| cancel_reason | text | yes |  |  |

### invoice_series_sequence

Invoice number counter per series and year.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| prefix | text |  |  | PK |
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### invoice_year_sequence

Invoice number counter per year (main series).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### letters

Letters written for patients.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| letter_id | uuid |  | gen_random_uuid() | PK |
| id | uuid | yes |  |  |
| patient_id | uuid |  |  | → patients.patient_id |
| letter_type | text | yes |  |  |
| recipient | text | yes |  |  |
| subject | text | yes |  |  |
| body | text |  |  |  |
| authored_by | uuid | yes |  | → users.user_id |
| author_id | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| version | integer |  | 1 |  |
| language | text | yes |  |  |

### locations

Clinic locations (Montenegro, London…), invoice series prefix.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| location_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| code | text |  |  |  |
| address | text | yes |  |  |
| country | text | yes |  |  |
| is_default | boolean |  | false |  |
| active | boolean |  | true |  |
| sort_order | integer |  | 0 |  |
| created_at | timestamp with time zone |  | now() |  |
| invoice_prefix | text | yes |  |  |

### medication_administration

Medicines given to in-patients.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| prescription_medicine_id | uuid | yes |  | → prescription_medicines.row_id |
| patient_id | uuid |  |  | → patients.patient_id |
| scheduled_at | timestamp with time zone | yes |  |  |
| administered_at | timestamp with time zone | yes | now() |  |
| dose | text | yes |  |  |
| route | text | yes |  |  |
| administered_by | uuid | yes |  | → users.user_id |
| status | text |  | 'GIVEN'::text |  |
| response | text | yes |  |  |
| adverse_event | text | yes |  |  |
| notes | text | yes |  |  |
| created_at | timestamp with time zone |  | now() |  |

### medication_reconciliation

Medicines the patient already takes.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| medicine_name | text |  |  |  |
| dose | text | yes |  |  |
| route | text | yes |  |  |
| frequency | text | yes |  |  |
| source | text | yes |  |  |
| status | text | yes | 'ACTIVE'::text |  |
| reconciled_by | uuid | yes |  | → users.user_id |
| reconciled_at | timestamp with time zone | yes | now() |  |

### medicine_master

Medicine catalogue.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| medicine_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| form | text | yes |  |  |
| strength | text | yes |  |  |
| unit | text | yes |  |  |
| active | boolean |  | true |  |
| created_at | timestamp with time zone |  | now() |  |
| ingredients | text |  | ''::text |  |
| category | text | yes |  |  |
| notes | text | yes |  |  |
| herbal_product_id | uuid | yes |  | → herbal_products.id |
| updated_at | timestamp with time zone |  | now() |  |

### outcomes

Outcome measures and scale scores, with timepoints.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| assessment_date | date | yes | CURRENT_DATE |  |
| domain | text |  |  |  |
| scale_name | text | yes |  |  |
| score | numeric | yes |  |  |
| unit | text | yes |  |  |
| narrative | text | yes |  |  |
| assessor_id | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| scale_id | uuid | yes |  | → assessment_scales.scale_id |
| timepoint | text | yes |  |  |
| patient_reported | boolean |  | false |  |
| session_id | uuid | yes |  | → treatment_sessions.id |
| review_id | uuid | yes |  | → review_points.review_id |

### patient_alerts

Red flags and alerts on a patient, until resolved.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| alert_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| severity | text |  | 'CRITICAL'::text |  |
| category | text |  | 'RED_FLAG'::text |  |
| title | text |  |  |  |
| details | text | yes |  |  |
| active | boolean |  | true |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| resolved_by | uuid | yes |  | → users.user_id |
| resolved_at | timestamp with time zone | yes |  |  |
| resolution | text | yes |  |  |

### patient_contacts

Next of kin and other contacts.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| contact_type | text | yes |  |  |
| contact_date | timestamp with time zone | yes | now() |  |
| subject | text | yes |  |  |
| notes | text | yes |  |  |
| outcome | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |

### patient_merges

Requests to merge a duplicate patient record into another, with reason, second-person approval and what moved.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| merge_id | uuid |  | gen_random_uuid() | PK |
| keep_id | uuid |  |  | → patients.patient_id |
| duplicate_id | uuid |  |  | → patients.patient_id |
| keep_uhid | text |  |  |  |
| duplicate_uhid | text |  |  |  |
| reason | text |  |  |  |
| status | text |  | 'REQUESTED'::text |  |
| requested_by | uuid |  |  | → users.user_id |
| requested_at | timestamp with time zone |  | now() |  |
| decided_by | uuid | yes |  | → users.user_id |
| decided_at | timestamp with time zone | yes |  |  |
| decision_note | text | yes |  |  |
| moved | jsonb | yes |  |  |

### patient_number_sequence

Patient number counter.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | boolean |  | true | PK |
| last_number | bigint |  | 0 |  |

### patient_privacy

Patient contact and data-sharing preferences (GDPR).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| patient_id | uuid |  |  | PK → patients.patient_id |
| contact_email | boolean |  | true |  |
| contact_sms | boolean |  | true |  |
| contact_phone | boolean |  | true |  |
| reminders | boolean |  | true |  |
| marketing | boolean |  | false |  |
| share_with_gp | boolean |  | false |  |
| research | boolean |  | false |  |
| photos | boolean |  | false |  |
| notes | text | yes |  |  |
| updated_by | uuid | yes |  | → users.user_id |
| updated_at | timestamp with time zone |  | now() |  |
| updated_via | text |  | 'STAFF'::text |  |

### patient_problems

Problem list / diagnoses.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| problem | text |  |  |  |
| type | text | yes | 'ACTIVE'::text |  |
| onset_date | date | yes |  |  |
| status | text | yes | 'ACTIVE'::text |  |
| notes | text | yes |  |  |
| recorded_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |

### patient_programmes

Programmes and retreats sold to a patient.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| enrolment_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| programme_id | uuid | yes |  | → programmes.programme_id |
| name | text |  |  |  |
| start_date | date |  |  |  |
| end_date | date |  |  |  |
| price | numeric | yes |  |  |
| status | text |  | 'ACTIVE'::text |  |
| notes | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| prescription_id | uuid | yes |  | → prescriptions.prescription_id |

### patients

Registered patients (demographics). Not updated directly: changes go through corrections.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| patient_id | uuid |  | gen_random_uuid() | PK |
| uhid | text |  | generate_ayush_uhid() |  |
| name | text |  |  |  |
| dob | date | yes |  |  |
| sex | text | yes |  |  |
| phone | text | yes |  |  |
| email | text | yes |  |  |
| nationality | text | yes |  |  |
| blood_group | text | yes |  |  |
| insurance | text | yes |  |  |
| emergency_contact | text | yes |  |  |
| referral | text | yes |  |  |
| primary_physician | text | yes |  |  |
| address | text | yes |  |  |
| registered_at | timestamp with time zone |  | now() |  |
| registration_user | uuid | yes |  | → users.user_id |
| archived_at | timestamp with time zone | yes |  |  |
| phone_normalized | text | yes |  |  |
| external_source | text | yes |  |  |
| external_id | text | yes |  |  |
| location_id | uuid | yes | default_location_id() | → locations.location_id |
| merged_into | uuid | yes |  | → patients.patient_id |
| merged_at | timestamp with time zone | yes |  |  |
| dob_estimated | boolean |  | false |  |

### payments

Older payment records.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| payment_id | text |  |  | PK |
| appointment_id | uuid |  |  | → appointments.appointment_id |
| invoice_id | uuid |  |  | → billing_accounts.id |
| amount_minor | bigint |  |  |  |
| currency | text |  |  |  |
| reference | text | yes |  |  |
| paid_at | timestamp with time zone |  |  |  |

### pharmacy_stock

Medicine batches in stock per location (expiry, quantity, supplier).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| stock_id | uuid |  | gen_random_uuid() | PK |
| medicine_id | uuid | yes |  | → medicine_master.medicine_id |
| medicine_name | text |  |  |  |
| form | text | yes |  |  |
| strength | text | yes |  |  |
| batch_no | text | yes |  |  |
| expiry_date | date | yes |  |  |
| quantity | numeric |  | 0 |  |
| unit | text | yes |  |  |
| reorder_level | numeric |  | 0 |  |
| supplier | text | yes |  |  |
| purchase_price | numeric | yes |  |  |
| location | text | yes |  |  |
| active | boolean |  | true |  |
| updated_at | timestamp with time zone |  | now() |  |
| sale_price | numeric | yes |  |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| supplier_id | uuid | yes |  | → suppliers.supplier_id |

### portal_links

Private expiring links for the patient portal (only a hash of the token is stored).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| link_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| token_hash | text |  |  |  |
| location_id | uuid | yes |  | → locations.location_id |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| expires_at | timestamp with time zone |  |  |  |
| revoked_at | timestamp with time zone | yes |  |  |
| revoked_by | uuid | yes |  | → users.user_id |
| last_used_at | timestamp with time zone | yes |  |  |
| use_count | integer |  | 0 |  |

### prescription_medicines

Medicines on a prescription.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| row_id | uuid |  | gen_random_uuid() | PK |
| prescription_id | uuid |  |  | → prescriptions.prescription_id |
| medicine_name | text |  |  |  |
| form | text | yes |  |  |
| dose | text | yes |  |  |
| route | text | yes |  |  |
| frequency | text | yes |  |  |
| duration | text | yes |  |  |
| timing | text | yes |  |  |
| anupana | text | yes |  |  |
| indication | text | yes |  |  |
| instructions | text | yes |  |  |
| sort_order | integer |  | 0 |  |

### prescription_treatments

Therapies on a prescription.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| row_id | uuid |  | gen_random_uuid() | PK |
| prescription_id | uuid |  |  | → prescriptions.prescription_id |
| treatment_name | text |  |  |  |
| frequency | text | yes |  |  |
| duration | text | yes |  |  |
| practitioner | text | yes |  |  |
| instructions | text | yes |  |  |
| precautions | text | yes |  |  |
| sort_order | integer |  | 0 |  |

### prescriptions

Prescriptions.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| prescription_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| prescribed_at | timestamp with time zone |  | now() |  |
| prescriber_user | uuid | yes |  | → users.user_id |
| status | text |  | 'ISSUED'::text |  |
| notes | text | yes |  |  |
| prescription_no | text |  | ('RX-'::text \|\| to_char(clock_timestamp(), 'YYYYMMDDHH24MI |  |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| cancelled_at | timestamp with time zone | yes |  |  |
| cancelled_by | uuid | yes |  | → users.user_id |
| cancellation_reason | text | yes |  |  |
| diagnosis | text | yes |  |  |
| language | text |  | 'en'::text |  |
| medication_changes | text | yes |  |  |
| diet | text | yes |  |  |
| review_status | text | yes |  |  |
| reviewed_by | uuid | yes |  | → users.user_id |
| reviewed_at | timestamp with time zone | yes |  |  |
| review_note | text | yes |  |  |
| programme_id | uuid | yes |  | → programmes.programme_id |
| programme_name | text | yes |  |  |
| programme_days | integer | yes |  |  |
| programme_start | date | yes |  |  |
| programme_notes | text | yes |  |  |

### programme_items

Contents of a programme.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| item_id | uuid |  | gen_random_uuid() | PK |
| programme_id | uuid |  |  | → programmes.programme_id |
| treatment_name | text |  |  |  |
| day_from | integer |  |  |  |
| day_to | integer |  |  |  |
| start_time | time without time zone |  |  |  |
| duration_minutes | integer |  |  |  |
| room_id | uuid | yes |  | → treatment_rooms.room_id |
| sort_order | integer |  | 0 |  |

### programme_reviews

Doctor reviews of a running programme: day, tolerance, progress, decision (continue, modify, stop) and the session changes it made. Append-only.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| review_id | uuid |  | gen_random_uuid() | PK |
| enrolment_id | uuid |  |  | → patient_programmes.enrolment_id |
| patient_id | uuid |  |  | → patients.patient_id |
| day_number | integer |  |  |  |
| tolerance | text |  |  |  |
| progress | text |  |  |  |
| decision | text |  |  |  |
| changes | jsonb |  | '[]'::jsonb |  |
| reviewed_by | uuid |  |  | → users.user_id |
| reviewed_at | timestamp with time zone |  | now() |  |

### programmes

Retreats and treatment programmes.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| programme_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| description | text | yes |  |  |
| days | integer |  |  |  |
| price | numeric | yes |  |  |
| active | boolean |  | true |  |
| created_at | timestamp with time zone |  | now() |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |

### purchase_items

Lines of a stock purchase (receipt from a supplier).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| item_id | uuid |  | gen_random_uuid() | PK |
| purchase_id | uuid |  |  | → purchases.purchase_id |
| stock_id | uuid | yes |  | → pharmacy_stock.stock_id |
| medicine_name | text |  |  |  |
| form | text | yes |  |  |
| batch_no | text | yes |  |  |
| expiry_date | date | yes |  |  |
| quantity | numeric |  |  |  |
| unit | text | yes |  |  |
| unit_cost | numeric | yes |  |  |
| sale_price | numeric | yes |  |  |
| amount | numeric |  | 0 |  |
| po_item_id | uuid | yes |  | → purchase_order_items.po_item_id |

### purchase_order_items

Lines of a purchase order: medicine, quantity ordered and quantity received so far.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| po_item_id | uuid |  | gen_random_uuid() | PK |
| po_id | uuid |  |  | → purchase_orders.po_id |
| medicine_name | text |  |  |  |
| form | text | yes |  |  |
| strength | text | yes |  |  |
| quantity | numeric |  |  |  |
| unit | text | yes |  |  |
| unit_cost | numeric | yes |  |  |
| received_quantity | numeric |  | 0 |  |
| sort_order | integer |  | 0 |  |

### purchase_order_year_sequence

Last purchase order number used in each year.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### purchase_orders

Orders to suppliers (PO n/year): supplier, dates, status from ordered to received, closed or cancelled with a reason.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| po_id | uuid |  | gen_random_uuid() | PK |
| po_number | text |  |  |  |
| supplier_id | uuid |  |  | → suppliers.supplier_id |
| location_id | uuid |  |  | → locations.location_id |
| order_date | date |  | CURRENT_DATE |  |
| expected_date | date | yes |  |  |
| status | text |  | 'ORDERED'::text |  |
| total | numeric |  | 0 |  |
| notes | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| ended_by | uuid | yes |  | → users.user_id |
| ended_at | timestamp with time zone | yes |  |  |
| end_reason | text | yes |  |  |

### purchase_year_sequence

Purchase number counter.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### purchases

Stock purchases from suppliers.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| purchase_id | uuid |  | gen_random_uuid() | PK |
| purchase_number | text |  |  |  |
| supplier_id | uuid | yes |  | → suppliers.supplier_id |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| purchase_date | date |  | CURRENT_DATE |  |
| supplier_reference | text | yes |  |  |
| total | numeric |  | 0 |  |
| notes | text | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |
| po_id | uuid | yes |  | → purchase_orders.po_id |

### receipt_year_sequence

Receipt number counter.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | integer |  | 0 |  |

### receipts

Payments and refunds received against invoices.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| receipt_id | uuid |  | gen_random_uuid() | PK |
| receipt_number | text |  |  |  |
| account_id | uuid |  |  | → billing_accounts.id |
| patient_id | uuid |  |  | → patients.patient_id |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| kind | text |  |  |  |
| amount | numeric |  |  |  |
| method | text |  |  |  |
| reference | text | yes |  |  |
| reason | text | yes |  |  |
| received_at | timestamp with time zone |  | now() |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### referrals

Referrals in and out.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| encounter_id | uuid | yes |  | → encounters.encounter_id |
| referred_to | text | yes |  |  |
| specialty | text | yes |  |  |
| reason | text | yes |  |  |
| urgency | text | yes |  |  |
| status | text | yes | 'PENDING'::text |  |
| referral_date | date | yes | CURRENT_DATE |  |
| followup_date | date | yes |  |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone | yes | now() |  |

### refund_requests

Refunds and deposit returns waiting for a second person to approve; who asked, who decided and when.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| request_id | uuid |  | gen_random_uuid() | PK |
| kind | text |  |  |  |
| account_id | uuid | yes |  | → billing_accounts.id |
| patient_id | uuid |  |  | → patients.patient_id |
| location_id | uuid |  |  | → locations.location_id |
| amount | numeric |  |  |  |
| method | text |  |  |  |
| reference | text | yes |  |  |
| reason | text |  |  |  |
| status | text |  | 'REQUESTED'::text |  |
| requested_by | uuid |  |  | → users.user_id |
| requested_at | timestamp with time zone |  | now() |  |
| decided_by | uuid | yes |  | → users.user_id |
| decided_at | timestamp with time zone | yes |  |  |
| decision_note | text | yes |  |  |
| receipt_id | uuid | yes |  | → receipts.receipt_id |
| deposit_entry_id | uuid | yes |  | → deposit_entries.entry_id |

### resource_blocks

Room/therapist blocks in the schedule.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| block_id | uuid |  | gen_random_uuid() | PK |
| room_id | uuid | yes |  | → treatment_rooms.room_id |
| user_id | uuid | yes |  | → users.user_id |
| block_date | date |  |  |  |
| start_time | time without time zone | yes |  |  |
| end_time | time without time zone | yes |  |  |
| reason | text |  | ''::text |  |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### review_points

Planned progress reviews (2/4/12 weeks…).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| review_id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| enrolment_id | uuid | yes |  | → patient_programmes.enrolment_id |
| label | text |  |  |  |
| weeks | integer | yes |  |  |
| due_date | date |  |  |  |
| status | text |  | 'DUE'::text |  |
| notes | text | yes |  |  |
| done_at | timestamp with time zone | yes |  |  |
| done_by | uuid | yes |  | → users.user_id |
| created_by | uuid | yes |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### roles

Staff roles.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_id | integer |  | nextval('roles_role_id_seq'::regclass) | PK |
| name | text |  |  |  |

### schema_migrations

Applied database migrations and checksums.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| name | text |  |  | PK |
| checksum | text |  |  |  |
| applied_at | timestamp with time zone |  | now() |  |

### sessions

Staff sign-in sessions (location, expiry).

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| session_id | uuid |  | gen_random_uuid() | PK |
| user_id | uuid |  |  | → users.user_id |
| token_hash | text |  |  |  |
| created_at | timestamp with time zone |  | now() |  |
| expires_at | timestamp with time zone |  |  |  |
| logout_at | timestamp with time zone | yes |  |  |
| ip_address | inet | yes |  |  |
| user_agent | text | yes |  |  |
| location_id | uuid | yes |  | → locations.location_id |

### stock_adjustments

Append-only ledger of stock write-offs and corrections (expired, damaged, lost, returned, count corrections, batch edits) with reason, quantity before and after, and who made it.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| adjustment_id | uuid |  | gen_random_uuid() | PK |
| stock_id | uuid |  |  | → pharmacy_stock.stock_id |
| location_id | uuid |  |  | → locations.location_id |
| change | numeric |  |  |  |
| quantity_before | numeric |  |  |  |
| quantity_after | numeric |  |  |  |
| reason | text |  |  |  |
| note | text | yes |  |  |
| created_by | uuid |  |  | → users.user_id |
| created_at | timestamp with time zone |  | now() |  |

### suppliers

Suppliers of medicines and products.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| supplier_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| contact_person | text | yes |  |  |
| phone | text | yes |  |  |
| email | text | yes |  |  |
| address | text | yes |  |  |
| tax_number | text | yes |  |  |
| notes | text | yes |  |  |
| active | boolean |  | true |  |
| created_at | timestamp with time zone |  | now() |  |

### system_errors

Error log for monitoring (server failures and browser errors), kept 90 days.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| error_id | bigint |  | nextval('system_errors_error_id_seq'::regclass) | PK |
| occurred_at | timestamp with time zone |  | now() |  |
| source | text |  |  |  |
| method | text | yes |  |  |
| path | text | yes |  |  |
| message | text |  |  |  |
| detail | text | yes |  |  |
| request_id | text | yes |  |  |
| user_id | uuid | yes |  | → users.user_id |

### treatment_location_prices

Treatment prices that differ at a location.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| treatment_id | uuid |  |  | PK → treatment_master.treatment_id |
| location_id | uuid |  |  | PK → locations.location_id |
| rate | numeric |  |  |  |
| updated_by | uuid | yes |  | → users.user_id |
| updated_at | timestamp with time zone |  | now() |  |

### treatment_location_unavailable

Services (treatment master entries) that a location does not offer; every other service is offered everywhere.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| treatment_id | uuid |  |  | PK → treatment_master.treatment_id |
| location_id | uuid |  |  | PK → locations.location_id |
| set_by | uuid | yes |  | → users.user_id |
| set_at | timestamp with time zone |  | now() |  |

### treatment_master

Treatments and therapies with standard prices.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| treatment_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| category | text | yes |  |  |
| default_frequency | text | yes |  |  |
| default_duration | text | yes |  |  |
| practitioner | text | yes |  |  |
| instructions | text | yes |  |  |
| precautions | text | yes |  |  |
| active | boolean |  | true |  |
| created_at | timestamp with time zone |  | now() |  |
| rate | numeric | yes |  |  |
| department_id | uuid | yes |  | → departments.department_id |

### treatment_rooms

Therapy rooms.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| room_id | uuid |  | gen_random_uuid() | PK |
| name | text |  |  |  |
| description | text | yes |  |  |
| active | boolean |  | true |  |
| sort_order | integer |  | 0 |  |
| created_at | timestamp with time zone |  | now() |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| department_id | uuid | yes |  | → departments.department_id |

### treatment_sessions

Therapy sessions given.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | uuid |  | gen_random_uuid() | PK |
| patient_id | uuid |  |  | → patients.patient_id |
| prescription_treatment_id | uuid | yes |  | → prescription_treatments.row_id |
| session_date | date |  | CURRENT_DATE |  |
| start_time | time without time zone | yes |  |  |
| end_time | time without time zone | yes |  |  |
| practitioner_id | uuid | yes |  | → users.user_id |
| pre_assessment | text | yes |  |  |
| procedure_notes | text | yes |  |  |
| materials | text | yes |  |  |
| tolerance | text | yes |  |  |
| adverse_event | text | yes |  |  |
| post_assessment | text | yes |  |  |
| response | text | yes |  |  |
| status | text |  | 'COMPLETED'::text |  |
| created_at | timestamp with time zone |  | now() |  |
| room_id | uuid | yes |  | → treatment_rooms.room_id |
| therapist_id | uuid | yes |  | → users.user_id |
| enrolment_id | uuid | yes |  | → patient_programmes.enrolment_id |
| treatment_name | text | yes |  |  |
| location_id | uuid |  | default_location_id() | → locations.location_id |
| session_type | text | yes |  |  |
| details | jsonb | yes |  |  |

### uhid_year_sequence

Older patient-number counter.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| year | integer |  |  | PK |
| last_number | bigint |  | 0 |  |

### user_departments

Which departments each staff member belongs to.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | uuid |  |  | PK → users.user_id |
| department_id | uuid |  |  | PK → departments.department_id |

### user_locations

Which locations a user works at.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | uuid |  |  | PK → users.user_id |
| location_id | uuid |  |  | PK → locations.location_id |

### user_roles

Roles of each user.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | uuid |  |  | PK → users.user_id |
| role_id | integer |  |  | PK → roles.role_id |

### users

Staff accounts.

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | uuid |  | gen_random_uuid() | PK |
| username | text |  |  |  |
| display_name | text |  |  |  |
| password_hash | text |  |  |  |
| active | boolean |  | true |  |
| created_at | timestamp with time zone |  | now() |  |
