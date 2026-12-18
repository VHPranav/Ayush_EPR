"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AreaChart, Delta, type Point } from "@/components/charts";
import { Avatar, Button, Card, Empty, PageHead, Pill, StatCard, Table, Td } from "@/components/ui";
import { actionLabel, detailText } from "@/lib/audit-labels";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime, money as fmtMoney } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { patientHome } from "@/lib/permissions";
import { roleLabel } from "@/lib/roles";
import { useToast } from "@/lib/toast";
import type { DuplicateFlag, RefundRequest } from "@/lib/types";
import { dismissDuplicate, mergeHref } from "@/components/duplicate-alert";
import { RX_AGE_WARN_DAYS, RxAgePill, rxAgeDays } from "@/components/rx-age";
import type { AuditEntry, ActiveAlert, DailyReceipts, PayMethod, DueReview, FollowUp, InvoiceRow, InvoiceSummary, PatientSummary, ScheduledSession, StockItem } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { useQueue } from "@/lib/queue";

type Range = 6 | 12;
const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const DAY = 86_400_000;
// "Dr. Kavita Rao" -> "Kavita" (skip honorifics when greeting)
const firstName = (full: string) => full.replace(/^(dr|nurse|mr|mrs|ms|prof)\.?\s+/i, "").split(" ")[0];

/** Registrations per calendar month for the last `months` months (oldest first), from the server's per-month counts. */
function monthlySeries(rows: { month: string; n: number }[], months: number): Point[] {
  const base = monthKey(new Date());
  const counts = new Map<number, number>();
  for (const r of rows) {
    const [y, m] = r.month.split("-").map(Number);
    counts.set(y * 12 + (m - 1), r.n);
  }
  return Array.from({ length: months }, (_, i) => {
    const k = base - (months - 1 - i);
    return { label: new Date(Math.floor(k / 12), k % 12, 1).toLocaleString(undefined, { month: "short" }), value: counts.get(k) ?? 0 };
  });
}

const daysUntil = (iso: string | null, now: number) => {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Math.ceil((new Date(+m[1], +m[2] - 1, +m[3]).getTime() - now) / DAY) : Infinity;
};

// Today's date in the browser's time zone (YYYY-MM-DD), as the Room schedule uses.
const localDay = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const SESSION_STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "gray" }> = {
  COMPLETED: { label: "Done", tone: "green" }, PLANNED: { label: "Planned", tone: "amber" },
  MISSED: { label: "Missed", tone: "red" }, CANCELLED: { label: "Cancelled", tone: "gray" },
};

/** A programme running now at this location (GET /api/programmes/ongoing). */
/** An investigation still open at this location (GET /api/investigations/pending). */
/** Prescribed but not scheduled yet at this location (GET /api/treatments/to-schedule). */
interface ToScheduleLine {
  row_id: string; treatment_name: string; frequency: string | null; duration: string | null; prescription_no: string; prescribed_at: string;
  patient_id: string; patient_name: string; uhid: string; prescriber_name: string | null; prescribed: number | null; remaining: number | null;
  planned: number; done: number; missed: number;
}
interface ToScheduleProgramme {
  prescription_id: string; prescription_no: string; prescribed_at: string; programme_name: string; programme_days: number | null;
  programme_start: string | null; patient_id: string; patient_name: string; uhid: string; prescriber_name: string | null;
}
/** One of my unsigned drafts (GET /api/drafts/mine). */
interface MyDraft { patient_id: string; patient_name: string; uhid: string; section: string; created_at: string; updated_at: string }
const DRAFT_FORM: Record<string, { label: string; href: string }> = {
  INTEGRATED_CLINICAL_ASSESSMENT: { label: "Doctor assessment", href: "/doctor" }, INITIAL_EXAM: { label: "Initial exam", href: "/exam" },
  AYURVEDA_ASSESSMENT: { label: "Ayurveda assessment", href: "/ayurveda" }, TREATMENT_PLAN: { label: "Treatment plan", href: "/treatment-plan" },
  NOTE: { label: "Clinical note", href: "/notes" },
};
interface PendingInvestigation {
  id: string; patient_id: string; patient_name: string; uhid: string; test_name: string; investigation_type: string | null;
  status: "REQUESTED" | "RESULTED"; urgency: "ROUTINE" | "URGENT"; lab: string | null; abnormal_flag: boolean;
  requested_date: string | null; result_date: string | null; days_waiting: number; ordered_by_name: string | null; mine: boolean;
}
interface OngoingProgramme {
  enrolment_id: string; patient_id: string; patient_name: string; uhid: string; programme_name: string;
  start_date: string; end_date: string; day_number: number; days: number; ended: boolean;
  total: number; completed: number; missed: number; today: number;
  last_review: { reviewed_at: string; decision: string; reviewed_by_name: string | null } | null;
}
const DECISION: Record<string, string> = { CONTINUE: "continue", MODIFY: "modified", STOP: "stopped" };

