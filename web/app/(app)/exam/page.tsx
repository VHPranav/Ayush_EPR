"use client";
// Initial exam notes, laid out like the doctor's own Word notes: diagnosis; symptoms, pulse notes & observation;
// existing medicines (as written by the other doctor, with the chemical / generic name); diet; exercise.
// Saved as a signed clinical record (section INITIAL_EXAM); every save is a new version, older ones stay readable.
import { useState } from "react";
import { useDraft } from "@/lib/use-draft";
import { DiscardDraftButton, DraftBanner, DraftStatus } from "@/components/draft-status";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import type { ClinicalRecord } from "@/lib/types";
import { Button, Card, Field, Input, PageHead, Pill, RequirePatient, Select, Textarea, ViewOnly } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

const KINDS = ["Medicine", "Supplement", "Therapy"] as const;
interface Med { kind: string; name: string; generic: string; reason: string; prescribedBy: string }
interface Exam { diagnosis: string; diagnosisInfo: string; observations: string; medicines: Med[]; diet: string; liquids: string; exercise: string; notes: string }

const blankMed = (kind = "Medicine"): Med => ({ kind, name: "", generic: "", reason: "", prescribedBy: "" });
const blankExam = (): Exam => ({ diagnosis: "", diagnosisInfo: "", observations: "", medicines: [blankMed()], diet: "", liquids: "", exercise: "", notes: "" });
/** Medicines first, then supplements, then therapies; the order within each kind is kept. */
const sortMeds = (ms: Med[]) => [...ms].sort((a, b) => kindRank(a.kind) - kindRank(b.kind));
const kindRank = (k: string) => { const i = (KINDS as readonly string[]).indexOf(k); return i < 0 ? KINDS.length : i; };

function fromRecord(r?: ClinicalRecord): Exam {
  if (!r) return blankExam();
  const p = (r.payload ?? {}) as Partial<Exam>;
  const meds = Array.isArray(p.medicines) && p.medicines.length ? p.medicines.map(m => ({ ...blankMed(), ...m })) : [blankMed()];
  return { diagnosis: p.diagnosis ?? "", diagnosisInfo: p.diagnosisInfo ?? "", observations: p.observations ?? "", medicines: sortMeds(meds), diet: p.diet ?? "", liquids: p.liquids ?? "", exercise: p.exercise ?? "", notes: p.notes ?? "" };
}

/** Turns the patient's intake answers into note lines, in the order and wording the doctor uses. */
function fromIntake(a: Record<string, string>): Partial<Exam> {
  const yes = (k: string) => a[k] === "YES", no = (k: string) => a[k] === "NO";
  const lines: string[] = [];
  for (const k of ["symptoms", "additional"]) if (a[k]) lines.push(a[k]);
  if (a.history) lines.push(`History: ${a.history}`);
  if (a.surgeries) lines.push(`Surgery: ${a.surgeries}`);
  if (a.hereditary) lines.push(`Hereditary: ${a.hereditary}`);
  if (yes("allergiesAny")) lines.push(`Allergies: ${a.allergies || "yes"}`);
  const habits = [["smoking", "cig", "smokingAmount"], ["alcohol", "drinks", "alcoholAmount"], ["drugs", "drugs", "drugsAmount"]] as const;
  const noTo = habits.filter(([k]) => no(k)).map(([, w]) => w);
  if (noTo.length) lines.push(`NO to ${noTo.join(" and ")}`);
  for (const [k, w, amount] of habits) if (yes(k)) lines.push(`YES to ${w}${a[amount] ? `: ${a[amount]}` : ""}`);
  if (a.sleepHours || a.sleepInterrupted) lines.push(`Sleeps about ${a.sleepHours || "?"} hrs${yes("sleepInterrupted") ? ", with interruptions" : no("sleepInterrupted") ? ", no interruptions" : ""}`);
  if (a.bowelDaily) lines.push(yes("bowelDaily") ? "Daily bowels" : `No to daily bowels${a.bowelOften ? `: ${a.bowelOften}` : ""}`);
  const split = (s: string) => s.split(/\r?\n|,|;/).map(x => x.trim()).filter(Boolean);
  const medicines = [...split(a.therapies ?? "").map(name => ({ ...blankMed("Medicine"), name })), ...split(a.supplements ?? "").map(name => ({ ...blankMed("Supplement"), name }))];
  return { diagnosis: a.diagnosis ?? "", observations: lines.map(l => `• ${l}`).join("\n"), ...(medicines.length ? { medicines: sortMeds(medicines) } : {}) };
}

