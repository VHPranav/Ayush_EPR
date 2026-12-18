"use client";
// Ayurvedic assessment on its own patient tab: Prakriti, Vikriti, Agni, Ama, Koshta, Ojas, Nidra, Dhatu, Srotas and
// the Ashtavidha Pariksha (eightfold examination). Each save is a new signed record (section AYURVEDA_ASSESSMENT);
// older ones stay listed below. The Doctor page no longer shows these fields (clinic's request).
import { useState } from "react";
import { useDraft } from "@/lib/use-draft";
import { DiscardDraftButton, DraftBanner, DraftStatus } from "@/components/draft-status";
import { AyurvedaReportButton } from "@/components/clinical-documents";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AGNI, AMA, ASHTAVIDHA, AYURVEDA_SECTION, KOSHTA, NIDRA, OJAS, PRAKRITI, ayurvedaSummaryRows, type AshtavidhaKey } from "@/lib/ayurveda";
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import type { ClinicalRecord } from "@/lib/types";
import { AreaField, Button, Card, Grid, GrowField, PageHead, Pill, RequirePatient, SelectField, ViewOnly } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

const NOTE_BOX = "min-h-[150px] max-h-[520px] text-[15px] leading-relaxed [field-sizing:content]";

type Form = {
  prakriti: string; vikriti: string; agni: string; ama: string; koshta: string; ojas: string; nidra: string;
  dhatu: string; srotas: string; ashtavidha: string; ayurvedaDiagnosis: string;
} & Record<AshtavidhaKey, string>;

const KEYS = ["prakriti", "vikriti", "agni", "ama", "koshta", "ojas", "nidra", "dhatu", "srotas", "ashtavidha", "ayurvedaDiagnosis"] as const;