/** A prescription waiting at the pharmacy (GET /api/pharmacy/queue, newest first). */
interface WaitingRx {
  prescription_id: string; prescription_no: string; prescribed_at: string; patient_id: string; name: string; uhid: string;
  prescriber_user: string | null; prescriber_name: string | null; allergies: string[]; medicines: unknown[];
  review_status: "VALIDATED" | "QUERIED" | null; review_note: string | null;
}
/** One of the signed-in doctor's prescriptions not yet dispensed (GET /api/prescriptions/mine/waiting). */
interface MyWaitingRx {
  prescription_id: string; prescription_no: string; prescribed_at: string; patient_id: string; name: string; uhid: string;
  review_status: "VALIDATED" | "QUERIED" | null; review_note: string | null; reviewed_at: string | null; reviewed_by_name: string | null; medicines: number;
}
const REVIEW: Record<string, { label: string; tone: "green" | "amber" | "gray" }> = {
  VALIDATED: { label: "Validated", tone: "green" }, QUERIED: { label: "Queried", tone: "amber" },
};
/** "35 min", "3 h", "2 days": how long a prescription has been waiting. */
const waited = (iso: string, now: number) => {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} day${h < 48 ? "" : "s"}`;
};

const PAY_METHOD: Record<PayMethod, string> = { CASH: "Cash", CARD: "Card", BANK: "Bank", OTHER: "Other" };

/** Recent activity filters: sign-ins, looks at patient records, and everything that changed something. Looking at a
 * screen with no patient (a list, a report, this dashboard's own cards) stays in the audit log but not in this feed. */
type ActivityKind = "all" | "records" | "changes" | "signins";
const SIGN_IN = new Set(["LOGIN_SUCCESS", "LOGIN_FAILURE", "LOGOUT", "PASSWORD_CHANGED", "RESET_PASSWORD", "VERIFY_PASSWORD_FAILURE", "SWITCH_LOCATION"]);
const activityKind = (e: AuditEntry): Exclude<ActivityKind, "all"> | null => {
  if (SIGN_IN.has(e.action)) return "signins";
  if (/^(VIEW|PRINT|EXPORT|SEARCH|LIST)_/.test(e.action)) return e.patient_uhid ? "records" : null;
  return "changes";
};
const ACTIVITY_TABS: [ActivityKind, string][] = [["all", "All"], ["records", "Patient records"], ["changes", "Changes"], ["signins", "Sign-ins"]];
const FAILED = new Set(["LOGIN_FAILURE", "VERIFY_PASSWORD_FAILURE", "REFUSE_OTHER_LOCATION_RECORD"]);

/** A patient the signed-in user worked on lately (GET /api/activity/mine). */
interface MyActivity {
  patient_id: string; name: string; uhid: string; last_at: string; events: number;
  last_action: string; last_change: string | null; last_change_at: string | null;
}

const COLS: Record<number, string> = { 1: "xl:grid-cols-1", 2: "xl:grid-cols-2", 3: "xl:grid-cols-3", 4: "xl:grid-cols-4" };

/** U-08: "Show N more" under a dashboard list opens the rest of it in place; "Show fewer" closes it again. */
function MoreToggle({ total, limit, open, onToggle, tag = "li" }: { total: number; limit: number; open: boolean; onToggle: () => void; tag?: "li" | "div" }) {
  if (total <= limit) return null;
  const Tag = tag;
  return (
    <Tag className={tag === "div" ? "border-t border-line" : undefined}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="block w-full px-5 py-2.5 text-left text-sm font-semibold text-brand hover:bg-subtle">
        {open ? "Show fewer" : `Show ${total - limit} more`}
      </button>
    </Tag>
  );
}

export default function DashboardPage() {
  // Dashboard lists opened with "Show N more".
  const [openLists, setOpenLists] = useState<Record<string, boolean>>({});
  const cap = (k: string, n: number) => (openLists[k] ? undefined : n);
  const toggleList = (k: string) => setOpenLists(o => ({ ...o, [k]: !o[k] }));
  const { user, can } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const { open } = usePatient();
  const [range, setRange] = useState<Range>(6);
  // Wall-clock time must not be read during the server prerender (it would be frozen into the page),
  // so "now" is null until the page has mounted in the browser.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setNow(Date.now()), 0);
    return () => clearTimeout(t);
  }, []);

  // Each source is only requested when the role may read it, so no widget ever shows a 403.
  const dispenser = can("pharmacy.write"); // pharmacist: the dashboard is about dispensing and stock, not registrations
  const showMoney = can("billing.read");
  // Finance and the pharmacist have no patient-flow duties, so their dashboards skip registration figures.
  const admin = can("users.manage"); // administrators hold every permission, pharmacy included, but need the clinic overview
  const showPatients = can("patients.view") && (admin || (!dispenser && !(showMoney && !can("appointments.read"))));
  const showChart = showPatients && (can("patients.register") || can("billing.read"));
  const showAppts = can("appointments.read");
  const showStock = can("pharmacy.read");
  const showAudit = can("audit.read");

  const patients = useFetch<PatientSummary[]>(showPatients ? "/api/patients?q=" : null);
  const stats = useFetch<{ total: number; first?: string | null; months: { month: string; n: number }[] }>(showPatients ? "/api/stats/patients" : null);
  const followups = useFetch<FollowUp[]>(showAppts ? "/api/reception/followups?days=14" : null);
  const stock = useFetch<StockItem[]>(showStock ? "/api/pharmacy/stock" : null);
  const queue = useFetch<WaitingRx[]>(dispenser ? "/api/pharmacy/queue" : null);
  const money = useFetch<{ summary: InvoiceSummary; invoices: InvoiceRow[] }>(showMoney ? "/api/billing/invoices?status=OPEN" : null);
  const audit = useFetch<AuditEntry[]>(showAudit ? "/api/audit" : null);
  // Records of patients from another location opened in the last 7 days (an alert for the administrator).
  const weekAgo = now === null ? null : new Date(now - 7 * 864e5).toISOString().slice(0, 10);
  const crossOpens = useFetch<AuditEntry[]>(showAudit && weekAgo ? `/api/audit?otherLocation=1&from=${weekAgo}` : null);
  const reviews = useFetch<DueReview[]>(showAppts && can("clinical.read") ? "/api/reviews/due?days=14" : null);
  // Administrators see when the last backup was written (same check as System health).
  const health = useFetch<{ checkedAt: string; backups: { latest: string | null; maxAgeHours?: number; source?: string } | null }>(admin ? "/api/system/health" : null);
  const flags = useFetch<ActiveAlert[]>(can("clinical.read") ? "/api/alerts/active" : null);
  // Today's treatments at this location: the Room schedule's list for today (same permission).
  const today = now === null ? null : localDay(now);
  // Money received today at this location (the Finance page's daily receipts).
  const daily = useFetch<DailyReceipts>(showMoney && today ? `/api/finance/daily?date=${today}` : null);
  const todaySessions = useFetch<ScheduledSession[]>(showAppts && today ? `/api/therapy-schedule?date=${today}` : null);
  // T-12: whoever also dispenses sees one list (their own prescriptions marked "Yours"), not two of the same prescriptions.
  const mine = useFetch<MyWaitingRx[]>(can("prescriptions.write") && !dispenser ? "/api/prescriptions/mine/waiting" : null);
  const myActivity = useFetch<MyActivity[]>(can("patients.view") ? "/api/activity/mine" : null);
  const [activity, setActivity] = useState<ActivityKind>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const toSchedule = useFetch<{ treatments: ToScheduleLine[]; programmes: ToScheduleProgramme[] }>(can("clinical.read") ? "/api/treatments/to-schedule" : null);
  const ongoing = useFetch<OngoingProgramme[]>(can("clinical.read") ? "/api/programmes/ongoing" : null);
  const investigations = useFetch<PendingInvestigation[]>(can("chart.write") ? "/api/investigations/pending" : null);
  const [invMine, setInvMine] = useState(false);
  // Refunds and deposit returns waiting for a second person: shown to whoever can approve them.
  const refunds = useFetch<RefundRequest[]>(can("billing.refund") && can("billing.read") ? "/api/refund-requests?status=REQUESTED" : null);
  const drafts = useFetch<MyDraft[]>(can("clinical.write") ? "/api/drafts/mine" : null);
  const duplicates = useFetch<DuplicateFlag[]>(can("patients.merge") ? "/api/duplicate-flags" : null);
  const waiting = useQueue(showAppts);

  const series = useMemo(() => (stats.data ? monthlySeries(stats.data.months, range) : null), [stats.data, range]);
  // U-08: which months the chart covers, and (when the EPR's first registration falls inside them) where its data starts,
  // so a flat line at the start reads as "no records yet" rather than "no new patients".
  const rangeInfo = useMemo(() => {
    if (!stats.data) return null;
    const base = monthKey(new Date()), startK = base - (range - 1);
    const name = (k: number, year: boolean) => new Date(Math.floor(k / 12), k % 12, 1).toLocaleString(undefined, year ? { month: "short", year: "numeric" } : { month: "short" });
    const m = stats.data.first && /^(\d{4})-(\d{2})$/.exec(stats.data.first);
    const firstK = m ? +m[1] * 12 + (+m[2] - 1) : null;
    // Leading months with no registration at all (when the EPR's records do not simply start later).
    const zeros = series ? series.findIndex(p => p.value > 0) : -1;
    const lead = zeros >= 2 ? `${name(startK, false)} – ${name(startK + zeros - 1, true)}` : null;
    return {
      text: `${name(startK, Math.floor(startK / 12) !== Math.floor(base / 12))} – ${name(base, true)}`,
      startsAt: firstK !== null && firstK > startK ? name(firstK, true) : null,
      emptyLead: lead,
    };
  }, [stats.data, range, series]);
  const thisMonth = series?.[series.length - 1]?.value ?? 0;
  const lastMonth = series?.[series.length - 2]?.value ?? 0;

  const lowStock = useMemo(() => stock.data?.filter(s => s.low_stock) ?? [], [stock.data]);
  const expiring = useMemo(() => (now === null ? [] : stock.data?.filter(s => daysUntil(s.expiry_date, now) <= 30) ?? []), [stock.data, now]);
  const attention = useMemo(() => {
    const seen = new Set<string>();
    return [...lowStock, ...expiring].filter(s => (seen.has(s.stock_id) ? false : (seen.add(s.stock_id), true)));
  }, [lowStock, expiring]);

  const recentAudit = useMemo(() => (now === null ? [] : audit.data?.filter(e => new Date(e.event_time).getTime() >= now - DAY) ?? []), [audit.data, now]);
  const failedLogins = recentAudit.filter(e => e.action === "LOGIN_FAILURE").length;

  const num = (f: { loading: boolean; error: string }, v: number | string) => (f.loading ? "…" : f.error ? "—" : v);

  const cards: ReactNode[] = [];
  if (showPatients) {
    cards.push(<StatCard key="p" label="Patients" href="/reception" value={num(stats, stats.data?.total ?? 0)}
      hint={admin && !stats.loading && !stats.error ? <span>{thisMonth} new this month</span> : null} />);
    if (!admin) cards.push(
      <StatCard key="n" label="New this month" href="/reports" value={num(stats, thisMonth)}
        hint={!stats.loading && !stats.error ? <Delta value={thisMonth - lastMonth} label=" vs last month" /> : null} />,
    );
  }
  if (admin) {
    const latest = health.data?.backups?.latest;
    const ageH = latest ? (new Date(health.data!.checkedAt).getTime() - new Date(latest).getTime()) / 36e5 : null;
    const maxH = health.data?.backups?.maxAgeHours ?? 26;
    const label = !health.data ? null : !health.data.backups ? "Not monitored here" : ageH == null ? "No backup found" : ageH > maxH ? (maxH > 26 ? `Older than ${Math.round(maxH / 24)} days` : "Older than a day") : "Recent";
    cards.push(
      <StatCard key="bk" label="Last backup" href="/system" value={health.loading ? "…" : latest ? fmtDateTime(latest) : "—"}
        hint={label ? <span><Pill tone={!health.data!.backups ? "gray" : ageH == null ? "red" : ageH > maxH ? "amber" : "green"}>{label}</Pill></span> : null} />,
    );
  }
  if (showAppts) {
    // Today at this location: who is in the waiting room now, out of all of today's appointments.
    const g = waiting.groups;
    cards.push(
      <StatCard key="a" label="Waiting now" href="/queue" value={num(waiting, g.waiting.length)}
        hint={waiting.data ? <span className="font-semibold text-brand">{g.total} today · {g.done.filter(a => a.status === "COMPLETED").length} seen · {g.consulting.length} with doctor · {g.expected.length} expected</span> : null} />,
    );
  }
  if (showMoney) {
    const s = money.data?.summary;
    cards.push(<StatCard key="out" label="Outstanding" href="/billing?view=all" value={num(money, s ? fmtMoney(s.open_owed ?? s.open_total) : 0)} hint={s?.open_count ? <span className="font-semibold text-brand">{s.open_count} open invoice{s.open_count === 1 ? "" : "s"}</span> : null} />);
    cards.push(<StatCard key="inv" label="Invoiced this month" href="/finance" value={num(money, s ? fmtMoney(s.invoiced_month) : 0)} />);
  }
  if (dispenser) {
    cards.push(
      <StatCard key="q" label="Prescriptions to dispense" href="/dispensing" value={num(queue, queue.data?.length ?? 0)}
        hint={queue.data?.length ? <span className="font-semibold text-brand">Open dispensing</span> : null} />,
    );
  }
  if (showStock) {
    cards.push(
      <StatCard key="l" label="Low-stock medicines" href="/pharmacy" value={num(stock, lowStock.length)}
        hint={lowStock.length ? <Pill tone="amber">Needs reorder</Pill> : null} />,
    );
    cards.push(
      <StatCard key="e" label="Expiring within 30 days" href="/pharmacy" value={num({ loading: stock.loading || now === null, error: stock.error }, expiring.length)}
        hint={expiring.length ? <Pill tone="red">Check batches</Pill> : null} />,
    );
  }
  if (showAudit) {
    if (crossOpens.data?.length) {
      const people = new Set(crossOpens.data.map(e => `${e.username}|${e.patient_uhid}`)).size;
      cards.push(<StatCard key="xl" label="Records from another location · 7 days" href="/audit?other=1" value={people}
        hint={<span className="font-semibold text-brand">See who opened what in the Audit log</span>} />);
    }
    cards.push(<StatCard key="ev" label="Audit events · last 24h" href="/audit" value={num({ loading: audit.loading || now === null, error: audit.error }, recentAudit.length)} />);
    cards.push(
      <StatCard key="fl" label="Failed logins · last 24h" href="/audit?action=LOGIN_FAILURE" value={num({ loading: audit.loading || now === null, error: audit.error }, failedLogins)}
        hint={failedLogins ? <Pill tone="red">Review</Pill> : null} />,
    );
  }
  const shown = cards.slice(0, 4); // keep the headline row to four cards

  async function openPatient(id: string) {
    try {
      await open(id);
      router.push(patientHome(can));
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const apptPanel = showAppts && (
    <Card title="Upcoming appointments" bodyClass="p-0">
      {followups.error ? <Empty>Could not load: {followups.error}</Empty> : followups.loading ? <Empty>Loading…</Empty> : followups.data?.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {/* The signed-in doctor's own appointments come first; clicking a row opens that patient. */}
          {[...followups.data].sort((a, b) => Number(b.provider_user === user?.id) - Number(a.provider_user === user?.id)).slice(0, 6).map((a, i) => (
            <li key={a.appointment_id ?? i}>
              <button type="button" disabled={!a.patient_id || !can("patients.view")} onClick={() => a.patient_id && openPatient(a.patient_id)}
                className="flex w-full items-center gap-3 px-5 py-3.5 text-left enabled:hover:bg-subtle">
                <Avatar name={a.name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{a.name}</div>
                  <div className="truncate text-xs text-muted">{fmtDateTime(a.appointment_at)} · {a.type || "Appointment"}{a.room_name ? ` · ${a.room_name}` : ""}</div>
                </div>
                {a.provider_user && a.provider_user === user?.id && <Pill>Yours</Pill>}
              </button>
            </li>
          ))}
        </ul>
      ) : <Empty>No appointments in the next 14 days.</Empty>}
      <div className="border-t border-line px-5 py-3 text-sm"><Link href="/appointments" className="font-semibold text-brand hover:underline">View all appointments</Link></div>
    </Card>
  );

  const sessionsAll = (todaySessions.data ?? []).filter(x => x.status !== "CANCELLED");
  const hasMine = sessionsAll.some(x => x.therapist_id === user?.id);
  const sessionsShown = onlyMine && hasMine ? sessionsAll.filter(x => x.therapist_id === user?.id) : sessionsAll;
  const doneCount = sessionsShown.filter(x => x.status === "COMPLETED").length;
  const toCome = sessionsShown.filter(x => x.status === "PLANNED").length;
  const treatmentsPanel = showAppts && (
    <Card title={`Today's treatments${todaySessions.data ? ` · ${sessionsShown.length}` : ""}`} bodyClass="p-0"
      aside={hasMine ? (
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} /> Only mine
        </label>
      ) : undefined}>
      {todaySessions.error ? <Empty>Could not load: {todaySessions.error}</Empty> : !todaySessions.data ? <Empty>Loading…</Empty> : sessionsShown.length ? (
        <>
          <div className="border-b border-line px-5 py-2.5 text-sm text-ink-2">{doneCount} done · {toCome} to come{sessionsShown.length - doneCount - toCome ? ` · ${sessionsShown.length - doneCount - toCome} missed` : ""}</div>
          <ul className="m-0 list-none divide-y divide-line p-0">
            {sessionsShown.slice(0, cap("sessions", 10)).map(x => {
              const st = SESSION_STATUS[x.status] ?? { label: x.status, tone: "gray" as const };
              return (
                <li key={x.id}>
                  <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(x.patient_id); router.push("/sessions"); } catch (e) { toast(errMsg(e)); } }}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                    <div className="w-[88px] shrink-0 text-sm font-semibold tabular-nums text-ink">{x.start_time ? `${x.start_time}${x.end_time ? `–${x.end_time}` : ""}` : "No time"}</div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink">{x.patient_name} <span className="font-normal text-muted">{x.uhid}</span></div>
                      <div className="truncate text-xs text-muted">{[x.treatment_name || "Treatment", x.room_name, x.therapist_name, x.programme_name].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </button>
                </li>
              );
            })}
          </ul>
          <MoreToggle total={sessionsShown.length} limit={10} open={!!openLists.sessions} onToggle={() => toggleList("sessions")} tag="div" />
        </>
      ) : <Empty>{onlyMine && hasMine ? "No treatments for you today." : "No treatments booked today."}</Empty>}
      <div className="border-t border-line px-5 py-3 text-sm"><Link href="/therapy-schedule" className="font-semibold text-brand hover:underline">Open room schedule</Link></div>
    </Card>
  );

  const programmesPanel = can("clinical.read") && (
    <Card title={`Ongoing programmes${ongoing.data ? ` · ${ongoing.data.length}` : ""}`} bodyClass="p-0">
      {ongoing.error ? <Empty>Could not load: {ongoing.error}</Empty> : ongoing.loading || !ongoing.data ? <Empty>Loading…</Empty> : ongoing.data.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {ongoing.data.slice(0, cap("ongoing", 10)).map(e => (
            <li key={e.enrolment_id}>
              <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(e.patient_id); router.push("/sessions"); } catch (err) { toast(errMsg(err)); } }}
                className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                <Avatar name={e.patient_name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{e.patient_name} <span className="font-normal text-muted">{e.uhid}</span></div>
                  <div className="truncate text-xs text-muted">
                    {[e.programme_name, `${fmtDate(e.start_date)} – ${fmtDate(e.end_date)}`, `sessions ${e.completed} of ${e.total} done${e.missed ? `, ${e.missed} missed` : ""}`,
                      e.today ? `${e.today} today` : null,
                      e.last_review ? `last review ${fmtDate(e.last_review.reviewed_at)} (${DECISION[e.last_review.decision] ?? e.last_review.decision})` : "no doctor review yet"].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {e.ended ? <Pill tone="red">Ended, not closed</Pill> : <Pill tone="green">Day {e.day_number} of {e.days}</Pill>}
              </button>
            </li>
          ))}
          <MoreToggle total={ongoing.data.length} limit={10} open={!!openLists.ongoing} onToggle={() => toggleList("ongoing")} />
        </ul>
      ) : <Empty>No programmes running at this location.</Empty>}
    </Card>
  );

  // Treatments and programmes the doctor prescribed that nobody has booked yet, oldest first, to open the patient's Treatments page.
  const scheduleItems = toSchedule.data ? [
    ...toSchedule.data.programmes.map(p => ({ key: p.prescription_id, at: p.prescribed_at, patient_id: p.patient_id, patient_name: p.patient_name, uhid: p.uhid,
      what: `Programme: ${p.programme_name}`, detail: [p.programme_days ? `${p.programme_days} days` : null, p.programme_start ? `from ${fmtDate(p.programme_start)}` : null].filter(Boolean).join(", "),
      by: p.prescriber_name, rx: p.prescription_no, pill: "To enrol" })),
    ...toSchedule.data.treatments.map(l => ({ key: l.row_id, at: l.prescribed_at, patient_id: l.patient_id, patient_name: l.patient_name, uhid: l.uhid,
      what: l.treatment_name, detail: [l.frequency, l.duration].filter(Boolean).join(" · "),
      by: l.prescriber_name, rx: l.prescription_no, pill: l.remaining === null ? "As required" : `${l.remaining} of ${l.prescribed} to book` })),
  ].sort((a, b) => a.at.localeCompare(b.at)) : [];
  const schedulePanel = can("clinical.read") && (
    <Card title={`Treatments to schedule${toSchedule.data ? ` · ${scheduleItems.length}` : ""}`} bodyClass="p-0" aside={<span className="text-xs text-muted">prescribed, not booked yet</span>}>
      {toSchedule.error ? <Empty>Could not load: {toSchedule.error}</Empty> : !toSchedule.data ? <Empty>Loading…</Empty> : scheduleItems.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {scheduleItems.slice(0, cap("schedule", 10)).map(it => (
            <li key={it.key}>
              <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(it.patient_id); router.push("/sessions"); } catch (err) { toast(errMsg(err)); } }}
                className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                <Avatar name={it.patient_name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{it.patient_name} <span className="font-normal text-muted">{it.uhid}</span></div>
                  <div className="truncate text-xs text-muted">
                    {[`${it.what}${it.detail ? ` (${it.detail})` : ""}`, `${it.rx} · ${fmtDate(it.at)}`, it.by].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Pill tone="amber">{it.pill}</Pill>
              </button>
            </li>
          ))}
          <MoreToggle total={scheduleItems.length} limit={10} open={!!openLists.schedule} onToggle={() => toggleList("schedule")} />
        </ul>
      ) : <Empty>Everything prescribed is booked.</Empty>}
    </Card>
  );

  // My unsigned drafts: forms started and saved automatically but not signed yet. Hidden when there are none.
  const draftsPanel = !!drafts.data?.length && (
    <Card title={`Unsigned drafts · ${drafts.data.length}`} bodyClass="p-0" aside={<span className="text-xs text-muted">saved automatically, not in the record until signed</span>}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {drafts.data.slice(0, cap("drafts", 10)).map(d => {
          const form = DRAFT_FORM[d.section] ?? { label: d.section, href: "/record" };
          return (
            <li key={d.patient_id + d.section}>
              <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(d.patient_id); router.push(form.href); } catch (err) { toast(errMsg(err)); } }}
                className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                <Avatar name={d.patient_name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{d.patient_name} <span className="font-normal text-muted">{d.uhid}</span></div>
                  <div className="truncate text-xs text-muted">{form.label} · last saved {fmtDateTime(d.updated_at)}</div>
                </div>
                <Pill tone="amber">Not signed</Pill>
              </button>
            </li>
          );
        })}
        <MoreToggle total={drafts.data.length} limit={10} open={!!openLists.drafts} onToggle={() => toggleList("drafts")} />
      </ul>
    </Card>
  );

  // Investigations still open: results to review first (abnormal at the top), then requests waiting for their result.
  const invShown = (investigations.data ?? []).filter(i => !invMine || i.mine);
  const toReview = invShown.filter(i => i.status === "RESULTED").length;
  const investigationsPanel = can("chart.write") && (
    <Card title={`Investigations${investigations.data ? ` · ${investigations.data.length}` : ""}`} bodyClass="p-0"
      aside={<span className="flex items-center gap-3">
        {!!investigations.data?.some(i => i.mine) && (
          <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={invMine} onChange={e => setInvMine(e.target.checked)} /> Only mine</label>
        )}
        {investigations.data && <span className="text-xs text-muted">{toReview} to review · {invShown.length - toReview} awaiting result</span>}
      </span>}>
      {investigations.error ? <Empty>Could not load: {investigations.error}</Empty> : investigations.loading || !investigations.data ? <Empty>Loading…</Empty> : invShown.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {invShown.slice(0, cap("inv", 10)).map(i => (
            <li key={i.id}>
              <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(i.patient_id); router.push("/clinical"); } catch (err) { toast(errMsg(err)); } }}
                className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                <Avatar name={i.patient_name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{i.test_name} <span className="font-normal text-muted">· {i.patient_name} {i.uhid}</span></div>
                  <div className="truncate text-xs text-muted">
                    {[i.ordered_by_name ? `requested by ${i.ordered_by_name}` : null, i.lab,
                      i.status === "RESULTED" ? (i.result_date ? `result ${fmtDate(i.result_date)}` : "result received") : `waiting ${i.days_waiting === 0 ? "since today" : i.days_waiting === 1 ? "1 day" : `${i.days_waiting} days`}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {i.urgency === "URGENT" && <Pill tone="red">Urgent</Pill>}
                {i.abnormal_flag && <Pill tone="red">Abnormal</Pill>}
                {i.status === "RESULTED" ? <Pill tone="sky">To review</Pill> : <Pill tone="amber">Awaiting result</Pill>}
              </button>
            </li>
          ))}
          <MoreToggle total={invShown.length} limit={10} open={!!openLists.inv} onToggle={() => toggleList("inv")} />
        </ul>
      ) : <Empty>No investigations waiting for a result or a review.</Empty>}
    </Card>
  );

  // Refunds waiting for approval: the ones someone else asked for can be approved by this user; their own wait for another.
  const waitingRefunds = (refunds.data ?? []).filter(q => q.status === "REQUESTED");
  const toApprove = waitingRefunds.filter(q => q.requested_by !== user?.id);
  const refundPanel = can("billing.refund") && waitingRefunds.length > 0 && (
    <Card title={`Refunds waiting for approval · ${waitingRefunds.length}`} bodyClass="p-0"
      aside={<Link href="/finance" className="text-sm font-semibold text-brand hover:underline">Open finance</Link>}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {waitingRefunds.slice(0, cap("refunds", 8)).map(q => {
          const own = q.requested_by === user?.id;
          return (
            <li key={q.request_id}>
              <Link href="/finance" className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle">
                <Avatar name={q.patient_name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{q.patient_name} <span className="font-normal text-muted">{q.uhid}</span></div>
                  <div className="truncate text-xs text-muted">
                    {[q.kind === "DEPOSIT_RETURN" ? "Deposit return" : q.invoice_number, fmtMoney(q.amount), q.reason, `asked by ${q.requested_by_name ?? "—"}`,
                      now === null ? null : `waiting ${waited(q.requested_at, now)}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Pill tone={own ? "gray" : "amber"}>{own ? "Yours: another person approves" : "To approve"}</Pill>
              </Link>
            </li>
          );
        })}
        <MoreToggle total={waitingRefunds.length} limit={8} open={!!openLists.refunds} onToggle={() => toggleList("refunds")} />
      </ul>
      {!!toApprove.length && <p className="m-0 border-t border-line px-5 py-2.5 text-xs text-muted">{toApprove.length} to approve or reject on the Finance page.</p>}
    </Card>
  );

  // Patients who registered themselves on the intake tablet and may already have a record.
  const dupFlags = (duplicates.data ?? []).filter(f => f.matches.length);
  const duplicatePanel = dupFlags.length > 0 && (
    <Card title={`Possible duplicate patients · ${dupFlags.length}`} bodyClass="p-0"
      aside={<Link href="/patient-merge" className="text-sm font-semibold text-brand hover:underline">Open duplicate patients</Link>}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {dupFlags.slice(0, cap("dups", 8)).map(f => (
          <li key={f.flag_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <Avatar name={f.name} size={34} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-ink">{f.name} <span className="font-normal text-muted">{f.uhid} · {f.source}, {fmtDateTime(f.created_at)}</span></div>
              <div className="truncate text-xs text-muted">may be {f.matches.map(m => `${m.name} (${m.uhid}: ${m.reasons.join(", ")})`).join("; ")}</div>
            </div>
            <Link href={mergeHref(f.matches[0].patient_id, f.patient_id)}><Button className="px-3 py-1.5">Compare</Button></Link>
            <Button className="px-3 py-1.5" onClick={async () => { if (await dismissDuplicate(f, toast)) duplicates.reload(); }}>Not a duplicate</Button>
          </li>
        ))}
        <MoreToggle total={dupFlags.length} limit={8} open={!!openLists.dups} onToggle={() => toggleList("dups")} />
      </ul>
    </Card>
  );

  // Prescriptions waiting at the pharmacy for whoever dispenses (the Dispensing page's list): the user's own prescriptions
  // the pharmacist queried come first, then newest first. Own prescriptions are marked "Yours".
  const isMine = (r: WaitingRx) => !!user && r.prescriber_user === user.id;
  const rxRows = [...(queue.data ?? [])].sort((a, b) => Number(isMine(b) && b.review_status === "QUERIED") - Number(isMine(a) && a.review_status === "QUERIED"));
  const rxPanel = dispenser && (
    <Card title={`Prescriptions awaiting dispensing${queue.data ? ` · ${queue.data.length}` : ""}`} bodyClass="p-0"
      aside={<Link href="/dispensing" className="text-sm font-semibold text-brand hover:underline">Open dispensing</Link>}>
      {queue.error ? <Empty>Could not load: {queue.error}</Empty> : queue.loading || !queue.data ? <Empty>Loading…</Empty> : queue.data.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {rxRows.slice(0, 10).map(r => {
            const review = r.review_status ? REVIEW[r.review_status] : { label: "Not reviewed", tone: "gray" as const };
            return (
              <li key={r.prescription_id}>
                <Link href="/dispensing" className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle">
                  <Avatar name={r.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{r.name} <span className="font-normal text-muted">{r.uhid}</span></div>
                    <div className="truncate text-xs text-muted">
                      {[r.prescription_no, r.prescriber_name, r.medicines.length ? `${r.medicines.length} medicine${r.medicines.length === 1 ? "" : "s"}` : null,
                        now === null || rxAgeDays(r.prescribed_at, now) >= RX_AGE_WARN_DAYS ? null : `waiting ${waited(r.prescribed_at, now)}`,
                        r.review_status === "QUERIED" && r.review_note ? `query: ${r.review_note}` : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <span className="flex shrink-0 gap-1.5">
                    <RxAgePill prescribedAt={r.prescribed_at} now={now} />
                    {isMine(r) && <Pill tone="sky">Yours</Pill>}
                    {r.allergies.length > 0 && <span title={r.allergies.join(", ")}><Pill tone="red">Allergies</Pill></span>}
                    <Pill tone={review.tone}>{review.label}</Pill>
                  </span>
                </Link>
              </li>
            );
          })}
          {queue.data.length > 10 && <li><Link href="/dispensing" className="block px-5 py-2.5 text-sm font-semibold text-brand hover:bg-subtle">and {queue.data.length - 10} more: open Dispensing</Link></li>}
        </ul>
      ) : <Empty>No prescriptions waiting. Everything has been dispensed.</Empty>}
    </Card>
  );

  // The doctor's own prescriptions still at the pharmacy; a query from the pharmacist comes first.
  const queried = mine.data?.filter(r => r.review_status === "QUERIED").length ?? 0;
  const myRxPanel = can("prescriptions.write") && !!mine.data?.length && (
    <Card title={`Your prescriptions waiting · ${mine.data.length}`} bodyClass="p-0"
      aside={queried ? <Pill tone="amber">{queried} queried by the pharmacist</Pill> : null}>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {mine.data.slice(0, cap("mine", 8)).map(r => {
          const review = r.review_status ? REVIEW[r.review_status] : { label: "Not reviewed", tone: "gray" as const };
          return (
            <li key={r.prescription_id}>
              <button type="button" disabled={!can("patients.view")} onClick={async () => { try { await open(r.patient_id); router.push("/prescription"); } catch (err) { toast(errMsg(err)); } }}
                className="flex w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-subtle">
                <Avatar name={r.name} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-ink">{r.name} <span className="font-normal text-muted">{r.uhid}</span></div>
                  <div className="truncate text-xs text-muted">
                    {[r.prescription_no, r.medicines ? `${r.medicines} medicine${r.medicines === 1 ? "" : "s"}` : null,
                      now === null || rxAgeDays(r.prescribed_at, now) >= RX_AGE_WARN_DAYS ? null : `waiting ${waited(r.prescribed_at, now)}`,
                      r.review_status === "QUERIED" ? `query${r.reviewed_by_name ? ` from ${r.reviewed_by_name}` : ""}: ${r.review_note || "no note"}` : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <span className="flex shrink-0 gap-1.5">
                  <RxAgePill prescribedAt={r.prescribed_at} now={now} />
                  <Pill tone={review.tone}>{review.label}</Pill>
                </span>
              </button>
            </li>
          );
        })}
        <MoreToggle total={mine.data.length} limit={8} open={!!openLists.mine} onToggle={() => toggleList("mine")} />
      </ul>
    </Card>
  );

  // The latest audit entries (already loaded for the counts above), for those who may read the audit log.
  const activityRows = (audit.data ?? []).filter(e => { const k = activityKind(e); return k !== null && (activity === "all" || k === activity); });
  const activityPanel = showAudit && (
    <Card title="Recent activity" bodyClass="p-0"
      aside={<Link href="/audit" className="text-sm font-semibold text-brand hover:underline">Open audit log</Link>}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3">
        <div className="text-sm text-muted">
          {audit.data && now !== null ? <>{recentAudit.length} event{recentAudit.length === 1 ? "" : "s"} in the last 24 h · {failedLogins
            ? <span className="font-semibold text-red-700">{failedLogins} failed sign-in{failedLogins === 1 ? "" : "s"}</span> : "no failed sign-ins"}</> : null}
        </div>
        <div className="flex gap-1 text-sm font-medium" role="tablist" aria-label="Show">
          {ACTIVITY_TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={activity === k} onClick={() => setActivity(k)}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 ${activity === k ? "bg-hover text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      </div>
      {audit.error ? <Empty>Could not load: {audit.error}</Empty> : audit.loading || !audit.data ? <Empty>Loading…</Empty> : activityRows.length ? (
        <Table head={["Time", "User", "Action", "Patient", "Location", "Details"]}>
          {activityRows.slice(0, 10).map((e, i) => (
            <tr key={e.audit_id ?? i}>
              <Td>{fmtDateTime(e.event_time)}</Td>
              <Td>{e.display_name || e.username || "—"}</Td>
              <Td><span className="flex flex-wrap items-center gap-1.5">{actionLabel(e.action)}{FAILED.has(e.action) && <Pill tone="red">Failed</Pill>}</span></Td>
              <Td>{e.patient_uhid || "—"}</Td>
              <Td>
                <span className="flex flex-wrap items-center gap-1.5">{e.location_name || "—"}
                  {e.details?.otherLocation === true && <Pill tone="amber">Patient at {e.patient_location_name || "another location"}</Pill>}</span>
              </Td>
              <Td><span className="line-clamp-2 max-w-[28rem] text-xs text-muted">{detailText(e.details && { ...e.details, patientId: undefined }, e.refs) || "—"}</span></Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>Nothing of this kind in the latest entries.</Empty>}
    </Card>
  );

  // The patients this user worked on lately, to pick up where they left off.
  const myActivityPanel = can("patients.view") && !!myActivity.data?.length && (
    <Card title="Your recent activity" bodyClass="p-0">
      <ul className="m-0 list-none divide-y divide-line p-0">
        {myActivity.data.map(a => (
          <li key={a.patient_id}>
            <button type="button" onClick={() => openPatient(a.patient_id)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle">
              <Avatar name={a.name} size={34} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-ink">{a.name} <span className="font-normal text-muted">{a.uhid}</span></div>
                <div className="truncate text-xs text-muted">
                  {a.last_change && a.last_change_at ? `${actionLabel(a.last_change)} · ${fmtDateTime(a.last_change_at)}` : `${actionLabel(a.last_action)} · ${fmtDateTime(a.last_at)}`}
                  {a.last_change && a.last_change !== a.last_action ? ` · last opened ${fmtDateTime(a.last_at)}` : ""}
                </div>
              </div>
              <span className="shrink-0 text-xs text-muted">{a.events} action{a.events === 1 ? "" : "s"}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );

  return (
    <div className="[&>section]:mb-3">
      <PageHead
        title="Dashboard"
        subtitle={`Welcome back${user ? `, ${firstName(user.name)}` : ""}. ${user ? `Signed in as ${user.roles.map(roleLabel).join(", ")}.` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can("patients.register") && <Link href="/reception"><Button variant="primary">Register patient</Button></Link>}
            {can("pharmacy.write") && <Link href="/dispensing"><Button variant="primary">Dispense</Button></Link>}
            {can("pharmacy.write") && <Link href="/pharmacy"><Button>Add stock</Button></Link>}
            {can("audit.read") && <Link href="/audit"><Button>Open audit log</Button></Link>}
          </div>
        }
      />

      {shown.length > 0 && <div className={`mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 ${COLS[shown.length]}`}>{shown}</div>}

      {(showChart || showAppts) && (
        <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-3">
          {showChart && (
            <section className={`rounded-2xl bg-white p-6 shadow-card ${showAppts ? "xl:col-span-2" : "xl:col-span-3"}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-base font-semibold text-ink">New patients{rangeInfo && <span className="font-normal text-muted"> · {rangeInfo.text}</span>}</div>
                  <div className="mt-3 text-[32px] font-semibold leading-9 tracking-tight text-ink">{series ? series.reduce((s, p) => s + p.value, 0) : "…"}</div>
                </div>
                <div className="flex gap-1 text-sm font-medium" role="tablist" aria-label="Range">
                  {([6, 12] as Range[]).map(r => (
                    <button key={r} role="tab" aria-selected={range === r} onClick={() => setRange(r)}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 ${range === r ? "bg-hover text-ink" : "text-muted hover:text-ink"}`}>
                      {r} months
                    </button>
                  ))}
                </div>
              </div>
              {rangeInfo?.startsAt ? <p className="m-0 mt-1 text-sm text-muted">Patient records in the EPR start in {rangeInfo.startsAt}; earlier months show 0.</p>
                : rangeInfo?.emptyLead ? <p className="m-0 mt-1 text-sm text-muted">No patients were registered {rangeInfo.emptyLead}.</p> : null}
              {series ? <AreaChart data={series} /> : <Empty>{stats.error ? `Could not load: ${stats.error}` : "Loading…"}</Empty>}
            </section>
          )}
          {apptPanel}
        </div>
      )}

      {duplicatePanel}
      {refundPanel}
      {rxPanel}

      {draftsPanel}
      {myRxPanel}

      {treatmentsPanel}

      {programmesPanel}
      {schedulePanel}
      {investigationsPanel}

      {!!flags.data?.length && (
        <Card title={`Red flags · ${flags.data.length}`} bodyClass="p-0">
          <ul className="m-0 list-none divide-y divide-line p-0">
            {flags.data.slice(0, 8).map(a => (
              <li key={a.alert_id}>
                <button type="button" onClick={async () => { try { await open(a.patient_id); router.push("/safety"); } catch (e) { toast(errMsg(e)); } }}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle">
                  <Avatar name={a.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{a.name} <span className="font-normal text-muted">{a.uhid}</span></div>
                    <div className="truncate text-xs text-muted">{a.title}</div>
                  </div>
                  <Pill tone={a.severity === "CRITICAL" ? "red" : "amber"}>{a.severity === "CRITICAL" ? "Critical" : "Warning"}</Pill>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!!reviews.data?.length && (
        <Card title="Reviews due · 14 days" bodyClass="p-0">
          <ul className="m-0 list-none divide-y divide-line p-0">
            {reviews.data.slice(0, 8).map(r => (
              <li key={r.review_id}>
                <button type="button" onClick={async () => { try { await open(r.patient_id); router.push(r.kind === "PLAN" ? "/treatment-plan" : "/progress"); } catch (e) { toast(errMsg(e)); } }}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle">
                  <Avatar name={r.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{r.name} <span className="font-normal text-muted">{r.uhid}</span></div>
                    <div className="truncate text-xs text-muted">{r.label} · due {fmtDate(r.due_date)}</div>
                  </div>
                  <Pill tone={r.overdue ? "red" : "amber"}>{r.overdue ? "Overdue" : "Due"}</Pill>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {myActivityPanel}

      {activityPanel}

      {showPatients && (
        <Card title="Recent patients" aside={<Link href="/reception" className="text-sm font-semibold text-brand hover:underline">View directory</Link>}>
          {patients.error ? <Empty>Could not load: {patients.error}</Empty> : patients.loading ? <Empty>Loading…</Empty> : patients.data?.length ? (
            <Table head={["UHID", "Name", "DOB", "Sex", "Phone", ""]}>
              {patients.data.slice(0, 5).map(p => (
                <tr key={p.patient_id}>
                  <Td>{p.uhid}</Td><Td>{p.name}</Td><Td>{fmtDate(p.dob)}</Td><Td>{p.sex || "—"}</Td><Td>{p.phone || "—"}</Td>
                  <Td><Button onClick={() => openPatient(p.patient_id)}>Open</Button></Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No patients yet.</Empty>}
        </Card>
      )}

      {showMoney && (
        <Card title="Open invoices" aside={<Link href="/billing?view=all" className="text-sm font-semibold text-brand hover:underline">View all</Link>}>
          {daily.data && (() => {
            const t = daily.data.totals;
            const methods = (Object.keys(PAY_METHOD) as PayMethod[]).filter(m => t.byMethod[m].payments || t.byMethod[m].refunds)
              .map(m => `${PAY_METHOD[m]} ${fmtMoney(t.byMethod[m].payments - t.byMethod[m].refunds)}`);
            return (
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold text-ink">Received today {fmtMoney(t.net)}</span>
                <span className="text-muted">{[...methods, t.refunds ? `refunds ${fmtMoney(t.refunds)}` : null].filter(Boolean).join(" · ") || "no payments yet"}</span>
                {can("billing.read") && <Link href="/finance" className="font-semibold text-brand hover:underline">Daily receipts</Link>}
              </div>
            );
          })()}
          {money.error ? <Empty>Could not load: {money.error}</Empty> : money.loading ? <Empty>Loading…</Empty> : money.data?.invoices.length ? (
            <Table head={["Invoice", "Date", "Patient", "Total", "Owed"]}>
              {money.data.invoices.slice(0, 5).map(i => (
                <tr key={i.id}><Td>{i.invoice_number}</Td><Td>{fmtDate(i.account_date)}</Td><Td>{i.name}</Td><Td>{fmtMoney(i.total)}</Td><Td>{fmtMoney(Number(i.total) - Number(i.paid_net ?? 0))}</Td></tr>
              ))}
            </Table>
          ) : <Empty>No open invoices. Everything is paid.</Empty>}
        </Card>
      )}

      {showStock && (
        <Card title="Pharmacy attention" aside={<Link href="/pharmacy" className="text-sm font-semibold text-brand hover:underline">Open pharmacy</Link>}>
          {stock.error ? <Empty>Could not load: {stock.error}</Empty> : stock.loading ? <Empty>Loading…</Empty> : attention.length ? (
            <Table head={["Medicine", "Batch", "Expiry", "Qty", "Reorder level", "Status"]}>
              {attention.slice(0, 8).map(s => {
                const d = now === null ? Infinity : daysUntil(s.expiry_date, now);
                return (
                  <tr key={s.stock_id}>
                    <Td>{s.medicine_name}</Td><Td>{s.batch_no || "—"}</Td><Td>{fmtDate(s.expiry_date)}</Td><Td>{s.quantity}</Td><Td>{s.reorder_level}</Td>
                    <Td>
                      <span className="flex gap-1.5">
                        {s.low_stock && <Pill tone="amber">Low stock</Pill>}
                        {d <= 30 && <Pill tone="red">{d < 0 ? "Expired" : `Expires in ${d}d`}</Pill>}
                      </span>
                    </Td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>Nothing needs attention — stock levels and expiry dates look fine.</Empty>}
        </Card>
      )}
    </div>
  );
}
