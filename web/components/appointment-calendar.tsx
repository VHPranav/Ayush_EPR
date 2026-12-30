"use client";
// Clinic calendar: month, week and day views of the location's appointments plus staff time that is not a patient
// visit (meetings and lunch). In week and day views an appointment can be dragged to another time or day (or, in the day
// view, another doctor's column) and its bottom edge dragged to make it longer or shorter. Bookings can repeat every day
// or every weekday; an appointment booked by mistake can be deleted (alone or with the rest of its series).
import { CalendarDays, ChevronLeft, ChevronRight, Clock, DoorOpen, MessageSquareText, Plus, Repeat, Search, Stethoscope, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { CountryCodeSelect } from "@/components/country-code-select";
import { DEFAULT_COUNTRY_CODE, joinPhone, phoneProblem } from "@/lib/intake-form";
import { usePatient } from "@/lib/patient";
import { patientHome } from "@/lib/permissions";
import { useToast } from "@/lib/toast";
import type { CalAppt, CalendarBlock, Patient, PatientSummary, TreatmentRoom } from "@/lib/types";
import { announcePatientsChanged, useFetch } from "@/lib/use-fetch";
import { Button, Field, Input, Modal, Pill, Select } from "./ui";
import { askConfirm } from "./confirm-dialog";

const START_H = 7, END_H = 20;
/** The next half hour from now within opening hours (else 09:00 the next day): where a new booking starts. */
function nextBookingStart() {
  const start = new Date(); start.setSeconds(0, 0);
  start.setMinutes(Math.ceil((start.getMinutes() + 1) / 30) * 30);
  if (start.getHours() >= END_H || start.getHours() < START_H) {
    if (start.getHours() >= END_H) start.setDate(start.getDate() + 1);
    start.setHours(9, 0, 0, 0);
  }
  return start;
}
// Week and day views: an hour is tall enough that even a 30-minute card shows its time band, name and details
// (the page scrolls instead of squeezing the day onto one screen).
const HOUR_H = 80, GRID_HEAD_H = 52, BOTTOM_GAP = 2;
/** Patient visit types offered when booking; MEETING and LUNCH are staff time, not patient visits. */
export const VISIT_TYPES = ["NEW EXAM", "FOLLOW-UP", "TREATMENT", "CONSULTATION"];
const BLOCK_TYPES = ["MEETING", "LUNCH"] as const;
const TYPES = [...VISIT_TYPES, ...BLOCK_TYPES];
const LENGTHS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
const SNAP = 15; // minutes: dragging moves and resizes in quarter hours
// Colours chosen by the clinic: new exam green, follow-up purple, treatment yellow-orange, consultation orange,
// meeting and lunch a lighter purple (kept apart from follow-up so staff time and visits are not confused).
const TYPE_STYLE: Record<string, string> = {
  "NEW EXAM": "border-[#1e8a4c] bg-[#e1f5e8] text-[#14653a]",
  "FOLLOW-UP": "border-[#6a3fc1] bg-[#efe8fc] text-[#4f2d96]",
  TREATMENT: "border-[#e0a100] bg-[#fff6d6] text-[#7a5400]",
  CONSULTATION: "border-[#e0610e] bg-[#ffeadb] text-[#a3410a]",
  MEETING: "border-[#b07cc6] bg-[#f6eefa] text-[#7a4793]",
  LUNCH: "border-[#b07cc6] bg-[#f6eefa] text-[#7a4793]",
  // Types used before (still shown on older bookings).
  THERAPY: "border-[#e0a100] bg-[#fff6d6] text-[#7a5400]",
  REVIEW: "border-[#6a3fc1] bg-[#efe8fc] text-[#4f2d96]",
};
/** Week and day cards: a stronger band on top (the time) over a light body (the name), in the type's colour. */
const CARD_STYLE: Record<string, { head: string; body: string }> = {
  "NEW EXAM": { head: "bg-[#cdeed9] text-[#14653a]", body: "bg-[#ebf8f0] text-[#14653a]" },
  "FOLLOW-UP": { head: "bg-[#ddd0f7] text-[#4f2d96]", body: "bg-[#f3eefd] text-[#4f2d96]" },
  TREATMENT: { head: "bg-[#fde6a6] text-[#6e4c00]", body: "bg-[#fff7dd] text-[#6e4c00]" },
  CONSULTATION: { head: "bg-[#ffd3b5] text-[#a3410a]", body: "bg-[#ffefe4] text-[#a3410a]" },
  MEETING: { head: "bg-[#ecd9f4] text-[#7a4793]", body: "bg-[#f9f2fc] text-[#7a4793]" },
  LUNCH: { head: "bg-[#ecd9f4] text-[#7a4793]", body: "bg-[#f9f2fc] text-[#7a4793]" },
  THERAPY: { head: "bg-[#fde6a6] text-[#6e4c00]", body: "bg-[#fff7dd] text-[#6e4c00]" },
  REVIEW: { head: "bg-[#ddd0f7] text-[#4f2d96]", body: "bg-[#f3eefd] text-[#4f2d96]" },
};
const cardOf = (type: string | null) => CARD_STYLE[(type ?? "").toUpperCase()] ?? { head: "bg-line text-ink-2", body: "bg-hover text-ink-2" };
/** Saturday and Sunday columns: faint diagonal lines, like days the clinic is usually closed. */
const WEEKEND_BG = { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 7px, rgba(15, 23, 42, 0.035) 7px 8px)" };
/** What the calendar shows: everything, only patient visits, or only staff time (meetings and lunch). */
const SCOPES = [["all", "All scheduled", CalendarDays], ["visits", "Patient visits", Stethoscope], ["staff", "Meetings & lunch", Users]] as const;
type Scope = (typeof SCOPES)[number][0];
const styleOf = (type: string | null) => TYPE_STYLE[(type ?? "").toUpperCase()] ?? "border-line-strong bg-hover text-ink-2";

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d: Date) => addDays(dayStart(d), -((d.getDay() + 6) % 7)); // Monday
/** ISO week number, shown beside each row of the month view. */
const isoWeek = (d: Date) => { const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7)); const y1 = new Date(t.getFullYear(), 0, 4); return 1 + Math.round(((+t - +y1) / 86_400_000 - 3 + ((y1.getDay() + 6) % 7)) / 7); };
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
/** Cancelled appointments stay for reference (the clinic's request), in red under the day's other appointments. */
const isCancelled = (a: CalAppt) => a.status === "CANCELLED";
const CANCELLED_CARD = { head: "bg-[#f9c6c6] text-[#a11212]", body: "bg-[#fdeaea] text-[#a11212]" };
/** Struck through: the patient did not come. Faded: the visit is over. */
const markStyle = (a: CalAppt) => (a.status === "NO_SHOW" ? "opacity-60 line-through decoration-danger decoration-2" : a.status === "COMPLETED" ? "opacity-70" : "");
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

