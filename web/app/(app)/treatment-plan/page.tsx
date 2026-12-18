"use client";
// Treatment plan linked to the assessment: Panchakarma, Yoga and Physiotherapy (therapies from the Treatment master),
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
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import {
  PLAN_PARTS, PLAN_STATUSES, REVIEW_DECISIONS, REVIEW_PROGRESS, TREATMENT_PLAN_SECTION, blankItem, planChanges, planRows, previousPlan, readPlan, reviewText,
  type PlanBasis, type PlanItem, type PlanPartKey, type PlanReview, type TreatmentPlan,
} from "@/lib/treatment-plan";
import type { ClinicalRecord, ProgrammeEnrolment, TreatmentMaster } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { AreaField, Button, Card, Field, Grid, Input, PageHead, Pill, RequirePatient, SelectField, ViewOnly } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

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

/** The last signed plan as the starting point of the form; its review belongs to that version, not the next one. */
function startFrom(latest?: ClinicalRecord): TreatmentPlan {
  const { review: _review, ...plan } = readPlan(latest?.payload);
  void _review;
  return plan;
}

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
      <PlanForm key={patient!.patient_id + (plans[0]?.record_id ?? "")} latest={plans[0]} previous={plans[1]} lastReviewed={plans.find(r => readPlan(r.payload).review)} />
      <Previous records={plans.slice(1)} all={plans} />
    </>
  );
}

