/** Plain-language names for audit action codes (the code itself is kept in the CSV export). */
export const AUDIT_ACTIONS: Record<string, string> = {
  VIEW_PATIENT: "Opened patient chart", VIEW_PATIENT_MODULE: "Viewed patient module", VIEW_DATA_QUALITY: "Viewed patient details to check",
  VIEW_CORRECTIONS: "Viewed correction history", VIEW_ENCOUNTERS: "Viewed visits",
  CORRECT_CHART: "Corrected chart", AMEND_CLINICAL_RECORD: "Signed record amendment",
  START_VISIT: "Started visit", CLOSE_VISIT: "Closed visit", CANCEL_PRESCRIPTION: "Cancelled prescription",
  LOGIN_SUCCESS: "Signed in", LOGIN_FAILURE: "Failed sign-in", SESSION_CREATED: "Session started", LOGOUT: "Signed out",
  PASSWORD_CHANGED: "Changed own password", RESET_PASSWORD: "Reset a user's password",
  CREATE_USER: "Created user", UPDATE_USER: "Updated user", DEACTIVATE_USER: "Deactivated user", ACTIVATE_USER: "Reactivated user",
  CREATE_PATIENT: "Registered patient", VIEW_TIMELINE: "Viewed patient timeline", VIEW_TIMELINE_ENTRY: "Viewed a timeline entry",
  CREATE_CLINICAL_RECORD: "Saved clinical record", CREATE_PROBLEM: "Added problem", CREATE_ALLERGY: "Added allergy",
  RECONCILE_MEDICATION: "Reconciled medication", CREATE_OUTCOME: "Recorded outcome", CREATE_INVESTIGATION: "Recorded investigation", START_CLINICAL_DRAFT: "Started a draft", DISCARD_CLINICAL_DRAFT: "Discarded a draft", REQUEST_INVESTIGATION: "Requested investigation", CANCEL_INVESTIGATION: "Cancelled investigation request", RECORD_INVESTIGATION_RESULT: "Recorded investigation result", CORRECT_INVESTIGATION_RESULT: "Corrected investigation result", REVIEW_INVESTIGATION: "Reviewed investigation result",
  CREATE_EXAM: "Recorded examination", CREATE_EXAM_TEMPLATE: "Created examination template", CREATE_REFERRAL: "Created referral",
  CREATE_CARE_PLAN: "Created care plan", CREATE_TREATMENT_SESSION: "Recorded therapy session",
  CREATE_MEDICATION_ADMINISTRATION: "Recorded medication administration", CREATE_CONTACT: "Recorded patient contact",
  ISSUE_PRESCRIPTION: "Issued prescription", DISPENSE_PRESCRIPTION: "Dispensed prescription",
  UPLOAD_DOCUMENT: "Uploaded document", DOWNLOAD_DOCUMENT: "Downloaded document", VIEW_DOCUMENT: "Viewed document",
  UPDATE_PATIENT_FROM_INTAKE: "Filled details from intake form", FLAG_POSSIBLE_DUPLICATE: "Possible duplicate found", DISMISS_POSSIBLE_DUPLICATE: "Marked not a duplicate", VERIFY_PASSWORD_FAILURE: "Wrong password at tablet unlock",
  CREATE_APPOINTMENT: "Booked appointment", UPDATE_APPOINTMENT: "Changed appointment",
  RESCHEDULE_APPOINTMENT: "Rescheduled appointment", DELETE_APPOINTMENT: "Deleted appointment",
  CREATE_DEPARTMENT: "Added department", UPDATE_DEPARTMENT: "Changed department", CLOSE_DEPARTMENT: "Closed department", SET_USER_DEPARTMENTS: "Changed staff departments",
  OFFER_TREATMENT_AT_LOCATION: "Service offered at location", STOP_TREATMENT_AT_LOCATION: "Service not offered at location",
  CREATE_CLINICAL_DOCUMENT: "Created clinical document (PDF)", PREVIEW_CLINICAL_DOCUMENT: "Previewed clinical document", UPDATE_DOCUMENT_TEMPLATES: "Changed clinical document templates",
  CREATE_CALENDAR_BLOCK: "Added meeting / lunch to calendar", UPDATE_CALENDAR_BLOCK: "Changed meeting / lunch", DELETE_CALENDAR_BLOCK: "Deleted meeting / lunch",
  CREATE_INVOICE: "Created invoice", UPDATE_INVOICE_STATUS: "Changed invoice status",
  CREATE_HERBAL_PRODUCT: "Added herbal product", UPDATE_HERBAL_PRODUCT: "Edited herbal product", RETIRE_HERBAL_PRODUCT: "Removed herbal product",
  CREATE_SHIPPING_DOCUMENTS: "Made DHL documents", SET_PATIENT_NUMBER: "Set the next patient number", UPDATE_PRESCRIPTION_SETTINGS: "Changed prescription letterhead / advice", RECORD_FISCAL_INVOICE: "Recorded fiscal invoice codes", UPDATE_INVOICE_SETTINGS: "Changed invoice seller details",
  CREATE_STOCK: "Added stock", UPDATE_STOCK: "Edited stock", DELETE_STOCK: "Removed stock", ADJUST_STOCK: "Adjusted stock",
  VALIDATE_PRESCRIPTION: "Validated prescription (pharmacist)", QUERY_PRESCRIPTION: "Queried prescription with prescriber",
  CREATE_TREATMENT: "Added treatment", UPDATE_TREATMENT: "Edited treatment", DELETE_TREATMENT: "Removed treatment",
  CREATE_LETTER: "Wrote letter", UPDATE_LETTER_TEMPLATES: "Changed letter templates", CREATE_DISCHARGE: "Wrote discharge summary",
  // Patient list import / export and GDPR export
  IMPORT_PATIENTS: "Imported patients", EXPORT_PATIENTS: "Exported patient list", EXPORT_PATIENT_DATA: "Exported all data of a patient (GDPR)",
  // Duplicate patients
  REQUEST_PATIENT_MERGE: "Asked to merge duplicate patients", MERGE_PATIENT: "Merged duplicate patient", MERGED_INTO_OTHER_RECORD: "Record merged into another",
  REJECT_PATIENT_MERGE: "Rejected patient merge", CANCEL_PATIENT_MERGE: "Cancelled patient merge request",
  // Payments
  RECORD_PAYMENT: "Took payment", RECORD_REFUND: "Recorded refund",
  RECEIVE_DEPOSIT: "Received deposit", APPLY_DEPOSIT: "Paid invoice from deposit", REQUEST_REFUND: "Requested refund",
  REQUEST_DEPOSIT_RETURN: "Requested deposit return", APPROVE_REFUND: "Approved refund", APPROVE_DEPOSIT_RETURN: "Approved deposit return",
  REJECT_REFUND: "Rejected refund request", CANCEL_REFUND_REQUEST: "Withdrew refund request", VIEW_DAILY_RECEIPTS: "Viewed daily receipts", VIEW_FINANCIAL_SUMMARY: "Viewed financial summary", VIEW_AGEING: "Viewed money owed by age",
  // Printing
  PRINT_INVOICE: "Printed invoice", PRINT_PRESCRIPTION: "Printed prescription", PRINT_LABELS: "Printed labels", PRINT_REPORT: "Printed report",
  PRINT_RECEIPTS: "Printed receipts", PRINT_DISCHARGE: "Printed discharge summary", PRINT_LETTER: "Printed letter", PRINT_INVESTIGATION: "Printed investigation request", PRINT_DOCUMENT: "Printed document", PRINT_OTHER: "Printed",
  // Red flags, privacy, portal
  CREATE_ALERT: "Added red flag", RESOLVE_ALERT: "Resolved red flag", REOPEN_ALERT: "Reopened red flag", UPDATE_PRIVACY: "Changed privacy preferences",
  CREATE_PORTAL_LINK: "Created patient portal link", REVOKE_PORTAL_LINK: "Revoked patient portal link", PORTAL_VIEW: "Patient opened portal",
  // Programmes, rooms, sessions, reviews
  CREATE_PROGRAMME: "Added programme", UPDATE_PROGRAMME: "Edited programme", REMOVE_PROGRAMME: "Removed programme",
  ENROL_PROGRAMME: "Booked patient on programme", BOOK_PRESCRIBED_SESSIONS: "Booked prescribed treatment sessions", CREATE_MEDICINE: "Added medicine to the list", UPDATE_MEDICINE: "Changed medicine", ARCHIVE_MEDICINE: "Archived medicine", RESTORE_MEDICINE: "Restored medicine", IMPORT_MEDICINES: "Imported medicines", UPDATE_PROGRAMME_ENROLMENT: "Changed patient programme", REVIEW_PROGRAMME: "Doctor reviewed programme", UPDATE_TREATMENT_SESSION: "Changed therapy session",
  CREATE_ROOM: "Added room", UPDATE_ROOM: "Edited room", REMOVE_ROOM: "Removed room", CREATE_RESOURCE_BLOCK: "Blocked room / therapist time",
  DELETE_RESOURCE_BLOCK: "Removed time block", VIEW_THERAPY_SCHEDULE: "Viewed room schedule",
  CREATE_SCALE: "Added assessment scale", UPDATE_SCALE: "Edited assessment scale", RETIRE_SCALE: "Retired assessment scale", RESTORE_SCALE: "Restored assessment scale",
  PLAN_REVIEWS: "Planned reviews", UPDATE_REVIEW: "Changed review", COMPLETE_REVIEW: "Completed review", UPDATE_REVIEW_SETTINGS: "Changed review settings",
  // Pharmacy purchasing
  CREATE_SUPPLIER: "Added supplier", UPDATE_SUPPLIER: "Edited supplier", RETIRE_SUPPLIER: "Removed supplier", RESTORE_SUPPLIER: "Restored supplier",
  RECEIVE_PURCHASE: "Received purchase into stock", CREATE_PURCHASE_ORDER: "Created purchase order",
  CLOSE_PURCHASE_ORDER: "Closed purchase order", CANCEL_PURCHASE_ORDER: "Cancelled purchase order", VIEW_PHARMACY_REPORT: "Viewed pharmacy report",
  // Locations and reports
  CREATE_LOCATION: "Added location", UPDATE_LOCATION: "Edited location", CLOSE_LOCATION: "Closed location", SET_LOCATION_PRICE: "Set location price",
  SET_USER_LOCATIONS: "Changed user's locations", SWITCH_LOCATION: "Switched location",
  OPEN_OTHER_LOCATION_RECORD: "Gave a reason to open a record from another location", REFUSE_OTHER_LOCATION_RECORD: "Refused a record from another location",
  SET_CROSS_LOCATION_ACCESS: "Changed access to records from other locations", VIEW_LOCATION_REPORTS: "Viewed reports of all locations", VIEW_REPORTS: "Viewed reports",
  VIEW_ONGOING_PROGRAMMES: "Viewed ongoing programmes", VIEW_DISPENSING_LOG: "Viewed dispensing log", VIEW_PENDING_INVESTIGATIONS: "Viewed pending investigations",
};
export const actionLabel = (a: string) => AUDIT_ACTIONS[a] ?? a.replaceAll("_", " ").toLowerCase().replace(/^./, c => c.toUpperCase());

