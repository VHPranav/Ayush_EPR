"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { MoreHorizontal, Search, X } from "lucide-react";
import { usePatient } from "@/lib/patient";
import { LAST_CLOSED_KEY } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { actionLabel } from "@/lib/audit-labels";
import { errMsg, fmtDateTime } from "@/lib/format";
import { useFetch } from "@/lib/use-fetch";
import type { PatientSummary } from "@/lib/types";

const controlBase =
  "w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted " +
  "focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted";
const control = (invalid?: boolean) =>
  `${controlBase} ${invalid ? "border-danger focus:border-danger focus:ring-danger-soft" : "border-line-strong focus:border-brand focus:ring-brand-ring"}`;
/** A field's own error, under it (red). Stays until the field is fixed. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return <span id={id} className="mt-1 block text-sm text-danger">{children}</span>;
}

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h1 className="m-0 text-[28px] font-semibold leading-9 tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ title, aside, children, bodyClass = "px-4 py-4", className = "mb-3", id }: { title?: string; aside?: ReactNode; children: ReactNode; bodyClass?: string; className?: string; id?: string }) {
  return (
    <section id={id} className={`${className} overflow-hidden rounded-2xl bg-white shadow-card`}>
      {title && (
        <div className="flex items-center justify-between gap-3 px-4 pb-0.5 pt-4">
          <h3 className="m-0 text-lg font-semibold text-ink">{title}</h3>
          {aside}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

type Tone = "gray" | "green" | "red" | "amber" | "lavender" | "lime" | "rose" | "sky";
const tones: Record<Tone, string> = {
  gray: "bg-hover text-ink-2",
  green: "bg-good-soft text-good",
  red: "bg-danger-soft text-danger",
  amber: "bg-warn-soft text-warn",
  lavender: "bg-[#ece9fb] text-[#5a49c2]",
  lime: "bg-[#eef5d3] text-[#566b0f]",
  rose: "bg-[#fde8f0] text-[#b0305c]",
  sky: "bg-[#e2f0fd] text-[#23659c]",
};
export function Pill({ children, tone = "green" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-8 text-center text-sm text-muted">{children}</div>;
}

export function Grid({ cols, children }: { cols: 2 | 3 | 4; children: ReactNode }) {
  // Two columns on medium screens, the full count only on wide ones, so date/time/select boxes stay readable.
  const c = { 2: "md:grid-cols-2", 3: "md:grid-cols-2 xl:grid-cols-3", 4: "md:grid-cols-2 xl:grid-cols-4" }[cols];
  return <div className={`grid grid-cols-1 gap-3 ${c}`}>{children}</div>;
}

export function Field({ label, children, error, errorId }: { label: string; children: ReactNode; error?: string | null; errorId?: string }) {
  return (
    <label className="my-1.5 block">
      <span className="mb-1 block text-sm font-medium text-ink-2">{label}</span>
      {children}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </label>
  );
}

type Invalid = { invalid?: boolean };

export const Input = ({ className = "", invalid, ...p }: InputHTMLAttributes<HTMLInputElement> & Invalid) => <input className={`${control(invalid)} ${className}`} aria-invalid={invalid || undefined} {...p} />;
export const Select = ({ className = "", invalid, ...p }: SelectHTMLAttributes<HTMLSelectElement> & Invalid) => <select className={`${control(invalid)} ${className}`} aria-invalid={invalid || undefined} {...p} />;
/** A box with `[field-sizing:content]` grows with its text. Chrome and Edge do that in CSS; elsewhere (Firefox, older
 *  Safari) the height is set from the text after each change. A max-h-… class still caps it (then it scrolls). */
