/** Permission keys; the role lists live only on the server (server/permissions.js). */
export type Perm =
  | "patients.view" | "patients.register" | "clinical.read" | "clinical.write" | "chart.write" | "investigations.review" | "outcomes.write"
  | "sessions.write" | "allergies.read" | "allergies.write" | "medrec.read" | "prescriptions.read" | "prescriptions.write"
  | "discharge.write" | "templates.write" | "documents.read" | "documents.write" | "appointments.read" | "appointments.write"
  | "billing.read" | "billing.write" | "contacts.read" | "contacts.write" | "pharmacy.read" | "pharmacy.write"
  | "treatments.read" | "treatments.write" | "treatments.delete" | "integration.manage" | "users.manage" | "audit.read" | "intake.write" | "products.read" | "products.write" | "billing.refund" | "reports.read" | "reports.manage" | "patients.merge" | "patients.merge_approve";

export type Role =
  | "SUPER_ADMIN" | "DOCTOR" | "AYURVEDA_PHYSICIAN" | "RECEPTION" | "PHARMACIST" | "NURSE"
  | "PANCHAKARMA_THERAPIST" | "YOGA_THERAPIST" | "DIETITIAN" | "MANAGER" | "AUDITOR"
  | "MEDICAL_DIRECTOR" | "MODERN_MEDICAL_CONSULTANT" | "PHYSIOTHERAPIST" | "FINANCE";

/** A clinic location (Ayush Montenegro, Ayush London…). */
export interface ClinicLocation { id: string; name: string; code: string }
export interface SessionUser {
  id: string;
  username: string;
  name: string;
  roles: string[];
  permissions: Perm[];
  /** The location this session works in; rooms, schedules, appointments and invoices are those of this location. */
  location?: ClinicLocation | null;
  /** Every location the user may work in. */
  locations?: ClinicLocation[];
  /** True right after signing in when the user works at more than one location and must pick one. */
  chooseLocation?: boolean;
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: SessionUser;
}

export interface PatientSummary {
  /** The location the patient is registered at, when it is not the one the user works in. */
  other_location?: string | null;
  patient_id: string;
  uhid: string;
  name: string;
  dob: string | null;
  sex: string | null;
  phone: string | null;
  registered_at: string;
}

/** Shape of clinical_records.payload — INTEGRATED_CLINICAL_ASSESSMENT and NOTE sections share it. */
export interface ClinicalPayload {
  type?: string; text?: string;
  chiefComplaints?: string; hpi?: string; pastHistory?: string; familyHistory?: string;
  vitals?: Partial<Record<"bp" | "pulse" | "temp" | "spo2" | "height" | "weight" | "bmi" | "rr", string>>;
  modernDiagnosis?: string; prakriti?: string; vikriti?: string; agni?: string; ama?: string;
  ashtavidha?: string; ayurvedaDiagnosis?: string; modernFindings?: string; ayurvedaFindings?: string;
  /** One findings box (from Dec 2026); older records have modernFindings / ayurvedaFindings instead. */
  findings?: string;
  correlation?: string; integratedImpression?: string; goalsSafety?: string;
  differentialDiagnosis?: string;
  /** Bold, letter size… of the text fields above, by field name (lib/rich-text.ts). */
  textStyle?: import("./rich-text").TextStyle;
  /** Ashtavidha Pariksha, one entry per examination (nadi, mutra, mala, jihwa, shabda, sparsha, drik, akriti). */
  ashtavidhaParts?: Partial<Record<"nadi" | "mutra" | "mala" | "jihwa" | "shabda" | "sparsha" | "drik" | "akriti", string>>;
  koshta?: string; dhatu?: string; srotas?: string; ojas?: string; nidra?: string;
}

export interface ClinicalRecord {
  version?: number;
  amended_from?: string | null;
  amendment_reason?: string | null;
  signed_at?: string | null;
  encounter_id?: string | null;
  author_name?: string | null;
  record_id: string;
  section: string;
  payload: ClinicalPayload | null;
  created_at: string;
}

