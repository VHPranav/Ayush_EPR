"use client";
// The patient registration form, used on the Patients page and in the "New patient" window of the patient panel.
import { useState } from "react";
import { phoneError } from "@/lib/phone";
import { CountryCodeSelect } from "@/components/country-code-select";
import { DEFAULT_COUNTRY_CODE, joinPhone } from "@/lib/intake-form";
import { api } from "@/lib/api";
import { errMsg, fmtDateEU } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { Patient, PatientSummary } from "@/lib/types";
import { AreaField, Button, Field, Grid, Select, SelectField, TextField } from "./ui";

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

const MONTHS = [
  { v: "", l: "Month" },
  { v: "01", l: "January" }, { v: "02", l: "February" }, { v: "03", l: "March" },
  { v: "04", l: "April" },  { v: "05", l: "May" },       { v: "06", l: "June" },
  { v: "07", l: "July" },   { v: "08", l: "August" },    { v: "09", l: "September" },
  { v: "10", l: "October" },{ v: "11", l: "November" },  { v: "12", l: "December" },
];

const DAYS  = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
const CY    = new Date().getFullYear();
const YEARS = Array.from({ length: 121 }, (_, i) => String(CY - i));

// ── Blank form state ─────────────────────────────────────────────────────────

const blank = {
  first: "", middle: "", last: "",
  dobDay: "", dobMonth: "", dobYear: "",
  sex: "Female", phoneCode: DEFAULT_COUNTRY_CODE, phone: "", email: "",
  blood: "", nationality: "",
  referral: "", insurance: "Self-pay",
  address: "", allergies: "",
  emergencyName: "", emergencyPhone: "",
  physician: "",
};

function buildDob(day: string, month: string, year: string): string {
  if (!day || !month || !year) return "";
  return `${year}-${month}-${day}`;
}

// ── Form ─────────────────────────────────────────────────────────────────────

/** Saves a new patient (warning first about a likely duplicate), then hands the saved record to `onSaved`. */
export function RegistrationForm({ onSaved, submitLabel = "Save & generate UHID" }: { onSaved: (p: Patient) => void | Promise<void>; submitLabel?: string }) {
  const toast = useToast();
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v }));

  async function save() {
    if (saving) return;
    if (!f.first.trim() || !f.last.trim()) return toast("First and last name are required");
    const fullName = [f.first, f.middle, f.last].filter(Boolean).join(" ").trim();
    const dob = buildDob(f.dobDay, f.dobMonth, f.dobYear);
    const pe = phoneError(f.phone, "Phone") || phoneError(f.emergencyPhone, "Emergency contact phone");
    if (pe) return toast(pe);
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
        if (!window.confirm(`This may be a patient who is already registered:\n\n${list}\n\nOpen the existing record instead if it is the same person. Register a new record anyway?`)) return;
      }
      const p = await api<Patient>("/api/patients", {
        body: {
          name: [f.first, f.middle, f.last].filter(Boolean).join(" "),
          dob, sex: f.sex, phone, email: f.email,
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
      await onSaved(p);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  // Shared class for raw <input type="tel"> — matches the `control` string in ui.tsx
  const telClass =
    "w-full rounded-xl border border-line-strong bg-white px-3.5 py-2.5 text-sm text-ink " +
    "placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring";

  // Its own <form>: the browser's autofill then fills only these fields, never the search boxes.
  return (
    <form autoComplete="on" onSubmit={e => { e.preventDefault(); save(); }}>

    {/* Name + DOB on one row */}
    <Grid cols={4}>
      <TextField label="First name *" name="given-name" autoComplete="given-name" value={f.first} onChange={set("first")} placeholder="Given name" />
      <TextField label="Middle name" name="additional-name" autoComplete="additional-name" value={f.middle} onChange={set("middle")} placeholder="Optional" />
      <TextField label="Last name *" name="family-name" autoComplete="family-name" value={f.last}  onChange={set("last")}  placeholder="Family / surname" />
      {/* DOB — compact Day / Month / Year inline */}
      <Field label="Date of birth">
        <div className="grid grid-cols-3 gap-1.5">
          <Select value={f.dobDay}   onChange={e => set("dobDay")(e.target.value)}   aria-label="Day">
            <option value="">DD</option>
            {DAYS.map(d => <option key={d} value={d}>{parseInt(d, 10)}</option>)}
          </Select>
          <Select value={f.dobMonth} onChange={e => set("dobMonth")(e.target.value)} aria-label="Month">
            {MONTHS.map(m => <option key={m.v} value={m.v}>{m.l}</option>)}
          </Select>
          <Select value={f.dobYear}  onChange={e => set("dobYear")(e.target.value)}  aria-label="Year">
            <option value="">YYYY</option>
            {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
          </Select>
        </div>
      </Field>
    </Grid>

    {/* Sex / Phone / Email / Blood group */}
    <Grid cols={4}>
      <SelectField label="Sex" value={f.sex} onChange={set("sex")} options={["Female", "Male", "Other"]} />
      <Field label="Phone">
        <div className="flex gap-2">
          <CountryCodeSelect value={f.phoneCode} onChange={set("phoneCode")} className="w-27 shrink-0" />
          <input type="tel" name="tel" autoComplete="tel-national" value={f.phone} onChange={e => set("phone")(e.target.value)}
            placeholder="69 123 456" className={`${telClass} min-w-0 flex-1`} />
        </div>
      </Field>
      <TextField label="Email" type="email" name="email" autoComplete="email" value={f.email} onChange={set("email")} placeholder="patient@email.com" />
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
      <Field label="Emergency contact phone">
        <input type="tel" name="emergency-phone" autoComplete="off" value={f.emergencyPhone} onChange={e => set("emergencyPhone")(e.target.value)}
          placeholder="Enter emergency contact phone" className={telClass} />
      </Field>
      <TextField label="Primary physician" name="physician" autoComplete="off" value={f.physician} onChange={set("physician")} placeholder="Assigned doctor" />
      <div /> {/* spacer */}
    </Grid>

    <div className="mt-2">
      <Button variant="primary" type="submit" disabled={saving}>{saving ? "Saving…" : submitLabel}</Button>
    </div>
    </form>
  );
}
