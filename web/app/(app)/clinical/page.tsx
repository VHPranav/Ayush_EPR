"use client";
import { useState, type ReactNode } from "react";
import { api, download } from "@/lib/api";
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { printInvestigationRequest, printInvestigationResults } from "@/lib/print";
import { INV_STATUS } from "@/lib/investigations";
import type { Lang } from "@/lib/prescription-text";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { useAuth } from "@/lib/auth";
import { usePatientData } from "@/lib/use-patient-data";
import type { Administration, Allergy, CarePlan, ClinicalRecord, Investigation, MedRec, Outcome, PatientDocument, PrescriptionSettings, Problem, Referral } from "@/lib/types";
import { Button, Card, DataList, Field, Grid, Input, PageHead, Pill, RequirePatient, Select, Textarea, ViewOnly } from "@/components/ui";

export default function ClinicalPage() {
  return (
    <>
      <PageHead title="Clinical Modules" subtitle="Problems, allergies, medication reconciliation, investigations, outcomes, referrals and integrated care plans." />
      <RequirePatient>
        <ClinicalViewOnly />
        {/* Single column until there is room for two cards side by side, so inputs stay readable. */}
        <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start"><VitalsCard /><AdministrationCard /></div>
        <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start"><ProblemsCard /><AllergiesCard /></div>
        <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start"><ReconciliationCard /><InvestigationsCard /></div>
        <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start"><OutcomesCard /><ReferralsCard /></div>
        <CarePlanCard />
      </RequirePatient>
    </>
  );
}

function ClinicalViewOnly() {
  const { can } = useAuth();
  return can("clinical.write") || can("chart.write") || can("allergies.write") ? null : <ViewOnly what="these records" />;
}

const Item = ({ children }: { children: ReactNode }) => <p className="my-2">{children}</p>;
const Stack = ({ children }: { children: ReactNode }) => <div className="space-y-2">{children}</div>;

const VITAL_FIELDS = [["bp", "BP (mmHg)"], ["pulse", "Pulse (/min)"], ["temp", "Temp (°C)"], ["spo2", "SpO₂ (%)"], ["rr", "Resp. rate"], ["height", "Height (cm)"], ["weight", "Weight (kg)"]] as const;

/** Quick observations for nurses: saved as their own dated entries, separate from the doctor's assessment. */
function VitalsCard() {
  const { can } = useAuth();
  const { patient, refresh } = usePatient();
  const toast = useToast();
  const blank = { bp: "", pulse: "", temp: "", spo2: "", rr: "", height: "", weight: "" };
  const [f, setF] = useState(blank);
  const h = Number(f.height) / 100, w = Number(f.weight);
  const bmi = h > 0 && w > 0 ? (w / (h * h)).toFixed(1) : "";
  const recent = (patient!.clinicalRecords as ClinicalRecord[]).filter(r => r.section === "VITALS").slice(0, 5);
  async function save() {
    if (!Object.values(f).some(v => v.trim())) return toast("Enter at least one reading");
    try {
      await api(`/api/patients/${patient!.patient_id}/clinical-records`, { body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: "VITALS", payload: { ...f, bmi } } });
      setF(blank);
      await refresh();
      toast("Vitals saved");
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Vitals / observations">
      {can("clinical.write") && (
        <Stack>
          <Grid cols={4}>
            {VITAL_FIELDS.map(([k, label]) => (
              <label key={k} className="block"><span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
                <Input value={f[k]} onChange={e => setF(s => ({ ...s, [k]: e.target.value }))} /></label>
            ))}
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink-2">BMI (auto)</span><Input value={bmi} readOnly /></label>
          </Grid>
          <Button variant="primary" onClick={save}>Save vitals</Button>
        </Stack>
      )}
      {recent.length ? recent.map(r => {
        const v = (r.payload ?? {}) as Record<string, string>;
        const parts = [["BP", v.bp], ["Pulse", v.pulse], ["Temp", v.temp], ["SpO₂", v.spo2], ["RR", v.rr], ["Ht", v.height], ["Wt", v.weight], ["BMI", v.bmi]].filter(([, x]) => x);
        return <Item key={r.record_id}><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""}<br />{parts.map(([k, x]) => `${k} ${x}`).join(" · ")}</Item>;
      }) : <p className="my-3 text-sm text-muted">No vitals recorded yet.</p>}
    </Card>
  );
}