export default function ExamPage() {
  return (
    <>
      <PageHead title="Initial exam" subtitle="Diagnosis, symptoms, pulse notes and observation; existing medicines with their chemical names; diet and exercise." />
      <RequirePatient><ExamRecord /></RequirePatient>
    </>
  );
}

function ExamRecord() {
  const { patient } = usePatient();
  const exams = patient!.clinicalRecords.filter(r => r.section === "INITIAL_EXAM");
  return (
    <>
      <ExamForm key={patient!.patient_id + (exams[0]?.record_id ?? "")} latest={exams[0]} />
      <PreviousExams exams={exams.slice(1)} />
    </>
  );
}

function ExamForm({ latest }: { latest?: ClinicalRecord }) {
  const { patient, refresh, markDirty } = usePatient();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can("clinical.write");
  const intake = patient!.clinicalRecords.find(r => r.section === "INTAKE_FORM");
  // No exam yet but the patient filled in the tablet form: start from their answers, so nobody types them in again.
  // Nothing is recorded until the doctor saves; Clear goes back to an empty form.
  const intakeFill = intake ? fromIntake((intake.payload ?? {}) as Record<string, string>) : null;
  const startFromIntake = canWrite && !latest && !!intakeFill && !!(intakeFill.diagnosis || intakeFill.observations || intakeFill.medicines);
  const [f, setF] = useState<Exam>(() => startFromIntake ? { ...fromRecord(undefined), ...intakeFill } : fromRecord(latest));
  const [fromIntakeForm, setFromIntakeForm] = useState(startFromIntake);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // Typing is kept as an unsigned draft on the server until the record is signed.
  const draft = useDraft<{ form: Exam }>({
    patientId: patient!.patient_id, section: "INITIAL_EXAM", value: { form: f }, dirty, enabled: canWrite,
    signedAt: latest?.created_at, onRestore: d => { if (d.form) { setF(d.form); setDirty(true); setFromIntakeForm(false); } },
  });
  async function discardDraft() {
    if (!await askConfirm("Discard your unsigned draft? The form goes back to the last signed exam.", { danger: true })) return;
    try {
      await draft.discard();
      setF(fromRecord(latest));
      setDirty(false);
      toast("Draft discarded");
    } catch (e) { toast(errMsg(e)); }
  }
  const edit = (next: (e: Exam) => Exam) => { setF(next); setDirty(true); markDirty(); };
  const set = (k: Exclude<keyof Exam, "medicines">) => (v: string) => edit(e => ({ ...e, [k]: v }));
  const setMed = (i: number, k: keyof Med, v: string) => edit(e => {
    const medicines = e.medicines.map((m, j) => (j === i ? { ...m, [k]: v } : m));
    // Changing the type moves the row into its group (Medicine, Supplement, Therapy).
    return { ...e, medicines: k === "kind" ? sortMeds(medicines) : medicines };
  });

  async function prefill() {
    const p = fromIntake((intake!.payload ?? {}) as Record<string, string>);
    const empty = !f.diagnosis.trim() && !f.observations.trim() && !f.medicines.some(m => m.name.trim());
    if (!empty && !await askConfirm("Replace the diagnosis, observations and medicines below with the patient's intake answers?")) return;
    edit(e => ({ ...e, ...p }));
  }

  function clearIntake() {
    setF(fromRecord(undefined));
    setFromIntakeForm(false);
  }

  async function save() {
    const medicines = sortMeds(f.medicines).map(m => ({ ...m, name: m.name.trim(), generic: m.generic.trim(), reason: m.reason.trim(), prescribedBy: m.prescribedBy.trim() })).filter(m => m.name || m.generic);
    if (!f.diagnosis.trim() && !f.observations.trim() && !medicines.length) return toast("Write a diagnosis or observation first");
    setBusy(true);
    await draft.beforeSign();
    try {
      await api(`/api/patients/${patient!.patient_id}/clinical-records`, {
        body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: "INITIAL_EXAM", payload: { ...f, medicines } },
      });
      draft.signed();
      setDirty(false);
      await refresh();
      toast("Initial exam saved");
    } catch (e) {
      draft.resume();
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!canWrite} className="m-0 min-w-0 border-0 p-0">
      {!canWrite && <ViewOnly what="the initial exam" />}
      <DraftBanner draft={draft} signedBy={latest?.author_name} onDiscard={discardDraft} />
      {fromIntakeForm && intake && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl bg-brand-soft px-5 py-4 text-sm text-ink">
          <Wand2 size={16} className="shrink-0 text-brand" />
          <span className="min-w-0 flex-1">Filled in from the patient&apos;s intake form ({fmtDateTime(intake.created_at)}). Check and change anything below, then save the exam. Nothing is recorded until you save.</span>
          <Button onClick={clearIntake}>Clear</Button>
        </div>
      )}
      <Card
        title={`Exam · ${fmtDate(new Date().toISOString().slice(0, 10))}`}
        aside={canWrite && intake && !fromIntakeForm ? <Button onClick={prefill}><Wand2 size={16} /> Fill from intake form</Button> : undefined}
      >
        <Field label="Diagnosis">
          <Input value={f.diagnosis} onChange={e => set("diagnosis")(e.target.value)} placeholder="e.g. Pareza facialis" />
        </Field>
        <Field label="Diagnosis explanation">
          <Textarea value={f.diagnosisInfo} onChange={e => set("diagnosisInfo")(e.target.value)} className="min-h-[200px] leading-relaxed" placeholder="What the diagnosis means: paste an explanation here (e.g. copied from Google or a medical site)…" />
        </Field>
        <Field label="Symptoms, pulse notes & observation">
          <Textarea value={f.observations} onChange={e => set("observations")(e.target.value)} className="min-h-[220px] leading-relaxed" placeholder={"• Closed right eye, lips going to the side…\n• Pulse: …"} />
        </Field>
      </Card>

      <Card title="Existing medicines" aside={<Pill tone="gray">As prescribed by other doctors</Pill>}>
        <p className="mb-3 text-sm text-muted">Write the name as it is on the box or the other doctor&apos;s note, and the chemical (generic) name next to it, e.g. Rapten duo → diclofenac sodium.</p>
        <div className="space-y-3">
          {f.medicines.map((m, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-xl bg-subtle p-3 md:grid-cols-[130px_1fr_1fr] xl:grid-cols-[130px_1.2fr_1.2fr_1fr_1fr_auto] xl:items-center">
              <Select aria-label="Type" value={m.kind} onChange={e => setMed(i, "kind", e.target.value)}>{KINDS.map(k => <option key={k}>{k}</option>)}</Select>
              <Input aria-label="Name as written" placeholder="Name as written (e.g. Bensedin)" value={m.name} onChange={e => setMed(i, "name", e.target.value)} />
              <Input aria-label="Chemical / generic name" placeholder="Chemical / generic name" value={m.generic} onChange={e => setMed(i, "generic", e.target.value)} />
              <Input aria-label="Reason / dose" placeholder="Reason / dose (e.g. due to pain)" value={m.reason} onChange={e => setMed(i, "reason", e.target.value)} />
              <Input aria-label="Prescribed by" placeholder="Prescribed by" value={m.prescribedBy} onChange={e => setMed(i, "prescribedBy", e.target.value)} />
              <Button aria-label="Remove row" onClick={() => edit(e => ({ ...e, medicines: e.medicines.length > 1 ? e.medicines.filter((_, j) => j !== i) : [blankMed()] }))}><Trash2 size={16} /></Button>
            </div>
          ))}
        </div>
        <Button className="mt-3" onClick={() => edit(e => ({ ...e, medicines: [...e.medicines, blankMed()] }))}><Plus size={16} /> Add medicine</Button>
      </Card>

      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2">
        <Card title="Diet"><Textarea aria-label="Diet" value={f.diet} onChange={e => set("diet")(e.target.value)} className="min-h-[140px]" /></Card>
        <Card title="Liquid intake"><Textarea aria-label="Liquid intake" value={f.liquids} onChange={e => set("liquids")(e.target.value)} className="min-h-[140px]" placeholder={"Water: 1.5 l a day\nTea: 2 cups\nFruits / juice: …"} /></Card>
        <Card title="Exercise"><Textarea aria-label="Exercise" value={f.exercise} onChange={e => set("exercise")(e.target.value)} className="min-h-[140px]" /></Card>
        <Card title="Other notes"><Textarea aria-label="Other notes" value={f.notes} onChange={e => set("notes")(e.target.value)} className="min-h-[140px]" /></Card>
      </div>

      {canWrite && (
        <div className="sticky bottom-0 z-10 -mx-1 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-5 py-3 shadow-pop backdrop-blur">
          <span className="text-sm text-muted">
            <DraftStatus draft={draft} fallback={dirty ? <b className="text-warn">Unsaved changes</b> : latest ? <>Last saved {fmtDateTime(latest.created_at)}{latest.author_name ? ` by ${latest.author_name}` : ""}</> : "Not saved yet"} />
          </span>
          <span className="flex flex-wrap gap-2">
            <DiscardDraftButton draft={draft} onDiscard={discardDraft} />
            <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Sign and save exam"}</Button>
          </span>
        </div>
      )}
    </fieldset>
  );
}

