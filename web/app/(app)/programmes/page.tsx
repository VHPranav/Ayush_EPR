"use client";
import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { Programme, TreatmentMaster, TreatmentRoom } from "@/lib/types";
import { AreaField, Button, Card, Empty, Grid, Input, PageHead, RowMenu, Select, TextField } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

// Retreats and multi-day programmes: which therapies are given on which days. Enrolling a patient (in Therapy
// Sessions) books every one of them on the room schedule.
interface Line { treatmentName: string; dayFrom: string; dayTo: string; startTime: string; durationMinutes: string; roomId: string }
const newLine = (): Line => ({ treatmentName: "", dayFrom: "1", dayTo: "1", startTime: "09:00", durationMinutes: "60", roomId: "" });
const blank = { name: "", description: "", days: "7", price: "" };
// U-06: one column template for the heading row and every therapy row, so each heading sits over its own field.
// Fixed minimum widths, and a fixed last column for the remove button. Needs ~870 px of form width (Start time is 10rem so a 12-hour "12:30 PM" fits) (not screen
// width: the sidebar may be pinned), so it applies when the list is at least 55rem wide; narrower, each therapy is a card.
const ROW_COLS = "@[55rem]:grid-cols-[minmax(12rem,2fr)_5.5rem_5.5rem_10rem_6.5rem_minmax(9rem,1.3fr)_3.25rem]";
/** One field of a therapy row. Its label shows only on the card (narrow form); a wide form has the heading row. */
function RowField({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1 block text-xs font-medium text-muted @[55rem]:hidden">{label}</span>
      {children}
    </label>
  );
}
const dayRange = (a: number, b: number) => (a === b ? `Day ${a}` : `Days ${a}–${b}`);

