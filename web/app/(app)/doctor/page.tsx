"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { INTAKE_FIELDS } from "@/lib/intake-form";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useDraft } from "@/lib/use-draft";
import { DiscardDraftButton, DraftBanner, DraftStatus } from "@/components/draft-status";
import type { Mark, TextStyle } from "@/lib/rich-text";
import { RichField, StyledText } from "@/components/rich-text";
import type { ClinicalPayload, ClinicalRecord, Patient } from "@/lib/types";
import { AGNI, AMA, ASHTAVIDHA, KOSHTA, NIDRA, OJAS, PRAKRITI } from "@/lib/ayurveda";
import { AreaField, Button, Card, Empty, Grid, GrowField, PageHead, Pill, RequirePatient, SelectField, TextField, ViewOnly } from "@/components/ui";
import { ClinicalDocumentsCard } from "@/components/clinical-documents";
import { askConfirm } from "@/components/confirm-dialog";

const VITALS = [["bp", "BP"], ["pulse", "Pulse"], ["temp", "Temperature"], ["spo2", "SpO₂"], ["height", "Height"], ["weight", "Weight"], ["bmi", "BMI"], ["rr", "Respiratory rate"]] as const;
/** Big, comfortable boxes for typing clinical text; they also grow with what is typed. */
const NOTE_BOX = "min-h-[170px] max-h-[520px] text-[15px] leading-relaxed";
/** The Ayurveda Assessment card (Prakriti, Agni, Ashtavidha Pariksha …) is not shown on the Doctor page. */
const SHOW_AYURVEDA_ASSESSMENT = false as boolean;

type Form = ReturnType<typeof fromRecord>;

// Maps the latest saved INTEGRATED_CLINICAL_ASSESSMENT payload to form state (blank when none).
function fromRecord(p: ClinicalPayload = {}) {
  const v = p.vitals ?? {};
  return {
    cc: p.chiefComplaints ?? "", hpi: p.hpi ?? "", past: p.pastHistory ?? "", family: p.familyHistory ?? "",
    bp: v.bp ?? "", pulse: v.pulse ?? "", temp: v.temp ?? "", spo2: v.spo2 ?? "",
    height: v.height ?? "", weight: v.weight ?? "", bmi: v.bmi ?? "", rr: v.rr ?? "",
    modernDx: p.modernDiagnosis ?? "", diffDx: p.differentialDiagnosis ?? "",
    // No silent defaults: a constitution the doctor did not choose must not be recorded.
    prakriti: p.prakriti ?? "", vikriti: p.vikriti ?? "", agni: p.agni ?? "", ama: p.ama ?? "",
    koshta: p.koshta ?? "", dhatu: p.dhatu ?? "", srotas: p.srotas ?? "", ojas: p.ojas ?? "", nidra: p.nidra ?? "",
    // Ashtavidha Pariksha, one box per examination; the older single free-text box stays as "Ashtavidha notes".
    ...Object.fromEntries(ASHTAVIDHA.map(([k]) => [k, p.ashtavidhaParts?.[k] ?? ""])) as Record<(typeof ASHTAVIDHA)[number][0], string>,
    ashta: p.ashtavidha ?? "", ayurDx: p.ayurvedaDiagnosis ?? "",
    // One "Findings" box (the clinic does not separate modern and Ayurveda findings); older records that had the two
    // boxes open with both texts in it.
    find: p.findings ?? [p.modernFindings, p.ayurvedaFindings].filter(x => x?.trim()).join("\n\n"), corr: p.correlation ?? "",
    impression: p.integratedImpression ?? "", goals: p.goalsSafety ?? "",
  };
}

