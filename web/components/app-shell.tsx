"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  BookOpenText, MapPin, CalendarDays, CalendarRange, ClipboardList, DoorOpen, FileCheck2, FileSpreadsheet, FileText, FlaskConical, PillBottle, FolderOpen, History, LayoutDashboard, Leaf, ListChecks,
  LogOut, MessageSquareText, NotebookPen, Package, PanelLeftOpen, Pill, Pin, PinOff, Receipt, ShieldCheck, Stethoscope, Tablet, UserPlus, UsersRound, Wallet, TrendingUp, ChartColumn, ShieldAlert, Activity, HeartPulse, Flower2, Settings, type LucideIcon,
  GitMerge, Armchair, Lock, ChevronDown,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { PatientProvider, usePatient } from "@/lib/patient";
import type { Perm } from "@/lib/types";
import { navGroupsPref, patientPanelPref, sidebarPref } from "@/lib/ui-prefs";
import { tabletLock } from "@/lib/tablet-lock";
import { roleLabel } from "@/lib/roles";
import { DEMO, RETURN_KEY, safeReturn } from "@/lib/api";
import { useErrorReporter } from "@/lib/error-reporter";
import { GlobalSearch } from "./global-search";
import { CrossLocationGate } from "./cross-location-gate";
import { StaffUnlock } from "./staff-unlock";
import { VisitBar } from "./visit-bar";
import { isPatientRoute, PatientCard, PatientHead, PatientsPanel, PatientTabs } from "./patient-workspace";
import { Avatar, Button, Card, Empty } from "./ui";

/** `perm` is the permission needed to see the item and open the page (omitted = every signed-in user). */
interface NavItem { href: string; label: string; icon: LucideIcon; perm?: Perm }
const NAV: { section?: string; items: NavItem[] }[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    section: "Front desk",
    items: [
      { href: "/reception", label: "Patients", icon: UserPlus, perm: "patients.view" },
      // Opens full screen, without this sidebar, so the tablet can be handed to the patient.
      { href: "/intake", label: "Intake form (tablet)", icon: Tablet, perm: "intake.write" },
      { href: "/record-management", label: "Visits & corrections", icon: FileCheck2, perm: "patients.view" },
      { href: "/patient-merge", label: "Duplicate patients", icon: GitMerge, perm: "patients.merge" },
      { href: "/queue", label: "Waiting room", icon: Armchair, perm: "appointments.read" },
      { href: "/appointments", label: "Appointments", icon: CalendarDays, perm: "appointments.read" },
      { href: "/therapy-schedule", label: "Room schedule", icon: DoorOpen, perm: "appointments.read" },
      { href: "/documents", label: "Documents", icon: FolderOpen, perm: "documents.read" },
    ],
  },
  {
    section: "Clinical",
    items: [
      { href: "/record", label: "Patient record", icon: BookOpenText, perm: "clinical.read" },
      { href: "/exam", label: "Initial exam", icon: NotebookPen, perm: "clinical.read" },
      { href: "/notes", label: "Clinical notes", icon: MessageSquareText, perm: "clinical.read" },
      { href: "/doctor", label: "Doctor", icon: Stethoscope, perm: "clinical.read" },
      { href: "/ayurveda", label: "Ayurveda assessment", icon: Flower2, perm: "clinical.read" },
      { href: "/treatment-plan", label: "Treatment plan", icon: ListChecks, perm: "clinical.read" },
      { href: "/prescription", label: "Prescription", icon: FileText, perm: "prescriptions.read" },
      { href: "/timeline", label: "Timeline", icon: History, perm: "clinical.read" },
      { href: "/clinical-history", label: "Clinical history summary", icon: HeartPulse, perm: "clinical.read" },
      { href: "/clinical", label: "Clinical modules", icon: ClipboardList, perm: "clinical.read" },
      { href: "/sessions", label: "Treatments", icon: Leaf, perm: "clinical.read" },
      { href: "/progress", label: "Progress & reviews", icon: TrendingUp, perm: "clinical.read" },
      { href: "/safety", label: "Red flags & privacy", icon: ShieldAlert, perm: "patients.view" },
      { href: "/discharge", label: "Discharge", icon: FileCheck2, perm: "clinical.read" },
    ],
  },
  {
    section: "Pharmacy & catalogue",
    items: [
      { href: "/dispensing", label: "Dispensing", icon: Pill, perm: "pharmacy.write" },
      { href: "/pharmacy", label: "Pharmacy", icon: Package, perm: "pharmacy.read" },
      { href: "/treatment-master", label: "Treatment master", icon: ListChecks, perm: "treatments.read" },
      { href: "/programmes", label: "Retreats & programmes", icon: CalendarRange, perm: "treatments.read" },
      { href: "/medicines", label: "Medicines", icon: PillBottle, perm: "products.read" },
      { href: "/products", label: "Herbal products", icon: FlaskConical, perm: "products.read" },
    ],
  },
  {
    section: "Finance",
    items: [
      { href: "/billing?view=all", label: "Billing", icon: Receipt, perm: "billing.read" },
      { href: "/finance", label: "Finance", icon: Wallet, perm: "billing.read" },
      { href: "/reports", label: "Reports", icon: ChartColumn, perm: "reports.read" },
    ],
  },
  {
    section: "Administration",
    items: [
      { href: "/settings", label: "Settings", icon: Settings, perm: "users.manage" },
      { href: "/integration", label: "Waflo integration", icon: ShieldCheck, perm: "integration.manage" },
      { href: "/users", label: "Users", icon: UsersRound, perm: "users.manage" },
      { href: "/locations", label: "Locations & departments", icon: MapPin, perm: "users.manage" },
      { href: "/patient-import", label: "Import / export patients", icon: FileSpreadsheet, perm: "users.manage" },
      { href: "/audit", label: "Audit", icon: ShieldCheck, perm: "audit.read" },
      { href: "/system", label: "System health", icon: Activity, perm: "users.manage" },
    ],
  },
];

