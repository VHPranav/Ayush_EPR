"use client";
import { useState } from "react";
import { Check, Printer, X } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { fmtDateEU } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { printDischarge, printLetter, type SavedLetter } from "@/lib/print";
import { fillLetter, treatmentValues, type LetterTemplate } from "@/lib/letters";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { Discharge, Patient, PrescriptionSettings, ProgrammeEnrolment } from "@/lib/types";
import { medicineSentence, mixedLines, treatmentSentence, type Lang } from "@/lib/prescription-text";
import { AreaField, Button, Card, DataList, Field, Input, PageHead, RequirePatient, Select, TextField, ViewOnly } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

const blank = {
  admissionSummary: "", diagnoses: "", procedures: "", medicines: "", treatmentCourse: "",
  conditionAtDischarge: "", followupPlan: "", warnings: "",
};
const FIELDS: [keyof typeof blank, string][] = [
  ["admissionSummary", "Admission / presenting summary"], ["diagnoses", "Diagnoses"], ["procedures", "Procedures / treatments"],
  ["medicines", "Medicines on discharge"], ["treatmentCourse", "Treatment course"], ["conditionAtDischarge", "Condition at discharge"],
  ["followupPlan", "Follow-up plan"], ["warnings", "Warnings / safety advice"],
];

/** What is still open before discharge (server: dischargeCheck). */
interface DischargeCheck {
  items: { key: string; label: string; done: boolean; detail: string }[];
  open: string[];
  visit: { appointment_id: string; appointment_at: string; status: string } | null;
}
/** The form starts from the record: the latest diagnosis and the latest prescription's medicines and treatments. */
function fromRecord(p: Patient | null) {
  const records = [...(p?.clinicalRecords ?? [])].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const rx = [...(p?.prescriptions ?? [])].filter(r => r.status !== "CANCELLED").sort((a, b) => +new Date(b.prescribed_at) - +new Date(a.prescribed_at))[0];
  const lines = (items: { heading: string; text: string }[]) => items.map(x => `${x.heading}: ${x.text}`).join("\n");
  return {
    ...blank,
    diagnoses: latestDiagnosis(records),
    medicines: rx ? lines(mixedLines(rx.medicines ?? []).map(({ m, powders }) => medicineSentence(m, "en", powders))) : "",
    procedures: rx ? lines((rx.treatments ?? []).map(t => treatmentSentence(t, "en"))) : "",
  };
}
const filledFromRecord = (f: typeof blank) => !!(f.diagnoses || f.medicines || f.procedures);

const CHECK_PAGE: Record<string, string> = { exam: "/exam", prescription: "/prescription", dispensed: "/prescription", invoiced: "/billing", paid: "/billing" };

export default function DischargePage() {
  return (
    <>
      <PageHead title="Discharge" subtitle="Discharge summary and clinical letters. Each saved version is kept." />
      <RequirePatient><DischargeForm /><Letters /></RequirePatient>
    </>
  );
}