/** Medication round: records what was given, refused or held, against the patient's prescribed medicines. */
function AdministrationCard() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<Administration[]>(`/api/patients/${patient!.patient_id}/administrations`);
  const meds = (patient!.prescriptions ?? []).filter(rx => rx.status !== "CANCELLED").flatMap(rx => (rx.medicines ?? []).map(m => ({ ...m, rx: rx.prescription_no })));
  const [medId, setMedId] = useState("");
  const [status, setStatus] = useState("GIVEN");
  const [notes, setNotes] = useState("");
  const [adverse, setAdverse] = useState("");
  async function save() {
    const m = meds.find(x => x.row_id === medId);
    if (!m) return toast("Choose the medicine");
    try {
      await api(`/api/patients/${patient!.patient_id}/administrations`, { body: { prescriptionMedicineId: m.row_id, dose: m.dose, status, notes, adverseEvent: adverse } });
      setMedId(""); setNotes(""); setAdverse(""); setStatus("GIVEN");
      toast("Medication record saved");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Medication given">
      {can("chart.write") && (meds.length ? (
        <Stack>
          <Select aria-label="Medicine" value={medId} onChange={e => setMedId(e.target.value)}>
            <option value="">Choose a prescribed medicine…</option>
            {meds.map(m => <option key={m.row_id} value={m.row_id}>{m.medicine_name}{m.dose ? ` · ${m.dose}` : ""}{m.frequency ? ` · ${m.frequency}` : ""} ({m.rx})</option>)}
          </Select>
          <Grid cols={2}>
            <Select aria-label="Outcome" value={status} onChange={e => setStatus(e.target.value)}>{["GIVEN", "REFUSED", "HELD"].map(o => <option key={o}>{o}</option>)}</Select>
            <Input placeholder="Adverse reaction (if any)" aria-label="Adverse reaction" value={adverse} onChange={e => setAdverse(e.target.value)} />
          </Grid>
          <Textarea placeholder="Notes" aria-label="Notes" value={notes} onChange={e => setNotes(e.target.value)} />
          <Button variant="primary" onClick={save}>Record</Button>
        </Stack>
      ) : <p className="my-2 text-sm text-muted">No prescribed medicines for this patient yet.</p>)}
      <DataList items={data} loading={loading} error={error} empty="Nothing recorded yet." render={x => (
        <Item key={x.id}><b>{x.medicine_name ?? "Medicine"}</b> <Pill tone={x.status === "GIVEN" ? "green" : "amber"}>{x.status}</Pill> <span className="text-sm text-muted">{fmtDateTime(x.administered_at)}{x.administered_by_name ? ` · ${x.administered_by_name}` : ""}</span>{x.adverse_event ? <><br /><span className="text-danger">Reaction: {x.adverse_event}</span></> : null}{x.notes ? <><br />{x.notes}</> : null}</Item>
      )} />
    </Card>
  );
}

function ProblemsCard() {
  const { can } = useAuth();
  const { data, loading, error, post } = usePatientData<Problem[]>("problems");
  const [problem, setProblem] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [notes, setNotes] = useState("");
  async function save() {
    if (await post({ problem, status, notes }, "Problem saved")) { setProblem(""); setNotes(""); }
  }
  return (
    <Card title="Problems">
      {can("chart.write") && (
      <Stack>
        <Grid cols={2}>
          <Input placeholder="Problem / diagnosis" value={problem} onChange={e => setProblem(e.target.value)} />
          <Select value={status} onChange={e => setStatus(e.target.value)}>{["ACTIVE", "RESOLVED", "HISTORICAL"].map(o => <option key={o}>{o}</option>)}</Select>
        </Grid>
        <Textarea placeholder="Notes" value={notes} onChange={e => setNotes(e.target.value)} />
        <Button variant="primary" onClick={save}>Add Problem</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No problems recorded." render={x => (
        <Item key={x.id}><b>{x.problem}</b> <Pill>{x.status}</Pill><br />{x.notes}</Item>
      )} />
    </Card>
  );
}