/** One line of the calendar: the time on its coloured chip, then the name. Red when cancelled. */
function LineCard({ a, onOpen }: { a: CalAppt; onOpen: (a: CalAppt) => void }) {
  const card = isCancelled(a) ? CANCELLED_CARD : cardOf(a.type);
  const note = isCancelled(a) ? "cancelled" : a.status === "NO_SHOW" ? "no-show" : null;
  const time = hhmm(new Date(a.appointment_at));
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onOpen(a); }} title={[`${time} ${a.name}`, a.provider_name, a.room_name, note].filter(Boolean).join(" · ")}
      className={`flex w-full overflow-hidden rounded-md text-left text-xs leading-tight ring-1 ring-black/5 hover:shadow-xs ${card.body} ${markStyle(a)}`}>
      <span className={`shrink-0 px-1.5 py-0.5 font-semibold ${card.head}`}>{time}</span>
      <span className="min-w-0 truncate px-1.5 py-0.5 font-medium">{a.name}</span>
      {note === "cancelled" && <span className="sr-only">, cancelled</span>}
    </button>
  );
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
export async function withClashCheck<T>(send: (confirmClash: boolean) => Promise<T>): Promise<T | undefined> {
  try {
    return await send(false);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && /anyway\?$/.test(e.message)) {
      const ok = await askConfirm(e.message.replace(/ Book anyway\?$| anyway\?$/, "."), { title: "This time is already booked", confirmLabel: "Book anyway" });
      return ok ? send(true) : undefined;
    }
    throw e;
  }
}

/** True when the time has passed (with the same 5-minute grace as the server). */
const isPast = (t: Date) => t.getTime() < Date.now() - 5 * 60_000;
/** Times in the past can be added (e.g. a visit that already took place), after staff confirm. */
const confirmPast = async (t: Date, what = "Add it to the calendar") => !isPast(t) || await askConfirm(`This time (${t.toLocaleDateString()} ${hhmm(t)}) has already passed. ${what} anyway?`);

/** Moves or resizes an appointment or block on the server (with the double-booking question). True when saved. */
async function saveTimes(a: CalAppt, start: Date, minutes: number, provider: string | null): Promise<boolean> {
  const body = a.block
    ? { startsAt: start.toISOString(), durationMinutes: minutes, providerUser: provider }
    : { appointmentAt: start.toISOString(), durationMinutes: minutes, providerUser: provider };
  const url = a.block ? `/api/calendar-blocks/${a.block.block_id}` : `/api/appointments/${a.appointment_id}`;
  const r = await withClashCheck(c => api(url, { method: "PUT", body: { ...body, allowPast: isPast(start), confirmClash: c } }));
  return r !== undefined;
}

