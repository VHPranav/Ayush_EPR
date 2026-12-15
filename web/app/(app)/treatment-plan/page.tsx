"use client";
// Treatment plan linked to the assessment: Panchakarma, Yoga and Physiotherapy (therapies from the Treatment Master),
// diet, lifestyle, goals and a review date. Each save is a new signed record (section TREATMENT_PLAN) that records
// which doctor's and Ayurveda assessment it was based on; earlier plans stay listed below.
import Link from "next/link";
import { useState } from "react";
import { useDraft } from "@/lib/use-draft";
import { DiscardDraftButton, DraftBanner, DraftStatus } from "@/components/draft-status";
import { Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AYURVEDA_SECTION } from "@/lib/ayurveda";
import { errMsg, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import {
  PLAN_PARTS, PLAN_STATUSES, TREATMENT_PLAN_SECTION, blankItem, planRows, readPlan,
  type PlanBasis, type PlanItem, type PlanPartKey, type TreatmentPlan,
} from "@/lib/treatment-plan";
import type { ClinicalRecord, TreatmentMaster } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { AreaField, Button, Card, Field, Grid, Input, PageHead, Pill, RequirePatient, SelectField, ViewOnly } from "@/components/ui";

const NOTE_BOX = "min-h-[120px] max-h-[480px] text-[15px] leading-relaxed [field-sizing:content]";

export default function TreatmentPlanPage() {
  return (
    <>
      <PageHead title="Treatment plan" subtitle="Panchakarma, Yoga, Physiotherapy, diet and lifestyle, linked to the patient's assessment." />
      <RequirePatient><Plan /></RequirePatient>
    </>
  );
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The newest doctor's and Ayurveda assessment: what a plan saved now is based on. */
function currentBasis(records: ClinicalRecord[]): PlanBasis {
  const a = records.find(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT");
  const ay = records.find(r => r.section === AYURVEDA_SECTION);
  const ap = (a?.payload ?? {}) as Record<string, unknown>;
  const yp = (ay?.payload ?? {}) as Record<string, unknown>;
  return {
    ...(a ? { assessmentId: a.record_id, assessmentAt: a.created_at, diagnosis: str(ap.modernDiagnosis) || str(ap.integratedImpression) } : {}),
    ...(ay ? { ayurvedaId: ay.record_id, ayurvedaAt: ay.created_at, prakriti: str(yp.prakriti), vikriti: str(yp.vikriti), ayurvedaDiagnosis: str(yp.ayurvedaDiagnosis) } : {}),
  };
}

function Plan() {
  const { patient } = usePatient();
  const plans = patient!.clinicalRecords.filter(r => r.section === TREATMENT_PLAN_SECTION);
  return (
    <>
      <PlanForm key={patient!.patient_id + (plans[0]?.record_id ?? "")} latest={plans[0]} />
      <Previous records={plans.slice(1)} />
    </>
  );
}

function PlanForm({ latest }: { latest?: ClinicalRecord }) {
  const { patient, refresh, markDirty } = usePatient();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can("clinical.write");
  const { data: master } = useFetch<TreatmentMaster[]>(can("treatments.read") ? "/api/treatment-master" : null);
  const [f, setF] = useState<TreatmentPlan>(() => readPlan(latest?.payload));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // Typing is kept as an unsigned draft on the server until the record is signed.
  const draft = useDraft<{ form: TreatmentPlan }>({
    patientId: patient!.patient_id, section: TREATMENT_PLAN_SECTION, value: { form: f }, dirty, enabled: canWrite,
    signedAt: latest?.created_at, onRestore: d => { if (d.form) { setF(d.form); setDirty(true); } },
  });
  async function discardDraft() {
    if (!window.confirm("Discard your unsigned draft? The form goes back to the last signed plan.")) return;
    try {
      await draft.discard();
      setF(readPlan(latest?.payload));
      setDirty(false);
      toast("Draft discarded");
    } catch (e) { toast(errMsg(e)); }
  }
  const basis = currentBasis(patient!.clinicalRecords);

  const edit = (next: (p: TreatmentPlan) => TreatmentPlan) => { setF(next); setDirty(true); markDirty(); };
  const set = (k: "diet" | "lifestyle" | "goals" | "reviewDate" | "status") => (v: string) => edit(p => ({ ...p, [k]: v }));

  async function save() {
    const clean = (items: PlanItem[]) => items.map(i => ({ name: i.name.trim(), frequency: i.frequency.trim(), duration: i.duration.trim(), notes: i.notes.trim() })).filter(i => i.name);
    const payload: TreatmentPlan = {
      ...f, basedOn: basis,
      panchakarma: clean(f.panchakarma), yoga: clean(f.yoga), physio: clean(f.physio),
      diet: f.diet.trim(), lifestyle: f.lifestyle.trim(), goals: f.goals.trim(),
    };
    if (!PLAN_PARTS.some(({ key }) => payload[key].length) && !payload.diet && !payload.lifestyle && !payload.goals) {
      return toast("Add a therapy, diet, lifestyle advice or a goal first");
    }
    setBusy(true);
    await draft.beforeSign();
    try {
      await api(`/api/patients/${patient!.patient_id}/clinical-records`, {
        body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: TREATMENT_PLAN_SECTION, payload },
      });
      draft.signed();
      setDirty(false);
      await refresh();
      toast("Treatment plan saved");
    } catch (e) {
      draft.resume();
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!canWrite} className="m-0 min-w-0 border-0 p-0">
      {!canWrite && <ViewOnly what="the treatment plan" />}
      <DraftBanner draft={draft} signedBy={latest?.author_name} onDiscard={discardDraft} />
      <BasisCard basis={basis} />

      {PLAN_PARTS.map(part => (
        <PartCard
          key={part.key}
          label={part.label}
          items={f[part.key]}
          options={(master ?? []).filter(t => (part.categories as readonly string[]).includes((t.category ?? "").trim().toLowerCase()))}
          onChange={items => edit(p => ({ ...p, [part.key]: items }))}
          canWrite={canWrite}
          partKey={part.key}
        />
      ))}

      <Card title="Diet and lifestyle">
        <Grid cols={2}>
          <AreaField className={NOTE_BOX} label="Diet" value={f.diet} onChange={set("diet")} placeholder="Foods to favour and to avoid, meal times…" />
          <AreaField className={NOTE_BOX} label="Lifestyle" value={f.lifestyle} onChange={set("lifestyle")} placeholder="Daily routine, sleep, exercise, stress…" />
        </Grid>
      </Card>

      <Card title="Goals and review">
        <AreaField className={NOTE_BOX} label="Goals" value={f.goals} onChange={set("goals")} placeholder="What the plan should achieve and how progress is measured…" />
        <Grid cols={2}>
          <Field label="Review date"><Input type="date" value={f.reviewDate} onChange={e => set("reviewDate")(e.target.value)} /></Field>
          <SelectField label="Status" value={f.status} onChange={set("status")} options={PLAN_STATUSES} />
        </Grid>
      </Card>

      {canWrite && (
        <div className="sticky bottom-0 z-10 -mx-1 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-5 py-3 shadow-pop backdrop-blur">
          <span className="text-sm text-muted">
            <DraftStatus draft={draft} fallback={dirty ? <b className="text-warn">Unsaved changes</b> : latest ? <>Last saved {fmtDateTime(latest.created_at)}{latest.author_name ? ` by ${latest.author_name}` : ""}</> : "Not saved yet"} />
          </span>
          <span className="flex flex-wrap gap-2">
            <DiscardDraftButton draft={draft} onDiscard={discardDraft} />
            <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Sign and save treatment plan"}</Button>
          </span>
        </div>
      )}
    </fieldset>
  );
}

/** What the plan will be linked to when saved: the newest doctor's and Ayurveda assessment. */
function BasisCard({ basis }: { basis: PlanBasis }) {
  const none = !basis.assessmentId && !basis.ayurvedaId;
  return (
    <Card title="Based on assessment" aside={<Pill tone="gray">Linked when saved</Pill>}>
      {none ? (
        <p className="text-sm text-muted">
          No assessment yet. Write the <Link href="/doctor" className="font-semibold text-brand hover:underline">Doctor</Link> or
          the <Link href="/ayurveda" className="font-semibold text-brand hover:underline">Ayurveda assessment</Link> first, so the plan is linked to it.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 text-sm md:grid-cols-2">
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <span className="font-semibold">Doctor&apos;s assessment</span>
              <Link href="/doctor" className="text-xs font-semibold text-brand hover:underline">Open</Link>
            </div>
            {basis.assessmentId ? (
              <>
                <p className="m-0">{basis.diagnosis || <span className="text-muted">No diagnosis written</span>}</p>
                <p className="m-0 text-xs text-muted">{fmtDateTime(basis.assessmentAt!)}</p>
              </>
            ) : <p className="m-0 text-muted">None saved.</p>}
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <span className="font-semibold">Ayurveda assessment</span>
              <Link href="/ayurveda" className="text-xs font-semibold text-brand hover:underline">Open</Link>
            </div>
            {basis.ayurvedaId ? (
              <>
                <p className="m-0">{[basis.prakriti && `Prakriti: ${basis.prakriti}`, basis.vikriti && `Vikriti: ${basis.vikriti}`].filter(Boolean).join(" · ") || <span className="text-muted">No Prakriti or Vikriti written</span>}</p>
                {basis.ayurvedaDiagnosis && <p className="m-0">{basis.ayurvedaDiagnosis}</p>}
                <p className="m-0 text-xs text-muted">{fmtDateTime(basis.ayurvedaAt!)}</p>
              </>
            ) : <p className="m-0 text-muted">None saved.</p>}
          </div>
        </div>
      )}
    </Card>
  );
}

/** One part of the plan (Panchakarma, Yoga, Physiotherapy): therapy rows picked from the Treatment Master. */
function PartCard({ label, partKey, items, options, onChange, canWrite }: {
  label: string; partKey: PlanPartKey; items: PlanItem[]; options: TreatmentMaster[]; onChange: (items: PlanItem[]) => void; canWrite: boolean;
}) {
  const listId = `plan-${partKey}`;
  const setItem = (i: number, k: keyof PlanItem, v: string) => onChange(items.map((it, j) => {
    if (j !== i) return it;
    const next = { ...it, [k]: v };
    // Picking a therapy from the Treatment Master fills in its usual frequency and duration when still empty.
    const t = k === "name" ? options.find(o => o.name === v) : undefined;
    if (t) { next.frequency ||= t.default_frequency ?? ""; next.duration ||= t.default_duration ?? ""; }
    return next;
  }));
  return (
    <Card title={label} aside={<Pill tone="gray">{items.filter(i => i.name.trim()).length}</Pill>}>
      <datalist id={listId}>{options.map(o => <option key={o.treatment_id} value={o.name} />)}</datalist>
      {!items.length && <p className="text-sm text-muted">No {label} in this plan.</p>}
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_auto]">
            <Input aria-label={`${label} therapy`} list={listId} placeholder="Therapy" value={it.name} onChange={e => setItem(i, "name", e.target.value)} />
            <Input aria-label="Frequency" placeholder="Frequency (e.g. daily)" value={it.frequency} onChange={e => setItem(i, "frequency", e.target.value)} />
            <Input aria-label="Duration" placeholder="Duration (e.g. 7 days)" value={it.duration} onChange={e => setItem(i, "duration", e.target.value)} />
            <Input aria-label="Notes" placeholder="Notes" value={it.notes} onChange={e => setItem(i, "notes", e.target.value)} />
            {canWrite && <Button aria-label="Remove row" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 size={16} /></Button>}
          </div>
        ))}
      </div>
      {canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button onClick={() => onChange([...items, blankItem()])}><Plus size={16} /> Add {label} therapy</Button>
          {!options.length && (
            <span className="text-xs text-muted">
              No {label} therapies in the <Link href="/treatment-master" className="underline">Treatment Master</Link> yet (category &quot;{label}&quot;). You can still type a name.
            </span>
          )}
        </div>
      )}
    </Card>
  );
}

function Previous({ records }: { records: ClinicalRecord[] }) {
  if (!records.length) return null;
  return (
    <Card title="Earlier treatment plans" aside={<Pill tone="gray">{records.length}</Pill>}>
      {records.map(r => (
        <details key={r.record_id} className="border-b border-line py-2 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""} — {readPlan(r.payload).status}</summary>
          <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-sm text-ink-2 md:grid-cols-2">
            {planRows(r.payload).map(([k, v]) => <div key={k}><dt className="font-medium text-ink">{k}</dt><dd className="m-0 whitespace-pre-wrap">{v}</dd></div>)}
          </dl>
        </details>
      ))}
    </Card>
  );
}