/** Splits a free-text answer into items: one per line, comma or semicolon. */
const splitList = (text: string) => text.split(/\r?\n|,|;/).map(x => x.replace(/^[-•*\s]+/, "").trim()).filter(Boolean);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Items already written elsewhere in the record (the intake form, the initial exam) that are not on this list yet,
 * offered with one click each so nobody types them in again. Staff still decide: nothing is added on its own.
 */
function FromRecord({ source, items, onAdd }: { source: string; items: string[]; onAdd: (item: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  if (!items.length) return null;
  async function add(list: string[]) {
    setBusy(true);
    try { for (const item of list) if (!(await onAdd(item))) break; } finally { setBusy(false); }
  }
  return (
    <div className="mb-3 rounded-2xl bg-brand-soft px-4 py-3 text-sm text-ink">
      <p className="mb-2">{source}. Not on the list yet; check with the patient, then add:</p>
      <div className="flex flex-wrap items-center gap-2">
        {items.map(item => <Button key={item} disabled={busy} onClick={() => add([item])}>+ {item}</Button>)}
        {items.length > 1 && <Button variant="primary" disabled={busy} onClick={() => add(items)}>Add all</Button>}
      </div>
    </div>
  );
}

function AllergiesCard() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const { data, loading, error, post } = usePatientData<Allergy[]>("allergies");
  // Allergies the patient wrote on the tablet intake form.
  const intake = patient!.clinicalRecords.find(r => r.section === "INTAKE_FORM");
  const answers = (intake?.payload ?? {}) as Record<string, string>;
  const fromIntake = data && answers.allergiesAny === "YES"
    ? splitList(answers.allergies ?? "").filter((x, i, all) => all.findIndex(y => sameName(x, y)) === i && !data.some(a => sameName(a.allergen, x)))
    : [];
  const [allergen, setAllergen] = useState("");
  const [reaction, setReaction] = useState("");
  const [severity, setSeverity] = useState("");
  const toast = useToast();
  async function save() {
    if (!allergen.trim()) return toast("Enter the allergen");
    if (await post({ allergen: allergen.trim(), reaction, severity }, "Allergy saved")) { setAllergen(""); setReaction(""); setSeverity(""); }
  }
  return (
    <Card title="Allergies / ADR">
      {can("allergies.write") && intake && (
        <FromRecord source={`From the patient's intake form (${fmtDate(intake.created_at)})`} items={fromIntake}
          onAdd={item => post({ allergen: item }, `Allergy added: ${item}`)} />
      )}
      {can("allergies.write") && (
      <Stack>
        <Grid cols={3}>
          <Input placeholder="Allergen" value={allergen} onChange={e => setAllergen(e.target.value)} />
          <Input placeholder="Reaction" value={reaction} onChange={e => setReaction(e.target.value)} />
          <Select aria-label="Severity" value={severity} onChange={e => setSeverity(e.target.value)}><option value="">Severity…</option>{["Mild", "Moderate", "Severe"].map(o => <option key={o}>{o}</option>)}</Select>
        </Grid>
        <Button variant="primary" onClick={save}>Add Allergy</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No allergies recorded." render={x => (
        <Item key={x.id}><b>{x.allergen}</b> <Pill tone={x.status === "ACTIVE" ? "red" : "gray"}>{x.status || "ACTIVE"}</Pill>{x.reaction ? ` — ${x.reaction}` : ""}{x.severity ? ` (${x.severity})` : ""}</Item>
      )} />
    </Card>
  );
}

function ReconciliationCard() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const { data, loading, error, post } = usePatientData<MedRec[]>("medication-reconciliation");
  // Medicines and supplements on the latest initial exam ("Existing medicines").
  const exam = patient!.clinicalRecords.find(r => r.section === "INITIAL_EXAM");
  const examMeds = ((exam?.payload as { medicines?: { kind?: string; name?: string }[] } | undefined)?.medicines ?? [])
    .filter(m => m.kind !== "Therapy").map(m => (m.name ?? "").trim()).filter(Boolean);
  const fromExam = data ? examMeds.filter((x, i, all) => all.findIndex(y => sameName(x, y)) === i && !data.some(m => sameName(m.medicine_name, x))) : [];
  const [f, setF] = useState({ medicineName: "", dose: "", route: "", frequency: "", source: "" });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value })) });
  async function save() {
    if (await post(f, "Medication reconciliation saved")) setF({ medicineName: "", dose: "", route: "", frequency: "", source: "" });
  }
  return (
    <Card title="Medication Reconciliation">
      {can("chart.write") && exam && (
        <FromRecord source={`From the initial exam (${fmtDate(exam.created_at)})`} items={fromExam}
          onAdd={item => post({ medicineName: item, source: `Initial exam ${fmtDate(exam.created_at)}` }, `Added: ${item}`)} />
      )}
      {can("chart.write") && (
      <Stack>
        <Grid cols={4}>
          <Input placeholder="Medicine" {...bind("medicineName")} />
          <Input placeholder="Dose" {...bind("dose")} />
          <Input placeholder="Route" {...bind("route")} />
          <Input placeholder="Frequency" {...bind("frequency")} />
        </Grid>
        <Input placeholder="Source" {...bind("source")} />
        <Button variant="primary" onClick={save}>Add Medication</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No reconciled medicines." render={x => (
        <Item key={x.id}><b>{x.medicine_name}</b> {x.dose} {x.route} {x.frequency}</Item>
      )} />
    </Card>
  );
}


