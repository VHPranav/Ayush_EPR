"use client";

// Management reports for a period at the current location: attendance, revenue, programme sales and completion,
// pharmacy, outstanding invoices, therapist and room utilisation and outcome summaries. Printable.
import Link from "next/link";
import { CircleCheck, CircleMinus, CircleX } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { fmtDate, money } from "@/lib/format";
import { printReport } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { sessionTypeLabel } from "@/lib/session-types";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Empty, Field, Input, PageHead, Pill, StatCard, Table, Td, ViewOnly } from "@/components/ui";

interface Utilisation {
  name: string; done: number; missed?: number; hours: number; utilisation: number | null; leave_days?: number; closed_days?: number;
  /** Therapists only: completed sessions by type, and the average physiotherapy pain before / after. */
  panchakarma?: number; yoga?: number; physio?: number; speech?: number; neuro?: number; other?: number; pain_before?: number | null; pain_after?: number | null; pain_sessions?: number;
}
/** One doctor / clinician: appointments booked with them and the clinical records they wrote in the period. */
interface Clinician {
  user_id: string; name: string; total: number; attended: number; no_show: number; cancelled: number; scheduled: number; attendanceRate: number | null;
  hours: number; available: number; availableFrom: "weekly hours" | "standard"; utilisation: number | null;
  assessments: number; exams: number; ayurveda: number; plans: number; prescriptions: number;
}
/** One programme's enrolments running in the period: how they ended and how many of their sessions were attended. */
interface ProgrammeCompletion {
  name: string; enrolments: number; active: number; completed: number; stopped: number; cancelled: number;
  sessions_done: number; sessions_missed: number; sessions_total: number; completionRate: number | null; attendanceRate: number | null;
}
/** Outcome figures for a group of patients (all, one programme or one kind of session). */
interface OutcomeGroup { grp?: string; patients: number; avg_baseline: number; avg_latest: number; avg_change: number; improved: number; unchanged: number; worse: number; improvedRate: number | null }
interface OutcomeScale extends OutcomeGroup {
  scale_id: string; name: string; unit: string | null; higher_is_better: boolean | null; meaningfulChange?: number | null;
  byProgramme: OutcomeGroup[]; byType: OutcomeGroup[];
  patientList: { patient_id: string; uhid: string; name?: string; baseline: number; latest: number; change: number; baseline_date: string; latest_date: string }[];
}
/** A KPI switched on under KPI targets, with its value for the period (null: no data). */
interface KpiResult { id: string; label: string; unit: string; better: "higher" | "lower"; target: number; actual: number | null; met: boolean | null;
  /** What the figure was worked out from (e.g. "18 of 22 appointments due"); a small sample is under 5 cases. */
  basis?: string; sample?: number | null; smallSample?: boolean }
