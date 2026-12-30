"use client";
// One place on the Doctor page to see the patient's clinical history that is recorded elsewhere:
// active allergies, current medicines (Initial exam + Medication Reconciliation) and the latest vitals.
// Read-only: each part links to the page where it is edited. Nothing new is stored.
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { AYURVEDA_SECTION, ayurvedaSummaryRows } from "@/lib/ayurveda";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { TREATMENT_PLAN_SECTION, planRows, previousPlan, readPlan } from "@/lib/treatment-plan";
import { usePatient } from "@/lib/patient";
import { SESSION_TYPES, detailRows, sessionTypeLabel } from "@/lib/session-types";
import { INV_STATUS } from "@/lib/investigations";
import type { Mark, TextStyle } from "@/lib/rich-text";
import { StyledText } from "@/components/rich-text";
import type { ClinicalRecord, DispensingHistory, Investigation, MedRec, TreatmentSession } from "@/lib/types";
import { DispensedLine, dispensingGroups } from "@/components/dispensing-history";
import type { SavedLetter } from "@/lib/print";
import { useFetch } from "@/lib/use-fetch";
import { Card, Pill } from "@/components/ui";

const VITALS = [["bp", "BP", "mmHg"], ["pulse", "Pulse", "/min"], ["temp", "Temp", "°C"], ["spo2", "SpO₂", "%"], ["rr", "Resp. rate", "/min"], ["height", "Height", "cm"], ["weight", "Weight", "kg"], ["bmi", "BMI", ""]] as const;

type Vitals = Record<string, string | undefined>;
interface ExamMed { kind?: string; name?: string; generic?: string; reason?: string; prescribedBy?: string }

const filled = (v: Vitals) => VITALS.some(([k]) => String(v[k] ?? "").trim());

function Section({ title, edit, children }: { title: string; edit: { href: string; label: string }[]; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="flex gap-3 text-xs">
          {edit.map(e => <Link key={e.href + e.label} href={e.href} className="font-semibold text-brand hover:underline">{e.label}</Link>)}
        </span>
      </div>
      {children}
    </div>
  );
}

const None = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted">{children}</p>;

