"use client";
// The patient workspace around every patient page: open patients as tabs (several at once), the active patient's
// header, the module tabs (the same pages as the sidebar, in the order of a visit) and the patient list panel
// with today's appointments and "New patient". Layout only: the pages themselves are unchanged.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpenText, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, FileCheck2, FileText, FolderOpen, History, Layers, Leaf, MessageSquareText, MoreHorizontal,
  NotebookPen, PanelLeftClose, Pill, Plus, Receipt, Search, Stethoscope, UserPlus, X, TrendingUp, ShieldAlert, HeartPulse, Flower2, ListChecks, Tablet, type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateEU } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { afterRegister, patientHome } from "@/lib/permissions";
import { useToast } from "@/lib/toast";
import type { Patient, PatientSummary, Perm } from "@/lib/types";
import { PATIENTS_CHANGED, useFetch } from "@/lib/use-fetch";
import { patientPanelPref } from "@/lib/ui-prefs";
import { DuplicateAlert } from "./duplicate-alert";
import { RegistrationForm } from "./registration-form";
import { ageOf, Avatar, Button, Modal } from "./ui";

/**
 * The patient pages shown as tabs, in the order of a visit. The permission is the one the sidebar uses for the same
 * page. Appointments and Clinical notes are not tabs: the patient's details have buttons for them.
 */
// `more`: pages outside the clinic's usual visit (exam, doctor, prescription, therapy, dispensing, billing, discharge, documents) sit
// in the "More" menu instead of a tab. They stay in the sidebar too.
const MODULES: { href: string; label: string; icon: LucideIcon; perm: Perm; more?: boolean }[] = [
  { href: "/record", label: "Record", icon: BookOpenText, perm: "clinical.read" },
  { href: "/exam", label: "Initial exam", icon: NotebookPen, perm: "clinical.read" },
  { href: "/doctor", label: "Doctor", icon: Stethoscope, perm: "clinical.read" },
  { href: "/ayurveda", label: "Ayurveda assessment", icon: Flower2, perm: "clinical.read", more: true },
  { href: "/treatment-plan", label: "Treatment plan", icon: ListChecks, perm: "clinical.read", more: true },
  { href: "/prescription", label: "Prescription", icon: FileText, perm: "prescriptions.read" },
  { href: "/sessions", label: "Treatments", icon: Leaf, perm: "clinical.read" },
  { href: "/dispense", label: "Dispensing", icon: Pill, perm: "pharmacy.write" },
  { href: "/progress", label: "Progress & reviews", icon: TrendingUp, perm: "clinical.read", more: true },
  { href: "/safety", label: "Red flags & privacy", icon: ShieldAlert, perm: "patients.view", more: true },
  { href: "/billing", label: "Billing", icon: Receipt, perm: "billing.read" },
  { href: "/discharge", label: "Discharge", icon: FileCheck2, perm: "clinical.read" },
  { href: "/documents", label: "Documents", icon: FolderOpen, perm: "documents.read" },
  { href: "/clinical-history", label: "Clinical history summary", icon: HeartPulse, perm: "clinical.read" },
  { href: "/clinical", label: "Clinical modules", icon: ClipboardList, perm: "clinical.read", more: true },
  { href: "/timeline", label: "Timeline", icon: History, perm: "clinical.read", more: true },
  { href: "/record-management", label: "Visits & corrections", icon: Layers, perm: "patients.view", more: true },
];
const MODULE_PATHS = new Set(["/appointments", "/notes", ...MODULES.map(m => m.href)]);
export const isPatientRoute = (path: string) => MODULE_PATHS.has(path);

const cancelled = (e: unknown) => e instanceof Error && /cancelled|superseded/.test(e.message);

