"use client";

// Management reports for a period at the current location: attendance, revenue, programme sales and completion,
// pharmacy, outstanding invoices, therapist and room utilisation and outcome summaries. Printable.
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { fmtDate, money } from "@/lib/format";
import { printReport } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Empty, Field, Input, PageHead, Pill, StatCard, Table, Td, ViewOnly } from "@/components/ui";

interface Utilisation { name: string; done: number; missed?: number; hours: number; utilisation: number | null; leave_days?: number; closed_days?: number }
interface Kpis {
  from: string; to: string; workingDays: number; hoursPerDay: number;
  appointments: { total: number; attended: number; noShow: number; cancelled: number; scheduled: number; attendanceRate: number | null };
  sessions: { completed: number; missed: number; planned: number; cancelled: number; patients: number };
  newPatients: number;
  days: { date: string; appointments: number; sessions: number; patients: number }[];
  revenue: { invoiced: number; received: number };
  programmes: { sales: { name: string; sold: number; revenue: number }[]; sold: number; revenue: number; running: number; completed: number; cancelled: number; stopped?: number; active: number; sessionsDone: number; sessionsMissed: number; sessionsTotal: number; attendanceRate: number | null };
  pharmacy: { prescriptions: number; units: number; value: number; invoiced: number };
  outstanding: { invoices: number; owed: number; overdue: number };
  therapists: Utilisation[];
  rooms: Utilisation[];
  outcomes: { name: string; unit: string | null; higher_is_better: boolean | null; patients: number; avg_change: number; improved: number; unchanged: number; worse: number }[];
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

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
  const preset = (months: number) => {
    const now = new Date();
    setFrom(iso(new Date(now.getFullYear(), now.getMonth() - months + 1, 1)));
    setTo(iso(now));
  };

  function print() {
    if (!data) return;
    const d = data;
    const ok = printReport(`Reports · ${fmtDate(from)} – ${fmtDate(to)}`, user?.location?.name ?? "", [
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
      { heading: `Therapist utilisation (${d.hoursPerDay} h days, Mon–Sat, less leave)`, head: ["Therapist", "Sessions done", "Missed", "Hours booked", "Utilisation"], rows: d.therapists.map(t => [t.name, String(t.done), String(t.missed ?? 0), String(t.hours), pct(t.utilisation)]) },
      { heading: "Room utilisation", head: ["Room", "Sessions done", "Hours booked", "Utilisation"], rows: d.rooms.map(r => [r.name, String(r.done), String(r.hours), pct(r.utilisation)]) },
      { heading: "Outcomes (baseline → latest score in the period)", head: ["Scale", "Patients", "Improved", "Unchanged", "Worse", "Average change"], rows: d.outcomes.map(o => [o.name, String(o.patients), String(o.improved), String(o.unchanged), String(o.worse), `${o.avg_change > 0 ? "+" : ""}${o.avg_change}${o.unit ? ` ${o.unit}` : ""}`]) },
      { heading: "Daily attendance", head: ["Date", "Appointments", "Sessions done", "Patients seen"], rows: d.days.filter(x => x.appointments || x.sessions || x.patients).map(x => [fmtDate(x.date), String(x.appointments), String(x.sessions), String(x.patients)]) },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  if (!allowed) return <><PageHead title="Reports" /><ViewOnly what="reports" /></>;
  return (
    <>
      <PageHead title="Reports" subtitle={`Attendance, revenue, programmes, utilisation and outcomes${user?.location ? ` at ${user.location.name}` : ""}.`} />
      <Card title="Period" aside={<Button onClick={print} disabled={!data}>Print</Button>}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
          <div className="mb-4 flex flex-wrap gap-2">
            {([[1, "This month"], [3, "Last 3 months"], [12, "Last 12 months"]] as const).map(([n, label]) => <Button key={n} onClick={() => preset(n)}>{label}</Button>)}
          </div>
        </div>
        {!valid && from && to && <p className="m-0 text-sm text-red-600">The period ends before it starts.</p>}
      </Card>
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : loading || !data ? <Card><Empty>Loading…</Empty></Card> : <Report d={data} />}
    </>
  );
}

function Report({ d }: { d: Kpis }) {
  return (
    <>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Appointments" value={d.appointments.total} hint={`${d.appointments.attended} attended${d.appointments.attendanceRate === null ? "" : ` (${d.appointments.attendanceRate}%)`} · ${plural(d.appointments.noShow, "no-show")}`} />
        <StatCard label="Therapy sessions done" value={d.sessions.completed} hint={`${plural(d.sessions.patients, "patient")} · ${d.sessions.missed} missed`} />
        <StatCard label="Received" value={money(d.revenue.received)} hint={`${money(d.revenue.invoiced)} invoiced`} />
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

      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start">
        <Card title="Therapist utilisation" aside={<span className="text-xs text-muted">{d.hoursPerDay} h days, Mon–Sat, less leave</span>}>
          <UtilisationTable rows={d.therapists} label="Therapist" empty="No sessions with a therapist in this period." />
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
                  <Td>{o.higher_is_better === null ? "—" : <span className="font-semibold text-ink">{o.improved}</span>}</Td>
                  <Td>{o.unchanged}</Td>
                  <Td>{o.higher_is_better === null ? "—" : o.worse}</Td>
                  <Td>{o.avg_change > 0 ? "+" : ""}{o.avg_change}{o.unit ? ` ${o.unit}` : ""}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

function UtilisationTable({ rows, label, empty }: { rows: Utilisation[]; label: string; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <Table head={[label, "Done", "Hours booked", "Utilisation"]}>
      {rows.map(r => (
        <tr key={r.name}>
          <Td>{r.name}{(r.leave_days ?? r.closed_days) ? <span className="block text-xs text-muted">{r.leave_days ? `${r.leave_days} day(s) leave` : `${r.closed_days} day(s) closed`}</span> : null}</Td>
          <Td>{r.done}{r.missed ? <span className="text-xs text-muted"> · {r.missed} missed</span> : null}</Td>
          <Td>{r.hours}</Td>
          <Td>
            <span className="flex items-center gap-2">
              <span className="h-2 w-24 rounded-full bg-hover" aria-hidden><span className="block h-2 rounded-full bg-brand" style={{ width: `${Math.min(100, r.utilisation ?? 0)}%` }} /></span>
              <span className="text-sm">{pct(r.utilisation)}</span>
            </span>
          </Td>
        </tr>
      ))}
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