const visibleNav = (can: (p: Perm) => boolean) =>
  NAV.map(g => ({ ...g, items: g.items.filter(i => !i.perm || can(i.perm)) })).filter(g => g.items.length);

const ROUTE_PERMS = new Map(NAV.flatMap(g => g.items).map(i => [i.href, i.perm] as const));

function NoAccess() {
  return (
    <Card>
      <Empty>
        <div className="mb-1 text-base font-semibold text-ink">You don&apos;t have access to this page</div>
        Your role isn&apos;t permitted to use it. Ask an administrator if you think this is a mistake.
      </Empty>
    </Card>
  );
}

function Sidebar() {
  const { logout, can } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const pinned = useSyncExternalStore(sidebarPref.subscribe, sidebarPref.get, sidebarPref.getServer);
  // Unpinned: an icon rail that opens over the page while the pointer (or keyboard focus) is on it.
  const [hover, setHover] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverTo = (v: boolean) => { clearTimeout(timer.current); timer.current = setTimeout(() => setHover(v), v ? 120 : 180); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const collapsed = !pinned && !hover;
  // Groups closed by the user. Only the labelled sidebar closes them: the icon rail and phones show every item.
  const closedRaw = useSyncExternalStore(navGroupsPref.subscribe, navGroupsPref.get, navGroupsPref.getServer);
  // Keep the current page's menu item in view (a page opened by link or typed address may sit below the fold), also
  // when the rail opens with group names or a group closes. Only the menu scrolls, and only when the item is outside it.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current, item = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!nav || !item) return;
    const box = nav.getBoundingClientRect(), r = item.getBoundingClientRect(), pad = 12;
    if (r.top < box.top) nav.scrollTop -= box.top - r.top + pad;
    else if (r.bottom > box.bottom) nav.scrollTop += r.bottom - box.bottom + pad;
  }, [pathname, can, collapsed, closedRaw]);
  const closedGroups = useMemo(() => { try { return new Set<string>(JSON.parse(closedRaw)); } catch { return new Set<string>(); } }, [closedRaw]);
  // Phones always show the icon rail; opening only applies from md up.
  const label = collapsed ? "hidden" : "hidden md:inline";

  return (
    // The wrapper keeps the rail's width in the layout; the sidebar itself widens over the page when opened by hover.
    <div className={`relative shrink-0 ${pinned ? "w-[84px] md:w-[272px]" : "w-[84px]"}`}>
    <aside
      onMouseEnter={() => hoverTo(true)}
      onMouseLeave={() => hoverTo(false)}
      onFocus={() => hoverTo(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hoverTo(false); }}
      className={`absolute inset-y-0 left-0 z-40 flex flex-col bg-white transition-[width,box-shadow] duration-200 ${collapsed ? "w-[84px]" : "w-[84px] md:w-[272px]"} ${hover && !pinned ? "md:shadow-pop" : ""}`}
    >
      <div className={`flex gap-3 px-5 pb-4 pt-6 ${collapsed ? "flex-col items-center" : "items-center justify-center md:justify-between"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Image src="/logo.png" alt="" width={46} height={46} className="h-[46px] w-[46px] shrink-0 rounded-xl object-contain" />
          <div className={`min-w-0 ${collapsed ? "hidden" : "hidden md:block"}`}>
            <div className="truncate text-base font-semibold leading-tight text-ink">Ayush EPR</div>
            <div className="truncate text-xs text-muted">Ayurveda &amp; Yoga Centre</div>
          </div>
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => { sidebarPref.toggle(); setHover(false); }}
            aria-label={pinned ? "Unpin: open on hover only" : "Keep the sidebar open"}
            title={pinned ? "Unpin: open on hover only" : "Keep the sidebar open"}
            className="hidden rounded-lg p-1.5 text-muted hover:bg-hover hover:text-ink md:block"
          >
            {pinned ? <PinOff size={17} /> : <Pin size={17} />}
          </button>
        )}
      </div>

      <nav ref={navRef} className="flex-1 overflow-y-auto px-3.5 pb-3 [scrollbar-width:none]" aria-label="Main">
        {visibleNav(can).map((g, gi) => {
          // The group holding the open page never closes, so the current page is always visible in the menu.
          const closed = !!g.section && closedGroups.has(g.section) && !g.items.some(i => pathname === i.href.split("?")[0]);
          return (
          <div key={gi} className="mb-2">
            {g.section && (
              <button
                type="button"
                onClick={() => navGroupsPref.toggle(g.section!)}
                aria-expanded={!closed}
                aria-controls={`nav-group-${gi}`}
                title={closed ? `Show ${g.section}` : `Hide ${g.section}`}
                className={`w-full items-center justify-between rounded-lg px-3 pb-1.5 pt-4 text-xs font-medium uppercase tracking-wider text-muted hover:text-ink ${collapsed ? "hidden" : "hidden md:flex"}`}
              >
                <span>{g.section}</span>
                <span className="flex items-center gap-1 normal-case tracking-normal">
                  {closed && <span className="rounded-md bg-subtle px-1.5 text-xs">{g.items.length}</span>}
                  <ChevronDown size={14} aria-hidden className={`transition-transform ${closed ? "-rotate-90" : ""}`} />
                </span>
              </button>
            )}
            {!g.section && gi > 0 && <div className="my-2 border-t border-line" />}
            {g.section && <div className={`mx-3 my-2 border-t border-line ${collapsed ? "block" : "block md:hidden"}`} />}
            <div id={`nav-group-${gi}`} className={closed && !collapsed ? "md:hidden" : undefined}>
            {g.items.map(n => {
              const active = pathname === n.href.split("?")[0];
              const Icon = n.icon;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  title={n.label}
                  // In the icon rail the visible label is hidden, so the link carries its name itself (U-14).
                  aria-label={n.label}
                  aria-current={active ? "page" : undefined}
                  className={`my-0.5 flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${collapsed ? "justify-center" : "justify-center md:justify-start"} ${active ? "bg-brand text-white shadow-xs" : "text-ink-2 hover:bg-hover hover:text-ink"}`}
                >
                  <Icon size={24} className={`shrink-0 ${active ? "text-white" : "text-muted"}`} aria-hidden />
                  <span className={label}>{n.label}</span>
                </Link>
              );
            })}
            </div>
          </div>
          );
        })}
      </nav>

      <div className="border-t border-line px-3.5 py-3">
        <button
          type="button"
          title="Log out" aria-label="Log out"
          onClick={async () => { await logout(); router.replace("/login"); }}
          className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-ink-2 transition-colors hover:bg-danger-soft hover:text-danger ${collapsed ? "justify-center" : "justify-center md:justify-start"}`}
        >
          <LogOut size={24} className="shrink-0 text-muted" aria-hidden />
          <span className={label}>Log out</span>
        </button>
      </div>
    </aside>
    </div>
  );
}

