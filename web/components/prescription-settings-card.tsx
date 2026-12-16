"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { Lang } from "@/lib/prescription-text";
import type { PrescriptionSettings } from "@/lib/types";
import { AreaField, Button, Card, Field, Input } from "@/components/ui";

const LANGS: [Lang, string][] = [["en", "English"], ["me", "Crnogorski (Montenegrin)"]];

/** Super Admin: letterhead, doctor block and standing advice printed on prescriptions, per language. */
export function PrescriptionSettingsCard({ onSaved }: { onSaved?: () => void } = {}) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch<PrescriptionSettings>(can("users.manage") ? "/api/settings/prescription" : null);
  const [f, setF] = useState<PrescriptionSettings | null>(null);
  const [lang, setLang] = useState<Lang>("en");
  if (!can("users.manage") || !data) return null;
  const set = (k: keyof PrescriptionSettings["en"]) => (v: string) => setF(s => ({ ...s!, [lang]: { ...s![lang], [k]: v } }));
  async function save() {
    try {
      await api("/api/settings/prescription", { method: "PUT", body: f });
      toast("Prescription settings saved");
      setF(null);
      reload();
      onSaved?.();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Prescription settings" aside={<Button onClick={() => setF(f ? null : data)}>{f ? "Close" : "Edit letterhead and advice"}</Button>}>
      {!f ? <p className="m-0 text-sm text-muted">{data.en.letterhead.split("\n")[0]} · {data.en.doctor.split("\n")[1]} · {data.en.advice.split("\n").filter(Boolean).length} standing advice lines</p> : (
        <>
          <div className="mb-3 flex gap-2" role="group" aria-label="Language">
            {LANGS.map(([k, l]) => <button key={k} type="button" aria-pressed={lang === k} onClick={() => setLang(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${lang === k ? "bg-brand text-white" : "bg-hover text-ink-2"}`}>{l}</button>)}
          </div>
          <AreaField label="Letterhead (one line per row; the first is the large title)" value={f[lang].letterhead} onChange={set("letterhead")} rows={4} />
          <AreaField label="Doctor (one line per row; the second is the name)" value={f[lang].doctor} onChange={set("doctor")} rows={5} />
          <Field label="Title"><Input value={f[lang].title} onChange={e => set("title")(e.target.value)} /></Field>
          <AreaField label="Added after the first oral therapy" value={f[lang].oralNote} onChange={set("oralNote")} />
          <AreaField label="Standing advice (one numbered item per row, printed at the end)" value={f[lang].advice} onChange={set("advice")} rows={7} />
          <Button variant="primary" onClick={save}>Save settings</Button>
        </>
      )}
    </Card>
  );
}