function PlanForm({ latest, previous, lastReviewed }: { latest?: ClinicalRecord; previous?: ClinicalRecord; lastReviewed?: ClinicalRecord }) {
  const { patient, refresh, markDirty } = usePatient();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can("clinical.write");
  const { data: master } = useFetch<TreatmentMaster[]>(can("treatments.read") ? "/api/treatment-master" : null);
  const [f, setF] = useState<TreatmentPlan>(() => startFrom(latest));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // Typing is kept as an unsigned draft on the server until the record is signed.
  const draft = useDraft<{ form: TreatmentPlan }>({
    patientId: patient!.patient_id, section: TREATMENT_PLAN_SECTION, value: { form: f }, dirty, enabled: canWrite,
    signedAt: latest?.created_at, onRestore: d => { if (d.form) { setF(d.form); setDirty(true); } },
  });
  async function discardDraft() {
    if (!await askConfirm("Discard your unsigned draft? The form goes back to the last signed plan.", { danger: true })) return;
    try {
      await draft.discard();
      setF(startFrom(latest));
      setDirty(false);
      toast("Draft discarded");
    } catch (e) { toast(errMsg(e)); }
  }
  const basis = currentBasis(patient!.clinicalRecords);

  const edit = (next: (p: TreatmentPlan) => TreatmentPlan) => { setF(next); setDirty(true); markDirty(); };
  const set = (k: "diet" | "lifestyle" | "goals" | "reviewDate" | "status") => (v: string) => edit(p => ({ ...p, [k]: v }));

  /** Review plan: Continue or Stop sign a new version of the unchanged plan; Modify waits for the edited plan to be signed. */
  async function signReview(review: PlanReview, nextReview: string, stopStatus: string) {
    if (!latest) return;
    if (review.decision === "Modify") {
      edit(p => ({ ...p, review, reviewDate: nextReview, status: "Active" }));
      toast("Change the plan below, then sign it");
      return true;
    }
    if (dirty) { toast("Sign or discard your changes to the plan first"); return false; }
    const plan = startFrom(latest);
    const payload: TreatmentPlan = { ...plan, review, reviewDate: nextReview, status: review.decision === "Stop" ? stopStatus : plan.status };
    setBusy(true);
    try {
      await api(`/api/patients/${patient!.patient_id}/clinical-records`, {
        body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: TREATMENT_PLAN_SECTION, payload },
      });
      await refresh();
      toast(review.decision === "Stop" ? `Plan reviewed: ${stopStatus.toLowerCase()}` : "Plan reviewed: continues unchanged");
      return true;
    } catch (e) {
      toast(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const clean = (items: PlanItem[]) => items.map(i => ({ name: i.name.trim(), frequency: i.frequency.trim(), duration: i.duration.trim(), notes: i.notes.trim() })).filter(i => i.name);
    const payload: TreatmentPlan = {
      ...f, basedOn: basis,
      panchakarma: clean(f.panchakarma), yoga: clean(f.yoga), physio: clean(f.physio), speech: clean(f.speech), neuro: clean(f.neuro),
      diet: f.diet.trim(), lifestyle: f.lifestyle.trim(), goals: f.goals.trim(),
    };
    if (f.review && !f.review.note.trim()) return toast("Write the reason for the change in the review");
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
      toast(f.review ? "Plan modified after review and signed" : "Treatment plan saved");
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
      {latest && canWrite && (
        <ReviewCard
          latest={latest}
          lastReviewed={lastReviewed}
          changes={previous ? planChanges(previous.payload, latest.payload) : undefined}
          pending={f.review}
          busy={busy}
          onSign={signReview}
          onCancel={() => edit(p => { const { review: _r, ...rest } = p; void _r; return { ...rest, reviewDate: readPlan(latest.payload).reviewDate }; })}
        />
      )}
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

const today = () => new Date().toLocaleDateString("en-CA");
const PROGRAMME_DECISION = { CONTINUE: "continue", MODIFY: "modified", STOP: "stopped" } as const;
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };

/** Doctor review of the current plan: progress, Continue / Modify / Stop, reason and the next review date. */
function ReviewCard({ latest, lastReviewed, changes, pending, busy, onSign, onCancel }: {
  latest: ClinicalRecord; lastReviewed?: ClinicalRecord; changes?: string[]; pending?: PlanReview; busy: boolean;
  onSign: (review: PlanReview, nextReview: string, stopStatus: string) => Promise<boolean | undefined>; onCancel: () => void;
}) {
  const plan = readPlan(latest.payload);
  const lastReview = lastReviewed ? readPlan(lastReviewed.payload).review : undefined;
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState("");
  const [decision, setDecision] = useState("");
  const [note, setNote] = useState("");
  const [next, setNext] = useState(() => inDays(14));
  const [stopStatus, setStopStatus] = useState("Completed");
  const toast = useToast();
  const { patient } = usePatient();
  const { data: programmes } = useFetch<ProgrammeEnrolment[]>(`/api/patients/${patient!.patient_id}/programmes`);
  const running = (programmes ?? []).filter(p => p.status === "ACTIVE");
  const due = plan.reviewDate && plan.reviewDate <= today() && plan.status === "Active";

  async function submit() {
    if (!progress) return toast("Choose how the patient is progressing");
    if (!decision) return toast("Choose continue, modify or stop");
    if (!note.trim()) return toast(decision === "Continue" ? "Write a short review note" : "Write the reason");
    if (decision !== "Stop" && (!next || next < today())) return toast("Choose the next review date (today or later)");
    const review: PlanReview = {
      decision: decision as PlanReview["decision"], progress: progress as PlanReview["progress"], note: note.trim(),
      reviewedId: latest.record_id, reviewedAt: latest.created_at,
    };
    const ok = await onSign(review, decision === "Stop" ? "" : next, stopStatus);
    if (ok) { setOpen(false); setProgress(""); setDecision(""); setNote(""); }
  }

  return (
    <Card
      title="Doctor review"
      aside={pending ? <Pill tone="amber">Modifying after review</Pill> : due ? <Pill tone="amber">Review due</Pill> : <Pill tone="gray">{plan.status}</Pill>}
    >
      <p className="m-0 text-sm">
        {lastReview && lastReviewed
          ? <>Last review {fmtDateTime(lastReviewed.created_at)}{lastReviewed.author_name ? ` by ${lastReviewed.author_name}` : ""}: {reviewText(lastReview)}{lastReviewed !== latest ? " (the plan was changed since)" : ""}</>
          : <span className="text-muted">This plan has not been reviewed yet.</span>}
        {plan.reviewDate && <span className="text-muted"> · Next review {fmtDate(plan.reviewDate)}</span>}
      </p>
      {changes && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted">Changes in the current version ({changes.length || "none"})</summary>
          {changes.length
            ? <ul className="m-0 mt-1 list-none space-y-0.5 p-0">{changes.map(c => <li key={c} className="whitespace-pre-wrap">{c}</li>)}</ul>
            : <p className="m-0 mt-1 text-muted">No change to the plan.</p>}
        </details>
      )}
      {running.map(p => (
        <p key={p.enrolment_id} className="m-0 mt-2 text-sm">
          <span className="font-medium">Running programme: {p.name}</span>
          <span className="text-muted"> ({fmtDate(p.start_date)} – {fmtDate(p.end_date)}, {p.completed} of {p.total} sessions done)</span>
          {" · "}
          {p.last_review
            ? <>programme review {fmtDateTime(p.last_review.reviewed_at)}{p.last_review.reviewed_by_name ? ` by ${p.last_review.reviewed_by_name}` : ""}: {PROGRAMME_DECISION[p.last_review.decision]}, tolerance {p.last_review.tolerance.toLowerCase()}</>
            : <span className="text-muted">no programme review yet</span>}
          {" · "}
          <Link href="/sessions" className="font-semibold text-brand hover:underline">Review programme</Link>
        </p>
      ))}
      {pending ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-sm">
          <span>Review: {reviewText(pending)}. Change the plan below, then <b>Sign and save treatment plan</b>.</span>
          <Button onClick={onCancel}>Cancel review</Button>
        </div>
      ) : !open ? (
        <div className="mt-3"><Button onClick={() => setOpen(true)}>Review plan</Button></div>
      ) : (
        <div className="mt-3 space-y-3">
          <Grid cols={3}>
            <SelectField label="Progress*" value={progress} onChange={setProgress} options={REVIEW_PROGRESS} placeholder="Select…" />
            <SelectField label="Decision*" value={decision} onChange={setDecision} options={REVIEW_DECISIONS} placeholder="Select…" />
            {decision === "Stop"
              ? <SelectField label="Plan becomes" value={stopStatus} onChange={setStopStatus} options={["Completed", "On hold"]} />
              : <Field label="Next review*"><Input type="date" min={today()} value={next} onChange={e => setNext(e.target.value)} /></Field>}
          </Grid>
          <AreaField
            label={decision === "Continue" || !decision ? "Review note*" : "Reason*"}
            value={note} onChange={setNote}
            placeholder={decision === "Modify" ? "Why the plan changes…" : decision === "Stop" ? "Why the plan stops…" : "How the patient is doing on the plan…"}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={submit} disabled={busy}>
              {decision === "Modify" ? "Continue to edit the plan" : busy ? "Saving…" : "Sign review"}
            </Button>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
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

/** One part of the plan (Panchakarma, Yoga, Physiotherapy): therapy rows picked from the Treatment master. */
function PartCard({ label, partKey, items, options, onChange, canWrite }: {
  label: string; partKey: PlanPartKey; items: PlanItem[]; options: TreatmentMaster[]; onChange: (items: PlanItem[]) => void; canWrite: boolean;
}) {
  const listId = `plan-${partKey}`;
  const setItem = (i: number, k: keyof PlanItem, v: string) => onChange(items.map((it, j) => {
    if (j !== i) return it;
    const next = { ...it, [k]: v };
    // Picking a therapy from the Treatment master fills in its usual frequency and duration when still empty.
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
              No {label} therapies in the <Link href="/treatment-master" className="underline">Treatment master</Link> yet (category &quot;{label}&quot;). You can still type a name.
            </span>
          )}
        </div>
      )}
    </Card>
  );
}

function Previous({ records, all }: { records: ClinicalRecord[]; all: ClinicalRecord[] }) {
  if (!records.length) return null;
  return (
    <Card title="Earlier treatment plans" aside={<Pill tone="gray">{records.length}</Pill>}>
      {records.map(r => (
        <details key={r.record_id} className="border-b border-line py-2 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""} — {readPlan(r.payload).status}{readPlan(r.payload).review ? ` · review: ${readPlan(r.payload).review!.decision.toLowerCase()}` : ""}</summary>
          <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-sm text-ink-2 md:grid-cols-2">
            {planRows(r.payload, previousPlan(all, r)?.payload).map(([k, v]) => <div key={k}><dt className="font-medium text-ink">{k}</dt><dd className="m-0 whitespace-pre-wrap">{v}</dd></div>)}
          </dl>
        </details>
      ))}
    </Card>
  );
}