/** Investigations: request one (and print the request for the lab); results follow on the request. */
function InvestigationsCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data, loading, error, post, reload } = usePatientData<Investigation[]>("investigations");
  const { data: settings } = useFetch<PrescriptionSettings>(can("prescriptions.read") ? "/api/settings/prescription" : null);
  const blank = { type: "", testName: "", reason: "", urgency: "ROUTINE", lab: "", requestedDate: "" };
  const [f, setF] = useState(blank);
  const [lang, setLang] = useState<Lang>("en");
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value })) });
  async function request() {
    if (!f.testName.trim()) return toast("Write which investigation is needed");
    if (await post({ ...f, requestedDate: f.requestedDate || undefined }, "Investigation requested")) setF(blank);
  }
  async function cancel(x: Investigation) {
    const reason = window.prompt(`Cancel the request for ${x.test_name}? Why is it no longer needed?`);
    if (reason === null) return;
    if (!reason.trim()) return toast("Give a reason for cancelling");
    try {
      await api(`/api/investigations/${x.id}/cancel`, { body: { reason } });
      toast("Request cancelled");
      reload();
    } catch (e) { toast(errMsg(e)); }
  }
  const print = (x: Investigation) => { if (patient && !printInvestigationRequest(patient, x, settings?.[lang], lang)) toast("Allow pop-ups for this site to print"); };
  const printResult = (x: Investigation) => { if (patient && !printInvestigationResults(patient, [x], settings?.[lang], lang)) toast("Allow pop-ups for this site to print"); };
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const withResult = (data ?? []).filter(x => x.status === "RESULTED" || x.status === "REVIEWED");
  function printAll() {
    if (!patient) return;
    const day = (x: Investigation) => (x.result_date ?? x.requested_date ?? x.created_at ?? "").slice(0, 10);
    const list = withResult.filter(x => (!from || day(x) >= from) && (!to || day(x) <= to));
    if (!list.length) { toast("No investigation results in this period"); return; }
    if (!printInvestigationResults(patient, list, settings?.[lang], lang, { from: from || undefined, to: to || undefined })) toast("Allow pop-ups for this site to print");
  }
  const [resultFor, setResultFor] = useState<string | null>(null);
  async function review(x: Investigation) {
    const note = window.prompt(`Mark the result of ${x.test_name} as reviewed. Note (optional), e.g. "discussed with patient", "repeat in 3 months":`);
    if (note === null) return;
    try {
      await api(`/api/investigations/${x.id}/review`, { body: { note } });
      toast("Result marked as reviewed");
      reload();
    } catch (e) { toast(errMsg(e)); }
  }
  const openReport = (x: Investigation) => {
    if (x.document_id) download(`/api/documents/${x.document_id}/download`, x.document_file_name || "report").catch(e => toast(errMsg(e)));
  };
  return (
    <Card title="Investigations">
      {can("chart.write") && (
      <Stack>
        <div className="text-sm font-semibold text-ink">Request an investigation</div>
        <Grid cols={3}>
          <Input placeholder="Investigation, e.g. CBC, MRI lumbar spine" aria-label="Investigation" {...bind("testName")} />
          <Input placeholder="Type, e.g. Blood test, MRI" aria-label="Type" {...bind("type")} />
          <Select aria-label="Urgency" {...bind("urgency")}><option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option></Select>
        </Grid>
        <Textarea placeholder="Clinical information / reason for the request" aria-label="Reason" {...bind("reason")} />
        <Grid cols={2}>
          <Input placeholder="Laboratory or imaging centre (optional)" aria-label="Laboratory" {...bind("lab")} />
          <Input type="date" aria-label="Requested date" title="Requested date (today if empty)" {...bind("requestedDate")} />
        </Grid>
        <Button variant="primary" onClick={request}>Request investigation</Button>
      </Stack>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-1 text-xs text-muted">
        {withResult.length > 0 && (
          <span className="mr-auto flex flex-wrap items-center gap-1.5">
            <Input type="date" aria-label="Results from" title="Results from (optional)" value={from} onChange={e => setFrom(e.target.value)} className="!w-auto !py-1 text-xs" />
            <span>to</span>
            <Input type="date" aria-label="Results to" title="Results to (optional)" value={to} onChange={e => setTo(e.target.value)} className="!w-auto !py-1 text-xs" />
            <Button onClick={printAll}>Print all results ({withResult.length})</Button>
          </span>
        )}
        Print in
        {(["en", "me"] as Lang[]).map(l => (
          <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}
            className={`rounded-md px-2 py-0.5 font-medium ${lang === l ? "bg-hover text-ink" : "hover:text-ink"}`}>{l === "en" ? "English" : "Crnogorski"}</button>
        ))}
      </div>
      <DataList items={data} loading={loading} error={error} empty="No investigations." render={x => {
        const st = INV_STATUS[x.status ?? (x.result_summary ? "RESULTED" : "REQUESTED")];
        return (
          <div key={x.id} className="border-b border-line py-2.5 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-ink">{x.test_name}</b>
              {x.investigation_type && <span className="text-sm text-muted">{x.investigation_type}</span>}
              <Pill tone={st.tone}>{st.label}</Pill>
              {x.urgency === "URGENT" && <Pill tone="red">Urgent</Pill>}
              {x.abnormal_flag && <Pill tone="red">Abnormal</Pill>}
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {[`requested ${fmtDate(x.requested_date ?? x.created_at ?? null)}`, x.ordered_by_name, x.lab ? `at ${x.lab}` : null].filter(Boolean).join(" · ")}
            </div>
            {x.reason && <div className="mt-1 text-sm text-ink-2">{x.reason}</div>}
            {(x.status === "RESULTED" || x.status === "REVIEWED" || x.result_summary) && (
              <div className="mt-1 text-sm">
                <span className="font-medium text-ink">Result{x.result_date ? ` (${fmtDate(x.result_date)})` : ""}:</span> {x.result_summary || "see the attached report"}
                {x.result_by_name && <span className="text-xs text-muted"> · entered by {x.result_by_name}</span>}
              </div>
            )}
            {x.document_id && can("documents.read") && (
              <button type="button" onClick={() => openReport(x)} className="mt-1 text-sm font-semibold text-brand hover:underline">
                Report: {x.document_title || x.document_file_name || "attached document"}
              </button>
            )}
            {x.status === "REVIEWED" && (
              <div className="mt-1 text-xs text-muted">Reviewed{x.reviewed_by_name ? ` by ${x.reviewed_by_name}` : ""}{x.reviewed_at ? ` on ${fmtDate(x.reviewed_at)}` : ""}{x.review_note ? `: ${x.review_note}` : ""}</div>
            )}
            {x.status === "CANCELLED" && <div className="mt-1 text-xs text-muted">Cancelled{x.cancelled_by_name ? ` by ${x.cancelled_by_name}` : ""}{x.cancel_reason ? `: ${x.cancel_reason}` : ""}</div>}
            {x.status !== "CANCELLED" && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Button onClick={() => print(x)}>Print request</Button>
                {(x.status === "RESULTED" || x.status === "REVIEWED") && <Button onClick={() => printResult(x)}>Print report</Button>}
                {(x.status === "REQUESTED" || x.status === "RESULTED") && can("chart.write") && resultFor !== x.id && (
                  <Button variant={x.status === "REQUESTED" ? "primary" : undefined} onClick={() => setResultFor(x.id)}>{x.status === "REQUESTED" ? "Add result" : "Correct result"}</Button>
                )}
                {x.status === "RESULTED" && can("investigations.review") && <Button variant="primary" onClick={() => review(x)}>Mark reviewed</Button>}
                {x.status === "REQUESTED" && can("chart.write") && <Button onClick={() => cancel(x)}>Cancel request</Button>}
              </div>
            )}
            {resultFor === x.id && patient && (
              <ResultForm inv={x} patientId={patient.patient_id} onClose={() => setResultFor(null)} onSaved={() => { setResultFor(null); reload(); }} />
            )}
          </div>
        );
      }} />
    </Card>
  );
}

