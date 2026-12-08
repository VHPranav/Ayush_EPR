"use client";
// Clinic calendar: month, week and day views of the location's appointments plus staff time that is not a patient
// visit (meetings and lunch). In week and day views an appointment can be dragged to another time or day (or, in the day
// view, another doctor's column) and its bottom edge dragged to make it longer or shorter. Bookings can repeat every day
// or every weekday; an appointment booked by mistake can be deleted (alone or with the rest of its series).
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MessageSquareText, Plus, Repeat, Stethoscope, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { patientHome } from "@/lib/permissions";
import { useToast } from "@/lib/toast";
import type { CalAppt, CalendarBlock, PatientSummary } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { Button, Field, Input, Modal, Pill, Select } from "./ui";

const START_H = 7, END_H = 20;
// Hour height is sized so the whole day fits the screen without scrolling; kept within these bounds
// (84px lets a 30-minute appointment show two lines; below 24px half-hour slots get too small to click).
const MIN_HOUR_H = 24, MAX_HOUR_H = 84, GRID_HEAD_H = 52, BOTTOM_GAP = 2;
/** Patient visit types offered when booking; MEETING and LUNCH are staff time, not patient visits. */
export const VISIT_TYPES = ["NEW EXAM", "FOLLOW-UP", "TREATMENT", "CONSULTATION"];
const BLOCK_TYPES = ["MEETING", "LUNCH"] as const;
const TYPES = [...VISIT_TYPES, ...BLOCK_TYPES];
const LENGTHS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
const SNAP = 15; // minutes: dragging moves and resizes in quarter hours
const TYPE_STYLE: Record<string, string> = {
  "NEW EXAM": "border-[#b0305c] bg-[#fde8f0] text-[#8a2348]",
  "FOLLOW-UP": "border-[#23659c] bg-[#e2f0fd] text-[#174b78]",
  TREATMENT: "border-[#566b0f] bg-[#eef5d3] text-[#3f500b]",
  CONSULTATION: "border-good bg-good-soft text-good",
  MEETING: "border-[#5a49c2] bg-[#ece9fb] text-[#43379a]",
  LUNCH: "border-warn bg-warn-soft text-warn",
  // Types used before (still shown on older bookings).
  THERAPY: "border-[#566b0f] bg-[#eef5d3] text-[#3f500b]",
  REVIEW: "border-[#5a49c2] bg-[#ece9fb] text-[#43379a]",
};
const styleOf = (type: string | null) => TYPE_STYLE[(type ?? "").toUpperCase()] ?? "border-line-strong bg-hover text-ink-2";

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d: Date) => addDays(dayStart(d), -((d.getDay() + 6) % 7)); // Monday
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const titleCase = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
const typeLabel = (t: string | null) => (t ? titleCase(t) : "");
/** Status as reception says it (CHECKED_IN is the waiting room). */
const STATUS_LABEL: Record<string, string> = { SCHEDULED: "Scheduled", CHECKED_IN: "Waiting", IN_CONSULTATION: "In consultation", COMPLETED: "Completed", CANCELLED: "Cancelled", NO_SHOW: "No-show" };
const statusLabel = (s: string) => STATUS_LABEL[s] ?? titleCase(s.replace("_", " "));
const statusTone = (s: string): "green" | "gray" | "sky" | "red" | "amber" => (s === "SCHEDULED" ? "green" : s === "COMPLETED" ? "gray" : s === "IN_CONSULTATION" ? "sky" : s === "NO_SHOW" || s === "CANCELLED" ? "red" : "amber");
const endOf = (a: CalAppt) => new Date(new Date(a.appointment_at).getTime() + a.duration_minutes * 60_000);
/** Faded and struck through: cancelled, or the patient did not come. */
const markStyle = (a: CalAppt) => (a.status === "CANCELLED" ? "opacity-40 line-through" : a.status === "NO_SHOW" ? "opacity-60 line-through decoration-danger decoration-2" : a.status === "COMPLETED" ? "opacity-70" : "");
const blockName = (b: CalendarBlock) => b.title || (b.kind === "LUNCH" ? "Lunch" : "Meeting");

/** A meeting or lunch drawn like an appointment, so one layout handles both. */
function blockItem(b: CalendarBlock): CalAppt {
  return { appointment_id: `block:${b.block_id}`, patient_id: "", appointment_at: b.starts_at, duration_minutes: b.duration_minutes, type: b.kind, reason: b.note,
    status: "SCHEDULED", provider_user: b.provider_user, provider_name: b.provider_user ? b.provider_name : "Whole clinic", name: blockName(b), uhid: "", series_id: b.series_id, block: b };
}
/** Can be dragged and edited: future-or-today scheduled appointments made in the EPR, and any block. */
const movable = (a: CalAppt) => !!a.block || a.status === "SCHEDULED";

/** The extra start times of a repeated booking, at the same clock time: every day, or Monday to Friday. */
function repeatTimes(date: string, time: string, every: string, count: number): string[] {
  if (!every || count < 2 || !date || !time) return [];
  const [y, m, d] = date.split("-").map(Number), [hh, mm] = time.split(":").map(Number);
  const out: string[] = [];
  for (let i = 1; out.length < count - 1 && i < 400; i++) {
    const t = new Date(y, m - 1, d + i, hh, mm);
    if (every === "WEEKDAY" && (t.getDay() === 0 || t.getDay() === 6)) continue;
    out.push(t.toISOString());
  }
  return out;
}

type View = "day" | "week" | "month";
type Col = { key: string; label: string; provider: string; date: Date; items: CalAppt[] };
type Drag = { a: CalAppt; mode: "move" | "resize"; x: number; y: number; dy: number; col: string; startCol: string; moved: boolean };

