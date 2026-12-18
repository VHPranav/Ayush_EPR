"use client";

import { useState, type FormEvent } from "react";
import { Copy, Plus, X } from "lucide-react";
import { askConfirm } from "@/components/confirm-dialog";

type Period = { starts: string; ends: string };
type Hours = Period & { weekday: number; is_break: boolean };
type TimeOff = Period & { reason?: string };
export type Doctor = {
  id: string;
  name: string;
  speciality: string | null;
  fee_minor: number | null;
  slot_minutes: number | null;
  notice_minutes: number | null;
  horizon_days: number | null;
  hours: Hours[];
  leave: TimeOff[];
};
export type Schedule = {
  timezone: string;
  speciality: string;
  fee_minor: number;
  slot_minutes: number;
  notice_minutes: number;
  horizon_days: number;
  hours: Hours[];
  leave: TimeOff[];
};
type Day = { available: boolean; hours: Period[]; breaks: Period[] };
type LeaveDraft = { first: string; last: string; reason: string; original?: TimeOff };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DEFAULT_HOURS = { starts: "09:00", ends: "17:00" };
const DEFAULT_BREAK = { starts: "13:00", ends: "14:00" };
const SLOT_OPTIONS = [10, 15, 20, 30, 45, 60];
const HORIZON_OPTIONS = [7, 14, 30, 60, 90];
const PRESETS: { label: string; days: number; hours: Period }[] = [
  { label: "Mon–Fri, 9–5", days: 5, hours: { starts: "09:00", ends: "17:00" } },
  { label: "Mon–Sat, 9–7", days: 6, hours: { starts: "09:00", ends: "19:00" } },
];
const pad = (value: number) => String(value).padStart(2, "0");
const minutes = (value: string) => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};

function weeklyHours(doctor: Doctor): Day[] {
  return DAYS.map((_, index) => {
    const periods = doctor.hours.filter(period => period.weekday === (index + 1) % 7)
      .sort((a, b) => a.starts.localeCompare(b.starts));
    const format = ({ starts, ends }: Period) => ({ starts: starts.slice(0, 5), ends: ends.slice(0, 5) });
    const hours = periods.filter(period => !period.is_break).map(format);
    return {
      available: hours.length > 0,
      hours: hours.length ? hours : [DEFAULT_HOURS],
      breaks: periods.filter(period => period.is_break).map(format),
    };
  });
}

