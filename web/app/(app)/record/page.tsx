"use client";
// The whole chart on one page, like the doctor's notebook (OneNote): the initial exam at the top, then every dated
// entry below it in full: clinical notes, doctor's assessments, prescriptions and therapy sessions.
// Read-only: each entry links to its own page for writing and corrections.
import Link from "next/link";
import { detailRows, sessionTypeLabel } from "@/lib/session-types";
import { useState, type ReactNode } from "react";
import { ClipboardList, FileText, Flower2, FlaskConical, Leaf, ListChecks, MessageSquareText, NotebookPen, Pencil, PillBottle, Stethoscope, type LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { AYURVEDA_SECTION, ayurvedaRows, ayurvedaSummaryRows } from "@/lib/ayurveda";
import { usePatient } from "@/lib/patient";
import { TREATMENT_PLAN_SECTION, planRows, previousPlan } from "@/lib/treatment-plan";
import { medicineSentence, mixedLines, treatmentSentence } from "@/lib/prescription-text";
import { usePatientData } from "@/lib/use-patient-data";
import { INV_STATUS } from "@/lib/investigations";
import { INTAKE_FIELDS } from "@/lib/intake-form";
import type { Mark } from "@/lib/rich-text";
import { StyledText } from "@/components/rich-text";
import type { ClinicalRecord, DispensingHistory, Investigation, Prescription, TreatmentSession } from "@/lib/types";
import { DispensedLine, dispensingGroups } from "@/components/dispensing-history";
import { PatientJourney } from "@/components/patient-journey";
import { Card, Empty, PageHead, Pill, RequirePatient } from "@/components/ui";

export default function RecordPage() {
  return (
    <>
      <PageHead title="Patient record" subtitle="Everything on one page: the initial exam, then every dated intake form, note, assessment, prescription, investigation and therapy session." />
      <RequirePatient><Record /></RequirePatient>
    </>
  );
}

type Kind = "intake" | "note" | "doctor" | "ayurveda" | "plan" | "rx" | "dispensing" | "investigation" | "session";
interface Entry { key: string; at: string; kind: Kind; node: ReactNode }
const KIND: Record<Kind, { label: string; one: string; icon: LucideIcon; href: string }> = {
  intake: { label: "Intake forms", one: "Intake form (tablet)", icon: ClipboardList, href: "/documents" },
  note: { label: "Clinical notes", one: "Clinical note", icon: MessageSquareText, href: "/notes" },
  doctor: { label: "Doctor", one: "Doctor's assessment", icon: Stethoscope, href: "/doctor" },
  ayurveda: { label: "Ayurveda", one: "Ayurveda assessment", icon: Flower2, href: "/ayurveda" },
  plan: { label: "Treatment plans", one: "Treatment plan", icon: ListChecks, href: "/treatment-plan" },
  rx: { label: "Prescriptions", one: "Prescription", icon: FileText, href: "/prescription" },
  dispensing: { label: "Dispensing", one: "Dispensed", icon: PillBottle, href: "/prescription" },
  investigation: { label: "Investigations", one: "Investigation", icon: FlaskConical, href: "/clinical" },
  session: { label: "Treatments", one: "Treatment", icon: Leaf, href: "/sessions" },
};

/** Latest version of each record: versions replaced by a correction are left out. */
function current(records: ClinicalRecord[], section: string) {
  const all = records.filter(r => r.section === section);
  const replaced = new Set(all.map(r => r.amended_from).filter(Boolean));
  return all.filter(r => !replaced.has(r.record_id));
}

const chip = (on: boolean) =>
  `rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors ${on ? "border-brand bg-brand text-white" : "border-line-strong bg-white text-ink hover:bg-subtle"}`;

function Record() {
  const { patient } = usePatient();
  const { can } = useAuth();
  const sessions = usePatientData<TreatmentSession[]>("treatment-sessions");
  const investigations = usePatientData<Investigation[]>("investigations");
  const dispensing = usePatientData<DispensingHistory>("dispensing");
  const [show, setShow] = useState<Set<Kind>>(() => new Set(["intake", "note", "doctor", "ayurveda", "plan", "rx", "dispensing", "investigation", "session"]));
  const [newestFirst, setNewestFirst] = useState(false);
  const records = patient!.clinicalRecords;
  const exam = current(records, "INITIAL_EXAM")[0];

  const entries: Entry[] = [
    ...records.filter(r => r.section === "INTAKE_FORM").map(r => ({ key: r.record_id, at: r.created_at, kind: "intake" as const, node: <IntakeEntry r={r} /> })),
    ...current(records, "NOTE").map(r => ({ key: r.record_id, at: r.created_at, kind: "note" as const, node: <NoteEntry r={r} /> })),
    ...current(records, "INTEGRATED_CLINICAL_ASSESSMENT").map(r => ({ key: r.record_id, at: r.created_at, kind: "doctor" as const, node: <DoctorEntry r={r} /> })),
    ...current(records, AYURVEDA_SECTION).map(r => ({ key: r.record_id, at: r.created_at, kind: "ayurveda" as const, node: <AyurvedaEntry r={r} /> })),
    ...current(records, TREATMENT_PLAN_SECTION).map(r => ({ key: r.record_id, at: r.created_at, kind: "plan" as const, node: <PlanEntry r={r} prev={previousPlan(records, r)} /> })),
    ...(can("prescriptions.read") ? patient!.prescriptions ?? [] : []).map(rx => ({ key: rx.prescription_id, at: rx.prescribed_at, kind: "rx" as const, node: <RxEntry rx={rx} /> })),
    ...dispensingGroups(dispensing.data?.items ?? []).map(g => ({ key: g.key, at: g.at, kind: "dispensing" as const, node: <DispensingEntry g={g} /> })),
    ...(investigations.data ?? []).map(x => ({ key: x.id, at: x.created_at ?? `${(x.requested_date ?? "").slice(0, 10)}T12:00`, kind: "investigation" as const, node: <InvestigationEntry x={x} /> })),
    ...(sessions.data ?? []).map(s => ({ key: s.id, at: `${s.session_date.slice(0, 10)}T${s.start_time?.slice(0, 5) ?? "12:00"}`, kind: "session" as const, node: <SessionEntry s={s} /> })),
  ].filter(e => show.has(e.kind)).sort((a, b) => (newestFirst ? -1 : 1) * (new Date(a.at).getTime() - new Date(b.at).getTime()));

  // One heading per day, as in a notebook.
  const days: { day: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const d = new Date(e.at);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (days.at(-1)?.day === day) days.at(-1)!.items.push(e);
    else days.push({ day, items: [e] });
  }
  const toggle = (k: Kind) => setShow(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <>
      <PatientJourney patient={patient!} sessions={sessions.data ?? null} />
      <ExamSection r={exam} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(Object.keys(KIND) as Kind[]).map(k => {
          const { label, icon: Icon } = KIND[k];
          return <button key={k} type="button" className={`${chip(show.has(k))} inline-flex items-center gap-1.5`} aria-pressed={show.has(k)} onClick={() => toggle(k)}><Icon size={16} /> {label}</button>;
        })}
        <button type="button" className={`${chip(false)} ml-auto`} onClick={() => setNewestFirst(v => !v)}>{newestFirst ? "Newest first" : "Oldest first"}</button>
      </div>

      {sessions.error && <p className="mb-3 text-sm text-danger">Could not load therapy sessions: {sessions.error}</p>}
      {days.length ? days.map(({ day, items }) => (
        <section key={day} className="mb-3">
          <h2 className="mb-3 flex items-center gap-3 text-base font-semibold text-ink">
            <span className="rounded-lg bg-brand-soft px-2.5 py-1 text-brand">{fmtDate(day)}</span>
            <span className="h-px flex-1 bg-line" />
          </h2>
          <div className="space-y-4">{items.map(e => <div key={e.kind + e.key}>{e.node}</div>)}</div>
        </section>
      )) : <Card><Empty>{sessions.loading ? "Loading…" : "Nothing recorded after the initial exam yet."}</Empty></Card>}
    </>
  );
}

