"use client";
// Assessment scales used on the Progress page (add, edit, retire) and the clinic's standard review schedule in weeks.
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { AssessmentScale } from "@/lib/types";
import { Button, Card, Empty, Field, Input, Pill, Select, Table, Td, TextField } from "./ui";

const blank = { name: "", domain: "", minScore: "0", maxScore: "10", direction: "higher", unit: "", patientReported: true, description: "" };
const DIRECTION: Record<string, boolean | null> = { higher: true, lower: false, neither: null };

export function ScalesCard() {
  const toast = useToast();
  const { can } = useAuth();
  const { data: scales, error, reload } = useFetch<AssessmentScale[]>(can("clinical.read") ? "/api/assessment-scales?all=1" : null);
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<AssessmentScale | null>(null);
  const canEdit = can("templates.write");
  if (!can("clinical.read")) return null;

  const reset = () => { setF(blank); setEditing(null); };
  async function save() {
    if (!f.name.trim() || !f.domain.trim()) return toast("Give the scale a name and a domain");
    const body = { name: f.name, domain: f.domain, minScore: f.minScore, maxScore: f.maxScore, higherIsBetter: DIRECTION[f.direction], unit: f.unit, patientReported: f.patientReported, description: f.description };
    try {
      if (editing) await api(`/api/assessment-scales/${editing.scale_id}`, { method: "PUT", body });
      else await api("/api/assessment-scales", { body });
      toast(editing ? "Scale updated" : "Scale added");
      reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  async function setActive(s: AssessmentScale, active: boolean) {
    try {
      await api(`/api/assessment-scales/${s.scale_id}`, { method: "PUT", body: { active } });
      toast(active ? "Scale back in use" : "Scale retired: scores already recorded are kept");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  const edit = (s: AssessmentScale) => {
    setEditing(s);
    setF({ name: s.name, domain: s.domain, minScore: String(Number(s.min_score)), maxScore: String(Number(s.max_score)), direction: s.higher_is_better === null ? "neither" : s.higher_is_better ? "higher" : "lower", unit: s.unit ?? "", patientReported: s.patient_reported, description: s.description ?? "" });
  };

  return (
    <Card title="Assessment scales" aside={<ReviewWeeks />}>
      {canEdit && (
        <div className="mb-4 rounded-xl bg-subtle p-4">
          <div className="grid grid-cols-1 gap-x-3 md:grid-cols-4">
            <TextField label={editing ? "Scale name*" : "New scale*"} value={f.name} onChange={v => setF(s => ({ ...s, name: v }))} placeholder="e.g. Neck pain (0–10)" />
            <TextField label="Domain*" value={f.domain} onChange={v => setF(s => ({ ...s, domain: v }))} placeholder="e.g. Pain" />
            <TextField label="Lowest score" type="number" value={f.minScore} onChange={v => setF(s => ({ ...s, minScore: v }))} />
            <TextField label="Highest score" type="number" value={f.maxScore} onChange={v => setF(s => ({ ...s, maxScore: v }))} />
            <Field label="Better is">
              <Select value={f.direction} onChange={e => setF(s => ({ ...s, direction: e.target.value }))}>
                <option value="higher">A higher score</option><option value="lower">A lower score</option><option value="neither">Neither (e.g. weight)</option>
              </Select>
            </Field>
            <TextField label="Unit" value={f.unit} onChange={v => setF(s => ({ ...s, unit: v }))} placeholder="e.g. kg, %" maxLength={20} />
            <TextField label="What the scores mean" value={f.description} onChange={v => setF(s => ({ ...s, description: v }))} placeholder="0 = none, 10 = worst" maxLength={500} />
            <label className="mb-4 flex items-center gap-2 self-end text-sm text-ink-2">
              <input type="checkbox" className="accent-[var(--color-brand)]" checked={f.patientReported} onChange={e => setF(s => ({ ...s, patientReported: e.target.checked }))} />
              Patient-reported
            </label>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={save}>{editing ? "Update scale" : "Add scale"}</Button>
            {editing && <Button onClick={reset}>Cancel</Button>}
          </div>
        </div>
      )}
      {error ? <Empty>Could not load: {error}</Empty> : scales === null ? <Empty>Loading…</Empty> : !scales.length ? <Empty>No scales yet.</Empty> : (
        <Table head={canEdit ? ["Scale", "Domain", "Range", "Better is", ""] : ["Scale", "Domain", "Range", "Better is"]}>
          {scales.map(s => (
            <tr key={s.scale_id} className={s.active ? "" : "opacity-60"}>
              <Td>{s.name}{s.patient_reported && <> <Pill tone="sky">Patient-reported</Pill></>}{!s.active && <> <Pill tone="gray">Retired</Pill></>}</Td>
              <Td>{s.domain}</Td>
              <Td>{Number(s.min_score)}–{Number(s.max_score)}{s.unit ? ` ${s.unit}` : ""}</Td>
              <Td>{s.higher_is_better === null ? "—" : s.higher_is_better ? "Higher" : "Lower"}</Td>
              {canEdit && (
                <Td>
                  <span className="flex gap-1.5">
                    <Button onClick={() => edit(s)}>Edit</Button>
                    {s.active ? <Button variant="danger" onClick={() => setActive(s, false)}>Retire</Button> : <Button onClick={() => setActive(s, true)}>Use again</Button>}
                  </span>
                </Td>
              )}
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

/** The standard review schedule (weeks after the start of treatment); the administrator can change it. */
function ReviewWeeks() {
  const toast = useToast();
  const { can } = useAuth();
  const { data, reload } = useFetch<{ weeks: number[] }>("/api/settings/reviews");
  const [text, setText] = useState<string | null>(null);
  if (!data) return null;
  if (!can("users.manage")) return <span className="text-sm text-muted">Reviews at {data.weeks.join(", ")} weeks</span>;
  const value = text ?? data.weeks.join(", ");
  async function save() {
    const weeks = value.split(/[,\s]+/).filter(Boolean).map(Number);
    try {
      await api("/api/settings/reviews", { method: "PUT", body: { weeks } });
      toast("Review schedule saved");
      setText(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <span className="flex items-center gap-2 text-sm text-ink-2">
      Reviews at
      <Input aria-label="Review weeks" className="!w-32" value={value} onChange={e => setText(e.target.value)} placeholder="2, 4, 12" />
      weeks
      {text !== null && text !== data.weeks.join(", ") && <Button variant="primary" onClick={save}>Save</Button>}
    </span>
  );
}