function toPayload(f: Form) {
  return {
    chiefComplaints: f.cc, hpi: f.hpi, pastHistory: f.past, familyHistory: f.family,
    vitals: { bp: f.bp, pulse: f.pulse, temp: f.temp, spo2: f.spo2, height: f.height, weight: f.weight, bmi: f.bmi, rr: f.rr },
    modernDiagnosis: f.modernDx, differentialDiagnosis: f.diffDx, prakriti: f.prakriti, vikriti: f.vikriti, agni: f.agni, ama: f.ama,
    koshta: f.koshta, dhatu: f.dhatu, srotas: f.srotas, ojas: f.ojas, nidra: f.nidra,
    ashtavidhaParts: Object.fromEntries(ASHTAVIDHA.map(([k]) => [k, f[k]]).filter(([, v]) => v)),
    ashtavidha: f.ashta, ayurvedaDiagnosis: f.ayurDx, findings: f.find,
    correlation: f.corr, integratedImpression: f.impression, goalsSafety: f.goals,
  };
}

export default function DoctorPage() {
  return (
    <>
      <PageHead title="Doctor" subtitle="Complete clinical record: the clinical assessment and the clinician's correlation." />
      <RequirePatient><Record /></RequirePatient>
    </>
  );
}

function Record() {
  const { patient } = usePatient();
  const latest = patient!.clinicalRecords.find(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT");
  const nurseVitals = patient!.clinicalRecords.find(r => r.section === "VITALS");
  // Re-key so the form re-initialises when another patient is opened or a new assessment is saved.
  const hasIntake = patient!.clinicalRecords.some(r => r.section === "INTAKE_FORM");
  const hasPrevious = patient!.clinicalRecords.filter(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT").length > 1;
  // Only sections that are on the page; a stable list so the bar does not re-subscribe on every render.
  const jumps = useMemo(() => JUMPS.filter(j => (j.id !== "doc-intake" || hasIntake) && (j.id !== "doc-previous" || hasPrevious)), [hasIntake, hasPrevious]);
  return (
    <>
      <JumpBar items={jumps} />
      <IntakeFormCard />
      <AssessmentForm key={patient!.patient_id + (latest?.record_id ?? "") + (nurseVitals?.record_id ?? "")} latest={latest} nurseVitals={nurseVitals} patient={patient!} />
      <div id="doc-documents" className={JUMP_TARGET}><ClinicalDocumentsCard showSaved /></div>
      <PreviousAssessments />
      <Notes />
    </>
  );
}

function AssessmentForm({ latest, nurseVitals, patient }: { latest?: ClinicalRecord; nurseVitals?: ClinicalRecord; patient: Patient }) {
  const { refresh } = usePatient();
  const { can } = useAuth();
  const router = useRouter();
  const canWrite = can("clinical.write");
  const toast = useToast();
  // Vitals a nurse recorded after the last assessment pre-fill the form (the doctor can still edit them).
  const initial = (): Form => {
    const base = fromRecord(latest?.payload ?? {});
    if (nurseVitals && (!latest || nurseVitals.created_at > latest.created_at)) {
      const v = (nurseVitals.payload ?? {}) as Record<string, string>;
      for (const k of ["bp", "pulse", "temp", "spo2", "height", "weight", "bmi", "rr"] as const) if (v[k]) base[k] = v[k];
    }
    return base;
  };
  const [f, setF] = useState<Form>(initial);
  // Bold, size… of the text boxes, by payload field; the text in `f` stays plain.
  const [styles, setStyles] = useState<TextStyle>(() => latest?.payload?.textStyle ?? {});
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  // Typing is kept as an unsigned draft on the server, so nothing is lost before signing.
  const draft = useDraft<{ form: Form; styles?: TextStyle }>({
    patientId: patient.patient_id, section: "INTEGRATED_CLINICAL_ASSESSMENT", value: { form: f, styles }, dirty, enabled: canWrite,
    signedAt: latest?.created_at, onRestore: d => { if (d.form) { setF({ ...initial(), ...d.form }); setStyles(d.styles ?? {}); setDirty(true); } },
  });
  async function discardDraft() {
    if (!await askConfirm("Discard your unsigned draft? The form goes back to the last signed record.", { danger: true })) return;
    try {
      await draft.discard();
      setF(initial());
      setStyles(latest?.payload?.textStyle ?? {});
      setDirty(false);
      toast("Draft discarded");
    } catch (e) { toast(errMsg(e)); }
  }
  const set = (k: keyof Form) => (v: string) => {
    setDirty(true);
    setF(s => {
      const n = { ...s, [k]: v };
      // BMI follows height (cm) and weight (kg) so it never has to be typed.
      if (k === "height" || k === "weight") {
        const h = Number(n.height) / 100, w = Number(n.weight);
        n.bmi = h > 0 && w > 0 ? (w / (h * h)).toFixed(1) : "";
      }
      return n;
    });
  };

  const rich = (k: keyof Form, field: string) => ({
    value: f[k], marks: styles[field], disabled: !canWrite,
    onChange: (v: string, marks: Mark[]) => { set(k)(v); setStyles(s => ({ ...s, [field]: marks })); },
  });

  async function save() {
    await draft.beforeSign();
    const textStyle = Object.fromEntries(Object.entries(styles).filter(([, m]) => m.length));
    try {
      await api(`/api/patients/${patient.patient_id}/clinical-records`, { body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: "INTEGRATED_CLINICAL_ASSESSMENT", payload: { ...toPayload(f), ...(Object.keys(textStyle).length ? { textStyle } : {}) } } });
      draft.signed();
      setDirty(false);
      setSavedAt(new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }));
      await refresh();
      // Prescribers go straight on to the prescription; others (nurses, therapists) stay here.
      if (can("prescriptions.write")) {
        toast("Clinical record saved. Now write the prescription.");
        router.push("/prescription");
      } else {
        toast("Clinical record saved centrally");
      }
    } catch (e) {
      draft.resume();
      toast(errMsg(e));
    }
  }

  return (
    <fieldset disabled={!canWrite} className="m-0 min-w-0 border-0 p-0">
      {!canWrite && <ViewOnly what="the clinical record" />}
      <DraftBanner draft={draft} signedBy={latest?.author_name} onDiscard={discardDraft} />
      <Card id="doc-assessment" className={`mb-3 ${JUMP_TARGET}`} title="Clinical Assessment">
        <RichField className={NOTE_BOX} label="Chief complaints" {...rich("cc", "chiefComplaints")} />
        <Grid cols={2}>
          <RichField className={NOTE_BOX} label="History of Present Illness (HPI)" {...rich("hpi", "hpi")} />
          <RichField className={NOTE_BOX} label="Past medical/surgical history" {...rich("past", "pastHistory")} />
        </Grid>
        <Grid cols={4}>
          {VITALS.map(([k, label]) => <TextField key={k} label={k === "height" ? "Height (cm)" : k === "weight" ? "Weight (kg)" : k === "bmi" ? "BMI (auto)" : label} value={f[k]} onChange={set(k)} readOnly={k === "bmi"} />)}
        </Grid>
        <Grid cols={2}>
          <RichField className={NOTE_BOX} label="Family/social/lifestyle" {...rich("family", "familyHistory")} />
          <RichField className={NOTE_BOX} label="Diagnosis / assessment" {...rich("modernDx", "modernDiagnosis")} />
        </Grid>
        <RichField className="min-h-[88px] max-h-[520px] text-[15px] leading-relaxed" label="Differential diagnosis (optional)" {...rich("diffDx", "differentialDiagnosis")} placeholder="Other conditions considered, and why they are less likely…" />
      </Card>

      {/* Hidden at the clinic's request; values saved earlier are kept in the form and saved again unchanged. */}
      {SHOW_AYURVEDA_ASSESSMENT && <Card title="Ayurveda Assessment">
        <Grid cols={4}>
          <SelectField label="Prakriti" value={f.prakriti} onChange={set("prakriti")} options={PRAKRITI} placeholder="Select…" />
          <GrowField label="Vikriti" value={f.vikriti} onChange={set("vikriti")} />
          <SelectField label="Agni" value={f.agni} onChange={set("agni")} options={AGNI} placeholder="Select…" />
          <SelectField label="Ama" value={f.ama} onChange={set("ama")} options={AMA} placeholder="Select…" />
        </Grid>
        <Grid cols={4}>
          <SelectField label="Koshta" value={f.koshta} onChange={set("koshta")} options={KOSHTA} placeholder="Select…" />
          <SelectField label="Ojas" value={f.ojas} onChange={set("ojas")} options={OJAS} placeholder="Select…" />
          <SelectField label="Nidra (sleep)" value={f.nidra} onChange={set("nidra")} options={NIDRA} placeholder="Select…" />
          <div />
        </Grid>
        <Grid cols={2}>
          <GrowField label="Dhatu" value={f.dhatu} onChange={set("dhatu")} placeholder="Dhatus affected (e.g. Rasa, Rakta…)" />
          <GrowField label="Srotas" value={f.srotas} onChange={set("srotas")} placeholder="Srotas involved" />
        </Grid>
        <div className="mb-1 mt-2 text-sm font-semibold text-ink-2">Ashtavidha Pariksha</div>
        <Grid cols={4}>
          {ASHTAVIDHA.map(([k, label]) => <GrowField key={k} label={label} value={f[k]} onChange={set(k)} />)}
        </Grid>
        <Grid cols={2}>
          <AreaField className={NOTE_BOX} label="Ashtavidha notes" value={f.ashta} onChange={set("ashta")} />
          <AreaField className={NOTE_BOX} label="Ayurvedic diagnosis / assessment" value={f.ayurDx} onChange={set("ayurDx")} />
        </Grid>
      </Card>}

      <Card id="doc-correlation" className={`mb-3 ${JUMP_TARGET}`} title="Clinical Correlation" aside={<Pill>Clinician authored</Pill>}>
        <RichField className={NOTE_BOX} label="Findings" {...rich("find", "findings")} />
        <RichField className={NOTE_BOX} label="Correlation" {...rich("corr", "correlation")} />
        <Grid cols={2}>
          <RichField className={NOTE_BOX} label="Impression" {...rich("impression", "integratedImpression")} />
          <RichField className={NOTE_BOX} label="Goals / safety / monitoring" {...rich("goals", "goalsSafety")} />
        </Grid>
      </Card>
      {canWrite && (
        <div className="sticky bottom-0 z-10 -mx-1 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-5 py-3 shadow-pop backdrop-blur">
          <span className="text-sm text-muted">
            <DraftStatus draft={draft} fallback={dirty ? <b className="text-warn">Unsaved changes</b> : savedAt ? <>Saved at {savedAt}</> : latest ? <>Last saved {fmtDateTime(latest.created_at)}{latest.author_name ? ` by ${latest.author_name}` : ""}</> : "Not saved yet"} />
          </span>
          <span className="flex flex-wrap gap-2">
            <DiscardDraftButton draft={draft} onDiscard={discardDraft} />
            <Button variant="primary" onClick={save}>Sign and save clinical record</Button>
          </span>
        </div>
      )}
    </fieldset>
  );
}