/** Enter (or correct) the result of an investigation: date, summary, abnormal, and the report from the patient's Documents. */
function ResultForm({ inv, patientId, onClose, onSaved }: { inv: Investigation; patientId: string; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data: docs } = useFetch<PatientDocument[]>(can("documents.read") ? `/api/patients/${patientId}/documents` : null);
  const [f, setF] = useState({
    resultDate: inv.result_date ? inv.result_date.slice(0, 10) : new Date().toLocaleDateString("en-CA"),
    summary: inv.result_summary ?? "", abnormal: !!inv.abnormal_flag, documentId: inv.document_id ?? "",
  });
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.resultDate) return toast("Give the result date");
    if (!f.summary.trim() && !f.documentId) return toast("Write the result or attach the report");
    setBusy(true);
    try {
      await api(`/api/investigations/${inv.id}/result`, { body: { ...f, documentId: f.documentId || undefined } });
      toast(inv.status === "RESULTED" ? "Result corrected" : "Result saved");
      onSaved();
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <div className="mt-2 rounded-lg border border-line bg-hover/40 p-3">
      <Stack>
        <div className="text-sm font-semibold text-ink">Result of {inv.test_name}</div>
        <Grid cols={2}>
          <Field label="Result date"><Input type="date" value={f.resultDate} max={new Date().toLocaleDateString("en-CA")} onChange={e => setF(s => ({ ...s, resultDate: e.target.value }))} /></Field>
          <Field label="Report (from Documents)">
            <Select value={f.documentId} onChange={e => setF(s => ({ ...s, documentId: e.target.value }))}>
              <option value="">No report attached</option>
              {(docs ?? []).map(d => <option key={d.id} value={d.id}>{[d.title || d.file_name, d.report_date ? fmtDate(d.report_date) : fmtDate(d.uploaded_at)].join(" · ")}</option>)}
            </Select>
          </Field>
        </Grid>
        <Textarea placeholder="Result summary, e.g. Hb 11.2 g/dL, ESR 28 mm/h" aria-label="Result summary" value={f.summary} onChange={e => setF(s => ({ ...s, summary: e.target.value }))} />
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={f.abnormal} onChange={e => setF(s => ({ ...s, abnormal: e.target.checked }))} /> Abnormal result
        </label>
        <div className="text-xs text-muted">To attach a new report, upload it on the patient&apos;s Documents page first; it then appears in the list above.</div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={save} disabled={busy}>Save result</Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </Stack>
    </div>
  );
}