interface Kpis {
  from: string; to: string; workingDays: number; hoursPerDay: number;
  appointments: { total: number; attended: number; noShow: number; cancelled: number; scheduled: number; attendanceRate: number | null };
  sessions: { completed: number; missed: number; planned: number; cancelled: number; patients: number };
  newPatients: number;
  days: { date: string; appointments: number; sessions: number; patients: number }[];
  revenue: { invoiced: number; received: number };
  programmes: { sales: { name: string; sold: number; revenue: number }[]; sold: number; revenue: number; running: number; completed: number; cancelled: number; stopped?: number; active: number; sessionsDone: number; sessionsMissed: number; sessionsTotal: number; attendanceRate: number | null;
    byProgramme?: ProgrammeCompletion[] };
  pharmacy: { prescriptions: number; units: number; value: number; invoiced: number };
  outstanding: { invoices: number; owed: number; overdue: number };
  therapists: Utilisation[];
  clinicians?: Clinician[];
  kpis?: KpiResult[];
  rooms: Utilisation[];
  /** Neuro-rehabilitation patients with 2+ sessions recording an assistance level: first vs last level. */
  neuroRehab?: { patients: number; improved: number; same: number; worse: number };
  outcomes: { name: string; unit: string | null; higher_is_better: boolean | null; patients: number; avg_change: number; improved: number; unchanged: number; worse: number; improvedRate?: number | null }[];
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const kpiValue = (k: KpiResult, v: number | null) => (v === null ? "—" : k.unit === "%" ? `${v}%` : k.unit === "€" ? money(v) : `${v} ${k.unit}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const signed = (v: number, unit?: string | null) => `${v > 0 ? "+" : ""}${v}${unit ? ` ${unit}` : ""}`;

/** One location's key figures for the period, from GET /api/reports/locations. */
interface LocationRow {
  id: string; name: string; code: string; current: boolean;
  appointments: { total: number; attended: number; noShow: number; attendanceRate: number | null };
  sessions: { completed: number; missed: number };
  newPatients: number;
  revenue: { invoiced: string | number; received: string | number };
  outstanding: { owed: string | number; invoices: number };
  programmes: { running: number; completed: number; stopped: number; attendanceRate: number | null; completionRate: number | null };
  noShowRate: number | null; patientsImproved: number | null;
  clinicians: { hours: number; utilisation: number | null };
  therapists: { hours: number; utilisation: number | null };
  rooms: { hours: number; utilisation: number | null };
  kpisMet: number; kpisWithData: number; kpis: KpiResult[];
}

export default function ReportsPage() {
  const { can, user } = useAuth();
  const toast = useToast();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      const now = new Date();
      setFrom(f => f || iso(new Date(now.getFullYear(), now.getMonth(), 1)));
      setTo(v => v || iso(now));
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const allowed = can("reports.read");
  const valid = !!from && !!to && from <= to;
  const { data, error, loading } = useFetch<Kpis>(allowed && valid ? `/api/reports/kpis?from=${from}&to=${to}` : null);
  const outcomes = useFetch<{ scales: OutcomeScale[] }>(allowed && valid ? `/api/reports/outcomes?from=${from}&to=${to}` : null);
  // Locations side by side: only for someone who works at more than one (a Super Administrator works at all of them).
  const multi = (user?.locations?.length ?? 0) > 1;
  const byLocation = useFetch<{ locations: LocationRow[] }>(allowed && valid && multi ? `/api/reports/locations?from=${from}&to=${to}` : null);
  const preset = (months: number) => {
    const now = new Date();
    setFrom(iso(new Date(now.getFullYear(), now.getMonth() - months + 1, 1)));
    setTo(iso(now));
  };

  function print() {
    if (!data) return;
    const d = data;
    const ok = printReport(`Reports · ${fmtDate(from)} – ${fmtDate(to)}`, user?.location?.name ?? "", [
      ...(byLocation.data?.locations.length ? [{ heading: "All locations", head: ["Location", ...LOCATION_ROWS.map(r => r.label)],
        rows: byLocation.data.locations.map(l => [l.name, ...LOCATION_ROWS.map(r => r.text(l))]) }] : []),
      ...(d.kpis?.length ? [{ heading: "KPI targets", head: ["Key figure", "Actual", "Target", "Status", "Based on"],
        rows: d.kpis.map(k => [k.label, kpiValue(k, k.actual), `${k.better === "higher" ? "≥" : "≤"} ${kpiValue(k, k.target)}`, k.met === null ? "No data" : k.met ? "Met" : "Not met",
          `${k.basis ?? ""}${k.smallSample ? " (small sample)" : ""}`]) }] : []),
      { heading: "Key figures", head: ["", "Value"], rows: [
        ["Appointments (attended / no-show)", `${d.appointments.total} (${d.appointments.attended} / ${d.appointments.noShow})`],
        ["Appointment attendance", pct(d.appointments.attendanceRate)],
        ["Therapy sessions done / missed", `${d.sessions.completed} / ${d.sessions.missed}`],
        ["New patients", String(d.newPatients)],
        ["Invoiced", d.revenue.invoiced], ["Received (net of refunds)", d.revenue.received],
        ["Programmes sold", `${d.programmes.sold}`], ["Programme sales", d.programmes.revenue],
        ["Programme session attendance", pct(d.programmes.attendanceRate)],
        ["Medicines dispensed (value at selling price)", d.pharmacy.value], ["Pharmacy invoiced", d.pharmacy.invoiced],
        [`Outstanding (${d.outstanding.invoices} open, ${d.outstanding.overdue} overdue)`, d.outstanding.owed],
      ] },
      { heading: "Programme sales", head: ["Programme", "Sold", "Revenue"], rows: d.programmes.sales.map(p => [p.name, String(p.sold), p.revenue]) },
      { heading: "Programme completion (programmes running in the period)", head: ["Programme", "Running", "Active", "Completed", "Stopped", "Cancelled", "Completion", "Sessions done / missed / booked", "Attendance"],
        rows: (d.programmes.byProgramme ?? []).map(p => [p.name, String(p.enrolments), String(p.active), String(p.completed), String(p.stopped), String(p.cancelled), pct(p.completionRate), `${p.sessions_done} / ${p.sessions_missed} / ${p.sessions_total}`, pct(p.attendanceRate)]) },
      { heading: "Clinician utilisation", head: ["Clinician", "Appointments", "Attended", "No-show", "Cancelled", "Hours booked / available", "Utilisation", "Assessments", "Initial exams", "Prescriptions"],
        rows: (d.clinicians ?? []).map(c => [c.name, String(c.total), `${c.attended} (${pct(c.attendanceRate)})`, String(c.no_show), String(c.cancelled), `${c.hours} / ${c.available}`, pct(c.utilisation), String(c.assessments + c.ayurveda), String(c.exams), String(c.prescriptions)]) },
      { heading: `Therapist utilisation (${d.hoursPerDay} h days, Mon–Sat, less leave)`, head: ["Therapist", "Sessions done", "Missed", "Hours booked", "Utilisation", "Panchakarma / Yoga / Physio / Speech / Neuro-rehab / Other", "Physio pain before → after"],
        rows: d.therapists.map(t => [t.name, String(t.done), String(t.missed ?? 0), String(t.hours), pct(t.utilisation), `${t.panchakarma ?? 0} / ${t.yoga ?? 0} / ${t.physio ?? 0} / ${t.speech ?? 0} / ${t.neuro ?? 0} / ${t.other ?? 0}`, painText(t)]) },
      { heading: "Neuro-rehabilitation: assistance level", head: ["Result"], rows: [[neuroText(d.neuroRehab)]] },
      { heading: "Room utilisation", head: ["Room", "Sessions done", "Hours booked", "Utilisation"], rows: d.rooms.map(r => [r.name, String(r.done), String(r.hours), pct(r.utilisation)]) },
      { heading: "Outcomes (baseline → latest score in the period)", head: ["Scale", "Patients", "Improved", "Unchanged", "Worse", "Average change"], rows: d.outcomes.map(o => [o.name, String(o.patients), String(o.improved), String(o.unchanged), String(o.worse), `${o.avg_change > 0 ? "+" : ""}${o.avg_change}${o.unit ? ` ${o.unit}` : ""}`]) },
      ...(outcomes.data?.scales ?? []).flatMap(o => [
        { heading: `Outcome summary: ${o.name} (${plural(o.patients, "patient")}, ${pct(o.improvedRate)} improved, ${o.avg_baseline} → ${o.avg_latest})`, head: ["Group", "Patients", "Improved", "Unchanged", "Worse", "Average change"],
          rows: [...o.byType.map(g => [`Sessions: ${sessionTypeLabel(g.grp)}`, g]), ...o.byProgramme.map(g => [`Programme: ${g.grp}`, g])].map(([label, g]) => {
            const x = g as OutcomeGroup;
            return [label as string, String(x.patients), `${x.improved} (${pct(x.improvedRate)})`, String(x.unchanged), String(x.worse), signed(x.avg_change, o.unit)];
          }) },
      ]),
      { heading: "Daily attendance", head: ["Date", "Appointments", "Sessions done", "Patients seen"], rows: d.days.filter(x => x.appointments || x.sessions || x.patients).map(x => [fmtDate(x.date), String(x.appointments), String(x.sessions), String(x.patients)]) },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  if (!allowed) return <><PageHead title="Reports" /><ViewOnly what="reports" /></>;
  return (
    <>
      <PageHead title="Reports" subtitle={`Attendance, revenue, programmes, utilisation and outcomes${user?.location ? ` at ${user.location.name}` : ""}.`} />
      <Card title="Period" aside={<span className="flex items-center gap-3"><Link href="/reports/targets" className="text-sm font-semibold text-brand hover:underline">KPI targets</Link><Button onClick={print} disabled={!data}>Print</Button></span>}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
          <div className="mb-4 flex flex-wrap gap-2">
            {([[1, "This month"], [3, "Last 3 months"], [12, "Last 12 months"]] as const).map(([n, label]) => <Button key={n} onClick={() => preset(n)}>{label}</Button>)}
          </div>
        </div>
        {!valid && from && to && <p className="m-0 text-sm text-red-600">The period ends before it starts.</p>}
      </Card>
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : loading || !data ? <Card><Empty>Loading…</Empty></Card> : <Report d={data} outcomes={outcomes.data?.scales ?? null} outcomesError={outcomes.error} />}
      {multi && <LocationComparison rows={byLocation.data?.locations ?? null} error={byLocation.error} />}
    </>
  );
}

/** The figures compared across locations, in order; each as text for the screen and the print. */
const LOCATION_ROWS: { label: string; text: (l: LocationRow) => string }[] = [
  { label: "Appointments", text: l => String(l.appointments.total) },
  { label: "Attendance", text: l => pct(l.appointments.attendanceRate) },
  { label: "No-show rate", text: l => pct(l.noShowRate) },
  { label: "New patients", text: l => String(l.newPatients) },
  { label: "Therapy sessions done / missed", text: l => `${l.sessions.completed} / ${l.sessions.missed}` },
  { label: "Clinician utilisation", text: l => `${pct(l.clinicians.utilisation)} (${l.clinicians.hours} h)` },
  { label: "Therapist utilisation", text: l => `${pct(l.therapists.utilisation)} (${l.therapists.hours} h)` },
  { label: "Room utilisation", text: l => `${pct(l.rooms.utilisation)} (${l.rooms.hours} h)` },
  { label: "Programmes running / completed", text: l => `${l.programmes.running} / ${l.programmes.completed}` },
  { label: "Programme completion", text: l => pct(l.programmes.completionRate) },
  { label: "Programme session attendance", text: l => pct(l.programmes.attendanceRate) },
  { label: "Patients improved", text: l => pct(l.patientsImproved) },
  { label: "Invoiced", text: l => money(l.revenue.invoiced) },
  { label: "Received (net of refunds)", text: l => money(l.revenue.received) },
  { label: "Outstanding", text: l => `${money(l.outstanding.owed)} (${l.outstanding.invoices})` },
  { label: "KPI targets met", text: l => (l.kpis.length ? `${l.kpisMet} of ${l.kpis.length}${l.kpisWithData < l.kpis.length ? ` (${l.kpis.length - l.kpisWithData} no data)` : ""}` : "—") },
];

/** Every location the user works at side by side for the period. The rest of the page is the current location only. */
function LocationComparison({ rows, error }: { rows: LocationRow[] | null; error: string | null }) {
  return (
    <Card title="All locations" aside={<span className="text-xs text-muted">Same period, side by side · the cards above are for the location you are working in</span>}>
      {error ? <Empty>Could not load: {error}</Empty> : rows === null ? <Empty>Loading…</Empty> : (
        <Table head={["", ...rows.map(l => (l.current ? `${l.name} (current)` : l.name))]}>
          {LOCATION_ROWS.map(r => (
            <tr key={r.label}>
              <Td><span className="text-ink-2">{r.label}</span></Td>
              {rows.map(l => <Td key={l.id}>{r.text(l)}</Td>)}
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Report({ d, outcomes, outcomesError }: { d: Kpis; outcomes: OutcomeScale[] | null; outcomesError: string | null }) {
  return (
    <>
      {!!d.kpis?.length && <KpiTiles kpis={d.kpis} />}
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Appointments" value={d.appointments.total} hint={`${d.appointments.attended} attended${d.appointments.attendanceRate === null ? "" : ` (${d.appointments.attendanceRate}%)`} · ${plural(d.appointments.noShow, "no-show")}`} />
        <StatCard label="Therapy sessions done" value={d.sessions.completed} hint={`${plural(d.sessions.patients, "patient")} · ${d.sessions.missed} missed`} />
        <StatCard label="Money received (net of refunds)" value={money(d.revenue.received)} hint={`Payments taken in this period, less refunds · ${money(d.revenue.invoiced)} invoiced`} />
        <StatCard label="Outstanding" value={money(d.outstanding.owed)} hint={`${plural(d.outstanding.invoices, "open invoice")}${d.outstanding.overdue ? ` · ${d.outstanding.overdue} overdue` : ""}`} />
      </div>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="New patients" value={d.newPatients} hint="registered at this location" />
        <StatCard label="Programmes sold" value={d.programmes.sold} hint={`${money(d.programmes.revenue)} in programme sales`} />
        <StatCard label="Programme attendance" value={pct(d.programmes.attendanceRate)} hint={`${d.programmes.sessionsDone} of ${d.programmes.sessionsTotal} sessions done · ${d.programmes.completed} completed`} />
        <StatCard label="Medicines dispensed" value={money(d.pharmacy.value)} hint={`${plural(d.pharmacy.prescriptions, "prescription")} · ${money(d.pharmacy.invoiced)} invoiced`} />
      </div>

      <Card title="Daily attendance" aside={<span className="text-sm text-muted">Patients seen per day (appointments attended or sessions done)</span>}>
        <AttendanceChart days={d.days} />
      </Card>

      <Card title="Clinician utilisation" aside={<span className="text-xs text-muted">Appointments with each doctor; hours from their weekly hours, else {d.hoursPerDay} h days, Mon–Sat, less leave</span>}>
        <ClinicianTable rows={d.clinicians ?? []} />
      </Card>

      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start">
        <Card title="Therapist utilisation" aside={<span className="text-xs text-muted">{d.hoursPerDay} h days, Mon–Sat, less leave</span>}>
          <UtilisationTable rows={d.therapists} label="Therapist" empty="No sessions with a therapist in this period." byType />
          <p className="m-0 mt-3 text-sm"><span className="font-semibold">Neuro-rehabilitation assistance level:</span> <span className="text-muted">{neuroText(d.neuroRehab)}</span></p>
        </Card>
        <Card title="Room utilisation" aside={<span className="text-xs text-muted">{d.workingDays} working days</span>}>
          <UtilisationTable rows={d.rooms} label="Room" empty="No rooms set up at this location." />
        </Card>
        <Card title="Programme sales">
          {!d.programmes.sales.length ? <Empty>No programmes started in this period.</Empty> : (
            <Table head={["Programme", "Sold", "Revenue"]}>
              {d.programmes.sales.map(p => <tr key={p.name}><Td>{p.name}</Td><Td>{p.sold}</Td><Td>{money(p.revenue)}</Td></tr>)}
            </Table>
          )}
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Pill tone="gray">{d.programmes.running} running in the period</Pill>
            <Pill tone="amber">{d.programmes.active} active</Pill>
            <Pill tone="green">{d.programmes.completed} completed</Pill>
            {d.programmes.cancelled > 0 && <Pill tone="gray">{d.programmes.cancelled} cancelled</Pill>}
            {(d.programmes.stopped ?? 0) > 0 && <Pill tone="gray">{d.programmes.stopped} stopped by doctor</Pill>}
            {d.programmes.sessionsMissed > 0 && <Pill tone="red">{d.programmes.sessionsMissed} sessions missed</Pill>}
          </div>
        </Card>
        <Card title="Outcomes" aside={<span className="text-xs text-muted">Baseline → latest score in the period</span>}>
          {!d.outcomes.length ? <Empty>No follow-up scores in this period.</Empty> : (
            <Table head={["Scale", "Patients", "Improved", "Unchanged", "Worse", "Avg change"]}>
              {d.outcomes.map(o => (
                <tr key={o.name}>
                  <Td>{o.name}</Td><Td>{o.patients}</Td>
                  <Td>{o.higher_is_better === null ? "—" : <><span className="font-semibold text-ink">{o.improved}</span>{o.improvedRate != null && <span className="text-xs text-muted"> ({o.improvedRate}%)</span>}</>}</Td>
                  <Td>{o.unchanged}</Td>
                  <Td>{o.higher_is_better === null ? "—" : o.worse}</Td>
                  <Td>{o.avg_change > 0 ? "+" : ""}{o.avg_change}{o.unit ? ` ${o.unit}` : ""}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <Card title="Outcome summary" aside={<span className="text-xs text-muted">Baseline (first score) → latest score in the period, per scale; by kind of session and programme</span>}>
        {outcomesError ? <Empty>Could not load: {outcomesError}</Empty> : !outcomes ? <Empty>Loading…</Empty> : <OutcomeSummary scales={outcomes} />}
      </Card>

      <Card title="Programme completion" aside={<span className="text-xs text-muted">Programmes running in the period · completion = completed of those that ended (completed or stopped)</span>}>
        <ProgrammeCompletionTable rows={d.programmes.byProgramme ?? []} />
      </Card>
    </>
  );
}

function OutcomeSummary({ scales }: { scales: OutcomeScale[] }) {
  if (!scales.length) return <Empty>No patient has a baseline and a later score in this period.</Empty>;
  return (
    <div className="divide-y divide-line">
      {scales.map(o => {
        const groups = [...o.byType.map(g => ({ ...g, label: `${sessionTypeLabel(g.grp)} sessions` })), ...o.byProgramme.map(g => ({ ...g, label: g.grp ?? "" }))];
        return (
          <section key={o.scale_id} className="py-4 first:pt-0 last:pb-0">
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="m-0 text-base font-semibold text-ink">{o.name}</h3>
              <span className="text-sm text-ink-2">{plural(o.patients, "patient")} · average {o.avg_baseline} → {o.avg_latest}{o.unit ? ` ${o.unit}` : ""} ({signed(o.avg_change, o.unit)})</span>
              {o.higher_is_better !== null && <Pill tone={o.improvedRate !== null && o.improvedRate >= 50 ? "green" : "amber"}>{`${pct(o.improvedRate)} improved`}</Pill>}
              <span className="text-xs text-muted">{o.improved} improved · {o.unchanged} unchanged · {o.worse} worse{o.meaningfulChange ? ` · counts a change of ${o.meaningfulChange} or more` : ""}</span>
            </div>
            {groups.length > 0 && (
              <Table head={["Group", "Patients", "Improved", "Unchanged", "Worse", "Baseline → latest", "Average change"]}>
                {groups.map(g => (
                  <tr key={g.label}>
                    <Td>{g.label}</Td><Td>{g.patients}</Td>
                    <Td>{o.higher_is_better === null ? "—" : <>{g.improved}<span className="text-xs text-muted"> ({pct(g.improvedRate)})</span></>}</Td>
                    <Td>{g.unchanged}</Td><Td>{o.higher_is_better === null ? "—" : g.worse}</Td>
                    <Td>{g.avg_baseline} → {g.avg_latest}</Td><Td>{signed(g.avg_change, o.unit)}</Td>
                  </tr>
                ))}
              </Table>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-semibold text-brand">Patients ({o.patientList.length})</summary>
              <Table head={["Patient", "Baseline", "Latest", "Change"]}>
                {o.patientList.map(p => {
                  const better = o.higher_is_better === null || p.change === 0 ? null : (p.change > 0) === o.higher_is_better;
                  return (
                    <tr key={p.patient_id}>
                      <Td>{p.name ? <>{p.name} <span className="text-xs text-muted">{p.uhid}</span></> : p.uhid}</Td>
                      <Td>{p.baseline}<span className="block text-xs text-muted">{fmtDate(p.baseline_date)}</span></Td>
                      <Td>{p.latest}<span className="block text-xs text-muted">{fmtDate(p.latest_date)}</span></Td>
                      <Td><span className={better === null ? "" : better ? "font-semibold text-ink" : "text-danger"}>{signed(p.change, o.unit)}</span>{better !== null && <span className="text-xs text-muted"> {better ? "better" : "worse"}</span>}</Td>
                    </tr>
                  );
                })}
              </Table>
            </details>
          </section>
        );
      })}
    </div>
  );
}

function ProgrammeCompletionTable({ rows }: { rows: ProgrammeCompletion[] }) {
  if (!rows.length) return <Empty>No programmes running in this period.</Empty>;
  return (
    <Table head={["Programme", "Running", "Active", "Completed", "Stopped", "Cancelled", "Completion", "Sessions", "Attendance"]}>
      {rows.map(p => (
        <tr key={p.name}>
          <Td>{p.name}</Td>
          <Td>{p.enrolments}</Td>
          <Td>{p.active}</Td>
          <Td>{p.completed}</Td>
          <Td>{p.stopped}</Td>
          <Td>{p.cancelled}</Td>
          <Td><UtilBar value={p.completionRate} /></Td>
          <Td>{p.sessions_done} of {p.sessions_total}{p.sessions_missed ? <span className="block text-xs text-muted">{p.sessions_missed} missed</span> : null}</Td>
          <Td>{pct(p.attendanceRate)}</Td>
        </tr>
      ))}
    </Table>
  );
}

const painText = (t: Utilisation) => (t.pain_sessions ? `${t.pain_before} → ${t.pain_after} (${plural(t.pain_sessions, "session")})` : "—");
const TYPES = [["panchakarma", "Panchakarma"], ["yoga", "Yoga"], ["physio", "Physio"], ["speech", "Speech"], ["neuro", "Neuro-rehab"], ["other", "Other"]] as const;
const neuroText = (n: Kpis["neuroRehab"]) => n?.patients
  ? `${n.patients} patient(s) with 2+ sessions: ${n.improved} improved, ${n.same} unchanged, ${n.worse} needing more assistance (first → last session)`
  : "No patient with two or more neuro-rehabilitation sessions recording the assistance level in this period.";

function UtilisationTable({ rows, label, empty, byType }: { rows: Utilisation[]; label: string; empty: string; byType?: boolean }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <Table head={[label, "Done", "Hours booked", "Utilisation"]}>
      {rows.map(r => (
        <tr key={r.name}>
          <Td>{r.name}{(r.leave_days ?? r.closed_days) ? <span className="block text-xs text-muted">{r.leave_days ? `${r.leave_days} day(s) leave` : `${r.closed_days} day(s) closed`}</span> : null}</Td>
          <Td>
            {r.done}{r.missed ? <span className="text-xs text-muted"> · {r.missed} missed</span> : null}
            {byType && r.done > 0 && <span className="block text-xs text-muted">{TYPES.filter(([k]) => r[k]).map(([k, l]) => `${l} ${r[k]}`).join(" · ")}</span>}
            {byType && !!r.pain_sessions && <span className="block text-xs text-muted" title="Average pain (0–10) in physiotherapy sessions">Pain {painText(r)}</span>}
          </Td>
          <Td>{r.hours}</Td>
          <Td><UtilBar value={r.utilisation} /></Td>
        </tr>
      ))}
    </Table>
  );
}

function KpiTiles({ kpis }: { kpis: KpiResult[] }) {
  const met = kpis.filter(k => k.met).length, measured = kpis.filter(k => k.met !== null).length;
  return (
    <Card title="KPI targets" aside={<span className="flex items-center gap-3 text-xs text-muted">{met} of {measured} met<Link href="/reports/targets" className="font-semibold text-brand hover:underline">Change targets</Link></span>}>
      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(k => {
          const [Icon, label, tone] = k.met === null ? [CircleMinus, "No data", "text-muted"] : k.met ? [CircleCheck, "Met", "text-brand"] : [CircleX, "Not met", "text-danger"];
          return (
            <li key={k.id} className="rounded-xl border border-line px-4 py-3">
              <div className="text-sm text-ink-2">{k.label}</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-ink">{kpiValue(k, k.actual)}</span>
                <span className="text-xs text-muted">target {k.better === "higher" ? "≥" : "≤"} {kpiValue(k, k.target)}</span>
              </div>
              <div className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${tone}`}><Icon size={16} aria-hidden /> {label}
                {k.smallSample && <span title="Fewer than 5 cases: the percentage can change a lot with one more case"><Pill tone="amber">Small sample</Pill></span>}
              </div>
              {k.basis && <div className="mt-1 text-xs text-muted">Based on {k.basis}</div>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function UtilBar({ value }: { value: number | null }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 w-24 rounded-full bg-hover" aria-hidden><span className="block h-2 rounded-full bg-brand" style={{ width: `${Math.min(100, value ?? 0)}%` }} /></span>
      <span className="text-sm">{pct(value)}</span>
    </span>
  );
}

function ClinicianTable({ rows }: { rows: Clinician[] }) {
  if (!rows.length) return <Empty>No appointments or clinical records by a doctor in this period.</Empty>;
  return (
    <Table head={["Clinician", "Appointments", "No-show", "Cancelled", "Hours booked", "Utilisation", "Clinical records", "Prescriptions"]}>
      {rows.map(c => {
        const records = [[c.assessments, "assessment"], [c.ayurveda, "Ayurveda assessment"], [c.exams, "initial exam"], [c.plans, "treatment plan"]] as const;
        return (
          <tr key={c.user_id}>
            <Td>{c.name}</Td>
            <Td>{c.total}<span className="block text-xs text-muted">{c.attended} attended{c.attendanceRate === null ? "" : ` (${c.attendanceRate}%)`}{c.scheduled ? ` · ${c.scheduled} upcoming` : ""}</span></Td>
            <Td>{c.no_show}</Td>
            <Td>{c.cancelled}</Td>
            <Td>{c.hours}<span className="block text-xs text-muted">of {c.available} h {c.availableFrom === "weekly hours" ? "(weekly hours)" : ""}</span></Td>
            <Td><UtilBar value={c.utilisation} /></Td>
            <Td>{records.some(([n]) => n) ? records.filter(([n]) => n).map(([n, w]) => <span key={w} className="block text-sm">{plural(n, w)}</span>) : "—"}</Td>
            <Td>{c.prescriptions}</Td>
          </tr>
        );
      })}
    </Table>
  );
}

/** Patients seen per day as bars (per week when the period is longer than two months). Hover a bar for the numbers. */
function AttendanceChart({ days }: { days: Kpis["days"] }) {
  const weekly = days.length > 62;
  const buckets: { label: string; date: string; patients: number; appointments: number; sessions: number }[] = [];
  for (const d of days) {
    const last = buckets[buckets.length - 1];
    if (weekly && last && buckets.length && new Date(`${d.date}T12:00:00`).getDay() !== 1) {
      last.patients += d.patients; last.appointments += d.appointments; last.sessions += d.sessions;
    } else buckets.push({ label: weekly ? `Week of ${fmtDate(d.date)}` : fmtDate(d.date), date: d.date, patients: d.patients, appointments: d.appointments, sessions: d.sessions });
  }
  const max = Math.max(1, ...buckets.map(b => b.patients));
  if (!buckets.some(b => b.patients || b.appointments || b.sessions)) return <Empty>No attendance recorded in this period.</Empty>;
  const W = 1200, H = 200, L = 30, B = 22, T = 10;
  const step = (W - L) / buckets.length, bw = Math.min(32, Math.max(2, step - 2));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const ticks = [0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  const labelEvery = Math.ceil(buckets.length / 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Patients seen per day">
      {ticks.map(v => (
        <g key={v}>
          <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-line" />
          <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} className="fill-muted">{v}</text>
        </g>
      ))}
      {buckets.map((b, i) => {
        const x = L + i * step + (step - bw) / 2, h = H - B - y(b.patients);
        return (
          <g key={b.date}>
            <rect x={L + i * step} y={T} width={step} height={H - T - B} fill="transparent">
              <title>{`${b.label}: ${b.patients} patient(s) seen · ${b.appointments} appointment(s) · ${b.sessions} session(s) done`}</title>
            </rect>
            {b.patients > 0 && <path pointerEvents="none" fill="var(--color-brand)" d={`M${x},${H - B} V${H - B - h + Math.min(4, h)} q0,-${Math.min(4, h)} ${Math.min(4, bw / 2)},-${Math.min(4, h)} H${x + bw - Math.min(4, bw / 2)} q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, h)} V${H - B} Z`} />}
            {i % labelEvery === 0 && <text x={L + i * step + step / 2} y={H - 6} textAnchor="middle" fontSize={10} className="fill-muted">{weekly ? fmtDate(b.date) : b.date.slice(8)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