const INTAKE_ALL_KEY = "AYUSH_INTAKE_ALL";
/** Intake answers a doctor needs at a glance, in this order. */
const INTAKE_KEY_FIELDS = ["diagnosis", "symptoms", "additional", "allergies", "history", "therapies", "supplements"];
/** Yes/no answers worth flagging, as short labels (with the amount when given). */
function intakeFlags(a: Record<string, string>): string[] {
  const out: string[] = [];
  const amt = (k: string) => (a[k] ? ` (${a[k]})` : "");
  if (a.allergiesAny === "YES" && !a.allergies) out.push("Allergies: yes, not listed");
  if (a.smoking === "YES") out.push(`Smokes${amt("smokingAmount")}`);
  if (a.alcohol === "YES") out.push(`Drinks alcohol${amt("alcoholAmount")}`);
  if (a.drugs === "YES") out.push(`Takes drugs${amt("drugsAmount")}`);
  if (a.sleepInterrupted === "YES") out.push("Sleep interrupted");
  if (a.bowelDaily === "NO") out.push(`No daily bowel movement${a.bowelOften ? `: ${a.bowelOften}` : ""}`);
  return out;
}

/** What the patient wrote on the tablet intake form (SAGLASNOST): the newest open, older ones folded. */
function IntakeFormCard() {
  const { patient } = usePatient();
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { try { setShowAll(localStorage.getItem(INTAKE_ALL_KEY) === "1"); } catch {} }, 0);
    return () => clearTimeout(t);
  }, []);
  const toggleAll = (v: boolean) => { setShowAll(v); try { localStorage.setItem(INTAKE_ALL_KEY, v ? "1" : "0"); } catch {} };
  const forms = patient!.clinicalRecords.filter(r => r.section === "INTAKE_FORM");
  if (!forms.length) return null;
  const answers = (r: ClinicalRecord) => {
    const a = (r.payload ?? {}) as Record<string, string>;
    return (
      <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-ink-2 md:grid-cols-2">
        {INTAKE_FIELDS.filter(f => a[f.key] && f.key !== "name").map(f => (
          <div key={f.key}>
            <dt className="inline font-bold text-ink">{f.en.replace(/\?$/, "")}: </dt>
            <dd className="inline whitespace-pre-wrap">{f.kind === "yesno" ? (a[f.key] === "YES" ? "Yes" : "No") : f.kind === "date" ? fmtDate(a[f.key]) : a[f.key]}</dd>
          </div>
        ))}
      </dl>
    );
  };
  // U-10: the clinically useful answers always show; the rest (contact details, amounts, sleep hours…) behind
  // "Show all answers", remembered per browser. Sandra asked for the intake to stay visible here (N13).
  const a = (forms[0].payload ?? {}) as Record<string, string>;
  const keyRows = INTAKE_KEY_FIELDS.map(k => INTAKE_FIELDS.find(x => x.key === k)!).filter(x => x && a[x.key]);
  const flags = intakeFlags(a);
  const allCount = INTAKE_FIELDS.filter(x => a[x.key] && x.key !== "name").length;
  return (
    <Card id="doc-intake" className={`mb-3 ${JUMP_TARGET}`} title="Patient intake form" aside={
      <span className="flex flex-wrap gap-4">
        <Link href="/documents" className="text-sm font-semibold text-brand underline">Signed PDF in Documents</Link>
        <Link href="/exam" className="text-sm font-semibold text-brand underline">Start initial exam</Link>
      </span>
    }>
      <div className="text-sm text-muted">Filled in by the patient · {fmtDateTime(forms[0].created_at)}</div>
      {flags.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{flags.map(t => <Pill key={t} tone="amber">{t}</Pill>)}</div>}
      {keyRows.length > 0 && (
        <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm text-ink-2 md:grid-cols-2">
          {keyRows.map(x => (
            <div key={x.key}>
              <dt className="inline font-bold text-ink">{x.en.replace(/\?$/, "")}: </dt>
              <dd className="inline whitespace-pre-wrap">{a[x.key]}</dd>
            </div>
          ))}
        </dl>
      )}
      <button type="button" aria-expanded={showAll} onClick={() => toggleAll(!showAll)} className="mt-2 text-sm font-semibold text-brand underline">
        {showAll ? "Hide the other answers" : `Show all ${allCount} answers`}
      </button>
      {showAll && answers(forms[0])}
      {forms.slice(1).map(r => (
        <details key={r.record_id} className="mt-3 border-t border-line pt-2">
          <summary className="cursor-pointer text-sm"><b>Earlier form</b> · {fmtDateTime(r.created_at)}</summary>
          {answers(r)}
        </details>
      ))}
    </Card>
  );
}

