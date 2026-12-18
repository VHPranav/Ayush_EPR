"use client";

// Daily receipts (cash-up: every payment, refund, deposit received and deposit returned today, totals per method), the
// refunds waiting for a second person's approval, the financial summary for a period (invoiced, received, refunded,
// deposits, still owed, by category, service and month), and the money owed today grouped by age. All are for the
// current location.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, money } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { printReport } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { DailyReceipts, DiscountRow, FinanceAgeing, FinanceSummary, PayMethod } from "@/lib/types";
import { RefundRequests } from "@/components/refund-requests";
import { Button, Card, Empty, Field, Input, PageHead, Pill, StatCard, Table, Td, ViewOnly } from "@/components/ui";

const METHOD_LABEL: Record<PayMethod, string> = { CASH: "Cash", CARD: "Card", BANK: "Bank transfer", OTHER: "Other" };
const methodLabel = (m: PayMethod | "DEPOSIT") => (m === "DEPOSIT" ? "From deposit" : METHOD_LABEL[m]);
/** Money going out (shown negative). */
const isOut = (k: string) => k === "REFUND" || k === "DEPOSIT_RETURN";
const KIND_PILL: Record<string, ["red" | "sky" | "gray", string] | undefined> = { REFUND: ["red", "Refund"], DEPOSIT: ["sky", "Deposit"], DEPOSIT_RETURN: ["red", "Deposit returned"] };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const time = (v: string) => new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" });