function DischargeForm() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const toast = useToast();
  const { data, loading, error, post } = usePatientData<Discharge[]>("discharge");
  // The clinic letterhead set for prescriptions is used on the printed summary too.
  const { data: settings } = useFetch<PrescriptionSettings>(can("prescriptions.read") ? "/api/settings/prescription" : null);
  // Title, opening and closing text: the discharge template (Doctor > Clinical documents > Edit templates).
  const { data: templates } = useFetch<Record<string, Record<Lang, { title: string; intro: string; closing: string }>>>(can("clinical.read") ? "/api/document-templates" : null);
  const [lang, setLang] = useState<Lang>("en");
  const print = (d: Discharge) => {
    if (!printDischarge(patient!, d, settings?.[lang], templates?.DISCHARGE_SUMMARY?.[lang], lang)) toast("Allow pop-ups for this site to print");
  };
  const [f, setF] = useState(() => fromRecord(patient));
  const [prefilled, setPrefilled] = useState(() => filledFromRecord(fromRecord(patient)));
  const patientId = patient?.patient_id;
  const { data: check, reload: reloadCheck } = useFetch<DischargeCheck>(can("discharge.write") && patientId ? `/api/patients/${patientId}/discharge-check` : null);
  const [skipReason, setSkipReason] = useState("");
  const [completeVisit, setCompleteVisit] = useState(true);
  const openItems = check?.items.filter(i => !i.done) ?? [];
  async function save() {
    if (openItems.length && skipReason.trim().length < 5) return toast("Some items are not done: give the reason to discharge anyway");
    const body = { ...f, ...(openItems.length ? { skipReason } : {}), completeVisit: !!check?.visit && completeVisit };
    if (await post(body, check?.visit && completeVisit ? "Discharge summary signed and saved; visit completed" : "Discharge summary signed and saved")) {
      setF(blank); setPrefilled(false); setSkipReason(""); reloadCheck();
    }
  }
  return (
    <>
      {!can("discharge.write") && <ViewOnly what="discharge summaries" />}
      {can("discharge.write") && (
      <Card>
        {prefilled && (
          <div role="note" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-good-soft px-3.5 py-2.5 text-sm text-ink-2">
            <span className="min-w-0 flex-1">Diagnoses, medicines and treatments are filled in from the record (latest diagnosis and prescription). Check and change them before signing.</span>
            <Button onClick={() => { setF(blank); setPrefilled(false); }}>Clear</Button>
          </div>
        )}
        {FIELDS.map(([k, label]) => <AreaField key={k} label={label} value={f[k]} onChange={v => setF(s => ({ ...s, [k]: v }))} />)}
        {check && (
          <div className={`mb-4 rounded-xl border p-4 ${openItems.length ? "border-warn bg-warn-soft" : "border-line bg-subtle"}`} aria-label="Before discharge">
            <b className="text-sm">{openItems.length ? "Before discharge: not everything is done" : "Before discharge: everything is done"}</b>
            <ul className="m-0 mt-2 grid list-none grid-cols-1 gap-1.5 p-0 text-sm sm:grid-cols-2">
              {check.items.map(i => (
                <li key={i.key} className="flex items-center gap-2">
                  {i.done ? <Check size={16} className="shrink-0 text-good" /> : <X size={16} className="shrink-0 text-danger" />}
                  <span className="text-ink">{i.label}</span>
                  <span className="text-muted">· {i.detail}</span>
                  {!i.done && <Link href={CHECK_PAGE[i.key] ?? "/record"} className="ml-auto text-sm font-semibold text-brand hover:underline">Open</Link>}
                </li>
              ))}
            </ul>
            {openItems.length > 0 && (
              <label className="mt-3 block">
                <span className="mb-1.5 block text-sm font-medium text-ink-2">Reason to discharge anyway (kept in the audit log)</span>
                <Input value={skipReason} maxLength={500} onChange={e => setSkipReason(e.target.value)} placeholder="e.g. Invoice sent to the insurer; no medicines needed" />
              </label>
            )}
            {check.visit && (
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm text-ink-2">
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={completeVisit} onChange={e => setCompleteVisit(e.target.checked)} />
                Also complete today&apos;s visit (the patient is {check.visit.status === "IN_CONSULTATION" ? "in consultation" : "checked in"} in the Waiting room)
              </label>
            )}
          </div>
        )}
        <Button variant="primary" onClick={save}>Sign &amp; Save Discharge Summary</Button>
      </Card>
      )}
      <Card title="Saved discharge summaries" aside={
        <span className="flex items-center gap-2 text-sm text-ink-2">Print in
          {(["en", "me"] as const).map(l => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${lang === l ? "bg-brand text-white" : "bg-subtle text-ink-2 hover:bg-hover"}`}>
              {l === "en" ? "English" : "Crnogorski"}
            </button>
          ))}
        </span>}>
        <DataList items={data} loading={loading} error={error} empty="No discharge summaries." render={(x, i) => (
          <div key={x.id ?? i} className="flex items-start justify-between gap-3 border-b border-line py-3 last:border-0">
            <div className="min-w-0">
              <div className="font-semibold text-ink">{fmtDateEU(x.discharge_date ?? x.summary_date ?? x.created_at ?? null)}{x.author_name ? <span className="font-normal text-muted"> · {x.author_name}</span> : null}</div>
              {summaryLine(x) && <div className="mt-0.5 text-sm text-ink-2">{summaryLine(x)}</div>}
              {x.followup_plan && <div className="mt-0.5 text-sm text-ink-2">Follow-up: {x.followup_plan}</div>}
            </div>
            <Button onClick={() => print(x)}><Printer size={15} /> Print / PDF</Button>
          </div>
        )} />
      </Card>
    </>
  );
}

/** One line for the saved list: diagnoses and the condition at discharge. */
function summaryLine(x: Discharge) {
  const dx = typeof x.diagnoses === "string" ? x.diagnoses : Array.isArray(x.diagnoses) ? x.diagnoses.join(", ") : x.final_diagnosis ?? "";
  return [dx && `Diagnosis: ${String(dx).split("\n")[0]}`, x.condition_at_discharge && `Condition: ${x.condition_at_discharge}`].filter(Boolean).join(" · ");
}

/** The latest diagnosis written for the patient (doctor assessment, else initial exam), for {diagnosis} in letters. */
function latestDiagnosis(records: { section?: string; payload?: unknown }[] | undefined) {
  for (const r of records ?? []) {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    if (r.section === "INTEGRATED_CLINICAL_ASSESSMENT" && typeof p.modernDiagnosis === "string" && p.modernDiagnosis.trim()) return p.modernDiagnosis.trim();
    if (r.section === "INITIAL_EXAM" && typeof p.diagnosis === "string" && p.diagnosis.trim()) return p.diagnosis.trim();
  }
  return "";
}

const today = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; };

/**
 * Letters for the patient: pick a letter template (Clinical documents > Letter templates) and a language, and the
 * subject and text are filled in from the record; change them as needed, then sign and save. Saved letters print on
 * the clinic letterhead.
 */
function Letters() {
  const { can, user } = useAuth();
  const { patient } = usePatient();
  const toast = useToast();
  const { data, loading, error, post } = usePatientData<SavedLetter[]>("letters");
  const { data: tpl } = useFetch<{ templates: LetterTemplate[] }>(can("clinical.read") ? "/api/letter-templates" : null);
  const { data: settings } = useFetch<PrescriptionSettings>(can("prescriptions.read") ? "/api/settings/prescription" : null);
  const { data: enrolments } = useFetch<ProgrammeEnrolment[]>(patient && can("clinical.read") ? `/api/patients/${patient.patient_id}/programmes` : null);
  const [lang, setLang] = useState<Lang>("en");
  const [templateId, setTemplateId] = useState("");
  const [f, setF] = useState({ recipient: "", subject: "", body: "" });
  const [dirty, setDirty] = useState(false);
  const templates = tpl?.templates ?? [];

  async function use(id: string, l: Lang) {
    const t = templates.find(x => x.id === id);
    if (!t || !patient) { setTemplateId(id); setLang(l); return; }
    if (dirty && !await askConfirm("Replace the subject and text with the template? Your changes are lost.")) return;
    const text = l === "me" && t.me.body.trim() ? t.me : t.en;
    const values = {
      patient_name: patient.name, uhid: patient.uhid, sex: patient.sex ?? "", date: today(),
      dob: patient.dob ? (patient.dob_estimated ? patient.dob.slice(0, 4) : fmtDateEU(patient.dob)) : "",
      doctor: user?.name ?? "", diagnosis: latestDiagnosis(patient.clinicalRecords as { section?: string; payload?: unknown }[]), recipient: f.recipient,
      ...treatmentValues(patient.clinicalRecords as { section?: string; payload?: unknown }[], patient.prescriptions, enrolments ?? [], l),
    };
    setTemplateId(id);
    setLang(l);
    setF(s => ({ ...s, subject: fillLetter(text.subject, values), body: fillLetter(text.body, values) }));
    setDirty(false);
  }
  const set = (k: keyof typeof f) => (v: string) => { setF(s => ({ ...s, [k]: v })); if (k !== "recipient") setDirty(true); };

  async function save() {
    if (!f.body.trim()) return toast("Write the text of the letter");
    const type = templates.find(x => x.id === templateId)?.name ?? "";
    if (await post({ ...f, type, language: lang }, "Letter signed and saved")) { setF({ recipient: "", subject: "", body: "" }); setTemplateId(""); setDirty(false); }
  }
  // A letter prints in the language it was written in (letterhead and labels).
  const print = (l: SavedLetter) => { const ll = l.language ?? "en"; if (!printLetter(patient!, l, settings?.[ll], ll)) toast("Allow pop-ups for this site to print"); };

  return (
    <>
      {can("discharge.write") && (
        <Card title="Write a letter">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr]">
            <Field label="Letter template">
              <Select value={templateId} onChange={e => use(e.target.value, lang)}>
                <option value="">Choose a template…</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            <Field label="Language">
              <Select value={lang} onChange={e => use(templateId, e.target.value as Lang)}>
                <option value="en">English</option>
                <option value="me">Crnogorski</option>
              </Select>
            </Field>
          </div>
          <AreaField label="Recipient (name and address)" value={f.recipient} onChange={set("recipient")} rows={3} maxLength={300} placeholder="e.g. Dr. … , Clinical Centre of Montenegro, Podgorica" />
          <TextField label="Subject" value={f.subject} onChange={set("subject")} maxLength={200} />
          <AreaField label="Text*" value={f.body} onChange={set("body")} rows={14} maxLength={10000} />
          <Button variant="primary" onClick={save}>Sign &amp; Save Letter</Button>
        </Card>
      )}
      <Card title="Saved letters">
        <DataList items={data} loading={loading} error={error} empty="No letters." render={(x, i) => (
          <div key={x.id ?? i} className="flex items-start justify-between gap-3 border-b border-line py-3 last:border-0">
            <div className="min-w-0">
              <div className="font-semibold text-ink">{x.subject || x.letter_type || "Letter"}<span className="font-normal text-muted"> · {fmtDateEU(x.created_at)}{x.author_name ? ` · ${x.author_name}` : ""}</span></div>
              <div className="mt-0.5 text-sm text-ink-2">{[x.letter_type, x.recipient?.split("\n")[0], x.language === "me" ? "Crnogorski" : "English"].filter(Boolean).join(" · ")}</div>
            </div>
            <Button onClick={() => print(x)}><Printer size={15} /> Print / PDF</Button>
          </div>
        )} />
      </Card>
    </>
  );
}