export function AppointmentCalendar() {
  const { can, user } = useAuth();
  const toast = useToast();
  const canWrite = can("appointments.write");
  // Month first: the calendar opens as a grid of day boxes; Week and Day show the hours.
  const [view, setView] = useState<View>("week");
  const [anchor, setAnchor] = useState(() => new Date(0));
  const [now, setNow] = useState<Date | null>(null);
  const [doctor, setDoctor] = useState("");
  const [selected, setSelected] = useState<CalAppt | null>(null);
  const [crowd, setCrowd] = useState<CalAppt[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [scope, setScope] = useState<Scope>("all");
  const [search, setSearch] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  // Height the grid can take so its scrolling container (the page's main area) needs no scrolling:
  // the container's visible height minus everything above the grid and everything below it (paddings, card edge).
  const gridRef = useRef<HTMLDivElement>(null);
  // U-07: the first day (or doctor) cut off at each side of the scrolling grid, for the "Sun ›" hint.
  const [hiddenCols, setHiddenCols] = useState<{ l: string | null; r: string | null }>({ l: null, r: null });
  const scrollCols = (side: "l" | "r") => {
    const el = gridRef.current;
    if (el) el.scrollBy({ left: (side === "r" ? 1 : -1) * Math.max(120, el.clientWidth - 56 - 90), behavior: "smooth" });
  };
  const [fitH, setFitH] = useState(0);
  // Space taken above and below the grid on the screen; the day and week grids are 100dvh minus this, so the page fills the window.
  const [gridOffset, setGridOffset] = useState(0);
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
      setGridOffset(Math.ceil(g.top + sp.scrollTop + below + BOTTOM_GAP));
    };
    measure();
    // Re-measure when the scrolling area itself resizes (window resize, a bar appearing above it) or when anything
    // beside the grid changes height (e.g. the title and doctor list arriving).
    const ro = new ResizeObserver(measure);
    ro.observe(sp);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [view]);
  const hourH = HOUR_H;
  const monthRowH = fitH ? Math.max(104, (fitH - GRID_HEAD_H) / 6) : 120;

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
  // Day and week views scroll inside the grid (the toolbar and the day names stay put). On opening, or when the day, week or
  // view changes, the grid scrolls to the time now (a third of the way down), or to the morning for days other than today.
  // It waits until the grid has its fixed height: before that there is nothing to scroll.
  const scrolledFor = useRef("");
  useEffect(() => {
    const el = gridRef.current;
    if (!el || view === "month" || !gridOffset || !ready) return;
    const key = `${view}|${cur.toDateString()}`;
    if (scrolledFor.current === key) return;
    scrolledFor.current = key;
    const now = new Date();
    const showsToday = view === "day" ? sameDay(cur, now) : range[0].getTime() <= now.getTime() && now.getTime() < range[1].getTime();
    const mins = now.getHours() * 60 + now.getMinutes();
    const target = showsToday && mins >= START_H * 60 && mins < END_H * 60
      ? ((mins - START_H * 60) / 60) * HOUR_H - (el.clientHeight - GRID_HEAD_H) / 3
      : (8 - START_H) * HOUR_H;
    el.scrollTop = Math.max(0, target);
  }, [view, cur, gridOffset, range, ready]);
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
  const needle = search.trim().toLowerCase();
  const shown = items.filter(a => (!doctor || a.provider_user === doctor || clinicWide(a))
    && (scope === "all" || (scope === "staff" ? !!a.block : !a.block))
    && (!needle || a.name.toLowerCase().includes(needle) || (a.uhid ?? "").toLowerCase().includes(needle) || (a.reason ?? "").toLowerCase().includes(needle)));
  const monthTitle = cur.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const move = (dir: -1 | 1) => setAnchor(view === "month" ? new Date(cur.getFullYear(), cur.getMonth() + dir, 1) : addDays(cur, dir * (view === "week" ? 7 : 1)));
  const title = view === "day" ? cur.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "week" ? `${range[0].toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${addDays(range[1], -1).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
    : cur.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  function book(date: Date, minutes: number, provider: string) {
    if (!canWrite) return;
    const start = new Date(date); start.setHours(START_H, 0, 0, 0); start.setMinutes(minutes);
    setSlot({ date: ymd(start), time: hhmm(start), provider });
  }

  /** "Book an appointment" in the toolbar: the booking window opens on the next free half hour (tomorrow 9:00 after hours). */
  function bookNext(newPatient: boolean) {
    const start = nextBookingStart();
    setSlot({ date: ymd(start), time: hhmm(start), provider: doctor, newPatient });
  }
  // Opened with ?book=1 ("Book visit" in the patient directory): the booking window opens at once for the open
  // patient at the next free half hour; the address loses ?book=1 so a reload does not open it again.
  useEffect(() => {
    if (!canWrite || new URLSearchParams(window.location.search).get("book") !== "1") return;
    const t = setTimeout(() => {
      const start = nextBookingStart();
      setSlot({ date: ymd(start), time: hhmm(start), provider: "", newPatient: false });
      window.history.replaceState(null, "", window.location.pathname);
    }, 0);
    return () => clearTimeout(t);
  }, [canWrite]);

  const days = view === "day" ? [dayStart(cur)] : Array.from({ length: 7 }, (_, i) => addDays(range[0], i));
  // Day view: one column per doctor (plus anyone unassigned); week view: one column per day.
  const dayCols = view === "day"
    ? [...(doctor ? docs.filter(d => d.id === doctor) : docs).map(d => ({ key: d.id, label: d.name, provider: d.id })), ...(shown.some(a => !a.provider_user && !a.block) ? [{ key: "none", label: "No doctor set", provider: "" }] : [])]
    : [];
  const columns: Col[] = view === "day"
    ? (dayCols.length ? dayCols : [{ key: "none", label: "Appointments", provider: "" }]).map(c => ({ ...c, date: days[0], items: shown.filter(a => sameDay(new Date(a.appointment_at), days[0]) && (clinicWide(a) || (c.key === "none" ? !a.provider_user : a.provider_user === c.provider))) }))
    : days.map(d => ({ key: ymd(d), label: d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }), provider: doctor, date: d, items: shown.filter(a => sameDay(new Date(a.appointment_at), d)) }));

  // Which columns are cut off at the left and right edges; checked on scroll and whenever the grid or its content resizes.
  const colCount = columns.length;
  useEffect(() => {
    const el = gridRef.current;
    if (!el || view === "month") return;
    const check = () => {
      const box = el.getBoundingClientRect();
      const cells = [...el.querySelectorAll<HTMLElement>("[data-col]")];
      const left = [...cells].reverse().find(c => c.getBoundingClientRect().left < box.left + 56 - 2);
      const right = cells.find(c => c.getBoundingClientRect().right > box.right + 2);
      const l = left?.dataset.col || null, r = right?.dataset.col || null;
      setHiddenCols(h => (h.l === l && h.r === r ? h : { l, r }));
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", check, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener("scroll", check); };
  }, [view, ready, colCount, gridOffset]);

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
      if (start.getTime() !== new Date(d.a.appointment_at).getTime() && !await confirmPast(start, "Move it there")) return;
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
      {/* Row 1: what to show (tabs), search, doctor and the booking buttons. */}
      <div className="mb-3 flex flex-wrap items-end gap-3 border-b border-line">
        <div role="tablist" aria-label="Show" className="flex gap-5">
          {SCOPES.map(([k, label, Icon]) => (
            <button key={k} role="tab" type="button" aria-selected={scope === k} onClick={() => setScope(k)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-0.5 pb-2.5 text-sm font-medium ${scope === k ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}>
              <Icon size={15} />{label}
            </button>
          ))}
        </div>
        <div className="mb-2 ml-auto flex flex-wrap items-center justify-end gap-2">
          <label className="flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-2.5 text-sm focus-within:border-brand">
            <Search size={15} className="text-muted" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search patient…" aria-label="Search the calendar" className="w-32 bg-transparent outline-none placeholder:text-muted" />
          </label>
          {docs.length > 0 && (
            <Select aria-label="Doctor" className="!h-9 !w-auto max-w-56 !py-0 text-sm" value={doctor} onChange={e => setDoctor(e.target.value)}>
              <option value="">All doctors and therapists</option>
              {docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          {/* One button: the booking window opens on the next free time; a new patient is added from inside it. */}
          {canWrite && <Button variant="primary" onClick={() => bookNext(false)} aria-label="Book an appointment" title="Book an appointment: the next free time (a new patient can be added in the window)"><Plus size={16} className="mr-1 inline" />New</Button>}
        </div>
      </div>
      {/* Row 2: the month, Today, the view switch and the dates shown. */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="m-0 text-xl font-semibold text-ink">{ready ? monthTitle : "…"}</h2>
        <Button onClick={() => setAnchor(new Date())}>Today</Button>
        {/* Back and forward by a day, a week or a month, depending on the view. */}
        <div role="group" aria-label={`Move by ${view}`} className="flex items-center rounded-xl border border-line-strong bg-white">
          <button type="button" aria-label={`Previous ${view}`} title={`Previous ${view}`} onClick={() => move(-1)} className="rounded-l-xl px-2.5 py-2 text-ink-2 hover:bg-hover hover:text-ink"><ChevronLeft size={18} /></button>
          <span className="h-5 w-px bg-line-strong" aria-hidden="true" />
          <button type="button" aria-label={`Next ${view}`} title={`Next ${view}`} onClick={() => move(1)} className="rounded-r-xl px-2.5 py-2 text-ink-2 hover:bg-hover hover:text-ink"><ChevronRight size={18} /></button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label="View" className="flex gap-1 rounded-lg bg-hover p-1">
            {(["day", "week", "month"] as View[]).map(v => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 text-sm font-medium capitalize ${view === v ? "bg-white text-ink shadow-xs" : "text-ink-2 hover:text-ink"}`}>{v}</button>
            ))}
          </div>
          <span className="flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-ink"><CalendarDays size={15} className="text-muted" />{ready ? title : "…"}</span>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        {legend.map(t => <span key={t} className={`rounded-md border-l-4 px-2 py-0.5 ${styleOf(t)}`}>{typeLabel(t)}</span>)}
        <span className="rounded-md px-2 py-0.5 text-ink-2 line-through decoration-danger decoration-2">No-show</span>
        <span className={`rounded-md px-2 py-0.5 ${CANCELLED_CARD.body}`}>Cancelled</span>
        {canWrite && <span className="text-muted">{view === "month" ? "Click a day to book, or the date to see its hours." : "Click an empty slot to book. Drag an appointment to move it; drag its bottom edge to change the length."}</span>}
      </div>
      {error ? <p className="text-sm text-danger">Could not load appointments: {error}</p> : null}

      {view === "month" ? (
        <div ref={gridRef} className="overflow-hidden rounded-xl border border-line bg-white text-sm">
          {/* Same frame as the week view: weekday names across, the week number down the side. */}
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line bg-white" style={{ height: GRID_HEAD_H }}>
            <div />
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => {
              const todayCol = ready && cur.getMonth() === today.getMonth() && cur.getFullYear() === today.getFullYear() && (today.getDay() + 6) % 7 === i;
              return <div key={d} className={`flex items-center justify-center border-l border-line text-xs uppercase tracking-wide ${todayCol ? "bg-subtle font-bold text-ink" : "font-medium text-muted"}`}>{d}</div>;
            })}
          </div>
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
            {Array.from({ length: 42 }, (_, i) => addDays(range[0], i)).flatMap((d, i) => {
              const dayItems = shown.filter(a => sameDay(new Date(a.appointment_at), d)).sort((x, y) => Number(isCancelled(x)) - Number(isCancelled(y)) || +new Date(x.appointment_at) - +new Date(y.appointment_at));
              const inMonth = d.getMonth() === cur.getMonth();
              const isToday = ready && sameDay(d, today);
              const weekend = i % 7 > 4;
              // As many appointment lines as the box has room for; the rest behind "+N more".
              const fits = Math.max(1, Math.floor((monthRowH - 40) / 22));
              const visible = dayItems.length > fits ? dayItems.slice(0, fits - 1) : dayItems;
              const onlyCancelledHidden = dayItems.slice(visible.length).every(isCancelled);
              const patients = dayItems.filter(a => !a.block && !isCancelled(a)).length;
              const bookable = canWrite; // past days too: staff confirm when saving
              const bookDay = () => book(d, isToday ? Math.max((9 - START_H) * 60, Math.ceil(((today.getHours() - START_H) * 60 + today.getMinutes() + 1) / 30) * 30) : (9 - START_H) * 60, doctor);
              const gutter = i % 7 === 0 ? [<div key={`w${ymd(d)}`} style={{ height: monthRowH }} className={`pt-2.5 text-center text-xs font-medium text-muted ${i >= 7 ? "border-t border-line" : ""}`}>W{isoWeek(d)}</div>] : [];
              return [...gutter, (
                <div
                  key={ymd(d)}
                  style={{ height: monthRowH, ...(weekend && inMonth ? WEEKEND_BG : {}) }}
                  // The whole box books on this day (the date opens the day's hours; an appointment opens its details).
                  role={bookable ? "button" : undefined} tabIndex={bookable ? 0 : undefined}
                  aria-label={bookable ? `Book on ${d.toLocaleDateString()}` : undefined} title={bookable ? "Click to book on this day" : undefined}
                  onClick={bookable ? bookDay : undefined}
                  onKeyDown={bookable ? e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); bookDay(); } } : undefined}
                  className={`group relative flex flex-col overflow-hidden border-line ${bookable ? "cursor-pointer hover:bg-brand-soft/40" : ""} border-l ${i >= 7 ? "border-t" : ""} ${!inMonth ? "bg-subtle/70" : isToday ? "bg-subtle/60" : "bg-white"}`}
                >
                  <div className="flex items-center justify-between px-2 pt-1.5">
                    <button type="button" title="Open this day" onClick={e => { e.stopPropagation(); setAnchor(d); setView("day"); }}
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-sm font-semibold hover:bg-hover ${isToday ? "bg-brand text-white hover:bg-brand-hover" : inMonth ? "text-ink" : "text-muted"}`}>
                      {d.getDate()}
                    </button>
                    <span className="flex items-center gap-1">
                      {patients > 0 && <span className="rounded-full bg-brand-soft px-1.5 text-xs font-semibold text-brand">{patients}</span>}
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 space-y-0.5 px-1.5 pb-1.5 pt-1">
                    {visible.map(a => <LineCard key={a.appointment_id} a={a} onOpen={setSelected} />)}
                    {dayItems.length > visible.length && (
                      <button type="button" onClick={e => { e.stopPropagation(); setCrowd(dayItems); }} aria-label={`Show ${dayItems.length - visible.length} more appointments`} title={`Show all ${dayItems.length} appointments on this day`} className={`whitespace-nowrap rounded-md px-1.5 text-xs font-semibold ${onlyCancelledHidden ? "text-[#a11212] hover:bg-[#fdeaea]" : "text-brand hover:bg-brand-soft"}`}>+{dayItems.length - visible.length} {onlyCancelledHidden ? "cancelled" : "more"}</button>
                    )}
                  </div>
                </div>
              )];
            })}
          </div>
        </div>
      ) : (
        <div className="relative">
        <div ref={gridRef} style={gridOffset ? { height: `max(320px, calc(100dvh - ${gridOffset}px))` } : undefined} className="overflow-auto rounded-xl border border-line bg-white">
          {/* U-07: 90 px per day lets the whole week fit from about 1100 px with the patient list open. */}
          <div style={{ minWidth: 56 + columns.length * (view === "day" ? 200 : 90) }}>
            <div className="sticky top-0 z-30 flex border-b border-line bg-white" style={{ height: GRID_HEAD_H }}>
              <div className="w-14 shrink-0" />
              {columns.map(c => {
                const isToday = ready && sameDay(c.date, today);
                const count = c.items.filter(a => !isCancelled(a) && !a.block).length;
                return view === "week" ? (
                  <button key={c.key} type="button" data-col={ready ? c.date.toLocaleDateString(undefined, { weekday: "short" }) : ""} title="Open this day" onClick={() => { setAnchor(c.date); setView("day"); }}
                    className={`flex flex-1 items-center justify-center gap-1.5 border-l border-line text-xs uppercase tracking-wide hover:bg-hover ${isToday ? "bg-subtle font-bold text-ink" : "font-medium text-muted"}`}>
                    <span>{ready ? c.date.toLocaleDateString(undefined, { weekday: "short" }) : " "}</span>
                    <span className={isToday ? "rounded-md bg-brand px-1.5 py-0.5 text-white" : "text-ink-2"}>{ready ? c.date.getDate() : ""}</span>
                    {count > 0 && <span className="rounded-full bg-white px-1.5 text-xs font-semibold text-brand shadow-xs">{count}</span>}
                  </button>
                ) : (
                  <div key={c.key} data-col={c.label} className="flex flex-1 items-center justify-center gap-2 border-l border-line px-2 text-xs font-medium uppercase tracking-wide text-ink-2">
                    <span className="truncate">{ready ? c.label : " "}</span>
                    {count > 0 && <span className="rounded-full bg-brand-soft px-1.5 text-xs font-semibold text-brand">{count}</span>}
                  </div>
                );
              })}
            </div>
            <div className="flex">
              <div className="relative w-14 shrink-0">
                {Array.from({ length: END_H - START_H }, (_, i) => <div key={i} style={{ height: hourH }} className="relative pr-2 text-right text-xs font-medium text-muted">{i ? <span className="absolute -top-2 right-2">{String(START_H + i).padStart(2, "0")}:00</span> : <span className="absolute top-1 right-2">{String(START_H).padStart(2, "0")}:00</span>}</div>)}
                {/* The time now, beside the red line in today's column. */}
                {ready && columns.some(c => sameDay(c.date, today)) && today.getHours() >= START_H && today.getHours() < END_H && (
                  <span className="pointer-events-none absolute right-1 z-10 -translate-y-1/2 rounded-md bg-danger px-1 py-px text-xs font-semibold text-white" style={{ top: ((today.getHours() * 60 + today.getMinutes() - START_H * 60) / 60) * hourH }}>{hhmm(today)}</span>
                )}
              </div>
              {columns.map(c => (
                <div key={c.key} data-cal-col={c.key} style={{ height: (END_H - START_H) * hourH, ...(c.date.getDay() % 6 === 0 ? WEEKEND_BG : {}) }}
                  className={`relative flex-1 border-l border-line ${view === "week" && ready && sameDay(c.date, today) ? "bg-subtle/60" : ""}`}>
                  {/* Half-hour boxes: a solid line on the hour, a dashed one on the half hour. A free future one books on click. */}
                  {Array.from({ length: (END_H - START_H) * 2 }, (_, i) => {
                    const at = new Date(c.date); at.setHours(START_H, i * 30, 0, 0);
                    const past = !ready || at.getTime() + 30 * 60_000 <= today.getTime();
                    const cls = `absolute left-0 right-0 ${i ? (i % 2 ? "border-t border-dashed border-line/60" : "border-t border-line") : ""}`;
                    return canWrite && ready ? (
                      <button key={i} type="button" aria-label={`Book ${at.toLocaleDateString()} ${hhmm(at)}`} title={`Book ${hhmm(at)}`} onClick={() => book(c.date, i * 30, c.provider)}
                        style={{ top: (i * hourH) / 2, height: hourH / 2 }} className={`${cls} hover:bg-brand-soft/70`} />
                    ) : (
                      <div key={i} style={{ top: (i * hourH) / 2, height: hourH / 2 }} className={`${cls} ${past ? "bg-subtle/30" : ""}`} />
                    );
                  })}
                  {ready && sameDay(c.date, today) && today.getHours() >= START_H && today.getHours() < END_H && (
                    <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-danger" style={{ top: ((today.getHours() * 60 + today.getMinutes() - START_H * 60) / 60) * hourH }}>
                      <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-danger" />
                    </div>
                  )}
                  {(() => {
                    const { drawn, more } = visibleLayout(c.items.filter(a => !isCancelled(a)), view === "week" ? 1 : 3);
                    const yOf = (t: number) => { const d = new Date(t); return ((d.getHours() * 60 + d.getMinutes() - START_H * 60) / 60) * hourH; };
                    const ghost = drag?.moved ? dropOf(drag) : null;
                    return (
                      <>
                        {drawn.map(({ a, lane, lanes }) => {
                          const s = new Date(a.appointment_at);
                          const top = yOf(+s);
                          if (top < -hourH || top > (END_H - START_H) * hourH) return null;
                          const h = Math.max((a.duration_minutes / 60) * hourH - 4, 22);
                          const card = cardOf(a.type);
                          const range = `${hhmm(s)} – ${hhmm(endOf(a))}`;
                          // The type unless the name already says it (a block called "Lunch").
                          const kind = typeLabel(a.type).toLowerCase();
                          const sub = [a.name.toLowerCase() === kind ? null : kind, view === "week" || a.block ? a.provider_name : null, a.room_name, a.status === "NO_SHOW" ? "no-show" : null].filter(Boolean).join(" · ");
                          const dragging = drag?.moved && drag.a.appointment_id === a.appointment_id;
                          const canDrag = canWrite && movable(a);
                          return (
                            <div key={a.appointment_id} role="button" tabIndex={0} title={`${hhmm(s)} ${a.name}${a.provider_name ? ` · ${a.provider_name}` : ""}${a.room_name ? ` · ${a.room_name}` : ""}${canDrag ? " · drag to move" : ""}`}
                              onPointerDown={e => (canDrag ? startDrag(e, a, "move", c.key) : undefined)}
                              onClick={e => { e.stopPropagation(); if (!canDrag) setSelected(a); }}
                              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(a); } }}
                              style={{ top: Math.max(top, 0) + 1, height: h, left: `calc(${(lane / lanes) * 100}% + 3px)`, width: `calc(${100 / lanes}% - 6px)`, touchAction: canDrag ? "none" : undefined }}
                              className={`absolute z-5 flex flex-col overflow-hidden rounded-lg text-left text-xs leading-tight ring-1 ring-black/5 transition-shadow hover:shadow-pop ${canDrag ? "cursor-grab" : "cursor-pointer"} ${a.block ? "outline-1 outline-dashed -outline-offset-2 outline-current/40" : ""} ${card.body} ${markStyle(a)} ${dragging ? "opacity-30" : ""}`}>
                              {h >= 44 ? (
                                <>
                                  {/* Time band on top, then the name and details on the lighter body. */}
                                  <span className={`block shrink-0 truncate px-2 py-0.5 text-xs font-semibold ${card.head} `}>{range}</span>
                                  <span className="block min-h-0 px-2 pt-1">
                                    <b className="block truncate">{a.name}</b>
                                    {sub && <span className="block truncate opacity-75">{sub}</span>}
                                    {a.reason && h >= 76 && <span className="mt-0.5 block truncate opacity-75">{a.reason}</span>}
                                  </span>
                                </>
                              ) : (
                                // Too short for the band: one line, the time on its coloured chip, then the name.
                                <span className="flex h-full min-w-0 items-center gap-1.5 pr-2"><span className={`flex h-full shrink-0 items-center px-1.5 font-semibold ${card.head}`}>{hhmm(s)}</span><b className="min-w-0 truncate">{a.name}</b>{sub && view === "day" ? <span className="min-w-0 truncate opacity-75">· {sub}</span> : null}</span>
                              )}
                              {(() => {
                                // The first card of a crowded time carries the button that lists them all.
                                const g = more.find(x => x.all[0] === a);
                                return g ? (
                                  <button type="button" title={`Show the ${g.all.length} appointments at this time`}
                                    onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setCrowd(g.all); }}
                                    className="absolute bottom-1.5 right-1.5 z-10 whitespace-nowrap rounded-md bg-white px-1.5 py-px text-xs font-semibold text-brand shadow-xs ring-1 ring-brand/30 hover:bg-brand-soft" aria-label={`Show ${g.hidden} more appointments at this time`}>+{g.hidden} more</button>
                                ) : null;
                              })()}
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
                      </>
                    );
                  })()}
                </div>
              ))}
            </div>
            {/* Cancelled appointments, under each day (or doctor); the strip stays in sight while the hours scroll. */}
            {columns.some(c => c.items.some(isCancelled)) && (
              <div role="group" aria-label="Cancelled appointments" className="sticky bottom-0 z-20 flex border-t-2 border-[#e5a3a3] bg-white">
                <div className="flex w-14 shrink-0 items-start justify-center pt-1.5 text-[10px] font-semibold leading-tight text-[#a11212]">Cancelled</div>
                {columns.map(c => {
                  const gone = c.items.filter(isCancelled).sort((x, y) => +new Date(x.appointment_at) - +new Date(y.appointment_at));
                  const lines = gone.length > 3 ? gone.slice(0, 2) : gone;
                  return (
                    <div key={c.key} className="min-w-0 flex-1 space-y-0.5 border-l border-line p-1">
                      {lines.map(a => <LineCard key={a.appointment_id} a={a} onOpen={setSelected} />)}
                      {gone.length > lines.length && <button type="button" onClick={() => setCrowd(gone)} aria-label={`Show all ${gone.length} cancelled appointments`} className="whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-[#a11212] hover:bg-[#fdeaea]">+{gone.length - lines.length} more</button>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        {/* Days (or doctors) outside the window: a fade and a button at that edge that scrolls to them. */}
        {(["l", "r"] as const).map(side => hiddenCols[side] && (
          <div key={side} className={`pointer-events-none absolute z-40 flex items-center ${side === "l" ? "left-14 bg-gradient-to-r pl-1" : "right-px bg-gradient-to-l pr-1"} from-white via-white/80 to-transparent`}
            style={{ top: 1, height: GRID_HEAD_H - 1, minWidth: 72, maxWidth: 200, justifyContent: side === "l" ? "flex-start" : "flex-end" }}>
            <button type="button" onClick={() => scrollCols(side)}
              aria-label={`Show ${hiddenCols[side]}${side === "r" ? " and the days after" : " and the days before"}`}
              title={hiddenCols[side] ?? undefined}
              className="pointer-events-auto ml-4 flex min-w-0 max-w-[180px] items-center gap-0.5 whitespace-nowrap rounded-lg border border-line-strong bg-white px-1.5 py-1 text-xs font-semibold text-brand shadow-xs hover:bg-brand-soft">
              {side === "l" && <ChevronLeft size={14} className="shrink-0" aria-hidden />}<span className="truncate">{hiddenCols[side]}</span>{side === "r" && <ChevronRight size={14} className="shrink-0" aria-hidden />}
            </button>
          </div>
        ))}
        </div>
      )}

      <Modal open={!!crowd} onClose={() => setCrowd(null)} title={crowd ? (crowd.every(isCancelled) ? `${crowd.length} cancelled on ${new Date(crowd[0].appointment_at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}` : view === "month" ? `${crowd.length} on ${new Date(crowd[0].appointment_at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}` : `${crowd.length} around ${hhmm(new Date(crowd[0].appointment_at))}`) : ""} description="Pick one to see its details.">
        <ul className="m-0 list-none divide-y divide-line p-0">
          {(crowd ?? []).map(a => (
            <li key={a.appointment_id}>
              <button type="button" onClick={() => { setCrowd(null); setSelected(a); }} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-subtle">
                <span className="w-12 shrink-0 text-sm font-semibold text-ink">{hhmm(new Date(a.appointment_at))}</span>
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{a.name}</b><span className="block truncate text-xs text-muted">{[typeLabel(a.type).toLowerCase(), a.provider_name, a.room_name].filter(Boolean).join(" · ")}</span></span>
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

/** The room for an appointment: this location's rooms in use (Treatment master > Rooms), or none. */
function RoomSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: rooms } = useFetch<TreatmentRoom[]>("/api/rooms");
  return (
    <Select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">No room</option>
      {rooms?.map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
    </Select>
  );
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
  const [f, setF] = useState({ date: "", time: "", minutes: "30", provider: "", type: "", reason: "", title: "", status: "", room: "" });
  const block = appt?.block;
  const writer = can("appointments.write");
  const canWrite = writer && !!appt && (!!block || appt.status === "SCHEDULED");
  // A completed visit can still be corrected (time, length, doctor, type, reason); its status stays Completed.
  const canEdit = canWrite || (writer && appt?.status === "COMPLETED");
  // Appointments booked online stay (cancel them instead) so the online system is told.
  const canDelete = writer && !!appt && (!!block || (!appt.external_source && ["SCHEDULED", "CANCELLED", "NO_SHOW"].includes(appt.status)));

  useEffect(() => {
    if (!appt) return;
    const s = new Date(appt.appointment_at);
    const t = setTimeout(() => {
      setEditing(false); setDeleting(false);
      setF({ date: ymd(s), time: hhmm(s), minutes: String(appt.duration_minutes), provider: appt.provider_user ?? "", type: appt.type ?? "", reason: appt.reason ?? "", title: appt.block?.title ?? "", status: appt.status, room: appt.room_id ?? "" });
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

  async function saveEdit() {
    if (!f.date || !f.time) return toast("Choose a date and time");
    const at = new Date(`${f.date}T${f.time}`);
    const changed = at.getTime() !== new Date(appt!.appointment_at).getTime();
    if (changed && !await confirmPast(at, "Move it there")) return;
    const when = at.toISOString();
    if (block) return put({ startsAt: when, durationMinutes: Number(f.minutes), providerUser: f.provider || null, kind: f.type, title: f.title, allowPast: changed && isPast(at) }, "Changes saved");
    const newStatus = f.status && f.status !== appt!.status ? f.status : undefined;
    if (newStatus && !await askConfirm(`Change ${appt!.name} from ${statusLabel(appt!.status)} to ${statusLabel(newStatus)}?`)) return;
    put({ appointmentAt: when, durationMinutes: Number(f.minutes), providerUser: f.provider || null, type: f.type || undefined, reason: f.reason, status: newStatus, roomId: f.room || null, allowPast: changed && isPast(at) }, "Changes saved");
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
          {!block && canWrite && <Button variant="danger" onClick={async () => { if (await askConfirm(`Cancel the appointment for ${appt.name}?`, { title: "Cancel appointment", confirmLabel: "Cancel appointment", danger: true })) put({ status: "CANCELLED" }, "Appointment cancelled"); }}>Cancel appointment</Button>}
          {canDelete && !deleting && <Button variant="danger" onClick={() => setDeleting(true)}>Delete</Button>}
          <span className="flex-1" />
          {!block && can("patients.view") && <Button onClick={openPatient}>Open patient</Button>}
          {canEdit && !editing && <Button onClick={() => setEditing(true)}>{canWrite ? "Edit / move" : "Edit"}</Button>}
          {!block && canWrite && <Button onClick={async () => { if (await askConfirm(`Record ${appt.name} as not attended?`, { confirmLabel: "No-show", danger: true })) put({ status: "NO_SHOW" }, "Recorded as no-show"); }}>No-show</Button>}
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
          ...(block ? [] : [[DoorOpen, "Room", appt.room_name || "Not set"]]),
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
      {editing && canEdit && (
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
            {!block && <Field label="Room"><RoomSelect value={f.room} onChange={v => setF(x => ({ ...x, room: v }))} /></Field>}
            {/* A completed visit marked by mistake can be moved to another status here. */}
            {!block && appt.status === "COMPLETED" && (
              <Field label="Status">
                <Select value={f.status} onChange={e => setF(x => ({ ...x, status: e.target.value }))}>
                  {["COMPLETED", "SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "NO_SHOW", "CANCELLED"].map(v => <option key={v} value={v}>{statusLabel(v)}</option>)}
                </Select>
              </Field>
            )}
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

/** A slot clicked on the calendar; newPatient opens the booking with the new-patient details already showing. */
type Slot = { date: string; time: string; provider: string; newPatient?: boolean };
/** Basic details for a patient registered while booking (the full record is completed later, e.g. on the tablet form). */
type NewPatient = { name: string; code: string; phone: string; age: string; place: string };
const BLANK_PATIENT: NewPatient = { name: "", code: DEFAULT_COUNTRY_CODE, phone: "", age: "", place: "" };

function BookingModal({ slot, onClose, onSaved, docs }: { slot: Slot | null; onClose: () => void; onSaved: () => void; docs: { id: string; name: string }[] }) {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  // Only who is open matters here: a refreshed chart must not restart a booking being filled in.
  const openId = patient?.patient_id, openName = patient?.name ?? "", openUhid = patient?.uhid ?? "";
  const [picked, setPicked] = useState<{ id: string; name: string; uhid: string } | null>(null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [np, setNp] = useState<NewPatient | null>(null);
  const [phoneSeen, setPhoneSeen] = useState(false);
  const [saving, setSaving] = useState(false);
  const canRegister = can("patients.register");
  const [f, setF] = useState({ date: "", time: "", minutes: "30", type: "CONSULTATION", provider: "", reason: "", title: "", every: "", count: "5", room: "" });
  const isBlock = (BLOCK_TYPES as readonly string[]).includes(f.type);

  useEffect(() => {
    if (!slot) return;
    const t = setTimeout(() => {
      setF({ date: slot.date, time: slot.time, minutes: "30", type: "CONSULTATION", provider: slot.provider, reason: "", title: "", every: "", count: "5", room: "" });
      setPicked(openId && !slot.newPatient ? { id: openId, name: openName, uhid: openUhid } : null);
      setNp(slot.newPatient ? { ...BLANK_PATIENT } : null);
      setPhoneSeen(false);
      setQ(""); setTerm("");
    }, 0);
    return () => clearTimeout(t);
  }, [slot, openId, openName, openUhid]);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data: results } = useFetch<PatientSummary[]>(slot && !picked && !np && !isBlock && can("patients.view") && term.length >= 2 ? `/api/patients?q=${encodeURIComponent(term)}` : null);

  /** Registers the new patient (after the duplicate warning). Returns the patient, or null when staff stop or it fails. */
  async function register(n: NewPatient): Promise<{ id: string; name: string; uhid: string } | null> {
    const name = n.name.trim().replace(/\s+/g, " ");
    const phone = joinPhone(n.code, n.phone);
    const params = new URLSearchParams({ name, dob: "", phone, email: "" });
    const found = await api<(PatientSummary & { reasons: string[] })[]>(`/api/patients/possible-duplicates?${params}`);
    if (found.length) {
      const list = found.slice(0, 3).map(p => `• ${p.name} (${p.uhid}): ${p.reasons.join(", ")}`).join("\n");
      if (!await askConfirm(`This patient may already be registered:\n\n${list}\n\nRegister a new patient anyway? Choose Cancel to search for the existing one.`)) return null;
    }
    const p = await api<Patient>("/api/patients", { body: { name, phone, ageYears: n.age.trim() === "" ? null : Number(n.age), address: n.place.trim() } });
    return { id: p.patient_id, name: p.name, uhid: p.uhid };
  }

  async function save() {
    if (saving) return;
    if (!isBlock && !picked && !np) return toast("Choose the patient");
    if (!isBlock && !picked && np) {
      if (!np.name.trim()) return toast("Enter the patient's name");
      // Only the name is required; a mobile number that is typed must still look right.
      const bad = np.phone.trim() ? phoneProblem(np.code, np.phone) : null;
      if (bad) { setPhoneSeen(true); return toast(bad); }
      if (np.age.trim() && !/^\d{1,3}$/.test(np.age.trim())) return toast("Age must be a whole number of years");
      if (np.age.trim() && Number(np.age) > 130) return toast("Check the age");
    }
    if (!f.date || !f.time) return toast("Choose a date and time");
    const when = new Date(`${f.date}T${f.time}`);
    if (!await confirmPast(when)) return;
    const allowPast = isPast(when);
    const count = Number(f.count);
    if (f.every && (!Number.isInteger(count) || count < 2 || count > 60)) return toast("Repeat between 2 and 60 times");
    const alsoAt = f.every ? repeatTimes(f.date, f.time, f.every, count) : undefined;
    setSaving(true);
    try {
      let who = picked;
      let registered = false;
      if (!isBlock && !who && np) {
        who = await register(np);
        if (!who) return;
        // Kept as the chosen patient: if the booking itself fails, trying again does not register them twice.
        setPicked(who); setNp(null); registered = true;
        announcePatientsChanged();
      }
      const r = isBlock
        ? await withClashCheck(c => api<{ created: number }>("/api/calendar-blocks", { body: { kind: f.type, title: f.title, startsAt: when.toISOString(), durationMinutes: Number(f.minutes), providerUser: f.provider || null, note: f.reason, alsoAt, allowPast, confirmClash: c } }))
        : await withClashCheck(c => api<{ created: number }>(`/api/patients/${who!.id}/appointments`, { body: { appointmentAt: when.toISOString(), durationMinutes: Number(f.minutes), type: f.type, reason: f.reason, providerUser: f.provider || null, roomId: f.room || null, alsoAt, allowPast, confirmClash: c } }));
      if (r === undefined) { if (registered) toast(`Registered ${who!.name} (${who!.uhid}); choose another time to book`); return; }
      toast(`${isBlock ? (f.title || typeLabel(f.type)) : `${registered ? `Registered ${who!.name} (${who!.uhid}) and booked` : `Booked ${who!.name}`}`} · ${f.time}${r.created > 1 ? ` · ${r.created} days` : ""}`);
      announcePatientsChanged();
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  const newMode = !isBlock && !picked && !!np;
  const phoneBad = np && np.phone.trim() ? phoneProblem(np.code, np.phone) : null;
  const setN = (k: keyof NewPatient) => (v: string) => setNp(x => (x ? { ...x, [k]: v } : x));
  return (
    <Modal open={!!slot} onClose={onClose} title={isBlock ? `Add ${typeLabel(f.type).toLowerCase()}` : newMode ? "New patient and appointment" : "Book an appointment"}
      description={newMode ? "Basic details are enough to book; the full record can be completed later (e.g. on the tablet form)." : "Fill in the details; the slot you clicked is already chosen."}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={saving}>{isBlock ? "Add" : newMode ? "Register and book" : "Book"}</Button></>}>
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
        <Field label={newMode ? "New patient" : "Patient"}>
          {newMode ? (
            <div className="space-y-3 rounded-xl border border-line p-3">
              <Field label="Name"><Input value={np!.name} onChange={e => setN("name")(e.target.value)} placeholder="First and last name" autoComplete="off" autoFocus /></Field>
              <Field label="Mobile number (optional)">
                <div className="flex gap-2">
                  <CountryCodeSelect value={np!.code} onChange={setN("code")} className="w-27 shrink-0" />
                  <Input type="tel" inputMode="tel" value={np!.phone} onChange={e => setN("phone")(e.target.value.replace(/[^\d\s()+/.-]/g, ""))} onBlur={() => setPhoneSeen(true)} placeholder="69 123 456" autoComplete="off" aria-invalid={phoneSeen && !!phoneBad} className={`min-w-0 flex-1 ${phoneSeen && phoneBad ? "border-red-500!" : ""}`} />
                </div>
                {phoneSeen && phoneBad && <p role="alert" className="mt-1 text-xs text-red-600">{phoneBad}</p>}
              </Field>
              <div className="grid grid-cols-[130px_1fr] gap-3">
                <Field label="Age (optional)"><Input inputMode="numeric" value={np!.age} onChange={e => setN("age")(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Years" autoComplete="off" /></Field>
                <Field label="Location (optional)"><Input value={np!.place} onChange={e => setN("place")(e.target.value)} placeholder="Town or city, e.g. Budva" autoComplete="off" /></Field>
              </div>
              <button type="button" onClick={() => setNp(null)} className="text-sm font-medium text-brand hover:underline">Search for an existing patient instead</button>
            </div>
          ) : picked ? (
            <div className="flex flex-wrap items-center gap-2"><b className="text-sm">{picked.name}</b><Pill>{picked.uhid}</Pill><Button onClick={() => setPicked(null)}>Change</Button>
              {/* The open patient is chosen first; a walk-in who is not registered yet can still be added here. */}
              {canRegister && <Button onClick={() => { setPicked(null); setNp({ ...BLANK_PATIENT }); }}><UserPlus size={15} className="mr-1.5 inline" />New patient</Button>}</div>
          ) : (
            <>
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, UHID or phone" aria-label="Search patient" autoFocus />
              {results && results.length > 0 && (
                <ul className="m-0 mt-1 max-h-44 list-none overflow-y-auto rounded-xl border border-line p-1">
                  {results.slice(0, 6).map(p => <li key={p.patient_id}><button type="button" onClick={() => setPicked({ id: p.patient_id, name: p.name, uhid: p.uhid })} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle"><b>{p.name}</b> <span className="text-muted">{p.uhid}</span></button></li>)}
                </ul>
              )}
              {results && !results.length && term.length >= 2 && <p className="mt-1 text-xs text-muted">No patients found.</p>}
              {canRegister && (
                <Button className="mt-2" onClick={() => setNp({ ...BLANK_PATIENT, name: /\d/.test(q) ? "" : q.trim() })}><UserPlus size={15} className="mr-1.5 inline" />New patient</Button>
              )}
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
        {!isBlock && <Field label="Room"><RoomSelect value={f.room} onChange={v => setF(x => ({ ...x, room: v }))} /></Field>}
      </div>
      <RepeatFields every={f.every} count={f.count} onChange={(every, count) => setF(x => ({ ...x, every, count }))} />
      <Field label={isBlock ? "Note" : "Reason"}><Input value={f.reason} onChange={e => setF(x => ({ ...x, reason: e.target.value }))} /></Field>
    </Modal>
  );
}