export function ClinicalHistorySummary() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const records = patient!.clinicalRecords as ClinicalRecord[];
  const medrec = useFetch<MedRec[]>(can("medrec.read") ? `/api/patients/${patient!.patient_id}/medication-reconciliation` : null);

  // Allergies come with the patient (registration, intake form and Clinical modules all write to the same list).
  const allergies = patient!.allergies;

  // Current medicines: the latest Initial exam's "Existing medicines" plus the reconciled list.
  const exam = records.find(r => r.section === "INITIAL_EXAM");
  const examMeds = ((exam?.payload as { medicines?: ExamMed[] } | null)?.medicines ?? []).filter(m => m.name?.trim());
  const recMeds = medrec.data ?? [];

  // Latest vitals: the newest of the nurse's Vitals entries and the vitals typed in a doctor's assessment.
  const allVitals = records
    .map(r => r.section === "VITALS" ? { r, v: (r.payload ?? {}) as Vitals, from: "Clinical modules" }
      : r.section === "INTEGRATED_CLINICAL_ASSESSMENT" ? { r, v: ((r.payload as { vitals?: Vitals } | null)?.vitals ?? {}), from: "Doctor assessment" } : null)
    .filter((x): x is { r: ClinicalRecord; v: Vitals; from: string } => !!x && filled(x.v))
    .sort((a, b) => b.r.created_at.localeCompare(a.r.created_at));
  const vitals = allVitals[0];

  return (
    <>
    <Card title="Allergies, medicines and vitals" aside={<Pill tone="gray">Recorded on other pages</Pill>}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Section title="Allergies / ADR" edit={[{ href: "/clinical", label: "Edit in Clinical modules" }]}>
          {!allergies ? <None>Not visible for your role.</None>
            : !allergies.length ? <None>No known allergies recorded.</None>
            : (
              <ul className="space-y-1.5 text-sm">
                {allergies.map(a => (
                  <li key={a.id}>
                    <b>{a.allergen}</b>
                    {a.severity && <span className="ml-2"><Pill tone={a.severity === "Severe" ? "red" : "amber"}>{a.severity}</Pill></span>}
                    {a.reaction && <span className="block text-muted">{a.reaction}</span>}
                  </li>
                ))}
              </ul>
            )}
        </Section>

        <Section title="Current medicines" edit={[{ href: "/exam", label: "Initial exam" }, { href: "/clinical", label: "Reconciliation" }]}>
          {!examMeds.length && !recMeds.length ? <None>{medrec.loading ? "Loading…" : "No current medicines recorded."}</None> : (
            <ul className="space-y-1.5 text-sm">
              {examMeds.map((m, i) => (
                <li key={`e${i}`}>
                  <b>{m.name}</b>{m.generic && <span className="text-muted"> ({m.generic})</span>}
                  {m.kind && m.kind !== "Medicine" && <span className="ml-2"><Pill tone="gray">{m.kind}</Pill></span>}
                  {(m.reason || m.prescribedBy) && <span className="block text-muted">{[m.reason, m.prescribedBy && `by ${m.prescribedBy}`].filter(Boolean).join(" · ")}</span>}
                </li>
              ))}
              {recMeds.map(m => (
                <li key={m.id}>
                  <b>{m.medicine_name}</b>
                  {[m.dose, m.route, m.frequency].some(Boolean) && <span className="block text-muted">{[m.dose, m.route, m.frequency].filter(Boolean).join(" · ")}</span>}
                </li>
              ))}
            </ul>
          )}
          {medrec.error && <p className="mt-1 text-xs text-danger">Reconciliation list could not be loaded.</p>}
        </Section>

        <Section title="Latest vitals" edit={[{ href: "/clinical", label: "Add in Clinical modules" }]}>
          {!vitals ? <None>No vitals recorded.</None> : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {VITALS.filter(([k]) => String(vitals.v[k] ?? "").trim()).map(([k, label, unit]) => (
                  <div key={k} className="flex justify-between gap-2"><dt className="text-muted">{label}</dt><dd className="font-medium">{vitals.v[k]}{unit && ` ${unit}`}</dd></div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-muted">{fmtDateTime(vitals.r.created_at)} · {vitals.from}{vitals.r.author_name ? ` · ${vitals.r.author_name}` : ""}</p>
            </>
          )}
        </Section>
      </div>
    </Card>

    <AssessmentHistory records={records.filter(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT")} />
    <PlanHistory records={records.filter(r => r.section === TREATMENT_PLAN_SECTION)} />
    <SessionHistory patientId={patient!.patient_id} />
    <InvestigationHistory patientId={patient!.patient_id} />
    {(can("prescriptions.read") || can("pharmacy.read") || can("clinical.read")) && <DispensingSummary patientId={patient!.patient_id} />}
    <AyurvedaHistory records={records.filter(r => r.section === AYURVEDA_SECTION)} />
    <ExamHistory records={records.filter(r => r.section === "INITIAL_EXAM")} />
    <VitalsHistory rows={allVitals} />
    <LetterHistory patientId={patient!.patient_id} />
    </>
  );
}

/** One saved record: date and author as the heading; the newest is open, older ones open on click. */
function Entry({ r, title, open, children }: { r: ClinicalRecord; title?: string; open: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="border-b border-line py-3 last:border-0">
      <summary className="cursor-pointer text-sm">
        <b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""}{title ? ` — ${title}` : ""}
        {r.signed_at && <span className="ml-2"><Pill>Signed</Pill></span>}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Label / text pairs; empty ones are left out. */
function Fields({ rows }: { rows: [label: string, text: unknown, marks?: Mark[]][] }) {
  const shown = rows.filter(([, v]) => typeof v === "string" && v.trim()) as [string, string, Mark[]?][];
  if (!shown.length) return <None>Nothing written in this record.</None>;
  return (
    <dl className="m-0 grid grid-cols-1 gap-x-8 gap-y-3 text-sm md:grid-cols-2">
      {shown.map(([k, v, marks]) => (
        <div key={k} className="min-w-0">
          <dt className="font-medium text-ink">{k}</dt>
          <dd className="m-0 whitespace-pre-wrap text-ink-2"><StyledText text={v} marks={marks} /></dd>
        </div>
      ))}
    </dl>
  );
}

function AssessmentHistory({ records }: { records: ClinicalRecord[] }) {
  return (
    <Card title="Complaint and medical history" aside={<span className="flex items-center gap-3"><Pill tone="gray">{records.length}</Pill><Link href="/doctor" className="text-xs font-semibold text-brand hover:underline">Open Doctor page</Link></span>}>
      {!records.length ? <None>No doctor assessment saved yet.</None> : records.map((r, i) => {
        const p = (r.payload ?? {}) as Record<string, unknown>;
        const st = (p.textStyle ?? {}) as TextStyle;
        // Older records kept modern and Ayurveda findings apart; show both under Findings.
        const findings = p.findings ?? [p.modernFindings, p.ayurvedaFindings].filter(x => typeof x === "string" && x.trim()).join("\n\n");
        return (
          <Entry key={r.record_id} r={r} title={typeof p.modernDiagnosis === "string" ? p.modernDiagnosis : undefined} open={i === 0}>
            <Fields rows={[
              ["Chief complaints", p.chiefComplaints, st.chiefComplaints], ["History of Present Illness (HPI)", p.hpi, st.hpi],
              ["Past medical/surgical history", p.pastHistory, st.pastHistory], ["Family/social/lifestyle", p.familyHistory, st.familyHistory],
              ["Diagnosis / assessment", p.modernDiagnosis, st.modernDiagnosis], ["Differential diagnosis", p.differentialDiagnosis, st.differentialDiagnosis],
              ["Findings", findings, st.findings], ["Correlation", p.correlation, st.correlation],
              ["Impression", p.integratedImpression, st.integratedImpression], ["Goals / safety / monitoring", p.goalsSafety, st.goalsSafety],
            ]} />
          </Entry>
        );
      })}
    </Card>
  );
}

function PlanHistory({ records }: { records: ClinicalRecord[] }) {
  return (
    <Card title="Treatment plan history" aside={<span className="flex items-center gap-3"><Pill tone="gray">{records.length}</Pill><Link href="/treatment-plan" className="text-xs font-semibold text-brand hover:underline">Open Treatment plan</Link></span>}>
      {!records.length ? <None>No treatment plan saved yet.</None> : records.map((r, i) => (
        <Entry key={r.record_id} r={r} title={readPlan(r.payload).status} open={i === 0}>
          <Fields rows={planRows(r.payload, previousPlan(records, r)?.payload)} />
        </Entry>
      ))}
    </Card>
  );
}

/** Investigations: requests, results and the doctor's review, newest first. */
function InvestigationHistory({ patientId }: { patientId: string }) {
  const { data, error, loading } = useFetch<Investigation[]>(`/api/patients/${patientId}/investigations`);
  const open = (data ?? []).filter(i => i.status === "REQUESTED" || i.status === "RESULTED").length;
  return (
    <Card title="Investigations" aside={<span className="flex items-center gap-3"><Pill tone="gray">{data?.length ?? 0}</Pill>{!!open && <Pill tone="amber">{`${open} open`}</Pill>}<Link href="/clinical" className="text-xs font-semibold text-brand hover:underline">Open Clinical modules</Link></span>}>
      {error ? <None>Could not load: {error}</None> : loading && !data ? <None>Loading…</None> : !data?.length ? <None>No investigations yet.</None> : data.map((x, i) => {
        const st = INV_STATUS[x.status ?? (x.result_summary ? "RESULTED" : "REQUESTED")];
        return (
          <details key={x.id} open={i === 0} className="border-b border-line py-3 last:border-0">
            <summary className="cursor-pointer text-sm">
              <b>{fmtDate(x.result_date ?? x.requested_date ?? x.created_at ?? null)}</b> — {x.test_name}
              <span className="ml-2"><Pill tone={st.tone}>{st.label}</Pill></span>
              {x.urgency === "URGENT" && <span className="ml-1"><Pill tone="red">Urgent</Pill></span>}
              {x.abnormal_flag && <span className="ml-1"><Pill tone="red">Abnormal</Pill></span>}
            </summary>
            <div className="mt-3">
              <Fields rows={[
                ["Type", x.investigation_type], ["Requested", [fmtDate(x.requested_date ?? null), x.ordered_by_name, x.lab].filter(Boolean).join(" · ")],
                ["Reason", x.reason], ["Result", x.result_summary ? `${x.result_date ? `${fmtDate(x.result_date)}: ` : ""}${x.result_summary}` : null],
                ["Report", x.document_title || x.document_file_name],
                ["Reviewed", x.status === "REVIEWED" ? [x.reviewed_by_name, x.reviewed_at ? fmtDate(x.reviewed_at) : null, x.review_note].filter(Boolean).join(" · ") : null],
                ["Cancelled", x.status === "CANCELLED" ? [x.cancelled_by_name, x.cancel_reason].filter(Boolean).join(": ") : null],
              ]} />
            </div>
          </details>
        );
      })}
    </Card>
  );
}

/** Medicines the pharmacy handed out (batch, quantity, who), newest first, and prescriptions still waiting. */
function DispensingSummary({ patientId }: { patientId: string }) {
  const { data, error, loading } = useFetch<DispensingHistory>(`/api/patients/${patientId}/dispensing`);
  const groups = dispensingGroups(data?.items ?? []);
  return (
    <Card title="Medicines dispensed" aside={<span className="flex items-center gap-3"><Pill tone="gray">{groups.length}</Pill>{!!data?.waiting.length && <Pill tone="amber">{`${data.waiting.length} waiting at the pharmacy`}</Pill>}<Link href="/prescription" className="text-xs font-semibold text-brand hover:underline">Open Prescription</Link></span>}>
      {error ? <None>Could not load: {error}</None> : loading && !data ? <None>Loading…</None> : !groups.length ? <None>Nothing dispensed yet.</None> : groups.map((g, i) => (
        <details key={g.key} open={i === 0} className="border-b border-line py-3 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDateTime(g.at)}</b> — {g.rxNo}{g.by ? ` · ${g.by}` : ""}{g.where ? ` · ${g.where}` : ""}</summary>
          <ul className="m-0 mt-2 pl-5 text-sm text-ink-2">{g.lines.map(it => <DispensedLine key={it.id} it={it} />)}</ul>
        </details>
      ))}
    </Card>
  );
}

/** Completed treatment sessions (Panchakarma, Yoga, Physiotherapy…) with their notes and type-specific fields. */
/** Letters written for the patient (Discharge page), newest first. */
function LetterHistory({ patientId }: { patientId: string }) {
  const { data, error, loading } = useFetch<SavedLetter[]>(`/api/patients/${patientId}/letters`);
  return (
    <Card title="Letters" aside={<span className="flex items-center gap-3"><Pill tone="gray">{data?.length ?? 0}</Pill><Link href="/discharge" className="text-xs font-semibold text-brand hover:underline">Open Discharge &amp; letters</Link></span>}>
      {error ? <None>Could not load: {error}</None> : loading && !data ? <None>Loading…</None> : !data?.length ? <None>No letters yet.</None> : data.map((l, i) => (
        <details key={l.id} open={i === 0} className="border-b border-line py-3 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDate(l.created_at)}</b>{l.author_name ? ` · ${l.author_name}` : ""} — {l.subject || l.letter_type || "Letter"}</summary>
          <div className="mt-3">
            <Fields rows={[["Template", l.letter_type], ["Recipient", l.recipient], ["Text", l.body]]} />
          </div>
        </details>
      ))}
    </Card>
  );
}

function SessionHistory({ patientId }: { patientId: string }) {
  const { data, error, loading } = useFetch<TreatmentSession[]>(`/api/patients/${patientId}/treatment-sessions`);
  const done = (data ?? []).filter(s => s.status === "COMPLETED");
  const counts = SESSION_TYPES.map(t => [t.label, done.filter(s => (s.session_type ?? "OTHER") === t.value).length] as const).filter(([, n]) => n);
  return (
    <Card title="Treatment sessions" aside={<span className="flex items-center gap-3">{counts.map(([l, n]) => <Pill key={l} tone="gray">{`${l} ${n}`}</Pill>)}<Link href="/sessions" className="text-xs font-semibold text-brand hover:underline">Open Treatments</Link></span>}>
      {error ? <None>Could not load: {error}</None> : loading && !data ? <None>Loading…</None> : !done.length ? <None>No completed treatment session yet.</None> : done.map((s, i) => (
        <details key={s.id} open={i === 0} className="border-b border-line py-3 last:border-0">
          <summary className="cursor-pointer text-sm">
            <b>{fmtDate(s.session_date)}</b>{s.practitioner_name ? ` · ${s.practitioner_name}` : ""}{s.treatment_name ? ` — ${s.treatment_name}` : ""}
            <span className="ml-2"><Pill tone="sky">{sessionTypeLabel(s.session_type)}</Pill></span>
          </summary>
          <div className="mt-3">
            {s.adverse_event && <p role="alert" className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"><b>Adverse event:</b> {s.adverse_event}</p>}
            <Fields rows={[["Procedure / therapy done", s.procedure_notes], ...detailRows(s.session_type, s.details), ["Assessment before", s.pre_assessment], ["Assessment after", s.post_assessment], ["Tolerance", s.tolerance], ["Response", s.response]]} />
          </div>
        </details>
      ))}
    </Card>
  );
}

function AyurvedaHistory({ records }: { records: ClinicalRecord[] }) {
  return (
    <Card title="Ayurveda assessment history" aside={<span className="flex items-center gap-3"><Pill tone="gray">{records.length}</Pill><Link href="/ayurveda" className="text-xs font-semibold text-brand hover:underline">Open Ayurveda assessment</Link></span>}>
      {!records.length ? <None>No Ayurveda assessment saved yet.</None> : records.map((r, i) => (
        <Entry key={r.record_id} r={r} title={typeof r.payload?.prakriti === "string" ? r.payload.prakriti : undefined} open={i === 0}>
          <Fields rows={ayurvedaSummaryRows(r)} />
        </Entry>
      ))}
    </Card>
  );
}

function ExamHistory({ records }: { records: ClinicalRecord[] }) {
  return (
    <Card title="Initial exam history" aside={<span className="flex items-center gap-3"><Pill tone="gray">{records.length}</Pill><Link href="/exam" className="text-xs font-semibold text-brand hover:underline">Open Initial exam</Link></span>}>
      {!records.length ? <None>No initial exam saved yet.</None> : records.map((r, i) => {
        const p = (r.payload ?? {}) as Record<string, unknown>;
        const meds = (Array.isArray(p.medicines) ? p.medicines as ExamMed[] : []).filter(m => m.name?.trim() || m.generic?.trim());
        return (
          <Entry key={r.record_id} r={r} title={typeof p.diagnosis === "string" ? p.diagnosis : undefined} open={i === 0}>
            <Fields rows={[
              ["Diagnosis", p.diagnosis], ["Diagnosis explanation", p.diagnosisInfo],
              ["Symptoms, pulse notes & observation", p.observations],
              ["Diet", p.diet], ["Liquid intake", p.liquids], ["Exercise", p.exercise], ["Other notes", p.notes],
            ]} />
            {meds.length > 0 && (
              <div className="mt-3 text-sm">
                <div className="font-medium text-ink">Existing medicines</div>
                <ul className="m-0 mt-1 pl-5 text-ink-2">
                  {meds.map((m, j) => (
                    <li key={j}>{m.name}{m.generic ? ` (${m.generic})` : ""}{m.kind && m.kind !== "Medicine" ? ` · ${m.kind}` : ""}{m.reason ? ` — ${m.reason}` : ""}{m.prescribedBy ? ` · by ${m.prescribedBy}` : ""}</li>
                  ))}
                </ul>
              </div>
            )}
          </Entry>
        );
      })}
    </Card>
  );
}

function VitalsHistory({ rows }: { rows: { r: ClinicalRecord; v: Vitals; from: string }[] }) {
  return (
    <Card title="Vitals history" aside={<span className="flex items-center gap-3"><Pill tone="gray">{rows.length}</Pill><Link href="/clinical" className="text-xs font-semibold text-brand hover:underline">Open Clinical modules</Link></span>}>
      {!rows.length ? <None>No vitals recorded.</None> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Date</th>
                {VITALS.map(([k, label, unit]) => <th key={k} className="py-2 pr-3 font-medium">{label}{unit && <span className="font-normal"> ({unit})</span>}</th>)}
                <th className="py-2 font-medium">Recorded by</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ r, v, from }) => (
                <tr key={r.record_id} className="border-b border-line last:border-0">
                  <td className="whitespace-nowrap py-2 pr-3">{fmtDateTime(r.created_at)}</td>
                  {VITALS.map(([k]) => <td key={k} className="py-2 pr-3">{String(v[k] ?? "").trim() || "—"}</td>)}
                  <td className="py-2 text-ink-2">{r.author_name ?? "—"}<span className="block text-xs text-muted">{from}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