function PreviousAssessments() {
  const { patient } = usePatient();
  const all = patient!.clinicalRecords.filter(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT");
  const older = all.slice(1); // the newest is the one shown in the form above
  if (!older.length) return null;
  return (
    <Card id="doc-previous" className={`mb-3 ${JUMP_TARGET}`} title="Previous assessments" aside={<Pill tone="gray">{older.length}</Pill>}>
      {older.map(r => (
        <details key={r.record_id} className="border-b border-line py-2 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""}{r.payload?.modernDiagnosis ? ` — ${r.payload.modernDiagnosis}` : ""}</summary>
          <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-ink-2 md:grid-cols-2">
            {([["Chief complaints", "chiefComplaints"], ["History of Present Illness (HPI)", "hpi"], ["Diagnosis / assessment", "modernDiagnosis"], ["Differential diagnosis", "differentialDiagnosis"], ["Prakriti", "prakriti"], ["Agni", "agni"], ["Ama", "ama"], ["Ayurvedic diagnosis", "ayurvedaDiagnosis"], ["Impression", "integratedImpression"], ["Goals / safety", "goalsSafety"]] as const)
              .filter(([, field]) => r.payload?.[field]).map(([k, field]) => <div key={k}><dt className="inline font-medium text-ink">{k}: </dt><dd className="inline whitespace-pre-wrap"><StyledText text={String(r.payload![field])} marks={r.payload!.textStyle?.[field]} /></dd></div>)}
          </dl>
        </details>
      ))}
    </Card>
  );
}

/** The latest clinical notes; they are written on the Clinical notes page (consultations, follow-ups, updates). */
function Notes() {
  const { patient } = usePatient();
  const all = patient!.clinicalRecords.filter(r => r.section === "NOTE");
  const replaced = new Set(all.map(r => r.amended_from).filter(Boolean));
  const notes = all.filter(r => !replaced.has(r.record_id)).slice(0, 3);
  return (
    <Card id="doc-notes" className={`mb-3 ${JUMP_TARGET}`} title="Latest clinical notes" aside={<Link href="/notes"><Button>Open clinical notes</Button></Link>}>
      {notes.length ? notes.map(n => (
        <div key={n.record_id} className="border-b border-line py-2 last:border-0">
          <b>{n.payload?.type || "Note"}</b> • {fmtDateTime(n.created_at)}{n.author_name ? ` • ${n.author_name}` : ""}
          <p className="m-0 line-clamp-3 whitespace-pre-wrap text-sm text-ink-2">{n.payload?.text || ""}</p>
        </div>
      )) : <Empty>No notes yet. Write consultations and follow-ups under Clinical notes.</Empty>}
    </Card>
  );
}

/** U-10: the Doctor page is long; this row jumps straight to a section and shows where you are. */
const JUMPS = [
  { id: "doc-intake", label: "Intake" },
  { id: "doc-assessment", label: "Assessment" },
  { id: "doc-correlation", label: "Correlation" },
  { id: "doc-documents", label: "Documents" },
  { id: "doc-previous", label: "Previous" },
  { id: "doc-notes", label: "Notes" },
];
/** Room left above a section for the jump bar itself (the patient header is already in the main scroll padding). */
const JUMP_TARGET = "scroll-mt-14";

function JumpBar({ items }: { items: { id: string; label: string }[] }) {
  const ref = useRef<HTMLElement>(null);
  const [active, setActive] = useState("");
  useEffect(() => {
    const main = ref.current?.closest("main");
    if (!main) return;
    const update = () => {
      const bar = ref.current;
      if (!bar) return;
      const line = bar.getBoundingClientRect().bottom + 64;
      let current = "";
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (el && el.getBoundingClientRect().top <= line) current = it.id;
      }
      // At the very bottom the last section counts, even if it is too short to reach the line.
      if (main.scrollTop + main.clientHeight >= main.scrollHeight - 4 && items.length) {
        const last = [...items].reverse().find(it => document.getElementById(it.id));
        if (last) current = last.id;
      }
      setActive(current);
    };
    const t = setTimeout(update, 0);
    main.addEventListener("scroll", update, { passive: true });
    return () => { clearTimeout(t); main.removeEventListener("scroll", update); };
  }, [items]);
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    // Move keyboard focus with the view so Tab carries on from the section.
    const field = el.querySelector<HTMLElement>("textarea, input, select, button, a[href]");
    field?.focus({ preventScroll: true });
  };
  return (
    <nav ref={ref} aria-label="Jump to section" style={{ top: "var(--patient-head-h, 0px)" }}
      className="sticky z-10 -mx-1 mb-3 flex gap-1.5 overflow-x-auto bg-panel px-1 py-1.5">
      {items.map(it => (
        <button key={it.id} type="button" onClick={() => go(it.id)} aria-current={active === it.id ? "true" : undefined}
          className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring ${active === it.id ? "border-brand bg-brand text-white" : "border-line bg-white text-ink-2 hover:bg-hover"}`}>
          {it.label}
        </button>
      ))}
    </nav>
  );
}