/** A short human summary of an entry's details (username, UHID, invoice number, ...). */
const LOCATION_KEYS = new Set(["location", "patientLocation", "otherLocation"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_LABELS: Record<string, string> = {
  patientId: "Patient", userId: "User", provider_user: "Provider", requestedBy: "Requested by", duplicateId: "Duplicate",
  keepId: "Kept record", mergeId: "Merge request", roomId: "Room", amendedFrom: "Amended from", programme: "Programme",
};
/** "duplicateUhid" or "skip_reason" as words: "Duplicate uhid", "Skip reason". */
export function keyLabel(k: string) {
  if (KEY_LABELS[k]) return KEY_LABELS[k];
  const words = k.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\b(id|ids)$/i, "").trim().toLowerCase();
  return words.replace(/\buhid\b/g, "UHID").replace(/^./, c => c.toUpperCase()) || k;
}
/** An id as a name when the server knows it, else "record no. " and its first 8 characters (the whole id is in the row's tooltip, U-13). */
const idText = (v: string, refs?: Record<string, string>) => refs?.[v.toLowerCase()] ?? `record no. ${v.slice(0, 8)}…`;
function valueText(v: unknown, refs?: Record<string, string>): string {
  if (typeof v === "string") return UUID.test(v) ? idText(v, refs) : v;
  if (Array.isArray(v)) return v.map(x => valueText(x, refs)).join(", ");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** Details in words. With refs (from GET /api/audit) ids become names; without, raw ids are shortened. */
export function detailText(d: Record<string, unknown> | null | undefined, refs?: Record<string, string>) {
  if (!d) return "";
  // Locations are shown in their own column by name, not as ids.
  return Object.entries(d).filter(([k]) => !LOCATION_KEYS.has(k)).filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${keyLabel(k)}: ${valueText(v, refs)}`).join(" · ");
}
/** The same details with every id written out in full, for a tooltip or export. */
export function detailRaw(d: Record<string, unknown> | null | undefined) {
  if (!d) return "";
  return Object.entries(d).filter(([k]) => !LOCATION_KEYS.has(k)).filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
}