function OutcomesCard() {
  const { can } = useAuth();
  const { data, loading, error, post } = usePatientData<Outcome[]>("outcomes");
  const [f, setF] = useState({ domain: "", scaleName: "", score: "", date: "", narrative: "" });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value })) });
  async function save() {
    if (await post(f, "Outcome saved")) setF({ domain: "", scaleName: "", score: "", date: "", narrative: "" });
  }
  return (
    <Card title="Outcome Measurement">
      {can("outcomes.write") && (
      <Stack>
        <Grid cols={4}>
          <Input placeholder="Domain" {...bind("domain")} />
          <Input placeholder="Scale" {...bind("scaleName")} />
          <Input placeholder="Score" type="number" step="0.01" {...bind("score")} />
          <Input type="date" aria-label="Assessment date" {...bind("date")} />
        </Grid>
        <Textarea placeholder="Clinical narrative" {...bind("narrative")} />
        <Button variant="primary" onClick={save}>Save Outcome</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No outcomes." render={x => (
        <Item key={x.id}><b>{x.domain}</b> {x.scale_name}: {x.score ?? ""} — {x.narrative}</Item>
      )} />
    </Card>
  );
}

function ReferralsCard() {
  const { can } = useAuth();
  const { data, loading, error, post } = usePatientData<Referral[]>("referrals");
  const [f, setF] = useState({ referredTo: "", specialty: "", urgency: "ROUTINE", reason: "" });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value })) });
  async function save() {
    if (await post(f, "Referral saved")) setF(s => ({ ...s, referredTo: "", specialty: "", reason: "" }));
  }
  return (
    <Card title="Referral">
      {can("chart.write") && (
      <Stack>
        <Grid cols={3}>
          <Input placeholder="Referred to" {...bind("referredTo")} />
          <Input placeholder="Specialty" {...bind("specialty")} />
          <Select {...bind("urgency")}>{["ROUTINE", "URGENT", "EMERGENCY"].map(o => <option key={o}>{o}</option>)}</Select>
        </Grid>
        <Textarea placeholder="Reason" {...bind("reason")} />
        <Button variant="primary" onClick={save}>Create Referral</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No referrals." render={x => (
        <Item key={x.id}><b>{x.specialty}</b> → {x.referred_to} <Pill>{x.status}</Pill><br />{x.reason}</Item>
      )} />
    </Card>
  );
}