export interface RxMedicine { row_id?: string; form?: string | null; medicine_name: string; dose: string | null; frequency: string | null; instructions: string | null; route?: string | null; timing?: string | null; anupana?: string | null; duration?: string | null }
export interface RxTreatment { row_id?: string; treatment_name: string; frequency: string | null; duration: string | null }
export interface Prescription {
  prescription_id: string;
  prescription_no: string;
  prescribed_at: string;
  status: string;
  notes?: string | null;
  diagnosis?: string | null;
  language?: "en" | "me";
  medication_changes?: string | null;
  diet?: string | null;
  medicines?: RxMedicine[];
  treatments?: RxTreatment[];
  /** A programme (retreat) the doctor prescribed, copied by name and length; enrolled when programme_enrolment_id is set. */
  programme_id?: string | null;
  programme_name?: string | null;
  programme_days?: number | null;
  programme_start?: string | null;
  programme_notes?: string | null;
  programme_enrolment_id?: string | null;
}
/** An entry of the medicine master catalogue (GET /api/medicines). form is a prescription formulation key (FORMS). */
export interface Medicine {
  medicine_id: string; name: string; form: string | null; strength: string | null; unit: string | null; ingredients: string;
  category: string | null; notes: string | null; herbal_product_id: string | null; herbal_product_code: string | null; herbal_product_name: string | null;
  active: boolean; stock_batches: number; updated_at: string;
}
export interface PrescriptionText { letterhead: string; doctor: string; title: string; oralNote: string; advice: string }
export type PrescriptionSettings = Record<"en" | "me", PrescriptionText>;

export interface Encounter { encounter_id: string; encounter_type: string; status: string; started_at: string; ended_at: string | null }

export interface Patient extends PatientSummary {
  address?: string | null;
  /** True when the date of birth was estimated from an age (booked from the calendar with only an age). */
  dob_estimated?: boolean;
  encounters?: Encounter[];
  email: string | null;
  /** Active allergies; only sent to roles that may read them. */
  allergies?: { id: string; allergen: string; reaction: string | null; severity: string | null }[];
  /** Active red-flag alerts, most serious first. */
  alerts?: { alert_id: string; severity: "CRITICAL" | "WARNING"; category: string; title: string; details: string | null }[];
  clinicalRecords: ClinicalRecord[];
  prescriptions: Prescription[];
  letters?: unknown[];
  discharges?: unknown[];
  appointments?: unknown[];
  /** Duplicate records merged into this one; their old numbers still open it. */
  merged_records?: { patient_id: string; uhid: string; merged_at: string }[];
  /** Set when the record was opened by the id or number of a merged duplicate. */
  opened_as?: string | null;
}