/** Open patients as tabs. Each tab remembers the page it was on, so switching back returns there. */
export function PatientTabs({ onAdd }: { onAdd: () => void }) {
  const { tabs, patient, open, closeTab, switching } = usePatient();
  const { can } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const lastPage = useRef(new Map<string, string>());

  useEffect(() => {
    if (patient && isPatientRoute(pathname)) lastPage.current.set(patient.patient_id, pathname);
  }, [patient, pathname]);

  async function show(id: string) {
    const to = lastPage.current.get(id) ?? (isPatientRoute(pathname) ? pathname : patientHome(can));
    try {
      if (id !== patient?.patient_id) await open(id);
      if (to !== pathname) router.push(to);
    } catch (e) {
      if (!cancelled(e)) toast(errMsg(e));
    }
  }

  // Keep the active tab in view when it changes (e.g. opened from the list while many tabs are open).
  const strip = useRef<HTMLDivElement>(null);
  // J-10: arrows when the tabs do not fit, and a list of every open patient.
  const [edges, setEdges] = useState({ left: false, right: false });
  const [listOpen, setListOpen] = useState(false);
  const measure = () => {
    const el = strip.current;
    if (!el) return;
    const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges(e => (e.left === left && e.right === right ? e : { left, right }));
  };
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [tabs.length]);
  const nudge = (dir: 1 | -1) => strip.current?.scrollBy({ left: dir * Math.max(160, (strip.current?.clientWidth ?? 0) * 0.7), behavior: "smooth" });
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [patient?.patient_id, tabs.length]);

  if (!tabs.length) return null;
  const arrow = "shrink-0 rounded-lg p-1 text-muted hover:bg-hover hover:text-ink";
  return (
    <div className="relative flex min-w-0 items-center gap-1">
    {edges.left && <button type="button" onClick={() => nudge(-1)} aria-label="Show earlier patient tabs" title="Earlier tabs" className={arrow}><ChevronLeft size={18} /></button>}
    {/* Scrolls sideways when the tabs don't fit: the arrows, the scrollbar, a trackpad, or the mouse wheel over the tabs. */}
    <div
      ref={strip}
      onScroll={measure}
      onWheel={e => { const el = e.currentTarget; if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY; }}
      className="flex min-w-0 items-center gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]"
      role="tablist"
      aria-label="Open patients"
    >
      {tabs.map(t => {
        const active = t.patient_id === patient?.patient_id;
        // J-10: number, age and sex under the name, and a red dot for allergies, so look-alike names are told apart.
        const age = ageOf(t.dob);
        const allergens = [...new Set((t.allergies ?? []).map(a => a.allergen))];
        const facts = [t.uhid, age !== null ? `${age} y` : null, t.sex ? t.sex.charAt(0).toUpperCase() : null].filter(Boolean).join(" · ");
        const tip = [t.name, facts, allergens.length ? `Allergies: ${allergens.join(", ")}` : null].filter(Boolean).join("\n");
        return (
          <div
            key={t.patient_id}
            className={`group flex shrink-0 items-center gap-2 rounded-xl border pl-2 pr-1 text-left transition-colors ${active ? "border-line bg-white shadow-card" : "border-transparent bg-transparent hover:bg-hover"}`}
          >
            <button type="button" role="tab" aria-selected={active} disabled={switching} onClick={() => show(t.patient_id)} title={tip}
              aria-label={`${t.name}, ${facts}${allergens.length ? ", has allergies" : ""}`} className="flex min-w-0 items-center gap-2 py-1.5">
              <Avatar name={t.name} size={24} />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className={`block max-w-[170px] truncate text-sm leading-tight ${active ? "font-semibold text-ink" : "font-medium text-ink-2"}`}>{t.name}</span>
                  {allergens.length > 0 && <span aria-hidden className="size-2 shrink-0 rounded-full bg-danger" />}
                </span>
                <span className="block text-xs leading-tight text-muted">{facts}</span>
              </span>
            </button>
            <button type="button" onClick={() => closeTab(t.patient_id)} aria-label={`Close ${t.name}`} title="Close patient" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
      {edges.right && <button type="button" onClick={() => nudge(1)} aria-label="Show more patient tabs" title="More tabs" className={arrow}><ChevronRight size={18} /></button>}
      {tabs.length > 1 && (edges.left || edges.right) && (
        <button type="button" onClick={() => setListOpen(o => !o)} aria-expanded={listOpen} aria-haspopup="listbox"
          className="shrink-0 rounded-lg border border-line bg-white px-2 py-1 text-xs font-semibold text-ink-2 hover:bg-hover">
          {tabs.length} open <ChevronDown size={12} className="inline" />
        </button>
      )}
      {listOpen && <>
        <button type="button" aria-label="Close the list" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setListOpen(false)} />
        <ul role="listbox" aria-label="Open patients" className="absolute left-0 top-full z-50 m-0 mt-1 max-h-80 w-80 list-none overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-card">
          {tabs.map(t => {
            const age = ageOf(t.dob);
            const active = t.patient_id === patient?.patient_id;
            return (
              <li key={t.patient_id} role="option" aria-selected={active}>
                <button type="button" onClick={() => { setListOpen(false); show(t.patient_id); }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-subtle ${active ? "bg-subtle" : ""}`}>
                  <Avatar name={t.name} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{t.name}</span>
                    <span className="block text-xs text-muted">{[t.uhid, age !== null ? `${age} y` : null, t.sex ? t.sex.charAt(0).toUpperCase() : null].filter(Boolean).join(" · ")}</span>
                  </span>
                  {(t.allergies?.length ?? 0) > 0 && <span className="size-2 shrink-0 rounded-full bg-danger" title="Allergies" />}
                </button>
              </li>
            );
          })}
        </ul>
      </>}
      <button type="button" onClick={onAdd} title="Open another patient" aria-label="Open another patient" className="ml-1 shrink-0 rounded-lg p-1.5 text-muted hover:bg-hover hover:text-ink">
        <Plus size={18} />
      </button>
    </div>
  );
}

/** Shared bits of the active patient's details: the summary line, alerts and quick actions. */
function usePatientInfo() {
  const { patient: p } = usePatient();
  if (!p) return null;
  const age = ageOf(p.dob);
  const openVisits = p.encounters?.filter(e => e.status === "OPEN") ?? [];
  const allergies = p.allergies?.filter((a, i, all) => all.findIndex(b => b.allergen.toLowerCase() === a.allergen.toLowerCase() && b.severity === a.severity) === i) ?? [];
  return { p, age, openVisits, allergies, alerts: p.alerts ?? [] };
}

/** Active red flags: shown on every patient screen until resolved (Progress & safety page). */
function RedFlagAlert({ alerts, className = "" }: { alerts: NonNullable<Patient["alerts"]>; className?: string }) {
  if (!alerts.length) return null;
  return (
    <Link href="/safety" role="alert" className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2 text-sm text-danger hover:border-danger ${className}`}>
      <b>Red flag{alerts.length === 1 ? "" : "s"}:</b>
      {alerts.map(a => <span key={a.alert_id} className="font-medium">{a.severity === "WARNING" ? "⚠ " : ""}{a.title}</span>)}
    </Link>
  );
}

function AllergyAlert({ allergies, className = "" }: { allergies: NonNullable<Patient["allergies"]>; className?: string }) {
  if (!allergies.length) return null;
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-danger-soft px-3.5 py-2 text-sm text-danger ${className}`}>
      <b>Allergies:</b>
      {allergies.map(a => <span key={a.id} className="font-medium">{a.allergen}{a.severity ? ` (${a.severity})` : ""}{a.reaction ? ` — ${a.reaction}` : ""}</span>)}
    </div>
  );
}

/** Opens the tablet intake form for the open patient only: no patient list is shown on the tablet. */
function IntakeButton({ className, wide }: { className: string; wide?: boolean }) {
  const { patient } = usePatient();
  if (!patient) return null;
  return (
    <Link href={`/intake?patient=${patient.patient_id}`} className={wide ? "block" : ""}>
      <Button className={className}><Tablet size={15} /> Intake form</Button>
    </Link>
  );
}

function QuickActions({ wide }: { wide?: boolean }) {
  const { can } = useAuth();
  const pathname = usePathname();
  const w = wide ? "w-full justify-center" : "px-3 py-1.5";
  return (
    <>
      {can("clinical.read") && (
        <Link href="/notes" aria-current={pathname === "/notes" ? "page" : undefined} className={wide ? "block" : ""}>
          <Button variant={pathname === "/notes" ? "primary" : "default"} className={w}><MessageSquareText size={15} /> Clinical notes</Button>
        </Link>
      )}
      {can("appointments.read") && (
        <Link href="/appointments" aria-current={pathname === "/appointments" ? "page" : undefined} className={wide ? "block" : ""}>
          <Button variant={pathname === "/appointments" ? "primary" : "default"} className={w}><CalendarDays size={15} /> Appointments</Button>
        </Link>
      )}
      {can("intake.write") && <IntakeButton className={w} wide={wide} />}
    </>
  );
}

/**
 * Module tabs for the active patient, sticking to the top while scrolling. Below 1440px wide the patient's
 * details sit above the tabs; from 1440px they are in the right-hand PatientCard instead.
 */
export function PatientHead() {
  const info = usePatientInfo();
  const { close } = usePatient();
  const { can } = useAuth();
  const pathname = usePathname();
  // U-01: once the page is scrolled, the header shrinks to one line (name, number, age, allergy and red-flag chips)
  // plus the tabs on one line, so the page keeps the room; back at the top the full header returns. Two thresholds
  // so the change in height cannot make it flicker.
  const headRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const hasPatient = !!info;
  useEffect(() => {
    const main = headRef.current?.closest("main");
    if (!main) return;
    // Only on pages long enough to stay scrolled after the header shrinks (~140px), or it would flicker.
    const onScroll = () => setCompact(c => (c ? main.scrollTop > 8 : main.scrollTop > 80 && main.scrollHeight - main.clientHeight > 300));
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [hasPatient]);
  // In the one-line header the tabs scroll sideways: keep the open page's tab in view.
  useEffect(() => {
    if (!compact) return;
    const nav = headRef.current?.querySelector<HTMLElement>("[data-tab-scroll]");
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !tab) return;
    const l = tab.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft, r = l + tab.offsetWidth;
    if (l < nav.scrollLeft || r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = r - nav.clientWidth + 24;
  }, [compact, pathname]);
  // U-01: a field that gets focus (Tab, or a form error) scrolls to just below the sticky header, whatever its height now.
  useEffect(() => {
    const head = headRef.current;
    const main = head?.closest("main");
    if (!head || !main) return;
    // --patient-head-h lets a page put its own sticky bar (the Doctor page jump menu) just below the header.
    const ro = new ResizeObserver(() => {
      const h = Math.ceil(head.offsetHeight);
      main.style.scrollPaddingTop = `${h + 16}px`;
      main.style.setProperty("--patient-head-h", `${h}px`);
    });
    ro.observe(head);
    return () => { ro.disconnect(); main.style.scrollPaddingTop = ""; main.style.removeProperty("--patient-head-h"); };
  }, [hasPatient]);
  // No patient open: keep the same space under the top bar so the page heading does not touch it.
  if (!info) return <div className="h-4" />;
  const { p, age, openVisits, allergies, alerts } = info;
  const facts = [p.sex || null, age !== null ? `${age} yrs` : null].filter(Boolean).join(" · ");
  const modules = MODULES.filter(m => can(m.perm));
  const main = modules.filter(m => !m.more);
  const more = modules.filter(m => m.more);
  const moreActive = more.find(m => m.href === pathname);

  return (
    <div ref={headRef} data-patient-head className="sticky top-0 z-20 -mx-1 mb-3 bg-panel px-1 pt-2">
      <div className="rounded-2xl bg-white shadow-card">
        {compact && (
          <div className="flex items-center gap-2 overflow-hidden px-3 py-1.5 min-[1440px]:hidden">
            <Avatar name={p.name} size={26} />
            <b className="truncate text-sm font-semibold text-ink">{p.name}</b>
            <span className="shrink-0 rounded-md bg-brand-soft px-1.5 py-0.5 text-xs font-semibold text-brand">{p.uhid}</span>
            {facts && <span className="shrink-0 text-xs text-muted">{facts}</span>}
            {allergies.length > 0 && (
              <span role="alert" title={allergies.map(a => `${a.allergen}${a.severity ? ` (${a.severity})` : ""}${a.reaction ? ` — ${a.reaction}` : ""}`).join("; ")}
                className="min-w-0 truncate rounded-md bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger">
                Allergies: {allergies.map(a => a.allergen).join(", ")}
              </span>
            )}
            {alerts.length > 0 && (
              <Link href="/safety" role="alert" title={alerts.map(a => a.title).join("; ")}
                className="shrink-0 rounded-md border border-danger/40 bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger hover:border-danger">
                ⚠ {alerts.length} red flag{alerts.length === 1 ? "" : "s"}
              </Link>
            )}
            <button type="button" onClick={close} aria-label="Close patient" title="Close patient" className="ml-auto shrink-0 rounded-lg p-1 text-muted hover:bg-hover hover:text-ink"><X size={15} /></button>
          </div>
        )}
        <div className={compact ? "hidden" : "min-[1440px]:hidden"}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
            <Avatar name={p.name} size={44} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <b className="truncate text-base font-semibold text-ink">{p.name}</b>
                <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{p.uhid}</span>
                <MergedNumbers p={p} />
                {openVisits.length > 0 && <span className="rounded-md bg-good-soft px-2 py-0.5 text-xs font-medium text-good">Open visit: {openVisits.map(e => e.encounter_type).join(", ")}</span>}
              </div>
              <div className="mt-0.5 text-sm text-muted">
                {[p.sex || null, age !== null ? `${age} yrs` : null, p.dob ? (p.dob_estimated ? "DOB estimated" : `DOB ${fmtDateEU(p.dob)}`) : null, p.phone || null].filter(Boolean).join(" · ") || "—"}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <QuickActions />
              <button type="button" onClick={close} aria-label="Close patient" title="Close patient" className="rounded-lg p-1.5 text-muted hover:bg-hover hover:text-ink"><X size={17} /></button>
            </div>
          </div>
          <RedFlagAlert alerts={alerts} className="mx-4 mb-2" />
          <AllergyAlert allergies={allergies} className="mx-4 mb-3" />
          <DuplicateAlert patientId={p.patient_id} className="mx-4 mb-3" />
        </div>
        <nav aria-label="Patient pages" className={`flex border-t border-line px-2 min-[1440px]:border-t-0 ${compact ? "flex-nowrap" : "flex-wrap"}`}>
          {/* One line when compact: these tabs scroll sideways; More stays outside the scroll so its menu is not cut off. */}
          <div data-tab-scroll className={compact ? "flex min-w-0 flex-1 flex-nowrap overflow-x-auto [scrollbar-width:thin]" : "contents"}>
          {main.map(m => {
            const active = pathname === m.href;
            const Icon = m.icon;
            return (
              <Link
                key={m.href}
                href={m.href}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-sm font-medium transition-colors ${active ? "border-brand text-brand" : "border-transparent text-ink-2 hover:text-ink"}`}
              >
                <Icon size={16} aria-hidden className={active ? "text-brand" : "text-muted"} />
                {m.label}
              </Link>
            );
          })}
          </div>
          {more.length > 0 && <MoreMenu items={more} active={moreActive} />}
        </nav>
      </div>
    </div>
  );
}

/** "More" tab: the less used patient pages in a small menu. Shows the open one's name when one of them is open. */
function MoreMenu({ items, active }: { items: typeof MODULES; active?: (typeof MODULES)[number] }) {
  const [open, setOpen] = useState(false);
  // Open the menu towards the left when there is no room for it on the right (the button sits at the far right in the one-line header).
  const [alignRight, setAlignRight] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", away);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", away); };
  }, [open]);
  useEffect(() => { const t = setTimeout(() => setOpen(false), 0); return () => clearTimeout(t); }, [pathname]);
  const Icon = active?.icon ?? MoreHorizontal;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={e => { setAlignRight(e.currentTarget.getBoundingClientRect().left + 232 > window.innerWidth); setOpen(o => !o); }}
        className={`flex shrink-0 items-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-sm font-medium transition-colors ${active ? "border-brand text-brand" : "border-transparent text-ink-2 hover:text-ink"}`}>
        <Icon size={16} aria-hidden className={active ? "text-brand" : "text-muted"} />
        {active ? active.label : "More"}
        <ChevronDown size={14} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute ${alignRight ? "right-0" : "left-0"} top-full z-30 mt-1 w-56 rounded-xl bg-white p-1.5 shadow-pop`}>
          {items.map(m => {
            const I = m.icon;
            const on = m.href === pathname;
            return (
              <Link key={m.href} role="menuitem" href={m.href} aria-current={on ? "page" : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${on ? "bg-brand-soft font-semibold text-brand" : "text-ink-2 hover:bg-hover hover:text-ink"}`}>
                <I size={16} aria-hidden className={on ? "text-brand" : "text-muted"} />{m.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The active patient's details in a column on the right (wide screens), staying in view while the page scrolls. */
export function PatientCard() {
  const info = usePatientInfo();
  const { close } = usePatient();
  if (!info) return null;
  const { p, age, openVisits, allergies, alerts } = info;
  const rows: [string, string | null | undefined][] = [
    ["Sex", p.sex], ["Age", age !== null ? `${age} years${p.dob_estimated ? " (about)" : ""}` : null], ["Date of birth", p.dob ? (p.dob_estimated ? "Not known (estimated from age)" : fmtDateEU(p.dob)) : null],
    ["Phone", p.phone], ["Email", p.email], ["Address", p.address],
  ];
  return (
    <aside aria-label="Patient details" className="hidden w-[236px] shrink-0 border-l border-line bg-white min-[1440px]:block">
      {/* Scrolls on its own when the details and history are taller than the window. */}
      <div className="h-full overflow-y-auto p-3.5 [scrollbar-width:thin]">
        <div className="flex items-start justify-between gap-2">
          <Avatar name={p.name} size={42} />
          <button type="button" onClick={close} aria-label="Close patient" title="Close patient" className="rounded-lg p-1.5 text-muted hover:bg-hover hover:text-ink"><X size={17} /></button>
        </div>
        <div className="mt-2.5 break-words text-base font-semibold leading-tight text-ink">{p.name}</div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{p.uhid}</span>
                <MergedNumbers p={p} />
          {openVisits.length > 0 && <span className="rounded-md bg-good-soft px-2 py-0.5 text-xs font-medium text-good">Open visit: {openVisits.map(e => e.encounter_type).join(", ")}</span>}
        </div>
        <RedFlagAlert alerts={alerts} className="mt-4" />
        <AllergyAlert allergies={allergies} className="mt-2" />
        <DuplicateAlert patientId={p.patient_id} className="mt-2" />
        <dl className="m-0 mt-3 space-y-2 border-t border-line pt-3 text-[13px]">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[76px_1fr] gap-1.5">
              <dt className="text-muted">{k}</dt>
              <dd className="m-0 break-words text-ink">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 space-y-1.5 border-t border-line pt-3">
          <QuickActions wide />
        </div>
        <RecentHistory patient={p} />
      </div>
    </aside>
  );
}

type Status = { label: string; tone: "done" | "open" | "upcoming" | "cancelled" };
interface HistoryItem { key: string; at: string; title: string; detail?: string | null; status?: Status; href: string }
interface AppointmentRow { appointment_id: string; appointment_at: string; type: string | null; status: string; reason: string | null }

const STATUS_STYLE: Record<Status["tone"], string> = {
  done: "bg-good-soft text-good",
  open: "bg-warn-soft text-warn",
  upcoming: "bg-[#e2f0fd] text-[#174b78]",
  cancelled: "bg-subtle text-muted line-through",
};
const DOT_STYLE: Record<Status["tone"], string> = { done: "bg-good", open: "bg-warn", upcoming: "bg-[#23659c]", cancelled: "bg-line-strong" };
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/**
 * The patient's latest events from the chart that is already loaded (no extra request): appointments, visits,
 * prescriptions, the initial exam, the doctor's assessment and clinical notes, newest first, each with its state.
 */
function patientHistory(p: Patient): HistoryItem[] {
  const now = Date.now();
  const items: HistoryItem[] = [];
  for (const a of (p.appointments ?? []) as AppointmentRow[]) {
    const status: Status = a.status === "COMPLETED" ? { label: "Completed", tone: "done" }
      : a.status === "CANCELLED" ? { label: "Cancelled", tone: "cancelled" }
      : a.status === "CHECKED_IN" ? { label: "Waiting", tone: "open" }
      : a.status === "IN_CONSULTATION" ? { label: "In consultation", tone: "open" }
      : a.status === "NO_SHOW" ? { label: "No-show", tone: "cancelled" }
      : +new Date(a.appointment_at) > now ? { label: "Upcoming", tone: "upcoming" }
      : { label: "Not completed", tone: "open" };
    items.push({ key: `a${a.appointment_id}`, at: a.appointment_at, title: `Appointment${a.type ? ` · ${titleCase(a.type)}` : ""}`, detail: a.reason, status, href: "/appointments" });
  }
  for (const e of p.encounters ?? []) {
    items.push({ key: `e${e.encounter_id}`, at: e.started_at, title: `${titleCase(e.encounter_type)} visit`, status: e.status === "OPEN" ? { label: "Open", tone: "open" } : { label: "Completed", tone: "done" }, href: "/record-management" });
  }
  for (const rx of p.prescriptions ?? []) {
    const status: Status = rx.status === "DISPENSED" ? { label: "Dispensed", tone: "done" }
      : rx.status === "CANCELLED" ? { label: "Cancelled", tone: "cancelled" }
      : { label: "To dispense", tone: "open" };
    items.push({ key: `p${rx.prescription_id}`, at: rx.prescribed_at, title: `Prescription ${rx.prescription_no}`, detail: rx.diagnosis, status, href: "/prescription" });
  }
  const records = p.clinicalRecords ?? [];
  const replaced = new Set(records.map(r => r.amended_from).filter(Boolean));
  // The initial exam is one document: each save is a newer version of it, so only the latest is listed (records are newest first).
  let examListed = false;
  for (const r of records) {
    if (replaced.has(r.record_id)) continue;
    if (r.section === "INITIAL_EXAM") { if (examListed) continue; examListed = true; }
    if (r.section === "NOTE") items.push({ key: `r${r.record_id}`, at: r.created_at, title: `Clinical note · ${r.payload?.type ?? "Note"}`, detail: r.author_name, href: "/notes" });
    else if (r.section === "INITIAL_EXAM") items.push({ key: `r${r.record_id}`, at: r.created_at, title: "Initial exam", detail: r.author_name, status: { label: "Completed", tone: "done" }, href: "/exam" });
    // What the patient filled in on the tablet: the answers are at the top of the Doctor page.
    else if (r.section === "INTAKE_FORM") items.push({ key: `r${r.record_id}`, at: r.created_at, title: "Intake form (tablet)", detail: String((r.payload as Record<string, unknown> | null)?.diagnosis || "") || "Filled in by the patient", status: { label: "Received", tone: "done" }, href: "/doctor" });
    else if (r.section === "TREATMENT_PLAN") items.push({ key: `r${r.record_id}`, at: r.created_at, title: "Treatment plan", detail: String((r.payload as Record<string, unknown> | null)?.status || "") || r.author_name, status: { label: "Signed", tone: "done" }, href: "/treatment-plan" });
    else if (r.section === "AYURVEDA_ASSESSMENT") items.push({ key: `r${r.record_id}`, at: r.created_at, title: "Ayurveda assessment", detail: String((r.payload as Record<string, unknown> | null)?.prakriti || "") || r.author_name, status: { label: "Signed", tone: "done" }, href: "/ayurveda" });
    else if (r.section === "INTEGRATED_CLINICAL_ASSESSMENT") items.push({ key: `r${r.record_id}`, at: r.created_at, title: "Doctor's assessment", detail: r.author_name, status: r.signed_at ? { label: "Signed", tone: "done" } : undefined, href: "/doctor" });
  }
  return items.sort((x, y) => +new Date(y.at) - +new Date(x.at));
}

function RecentHistory({ patient }: { patient: Patient }) {
  const { can } = useAuth();
  const [all, setAll] = useState(false);
  const items = useMemo(() => patientHistory(patient), [patient]);
  const shown = all ? items : items.slice(0, 6);
  return (
    <section className="mt-5 border-t border-line pt-4" aria-label="Recent history">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="m-0 text-sm font-semibold text-ink">Recent history</h3>
        {can("clinical.read") && <Link href="/timeline" className="text-xs font-semibold text-brand hover:underline">Full timeline</Link>}
      </div>
      {!items.length ? <p className="m-0 text-sm text-muted">Nothing recorded yet.</p> : (
        <ol className="relative m-0 list-none space-y-3 p-0 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-line">
          {shown.map(h => (
            <li key={h.key} className="relative pl-5">
              <span className={`absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-white ${h.status ? DOT_STYLE[h.status.tone] : "bg-muted"}`} aria-hidden />
              <Link href={h.href} className="group block">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium leading-tight text-ink group-hover:text-brand">{h.title}</span>
                  {h.status && <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold leading-none ${STATUS_STYLE[h.status.tone]}`}>{h.status.label}</span>}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">{[fmtDateEU(h.at), h.detail].filter(Boolean).join(" · ")}</div>
              </Link>
            </li>
          ))}
        </ol>
      )}
      {items.length > 6 && (
        <button type="button" onClick={() => setAll(v => !v)} className="mt-3 text-xs font-semibold text-ink-2 hover:text-brand">{all ? "Show less" : `Show all ${items.length}`}</button>
      )}
    </section>
  );
}

/** Numbers of duplicate records merged into this one (they still open it). */
function MergedNumbers({ p }: { p: Patient }) {
  if (!p.merged_records?.length) return null;
  return <>{p.merged_records.map(m => (
    <span key={m.patient_id} title={`Duplicate record merged on ${fmtDateEU(m.merged_at)}; this number opens this record`}
      className={`rounded-md px-2 py-0.5 text-xs font-medium ${p.opened_as === m.uhid ? "bg-warn-soft text-warn" : "bg-hover text-ink-2"}`}>
      {p.opened_as === m.uhid ? `Opened by merged number ${m.uhid}` : `Also ${m.uhid}`}
    </span>
  ))}</>;
}

interface TodayAppointment { appointment_id: string; patient_id: string; appointment_at: string; type: string | null; status: string; provider_name: string | null; name: string; uhid: string }

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });

/** Left panel: today's appointments or recent patients, a search box, and "New patient". Picking one opens a tab. */
export function PatientsPanel({ searchRef }: { searchRef: React.RefObject<HTMLInputElement | null> }) {
  const { can } = useAuth();
  const { open, patient, tabs } = usePatient();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const canToday = can("appointments.read");
  const [view, setView] = useState<"today" | "recent">(canToday ? "today" : "recent");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);

  const { range, dayStart } = useMemo(() => {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    return { range: `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`, dayStart: from.getTime() };
  }, []);
  const searching = term.length >= 2;
  const today = useFetch<TodayAppointment[]>(canToday && view === "today" && !searching ? `/api/appointments?${range}` : null);
  const people = useFetch<PatientSummary[]>(can("patients.view") && (searching || view === "recent") ? `/api/patients?q=${encodeURIComponent(searching ? term : "")}` : null);
  // Today also lists the patients registered today who have no appointment yet (the newest registrations).
  const fresh = useFetch<PatientSummary[]>(can("patients.view") && canToday && view === "today" && !searching ? "/api/patients?q=" : null);
  // A patient registered or booked from the calendar shows here at once.
  const { reload: reloadPeople } = people, { reload: reloadToday } = today, { reload: reloadFresh } = fresh;
  useEffect(() => {
    const refresh = () => { reloadPeople(); reloadToday(); reloadFresh(); };
    window.addEventListener(PATIENTS_CHANGED, refresh);
    return () => window.removeEventListener(PATIENTS_CHANGED, refresh);
  }, [reloadPeople, reloadToday, reloadFresh]);

  const openIds = new Set(tabs.map(t => t.patient_id));
  async function pick(id: string) {
    try {
      await open(id);
      if (!isPatientRoute(pathname)) router.push(patientHome(can));
    } catch (e) {
      if (!cancelled(e)) toast(errMsg(e));
    }
  }
  async function registered(p: Patient) {
    toast("Patient saved: " + p.uhid);
    setAdding(false);
    setView("recent");
    people.reload();
    await open(p.patient_id);
    router.push(afterRegister(can));
  }

  const row = (id: string, name: string, line: string, aside?: string) => {
    const active = patient?.patient_id === id;
    return (
      <li key={id + line + (aside ?? "")}>
        <button
          type="button"
          onClick={() => pick(id)}
          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${active ? "bg-brand-soft" : "hover:bg-hover"}`}
        >
          <Avatar name={name} size={30} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm leading-tight ${active ? "font-semibold text-brand" : "font-medium text-ink"}`}>{name}</span>
            <span className="block truncate text-xs leading-tight text-muted">{line}</span>
          </span>
          {aside && <span className="shrink-0 text-xs font-semibold text-ink-2">{aside}</span>}
          {openIds.has(id) && !active && <span className="h-2 w-2 shrink-0 rounded-full bg-brand" title="Open in a tab" />}
        </button>
      </li>
    );
  };

  let body;
  if (searching || view === "recent") {
    body = people.error ? <p className="px-2 text-sm text-muted">Could not load: {people.error}</p>
      : people.loading ? <p className="px-2 text-sm text-muted">Loading…</p>
      : !people.data?.length ? <p className="px-2 text-sm text-muted">{searching ? "No patient found." : "No patients yet."}</p>
      : <ul className="space-y-0.5">{people.data.slice(0, 50).map(p => row(p.patient_id, p.name, [p.uhid, p.sex, ageOf(p.dob) !== null ? `${ageOf(p.dob)}y` : null, p.phone, p.other_location].filter(Boolean).join(" · ")))}</ul>;
  } else {
    const list = (today.data ?? []).filter(a => a.status !== "CANCELLED");
    const booked = new Set(list.map(a => a.patient_id));
    const unbooked = (fresh.data ?? []).filter(p => new Date(p.registered_at).getTime() >= dayStart && !booked.has(p.patient_id) && !p.other_location);
    body = today.error ? <p className="px-2 text-sm text-muted">Could not load: {today.error}</p>
      : today.loading ? <p className="px-2 text-sm text-muted">Loading…</p>
      : <>
        {list.length ? <ul className="space-y-0.5">{list.map(a => row(a.patient_id, a.name, [a.uhid, a.type?.toLowerCase(), a.provider_name].filter(Boolean).join(" · "), time(a.appointment_at)))}</ul>
          : <p className="px-2 text-sm text-muted">No appointments today.</p>}
        {unbooked.length > 0 && <>
          <h3 className="m-0 mt-3 px-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted">Registered today, not booked</h3>
          <ul className="space-y-0.5">{unbooked.map(p => row(p.patient_id, p.name, [p.uhid, "not booked yet"].join(" · "), time(p.registered_at)))}</ul>
        </>}
      </>;
  }

  return (
    <aside className="hidden w-[216px] shrink-0 flex-col border-r border-line bg-white lg:flex" aria-label="Patient list">
      <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-4">
        <h2 className="m-0 text-base font-semibold text-ink">Patients</h2>
        <button type="button" onClick={() => patientPanelPref.set(true)} title="Hide the patient list" aria-label="Hide the patient list" className="rounded-lg p-1.5 text-muted hover:bg-hover hover:text-ink">
          <PanelLeftClose size={16} />
        </button>
      </div>
      {can("patients.register") && (
        <div className="px-3 pb-3">
          <Button variant="primary" className="w-full justify-center whitespace-nowrap py-2 text-sm" onClick={() => setAdding(true)}><UserPlus size={15} /> New patient</Button>
        </div>
      )}
      <div className="px-3 pb-3">
        <label className="flex items-center gap-2 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-ring">
          <Search size={15} className="shrink-0 text-muted" aria-hidden />
          <input
            ref={searchRef}
            type="search"
            name="panel-patient-search"
            autoComplete="off"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Name, phone or UHID"
            aria-label="Search patients"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-muted focus:outline-none"
          />
        </label>
      </div>
      {!searching && (
        <div role="tablist" aria-label="Patient list" className="mx-3 mb-2 flex gap-1 rounded-lg bg-hover p-0.5">
          {([...(canToday ? [["today", "Today"]] : []), ["recent", "Recent"]] as [typeof view, string][]).map(([k, label]) => (
            <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} className={`flex-1 rounded-md px-2 py-0.5 text-[13px] font-medium ${view === k ? "bg-white text-ink shadow-xs" : "text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">{body}</div>

      <Modal open={adding} onClose={() => setAdding(false)} title="New patient" description="Register the patient; they open in a new tab when saved." width="max-w-4xl">
        <RegistrationForm onSaved={registered} />
      </Modal>
    </aside>
  );
}