const GROWS = "[field-sizing:content]";
const cssGrows = () => { try { return CSS.supports("field-sizing", "content"); } catch { return true; } };
export function Textarea({ className = "", invalid, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & Invalid) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const grows = className.includes(GROWS);
  useEffect(() => {
    const el = ref.current;
    if (!grows || !el || cssGrows()) return;
    const fit = () => { el.style.height = "auto"; el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`; };
    fit();
    // The width can still change after the first paint (layout, window resize), which changes how the text wraps.
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fit(); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [grows, p.value]);
  const minH = className.includes("min-h-") ? "" : "min-h-[88px]";
  return <textarea ref={ref} className={`${control(invalid)} ${minH} ${className}`} aria-invalid={invalid || undefined} {...p} />;
}

/** Input / Select / Textarea wrapped with a label, bound to a string. */
/** With `error`, the message shows under the field, which is outlined red and marked invalid for screen readers. */
export function TextField({ label, value, onChange, error, ...p }: { label: string; value: string; onChange: (v: string) => void; error?: string | null } & Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  const errorId = useId();
  return (
    <Field label={label} error={error} errorId={errorId}>
      <Input value={value} onChange={e => onChange(e.target.value)} invalid={!!error} aria-describedby={error ? errorId : undefined} {...p} />
    </Field>
  );
}
export function AreaField({ label, value, onChange, ...p }: { label: string; value: string; onChange: (v: string) => void } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  return <Field label={label}><Textarea value={value} onChange={e => onChange(e.target.value)} {...p} /></Field>;
}
/** U-05: for short clinical text (Vikriti, Dhatu, Nadi…). Starts one line high like a text box, wraps and grows as
 *  the text gets longer (up to about ten lines, then scrolls), so nothing is cut off. Enter adds a new line. */
export function GrowField({ label, value, onChange, ...p }: { label: string; value: string; onChange: (v: string) => void } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value">) {
  return <Field label={label}><Textarea rows={1} value={value} onChange={e => onChange(e.target.value)} className={`min-h-0 max-h-[240px] resize-none ${GROWS}`} {...p} /></Field>;
}
export function SelectField({ label, value, onChange, options, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: readonly string[]; placeholder?: string }) {
  return (
    <Field label={label}>
      <Select value={value} onChange={e => onChange(e.target.value)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(o => <option key={o}>{o}</option>)}
      </Select>
    </Field>
  );
}

type Variant = "default" | "primary" | "danger" | "dangerSolid";
export function Button({ variant = "default", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const v = {
    default: "border-line-strong bg-white text-ink hover:bg-subtle",
    primary: "border-brand bg-brand text-white shadow-xs hover:border-brand-hover hover:bg-brand-hover",
    danger: "border-[#f0c4c1] bg-white text-danger hover:bg-danger-soft",
    dangerSolid: "border-danger bg-danger text-white hover:brightness-95",
  }[variant];
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}
      {...p}
    />
  );
}

/** Rounded header bar and rounded hover rows (border-separate so the corners can be rounded). */
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-y-1 text-sm">
        <thead>
          <tr>
            {head.map(h => (
              <th key={h} className="bg-subtle px-4 py-3 text-left text-sm font-medium text-muted first:rounded-l-xl last:rounded-r-xl">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:hover>td]:bg-subtle [&>tr>td:first-child]:rounded-l-xl [&>tr>td:last-child]:rounded-r-xl">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children }: { children?: ReactNode }) => <td className="px-4 py-3.5 text-left align-middle text-ink-2 first:font-medium first:text-ink">{children}</td>;

const AVATAR_TONES = [
  "bg-[#ece9fb] text-[#5a49c2]", "bg-[#eef5d3] text-[#566b0f]", "bg-[#fde8f0] text-[#b0305c]",
  "bg-[#e2f0fd] text-[#23659c]", "bg-[#fff0d6] text-[#9a5a06]", "bg-brand-soft text-brand",
];
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("");
  const tone = AVATAR_TONES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR_TONES.length];
  return (
    <span style={{ width: size, height: size, fontSize: size * 0.38 }} className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${tone}`} aria-hidden>
      {initials || "?"}
    </span>
  );
}

/** Age in whole years from a "YYYY-MM-DD" date of birth. */
export function ageOf(dob: string | null) {
  const m = dob && /^(\d{4})-(\d{2})-(\d{2})/.exec(dob);
  if (!m) return null;
  const now = new Date();
  let a = now.getFullYear() - +m[1];
  if (now.getMonth() + 1 < +m[2] || (now.getMonth() + 1 === +m[2] && now.getDate() < +m[3])) a--;
  return a >= 0 ? a : null;
}

/** Shown on a patient page the signed-in role may read but not change, so a missing form or greyed-out fields is explained. */
export function ViewOnly({ what }: { what?: string }) {
  return (
    <div role="note" className="mb-3 rounded-xl bg-subtle px-4 py-3 text-sm text-ink-2">
      <b className="text-ink">View only.</b> Your role can read {what ?? "this page"} but cannot change anything here.
    </div>
  );
}

/** Wraps pages that need an open patient; replaces the old "Open a patient first" toast. */
export function RequirePatient({ children }: { children: ReactNode }) {
  const { patient, markDirty } = usePatient();
  if (patient) return <div key={patient.patient_id} onChangeCapture={markDirty}>{children}</div>;
  return <ChoosePatient />;
}

/** A patient the signed-in user worked on lately (GET /api/activity/mine). */
interface RecentWork { patient_id: string; name: string; uhid: string; last_at: string; last_action: string; last_change: string | null; last_change_at: string | null }

/**
 * A patient page opened with no patient (a link, a bookmark, a new tab; T-17): the patient last closed in this tab and
 * the user's own recent patients, one click to open each here. Never opens one by itself (a shared computer).
 */
interface TodayVisit { appointment_id: string; patient_id: string; appointment_at: string; type: string | null; status: string; provider_name: string | null; name: string; uhid: string }
const VISIT_STATUS: Record<string, { label: string; tone: Tone }> = {
  SCHEDULED: { label: "Expected", tone: "gray" }, CHECKED_IN: { label: "Waiting", tone: "amber" },
  IN_CONSULTATION: { label: "With doctor", tone: "sky" }, COMPLETED: { label: "Done", tone: "green" }, NO_SHOW: { label: "No-show", tone: "red" },
};
const hm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** One patient to pick: a large card with the avatar, name, number and a line about why it is listed. */
function PickCard({ name, uhid, line, aside, onPick }: { name: string; uhid: string; line: string; aside?: ReactNode; onPick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onPick} className="flex w-full items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-left transition-colors hover:border-brand hover:bg-subtle">
        <Avatar name={name} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink">{name}</span>
          <span className="block truncate text-xs text-muted"><b className="font-semibold text-ink-2">{uhid}</b> · {line}</span>
        </span>
        {aside && <span className="shrink-0">{aside}</span>}
      </button>
    </li>
  );
}
const PICK_GRID = "m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3";