/** A dated entry: a white card with its kind, time, author and a link to the page where it is written. */
function EntryCard({ kind, at, by, tags, children }: { kind: Kind; at: string; by?: string | null; tags?: ReactNode; children: ReactNode }) {
  const { one, icon: Icon, href } = KIND[kind];
  return (
    <article className="rounded-2xl bg-white p-5 shadow-card">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink"><Icon size={17} className="text-brand" /> {one}</span>
        <span className="text-sm text-muted">{at.length > 10 ? new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }) : ""}{by ? ` · ${by}` : ""}</span>
        {tags}
        <Link href={href} className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><Pencil size={14} /> Open</Link>
      </header>
      {children}
    </article>
  );
}

/** Label + text rows, only the filled ones; multi-line text keeps its lines. */
function Rows({ rows, cols = 2 }: { rows: [label: string, text: string | null | undefined, marks?: Mark[]][]; cols?: 1 | 2 }) {
  const filled = rows.filter(([, v]) => v && String(v).trim());
  if (!filled.length) return null;
  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-3 text-sm ${cols === 2 ? "lg:grid-cols-2" : ""}`}>
      {filled.map(([k, v, marks]) => (
        <div key={k}><dt className="text-[13px] font-bold text-ink">{k}</dt><dd className="m-0 whitespace-pre-wrap text-ink-2"><StyledText text={String(v)} marks={marks} /></dd></div>
      ))}
    </dl>
  );
}

interface ExamPayload {
  diagnosis?: string; diagnosisInfo?: string; observations?: string; diet?: string; liquids?: string; exercise?: string; notes?: string;
  medicines?: { kind?: string; name?: string; generic?: string; reason?: string; prescribedBy?: string }[];
}
const KIND_ORDER = ["Medicine", "Supplement", "Therapy"];

function ExamSection({ r }: { r?: ClinicalRecord }) {
  const head = (
    <span className="inline-flex items-center gap-2"><NotebookPen size={18} className="text-brand" /> Initial exam{r ? ` · ${fmtDateTime(r.created_at)}` : ""}</span>
  );
  if (!r) return <Card title="Initial exam" aside={<Link href="/exam" className="text-sm font-semibold text-brand hover:underline">Write the initial exam</Link>}><Empty>No initial exam yet.</Empty></Card>;
  const p = (r.payload ?? {}) as ExamPayload;
  const meds = (p.medicines ?? []).filter(m => m.name || m.generic)
    .sort((a, b) => (KIND_ORDER.indexOf(a.kind ?? "") + 4) % 4 - (KIND_ORDER.indexOf(b.kind ?? "") + 4) % 4);
  return (
    <section className="mb-3 overflow-hidden rounded-2xl bg-white shadow-card">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-4 text-base font-semibold text-ink">
        {head}
        {r.author_name && <span className="text-sm font-normal text-muted">· {r.author_name}</span>}
        <Link href="/exam" className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"><Pencil size={14} /> Open</Link>
      </header>
      <div className="space-y-4 p-6">
        {p.diagnosis && <div><div className="text-xs font-medium text-muted">Diagnosis</div><div className="text-lg font-semibold text-ink">{p.diagnosis}</div></div>}
        <Rows cols={1} rows={[["Diagnosis explanation", p.diagnosisInfo], ["Symptoms, pulse notes & observation", p.observations]]} />
        {meds.length > 0 && (
          <div>
            <div className="mb-1 text-xs font-medium text-muted">Existing medicines</div>
            <ul className="m-0 list-none space-y-1 p-0 text-sm text-ink-2">
              {meds.map((m, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <Pill tone={m.kind === "Supplement" ? "sky" : m.kind === "Therapy" ? "amber" : "gray"}>{m.kind || "Medicine"}</Pill>
                  <b className="text-ink">{m.name}</b>{m.generic && <span>({m.generic})</span>}{m.reason && <span>— {m.reason}</span>}{m.prescribedBy && <span className="text-muted">· {m.prescribedBy}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Rows rows={[["Diet", p.diet], ["Liquid intake", p.liquids], ["Exercise", p.exercise], ["Other notes", p.notes]]} />
      </div>
    </section>
  );
}

function NoteEntry({ r }: { r: ClinicalRecord }) {
  const p = (r.payload ?? {}) as Record<string, unknown>;
  const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  const structured = "reports" in p || "observation" in p || "plan" in p;
  const progress = s("progress");
  return (
    <EntryCard kind="note" at={r.created_at} by={r.author_name} tags={<>
      <Pill tone="sky">{s("type") || "Note"}</Pill>
      {s("contact") && <Pill tone="gray">{s("contact")}</Pill>}
      {progress && <Pill tone={progress === "Better" ? "green" : progress === "Worse" ? "red" : "amber"}>{progress}</Pill>}
      {(r.version ?? 1) > 1 && <Pill tone="amber">Corrected</Pill>}
    </>}>
      {structured
        ? <Rows rows={[["Patient reports", s("reports")], ["Pulse & observation", s("observation")], ["Plan / advice", s("plan")]]} />
        : <p className="m-0 whitespace-pre-wrap text-sm text-ink-2">{s("text")}</p>}
      {(s("weight") || s("bp") || s("followUp") || p.therapyChanged === true) && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {s("weight") && <Pill tone="gray">Weight {s("weight")} kg</Pill>}
          {s("bp") && <Pill tone="gray">BP {s("bp")}</Pill>}
          {p.therapyChanged === true && <Pill tone="amber">Therapy changed</Pill>}
          {s("followUp") && <Pill tone="sky">Next follow-up {fmtDate(s("followUp").slice(0, 10))}</Pill>}
        </div>
      )}
    </EntryCard>
  );
}

function PlanEntry({ r, prev }: { r: ClinicalRecord; prev?: ClinicalRecord }) {
  return (
    <EntryCard kind="plan" at={r.created_at} by={r.author_name} tags={r.signed_at ? <Pill>Signed</Pill> : undefined}>
      <Rows rows={planRows(r.payload, prev?.payload)} />
    </EntryCard>
  );
}

/** What the patient wrote on the tablet intake form, every answered question; the signed PDF is in Documents. */
function IntakeEntry({ r }: { r: ClinicalRecord }) {
  const a = (r.payload ?? {}) as Record<string, string>;
  const show = (k: string, v: string) => {
    const f = INTAKE_FIELDS.find(x => x.key === k)!;
    return f.kind === "yesno" ? (v === "YES" ? "Yes" : "No") : f.kind === "date" ? fmtDate(v) : v;
  };
  const rows: [string, string][] = INTAKE_FIELDS.filter(f => a[f.key] && String(a[f.key]).trim() && f.key !== "name").map(f => [f.en, show(f.key, a[f.key])]);
  return (
    <EntryCard kind="intake" at={r.created_at} by={a.source === "patient" ? "Filled in by the patient" : r.author_name} tags={<Pill>Signed PDF in Documents</Pill>}>
      {rows.length ? <Rows rows={rows} /> : <p className="text-sm text-muted">No answers on this form.</p>}
    </EntryCard>
  );
}

function AyurvedaEntry({ r }: { r: ClinicalRecord }) {
  return (
    <EntryCard kind="ayurveda" at={r.created_at} by={r.author_name} tags={r.signed_at ? <Pill>Signed</Pill> : undefined}>
      <Rows rows={ayurvedaSummaryRows(r)} />
    </EntryCard>
  );
}

function DoctorEntry({ r }: { r: ClinicalRecord }) {
  const p = r.payload ?? {};
  const st = p.textStyle ?? {};
  const v = p.vitals ?? {};
  const vitals = ([["BP", v.bp], ["Pulse", v.pulse], ["Temp", v.temp], ["SpO₂", v.spo2], ["Height", v.height && `${v.height} cm`], ["Weight", v.weight && `${v.weight} kg`], ["BMI", v.bmi], ["RR", v.rr]] as const).filter(([, x]) => x);
  const ayur = [["Prakriti", p.prakriti], ["Vikriti", p.vikriti], ["Agni", p.agni], ["Ama", p.ama]].filter(([, x]) => x);
  return (
    <EntryCard kind="doctor" at={r.created_at} by={r.author_name} tags={r.signed_at ? <Pill>Signed</Pill> : undefined}>
      <div className="space-y-3">
        <Rows cols={1} rows={[["Chief complaints", p.chiefComplaints, st.chiefComplaints]]} />
        <Rows rows={[["History of Present Illness (HPI)", p.hpi, st.hpi], ["Past medical/surgical history", p.pastHistory, st.pastHistory]]} />
        {vitals.length > 0 && <div className="flex flex-wrap gap-2 text-sm">{vitals.map(([k, x]) => <Pill key={k} tone="gray">{k} {x}</Pill>)}</div>}
        <Rows rows={[["Family/social/lifestyle", p.familyHistory, st.familyHistory], ["Diagnosis / assessment", p.modernDiagnosis, st.modernDiagnosis]]} />
        <Rows cols={1} rows={[["Differential diagnosis", p.differentialDiagnosis, st.differentialDiagnosis]]} />
        {ayur.length > 0 && <div className="flex flex-wrap gap-2 text-sm">{ayur.map(([k, x]) => <Pill key={k} tone="sky">{k}: {x}</Pill>)}</div>}
        <Rows rows={ayurvedaRows(p)} />
        <Rows rows={[[Object.values(p.ashtavidhaParts ?? {}).some(Boolean) ? "Ashtavidha notes" : "Ashtavidha Pariksha", p.ashtavidha], ["Ayurvedic diagnosis / assessment", p.ayurvedaDiagnosis], ["Findings", p.findings, st.findings], ["Modern findings", p.modernFindings], ["Ayurveda findings", p.ayurvedaFindings]]} />
        <Rows cols={1} rows={[["Correlation", p.correlation, st.correlation]]} />
        <Rows rows={[["Impression", p.integratedImpression, st.integratedImpression], ["Goals / safety / monitoring", p.goalsSafety, st.goalsSafety]]} />
      </div>
    </EntryCard>
  );
}

/** Medicines handed out by the pharmacy at one time for one prescription. */
function DispensingEntry({ g }: { g: ReturnType<typeof dispensingGroups>[number] }) {
  return (
    <EntryCard kind="dispensing" at={g.at} by={g.by} tags={<>
      <b className="text-sm text-ink">{g.rxNo}</b>
      {g.where && <Pill tone="sky">{g.where}</Pill>}
    </>}>
      <ul className="m-0 pl-5 text-sm text-ink-2">{g.lines.map(it => <DispensedLine key={it.id} it={it} />)}</ul>
    </EntryCard>
  );
}

function RxEntry({ rx }: { rx: Prescription }) {
  const lang = rx.language ?? "en";
  const status = rx.status === "DISPENSED" ? "Dispensed" : rx.status === "CANCELLED" ? "Cancelled" : "Issued";
  return (
    <EntryCard kind="rx" at={rx.prescribed_at} tags={<>
      <b className="text-sm text-ink">{rx.prescription_no}</b>
      <Pill tone={rx.status === "CANCELLED" ? "red" : rx.status === "DISPENSED" ? "gray" : "green"}>{status}</Pill>
      <Pill tone="sky">{lang === "me" ? "Crnogorski" : "English"}</Pill>
    </>}>
      {rx.diagnosis && <p className="m-0 mb-2 text-sm"><span className="text-xs font-medium text-muted">Diagnosis </span><b className="text-ink">{rx.diagnosis}</b></p>}
      {!!rx.medicines?.length && (
        <ol className="m-0 pl-5 text-sm text-ink-2">
          {mixedLines(rx.medicines).map(({ m, powders }, i) => { const s = medicineSentence(m, lang, powders); return <li key={i} className="py-0.5"><b className="text-ink">{s.heading}:</b> {s.text}</li>; })}
        </ol>
      )}
      {!!rx.treatments?.length && (
        <ul className="m-0 mt-1 pl-5 text-sm text-ink-2">
          {rx.treatments.map((t, i) => { const s = treatmentSentence(t, lang); return <li key={i} className="py-0.5"><b className="text-ink">{s.heading}:</b> {s.text}</li>; })}
        </ul>
      )}
      <div className="mt-3"><Rows rows={[["Changes to existing medications", rx.medication_changes], ["Dietary recommendations", rx.diet], ["Internal notes", rx.notes]]} /></div>
    </EntryCard>
  );
}

/** An investigation, dated when it was requested, with its result and review as they are now. */
function InvestigationEntry({ x }: { x: Investigation }) {
  const st = INV_STATUS[x.status ?? (x.result_summary ? "RESULTED" : "REQUESTED")];
  return (
    <EntryCard kind="investigation" at={x.created_at ?? (x.requested_date ?? "").slice(0, 10)} by={x.ordered_by_name} tags={<>
      <Pill tone="sky">{x.test_name}</Pill>
      <Pill tone={st.tone}>{st.label}</Pill>
      {x.urgency === "URGENT" && <Pill tone="red">Urgent</Pill>}
      {x.abnormal_flag && <Pill tone="red">Abnormal</Pill>}
    </>}>
      <Rows rows={[
        ["Type", x.investigation_type], ["Laboratory / centre", x.lab], ["Reason", x.reason],
        ["Result", x.result_summary ? `${x.result_date ? `${fmtDate(x.result_date)}: ` : ""}${x.result_summary}` : null],
        ["Report", x.document_title || x.document_file_name],
        ["Reviewed", x.status === "REVIEWED" ? [x.reviewed_by_name, x.reviewed_at ? fmtDate(x.reviewed_at) : null, x.review_note].filter(Boolean).join(" · ") : null],
        ["Cancelled", x.status === "CANCELLED" ? [x.cancelled_by_name, x.cancel_reason].filter(Boolean).join(": ") : null],
      ]} />
    </EntryCard>
  );
}

function SessionEntry({ s }: { s: TreatmentSession }) {
  const time = [s.start_time, s.end_time].map(t => t?.slice(0, 5)).filter(Boolean).join("–");
  return (
    <EntryCard kind="session" at={s.session_date.slice(0, 10)} by={s.practitioner_name} tags={<>
      {time && <span className="text-sm text-muted">{time}</span>}
      <Pill tone={s.status === "COMPLETED" ? "green" : s.status === "CANCELLED" ? "gray" : "amber"}>{s.status === "COMPLETED" ? "Completed" : s.status === "CANCELLED" ? "Cancelled" : "Planned"}</Pill>
      {s.session_type && <Pill tone="gray">{sessionTypeLabel(s.session_type)}</Pill>}
      {s.treatment_name && <Pill tone="sky">{s.treatment_name}</Pill>}
    </>}>
      {s.adverse_event && <div role="alert" className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"><b>Adverse event:</b> {s.adverse_event}</div>}
      <Rows rows={[["Procedure / therapy done", s.procedure_notes], ...detailRows(s.session_type, s.details), ["Materials / products used", s.materials], ["Assessment before", s.pre_assessment], ["Assessment after", s.post_assessment], ["Tolerance", s.tolerance], ["Response", s.response]]} />
    </EntryCard>
  );
}