export default function ProgrammesPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can("treatments.write");
  const { data: list, error, reload } = useFetch<Programme[]>("/api/programmes");
  const { data: treatments } = useFetch<TreatmentMaster[]>(canEdit ? "/api/treatment-master" : null);
  const { data: rooms } = useFetch<TreatmentRoom[]>(canEdit ? "/api/rooms" : null);
  const [f, setF] = useState(blank);
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [editing, setEditing] = useState<string | null>(null);
  const setLine = (i: number, k: keyof Line, v: string) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const sessionsPerPatient = lines.reduce((n, l) => n + Math.max(0, Number(l.dayTo) - Number(l.dayFrom) + 1), 0);

  function reset() {
    setEditing(null);
    setF(blank);
    setLines([newLine()]);
  }

  function startEdit(p: Programme) {
    setEditing(p.programme_id);
    setF({ name: p.name, description: p.description ?? "", days: String(p.days), price: p.price == null ? "" : String(p.price) });
    setLines(p.items.map(i => ({ treatmentName: i.treatment_name, dayFrom: String(i.day_from), dayTo: String(i.day_to), startTime: i.start_time, durationMinutes: String(i.duration_minutes), roomId: i.room_id ?? "" })));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save() {
    if (!f.name.trim()) return toast("Programme name is required");
    const body = {
      ...f, days: Number(f.days), price: f.price,
      items: lines.map(l => ({ treatmentName: l.treatmentName, dayFrom: Number(l.dayFrom), dayTo: Number(l.dayTo), startTime: l.startTime, durationMinutes: Number(l.durationMinutes), roomId: l.roomId || null })),
    };
    try {
      if (editing) await api(`/api/programmes/${editing}`, { method: "PUT", body });
      else await api("/api/programmes", { body });
      toast(editing ? "Programme updated" : "Programme added");
      reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function remove(p: Programme) {
    if (!await askConfirm(`Stop offering "${p.name}"? Patients already enrolled keep their sessions.`, { title: "Remove programme", confirmLabel: "Remove", danger: true })) return;
    try {
      await api(`/api/programmes/${p.programme_id}`, { method: "PUT", body: { active: false } });
      toast(`"${p.name}" removed`, { action: { label: "Undo", run: async () => {
        try { await api(`/api/programmes/${p.programme_id}`, { method: "PUT", body: { active: true } }); toast(`"${p.name}" is back`); reload(); } catch (e) { toast(errMsg(e)); }
      } } });
      if (editing === p.programme_id) reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      <PageHead title="Retreats & programmes" subtitle="Multi-day programmes such as a Panchakarma retreat: which therapies on which days. Enrol a patient from Therapy Sessions to book them all." />
      {canEdit && (
        <Card title={editing ? "Edit programme" : "New programme"}>
          <Grid cols={4}>
            <TextField label="Name*" value={f.name} onChange={v => setF(s => ({ ...s, name: v }))} placeholder="e.g. 7-day Panchakarma retreat" />
            <TextField label="Number of days*" type="number" min={1} max={90} value={f.days} onChange={v => setF(s => ({ ...s, days: v }))} />
            <TextField label="Price (whole programme)" type="number" min={0} step="0.01" value={f.price} onChange={v => setF(s => ({ ...s, price: v }))} />
          </Grid>
          <AreaField label="Description" value={f.description} onChange={v => setF(s => ({ ...s, description: v }))} />

          <div className="mb-2 mt-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">Therapies</span>
            <span className="text-sm text-muted">{sessionsPerPatient} {sessionsPerPatient === 1 ? "session" : "sessions"} per patient</span>
          </div>
          <datalist id="programme-treatments">{(treatments ?? []).filter(t => t.offered_here !== false).map(t => <option key={t.treatment_id} value={t.name} />)}</datalist>
          <div className="@container space-y-2">
            <div className={`hidden gap-2 text-xs font-medium text-muted @[55rem]:grid ${ROW_COLS}`}>
              <span>Therapy</span><span>From day</span><span>To day</span><span>Start time</span><span>Minutes</span><span>Room</span><span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className={`grid grid-cols-2 gap-2 rounded-xl border border-line p-2 @[55rem]:border-0 @[55rem]:p-0 ${ROW_COLS}`}>
                <RowField label="Therapy" className="col-span-2 @[55rem]:col-span-1">
                  <Input aria-label="Therapy" list="programme-treatments" value={l.treatmentName} onChange={e => setLine(i, "treatmentName", e.target.value)} placeholder="Choose or type" />
                </RowField>
                <RowField label="From day"><Input aria-label="From day" type="number" min={1} max={Number(f.days) || 90} value={l.dayFrom} onChange={e => setLine(i, "dayFrom", e.target.value)} /></RowField>
                <RowField label="To day"><Input aria-label="To day" type="number" min={1} max={Number(f.days) || 90} value={l.dayTo} onChange={e => setLine(i, "dayTo", e.target.value)} /></RowField>
                <RowField label="Start time"><Input aria-label="Start time" type="time" value={l.startTime} onChange={e => setLine(i, "startTime", e.target.value)} /></RowField>
                <RowField label="Minutes"><Input aria-label="Minutes" type="number" min={5} max={600} step={5} value={l.durationMinutes} onChange={e => setLine(i, "durationMinutes", e.target.value)} /></RowField>
                <RowField label="Room">
                  <Select aria-label="Room" value={l.roomId} onChange={e => setLine(i, "roomId", e.target.value)}>
                    <option value="">No room</option>
                    {(rooms ?? []).map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
                  </Select>
                </RowField>
                <Button variant="danger" aria-label="Remove therapy" disabled={lines.length === 1} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} className="self-end">
                  <Trash2 size={16} /><span className="@[55rem]:hidden">Remove</span>
                </Button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => setLines(ls => [...ls, { ...newLine(), dayTo: f.days || "1" }])}><Plus size={16} className="mr-1 inline" />Add therapy</Button>
            <Button variant="primary" onClick={save}>{editing ? "Update programme" : "Add programme"}</Button>
            {editing && <Button onClick={reset}>Cancel</Button>}
          </div>
        </Card>
      )}

      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : list === null ? <Card><Empty>Loading…</Empty></Card> : !list.length ? <Card><Empty>No programmes yet.</Empty></Card> : list.map(p => (
        <Card key={p.programme_id} title={p.name} aside={
          <span className="flex items-center gap-3 text-sm text-ink-2">
            <span>{p.days} {p.days === 1 ? "day" : "days"}{p.price != null ? ` · ${money(Number(p.price))}` : ""}</span>
            {canEdit && <><Button onClick={() => startEdit(p)}>Edit</Button><RowMenu label={`More actions for ${p.name}`} items={[{ label: "Remove…", onClick: () => remove(p), danger: true }]} /></>}
          </span>
        }>
          {p.description && <p className="mb-3 mt-0 text-sm text-ink-2">{p.description}</p>}
          <ul className="m-0 list-none divide-y divide-line p-0 text-sm">
            {p.items.map((i, k) => (
              <li key={i.item_id ?? k} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <b className="min-w-40 text-ink">{i.treatment_name}</b>
                <span className="text-ink-2">{dayRange(i.day_from, i.day_to)}</span>
                <span className="text-ink-2">{i.start_time} · {i.duration_minutes} min</span>
                {i.room_name && <span className="text-muted">{i.room_name}</span>}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