export interface TimelineEvent { event_time: string; event_type: string; event_id: string; title: string | null; detail: string | null }
export interface Administration { id: string; administered_at: string | null; status: string; dose: string | null; notes: string | null; adverse_event: string | null; medicine_name: string | null; administered_by_name: string | null }
export interface VitalsPayload { bp?: string; pulse?: string; temp?: string; spo2?: string; height?: string; weight?: string; bmi?: string; rr?: string }
export interface Problem { id: string; problem: string; status: string; notes: string | null }
export interface Allergy { status?: string; id: string; allergen: string; reaction: string | null; severity: string | null }
export interface MedRec { id: string; medicine_name: string; dose: string | null; route: string | null; frequency: string | null }
export type InvestigationStatus = "REQUESTED" | "RESULTED" | "REVIEWED" | "CANCELLED";
/** An investigation: requested first, then its result, then reviewed by a doctor (or cancelled while requested). */
export interface Investigation {
  id: string; test_name: string; investigation_type?: string | null; result_summary: string | null; result_date?: string | null; requested_date?: string | null;
  status?: InvestigationStatus; urgency?: "ROUTINE" | "URGENT"; reason?: string | null; lab?: string | null; abnormal_flag?: boolean;
  ordered_by_name?: string | null; created_at?: string; document_id?: string | null;
  reviewed_by_name?: string | null; reviewed_at?: string | null; review_note?: string | null;
  result_by_name?: string | null; document_file_name?: string | null; document_title?: string | null;
  cancelled_by_name?: string | null; cancelled_at?: string | null; cancel_reason?: string | null;
}
export interface Outcome {
  id: string; domain: string; scale_name: string | null; score: number | string | null; narrative: string | null; assessment_date?: string; unit?: string | null;
  scale_id?: string | null; timepoint?: Timepoint | null; patient_reported?: boolean; review_label?: string | null; assessor_name?: string | null;
}
export type Timepoint = "BASELINE" | "BEFORE" | "AFTER" | "REVIEW" | "FOLLOW_UP";
/** A standard assessment scale (pain 0–10, WHO-5 wellbeing…). higher_is_better null: neither direction is better. */
export interface AssessmentScale {
  scale_id: string; name: string; domain: string; min_score: number | string; max_score: number | string; higher_is_better: boolean | null;
  unit: string | null; patient_reported: boolean; description: string | null; active: boolean;
}
export interface ReviewPoint {
  review_id: string; label: string; weeks: number | null; due_date: string; status: "DUE" | "DONE" | "CANCELLED"; notes: string | null; done_at: string | null;
  done_by_name?: string | null; programme_name?: string | null; location_name?: string; scores?: number;
}
export interface DueReview { review_id: string; kind?: "SCALE" | "PLAN"; label: string; due_date: string; patient_id: string; name: string; uhid: string; phone: string | null; overdue: boolean }
export interface ActiveAlert { alert_id: string; severity: "CRITICAL" | "WARNING"; category: string; title: string; created_at: string; patient_id: string; name: string; uhid: string }
export interface ScaleProgress {
  scale_id: string; name: string; domain: string; unit: string | null; min_score: number; max_score: number; higher_is_better: boolean | null;
  points: { id: string; date: string; score: number; timepoint: Timepoint | null; patient_reported: boolean; review_label: string | null }[];
  baseline: number; latest: number; change: number; improved: boolean | null;
}
export interface Referral { id: string; specialty: string | null; referred_to: string | null; status: string; reason: string | null }
export interface CarePlan { id: string; plan_type: string; review_date: string | null; status: string }
export interface TreatmentSession { id: string; session_date: string; start_time: string | null; end_time: string | null; status: string; procedure_notes: string | null; pre_assessment?: string | null; post_assessment?: string | null; tolerance?: string | null; adverse_event?: string | null; response?: string | null; materials?: string | null; practitioner_name?: string | null; treatment_name?: string | null; prescription_treatment_id?: string | null; room_id?: string | null; room_name?: string | null; therapist_id?: string | null; therapist_name?: string | null; enrolment_id?: string | null; programme_name?: string | null; session_type?: string | null; details?: Record<string, unknown> | null }
export interface TreatmentRoom { room_id: string; name: string; description: string | null; active: boolean; sort_order: number; department_id?: string | null; department_name?: string | null }
/** A clinic-wide department (Consultation, Panchakarma, Yoga…), with counts of its staff, rooms here and services. */
export interface Department { department_id: string; name: string; description: string | null; active: boolean; sort_order: number; staff: number; rooms: number; services: number }
export interface StaffMember { user_id: string; display_name: string }
/** One therapy session on the daily room schedule. */
export interface ScheduledSession {
  id: string; patient_id: string; patient_name: string; uhid: string; session_date: string; start_time: string | null; end_time: string | null; status: string;
  room_id: string | null; room_name: string | null; therapist_id: string | null; therapist_name: string | null; treatment_name: string | null; programme_name: string | null;
}
/** An appointment booked in a room on a day (GET /api/room-appointments), with clinic-local times. */
export interface RoomAppointment {
  appointment_id: string; patient_id: string; patient_name: string; uhid: string; type: string | null; reason: string | null; status: string;
  room_id: string; room_name: string; provider_name: string | null; start_time: string; end_time: string;
}
/** A time a room or a therapist cannot be booked (no times = all day). */
export interface ResourceBlock { block_id: string; room_id: string | null; room_name: string | null; user_id: string | null; user_name: string | null; block_date: string; start_time: string | null; end_time: string | null; reason: string }
export interface ProgrammeItem { item_id?: string; treatment_name: string; day_from: number; day_to: number; start_time: string; duration_minutes: number; room_id: string | null; room_name?: string | null }
/** A retreat or multi-day programme template. */
export interface Programme { programme_id: string; name: string; description: string | null; days: number; price: string | number | null; active: boolean; items: ProgrammeItem[] }
/** A patient enrolled in a programme, with attendance counted from its sessions. */
export interface ProgrammeEnrolment {
  enrolment_id: string; programme_id: string | null; prescription_id?: string | null; name: string; start_date: string; end_date: string; price: string | number | null; status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "STOPPED"; notes: string | null;
  total: number; completed: number; missed: number; planned: number; without_room: number;
  review_count?: number;
  last_review?: { reviewed_at: string; decision: ProgrammeReview["decision"]; tolerance: ProgrammeReview["tolerance"]; day_number: number; reviewed_by_name: string | null } | null;
}
/** A doctor review of a running programme (GET /api/patient-programmes/:id/reviews). */
export interface ProgrammeReview {
  review_id: string; day_number: number; tolerance: "GOOD" | "FAIR" | "POOR"; progress: string; decision: "CONTINUE" | "MODIFY" | "STOP";
  changes: { type: "STOP_THERAPY" | "REPLACE_THERAPY" | "ADD_THERAPY" | "STOP_PROGRAMME"; treatment?: string; with?: string; fromDate?: string; toDate?: string; startTime?: string; sessions: number }[];
  reviewed_at: string; reviewed_by_name: string | null;
}
export interface ProgrammeRemaining { treatment_name: string; planned: number; next_date: string; last_date: string; start_time: string | null }
export interface PatientDocument {
  id: string; document_type: string; file_name: string; uploaded_at: string;
  mime_type?: string | null; title?: string | null; report_date?: string | null; uploaded_by_name?: string | null;
}
export interface InvoiceParty { name: string; address?: string; city?: string; country?: string; pib?: string; pdv?: string }
export interface InvoiceSeller extends InvoiceParty { phone?: string; email?: string; bankAccount?: string; bankName?: string; swift?: string; place?: string }
export interface BillingAccount {
  id: string; invoice_number: string; total: number | string; status: string; account_date?: string; subtotal?: number | string; discount?: number | string; tax?: number | string;
  notes?: string | null; issued_at?: string | null; due_date?: string | null; period_from?: string | null; period_to?: string | null; place?: string | null;
  buyer?: InvoiceParty | null; seller?: InvoiceSeller | null; seq_no?: number | null;
  discount_reason?: string | null; invoice_discount_type?: "PCT" | "AMOUNT" | null; invoice_discount_value?: number | string | null;
  /** The final total typed in by staff, when the discount was given that way, and who made the invoice. */
  custom_total?: number | string | null; created_by_name?: string | null;
  paid?: number | string; refunded?: number | string; location_name?: string;
  fiscal_number?: string | null; fiscal_ikof?: string | null; fiscal_jikr?: string | null; created_at?: string;
}
export interface BillingItem {
  id: string; account_id: string; description: string; category: string | null; quantity: number | string; unit_price: number | string; amount: number | string;
  unit?: string | null; discount_pct?: number | string | null; vat_rate?: number | string | null; vat_amount?: number | string | null;
  invoice_discount?: number | string | null;
}

