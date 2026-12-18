"use client";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { PLACEHOLDER_HELP, type LetterLang, type LetterTemplate } from "@/lib/letters";
import { useToast } from "@/lib/toast";
import { AreaField, Button, Empty, Modal, Pill, TextField } from "./ui";
import { askConfirm } from "@/components/confirm-dialog";

const LANGS: [LetterLang, string][] = [["en", "English"], ["me", "Crnogorski"]];
const chip = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-medium ${on ? "bg-brand text-white" : "bg-subtle text-ink-2 hover:bg-hover"}`;

/**
 * The clinic's letter templates (referral, medical certificate, sick leave…): a name, and a subject and text in English
 * and Montenegrin. {placeholders} in the text are filled from the patient's record when a letter is written.
 */
export function LetterTemplatesEditor({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<LetterTemplate[] | null>(null);
  const [at, setAt] = useState(0);
  const [lang, setLang] = useState<LetterLang>("en");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ templates: LetterTemplate[] }>("/api/letter-templates")
      .then(r => { if (live) setList(r.templates); })
      .catch(e => { if (live) { toast(errMsg(e)); onClose(); } });
    return () => { live = false; };
  }, [toast, onClose]);

  const cur = list?.[at];
  const update = (fn: (t: LetterTemplate) => LetterTemplate) => setList(l => l && l.map((t, i) => (i === at ? fn(t) : t)));
  const setText = (k: "subject" | "body", v: string) => update(t => ({ ...t, [lang]: { ...t[lang], [k]: v } }));

  function add() {
    if (!list) return;
    setList([...list, { id: "", name: "New letter", en: { subject: "", body: "" }, me: { subject: "", body: "" } }]);
    setAt(list.length);
    setLang("en");
  }
  async function remove() {
    if (!list || list.length < 2 || !cur) return;
    if (!await askConfirm(`Remove the template "${cur.name}"? Letters already written with it are kept.`, { danger: true })) return;
    setList(list.filter((_, i) => i !== at));
    setAt(0);
  }
  async function save() {
    if (!list) return;
    const bad = list.findIndex(t => !t.name.trim() || !t.en.body.trim());
    if (bad >= 0) { setAt(bad); setLang("en"); return toast("Each template needs a name and an English text"); }
    setBusy(true);
    try { await api("/api/letter-templates", { method: "PUT", body: { templates: list } }); toast("Letter templates saved"); onClose(); }
    catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title="Letter templates" width="max-w-3xl"
      description="Letters are printed on the clinic letterhead (Prescription settings). Words in {braces} are filled in from the patient's record when a letter is written; the text can still be changed before it is saved."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={busy || !list}>{busy ? "Saving…" : "Save templates"}</Button></>}>
      {!list || !cur ? <Empty>Loading…</Empty> : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            {list.map((t, i) => <button key={i} type="button" className={chip(at === i)} aria-pressed={at === i} onClick={() => setAt(i)}>{t.name || "Untitled"}</button>)}
            <Button onClick={add}><Plus size={15} /> Add template</Button>
          </div>
          <TextField label="Template name*" value={cur.name} maxLength={100} onChange={v => update(t => ({ ...t, name: v }))} />
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {LANGS.map(([l, name]) => <button key={l} type="button" className={chip(lang === l)} aria-pressed={lang === l} onClick={() => setLang(l)}>{name}</button>)}
            {lang === "me" && !cur.me.body.trim() && <Pill tone="gray">Empty: the English text is used</Pill>}
          </div>
          <TextField label="Subject" value={cur[lang].subject} maxLength={200} onChange={v => setText("subject", v)} />
          <AreaField label={lang === "en" ? "Text*" : "Text"} value={cur[lang].body} maxLength={6000} rows={12} onChange={v => setText("body", v)} />
          <p className="mt-0 text-xs text-muted">
            Placeholders: {PLACEHOLDER_HELP.map(([k, what], i) => <span key={k}>{i ? ", " : ""}<code>{`{${k}}`}</code> {what}</span>)}.
          </p>
          {list.length > 1 && <Button variant="danger" onClick={remove}><Trash2 size={15} /> Remove this template</Button>}
        </>
      )}
    </Modal>
  );
}