export default function FinancePage() {
  const { can, user } = useAuth();
  const [tab, setTab] = useState<"daily" | "summary" | "owed" | "discounts">("daily");
  const canDaily = can("billing.read"), canSummary = can("reports.read");
  const shown = tab !== "daily" && canSummary ? tab : canDaily ? "daily" : canSummary ? "summary" : null;
  const tabs = ([["daily", "Daily receipts", canDaily], ["summary", "Financial summary", canSummary], ["owed", "Money owed", canSummary], ["discounts", "Discounts", canSummary]] as const).filter(t => t[2]);
  return (
    <>
      <PageHead title="Finance" subtitle={`Money received and paid back${user?.location ? ` at ${user.location.name}` : ""}.`} />
      {tabs.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="View">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={shown === k} onClick={() => setTab(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${shown === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      )}
      {shown === "daily" ? <Daily /> : shown === "summary" ? <Summary /> : shown === "owed" ? <Ageing /> : shown === "discounts" ? <Discounts /> : <ViewOnly what="finance" />}
    </>
  );
}

function Daily() {
  const toast = useToast();
  const { user } = useAuth();
  const [date, setDate] = useState("");
  useEffect(() => { const t = setTimeout(() => setDate(d => d || iso(new Date())), 0); return () => clearTimeout(t); }, []);
  const { data, error, loading } = useFetch<DailyReceipts>(date ? `/api/finance/daily?date=${date}` : null);
  const t = data?.totals;

  function print() {
    if (!data || !t) return;
    const ok = printReport(`Daily receipts · ${fmtDate(date)}`, user?.location?.name ?? "", [
      { head: ["Time", "Receipt", "Invoice", "Patient", "Method", "Reference", "Amount"],
        rows: data.receipts.map(r => [time(r.received_at), r.receipt_number, r.invoice_number ?? "", `${r.patient_name ?? ""} ${r.uhid ?? ""}`, methodLabel(r.method), r.kind === "REFUND" ? `Refund: ${r.reason ?? ""}` : r.kind === "DEPOSIT" ? `Deposit${r.reason ? `: ${r.reason}` : ""}` : r.kind === "DEPOSIT_RETURN" ? `Deposit returned: ${r.reason ?? ""}` : r.reference ?? "", isOut(r.kind) ? -Number(r.amount) : r.method === "DEPOSIT" ? `(${money(r.amount)})` : Number(r.amount)]),
        foot: ["", "", "", "", "", "Net", t.net] },
      { heading: "By method", head: ["Method", "Received", "Refunded", "Net"],
        rows: (Object.keys(METHOD_LABEL) as PayMethod[]).map(m => [METHOD_LABEL[m], t.byMethod[m].payments, t.byMethod[m].refunds, t.byMethod[m].payments - t.byMethod[m].refunds]),
        foot: ["Total", t.payments, t.refunds, t.net] },
      ...(t.deposits && (t.deposits.received || t.deposits.returned || t.deposits.applied) ? [{ heading: "Deposits", head: ["", "Amount"],
        rows: [["Deposits received (in the totals above)", t.deposits.received], ["Deposits returned (in the totals above)", t.deposits.returned], ["Invoices paid from deposits (not new money)", t.deposits.applied]] as (string | number)[][] }] : []),
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  return (
    <>
      <RefundRequests hideWhenEmpty />
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Received on this day" value={t ? money(t.payments) : "…"} hint={data ? ["Payments taken on the chosen day", plural(data.receipts.filter(r => r.kind === "PAYMENT" && r.method !== "DEPOSIT").length, "payment"), t?.deposits?.received ? `incl. ${money(t.deposits.received)} deposits` : ""].filter(Boolean).join(" · ") : ""} />
        <StatCard label="Paid back" value={t ? money(t.refunds) : "…"} hint={data ? [plural(data.receipts.filter(r => isOut(r.kind)).length, "refund"), t?.deposits?.applied ? `${money(t.deposits.applied)} paid from deposits` : ""].filter(Boolean).join(" · ") : ""} />
        <StatCard label="Net for the day" value={t ? money(t.net) : "…"} hint={t ? `Cash in hand ${money(t.byMethod.CASH.payments - t.byMethod.CASH.refunds)}` : ""} />
      </div>
      <Card
        title="Receipts"
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="Day" className="!w-auto" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
            <Button onClick={print} disabled={!data}>Print</Button>
          </span>
        }
      >
        {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.receipts.length ? <Empty>No payments, refunds or deposits on this day.</Empty> : (
          <Table head={["Time", "Receipt", "Invoice", "Patient", "Method", "Taken by", "Amount"]}>
            {data.receipts.map(r => (
              <tr key={r.receipt_id}>
                <Td>{time(r.received_at)}</Td>
                <Td>{r.receipt_number}{KIND_PILL[r.kind] && <> <Pill tone={KIND_PILL[r.kind]![0]}>{KIND_PILL[r.kind]![1]}</Pill></>}</Td>
                <Td>{r.invoice_number ?? "—"}</Td>
                <Td>{r.patient_name} <span className="text-xs text-muted">{r.uhid}</span></Td>
                <Td>{methodLabel(r.method)}{r.reference ? <span className="block text-xs text-muted">Ref: {r.reference}</span> : null}{r.reason ? <span className="block text-xs text-muted">Reason: {r.reason}</span> : null}</Td>
                <Td>{r.created_by_name ?? "—"}</Td>
                <Td><span className={isOut(r.kind) ? "text-red-600" : r.method === "DEPOSIT" ? "text-muted" : "font-semibold text-ink"} title={r.method === "DEPOSIT" ? "Paid from a deposit already counted when it was received" : undefined}>{isOut(r.kind) ? "−" : ""}{r.method === "DEPOSIT" ? `(${money(r.amount)})` : money(r.amount)}</span></Td>
              </tr>
            ))}
          </Table>
        )}
        {t && !!data?.receipts.length && (
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {(Object.keys(METHOD_LABEL) as PayMethod[]).map(m => (
              <div key={m} className="rounded-xl bg-subtle p-3 text-sm">
                <div className="text-muted">{METHOD_LABEL[m]}</div>
                <div className="text-base font-semibold text-ink">{money(t.byMethod[m].payments - t.byMethod[m].refunds)}</div>
                {t.byMethod[m].refunds > 0 && <div className="text-xs text-muted">after {money(t.byMethod[m].refunds)} refunded</div>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

/** Invoices with a discount in a period: how much (per line and on the whole invoice), why and who gave it. */
function Discounts() {
  const toast = useToast();
  const router = useRouter();
  const { user, can } = useAuth();
  const { open } = usePatient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { const now = new Date(); setFrom(f => f || iso(new Date(now.getFullYear(), now.getMonth(), 1))); setTo(v => v || iso(now)); }, 0);
    return () => clearTimeout(t);
  }, []);
  const valid = !!from && !!to && from <= to;
  const { data, error, loading } = useFetch<DiscountRow[]>(valid ? `/api/finance/discounts?from=${from}&to=${to}` : null);
  const total = (data ?? []).reduce((t, d) => t + d.discount, 0);
  const before = (data ?? []).reduce((t, d) => t + d.subtotal, 0);
  const byReason = new Map<string, { n: number; amount: number }>();
  for (const d of data ?? []) { const k = d.discount_reason || "No reason recorded"; const g = byReason.get(k) ?? { n: 0, amount: 0 }; g.n++; g.amount += d.discount; byReason.set(k, g); }
  const how = (d: DiscountRow) => [d.line_discount > 0 ? `lines ${money(d.line_discount)}` : "", d.invoice_discount_type ? `whole invoice ${d.invoice_discount_type === "PCT" ? `${d.invoice_discount_value} %` : money(d.invoice_discount_value)}` : ""].filter(Boolean).join(" · ");

  function print() {
    if (!data) return;
    const ok = printReport(`Discounts · ${fmtDate(from)} – ${fmtDate(to)}`, user?.location?.name ?? "", [
      { head: ["Date", "Invoice", "Patient", "Before discount", "Discount", "How", "Reason", "By"],
        rows: data.map(d => [fmtDate(d.account_date), d.invoice_number, `${d.patient_name} ${d.uhid ?? ""}`, d.subtotal, d.discount, how(d), d.discount_reason ?? "", d.created_by_name ?? ""]),
        foot: ["", "", "Total", before, total, "", "", ""] },
      { heading: "By reason", head: ["Reason", "Invoices", "Discount"], rows: [...byReason].map(([k, g]) => [k, g.n, g.amount]) },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }
  async function openPatient(id: string) {
    try { await open(id); router.push("/billing"); } catch (e) { toast(errMsg(e)); }
  }

  return (
    <Card title="Discounts given" aside={<Button onClick={print} disabled={!data?.length}>Print</Button>}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
        {data && <span className="pb-2 text-sm text-muted">{plural(data.length, "invoice")} · {money(total)} discount{before ? ` · ${((total / before) * 100).toFixed(1)} % of ${money(before)}` : ""}</span>}
      </div>
      {!valid ? <Empty>Choose a period.</Empty> : error ? <Empty>Could not load discounts: {error}</Empty> : loading && !data ? <Empty>Loading…</Empty> : !data?.length ? <Empty>No discounts in this period.</Empty> : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">{[...byReason].map(([k, g]) => <Pill key={k} tone={k === "No reason recorded" ? "amber" : "gray"}>{`${k}: ${g.n} · ${money(g.amount)}`}</Pill>)}</div>
          <Table head={["Date", "Invoice", "Patient", "Before discount", "Discount", "How", "Reason", "By"]}>
            {data.map(d => (
              <tr key={d.id}>
                <Td>{fmtDate(d.account_date)}</Td><Td>{d.invoice_number}</Td>
                <Td>
                  <button type="button" disabled={!can("patients.view")} onClick={() => openPatient(d.patient_id)} className="text-left font-semibold text-brand hover:underline disabled:text-ink disabled:no-underline">{d.patient_name}</button>
                  {d.uhid && <div className="text-xs text-muted">{d.uhid}</div>}
                </Td>
                <Td>{money(d.subtotal)}</Td><Td>−{money(d.discount)}</Td><Td>{how(d)}</Td>
                <Td>{d.discount_reason || <span className="text-muted">No reason recorded</span>}</Td><Td>{d.created_by_name ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Card>
  );
}

function Summary() {
  const toast = useToast();
  const { user } = useAuth();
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
  const valid = !!from && !!to && from <= to;
  const { data, error, loading } = useFetch<FinanceSummary>(valid ? `/api/finance/summary?from=${from}&to=${to}` : null);
  const preset = (months: number) => {
    const now = new Date();
    setFrom(iso(new Date(now.getFullYear(), now.getMonth() - months + 1, 1)));
    setTo(iso(now));
  };
  const maxMonth = Math.max(1, ...(data?.months ?? []).flatMap(m => [m.invoiced, m.received]));

  function print() {
    if (!data) return;
    const ok = printReport(`Financial summary · ${fmtDate(from)} – ${fmtDate(to)}`, user?.location?.name ?? "", [
      { head: ["", "Amount"], rows: [["Invoiced (incl. VAT)", data.invoiced], ["Discounts given", data.discounts], ["VAT (PDV)", data.tax], ["Received (incl. deposits)", data.received], ["Paid back (incl. deposit returns)", data.refunded], ["Net received", data.net],
        ["Deposits received", data.deposits_received ?? 0], ["Deposits used on invoices", data.deposits_applied ?? 0], ["Deposits returned", data.deposits_returned ?? 0], ["Deposits held now (all dates)", data.deposits_held ?? 0],
        [`Still owed (${data.owed.invoices} open invoices)`, data.owed.owed]] },
      { heading: "By category", head: ["Category", "Quantity", "Amount"], rows: data.categories.map(c => [c.category, String(Number(c.quantity)), c.amount]) },
      ...(data.services?.length ? [{ heading: "By service", head: ["Service", "Category", "Invoices", "Quantity", "Amount"],
        rows: data.services.map(s => [s.service, s.category, String(s.invoices), String(Number(s.quantity)), s.amount]) as (string | number)[][] }] : []),
      { heading: "By month", head: ["Month", "Invoiced", "Received (net)"], rows: data.months.map(m => [monthName(m.month), m.invoiced, m.received]) },
      { heading: "By payment method", head: ["Method", "Net received"], rows: data.methods.map(m => [methodLabel(m.method), m.net]) },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  return (
    <>
      <Card
        title="Period"
        aside={<Button onClick={print} disabled={!data}>Print</Button>}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
          <div className="mb-4 flex flex-wrap gap-2">
            {([[1, "This month"], [3, "Last 3 months"], [12, "Last 12 months"]] as const).map(([n, label]) => (
              <Button key={n} onClick={() => preset(n)}>{label}</Button>
            ))}
          </div>
        </div>
        {!valid && from && to && <p className="m-0 text-sm text-red-600">The period ends before it starts.</p>}
      </Card>
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : loading || !data ? <Card><Empty>Loading…</Empty></Card> : (
        <>
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Invoiced" value={money(data.invoiced)} hint={`${data.invoices} invoice${data.invoices === 1 ? "" : "s"}${data.discounts > 0 ? ` · ${money(data.discounts)} discounts` : ""}`} />
            <StatCard label="Received" value={money(data.received)} hint={[data.deposits_received ? `incl. ${money(data.deposits_received)} deposits` : "", data.tax > 0 ? `VAT (PDV) invoiced ${money(data.tax)}` : ""].filter(Boolean).join(" · ") || "payments in the period"} />
            <StatCard label="Paid back" value={money(data.refunded)} hint={`${data.refund_count} refund${data.refund_count === 1 ? "" : "s"} · net ${money(data.net)}`} />
            <StatCard label="Still owed" value={money(data.owed.owed)} hint={`${data.owed.invoices} open invoice${data.owed.invoices === 1 ? "" : "s"}, any date${data.deposits_held ? ` · ${money(data.deposits_held)} held as deposits` : ""}`} />
          </div>
          <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2">
            <Card title="By month">
              {!data.months.length ? <Empty>Nothing in this period.</Empty> : (
                <div className="space-y-3">
                  {data.months.map(m => (
                    <div key={m.month} className="text-sm">
                      <div className="mb-1 flex justify-between"><span className="font-medium text-ink">{monthName(m.month)}</span><span className="text-muted">{money(m.invoiced)} invoiced · {money(m.received)} received</span></div>
                      <div className="h-2 rounded-full bg-hover"><div className="h-2 rounded-full bg-brand/40" style={{ width: `${(m.invoiced / maxMonth) * 100}%` }} /></div>
                      <div className="mt-1 h-2 rounded-full bg-hover"><div className="h-2 rounded-full bg-brand" style={{ width: `${(Math.max(0, m.received) / maxMonth) * 100}%` }} /></div>
                    </div>
                  ))}
                  <div className="flex gap-4 pt-1 text-xs text-muted">
                    <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-4 rounded-full bg-brand/40" />Invoiced</span>
                    <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-4 rounded-full bg-brand" />Received</span>
                  </div>
                </div>
              )}
            </Card>
            <Card title="By category">
              {!data.categories.length ? <Empty>No invoices in this period.</Empty> : (
                <Table head={["Category", "Quantity", "Amount"]}>
                  {data.categories.map(c => (
                    <tr key={c.category}><Td>{c.category}</Td><Td>{Number(c.quantity)}</Td><Td>{money(c.amount)}</Td></tr>
                  ))}
                </Table>
              )}
              {!!data.methods.length && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {data.methods.map(m => <Pill key={m.method} tone="gray">{methodLabel(m.method)} {money(m.net)}</Pill>)}
                </div>
              )}
            </Card>
          </div>
          <ServiceIncome services={data.services ?? []} />
        </>
      )}
    </>
  );
}

/** Income per service in the period: the 10 largest first, with a "Show all" for the rest. */
function ServiceIncome({ services }: { services: NonNullable<FinanceSummary["services"]> }) {
  const [all, setAll] = useState(false);
  const total = services.reduce((t, s) => t + s.amount, 0);
  const shown = all ? services : services.slice(0, 10);
  return (
    <Card title="Income by service" aside={services.length > 10 ? <Button onClick={() => setAll(a => !a)}>{all ? "Show top 10" : `Show all ${services.length}`}</Button> : undefined}>
      {!services.length ? <Empty>No invoices in this period.</Empty> : (
        <Table head={["Service", "Category", "Invoices", "Quantity", "Amount", "Share"]}>
          {shown.map(s => (
            <tr key={`${s.service}|${s.category}`}>
              <Td><span className="font-medium text-ink">{s.service}</span></Td>
              <Td>{s.category}</Td>
              <Td>{s.invoices}</Td>
              <Td>{Number(s.quantity)}</Td>
              <Td>{money(s.amount)}</Td>
              <Td>
                <span className="flex items-center gap-2">
                  <span className="h-2 w-20 rounded-full bg-hover"><span className="block h-2 rounded-full bg-brand" style={{ width: `${total > 0 ? Math.max(0, (s.amount / total) * 100) : 0}%` }} /></span>
                  <span className="text-xs text-muted">{total > 0 ? Math.round((s.amount / total) * 100) : 0}%</span>
                </span>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

const AGE_TONE: Record<string, "green" | "amber" | "rose" | "red"> = { "0-30": "green", "31-60": "amber", "61-90": "rose", "90+": "red" };

/** Money still owed on open invoices today, grouped by days since the invoice date. */
function Ageing() {
  const toast = useToast();
  const router = useRouter();
  const { user, can } = useAuth();
  const { open } = usePatient();
  const [bucket, setBucket] = useState<string | null>(null);
  const { data, error, loading } = useFetch<FinanceAgeing>("/api/finance/ageing");
  const rows = (data?.invoices ?? []).filter(i => !bucket || i.bucket === bucket);
  const label = (k: string) => data?.buckets.find(b => b.key === k)?.label ?? k;

  async function openBilling(id: string) {
    try { await open(id); router.push("/billing"); } catch (e) { toast(errMsg(e)); }
  }

  function print() {
    if (!data) return;
    const ok = printReport(`Money owed by age · ${fmtDate(iso(new Date()))}`, user?.location?.name ?? "", [
      { head: ["Age", "Invoices", "Owed"], rows: data.buckets.map(b => [b.label, String(b.count), b.amount]), foot: ["Total", String(data.invoices.length), data.total] },
      { heading: "Open invoices, oldest first", head: ["Invoice", "Date", "Patient", "Days", "Overdue", "Total", "Still owed"],
        rows: data.invoices.map(i => [i.invoice_number ?? "", fmtDate(i.account_date), `${i.patient_name} ${i.uhid}`, String(i.days), i.overdue_days ? `${i.overdue_days} days` : "", i.total, i.balance]),
        foot: ["", "", "", "", "", "Total", data.total] },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  if (error) return <Card><Empty>Could not load: {error}</Empty></Card>;
  if (loading || !data) return <Card><Empty>Loading…</Empty></Card>;
  return (
    <>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.buckets.map(b => (
          <button key={b.key} type="button" aria-pressed={bucket === b.key} onClick={() => setBucket(x => (x === b.key ? null : b.key))}
            className={`rounded-2xl bg-white p-6 text-left shadow-card transition hover:ring-2 hover:ring-brand/30 ${bucket === b.key ? "ring-2 ring-brand" : ""}`}>
            <div className="flex items-center justify-between gap-2"><span className="text-base font-semibold text-ink">{b.label}</span><Pill tone={b.count ? AGE_TONE[b.key] : "gray"}>{plural(b.count, "invoice")}</Pill></div>
            <div className="mt-5 text-[32px] font-semibold leading-9 tracking-tight text-ink">{money(b.amount)}</div>
            <div className="mt-3 h-2 rounded-full bg-hover"><div className="h-2 rounded-full bg-brand" style={{ width: `${data.total > 0 ? (b.amount / data.total) * 100 : 0}%` }} /></div>
          </button>
        ))}
      </div>
      <Card
        title={bucket ? `Open invoices · ${label(bucket)}` : "Open invoices, oldest first"}
        aside={
          <span className="flex flex-wrap items-center gap-2">
            {bucket && <Button onClick={() => setBucket(null)}>Show all</Button>}
            <Button onClick={print}>Print</Button>
          </span>
        }
      >
        <p className="mb-4 mt-0 text-sm text-muted">
          {money(data.total)} owed on {plural(data.invoices.length, "open invoice")}{data.overdue > 0 ? ` · ${money(data.overdue)} past the due date` : ""}. Age is counted from the invoice date.
        </p>
        {!rows.length ? <Empty>Nothing is owed{bucket ? " in this group" : ""}.</Empty> : (
          <Table head={["Invoice", "Date", "Patient", "Age", "Due", "Total", "Still owed"]}>
            {rows.map(i => (
              <tr key={i.id}>
                <Td><span className="font-medium text-ink">{i.invoice_number ?? "—"}</span></Td>
                <Td>{fmtDate(i.account_date)}</Td>
                <Td>
                  {can("patients.view") && can("billing.read")
                    ? <button type="button" className="text-left hover:text-brand hover:underline" onClick={() => openBilling(i.patient_id)}>{i.patient_name}</button>
                    : i.patient_name}
                  <span className="block text-xs text-muted">{i.uhid}</span>
                </Td>
                <Td><Pill tone={AGE_TONE[i.bucket]}>{plural(i.days, "day")}</Pill></Td>
                <Td>{i.due_date ? <>{fmtDate(i.due_date)}{i.overdue_days > 0 && <span className="block text-xs text-red-600">{plural(i.overdue_days, "day")} overdue</span>}</> : "—"}</Td>
                <Td>{money(i.total)}</Td>
                <Td><span className="font-semibold text-ink">{money(i.balance)}</span></Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