/** Form values from a saved record. Older doctor assessments kept the same fields, so they can prefill too. */
function fromRecord(r?: ClinicalRecord): Form {
  const p = (r?.payload ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const parts = (p.ashtavidhaParts ?? {}) as Partial<Record<AshtavidhaKey, string>>;
  return {
    ...Object.fromEntries(KEYS.map(k => [k, str(p[k])])),
    ...Object.fromEntries(ASHTAVIDHA.map(([k]) => [k, str(parts[k])])),
  } as Form;
}

const hasAyurveda = (r: ClinicalRecord) => {
  const f = fromRecord(r);
  return Object.values(f).some(v => v.trim());
};

export default function AyurvedaPage() {
  return (
    <>
      <PageHead title="Ayurveda assessment" subtitle="Prakriti, Vikriti, Agni, Ama and the traditional examination (Ashtavidha Pariksha)." actions={<AyurvedaReportButton />} />
      <RequirePatient><Ayurveda /></RequirePatient>
    </>
  );
}

function Ayurveda() {
  const { patient } = usePatient();
  const records = patient!.clinicalRecords.filter(r => r.section === AYURVEDA_SECTION);
  // No Ayurveda record yet: start from the Ayurveda part of the latest doctor assessment, if it had one.
  const fromDoctor = records.length ? undefined : patient!.clinicalRecords.find(r => r.section === "INTEGRATED_CLINICAL_ASSESSMENT" && hasAyurveda(r));
  return (
    <>
      <AyurvedaForm key={patient!.patient_id + (records[0]?.record_id ?? "")} latest={records[0]} fromDoctor={fromDoctor} />
      <Previous records={records.slice(1)} />
    </>
  );
}

function AyurvedaForm({ latest, fromDoctor }: { latest?: ClinicalRecord; fromDoctor?: ClinicalRecord }) {
  const { patient, refresh, markDirty } = usePatient();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can("clinical.write");
  const [f, setF] = useState<Form>(() => fromRecord(latest ?? fromDoctor));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // Typing is kept as an unsigned draft on the server until the record is signed.
  const draft = useDraft<{ form: Form }>({
    patientId: patient!.patient_id, section: AYURVEDA_SECTION, value: { form: f }, dirty, enabled: canWrite,
    signedAt: latest?.created_at, onRestore: d => { if (d.form) { setF(d.form); setDirty(true); } },
  });
  async function discardDraft() {
    if (!await askConfirm("Discard your unsigned draft? The form goes back to the last signed assessment.", { danger: true })) return;
    try {
      await draft.discard();
      setF(fromRecord(latest ?? fromDoctor));
      setDirty(false);
      toast("Draft discarded");
    } catch (e) { toast(errMsg(e)); }
  }
  const set = (k: keyof Form) => (v: string) => { setF(s => ({ ...s, [k]: v })); setDirty(true); markDirty(); };

  async function save() {
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])) as Form;
    if (!Object.values(clean).some(Boolean)) return toast("Fill in at least one field first");
    const payload = {
      ...Object.fromEntries(KEYS.map(k => [k, clean[k]])),
      ashtavidhaParts: Object.fromEntries(ASHTAVIDHA.map(([k]) => [k, clean[k]]).filter(([, v]) => v)),
    };
    setBusy(true);
    await draft.beforeSign();
    try {
      await api(`/api/patients/${patient!.patient_id}/clinical-records`, {
        body: { encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id, section: AYURVEDA_SECTION, payload },
      });
      draft.signed();
      setDirty(false);
      await refresh();
      toast("Ayurveda assessment saved");
    } catch (e) {
      draft.resume();
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!canWrite} className="m-0 min-w-0 border-0 p-0">
      {!canWrite && <ViewOnly what="the Ayurveda assessment" />}
      <DraftBanner draft={draft} signedBy={latest?.author_name} onDiscard={discardDraft} />
      {fromDoctor && !dirty && (
        <div className="mb-3 rounded-2xl bg-brand-soft px-5 py-4 text-sm text-ink">
          Filled in from the doctor&apos;s assessment of {fmtDateTime(fromDoctor.created_at)}. Check it and save to keep it here.
        </div>
      )}
      <Card title={`Ayurveda assessment · ${fmtDate(new Date().toISOString().slice(0, 10))}`}>
        <Grid cols={4}>
          <SelectField label="Prakriti (constitution)" value={f.prakriti} onChange={set("prakriti")} options={PRAKRITI} placeholder="Select…" />
          <GrowField label="Vikriti (current imbalance)" value={f.vikriti} onChange={set("vikriti")} placeholder="e.g. Vata aggravated" />
          <SelectField label="Agni (digestive fire)" value={f.agni} onChange={set("agni")} options={AGNI} placeholder="Select…" />
          <SelectField label="Ama (toxins)" value={f.ama} onChange={set("ama")} options={AMA} placeholder="Select…" />
        </Grid>
        <Grid cols={4}>
          <SelectField label="Koshta (bowel nature)" value={f.koshta} onChange={set("koshta")} options={KOSHTA} placeholder="Select…" />
          <SelectField label="Ojas" value={f.ojas} onChange={set("ojas")} options={OJAS} placeholder="Select…" />
          <SelectField label="Nidra (sleep)" value={f.nidra} onChange={set("nidra")} options={NIDRA} placeholder="Select…" />
          <div />
        </Grid>
        <Grid cols={2}>
          <GrowField label="Dhatu" value={f.dhatu} onChange={set("dhatu")} placeholder="Dhatus affected (e.g. Rasa, Rakta…)" />
          <GrowField label="Srotas" value={f.srotas} onChange={set("srotas")} placeholder="Srotas involved" />
        </Grid>
      </Card>

      <Card title="Ashtavidha Pariksha" aside={<Pill tone="gray">Eightfold examination</Pill>}>
        <Grid cols={4}>
          {ASHTAVIDHA.map(([k, label]) => <GrowField key={k} label={label} value={f[k]} onChange={set(k)} />)}
        </Grid>
        <Grid cols={2}>
          <AreaField className={NOTE_BOX} label="Examination notes" value={f.ashtavidha} onChange={set("ashtavidha")} />
          <AreaField className={NOTE_BOX} label="Ayurvedic diagnosis / assessment" value={f.ayurvedaDiagnosis} onChange={set("ayurvedaDiagnosis")} />
        </Grid>
      </Card>

      {canWrite && (
        <div className="sticky bottom-0 z-10 -mx-1 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-5 py-3 shadow-pop backdrop-blur">
          <span className="text-sm text-muted">
            <DraftStatus draft={draft} fallback={dirty ? <b className="text-warn">Unsaved changes</b> : latest ? <>Last saved {fmtDateTime(latest.created_at)}{latest.author_name ? ` by ${latest.author_name}` : ""}</> : "Not saved yet"} />
          </span>
          <span className="flex flex-wrap gap-2">
            <DiscardDraftButton draft={draft} onDiscard={discardDraft} />
            <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Sign and save Ayurveda assessment"}</Button>
          </span>
        </div>
      )}
    </fieldset>
  );
}

function Previous({ records }: { records: ClinicalRecord[] }) {
  if (!records.length) return null;
  return (
    <Card title="Earlier Ayurveda assessments" aside={<Pill tone="gray">{records.length}</Pill>}>
      {records.map(r => (
        <details key={r.record_id} className="border-b border-line py-2 last:border-0">
          <summary className="cursor-pointer text-sm"><b>{fmtDateTime(r.created_at)}</b>{r.author_name ? ` · ${r.author_name}` : ""}{r.payload?.prakriti ? ` — ${r.payload.prakriti}` : ""}</summary>
          <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-ink-2 md:grid-cols-2">
            {ayurvedaSummaryRows(r).map(([k, v]) => <div key={k}><dt className="inline font-medium text-ink">{k}: </dt><dd className="inline whitespace-pre-wrap">{v}</dd></div>)}
          </dl>
        </details>
      ))}
    </Card>
  );
}