/** Top row: the open patient tabs on the left (filling the width), then the patient search and the signed-in user on the right. */
function TopBar({ panelHidden, onShowPanel, tabs, bare = false }: { panelHidden: boolean; onShowPanel: () => void; tabs: ReactNode; bare?: boolean }) {
  const { user, can } = useAuth();
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 md:px-4">
      {panelHidden && can("patients.view") && (
        <button type="button" onClick={onShowPanel} title="Show the patient list" aria-label="Show the patient list" className="hidden rounded-xl bg-white p-2.5 text-ink-2 shadow-card hover:text-ink lg:block">
          <PanelLeftOpen size={18} />
        </button>
      )}
      <div className="min-w-0 flex-1">{tabs}</div>
      {!bare && <div className="order-last w-full sm:order-none sm:w-[300px] sm:shrink-0"><GlobalSearch /></div>}
      <div className="flex items-center gap-3">
        {DEMO && <span className="hidden whitespace-nowrap rounded-lg bg-warn-soft px-2.5 py-1.5 text-xs font-semibold text-warn sm:inline-block">Demo · sample data, view only</span>}
        <LocationSwitch />
        {user && !bare && (
          <div className="flex items-center gap-2.5">
            <Avatar name={user.name} size={38} />
            <div className="hidden min-w-0 lg:block">
              <div className="truncate text-sm font-semibold leading-tight text-ink">{user.name}</div>
              {/* A Super Administrator is shown as just that; every role is listed on hover. */}
              <div className="truncate text-xs leading-tight text-muted" title={user.roles.map(roleLabel).join(", ")}>
                {user.roles.includes("SUPER_ADMIN") ? roleLabel("SUPER_ADMIN") : user.roles.map(roleLabel).join(", ")}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The location the user is working in; a menu to switch when they work at more than one. */
function LocationSwitch() {
  const { user, setLocation } = useAuth();
  const [busy, setBusy] = useState(false);
  const locations = user?.locations ?? [];
  if (!user?.location || locations.length < 2) return null;
  async function change(id: string) {
    if (id === user!.location!.id) return;
    setBusy(true);
    try {
      await setLocation(id);
      // Rooms, schedules, appointments and invoices are per location: load the page again for the new one.
      window.location.reload();
    } catch {
      setBusy(false);
    }
  }
  return (
    <label className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-2.5 py-1.5 text-sm text-ink-2" title="Location you are working in">
      <MapPin size={16} className="shrink-0 text-brand" />
      <span className="sr-only">Location</span>
      <select value={user.location.id} disabled={busy} onChange={e => change(e.target.value)} className="max-w-44 cursor-pointer bg-transparent font-medium text-ink outline-none">
        {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </label>
  );
}

function PatientPageBoundary({ children }: { children: ReactNode }) {
  const { patient, switching } = usePatient();
  if (switching) return <div role="status" className="rounded-xl bg-white p-6 text-sm text-muted">Opening patient chart…</div>;
  return <div key={patient?.patient_id ?? "no-patient"}>{children}</div>;
}

/**
 * U-12, one layout rule: pages that work on one patient (the patient tabs, plus Appointments and Clinical notes) show the
 * patient list, the patient header and the patient's details column; clinic-wide pages (Dashboard, Finance, Reports,
 * Pharmacy, admin …) do not. Billing is both: with ?view=all it is the clinic's list of every invoice, so it is treated
 * as clinic-wide. useSearchParams needs a Suspense boundary, hence this small wrapper.
 */
function PatientChrome({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}><PatientChromeGate>{children}</PatientChromeGate></Suspense>;
}
function PatientChromeGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  const clinicList = pathname === "/billing" && view === "all";
  return clinicList ? null : <>{children}</>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, ready, can } = useAuth();
  useErrorReporter();
  const router = useRouter();
  const pathname = usePathname();
  const panelHidden = useSyncExternalStore(patientPanelPref.subscribe, patientPanelPref.get, patientPanelPref.getServer);
  const tabletLocked = useSyncExternalStore(tabletLock.subscribe, tabletLock.get, tabletLock.getServer);
  const panelSearch = useRef<HTMLInputElement>(null);
  const onPatientPage = isPatientRoute(pathname);
  const showPanel = !panelHidden && onPatientPage && !!user && can("patients.view");
  // "+" on the patient tabs: the list panel (shown if hidden) with its search box ready, or the top search on small screens.
  const findPatient = () => {
    patientPanelPref.set(false);
    setTimeout(() => {
      const box = panelSearch.current;
      if (box && box.offsetParent) box.focus();
      else window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    }, 50);
  };

  // Whether this tab has been signed in: a page opened in a tab that never was (typed URL, link, new tab) is kept so
  // login can return to it; after signing out it is not (the next person starts on their dashboard).
  const hadUser = useRef(false);
  useEffect(() => {
    if (ready && user && !user.chooseLocation) hadUser.current = true;
    // Signed out, or signed in but the location is still to be chosen (the sign-in page asks).
    if (ready && (!user || user.chooseLocation)) {
      if (!hadUser.current) {
        const here = window.location.pathname + window.location.search;
        try { if (safeReturn(here)) sessionStorage.setItem(RETURN_KEY, here); } catch {}
      }
      router.replace("/login");
    }
  }, [ready, user, router]);

  // Until sessionStorage has been read (server render + hydration) render the full shell so page
  // segments are part of the prerendered tree; once we know the user is signed out, render nothing
  // while the redirect to /login happens.
  if (ready && (!user || user.chooseLocation)) {
    return <div role="status" className="flex h-screen items-center justify-center bg-panel text-sm text-muted">Sign in to open this page…</div>;
  }
  // The intake tablet is with a patient: no EPR page (typed URL, reload, new tab) until the staff password.
  if (ready && user && tabletLocked) return <TabletLockScreen username={user.username} onForm={() => router.push("/intake")} />;

  return (
    <PatientProvider>
      {/* U-14: the first Tab on every page; jumps past the menu, top bar and patient list to the page itself. */}
      <a href="#main" onClick={e => {
        e.preventDefault();
        const main = document.getElementById("main");
        // Land on the page heading when there is one, so a screen reader starts there.
        const target = main?.querySelector<HTMLElement>("h1") ?? main;
        if (!target) return;
        if (target !== main) target.tabIndex = -1;
        target.focus();
      }} className="fixed left-3 top-3 z-[60] -translate-y-24 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-pop transition-transform focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring">
        Skip to main content
      </a>
      {/* Full-bleed app frame: fills the whole window, no outer margin. */}
      <div className="relative flex h-screen w-full overflow-hidden bg-white">
        <Sidebar />
        {/* The patient list runs the full height, beside the sidebar; the top bar and the page sit to its right.
            Only on patient pages (exam, doctor, prescription, appointments, billing, ...), not on the dashboard,
            pharmacy or admin pages. */}
        {showPanel && <PatientChrome><PatientsPanel searchRef={panelSearch} /></PatientChrome>}
        <div className="flex min-w-0 flex-1 flex-col bg-panel">
          <TopBar bare={pathname === "/appointments"} panelHidden={panelHidden && onPatientPage} onShowPanel={() => patientPanelPref.set(false)} tabs={<PatientTabs onAdd={findPatient} />} />
          <div className="flex min-h-0 flex-1">
            <main id="main" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-y-auto scroll-pb-24 px-2 pb-3 outline-none md:px-3">
              {/* Patient pages: module tabs and the page, with the patient's details in a column on the right (wide screens). */}
              <div className="flex w-full gap-3">
                <div className="min-w-0 flex-1">
                  {isPatientRoute(pathname) && <PatientChrome><PatientHead /><VisitBar /></PatientChrome>}
                  {/* Once the user is known, a page they lack permission for is not rendered at all (so it makes no API calls). */}
                  {ready && user && ROUTE_PERMS.get(pathname) && !can(ROUTE_PERMS.get(pathname)!) ? <NoAccess /> : <PatientPageBoundary>{children}</PatientPageBoundary>}
                </div>
              </div>
            </main>
            {/* The patient's details sit flush against the right edge, full height. */}
            {isPatientRoute(pathname) && <PatientChrome><PatientCard /></PatientChrome>}
          </div>
          <CrossLocationGate />
        </div>
      </div>
    </PatientProvider>
  );
}

/** Shown in place of every EPR page while the intake tablet is locked (see lib/tablet-lock). */
function TabletLockScreen({ username, onForm }: { username: string; onForm: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="grid min-h-screen place-items-center bg-panel p-6">
      <div className="max-w-md rounded-3xl bg-white p-8 text-center shadow-card">
        <Lock size={28} className="mx-auto text-muted" />
        <h1 className="mt-3 text-xl font-semibold">This tablet is in patient mode</h1>
        <p className="mt-2 text-muted">The EPR is locked while the tablet is with a patient. Please hand it back to the reception.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={onForm} className="px-5 py-3">Back to the form</Button>
          <Button variant="primary" onClick={() => setAsking(true)} className="px-5 py-3"><Lock size={16} /> Staff: unlock</Button>
        </div>
      </div>
      <StaffUnlock
        open={asking}
        username={username}
        purpose="Enter your password to unlock the EPR on this tablet."
        onClose={() => setAsking(false)}
        onUnlocked={() => { setAsking(false); tabletLock.unlock(); }}
      />
    </div>
  );
}
