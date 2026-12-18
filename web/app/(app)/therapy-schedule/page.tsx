"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { ResourceBlock, RoomAppointment, ScheduledSession, StaffMember, TreatmentRoom } from "@/lib/types";
import { Button, Card, ChoosePatient, Empty, Field, Grid, Input, PageHead, Pill, Select, TextField } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

// The day's therapy sessions and room appointments per treatment room. Click a free slot to book the open patient there.
const PX_PER_MIN = 1.2;
const SLOT = 30;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const NO_ROOM = "none";

const blockTone: Record<string, string> = {
  PLANNED: "border-warn/40 bg-warn-soft text-ink",
  COMPLETED: "border-good/40 bg-good-soft text-ink",
  CANCELLED: "border-line bg-hover text-muted line-through",
  MISSED: "border-danger/30 bg-danger-soft text-ink",
};
const statusTone = (s: string) => (s === "COMPLETED" ? "green" : s === "CANCELLED" ? "gray" : s === "MISSED" ? "red" : "amber");
// Blocked time (maintenance, leave): grey stripes.
// Appointments (consultations) booked in a room: blue, so they stand apart from therapy sessions.
const APPT_TONE = "border-sky-300 bg-sky-50 text-ink";
const STRIPES = { backgroundImage: "repeating-linear-gradient(135deg, rgba(120,120,120,.13) 0 8px, rgba(120,120,120,.05) 8px 16px)" };