/** An invoice with a discount, from GET /api/finance/discounts. */
export interface DiscountRow {
  id: string; invoice_number: string; account_date: string; issued_at: string | null; subtotal: number; discount: number; total: number;
  discount_reason: string | null; invoice_discount_type: "PCT" | "AMOUNT" | null; invoice_discount_value: number | null;
  patient_id: string; patient_name: string; uhid: string | null; created_by_name: string | null; line_discount: number; whole_discount: number;
}
export interface InvoiceSettings { seller: InvoiceSeller; place: string; dueDays: number; defaultUnit: string; defaultVat: number | null; note: string; vatRates?: number[]; ownForLocation?: boolean; invoicePrefix?: string }
/** A signed discharge summary. Older rows used the second set of columns (final_diagnosis…); both are printed. */
export interface Discharge {
  id?: string; summary_date?: string; discharge_date?: string | null; admission_date?: string | null; created_at?: string; signed_at?: string | null;
  author_name?: string | null; followup_plan: string | null;
  admission_summary?: string | null; diagnoses?: unknown; procedures_data?: unknown; medicines?: unknown; treatment_course?: string | null;
  condition_at_discharge?: string | null; warnings?: string | null;
  reason?: string | null; final_diagnosis?: string | null; clinical_course?: string | null; procedures?: string | null; discharge_medicines?: string | null;
  diet_lifestyle?: string | null; warning_signs?: string | null; remarks?: string | null; attending_provider?: string | null;
}
export interface StockItem {
  stock_id: string;
  medicine_name: string; form: string | null; strength?: string | null; batch_no: string | null; expiry_date: string | null;
  quantity: number | string; unit: string | null; reorder_level: number | string; supplier?: string | null; location?: string | null;
  sale_price?: number | string | null; purchase_price?: number | string | null;
  /** The medicine list entry this batch belongs to, and its ingredients. */
  medicine_id?: string | null; medicine_ingredients?: string | null;
  low_stock?: boolean; expired?: boolean;
}
export interface TreatmentMaster {
  treatment_id: string; name: string; category: string | null;
  default_frequency: string | null; default_duration: string | null; instructions?: string | null;
  /** The safety note. */
  precautions?: string | null;
  rate?: number | string | null;
  /** This location's own price, when it has one. */
  location_rate?: number | string | null;
  department_id?: string | null; department_name?: string | null;
  /** False when the location the user works in does not offer this service. */
  offered_here?: boolean;
}
/** One pick-list entry for invoices: a treatment/consultation or a medicine, at its fixed rate. */
export interface CatalogItem { name: string; category?: string | null; rate: number | string | null; /** Medicines: the pharmacy stock unit (g, ml, capsules…). */ unit?: string | null; form?: string | null }
export interface BillingCatalog { treatments: CatalogItem[]; medicines: CatalogItem[] }
/** What the next invoice is filled in from: the prescriptions written since the last invoice (see GET /billable). */
export interface Billable {
  since: string | null;
  medicines: (CatalogItem & { quantity: number | string; form?: string | null; dose?: string | null; duration?: string | null; prescription_no?: string; dispensed?: boolean;
    /** The quantity is not in the unit the pharmacy prices it by, so there is no rate: what it is sold by, at what price. */
    check?: { unit: string | null; rate: number | string; /** The price is known; how many (jars) is not. */ count?: boolean } })[];
  sessions: (CatalogItem & { quantity: number | string; prescription_no?: string; frequency?: string | null; duration?: string | null })[];
}
export interface FollowUp { provider_user?: string | null; provider_name?: string | null; room_name?: string | null; appointment_id?: string; patient_id?: string; appointment_at: string; name: string; uhid: string; type: string | null; reason: string | null }
export interface InvoiceRow { id: string; invoice_number: string; account_date: string; status: string; total: number | string; payer_type: string | null; patient_id: string; name: string; uhid: string; fiscal_number?: string | null; buyer_name?: string | null; paid_net?: number | string }
export type PayMethod = "CASH" | "CARD" | "BANK" | "OTHER";
/** A payment received or money paid back against an invoice. */
export interface Receipt {
  receipt_id: string; receipt_number: string; kind: "PAYMENT" | "REFUND" | "DEPOSIT" | "DEPOSIT_RETURN"; amount: number | string; method: PayMethod | "DEPOSIT"; reference: string | null; reason: string | null;
  received_at: string; created_by_name?: string | null; invoice_number?: string; patient_name?: string; uhid?: string;
}
export interface DailyReceipts { date: string; receipts: Receipt[]; totals: { payments: number; refunds: number; net: number; byMethod: Record<PayMethod, { payments: number; refunds: number }>; deposits?: { received: number; returned: number; applied: number } } }
export interface FinanceSummary {
  from: string; to: string; invoices: number; invoiced: number; discounts: number; tax: number; received: number; refunded: number; refund_count: number; net: number;
  deposits_received?: number; deposits_returned?: number; deposits_applied?: number; deposits_held?: number;
  owed: { invoices: number; owed: number }; categories: { category: string; amount: number; quantity: number }[];
  /** Income per service (invoice lines grouped by description and category), largest first. */
  services?: { service: string; category: string; invoices: number; quantity: number; amount: number }[];
  months: { month: string; invoiced: number; received: number }[]; methods: { method: PayMethod; net: number }[];
}
/** Money still owed on open invoices, grouped by days since the invoice date (Finance → Money owed). */
export interface FinanceAgeing {
  buckets: { key: string; label: string; count: number; amount: number }[];
  invoices: { id: string; invoice_number: string | null; account_date: string; due_date: string | null; total: number; balance: number; days: number; overdue_days: number; bucket: string; patient_id: string; patient_name: string; uhid: string }[];
  total: number;
  overdue: number;
}
export interface InvoiceSummary { open_count: number; open_total: number | string; /** Still owed on open invoices (total less payments, plus refunds). */ open_owed?: number | string; invoiced_month: number | string; paid_month: number | string }
export interface AuditEntry { details?: Record<string, unknown> | null; ip_address?: string | null; audit_id?: number | string; event_time: string; action: string; table_name: string | null; record_id: string | null; username?: string | null; display_name?: string | null;
  /** Where the user was working; for a look at a record, the patient's location (and whether it is another one). */
  location_name?: string | null; patient_location_name?: string | null; patient_uhid?: string | null;
  /** Names for the ids in details and record_id (users, patients, rooms, programmes, departments, locations). */
  refs?: Record<string, string> }