/** Places overlapping appointments side by side inside one column. */
function layout(items: CalAppt[]) {
  const sorted = [...items].sort((a, b) => +new Date(a.appointment_at) - +new Date(b.appointment_at));
  type Placed = { a: CalAppt; lane: number; lanes: number; cluster: number };
  const out: Placed[] = [];
  let cluster: Placed[] = [], laneEnds: number[] = [], clusterEnd = 0, clusterId = 0;
  const close = () => { for (const c of cluster) c.lanes = laneEnds.length; out.push(...cluster); cluster = []; laneEnds = []; clusterId++; };
  for (const a of sorted) {
    const s = +new Date(a.appointment_at), e = +endOf(a);
    if (cluster.length && s >= clusterEnd) close();
    let lane = laneEnds.findIndex(le => le <= s);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(e); } else laneEnds[lane] = e;
    clusterEnd = Math.max(clusterEnd, e);
    cluster.push({ a, lane, lanes: 1, cluster: clusterId });
  }
  close();
  return out;
}

/** Splits a column's layout into what is drawn (at most `cap` side-by-side) and, per crowded time block, the full list behind a "+N" button. */
function visibleLayout(items: CalAppt[], cap: number) {
  const placed = layout(items);
  const groups = new Map<number, typeof placed>();
  for (const p of placed) groups.set(p.cluster, [...(groups.get(p.cluster) ?? []), p]);
  // A time block that fits `cap` side by side is drawn as is. A more crowded one shows only its first appointment at full
  // width (readable) plus a "+N" button for the rest, instead of many slivers.
  const drawn: typeof placed = [];
  const more: { all: CalAppt[]; hidden: number; top: number }[] = [];
  for (const g of groups.values()) {
    const crowded = g[0].lanes > cap;
    const shown = crowded ? g.filter(p => p.lane === 0) : g;
    drawn.push(...shown.map(p => ({ ...p, lanes: crowded ? 1 : p.lanes })));
    if (crowded) more.push({ all: g.map(p => p.a), hidden: g.length - shown.length, top: Math.min(...g.map(p => +new Date(p.a.appointment_at))) });
  }
  return { drawn, more };
}

/** Calls the API and, when the server reports a double-booking, asks before repeating the call with confirmClash. */
async function withClashCheck<T>(send: (confirmClash: boolean) => Promise<T>): Promise<T | undefined> {
  try {
    return await send(false);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && /anyway\?$/.test(e.message) && window.confirm(e.message)) return send(true);
    if (e instanceof ApiError && e.status === 409 && /anyway\?$/.test(e.message)) return undefined;
    throw e;
  }
}

/** Moves or resizes an appointment or block on the server (with the double-booking question). True when saved. */
async function saveTimes(a: CalAppt, start: Date, minutes: number, provider: string | null): Promise<boolean> {
  const body = a.block
    ? { startsAt: start.toISOString(), durationMinutes: minutes, providerUser: provider }
    : { appointmentAt: start.toISOString(), durationMinutes: minutes, providerUser: provider };
  const url = a.block ? `/api/calendar-blocks/${a.block.block_id}` : `/api/appointments/${a.appointment_id}`;
  const r = await withClashCheck(c => api(url, { method: "PUT", body: { ...body, confirmClash: c } }));
  return r !== undefined;
}