/** U-09: shown on a patient page with no patient open. A search box, today's patients and your recent patients as
 *  large cards; one click opens that patient on the same page. It never opens a patient by itself.
 *  `compact`: the search box only, without its own card (inside another card, e.g. the Room schedule booking form). */
export function ChoosePatient({ title = "Open a patient first", hint, compact = false }: { title?: string; hint?: string; compact?: boolean } = {}) {
  const { can } = useAuth();
  const { open } = usePatient();
  const canToday = can("appointments.read");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 220); return () => clearTimeout(t); }, [q]);
  const searching = term.length >= 2;
  // Today's range is set after mounting (the time zone is the browser's).
  const [range, setRange] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const from = new Date(); from.setHours(0, 0, 0, 0);
      const to = new Date(from); to.setDate(to.getDate() + 1);
      setRange(`from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const found = useFetch<PatientSummary[]>(can("patients.view") && searching ? `/api/patients?q=${encodeURIComponent(term)}` : null);
  const today = useFetch<TodayVisit[]>(canToday && range && !searching && !compact ? `/api/appointments?${range}` : null);
  const recent = useFetch<RecentWork[]>(can("patients.view") && !searching && !compact ? "/api/activity/mine" : null);
  const [last, setLast] = useState<{ id: string; name: string; uhid: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { try { const v = sessionStorage.getItem(LAST_CLOSED_KEY); setLast(v ? JSON.parse(v) : null); } catch {} }, 0);
    return () => clearTimeout(t);
  }, []);
  const pick = (id: string) => { setError(""); open(id).catch(e => setError(errMsg(e))); };
  const visits = (today.data ?? []).filter(a => a.status !== "CANCELLED").sort((a, b) => a.appointment_at.localeCompare(b.appointment_at));
  const list = (recent.data ?? []).filter(r => r.patient_id !== last?.id).slice(0, 6);
  const body = (
    <>
      <h2 className={`m-0 font-semibold text-ink ${compact ? "text-base" : "text-lg"}`}>{title}</h2>
      <p className="m-0 mt-1 text-sm text-muted">
        {hint ?? (compact ? "Find the patient here; the form opens for them." : "Find the patient here, or pick one of today's or your recent patients. The page opens for that patient.")}
      </p>
      <label className="mt-4 flex max-w-xl items-center gap-2 rounded-xl border border-line-strong bg-white px-3.5 py-2.5 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-ring">
        <Search size={18} className="shrink-0 text-muted" aria-hidden />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" aria-label="Find a patient by name, phone or patient number"
          placeholder="Name, phone or patient number (e.g. 4080/2026)" className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none" />
      </label>
      {error && <FieldError>{error}</FieldError>}

      {searching ? (
        <div className="mt-4">
          {found.error ? <Empty>Could not load: {found.error}</Empty> : found.loading || !found.data ? <Empty>Searching…</Empty>
            : !found.data.length ? <Empty>No patient found for &ldquo;{term}&rdquo;.</Empty> : (
              <ul className={PICK_GRID}>
                {found.data.slice(0, 12).map(p => (
                  <PickCard key={p.patient_id} name={p.name} uhid={p.uhid} onPick={() => pick(p.patient_id)}
                    line={[p.sex, p.phone, p.other_location].filter(Boolean).join(" · ") || "Patient"} />
                ))}
              </ul>
            )}
          {(found.data?.length ?? 0) > 12 && <p className="m-0 mt-2 text-sm text-muted">Showing the first 12. Type more of the name to narrow it down.</p>}
        </div>
      ) : compact ? null : (
        <>
          {last && (
            <div className="mt-4">
              <Button variant="primary" onClick={() => pick(last.id)}>Open {last.name} ({last.uhid}) again</Button>
            </div>
          )}
          {canToday && (
            <section className="mt-5">
              <h3 className="m-0 mb-2 text-xs font-medium uppercase tracking-wider text-muted">Today&apos;s patients{visits.length ? ` · ${visits.length}` : ""}</h3>
              {today.error ? <p className="m-0 text-sm text-muted">Could not load: {today.error}</p>
                : !today.data ? <p className="m-0 text-sm text-muted">Loading…</p>
                : !visits.length ? <p className="m-0 text-sm text-muted">No appointments today.</p> : (
                  <ul className={PICK_GRID}>
                    {visits.slice(0, 12).map(a => {
                      const st = VISIT_STATUS[a.status] ?? { label: a.status.toLowerCase(), tone: "gray" as Tone };
                      return (
                        <PickCard key={a.appointment_id} name={a.name} uhid={a.uhid} onPick={() => pick(a.patient_id)}
                          line={[hm(a.appointment_at), a.type?.toLowerCase().replace(/_/g, " "), a.provider_name].filter(Boolean).join(" · ")}
                          aside={<Pill tone={st.tone}>{st.label}</Pill>} />
                      );
                    })}
                  </ul>
                )}
              {visits.length > 12 && <p className="m-0 mt-2 text-sm"><Link href="/queue" className="font-semibold text-brand underline">All {visits.length} in the Waiting room</Link></p>}
            </section>
          )}
          {list.length > 0 && (
            <section className="mt-5">
              <h3 className="m-0 mb-2 text-xs font-medium uppercase tracking-wider text-muted">Your recent patients · 14 days</h3>
              <ul className={PICK_GRID}>
                {list.map(r => (
                  <PickCard key={r.patient_id} name={r.name} uhid={r.uhid} onPick={() => pick(r.patient_id)}
                    line={`${actionLabel(r.last_change ?? r.last_action)} · ${fmtDateTime(r.last_change_at ?? r.last_at)}`} />
                ))}
              </ul>
            </section>
          )}
          <p className="m-0 mt-5 text-sm text-muted">
            Not here? <Link href="/reception" className="font-semibold text-brand underline">Go to Patients</Link> to see the full directory or register a new patient.
          </p>
        </>
      )}
    </>
  );
  return compact ? <div>{body}</div> : <Card>{body}</Card>;
}

/** Renders a loaded list, or the loading / error / empty state. */
export function DataList<T>({ items, loading, error, empty, render }: {
  items: T[] | null; loading: boolean; error: string; empty: string; render: (item: T, i: number) => ReactNode;
}) {
  if (error) return <Empty>Could not load: {error}</Empty>;
  if (loading) return <Empty>Loading…</Empty>;
  if (!items?.length) return <Empty>{empty}</Empty>;
  return <>{items.map((it, i) => render(it, i))}</>;
}

/** Headline-number card: label, big value, optional delta chip and footer content. */
/** With `href` the whole tile is a link to the page behind the number (U-08); its hint must then hold no links. */
export function StatCard({ label, value, hint, children, href }: { label: string; value: ReactNode; hint?: ReactNode; children?: ReactNode; href?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 text-base font-semibold text-ink">
        {label}
        {href && <span aria-hidden className="text-muted transition-colors group-hover:text-brand">›</span>}
      </div>
      <div className="mt-5 text-[32px] font-semibold leading-9 tracking-tight text-ink">{value}</div>
      {hint && <div className="mt-3 flex items-center gap-2 text-sm text-muted">{hint}</div>}
      {children}
    </>
  );
  return href ? (
    <Link href={href} className="group block rounded-2xl bg-white p-6 shadow-card ring-brand/30 transition-shadow hover:shadow-pop hover:ring-1 focus-visible:outline-none focus-visible:ring-2">{body}</Link>
  ) : (
    <section className="rounded-2xl bg-white p-6 shadow-card">{body}</section>
  );
}

/** Modal dialog built on the native <dialog> element (focus trap, Esc to close). Children mount only while open, so forms reset. */
export function Modal({ open, onClose, title, description, children, footer, width = "max-w-lg" }: {
  open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; width?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={e => { if (e.target === ref.current) onClose(); }}
      className={`m-auto w-[calc(100%-2rem)] ${width} rounded-3xl bg-white p-0 text-ink shadow-pop backdrop:bg-ink/40`}
    >
      {open && (
        <div>
          <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
            <div>
              <h2 className="m-0 text-xl font-semibold text-ink">{title}</h2>
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="-m-1 rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"><X size={18} /></button>
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-6 pb-5">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export type RowMenuItem = { label: string; onClick: () => void; danger?: boolean; disabled?: boolean; hidden?: boolean };
/**
 * U-11: a row's less common and destructive actions (Remove, Void, Archive …) behind a "⋯" button, so they do not sit
 * beside Edit at the same weight. The menu is fixed to the viewport, so a table's scroll box does not clip it.
 */
export function RowMenu({ items, label = "More actions" }: { items: RowMenuItem[]; label?: string }) {
  const shown = items.filter(i => !i.hidden);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const away = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); btn.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    const t = setTimeout(() => menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus(), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true);
    };
  }, [pos]);
  if (!shown.length) return null;
  const toggle = () => {
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    const w = 264, h = shown.length * 40 + 12;
    setPos({ left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), top: r.bottom + 4 + h > window.innerHeight ? r.top - 4 - h : r.bottom + 4 });
  };
  return (
    <>
      <button ref={btn} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}
        className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-line-strong bg-white text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring">
        <MoreHorizontal size={18} aria-hidden />
      </button>
      {pos && (
        <div ref={menu} role="menu" style={{ top: pos.top, left: pos.left }} className="fixed z-40 w-[264px] rounded-xl bg-white p-1.5 shadow-pop">
          {shown.map(i => (
            <button key={i.label} type="button" role="menuitem" disabled={i.disabled} onClick={() => { setPos(null); i.onClick(); }}
              className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:bg-hover ${i.danger ? "text-danger hover:bg-danger-soft" : "text-ink-2 hover:bg-hover hover:text-ink"}`}>
              {i.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