function PreviousExams({ exams }: { exams: ClinicalRecord[] }) {
  if (!exams.length) return null;
  return (
    <Card title="Earlier exams" aside={<Pill tone="gray">{exams.length}</Pill>}>
      {exams.map(r => {
        const e = fromRecord(r);
        return (
          <details key={r.record_id} className="border-b border-line py-2 last:border-0">
            <summary className="cursor-pointer text-sm"><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""}{e.diagnosis ? ` — ${e.diagnosis}` : ""}</summary>
            <div className="mt-2 space-y-2 text-sm text-ink-2">
              {e.diagnosisInfo && <p className="m-0 whitespace-pre-wrap"><b>Diagnosis explanation:</b> {e.diagnosisInfo}</p>}
              {e.observations && <p className="m-0 whitespace-pre-wrap">{e.observations}</p>}
              {e.medicines.some(m => m.name || m.generic) && (
                <ul className="m-0 pl-5">{e.medicines.filter(m => m.name || m.generic).map((m, i) => <li key={i}>{m.name}{m.generic ? ` (${m.generic})` : ""}{m.reason ? ` — ${m.reason}` : ""}{m.prescribedBy ? ` · ${m.prescribedBy}` : ""}</li>)}</ul>
              )}
              {e.diet && <p className="m-0"><b>Diet:</b> {e.diet}</p>}
              {e.liquids && <p className="m-0 whitespace-pre-wrap"><b>Liquid intake:</b> {e.liquids}</p>}
              {e.exercise && <p className="m-0"><b>Exercise:</b> {e.exercise}</p>}
              {e.notes && <p className="m-0"><b>Notes:</b> {e.notes}</p>}
            </div>
          </details>
        );
      })}
    </Card>
  );
}