/** A location as the administrator manages it. */
export interface LocationRecord { location_id: string; name: string; code: string; address: string | null; country: string | null; is_default: boolean; active: boolean; staff: number; invoice_prefix?: string | null }
/** GET /api/locations/:id/overview: one location's staff, rooms, services and counts. */
export interface LocationOverview {
  location: LocationRecord;
  staff: { user_id: string; display_name: string; username: string; roles: string[]; departments: string[]; assigned: boolean }[];
  rooms: { room_id: string; name: string; description: string | null; department: string | null }[];
  services: { treatment_id: string; name: string; category: string | null; department: string | null; rate: string | null; location_rate: string | null; offered: boolean }[];
  counts: { patients: number; upcoming_appointments: number; active_programmes: number };
}
export interface ManagedUser {
  /** Locations the user works at. */
  location_ids?: string[];
  /** Departments the user belongs to. */
  department_ids?: string[];
  user_id: string;
  username: string;
  display_name: string;
  active: boolean;
  created_at: string;
  roles: string[];
  last_login: string | null;
  /** Still using the old unsalted hash (e.g. the seeded dev accounts): the password should be reset. */
  legacy_password: boolean;
}

export interface CalAppt {
  appointment_id: string; patient_id: string; appointment_at: string; duration_minutes: number; type: string | null; reason: string | null;
  status: string; provider_user: string | null; provider_name: string | null; name: string; uhid: string;
  /** The room booked for it, if any (a room is never double-booked). */
  room_id?: string | null; room_name?: string | null;
  /** Set when booked with "repeat"; the rest of the series can be deleted together. */
  series_id?: string | null;
  /** "waflo" when booked online: it can be cancelled but not deleted. */
  external_source?: string | null;
  /** Present when this calendar item is a meeting or lunch rather than a patient appointment. */
  block?: CalendarBlock;
}

