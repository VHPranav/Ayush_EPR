"use client";

// Daily receipts (cash-up: every payment and refund taken today, totals per method) and the financial summary
// for a period (invoiced, received, refunded, still owed, by category and month). Both are for the current location.
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { fmtDate, money } from "@/lib/format";
import { printReport } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { DailyReceipts, FinanceSummary, PayMethod } from "@/lib/types";
import { Button, Card, Empty, Field, Input, PageHead, Pill, StatCard, Table, Td, ViewOnly } from "@/components/ui";

const METHOD_LABEL: Record<PayMethod, string> = { CASH: "Cash", CARD: "Card", BANK: "Bank transfer", OTHER: "Other" };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const time = (v: string) => new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" });

export default function FinancePage() {
  const { can, user } = useAuth();
  const [tab, setTab] = useState<"daily" | "summary">("daily");
  const canDaily = can("billing.read"), canSummary = can("reports.read");
  const shown = tab === "summary" && canSummary ? "summary" : canDaily ? "daily" : canSummary ? "summary" : null;
  return (
    <>
      <PageHead title="Finance" subtitle={`Money received and paid back${user?.location ? ` at ${user.location.name}` : ""}.`} />
      {canDaily && canSummary && (
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="View">
          {([["daily", "Daily receipts"], ["summary", "Financial summary"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={shown === k} onClick={() => setTab(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${shown === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      )}
      {shown === "daily" ? <Daily /> : shown === "summary" ? <Summary /> : <ViewOnly what="finance" />}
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
        rows: data.receipts.map(r => [time(r.received_at), r.receipt_number, r.invoice_number ?? "", `${r.patient_name ?? ""} ${r.uhid ?? ""}`, METHOD_LABEL[r.method], r.kind === "REFUND" ? `Refund: ${r.reason ?? ""}` : r.reference ?? "", r.kind === "REFUND" ? -Number(r.amount) : Number(r.amount)]),
        foot: ["", "", "", "", "", "Net", t.net] },
      { heading: "By method", head: ["Method", "Received", "Refunded", "Net"],
        rows: (Object.keys(METHOD_LABEL) as PayMethod[]).map(m => [METHOD_LABEL[m], t.byMethod[m].payments, t.byMethod[m].refunds, t.byMethod[m].payments - t.byMethod[m].refunds]),
        foot: ["Total", t.payments, t.refunds, t.net] },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
        <StatCard label="Received" value={t ? money(t.payments) : "…"} hint={data ? plural(data.receipts.filter(r => r.kind === "PAYMENT").length, "payment") : ""} />
        <StatCard label="Refunded" value={t ? money(t.refunds) : "…"} hint={data ? plural(data.receipts.filter(r => r.kind === "REFUND").length, "refund") : ""} />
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
        {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.receipts.length ? <Empty>No payments or refunds on this day.</Empty> : (
          <Table head={["Time", "Receipt", "Invoice", "Patient", "Method", "Taken by", "Amount"]}>
            {data.receipts.map(r => (
              <tr key={r.receipt_id}>
                <Td>{time(r.received_at)}</Td>
                <Td>{r.receipt_number}{r.kind === "REFUND" && <> <Pill tone="red">Refund</Pill></>}</Td>
                <Td>{r.invoice_number}</Td>
                <Td>{r.patient_name} <span className="text-xs text-muted">{r.uhid}</span></Td>
                <Td>{METHOD_LABEL[r.method]}{r.reference ? <span className="block text-xs text-muted">{r.reference}</span> : null}{r.reason ? <span className="block text-xs text-muted">{r.reason}</span> : null}</Td>
                <Td>{r.created_by_name ?? "—"}</Td>
                <Td><span className={r.kind === "REFUND" ? "text-red-600" : "font-semibold text-ink"}>{r.kind === "REFUND" ? "−" : ""}{money(r.amount)}</span></Td>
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
      { head: ["", "Amount"], rows: [["Invoiced (incl. PDV)", data.invoiced], ["Discounts given", data.discounts], ["PDV", data.tax], ["Received", data.received], ["Refunded", data.refunded], ["Net received", data.net], [`Still owed (${data.owed.invoices} open invoices)`, data.owed.owed]] },
      { heading: "By category", head: ["Category", "Quantity", "Amount"], rows: data.categories.map(c => [c.category, String(Number(c.quantity)), c.amount]) },
      { heading: "By month", head: ["Month", "Invoiced", "Received (net)"], rows: data.months.map(m => [monthName(m.month), m.invoiced, m.received]) },
      { heading: "By payment method", head: ["Method", "Net received"], rows: data.methods.map(m => [METHOD_LABEL[m.method], m.net]) },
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
          <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Invoiced" value={money(data.invoiced)} hint={`${data.invoices} invoice${data.invoices === 1 ? "" : "s"}${data.discounts > 0 ? ` · ${money(data.discounts)} discounts` : ""}`} />
            <StatCard label="Received" value={money(data.received)} hint={data.tax > 0 ? `PDV invoiced ${money(data.tax)}` : "payments in the period"} />
            <StatCard label="Refunded" value={money(data.refunded)} hint={`${data.refund_count} refund${data.refund_count === 1 ? "" : "s"} · net ${money(data.net)}`} />
            <StatCard label="Still owed" value={money(data.owed.owed)} hint={`${data.owed.invoices} open invoice${data.owed.invoices === 1 ? "" : "s"}, any date`} />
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
                  {data.methods.map(m => <Pill key={m.method} tone="gray">{METHOD_LABEL[m.method]} {money(m.net)}</Pill>)}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