function displayTime(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 || 12}${minute ? `:${pad(minute)}` : ""} ${hour < 12 ? "AM" : "PM"}`;
}

function summary(days: Day[]) {
  const groups: { first: number; last: number; hours: string }[] = [];
  days.forEach((day, index) => {
    if (!day.available) return;
    const hours = day.hours.map(({ starts, ends }) => `${displayTime(starts)}–${displayTime(ends)}`).join(", ");
    const previous = groups.at(-1);
    if (previous && previous.last === index - 1 && previous.hours === hours) previous.last = index;
    else groups.push({ first: index, last: index, hours });
  });
  return groups.map(({ first, last, hours }) => {
    const start = DAYS[first].slice(0, 3);
    return `${first === last ? start : `${start}–${DAYS[last].slice(0, 3)}`} ${hours}`;
  }).join(" · ");
}

function slotsPerDay(day: Day, slot: number) {
  const open = day.hours.reduce((total, { starts, ends }) => total + Math.max(0, minutes(ends) - minutes(starts)), 0);
  const closed = day.breaks.reduce((total, { starts, ends }) => total + Math.max(0, minutes(ends) - minutes(starts)), 0);
  return Math.max(0, Math.floor((open - closed) / slot));
}

function clinicDateFormatter(timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  return (instant: number) => {
    const parts = formatter.formatToParts(instant);
    return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
  };
}

function startOfDay(date: string, timezone: string) {
  // Find the first instant in the requested clinic date, including timezone changes at midnight.
  const utc = Date.parse(`${date}T00:00:00Z`);
  const localDate = clinicDateFormatter(timezone);
  let low = utc - 36 * 60 * 60_000;
  let high = utc + 36 * 60 * 60_000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (localDate(mid) < date) low = mid + 1;
    else high = mid;
  }
  return new Date(low).toISOString();
}

function leaveDraft(leave: TimeOff[], timezone: string): LeaveDraft[] {
  const localDate = clinicDateFormatter(timezone);
  return [...leave].sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts)).map(period => ({
    first: localDate(Date.parse(period.starts)),
    last: localDate(Date.parse(period.ends) - 1),
    reason: period.reason ?? "",
    original: period,
  }));
}

function toTimeOff(entry: LeaveDraft, timezone: string): TimeOff {
  const reason = entry.reason.trim();
  if (entry.original) return { ...entry.original, reason };
  const afterLast = new Date(`${entry.last || entry.first}T00:00:00Z`);
  afterLast.setUTCDate(afterLast.getUTCDate() + 1);
  return {
    starts: startOfDay(entry.first, timezone),
    ends: startOfDay(afterLast.toISOString().slice(0, 10), timezone),
    reason,
  };
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function dayError(day: Day) {
  if (!day.available) return;
  if (day.hours.some(({ starts, ends }) => !starts || !ends || ends <= starts)) return "End time must be after start time.";
  if (day.breaks.some(({ starts, ends }) =>
    !starts || !ends || ends <= starts || !day.hours.some(hours => starts >= hours.starts && ends <= hours.ends)
  )) return "Break must be inside working hours.";
}

function validationMessage(days: Day[], leave: LeaveDraft[]) {
  const index = days.findIndex(day => dayError(day));
  if (index >= 0) return `${DAYS[index]}: ${dayError(days[index])}`;
  const newDates = leave.filter(entry => !entry.original).map(entry => entry.first);
  if (new Set(newDates).size !== newDates.length) return "Combine time off entries that start on the same date.";
}

function TimeRange({ context, period, onChange }: {
  context: string; period: Period; onChange: (period: Period) => void;
}) {
  return <span className="availability-range">
    <input type="time" step={300} aria-label={`${context} start`} value={period.starts}
      onChange={event => onChange({ ...period, starts: event.target.value })}/>
    <span aria-hidden="true">–</span>
    <input type="time" step={300} aria-label={`${context} end`} value={period.ends}
      onChange={event => onChange({ ...period, ends: event.target.value })}/>
  </span>;
}

export function DoctorAvailability({ doctors, timezone, onSave }: {
  doctors: Doctor[]; timezone: string; onSave: (id: string, schedule: Schedule) => Promise<Doctor>;
}) {
  const [selectedId, setSelectedId] = useState("");
  const doctor = doctors.find(item => item.id === selectedId) ?? doctors[0];
  return <section className="waflo-card availability-card" aria-labelledby="availability-title">
    <div>
      <h2 id="availability-title">Doctor Availability</h2>
      <p>Turn on the days a doctor works and set their hours. Patients can only book inside these times.</p>
    </div>
    {doctor
      ? <Editor key={doctor.id} doctor={doctor} timezone={timezone} doctors={doctors} onSelect={setSelectedId} onSave={onSave}/>
      : <p>Add an eligible doctor in AYUSH to set their availability.</p>}
  </section>;
}

function Editor({ doctor, timezone, doctors, onSelect, onSave }: {
  doctor: Doctor; timezone: string; doctors: Doctor[]; onSelect: (id: string) => void;
  onSave: (id: string, schedule: Schedule) => Promise<Doctor>;
}) {
  const savedSlot = doctor.slot_minutes ?? 30;
  const savedHorizon = doctor.horizon_days ?? 60;
  const [days, setDays] = useState(() => weeklyHours(doctor));
  const [slot, setSlot] = useState(savedSlot);
  const [horizon, setHorizon] = useState(savedHorizon);
  const [leave, setLeave] = useState(() => leaveDraft(doctor.leave, timezone));
  const [newLeave, setNewLeave] = useState<LeaveDraft>();
  const [undo, setUndo] = useState<{ text: string; days: Day[] }>();
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const [saving, setSaving] = useState(false);
  const savedDays = weeklyHours(doctor);
  const savedLeave = leaveDraft(doctor.leave, timezone);
  const dirty = JSON.stringify([days, slot, horizon, leave])
    !== JSON.stringify([savedDays, savedSlot, savedHorizon, savedLeave]);
  const workingDays = days.filter(day => day.available);
  const weekSummary = summary(days);
  const slots = workingDays.length ? Math.round(workingDays.reduce((total, day) => total + slotsPerDay(day, slot), 0) / workingDays.length) : 0;

  function updateDays(next: Day[], undoText?: string) {
    setUndo(undoText ? { text: undoText, days } : undefined);
    setDays(next);
    setNotice(undefined);
  }

  function changeDay(index: number, changes: Partial<Day>) {
    updateDays(days.map((day, i) => i === index ? { ...day, ...changes } : day));
  }

  function applyPreset(preset: typeof PRESETS[number]) {
    updateDays(DAYS.map((_, index) => ({ available: index < preset.days, hours: [preset.hours], breaks: [] })),
      `Applied ${preset.label}.`);
  }

  function copyToOthers(source: number) {
    const others = days.filter((day, index) => day.available && index !== source).length;
    if (!others) {
      setNotice({ text: "Turn on the other days first, then copy.", error: true });
      return;
    }
    updateDays(days.map((day, index) => day.available && index !== source
      ? { available: true, hours: days[source].hours, breaks: days[source].breaks } : day),
    `Copied ${DAYS[source]} to ${others} other day${others === 1 ? "" : "s"}.`);
  }

  function cancel() {
    setDays(savedDays);
    setSlot(savedSlot);
    setHorizon(savedHorizon);
    setLeave(savedLeave);
    setNewLeave(undefined);
    setUndo(undefined);
    setNotice(undefined);
  }

  function addLeave() {
    if (!newLeave?.first) {
      setNotice({ text: "Pick a start date for the time off.", error: true });
      return;
    }
    if (newLeave.last && newLeave.last < newLeave.first) {
      setNotice({ text: "Time off must end on or after the start date.", error: true });
      return;
    }
    setLeave(items => [...items, newLeave].sort((a, b) => a.first.localeCompare(b.first)));
    setNewLeave(undefined);
    setNotice(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !dirty) return;
    const error = validationMessage(days, leave);
    if (error) {
      setNotice({ text: error, error: true });
      return;
    }
    setSaving(true);
    setNotice(undefined);
    setUndo(undefined);
    try {
      const hours = days.flatMap(({ available, hours, breaks }, index) => available ? [
        ...hours.map(period => ({ ...period, weekday: (index + 1) % 7, is_break: false })),
        ...breaks.map(period => ({ ...period, weekday: (index + 1) % 7, is_break: true })),
      ] : []);
      const saved = await onSave(doctor.id, {
        timezone, speciality: doctor.speciality ?? "", fee_minor: doctor.fee_minor ?? 0,
        slot_minutes: slot, notice_minutes: doctor.notice_minutes ?? 0,
        horizon_days: horizon, hours, leave: leave.map(entry => toTimeOff(entry, timezone)),
      });
      // Remounting would discard focus. Normalize against the values just accepted by the server instead.
      setDays(weeklyHours(saved));
      setLeave(leaveDraft(saved.leave, timezone));
      setNotice({ text: "Availability saved.", error: false });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Couldn’t save availability. Try again.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return <form className="availability-form" onSubmit={submit}>
    <fieldset disabled={saving} className="availability-fields">
      <div className="availability-toolbar">
        <label>Doctor<select value={doctor.id} onChange={async event => {
          const id = event.target.value;
          if (!dirty || await askConfirm("Discard unsaved availability changes?", { confirmLabel: "Discard", danger: true })) onSelect(id);
        }}>{doctors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Appointment length<select value={slot} onChange={event => setSlot(Number(event.target.value))}>
          {[...new Set([...SLOT_OPTIONS, slot])].sort((a, b) => a - b).map(length =>
            <option key={length} value={length}>{length} min</option>)}
        </select></label>
        <label>Patients can book up to<select value={horizon} onChange={event => setHorizon(Number(event.target.value))}>
          {[...new Set([...HORIZON_OPTIONS, horizon])].sort((a, b) => a - b).map(length =>
            <option key={length} value={length}>{length} days ahead</option>)}
        </select></label>
      </div>

      <div className="availability-week-head">
        <h3>Weekly hours <span className="waflo-hint">· clinic time, {timezone.replaceAll("_", " ")}</span></h3>
        <div className="availability-presets">
          <span className="waflo-hint">Quick fill:</span>
          {PRESETS.map(preset => <button type="button" key={preset.label} onClick={() => applyPreset(preset)}>{preset.label}</button>)}
          <button type="button" onClick={() => updateDays(days.map(day => ({ ...day, available: false })), "Cleared all days.")}>Clear all</button>
        </div>
      </div>

      <ul className="availability-week">
        {days.map((day, index) => {
          const error = dayError(day);
          return <li className="availability-day" key={DAYS[index]} data-off={!day.available} data-error={Boolean(error)}>
            <label className="availability-switch">
              <input type="checkbox" role="switch" aria-label={`${DAYS[index]} available`} checked={day.available}
                onChange={event => changeDay(index, { available: event.target.checked })}/>
              <span className="availability-track" aria-hidden="true"/>
              <span className="availability-day-name">{DAYS[index].slice(0, 3)}</span>
            </label>
            {day.available ? <>
              <div className="availability-times">
                {day.hours.map((period, i) => <TimeRange key={i} period={period} context={`${DAYS[index]} hours`}
                  onChange={value => changeDay(index, { hours: day.hours.map((entry, j) => j === i ? value : entry) })}/>)}
              </div>
              <div className="availability-break">
                {day.breaks.map((period, i) => <span className="availability-break-chip" key={i}>
                  <span className="waflo-hint">Break</span>
                  <TimeRange period={period} context={`${DAYS[index]} break`}
                    onChange={value => changeDay(index, { breaks: day.breaks.map((entry, j) => j === i ? value : entry) })}/>
                  <button type="button" className="availability-icon" aria-label={`Remove ${DAYS[index]} break`}
                    onClick={() => changeDay(index, { breaks: day.breaks.filter((_, j) => j !== i) })}><X size={16}/></button>
                </span>)}
                {!day.breaks.length && <button type="button" className="availability-link"
                  onClick={() => changeDay(index, { breaks: [DEFAULT_BREAK] })}><Plus size={14}/>Break</button>}
              </div>
              <button type="button" className="availability-icon" title="Copy these hours to the other working days"
                aria-label={`Copy ${DAYS[index]} hours to other working days`} onClick={() => copyToOthers(index)}><Copy size={16}/></button>
              {error && <p className="availability-row-error" role="alert">{error}</p>}
            </> : <span className="availability-off">Off</span>}
          </li>;
        })}
      </ul>

      <p className="availability-summary">
        {weekSummary ? <>{weekSummary} · {slot}-min slots · about {slots} appointments a day</> : "No working days yet. Use Quick fill or turn on a day."}
      </p>
      {undo && <p className="availability-undo" role="status">{undo.text}
        <button type="button" className="availability-link" onClick={() => { setDays(undo.days); setUndo(undefined); }}>Undo</button>
      </p>}

      <div className="availability-leave">
        <h3>Time off / Holidays</h3>
        <div className="availability-leave-list">
          {!leave.length && !newLeave && <span className="waflo-hint">No time off scheduled.</span>}
          {leave.map((entry, index) => <span className="availability-chip" key={`${entry.first}-${index}`}>
            {formatDate(entry.first)}{entry.last && entry.last !== entry.first ? ` – ${formatDate(entry.last)}` : ""}
            {entry.reason && <span className="waflo-hint"> · {entry.reason}</span>}
            <button type="button" className="availability-icon" aria-label={`Remove time off from ${entry.first}`}
              onClick={() => setLeave(items => items.filter((_, i) => i !== index))}><X size={14}/></button>
          </span>)}
          {!newLeave && <button type="button" className="availability-link"
            onClick={() => setNewLeave({ first: "", last: "", reason: "" })}><Plus size={14}/>Add time off</button>}
        </div>
        {newLeave && <div className="availability-leave-form">
          <label>From<input type="date" value={newLeave.first}
            onChange={event => setNewLeave({ ...newLeave, first: event.target.value })}/></label>
          <label>To (optional)<input type="date" min={newLeave.first || undefined} value={newLeave.last}
            onChange={event => setNewLeave({ ...newLeave, last: event.target.value })}/></label>
          <label>Reason (optional)<input value={newLeave.reason} maxLength={200} placeholder="e.g. Holiday"
            onChange={event => setNewLeave({ ...newLeave, reason: event.target.value })}/></label>
          <button type="button" onClick={addLeave}>Add</button>
          <button type="button" className="availability-link" onClick={() => setNewLeave(undefined)}>Cancel</button>
        </div>}
      </div>
    </fieldset>

    <div className="availability-save">
      {notice && <p role={notice.error ? "alert" : "status"} className="waflo-notice" data-error={notice.error}>{notice.text}</p>}
      <div className="waflo-actions">
        <button type="button" disabled={saving || !dirty} onClick={cancel}>Cancel</button>
        <button className="waflo-primary" disabled={!dirty || saving}>{saving ? "Saving…" : "Save changes"}</button>
      </div>
    </div>
  </form>;
}