/** Time on the calendar that is not a patient visit: a meeting or lunch for one person, or the whole clinic (no provider). */
export interface CalendarBlock {
  block_id: string; kind: "MEETING" | "LUNCH"; title: string | null; provider_user: string | null; provider_name: string | null;
  starts_at: string; duration_minutes: number; series_id: string | null; note: string | null; created_at: string; created_by_name: string | null;
}

/** A pair of records that look like the same person (Duplicate patients page). */
export interface MergeCandidate {
  a_id: string; a_uhid: string; a_name: string; a_dob: string | null; a_phone: string | null; a_registered: string;
  b_id: string; b_uhid: string; b_name: string; b_dob: string | null; b_phone: string | null; b_registered: string;
  reasons: string[];
}
export interface MergeRecord {
  patient_id: string; uhid: string; name: string; dob: string | null; sex: string | null; phone: string | null; email: string | null;
  address: string | null; nationality: string | null; registered_at: string; archived_at: string | null; merged_into: string | null;
  /** Rows linked to the record, by table (only tables with any). */
  linked: Record<string, number>;
}
export interface MergeRequest {
  merge_id: string; keep_id: string; duplicate_id: string; keep_uhid: string; duplicate_uhid: string; keep_name: string; duplicate_name: string;
  reason: string; status: "REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";
  requested_by: string; requested_by_name: string; requested_at: string;
  decided_by: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
  moved: { records: Record<string, number>; filled: string[]; revokedPortalLinks: number } | null;
}