function CarePlanCard() {
  const { can } = useAuth();
  const { data, loading, error, post } = usePatientData<CarePlan[]>("care-plans");
  const [f, setF] = useState({ planType: "INTEGRATED", reviewDate: "", status: "ACTIVE", goals: "", interventions: "", monitoring: "" });
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value })) });
  async function save() {
    if (await post(f, "Care plan saved")) setF(s => ({ ...s, goals: "", interventions: "", monitoring: "" }));
  }
  return (
    <Card title="Integrated Care Plan">
      {can("chart.write") && (
      <Stack>
        <Grid cols={3}>
          <Input aria-label="Plan type" {...bind("planType")} />
          <Input type="date" aria-label="Review date" {...bind("reviewDate")} />
          <Select aria-label="Status" {...bind("status")}>{["ACTIVE", "COMPLETED", "ON HOLD"].map(o => <option key={o}>{o}</option>)}</Select>
        </Grid>
        <Grid cols={3}>
          <Textarea placeholder="Goals" {...bind("goals")} />
          <Textarea placeholder="Interventions" {...bind("interventions")} />
          <Textarea placeholder="Monitoring" {...bind("monitoring")} />
        </Grid>
        <Button variant="primary" onClick={save}>Save Care Plan</Button>
      </Stack>
      )}
      <DataList items={data} loading={loading} error={error} empty="No care plans." render={x => (
        <Item key={x.id}><b>{x.plan_type}</b> — review {x.review_date || "—"} <Pill>{x.status}</Pill></Item>
      )} />
    </Card>
  );
}
