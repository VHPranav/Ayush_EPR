"use client";
// Generated clinical documents: consultation report, Ayurveda assessment and treatment plan as PDFs, built by the
// server from the patient's latest signed records. "Preview" only shows the PDF; "Create and save" files it under
// the patient's Documents (type REPORT). Doctors can edit the title, opening and closing text of each template.
import { useCallback, useEffect, useState } from "react";
import { Eye, FilePlus2, FileText, Settings2 } from "lucide-react";
import { api, postForFile, viewUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { usePatientData } from "@/lib/use-patient-data";
import { useToast } from "@/lib/toast";
import type { PatientDocument } from "@/lib/types";
import { AreaField, Button, Card, Empty, Field, Modal, Pill, TextField, Textarea } from "@/components/ui";
import { LetterTemplatesEditor } from "./letter-templates";

const KINDS = [
  ["CONSULTATION_REPORT", "Consultation report", "Complaints, history, vitals, findings, diagnosis, medicines and follow-up."],
  ["AYURVEDA_ASSESSMENT", "Ayurveda assessment", "Prakriti, Vikriti, Agni, Ama, Ashtavidha pariksha, findings and diagnosis."],
  ["TREATMENT_PLAN", "Treatment plan", "From the saved treatment plan: diagnosis, Prakriti, goals, Panchakarma, Yoga, Physiotherapy, medicines, diet, lifestyle and review."],
  ["DISCHARGE_SUMMARY", "Discharge summary", "Written and printed on the Discharge page."],
] as const;
type Kind = (typeof KINDS)[number][0];
/** The documents offered. The Ayurveda assessment is hidden at the clinic's request; its template is still kept
 * (and saved with the others), and reports made earlier stay in Documents. */
const SHOWN = KINDS.filter(([k]) => k !== "AYURVEDA_ASSESSMENT" && k !== "DISCHARGE_SUMMARY");
/** Templates that can be edited here: the documents above and the discharge summary. */
const EDITABLE = KINDS.filter(([k]) => k !== "AYURVEDA_ASSESSMENT");
type Lang = "en" | "me";
const LANGS: [Lang, string][] = [["en", "English"], ["me", "Crnogorski"]];
type Template = { title: string; intro: string; closing: string };
type Templates = Record<Kind, Record<Lang, Template>>;

const chip = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-medium ${on ? "bg-brand text-white" : "bg-subtle text-ink-2 hover:bg-hover"}`;

/** `showSaved`: list the reports made so far (the Documents page already shows them in its gallery). */
export function ClinicalDocumentsCard({ showSaved = false, onSaved }: { showSaved?: boolean; onSaved?: () => void }) {
  const { can } = useAuth();
  const { patient } = usePatient();
  const toast = useToast();
  const saved = usePatientData<PatientDocument[]>("documents");
  const [kind, setKind] = useState<Kind>("CONSULTATION_REPORT");
  const [lang, setLang] = useState<Lang>("en");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"" | "preview" | "save">("");
  const [shown, setShown] = useState<{ url: string; title: string; saved: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const closeEditor = useCallback(() => setEditing(false), []);
  const [lettersOpen, setLettersOpen] = useState(false);
  const closeLetters = useCallback(() => setLettersOpen(false), []);

  // Free the PDF held in memory when it is replaced or the card goes away.
  useEffect(() => () => { if (shown) URL.revokeObjectURL(shown.url); }, [shown]);

  if (!can("clinical.write")) return null;
  const canSave = can("documents.write");
  const label = KINDS.find(k => k[0] === kind)![1];
  const body = (preview: boolean) => ({ kind, language: lang, notes: notes.trim() || undefined, preview });

  async function preview() {
    setBusy("preview");
    try {
      const url = await postForFile(`/api/patients/${patient!.patient_id}/clinical-documents`, body(true));
      setShown({ url, title: `${label} — preview`, saved: false });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(""); }
  }

  async function save() {
    setBusy("save");
    try {
      const doc = await api<PatientDocument>(`/api/patients/${patient!.patient_id}/clinical-documents`, { body: body(false) });
      toast(`${label} saved to Documents`);
      setNotes("");
      await saved.reload();
      onSaved?.();
      const url = await viewUrl(`/api/documents/${doc.id}/download?view=1`);
      setShown({ url, title: doc.title || doc.file_name, saved: true });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(""); }
  }

  async function open(d: PatientDocument) {
    try { setShown({ url: await viewUrl(`/api/documents/${d.id}/download?view=1`), title: d.title || d.file_name, saved: true }); }
    catch (e) { toast(errMsg(e)); }
  }

  const reports = (saved.data ?? []).filter(d => d.document_type === "REPORT").slice(0, 6);
  return (
    <Card title="Clinical documents" aside={can("templates.write") ? <span className="flex gap-2"><Button onClick={() => setLettersOpen(true)}><Settings2 size={16} /> Letter templates</Button><Button onClick={() => setEditing(true)}><Settings2 size={16} /> Edit templates</Button></span> : undefined}>
      <p className="mt-0 text-sm text-muted">Made from this patient&apos;s latest saved assessment, Ayurveda assessment, treatment plan, exam, vitals, allergies, prescription and programmes. Save the assessment first so the document is up to date.</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {SHOWN.map(([k, name, hint]) => (
          <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
            className={`rounded-2xl border p-4 text-left transition-colors ${kind === k ? "border-brand bg-brand/5" : "border-line bg-white hover:bg-subtle"}`}>
            <div className="flex items-center gap-2 font-semibold text-ink"><FileText size={18} className={kind === k ? "text-brand" : "text-muted"} />{name}</div>
            <div className="mt-1 text-xs text-muted">{hint}</div>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-medium text-ink-2">Language</span>
        {LANGS.map(([l, name]) => <button key={l} type="button" className={chip(lang === l)} aria-pressed={lang === l} onClick={() => setLang(l)}>{name}</button>)}
      </div>
      <div className="mt-4">
        <Field label="Extra notes for this document (optional)">
          <Textarea value={notes} maxLength={4000} onChange={e => setNotes(e.target.value)} placeholder="Printed at the end, e.g. advice for the patient or the referring doctor" />
        </Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={preview} disabled={!!busy}><Eye size={16} /> {busy === "preview" ? "Making preview…" : "Preview"}</Button>
        {canSave && <Button variant="primary" onClick={save} disabled={!!busy}><FilePlus2 size={16} /> {busy === "save" ? "Saving…" : "Create and save to Documents"}</Button>}
      </div>
      {!canSave && <p className="mb-0 mt-2 text-xs text-muted">You can preview documents; saving them is done by a doctor, nurse or reception.</p>}

      {showSaved && (
        <div className="mt-5 border-t border-line pt-4">
          <div className="mb-2 text-sm font-semibold text-ink">Saved reports</div>
          {saved.loading ? <Empty>Loading…</Empty> : !reports.length ? <Empty>No reports made yet.</Empty> : (
            <ul className="m-0 list-none p-0">
              {reports.map(d => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-0">
                  <span className="text-sm"><b>{d.title || d.file_name}</b> · {fmtDate(d.report_date ?? d.uploaded_at.slice(0, 10))}{d.uploaded_by_name ? ` · ${d.uploaded_by_name}` : ""}</span>
                  <Button onClick={() => open(d)}><Eye size={16} /> Open</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal open={!!shown} onClose={() => setShown(null)} title={shown?.title ?? ""} width="max-w-5xl"
        description={shown ? (shown.saved ? "Saved under the patient's Documents." : "Preview only — not saved yet.") : undefined}
        footer={shown && !shown.saved && canSave ? <Button variant="primary" onClick={() => { setShown(null); void save(); }} disabled={!!busy}><FilePlus2 size={16} /> Create and save</Button> : undefined}>
        {shown && <iframe src={shown.url} title={shown.title} className="h-[66vh] w-full rounded-xl border border-line" />}
      </Modal>
      {editing && <TemplatesModal onClose={closeEditor} />}
      {lettersOpen && <LetterTemplatesEditor onClose={closeLetters} />}
    </Card>
  );
}

function TemplatesModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [tpl, setTpl] = useState<Templates | null>(null);
  const [kind, setKind] = useState<Kind>("CONSULTATION_REPORT");
  const [lang, setLang] = useState<Lang>("en");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<Partial<Templates>>("/api/document-templates")
      .then(t => {
        if (!live) return;
        const blank = { title: "", intro: "", closing: "" };
        setTpl(Object.fromEntries(KINDS.map(([k]) => [k, { en: { ...blank, ...t[k]?.en }, me: { ...blank, ...t[k]?.me } }])) as Templates);
      })
      .catch(e => { if (live) { toast(errMsg(e)); onClose(); } });
    return () => { live = false; };
  }, [toast, onClose]);

  const cur = tpl?.[kind][lang];
  const set = (k: keyof Template, v: string) => setTpl(t => t && { ...t, [kind]: { ...t[kind], [lang]: { ...t[kind][lang], [k]: v } } });

  async function save() {
    if (!tpl) return;
    setBusy(true);
    try { await api("/api/document-templates", { method: "PUT", body: tpl }); toast("Templates saved"); onClose(); }
    catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title="Clinical document templates" width="max-w-3xl"
      description="The title, opening text and closing text of each document. The letterhead is the one under Prescription settings; the clinical content always comes from the record."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={busy || !tpl}>{busy ? "Saving…" : "Save templates"}</Button></>}>
      {!cur ? <Empty>Loading…</Empty> : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            {EDITABLE.map(([k, name]) => <button key={k} type="button" className={chip(kind === k)} aria-pressed={kind === k} onClick={() => setKind(k)}>{name}</button>)}
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            {LANGS.map(([l, name]) => <button key={l} type="button" className={chip(lang === l)} aria-pressed={lang === l} onClick={() => setLang(l)}>{name}</button>)}
            {!cur.title.trim() && <Pill tone="red">Title is required</Pill>}
          </div>
          <TextField label="Title" value={cur.title} maxLength={200} onChange={v => set("title", v)} />
          <AreaField label="Opening text (printed under the patient details)" value={cur.intro} maxLength={3000} onChange={v => set("intro", v)} />
          <AreaField label="Closing text (printed before the signature)" value={cur.closing} maxLength={3000} onChange={v => set("closing", v)} />
        </>
      )}
    </Modal>
  );
}
