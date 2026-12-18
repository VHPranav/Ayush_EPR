"use client";
// The patient registration form, used on the Patients page and in the "New patient" window of the patient panel.
import { useRef, useState } from "react";
import { askConfirm } from "@/components/confirm-dialog";
import { phoneError } from "@/lib/phone";
import { CountryCodeSelect } from "@/components/country-code-select";
import { DEFAULT_COUNTRY_CODE, joinPhone } from "@/lib/intake-form";
import { api } from "@/lib/api";
import { errMsg, fmtDateEU } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { Patient, PatientSummary } from "@/lib/types";
import { ageOf, AreaField, Button, Field, FieldError, Grid, Input, Select, SelectField, TextField } from "./ui";

// ── Constants ────────────────────────────────────────────────────────────────

const BLOOD_GROUPS = ["", "A+", "A−", "B+", "B−", "AB+", "AB−", "O+", "O−"];

const NATIONALITIES = [
  "", "Indian", "Afghan", "Bangladeshi", "Bhutanese", "Chinese", "Nepalese",
  "Pakistani", "Sri Lankan", "American", "Australian", "British", "Canadian",
  "French", "German", "Japanese", "Russian", "Other",
];

const REFERRAL_SOURCES = [
  "", "Walk-in", "Doctor referral", "Hospital referral", "Online / Website",
  "Social media", "Friend / Family", "Camp / Health drive", "Other",
];

// ── Blank form state ─────────────────────────────────────────────────────────

const blank = {
  first: "", middle: "", last: "",
  dob: "", age: "",
  sex: "Female", phoneCode: DEFAULT_COUNTRY_CODE, phone: "", email: "",
  blood: "", nationality: "",
  referral: "", insurance: "Self-pay",
  address: "", allergies: "",
  emergencyName: "", emergencyPhone: "",
  physician: "",
};

/** Typed date of birth (T-10): digits only, dots added as you type: "12031985" → "12.03.1985". */
function maskDob(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join(".");
}