export default function TherapySchedulePage() {
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { patient, open } = usePatient();
  const [date, setDate] = useState("");
  // Today is read once mounted (wall-clock time cannot be read during prerender).
  const [today, setToday] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { const now = localToday(); setToday(now); setDate(d => d || now); }, 0);
    return () => clearTimeout(t);
  }, []);
  const { data: sessions, error, reload } = useFetch<ScheduledSession[]>(date ? `/api/therapy-schedule?date=${date}` : null);
  const { data: rooms } = useFetch<TreatmentRoom[]>("/api/rooms");
  const canBook = can("sessions.write");
  const { data: therapists } = useFetch<StaffMember[]>(canBook ? "/api/therapists" : null);
  const { data: blocks, reload: reloadBlocks } = useFetch<ResourceBlock[]>(date ? `/api/resource-blocks?date=${date}` : null);
  const { data: roomAppts } = useFetch<RoomAppointment[]>(date ? `/api/room-appointments?date=${date}` : null);
  const appts = (roomAppts ?? []).filter(a => showCancelled || !["CANCELLED", "NO_SHOW"].includes(a.status));
  const roomBlocks = (blocks ?? []).filter(x => x.room_id);
  const staffBlocks = (blocks ?? []).filter(x => x.user_id);

  const shown = (sessions ?? []).filter(s => showCancelled || s.status !== "CANCELLED");
  const timed = shown.filter(s => s.start_time && s.end_time);
  const untimed = shown.filter(s => !s.start_time || !s.end_time);
  const columns: { id: string; name: string }[] = [
    ...(rooms ?? []).map(r => ({ id: r.room_id, name: r.name })),
    // Sessions in a room no longer in use, or without a room, still show.
    ...[...new Map([...timed.filter(s => s.room_id).map(s => [s.room_id!, s.room_name ?? "Room"] as const), ...appts.map(a => [a.room_id, a.room_name] as const)]
      .filter(([id]) => !(rooms ?? []).some(r => r.room_id === id))).entries()].map(([id, name]) => ({ id, name })),
    ...(timed.some(s => !s.room_id) ? [{ id: NO_ROOM, name: "No room" }] : []),
  ];
  // Opening hours shown: 07:00–21:00, widened to fit any session outside them.
  const dayStart = Math.min(7 * 60, ...timed.map(s => Math.floor(toMin(s.start_time!) / SLOT) * SLOT), ...appts.map(a => Math.floor(toMin(a.start_time) / SLOT) * SLOT));
  // An appointment that runs past midnight ends at the bottom of the day.
  const apptEnd = (a: RoomAppointment) => (a.end_time > a.start_time ? toMin(a.end_time) : 24 * 60);
  const dayEnd = Math.max(21 * 60, ...timed.map(s => Math.ceil(toMin(s.end_time!) / SLOT) * SLOT), ...appts.map(a => Math.ceil(apptEnd(a) / SLOT) * SLOT));
  // A room block shown within the visible hours (all day = the whole column).
  const blockSpan = (x: ResourceBlock) => x.start_time && x.end_time
    ? [Math.max(toMin(x.start_time), dayStart), Math.min(toMin(x.end_time), dayEnd)] as const : [dayStart, dayEnd] as const;
  const slots = Array.from({ length: (dayEnd - dayStart) / SLOT }, (_, i) => dayStart + i * SLOT);
  const height = (dayEnd - dayStart) * PX_PER_MIN;

  // Booking form for the open patient.
  const [b, setB] = useState({ prescriptionTreatmentId: "", startTime: "", endTime: "", roomId: "", therapistId: "" });
  const formRef = useRef<HTMLDivElement | null>(null);
  const prescribed = (patient?.prescriptions ?? []).filter(rx => rx.status !== "CANCELLED").flatMap(rx => (rx.treatments ?? []).map(t => ({ ...t, rx: rx.prescription_no })));

  function pickSlot(roomId: string, minute: number) {
    if (!canBook) return;
    if (!patient) return toast("Open a patient first, then click a free slot to book them");
    setB(s => ({ ...s, roomId: roomId === NO_ROOM ? "" : roomId, startTime: toTime(minute), endTime: toTime(Math.min(minute + 60, 24 * 60 - 1)) }));
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }

  async function book() {
    if (!patient) return;
    if (!b.startTime || !b.endTime) return toast("Give a start and end time");
    if (b.endTime <= b.startTime) return toast("The end time must be after the start time");
    try {
      await api(`/api/patients/${patient.patient_id}/treatment-sessions`, {
        body: { status: "PLANNED", sessionDate: date, startTime: b.startTime, endTime: b.endTime, roomId: b.roomId || null, therapistId: b.therapistId || null, prescriptionTreatmentId: b.prescriptionTreatmentId || null },
      });
      toast(`Session booked for ${patient.name}`);
      setB(s => ({ ...s, startTime: "", endTime: "" }));
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function removeBlock(x: ResourceBlock) {
    const who = x.room_name ?? x.user_name ?? "";
    if (!await askConfirm(`Make ${who} available again ${x.start_time ? `${x.start_time}–${x.end_time}` : "all day"}?`)) return;
    try {
      await api(`/api/resource-blocks/${x.block_id}`, { method: "DELETE" });
      toast("Block removed");
      reloadBlocks();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function openAppointment(a: RoomAppointment) {
    if (!can("patients.view")) return;
    try {
      await open(a.patient_id);
      router.push("/appointments");
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function openSession(s: ScheduledSession) {
    if (!can("patients.view")) return;
    try {
      await open(s.patient_id);
      router.push("/sessions");
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const isToday = !!today && date === today;
  return (
    <>
      <PageHead title="Room schedule" subtitle={canBook ? "The day's therapy sessions and appointments per treatment room. Click a free slot to book the open patient there." : "The day's therapy sessions and appointments per treatment room."}
        actions={
          <div className="flex items-center gap-1.5">
            <Button aria-label="Previous day" onClick={() => setDate(d => addDays(d, -1))}><ChevronLeft size={16} /></Button>
            <Input type="date" aria-label="Day" value={date} onChange={e => e.target.value && setDate(e.target.value)} className="w-40!" />
            <Button aria-label="Next day" onClick={() => setDate(d => addDays(d, 1))}><ChevronRight size={16} /></Button>
            <Button disabled={isToday} onClick={() => setDate(localToday())}>Today</Button>
          </div>
        } />

      <Card title={date ? fmtDate(date) : "Schedule"} aside={
        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={showCancelled} onChange={e => setShowCancelled(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" /> Show cancelled</label>
      }>
        {staffBlocks.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-ink">Not available:</span>
            {staffBlocks.map(x => (
              <span key={x.block_id} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-ink-2" style={STRIPES}>
                <b className="text-ink">{x.user_name}</b> {x.start_time ? `${x.start_time}–${x.end_time}` : "all day"}{x.reason ? ` · ${x.reason}` : ""}
                {canBook && <button type="button" aria-label={`Remove block for ${x.user_name}`} onClick={() => removeBlock(x)} className="rounded p-0.5 text-muted hover:bg-hover hover:text-ink"><X size={14} /></button>}
              </span>
            ))}
          </div>
        )}
        {error ? <Empty>Could not load the schedule: {error}</Empty> : sessions === null || rooms === null ? <Empty>Loading…</Empty> : !columns.length ? (
          <Empty>
            {rooms.length ? "No sessions or room appointments on this day." : <>No treatment rooms yet. {can("treatments.write") ? <Link href="/treatment-master" className="font-medium text-brand hover:underline">Add rooms in Treatment master</Link> : "Ask a doctor to add them in Treatment master."}</>}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid min-w-fit" style={{ gridTemplateColumns: `56px repeat(${columns.length}, minmax(170px, 1fr))` }}>
              <div />
              {columns.map(c => <div key={c.id} className="truncate border-b border-line px-2 pb-2 text-sm font-semibold text-ink">{c.name}</div>)}
              <div className="relative" style={{ height }}>
                {slots.filter(m => m % 60 === 0).map(m => (
                  <div key={m} className="absolute right-2 -translate-y-1/2 text-xs text-muted" style={{ top: (m - dayStart) * PX_PER_MIN }}>{m === dayStart ? "" : toTime(m)}</div>
                ))}
              </div>
              {columns.map(c => (
                <div key={c.id} className="relative border-l border-line" style={{ height }}>
                  {slots.map(m => (
                    <button key={m} type="button" tabIndex={-1} aria-label={`${c.name} ${toTime(m)}`} onClick={() => pickSlot(c.id, m)}
                      className={`absolute inset-x-0 border-t ${m % 60 === 0 ? "border-line" : "border-line/40 border-dashed"} ${canBook && patient ? "cursor-pointer hover:bg-brand-soft/60" : "cursor-default"}`}
                      style={{ top: (m - dayStart) * PX_PER_MIN, height: SLOT * PX_PER_MIN }} />
                  ))}
                  {roomBlocks.filter(x => x.room_id === c.id).map(x => {
                    const [from, to] = blockSpan(x);
                    if (to <= from) return null;
                    return (
                      <div key={x.block_id} className="absolute inset-x-0 flex items-start justify-between gap-1 border-y border-line px-2 py-1 text-xs text-ink-2" style={{ ...STRIPES, top: (from - dayStart) * PX_PER_MIN, height: (to - from) * PX_PER_MIN }}>
                        <span className="truncate"><b className="text-ink">Not available</b> {x.start_time ? `${x.start_time}–${x.end_time}` : "all day"}{x.reason ? ` · ${x.reason}` : ""}</span>
                        {canBook && <button type="button" aria-label={`Remove block for ${x.room_name}`} onClick={() => removeBlock(x)} className="rounded p-0.5 text-muted hover:bg-hover hover:text-ink"><X size={14} /></button>}
                      </div>
                    );
                  })}
                  {appts.filter(a => a.room_id === c.id).map(a => {
                    const top = (toMin(a.start_time) - dayStart) * PX_PER_MIN;
                    const h = Math.max((apptEnd(a) - toMin(a.start_time)) * PX_PER_MIN, 34);
                    const gone = ["CANCELLED", "NO_SHOW"].includes(a.status);
                    return (
                      <button key={a.appointment_id} type="button" onClick={() => openAppointment(a)} title={`Appointment: ${a.patient_name} (${a.uhid})`}
                        className={`absolute inset-x-1 overflow-hidden rounded-lg border px-2 py-1 text-left text-xs shadow-xs ${APPT_TONE} ${gone ? "line-through opacity-60" : ""}`} style={{ top, height: h }}>
                        <div className="font-semibold">{a.start_time}–{a.end_time} · {a.patient_name}</div>
                        <div className="truncate text-ink-2">{["Appointment", a.type ? a.type.toLowerCase() : null, a.provider_name].filter(Boolean).join(" · ")}</div>
                      </button>
                    );
                  })}
                  {timed.filter(s => (s.room_id ?? NO_ROOM) === c.id).map(s => {
                    const top = (toMin(s.start_time!) - dayStart) * PX_PER_MIN;
                    const h = Math.max((toMin(s.end_time!) - toMin(s.start_time!)) * PX_PER_MIN, 34);
                    return (
                      <button key={s.id} type="button" onClick={() => openSession(s)} title={`${s.patient_name} (${s.uhid})`}
                        className={`absolute inset-x-1 overflow-hidden rounded-lg border px-2 py-1 text-left text-xs shadow-xs ${blockTone[s.status] ?? blockTone.PLANNED}`} style={{ top, height: h }}>
                        <div className="font-semibold">{s.start_time}–{s.end_time} · {s.patient_name}</div>
                        <div className="truncate text-ink-2">{[s.treatment_name, s.therapist_name].filter(Boolean).join(" · ") || s.uhid}</div>
                        {s.programme_name && <div className="truncate text-muted">{s.programme_name}</div>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        {untimed.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 text-sm font-semibold text-ink">Without a time</div>
            <ul className="m-0 list-none divide-y divide-line p-0 text-sm">
              {untimed.map(s => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
                  <button type="button" className="font-medium text-ink hover:underline" onClick={() => openSession(s)}>{s.patient_name}</button>
                  <span className="text-muted">{s.uhid}</span>
                  {s.treatment_name && <Pill tone="sky">{s.treatment_name}</Pill>}
                  {s.room_name && <span className="text-ink-2">· {s.room_name}</span>}
                  <Pill tone={statusTone(s.status)}>{s.status}</Pill>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {canBook && (
        <div ref={formRef}>
          <Card title={patient ? `Book a session for ${patient.name} on ${date ? fmtDate(date) : ""}` : "Book a session"}>
            {!patient ? <ChoosePatient compact title="Choose the patient to book" hint="Find the patient here; then click a free slot above or fill in this form to book them." /> : <>
              {prescribed.length > 0 && (
                <Field label="Prescribed treatment (optional)">
                  <Select aria-label="Prescribed treatment" value={b.prescriptionTreatmentId} onChange={e => setB(s => ({ ...s, prescriptionTreatmentId: e.target.value }))}>
                    <option value="">Not linked to a prescription</option>
                    {prescribed.map((t, i) => <option key={t.row_id ?? i} value={t.row_id}>{t.treatment_name}{t.frequency ? ` · ${t.frequency}` : ""} ({t.rx})</option>)}
                  </Select>
                </Field>
              )}
              <Grid cols={4}>
                <TextField label="Start time" type="time" value={b.startTime} onChange={v => setB(s => ({ ...s, startTime: v }))} />
                <TextField label="End time" type="time" value={b.endTime} onChange={v => setB(s => ({ ...s, endTime: v }))} />
                <Field label="Treatment room">
                  <Select aria-label="Treatment room" value={b.roomId} onChange={e => setB(s => ({ ...s, roomId: e.target.value }))}>
                    <option value="">No room</option>
                    {(rooms ?? []).map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
                  </Select>
                </Field>
                <Field label="Therapist">
                  <Select aria-label="Therapist" value={b.therapistId} onChange={e => setB(s => ({ ...s, therapistId: e.target.value }))}>
                    <option value="">Not chosen</option>
                    {(therapists ?? []).map(t => <option key={t.user_id} value={t.user_id}>{t.display_name}</option>)}
                  </Select>
                </Field>
              </Grid>
              <Button variant="primary" onClick={book}>Book session</Button>
            </>}
          </Card>
        </div>
      )}
      {canBook && <BlockCard date={date} rooms={rooms ?? []} therapists={therapists ?? []} onDone={() => { reloadBlocks(); }} />}
    </>
  );
}

/** Marks a room (maintenance, cleaning) or a therapist (leave, training) as not available, for one or more days. */
function BlockCard({ date, rooms, therapists, onDone }: { date: string; rooms: TreatmentRoom[]; therapists: StaffMember[]; onDone: () => void }) {
  const toast = useToast();
  const blank = { who: "", dateFrom: "", dateTo: "", allDay: false, startTime: "", endTime: "", reason: "" };
  const [f, setF] = useState(blank);
  const [affected, setAffected] = useState<{ id: string; patient_name: string; session_date: string; start_time: string; end_time: string; appointment?: boolean }[] | null>(null);
  const from = f.dateFrom || date;

  async function save() {
    if (!f.who) return toast("Choose a room or a therapist");
    if (!f.allDay && (!f.startTime || !f.endTime)) return toast("Give a start and end time, or tick All day");
    if (!f.allDay && f.endTime <= f.startTime) return toast("The end time must be after the start time");
    const [kind, id] = f.who.split(":");
    try {
      const r = await api<{ created: number; affected: NonNullable<typeof affected> }>("/api/resource-blocks", {
        body: { [kind === "room" ? "roomId" : "userId"]: id, dateFrom: from, dateTo: f.dateTo || from, startTime: f.allDay ? null : f.startTime, endTime: f.allDay ? null : f.endTime, reason: f.reason },
      });
      toast(r.created === 1 ? "Marked as not available" : `Marked as not available on ${r.created} days`);
      setAffected(r.affected);
      setF(s => ({ ...blank, who: s.who }));
      onDone();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <Card title="Block a room or therapist">
      <p className="-mt-1 mb-3 text-sm text-muted">For maintenance, cleaning, leave or training: nothing can be booked in that room or with that therapist then.</p>
      <Grid cols={4}>
        <Field label="Room or therapist">
          <Select aria-label="Room or therapist" value={f.who} onChange={e => setF(s => ({ ...s, who: e.target.value }))}>
            <option value="">Choose…</option>
            <optgroup label="Rooms">{rooms.map(r => <option key={r.room_id} value={`room:${r.room_id}`}>{r.name}</option>)}</optgroup>
            <optgroup label="Therapists">{therapists.map(t => <option key={t.user_id} value={`user:${t.user_id}`}>{t.display_name}</option>)}</optgroup>
          </Select>
        </Field>
        <TextField label="From" type="date" value={from} onChange={v => setF(s => ({ ...s, dateFrom: v }))} />
        <TextField label="To (for several days)" type="date" min={from} value={f.dateTo} onChange={v => setF(s => ({ ...s, dateTo: v }))} />
        <TextField label="Reason" value={f.reason} onChange={v => setF(s => ({ ...s, reason: v }))} placeholder="e.g. Maintenance, Leave" maxLength={200} />
      </Grid>
      <div className="flex flex-wrap items-end gap-4">
        <label className="my-2 flex cursor-pointer items-center gap-2 pb-2.5 text-sm text-ink-2"><input type="checkbox" checked={f.allDay} onChange={e => setF(s => ({ ...s, allDay: e.target.checked }))} className="h-4 w-4 accent-[var(--color-brand)]" /> All day</label>
        {!f.allDay && <>
          <div className="w-40"><TextField label="Start time" type="time" value={f.startTime} onChange={v => setF(s => ({ ...s, startTime: v }))} /></div>
          <div className="w-40"><TextField label="End time" type="time" value={f.endTime} onChange={v => setF(s => ({ ...s, endTime: v }))} /></div>
        </>}
        <div className="my-2"><Button variant="primary" onClick={save}>Block</Button></div>
      </div>
      {affected && affected.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-ink">
          <b>Already booked in that time</b> (not moved; rebook or cancel them):
          <ul className="m-0 mt-1 list-disc pl-5">{affected.map(a => <li key={a.id}>{fmtDate(a.session_date)} {a.start_time}–{a.end_time} · {a.patient_name}{a.appointment ? " (appointment)" : ""}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}