/** One appointment of the day on the reception waiting queue. */
export interface QueueEntry extends CalAppt {
  status: "SCHEDULED" | "CHECKED_IN" | "IN_CONSULTATION" | "COMPLETED" | "NO_SHOW" | string;
  checked_in_at: string | null; consultation_started_at: string | null; completed_at: string | null;
  dob: string | null; sex: string | null; red_flags: number; critical_flags: number;
}

/** One row of the stock adjustment ledger (GET /api/pharmacy/adjustments). */
export interface StockAdjustment {
  adjustment_id: string; stock_id: string; change: string; quantity_before: string; quantity_after: string;
  reason: string; note: string | null; created_at: string; created_by_name: string | null;
  medicine_name: string; form: string | null; strength: string | null; batch_no: string | null; unit: string | null;
}

/** One entry of a patient's deposit (advance payment) at a location. */
export interface DepositEntry {
  entry_id: string; entry_number: string | null; kind: "DEPOSIT" | "APPLIED" | "RETURNED"; amount: number | string; method: PayMethod | null;
  reference: string | null; note: string | null; created_at: string; created_by_name: string | null; invoice_number: string | null; receipt_number: string | null;
}
export interface PatientDeposits { balance: number; pendingReturns: number; entries: DepositEntry[] }
/** Money to be paid back (a refund on an invoice or a deposit return), waiting for or decided by a second person. */
/** A possible duplicate found after registration (e.g. a patient who registered on the intake tablet). */
export interface DuplicateFlag {
  flag_id: string; patient_id: string; uhid: string; name: string; source: string; created_at: string;
  matches: { patient_id: string; uhid: string; name: string; reasons: string[] }[];
}
export interface RefundRequest {
  request_id: string; kind: "INVOICE_REFUND" | "DEPOSIT_RETURN"; account_id: string | null; invoice_number: string | null; patient_id: string; patient_name: string; uhid: string;
  amount: number | string; method: PayMethod; reference: string | null; reason: string; status: "REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";
  requested_by: string; requested_by_name: string | null; requested_at: string; decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
  receipt_number: string | null; deposit_entry_number: string | null;
}

/** One medicine line handed out by the pharmacy, from GET /api/patients/:id/dispensing. */
export interface DispensedItem {
  id: string; dispensed_at: string; quantity: string | number;
  prescription_id: string; prescription_no: string; prescribed_at: string;
  prescribed_name: string; prescribed_form: string | null; dose: string | null; frequency: string | null; duration: string | null;
  medicine_name: string; form: string | null; strength: string | null; unit: string | null; batch_no: string | null; expiry_date: string | null;
  /** Mixed for this patient, so not from a stock batch. */
  mixed?: boolean;
  dispensed_by_name: string | null; location_name: string | null;
}
export interface DispensingHistory {
  items: DispensedItem[];
  waiting: { prescription_id: string; prescription_no: string; prescribed_at: string; review_status: string | null; prescriber_name: string | null; medicines: number }[];
}

/** One line of the pharmacy's dispensing log, from GET /api/pharmacy/dispensed. */
export interface DispensedLogLine {
  id: string; dispensed_at: string; quantity: string | number; prescription_id: string; prescription_no: string;
  patient_id: string; patient_name: string; uhid: string | null; stock_id: string | null; medicine_name: string; form: string | null;
  strength: string | null; unit: string | null; batch_no: string | null; expiry_date: string | null; prescribed_name: string; dispensed_by_name: string | null;
}