/** "12.03.1985" → "1985-03-12"; "" for an empty or unfinished entry. */
function buildDob(text: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** What is wrong with a typed date of birth (same rules as the server), or null. */
function dobProblem(text: string): string | null {
  if (!text) return null;
  const iso = buildDob(text);
  if (!iso) return "Type the whole date as DD.MM.YYYY, e.g. 12.03.1985";
  const [y, mo, d] = iso.split("-").map(Number);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return "This date does not exist";
  if (y < 1900) return "The year must be 1900 or later";
  if (dt.getTime() > Date.now()) return "The date of birth cannot be in the future";
  return null;
}

type FormErrors = Partial<Record<"first" | "last" | "dob" | "age" | "phone" | "email" | "emergencyPhone", string>>;
// Fields in screen order: the first one with an error gets the focus.
const ORDER: (keyof FormErrors)[] = ["first", "last", "dob", "age", "phone", "email", "emergencyPhone"];
const FOCUS: Record<keyof FormErrors, string> = {
  first: "given-name", last: "family-name", dob: "bday", age: "age-years", phone: "tel", email: "email", emergencyPhone: "emergency-phone",
};

/** An age typed when the date of birth is not known (J-11): a whole number of years, 0 to 130 (the server's rule). */
function ageProblem(text: string): string | null {
  if (!text.trim()) return null;
  return /^\d{1,3}$/.test(text.trim()) && Number(text) <= 130 ? null : "Age in whole years, 0 to 130";
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Problems with the form, by field (T-11): shown under each field instead of a passing toast. */
function formErrors(f: typeof blank): FormErrors {
  const e: FormErrors = {};
  if (!f.first.trim()) e.first = "Enter the first name";
  if (!f.last.trim()) e.last = "Enter the last name";
  const dobIssue = dobProblem(f.dob);
  if (dobIssue) e.dob = dobIssue;
  if (!f.dob) { const a = ageProblem(f.age); if (a) e.age = a; }
  if (f.phone.trim()) {
    const p = phoneError(joinPhone(f.phoneCode, f.phone), "Phone");
    if (p) e.phone = cap(p.replace(/^Phone: /, ""));
  }
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Enter an email like name@example.com";
  const ep = phoneError(f.emergencyPhone, "Emergency contact phone");
  if (ep) e.emergencyPhone = cap(ep.replace(/^Emergency contact phone: /, ""));
  return e;
}

// ── Form ─────────────────────────────────────────────────────────────────────

/** Saves a new patient (warning first about a likely duplicate), then hands the saved record to `onSaved`. */
export function RegistrationForm({ onSaved, submitLabel = "Save & generate UHID" }: { onSaved: (p: Patient) => void | Promise<void>; submitLabel?: string }) {
  const toast = useToast();
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  // A save that failed on the server: stays above the button until the next save.
  const [saveError, setSaveError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  // Editing a field clears its own error (the date of birth: any of its three parts).
  const fieldOf = (k: keyof typeof blank): keyof FormErrors | null =>
    k === "phoneCode" ? "phone" : (ORDER as string[]).includes(k) ? k as keyof FormErrors : null;
  const set = (k: keyof typeof blank) => (v: string) => {
    setF(s => ({ ...s, [k]: v }));
    const field = fieldOf(k);
    if (field) setErrors(e => (e[field] ? { ...e, [field]: undefined } : e));
  };
  const errorCount = Object.values(errors).filter(Boolean).length;
  // Age shown next to the label once a valid date of birth is typed.
  const dobAge = buildDob(f.dob) && !dobProblem(f.dob) ? ageOf(buildDob(f.dob)) : null;
  // Neither a date of birth nor an age: saved anyway, but the header will show no age, so say so before saving.
  const noAge = !f.dob.trim() && !f.age.trim();

  async function save() {
    if (saving) return;
    const found0 = formErrors(f);
    setErrors(found0);
    setSaveError("");
    const first = ORDER.find(k => found0[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${FOCUS[first]}"]`)?.focus();
      return;
    }
    const fullName = [f.first, f.middle, f.last].filter(Boolean).join(" ").trim();
    const dob = buildDob(f.dob);
    const emergency = [f.emergencyName, f.emergencyPhone].filter(Boolean).join(" — ");
    // Saved with the country code: "+382 69123456".
    const phone = joinPhone(f.phoneCode, f.phone);
    setSaving(true);
    try {
      // Warn before creating a second record for the same person: same phone (any format) or email, same name (with the
      // same or a missing date of birth), or same surname and date of birth. Checked by the server across all patients.
      const params = new URLSearchParams({ name: fullName, dob, phone: f.phone.trim() ? phone : "", email: f.email.trim() });
      const found = await api<(PatientSummary & { reasons: string[] })[]>(`/api/patients/possible-duplicates?${params}`);
      if (found.length) {
        const list = found.slice(0, 3).map(p => `• ${p.name} (${p.uhid}${p.dob ? `, born ${fmtDateEU(p.dob)}` : ""}): ${p.reasons.join(", ")}`).join("\n");
        const go = await askConfirm(`This may be a patient who is already registered:\n\n${list}\n\nOpen the existing record instead if it is the same person. Register a new record anyway?`, { title: "Possible duplicate", confirmLabel: "Register anyway" });
        if (!go) return;
      }
      const p = await api<Patient>("/api/patients", {
        body: {
          name: [f.first, f.middle, f.last].filter(Boolean).join(" "),
          dob, ageYears: !dob && f.age.trim() ? Number(f.age) : undefined, sex: f.sex, phone, email: f.email,
          nationality: f.nationality, blood: f.blood,
          insurance: f.insurance, emergency, referral: f.referral,
          physician: f.physician, address: f.address,
        },
      });
      if (f.allergies.trim()) {
        // The old UI collected this field but never sent it; store it as an allergy record.
        await api(`/api/patients/${p.patient_id}/allergies`, { body: { allergen: f.allergies.trim() } })
          .catch(() => toast("Patient saved, but the allergy note could not be stored"));
      }
      setF(blank);
      setErrors({});
      await onSaved(p);
    } catch (e) {
      setSaveError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  // Its own <form>: the browser's autofill then fills only these fields, never the search boxes.
  return (
    <form ref={formRef} noValidate autoComplete="on" onSubmit={e => { e.preventDefault(); save(); }}>

    {/* Name + DOB on one row */}
    <Grid cols={4}>
      <TextField label="First name *" name="given-name" autoComplete="given-name" value={f.first} onChange={set("first")} placeholder="Given name" error={errors.first} />
      <TextField label="Middle name" name="additional-name" autoComplete="additional-name" value={f.middle} onChange={set("middle")} placeholder="Optional" />
      <TextField label="Last name *" name="family-name" autoComplete="family-name" value={f.last}  onChange={set("last")}  placeholder="Family / surname" error={errors.last} />
      {/* DOB typed as DD.MM.YYYY (dots added while typing), with the age once complete; when the date is not known,
          an age in years instead (saved as an estimated date of birth, shown as "about N"). */}
      <Field label={dobAge !== null ? `Date of birth · age ${dobAge}` : f.age.trim() && !ageProblem(f.age) ? `Age · about ${Number(f.age)}` : "Date of birth, or age"} error={errors.dob || errors.age}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Input name="bday" autoComplete="bday" inputMode="numeric" aria-label="Date of birth" placeholder="DD.MM.YYYY" maxLength={10}
              value={f.dob} onChange={e => set("dob")(maskDob(e.target.value))} invalid={!!errors.dob} />
          </div>
          <span className="text-xs text-muted">or</span>
          <div className="w-20 shrink-0">
            <Input name="age-years" inputMode="numeric" aria-label="Age in years, if the date of birth is not known" title="Age in years, if the date of birth is not known"
              placeholder="Age" maxLength={3} value={f.dob ? "" : f.age} disabled={!!f.dob} onChange={e => set("age")(e.target.value.replace(/\D/g, ""))}
              invalid={!!errors.age} />
          </div>
        </div>
      </Field>
    </Grid>

    {/* Sex / Phone / Email / Blood group */}
    <Grid cols={4}>
      <SelectField label="Sex" value={f.sex} onChange={set("sex")} options={["Female", "Male", "Other"]} />
      <Field label="Phone" error={errors.phone}>
        <div className="flex gap-2">
          <CountryCodeSelect value={f.phoneCode} onChange={set("phoneCode")} className="w-27 shrink-0" />
          <Input type="tel" name="tel" autoComplete="tel-national" value={f.phone} onChange={e => set("phone")(e.target.value)}
            placeholder="69 123 456" invalid={!!errors.phone} className="min-w-0 flex-1" />
        </div>
      </Field>
      <TextField label="Email" type="email" name="email" autoComplete="email" value={f.email} onChange={set("email")} placeholder="patient@email.com" error={errors.email} />
      <Field label="Blood group">
        <Select value={f.blood} onChange={e => set("blood")(e.target.value)} aria-label="Blood group">
          {BLOOD_GROUPS.map(g => <option key={g} value={g}>{g === "" ? "— Select —" : g}</option>)}
        </Select>
      </Field>
    </Grid>

    {/* Nationality / Referral source / Payment type */}
    <Grid cols={3}>
      <Field label="Nationality">
        <Select value={f.nationality} onChange={e => set("nationality")(e.target.value)} aria-label="Nationality">
          {NATIONALITIES.map(n => <option key={n} value={n}>{n === "" ? "— Select —" : n}</option>)}
        </Select>
      </Field>
      <Field label="Referral source">
        <Select value={f.referral} onChange={e => set("referral")(e.target.value)} aria-label="Referral source">
          {REFERRAL_SOURCES.map(r => <option key={r} value={r}>{r === "" ? "— Select —" : r}</option>)}
        </Select>
      </Field>
      <SelectField label="Payment type" value={f.insurance} onChange={set("insurance")} options={["Self-pay", "Insurance"]} />
    </Grid>

    {/* Address / Allergies */}
    <Grid cols={2}>
      <AreaField label="Address" name="street-address" autoComplete="street-address" value={f.address} onChange={set("address")} placeholder="Street, city, state, PIN code" />
      <AreaField label="Allergies / ADR" name="allergies" autoComplete="off" value={f.allergies} onChange={set("allergies")} placeholder="Known drug or food allergies…" />
    </Grid>

    {/* Emergency contact (name + phone) / Physician */}
    <Grid cols={4}>
      <TextField label="Emergency contact name" name="emergency-name" autoComplete="off" value={f.emergencyName}  onChange={set("emergencyName")}  placeholder="Full name" />
      <Field label="Emergency contact phone" error={errors.emergencyPhone}>
        <Input type="tel" name="emergency-phone" autoComplete="off" value={f.emergencyPhone} onChange={e => set("emergencyPhone")(e.target.value)}
          placeholder="Enter emergency contact phone" invalid={!!errors.emergencyPhone} />
      </Field>
      <TextField label="Primary physician" name="physician" autoComplete="off" value={f.physician} onChange={set("physician")} placeholder="Assigned doctor" />
      <div /> {/* spacer */}
    </Grid>

    {saveError && (
      <div role="alert" className="mt-2 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
        <b>Not saved:</b> {saveError}
      </div>
    )}
    {noAge && (
      <p className="mt-2 rounded-xl border border-warn bg-warn-soft px-3.5 py-2 text-sm text-ink-2">
        No date of birth or age: the patient&apos;s age will not show in the header. Add it now, or ask at the next visit.
      </p>
    )}
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <Button variant="primary" type="submit" disabled={saving}>{saving ? "Saving…" : submitLabel}</Button>
      {errorCount > 0 && <FieldError>{errorCount === 1 ? "Fix the field marked in red" : `Fix the ${errorCount} fields marked in red`}</FieldError>}
    </div>
    </form>
  );
}