export function AppointmentCalendar() {
  const { can, user } = useAuth();
  const toast = useToast();
  const canWrite = can("appointments.write");
  // Month first: the calendar opens as a grid of day boxes; Week and Day show the hours.
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(() => new Date(0));
  const [now, setNow] = useState<Date | null>(null);
  const [doctor, setDoctor] = useState("");
  const [selected, setSelected] = useState<CalAppt | null>(null);
  const [crowd, setCrowd] = useState<CalAppt[] | null>(null);
  const [slot, setSlot] = useState<{ date: string; time: string; provider: string } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  // Height the grid can take so its scrolling container (the page's main area) needs no scrolling:
  // the container's visible height minus everything above the grid and everything below it (paddings, card edge).
  const gridRef = useRef<HTMLDivElement>(null);
  const [fitH, setFitH] = useState(0);
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    let sp: HTMLElement = document.documentElement;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) { sp = p; break; }
    }
    const measure = () => {
      const g = el.getBoundingClientRect(), s = sp === document.documentElement ? { top: 0 } : sp.getBoundingClientRect();
      const above = g.top - s.top + sp.scrollTop;
      // Space under the grid, read from layout (scrollHeight stops reporting it once content fits). A bottom margin that
      // sits flush with its parent's edge (like the card's) collapses outward, so the parent's box doesn't include it.
      let below = 0, n: HTMLElement = el;
      for (; n.parentElement && n.parentElement !== sp; n = n.parentElement) {
        const gap = n.parentElement.getBoundingClientRect().bottom - n.getBoundingClientRect().bottom;
        below += gap + (gap < 1 ? parseFloat(getComputedStyle(n).marginBottom) : 0);
      }
      below += parseFloat(getComputedStyle(n).marginBottom) + parseFloat(getComputedStyle(sp).paddingBottom);
      // A horizontal scrollbar (week view on narrower screens) takes height from the grid too.
      const scrollbar = el.offsetHeight - el.clientHeight;
      setFitH(Math.floor(sp.clientHeight - above - below - scrollbar - BOTTOM_GAP));
    };
    measure();
    // Re-measure when the scrolling area itself resizes (window resize, a bar appearing above it) or when anything
    // beside the grid changes height (e.g. the title and doctor list arriving).
    const ro = new ResizeObserver(measure);
    ro.observe(sp);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [view]);
  const hourH = fitH ? Math.min(MAX_HOUR_H, Math.max(MIN_HOUR_H, (fitH - GRID_HEAD_H) / (END_H - START_H))) : MAX_HOUR_H;
  const monthRowH = fitH ? Math.max(104, (fitH - 38) / 6) : 120;

  // Wall-clock time can't be read during prerender: "today" is set once mounted. Doctors start on their own day.
  useEffect(() => {
    const t = setTimeout(() => setNow(new Date()), 0);
    return () => clearTimeout(t);
  }, []);
  const today = now ?? new Date(0);
  const cur = anchor.getTime() === 0 ? today : anchor;

  const range = useMemo(() => {
    if (view === "day") { const s = dayStart(cur); return [s, addDays(s, 1)] as const; }
    if (view === "week") { const s = weekStart(cur); return [s, addDays(s, 7)] as const; }
    const first = new Date(cur.getFullYear(), cur.getMonth(), 1); const s = weekStart(first); return [s, addDays(s, 42)] as const;
  }, [view, cur]);

  const ready = now !== null;
  const span = `from=${encodeURIComponent(range[0].toISOString())}&to=${encodeURIComponent(range[1].toISOString())}`;
  const { data, error, reload } = useFetch<CalAppt[]>(ready ? `/api/appointments?${span}` : null);
  const { data: blocks, reload: reloadBlocks } = useFetch<CalendarBlock[]>(ready ? `/api/calendar-blocks?${span}` : null);
  const reloadAll = () => { reload(); reloadBlocks(); };
  const { data: providers } = useFetch<{ user_id: string; display_name: string; kind?: "DOCTOR" | "THERAPIST" }[]>(canWrite ? "/api/providers" : null);
  const docs = useMemo(() => {
    const m = new Map<string, string>();
    providers?.forEach(p => m.set(p.user_id, p.kind === "THERAPIST" ? `${p.display_name} · therapist` : p.display_name));
    data?.forEach(a => { if (a.provider_user && !m.has(a.provider_user)) m.set(a.provider_user, a.provider_name ?? "Doctor"); });
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [providers, data]);

  // A signed-in doctor sees their own appointments first: preselect them once the list of doctors is known.
  const [didPreselect, setDidPreselect] = useState(false);
  useEffect(() => {
    if (didPreselect || !user || !docs.length) return;
    const t = setTimeout(() => { if (docs.some(d => d.id === user.id)) setDoctor(user.id); setDidPreselect(true); }, 0);
    return () => clearTimeout(t);
  }, [didPreselect, user, docs]);

  const items = useMemo(() => [...(data ?? []), ...(blocks ?? []).map(blockItem)], [data, blocks]);
  // A whole-clinic meeting or lunch (no one set) belongs to everybody: it shows whoever is selected.
  const clinicWide = (a: CalAppt) => !!a.block && !a.provider_user;
  const shown = items.filter(a => !doctor || a.provider_user === doctor || clinicWide(a));
  const move = (dir: -1 | 1) => setAnchor(view === "month" ? new Date(cur.getFullYear(), cur.getMonth() + dir, 1) : addDays(cur, dir * (view === "week" ? 7 : 1)));
  const title = view === "day" ? cur.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "week" ? `${range[0].toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${addDays(range[1], -1).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
    : cur.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  function book(date: Date, minutes: number, provider: string) {
    if (!canWrite) return;
    const start = new Date(date); start.setHours(START_H, 0, 0, 0); start.setMinutes(minutes);
    if (now && start.getTime() < now.getTime() - 5 * 60_000) return; // the server re-checks
    setSlot({ date: ymd(start), time: hhmm(start), provider });
  }

  const days = view === "day" ? [dayStart(cur)] : Array.from({ length: 7 }, (_, i) => addDays(range[0], i));
  // Day view: one column per doctor (plus anyone unassigned); week view: one column per day.
  const dayCols = view === "day"
    ? [...(doctor ? docs.filter(d => d.id === doctor) : docs).map(d => ({ key: d.id, label: d.name, provider: d.id })), ...(shown.some(a => !a.provider_user && !a.block) ? [{ key: "none", label: "No doctor set", provider: "" }] : [])]
    : [];
  const columns: Col[] = view === "day"
    ? (dayCols.length ? dayCols : [{ key: "none", label: "Appointments", provider: "" }]).map(c => ({ ...c, date: days[0], items: shown.filter(a => sameDay(new Date(a.appointment_at), days[0]) && (clinicWide(a) || (c.key === "none" ? !a.provider_user : a.provider_user === c.provider))) }))
    : days.map(d => ({ key: ymd(d), label: d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }), provider: doctor, date: d, items: shown.filter(a => sameDay(new Date(a.appointment_at), d)) }));

  // ── Drag to move / resize (week and day views) ──
  const snapMin = (dy: number) => Math.round(((dy / hourH) * 60) / SNAP) * SNAP;
  /** Where a drag would put the item: new start, length and (day view) doctor column. */
  function dropOf(d: Drag) {
    const start = new Date(d.a.appointment_at);
    let minutes = d.a.duration_minutes;
    const col = columns.find(c => c.key === d.col) ?? columns.find(c => c.key === d.startCol);
    if (d.mode === "resize") minutes = Math.max(SNAP, Math.min(480, d.a.duration_minutes + snapMin(d.dy)));
    else {
      start.setMinutes(start.getMinutes() + snapMin(d.dy));
      if (view === "week" && col) start.setFullYear(col.date.getFullYear(), col.date.getMonth(), col.date.getDate());
    }
    // Moving into another doctor's column hands it to them; whole-clinic blocks stay whole-clinic.
    const provider = view === "day" && d.mode === "move" && col && !clinicWide(d.a) && d.col !== d.startCol ? (col.key === "none" ? null : col.provider) : d.a.provider_user;
    return { start, minutes, provider, col: d.mode === "move" ? col?.key ?? d.startCol : d.startCol };
  }

  // The listeners go on the window as soon as the pointer goes down, so a quick drag is never missed; they read the
  // latest position from dragRef and remove themselves when the pointer comes up.
  function startDrag(e: ReactPointerEvent, a: CalAppt, mode: Drag["mode"], col: string) {
    if (!canWrite || !movable(a) || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const d: Drag = { a, mode, x: e.clientX, y: e.clientY, dy: 0, col, startCol: col, moved: false };
    dragRef.current = d;
    setDrag(d);
    const onMove = (e: PointerEvent) => {
      const cur0 = dragRef.current;
      if (!cur0) return;
      const under = document.elementsFromPoint(e.clientX, e.clientY).find(el => (el as HTMLElement).dataset?.calCol) as HTMLElement | undefined;
      const next = { ...cur0, dy: e.clientY - cur0.y, col: under?.dataset.calCol ?? cur0.col, moved: cur0.moved || Math.abs(e.clientY - cur0.y) > 4 || Math.abs(e.clientX - cur0.x) > 4 };
      dragRef.current = next;
      setDrag(next);
    };
    const onCancel = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); dragRef.current = null; setDrag(null); };
    const onUp = async () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointercancel", onCancel);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      if (!d.moved) { setSelected(d.a); return; } // a click, not a drag
      const { start, minutes, provider } = dropOf(d);
      if (start.getTime() === new Date(d.a.appointment_at).getTime() && minutes === d.a.duration_minutes && provider === d.a.provider_user) return;
      if (start.getTime() < Date.now() - 5 * 60_000) { toast("It cannot be moved into the past"); return; }
      try {
        if (await saveTimes(d.a, start, minutes, provider)) {
          toast(d.mode === "resize" ? `Now ${minutes} min` : `Moved to ${start.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} ${hhmm(start)}`);
          reloadAll();
        }
      } catch (e) {
        toast(errMsg(e));
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    window.addEventListener("pointercancel", onCancel, { once: true });
  }

  const legend = TYPES;
  return (
    <div className={drag?.moved ? "cursor-grabbing select-none" : undefined}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => setAnchor(new Date())}>Today</Button>
        <Button aria-label="Previous" onClick={() => move(-1)}><ChevronLeft size={16} /></Button>
        <Button aria-label="Next" onClick={() => move(1)}><ChevronRight size={16} /></Button>
        <h2 className="m-0 mx-2 text-lg font-semibold text-ink">{ready ? title : "…"}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label="View" className="flex gap-1 rounded-xl bg-hover p-1">
            {(["day", "week", "month"] as View[]).map(v => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize ${view === v ? "bg-white text-ink shadow-xs" : "text-ink-2 hover:text-ink"}`}>{v}</button>
            ))}
          </div>
          {docs.length > 0 && (
            <Select aria-label="Doctor" className="!w-auto" value={doctor} onChange={e => setDoctor(e.target.value)}>
              <option value="">All doctors and therapists</option>
              {docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        {legend.map(t => <span key={t} className={`rounded-md border-l-4 px-2 py-0.5 ${styleOf(t)}`}>{typeLabel(t)}</span>)}
        <span className="rounded-md px-2 py-0.5 text-ink-2 line-through decoration-danger decoration-2">No-show</span>
        {canWrite && <span className="text-muted">{view === "month" ? "Click + on a day to book, or the date to see its hours." : "Click an empty slot to book. Drag an appointment to move it; drag its bottom edge to change the length."}</span>}
      </div>
      {error ? <p className="text-sm text-danger">Could not load appointments: {error}</p> : null}

      {view === "month" ? (
        <div ref={gridRef} className="overflow-hidden rounded-xl border border-line-strong bg-white text-sm">
          <div className="grid grid-cols-7 border-b border-line-strong bg-subtle">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => <div key={d} className={`px-3 py-2.5 text-xs font-semibold uppercase tracking-wide ${i > 4 ? "text-muted" : "text-ink-2"}`}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }, (_, i) => addDays(range[0], i)).map((d, i) => {
              const dayItems = shown.filter(a => sameDay(new Date(a.appointment_at), d) && a.status !== "CANCELLED").sort((x, y) => +new Date(x.appointment_at) - +new Date(y.appointment_at));
              const inMonth = d.getMonth() === cur.getMonth();
              const isToday = ready && sameDay(d, today);
              const past = ready && d < dayStart(today);
              const weekend = i % 7 > 4;
              // As many appointment lines as the box has room for; the rest behind "+N more".
              const fits = Math.max(1, Math.floor((monthRowH - 40) / 22));
              const visible = dayItems.length > fits ? dayItems.slice(0, fits - 1) : dayItems;
              const patients = dayItems.filter(a => !a.block).length;
              return (
                <div
                  key={ymd(d)}
                  style={{ height: monthRowH }}
                  className={`group relative flex flex-col overflow-hidden border-line ${i % 7 ? "border-l" : ""} ${i >= 7 ? "border-t" : ""} ${!inMonth ? "bg-subtle/70" : weekend ? "bg-panel" : "bg-white"} ${isToday ? "ring-2 ring-inset ring-brand" : ""}`}
                >
                  <div className="flex items-center justify-between px-2 pt-1.5">
                    <button type="button" title="Open this day" onClick={() => { setAnchor(d); setView("day"); }}
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm font-semibold hover:bg-hover ${isToday ? "bg-brand text-white hover:bg-brand-hover" : inMonth ? "text-ink" : "text-muted"}`}>
                      {d.getDate()}
                    </button>
                    <span className="flex items-center gap-1">
                      {patients > 0 && <span className="rounded-full bg-brand-soft px-1.5 text-[11px] font-semibold text-brand">{patients}</span>}
                      {canWrite && !past && (
                        <button type="button" title="Book on this day" aria-label={`Book on ${d.toLocaleDateString()}`} onClick={() => book(d, isToday ? Math.max((9 - START_H) * 60, Math.ceil(((today.getHours() - START_H) * 60 + today.getMinutes() + 1) / 30) * 30) : (9 - START_H) * 60, doctor)}
                          className="rounded-md p-0.5 text-muted opacity-0 hover:bg-hover hover:text-brand focus:opacity-100 group-hover:opacity-100">
                          <Plus size={15} />
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 space-y-0.5 px-1.5 pb-1.5 pt-1">
                    {visible.map(a => (
                      <button key={a.appointment_id} type="button" onClick={() => setSelected(a)} title={`${hhmm(new Date(a.appointment_at))} ${a.name}${a.provider_name ? ` · ${a.provider_name}` : ""}${a.status === "NO_SHOW" ? " · no-show" : ""}`}
                        className={`block w-full truncate rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-tight ${styleOf(a.type)} ${markStyle(a)}`}>
                        <b>{hhmm(new Date(a.appointment_at))}</b> {a.name}
                      </button>
                    ))}
                    {dayItems.length > visible.length && (
                      <button type="button" onClick={() => setCrowd(dayItems)} className="px-1.5 text-xs font-semibold text-ink-2 hover:text-brand">+{dayItems.length - visible.length} more</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div ref={gridRef} className="overflow-x-auto rounded-xl border border-line-strong bg-white">
          <div style={{ minWidth: 56 + columns.length * (view === "day" ? 200 : 110) }}>
            <div className="flex border-b border-line-strong bg-subtle" style={{ height: GRID_HEAD_H }}>
              <div className="w-14 shrink-0" />
              {columns.map(c => {
                const isToday = ready && sameDay(c.date, today);
                const count = c.items.filter(a => a.status !== "CANCELLED" && !a.block).length;
                return view === "week" ? (
                  <button key={c.key} type="button" title="Open this day" onClick={() => { setAnchor(c.date); setView("day"); }}
                    className={`flex flex-1 items-center justify-center gap-2 border-l border-line-strong hover:bg-hover ${isToday ? "bg-brand-soft" : ""}`}>
                    <span className={`text-xs font-semibold uppercase tracking-wide ${isToday ? "text-brand" : "text-muted"}`}>{ready ? c.date.toLocaleDateString(undefined, { weekday: "short" }) : " "}</span>
                    <span className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-base font-semibold ${isToday ? "bg-brand text-white" : "text-ink"}`}>{ready ? c.date.getDate() : ""}</span>
                    {count > 0 && <span className="rounded-full bg-white px-1.5 text-[11px] font-semibold text-brand shadow-xs">{count}</span>}
                  </button>
                ) : (
                  <div key={c.key} className="flex flex-1 items-center justify-center gap-2 border-l border-line-strong px-2">
                    <span className="truncate text-sm font-semibold text-ink">{ready ? c.label : " "}</span>
                    {count > 0 && <span className="rounded-full bg-brand-soft px-1.5 text-[11px] font-semibold text-brand">{count}</span>}
                  </div>
                );
              })}
            </div>
            <div className="flex">
              <div className="w-14 shrink-0">
                {Array.from({ length: END_H - START_H }, (_, i) => <div key={i} style={{ height: hourH }} className={`pr-2 pt-1 text-right text-[11px] font-medium text-muted ${i ? "border-t border-line-strong" : ""}`}>{String(START_H + i).padStart(2, "0")}:00</div>)}
              </div>
              {columns.map(c => (
                <div key={c.key} data-cal-col={c.key} style={{ height: (END_H - START_H) * hourH }}
                  className={`relative flex-1 border-l border-line-strong ${view === "week" && ready && sameDay(c.date, today) ? "bg-brand-soft/30" : view === "week" && c.date.getDay() % 6 === 0 ? "bg-panel" : ""}`}>
                  {/* Half-hour boxes: a solid line on the hour, a dashed one on the half hour. A free future one books on click. */}
                  {Array.from({ length: (END_H - START_H) * 2 }, (_, i) => {
                    const at = new Date(c.date); at.setHours(START_H, i * 30, 0, 0);
                    const past = !ready || at.getTime() + 30 * 60_000 <= today.getTime();
                    const cls = `absolute left-0 right-0 ${i ? (i % 2 ? "border-t border-dashed border-line" : "border-t border-line-strong") : ""}`;
                    return canWrite && !past ? (
                      <button key={i} type="button" aria-label={`Book ${at.toLocaleDateString()} ${hhmm(at)}`} title={`Book ${hhmm(at)}`} onClick={() => book(c.date, i * 30, c.provider)}
                        style={{ top: (i * hourH) / 2, height: hourH / 2 }} className={`${cls} hover:bg-brand-soft/70`} />
                    ) : (
                      <div key={i} style={{ top: (i * hourH) / 2, height: hourH / 2 }} className={`${cls} ${past ? "bg-subtle/50" : ""}`} />
                    );
                  })}
                  {ready && sameDay(c.date, today) && today.getHours() >= START_H && today.getHours() < END_H && (
                    <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-danger" style={{ top: ((today.getHours() * 60 + today.getMinutes() - START_H * 60) / 60) * hourH }} />
                  )}
                  {(() => {
                    const { drawn, more } = visibleLayout(c.items, view === "week" ? 1 : 2);
                    const yOf = (t: number) => { const d = new Date(t); return ((d.getHours() * 60 + d.getMinutes() - START_H * 60) / 60) * hourH; };
                    const ghost = drag?.moved ? dropOf(drag) : null;
                    return (
                      <>
                        {drawn.map(({ a, lane, lanes }) => {
                          const s = new Date(a.appointment_at);
                          const top = yOf(+s);
                          if (top < -hourH || top > (END_H - START_H) * hourH) return null;
                          const h = Math.max((a.duration_minutes / 60) * hourH - 2, 24);
                          // The type unless the name already says it (a block called "Lunch").
                          const kind = typeLabel(a.type).toLowerCase();
                          const sub = [a.name.toLowerCase() === kind ? null : kind, view === "week" || a.block ? a.provider_name : null, a.status === "NO_SHOW" ? "no-show" : null].filter(Boolean).join(" · ");
                          const dragging = drag?.moved && drag.a.appointment_id === a.appointment_id;
                          const canDrag = canWrite && movable(a);
                          return (
                            <div key={a.appointment_id} role="button" tabIndex={0} title={`${hhmm(s)} ${a.name}${a.provider_name ? ` · ${a.provider_name}` : ""}${canDrag ? " · drag to move" : ""}`}
                              onPointerDown={e => (canDrag ? startDrag(e, a, "move", c.key) : undefined)}
                              onClick={e => { e.stopPropagation(); if (!canDrag) setSelected(a); }}
                              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(a); } }}
                              style={{ top: Math.max(top, 0), height: h, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - ${more.length ? 30 : 4}px)`, touchAction: canDrag ? "none" : undefined }}
                              className={`absolute z-5 flex flex-col justify-center overflow-hidden rounded-md border-l-4 px-1.5 text-left text-xs leading-tight shadow-xs ${canDrag ? "cursor-grab" : "cursor-pointer"} ${a.block ? "border-dashed" : ""} ${styleOf(a.type)} ${markStyle(a)} ${dragging ? "opacity-30" : ""}`}>
                              {h >= 38 ? (
                                <>
                                  <b className="block truncate">{hhmm(s)} {a.name}</b>
                                  {sub && <span className="block truncate opacity-80">{sub}</span>}
                                </>
                              ) : (
                                // Too short for two lines: keep everything on one line rather than clipping the second.
                                <span className="block truncate"><b>{hhmm(s)} {a.name}</b>{sub ? <span className="opacity-80"> · {sub}</span> : null}</span>
                              )}
                              {canDrag && (
                                <span aria-hidden onPointerDown={e => startDrag(e, a, "resize", c.key)}
                                  className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize hover:bg-black/10" />
                              )}
                            </div>
                          );
                        })}
                        {/* Where the dragged appointment will land. */}
                        {ghost && drag && ghost.col === c.key && (() => {
                          const top = yOf(+ghost.start), h = Math.max((ghost.minutes / 60) * hourH - 2, 20);
                          const end = new Date(ghost.start.getTime() + ghost.minutes * 60_000);
                          return (
                            <div className={`pointer-events-none absolute left-0.5 right-0.5 z-20 rounded-md border-2 border-dashed border-brand bg-brand-soft/80 px-1.5 text-xs font-semibold text-brand shadow-pop`} style={{ top: Math.max(top, 0), height: h }}>
                              {hhmm(ghost.start)} – {hhmm(end)} · {ghost.minutes} min
                            </div>
                          );
                        })()}
                        {more.map(g => (
                          <button key={g.top} type="button" aria-label={`${g.hidden} more appointments`} onClick={e => { e.stopPropagation(); setCrowd(g.all); }}
                            style={{ top: Math.max(yOf(g.top), 0) }} className="absolute right-0.5 z-10 rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-xs hover:bg-ink-2">+{g.hidden}</button>
                        ))}
                      </>
                    );
                  })()}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={!!crowd} onClose={() => setCrowd(null)} title={crowd ? (view === "month" ? `${crowd.length} on ${new Date(crowd[0].appointment_at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}` : `${crowd.length} around ${hhmm(new Date(crowd[0].appointment_at))}`) : ""} description="Pick one to see its details.">
        <ul className="m-0 list-none divide-y divide-line p-0">
          {(crowd ?? []).map(a => (
            <li key={a.appointment_id}>
              <button type="button" onClick={() => { setCrowd(null); setSelected(a); }} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-subtle">
                <span className="w-12 shrink-0 text-sm font-semibold text-ink">{hhmm(new Date(a.appointment_at))}</span>
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{a.name}</b><span className="block truncate text-xs text-muted">{[typeLabel(a.type).toLowerCase(), a.provider_name].filter(Boolean).join(" · ")}</span></span>
                {!a.block && <Pill tone={statusTone(a.status)}>{statusLabel(a.status)}</Pill>}
              </button>
            </li>
          ))}
        </ul>
      </Modal>
      <DetailsModal appt={selected} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); reloadAll(); }} docs={docs} />
      <BookingModal slot={slot} onClose={() => setSlot(null)} onSaved={() => { setSlot(null); reloadAll(); }} docs={docs} />
    </div>
  );
}

/** Length options, keeping an unusual current length (e.g. 50 min from the online booking) selectable. */
function LengthSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opts = LENGTHS.includes(Number(value)) || !value ? LENGTHS : [...LENGTHS, Number(value)].sort((a, b) => a - b);
  return <Select value={value} onChange={e => onChange(e.target.value)}>{opts.map(m => <option key={m} value={m}>{m < 60 || m % 60 ? `${m} min` : `${m / 60} h`}{m > 60 && m % 60 ? ` (${Math.floor(m / 60)} h ${m % 60})` : ""}</option>)}</Select>;
}

/** Repeat choice for a new booking: once, every day, or every weekday, a number of times. */
function RepeatFields({ every, count, onChange }: { every: string; count: string; onChange: (every: string, count: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Repeat">
        <Select value={every} onChange={e => onChange(e.target.value, count)}>
          <option value="">Does not repeat</option>
          <option value="DAY">Every day</option>
          <option value="WEEKDAY">Every weekday (Mon–Fri)</option>
        </Select>
      </Field>
      {every && <Field label="How many times (in all)"><Input type="number" min={2} max={60} value={count} onChange={e => onChange(every, e.target.value)} /></Field>}
    </div>
  );
}

function DetailsModal({ appt, onClose, onChanged, docs }: { appt: CalAppt | null; onClose: () => void; onChanged: () => void; docs: { id: string; name: string }[] }) {
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const { open } = usePatient();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [f, setF] = useState({ date: "", time: "", minutes: "30", provider: "", type: "", reason: "", title: "" });
  const block = appt?.block;
  const writer = can("appointments.write");
  const canWrite = writer && !!appt && (!!block || appt.status === "SCHEDULED");
  // Appointments booked online stay (cancel them instead) so the online system is told.
  const canDelete = writer && !!appt && (!!block || (!appt.external_source && ["SCHEDULED", "CANCELLED", "NO_SHOW"].includes(appt.status)));

  useEffect(() => {
    if (!appt) return;
    const s = new Date(appt.appointment_at);
    const t = setTimeout(() => {
      setEditing(false); setDeleting(false);
      setF({ date: ymd(s), time: hhmm(s), minutes: String(appt.duration_minutes), provider: appt.provider_user ?? "", type: appt.type ?? "", reason: appt.reason ?? "", title: appt.block?.title ?? "" });
    }, 0);
    return () => clearTimeout(t);
  }, [appt]);

  async function put(body: Record<string, unknown>, message: string) {
    try {
      const url = block ? `/api/calendar-blocks/${block.block_id}` : `/api/appointments/${appt!.appointment_id}`;
      const r = await withClashCheck(c => api(url, { method: "PUT", body: { ...body, confirmClash: c } }));
      if (r === undefined) return;
      toast(message);
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function remove(following: boolean) {
    try {
      const url = block ? `/api/calendar-blocks/${block.block_id}` : `/api/appointments/${appt!.appointment_id}`;
      const r = await api<{ deleted: number; kept?: number }>(`${url}${following ? "?scope=following" : ""}`, { method: "DELETE" });
      toast(r.deleted > 1 ? `${r.deleted} deleted${r.kept ? ` · ${r.kept} kept (already took place or invoiced)` : ""}` : "Deleted");
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  function saveEdit() {
    if (!f.date || !f.time) return toast("Choose a date and time");
    const when = new Date(`${f.date}T${f.time}`).toISOString();
    if (block) return put({ startsAt: when, durationMinutes: Number(f.minutes), providerUser: f.provider || null, kind: f.type, title: f.title }, "Changes saved");
    put({ appointmentAt: when, durationMinutes: Number(f.minutes), providerUser: f.provider || null, type: f.type || undefined, reason: f.reason }, "Changes saved");
  }

  async function openPatient() {
    try { await open(appt!.patient_id); onClose(); router.push(patientHome(can)); } catch (e) { toast(errMsg(e)); }
  }

  if (!appt) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;
  const s = new Date(appt.appointment_at);
  const kindTypes = block ? [...BLOCK_TYPES] : VISIT_TYPES.includes(appt.type ?? "") || !appt.type ? VISIT_TYPES : [...VISIT_TYPES, appt.type];
  return (
    <Modal open onClose={onClose} title={appt.name} description={block ? (block.provider_user ? `${typeLabel(block.kind)} for ${block.provider_name}` : `${typeLabel(block.kind)} for the whole clinic`) : `Patient number ${appt.uhid}`}
      width="max-w-3xl"
      footer={
        // Cancel and delete on their own at the left; the next steps of the visit on the right, Complete last as the main action.
        <div className="flex w-full flex-wrap items-center gap-2 [&_button]:whitespace-nowrap">
          {!block && canWrite && <Button variant="danger" onClick={() => { if (window.confirm(`Cancel the appointment for ${appt.name}?`)) put({ status: "CANCELLED" }, "Appointment cancelled"); }}>Cancel appointment</Button>}
          {canDelete && !deleting && <Button variant="danger" onClick={() => setDeleting(true)}>Delete</Button>}
          <span className="flex-1" />
          {!block && can("patients.view") && <Button onClick={openPatient}>Open patient</Button>}
          {canWrite && !editing && <Button onClick={() => setEditing(true)}>Edit / move</Button>}
          {!block && canWrite && <Button onClick={() => { if (window.confirm(`Record ${appt.name} as not attended?`)) put({ status: "NO_SHOW" }, "Recorded as no-show"); }}>No-show</Button>}
          {!block && canWrite && <Button onClick={() => put({ status: "CHECKED_IN" }, "Checked in: waiting")}>Check in</Button>}
          {!block && writer && appt.status === "CHECKED_IN" && <Button onClick={() => put({ status: "IN_CONSULTATION" }, "Called in")}>Call in</Button>}
          {!block && (canWrite || (writer && (appt.status === "CHECKED_IN" || appt.status === "IN_CONSULTATION"))) && <Button variant="primary" onClick={() => put({ status: "COMPLETED" }, "Marked as completed")}>Complete</Button>}
        </div>
      }>
      <div className="flex flex-wrap items-center gap-2">
        {!block && <Pill tone={statusTone(appt.status)}>{statusLabel(appt.status)}</Pill>}
        {appt.type && <Pill tone={block ? "lavender" : "sky"}>{typeLabel(appt.type)}</Pill>}
        {appt.series_id && <Pill tone="gray"><Repeat size={12} className="mr-1 inline" />Repeated booking</Pill>}
        {appt.external_source && <Pill tone="gray">Booked online</Pill>}
      </div>
      {/* The details as labelled boxes, two per row. */}
      <dl className="m-0 mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([
          [CalendarDays, "Date", s.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })],
          [Clock, "Time", `${hhmm(s)} – ${hhmm(endOf(appt))} · ${appt.duration_minutes} min`],
          block ? [Users, "For", block.provider_user ? block.provider_name || "—" : "Whole clinic"] : [Stethoscope, "Doctor / therapist", appt.provider_name || "Not set"],
          [MessageSquareText, block ? "Note" : "Reason", appt.reason || "—"],
        ] as [typeof Clock, string, string][]).map(([Icon, label, value]) => (
          <div key={label} className="flex items-start gap-3 rounded-xl bg-subtle px-4 py-3">
            <Icon size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
              <dd className={`m-0 mt-0.5 break-words text-sm font-medium ${value === "Not set" || value === "—" ? "text-muted" : "text-ink"}`}>{value}</dd>
            </div>
          </div>
        ))}
      </dl>
      {deleting && canDelete && (
        <div className="mt-4 rounded-xl bg-danger-soft p-4 text-sm text-ink">
          <p className="m-0 mb-3 font-medium">{block ? `Delete this ${typeLabel(block.kind).toLowerCase()}?` : "Delete this appointment? Use this for a booking made by mistake; it is removed from the calendar (the audit log keeps a record)."}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" onClick={() => remove(false)}>{appt.series_id ? "Delete only this one" : "Delete"}</Button>
            {appt.series_id && <Button variant="danger" onClick={() => remove(true)}>Delete this and the following</Button>}
            <Button onClick={() => setDeleting(false)}>Keep it</Button>
          </div>
        </div>
      )}
      {editing && canWrite && (
        <div className="mt-4 rounded-xl bg-subtle p-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><Input type="date" value={f.date} onChange={e => setF(x => ({ ...x, date: e.target.value }))} /></Field>
            <Field label="Time"><Input type="time" step={300} value={f.time} onChange={e => setF(x => ({ ...x, time: e.target.value }))} /></Field>
            <Field label="Length"><LengthSelect value={f.minutes} onChange={v => setF(x => ({ ...x, minutes: v }))} /></Field>
            <Field label={block ? "For" : "Doctor or therapist"}>
              <Select value={f.provider} onChange={e => setF(x => ({ ...x, provider: e.target.value }))}>
                <option value="">{block ? "Whole clinic" : "Not set"}</option>
                {docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <Field label="Type"><Select value={f.type} onChange={e => setF(x => ({ ...x, type: e.target.value }))}>{!f.type && <option value="">—</option>}{kindTypes.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}</Select></Field>
            {block
              ? <Field label="Title"><Input value={f.title} onChange={e => setF(x => ({ ...x, title: e.target.value }))} placeholder={typeLabel(block.kind)} /></Field>
              : <Field label="Reason"><Input value={f.reason} onChange={e => setF(x => ({ ...x, reason: e.target.value }))} /></Field>}
          </div>
          <div className="mt-3 flex gap-2">
            <Button variant="primary" onClick={saveEdit}>Save changes</Button>
            <Button onClick={() => setEditing(false)}>Back</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function BookingModal({ slot, onClose, onSaved, docs }: { slot: { date: string; time: string; provider: string } | null; onClose: () => void; onSaved: () => void; docs: { id: string; name: string }[] }) {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const [picked, setPicked] = useState<{ id: string; name: string; uhid: string } | null>(null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [f, setF] = useState({ date: "", time: "", minutes: "30", type: "CONSULTATION", provider: "", reason: "", title: "", every: "", count: "5" });
  const isBlock = (BLOCK_TYPES as readonly string[]).includes(f.type);

  useEffect(() => {
    if (!slot) return;
    const t = setTimeout(() => {
      setF({ date: slot.date, time: slot.time, minutes: "30", type: "CONSULTATION", provider: slot.provider, reason: "", title: "", every: "", count: "5" });
      setPicked(patient ? { id: patient.patient_id, name: patient.name, uhid: patient.uhid } : null);
      setQ(""); setTerm("");
    }, 0);
    return () => clearTimeout(t);
  }, [slot, patient]);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data: results } = useFetch<PatientSummary[]>(slot && !picked && !isBlock && can("patients.view") && term.length >= 2 ? `/api/patients?q=${encodeURIComponent(term)}` : null);

  async function save() {
    if (!isBlock && !picked) return toast("Choose the patient");
    if (!f.date || !f.time) return toast("Choose a date and time");
    const when = new Date(`${f.date}T${f.time}`);
    if (when.getTime() < Date.now() - 5 * 60_000) return toast("It cannot be in the past");
    const count = Number(f.count);
    if (f.every && (!Number.isInteger(count) || count < 2 || count > 60)) return toast("Repeat between 2 and 60 times");
    const alsoAt = f.every ? repeatTimes(f.date, f.time, f.every, count) : undefined;
    try {
      const r = isBlock
        ? await withClashCheck(c => api<{ created: number }>("/api/calendar-blocks", { body: { kind: f.type, title: f.title, startsAt: when.toISOString(), durationMinutes: Number(f.minutes), providerUser: f.provider || null, note: f.reason, alsoAt, confirmClash: c } }))
        : await withClashCheck(c => api<{ created: number }>(`/api/patients/${picked!.id}/appointments`, { body: { appointmentAt: when.toISOString(), durationMinutes: Number(f.minutes), type: f.type, reason: f.reason, providerUser: f.provider || null, alsoAt, confirmClash: c } }));
      if (r === undefined) return;
      toast(`${isBlock ? (f.title || typeLabel(f.type)) : `Booked ${picked!.name}`} · ${f.time}${r.created > 1 ? ` · ${r.created} days` : ""}`);
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <Modal open={!!slot} onClose={onClose} title={isBlock ? `Add ${typeLabel(f.type).toLowerCase()}` : "Book an appointment"} description="Fill in the details; the slot you clicked is already chosen."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{isBlock ? "Add" : "Book"}</Button></>}>
      <Field label="Type">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type">
          {TYPES.map(t => (
            <button key={t} type="button" aria-pressed={f.type === t} onClick={() => setF(x => ({ ...x, type: t, minutes: t === "LUNCH" && x.minutes === "30" ? "60" : x.minutes }))}
              className={`rounded-lg border-l-4 px-2.5 py-1.5 text-sm font-medium ${styleOf(t)} ${f.type === t ? "ring-2 ring-brand" : "opacity-80 hover:opacity-100"}`}>{typeLabel(t)}</button>
          ))}
        </div>
      </Field>
      {isBlock ? (
        <Field label="Title (optional)"><Input value={f.title} onChange={e => setF(x => ({ ...x, title: e.target.value }))} placeholder={f.type === "LUNCH" ? "Lunch" : "e.g. Team meeting"} /></Field>
      ) : (
        <Field label="Patient">
          {picked ? (
            <div className="flex items-center gap-2"><b className="text-sm">{picked.name}</b><Pill>{picked.uhid}</Pill><Button onClick={() => setPicked(null)}>Change</Button></div>
          ) : (
            <>
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, UHID or phone" aria-label="Search patient" autoFocus />
              {results && results.length > 0 && (
                <ul className="m-0 mt-1 max-h-44 list-none overflow-y-auto rounded-xl border border-line p-1">
                  {results.slice(0, 6).map(p => <li key={p.patient_id}><button type="button" onClick={() => setPicked({ id: p.patient_id, name: p.name, uhid: p.uhid })} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle"><b>{p.name}</b> <span className="text-muted">{p.uhid}</span></button></li>)}
                </ul>
              )}
              {results && !results.length && term.length >= 2 && <p className="mt-1 text-xs text-muted">No patients found.</p>}
            </>
          )}
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" value={f.date} onChange={e => setF(x => ({ ...x, date: e.target.value }))} /></Field>
        <Field label="Time"><Input type="time" step={300} value={f.time} onChange={e => setF(x => ({ ...x, time: e.target.value }))} /></Field>
        <Field label="Length"><LengthSelect value={f.minutes} onChange={v => setF(x => ({ ...x, minutes: v }))} /></Field>
        <Field label={isBlock ? "For" : "Doctor or therapist"}>
          <Select value={f.provider} onChange={e => setF(x => ({ ...x, provider: e.target.value }))}>
            <option value="">{isBlock ? "Whole clinic" : "Any available"}</option>
            {docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
      </div>
      <RepeatFields every={f.every} count={f.count} onChange={(every, count) => setF(x => ({ ...x, every, count }))} />
      <Field label={isBlock ? "Note" : "Reason"}><Input value={f.reason} onChange={e => setF(x => ({ ...x, reason: e.target.value }))} /></Field>
    </Modal>
  );
}
