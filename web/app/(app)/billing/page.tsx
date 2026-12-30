"use client";
// Billing in the clinic's Montenegrin invoice layout. The EPR issues a numbered pre-invoice ("Predračun", PR n/year):
// it is not registered for fiscalization, so the fiscal invoice is made in the clinic's fiscal software and its
// number and IKOF / JIKR codes are recorded back on the EPR invoice ("Fiscal codes").
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { usePatientData } from "@/lib/use-patient-data";
import type { Billable, BillingAccount, BillingCatalog, BillingItem, CatalogItem, InvoiceParty, InvoiceRow, InvoiceSettings, InvoiceSummary, PatientDeposits, PayMethod, Receipt } from "@/lib/types";
import { RefundRequests } from "@/components/refund-requests";
import { QuickDiscounts, discountGroup, type DiscountGroup } from "@/components/quick-discounts";
import { HerbalPricesCard } from "@/components/herbal-prices-card";
import { InvoiceSettingsCard, VATS, vatOf, type Vat } from "@/components/invoice-settings-card";
import { useFetch } from "@/lib/use-fetch";
import { usePatient } from "@/lib/patient";
import { printInvoice, printReceipt } from "@/lib/print";
import { Table, Td } from "@/components/ui";
import { AreaField, Button, Card, Empty, Field, Grid, Input, Modal, PageHead, Pill, RowMenu, Select, TextField } from "@/components/ui";
import { askReason } from "@/components/confirm-dialog";

/** U-11: voiding asks for a reason (kept in the audit log). Resolves the body to send, or null when staff cancel. */
async function voidBody(invoiceNumber: string | null | undefined): Promise<{ status: "VOID"; reason: string } | null> {
  const reason = await askReason(`Void invoice ${invoiceNumber ?? ""}? It stays in the list as Void and no longer counts in the totals. It can be reopened later.`,
    { title: "Void invoice", confirmLabel: "Void invoice", reasonLabel: "Why is it voided?" });
  return reason === null ? null : { status: "VOID", reason };
}
const REFUND_FIRST = "Void… (refund the payment first)";
/** U-13: what an empty fiscal number means and what to do about it. */
const NO_FISCAL = "No fiscal invoice yet. Once it is issued at the fiscal printer, add its codes with Fiscal codes in the ⋯ menu.";

interface Row { description: string; category: string; unit: string; quantity: number; unitPrice: number; discountPct: number; vat: Vat;
  /** Why the price was left out (the pharmacy sells it by another unit); cleared once a price is entered. */
  check?: string;
  /** The herbal type (ELIXIR, POWDER…), to give a discount by type; absent on lines typed by hand. */
  form?: string }
const BASE_CATEGORIES = ["Consultation", "Treatment", "Therapy", "Herbal therapy", "Pharmacy", "Other"];
/** Herbal therapy lines (medicines) are listed in their own section of the invoice form, apart from treatments. */
const isHerbal = (category: string) => category === "Herbal therapy" || category === "Pharmacy";
const UNITS = ["kom", "Sat", "usluga", "pak", "l", "ml", "gr", "kg"];
/** The invoice unit for a pharmacy stock unit: grams and millilitres as such, anything counted (capsules, tablets,
 *  bottles…) as pieces (kom). The quantity and the selling price are both per stock unit, so they stay matched. */
function invoiceUnit(stockUnit: string | null | undefined, fallback: string) {
  const u = (stockUnit ?? "").trim().toLowerCase();
  if (!u) return fallback;
  if (/^(g|gr|gm|gram|grams|grama)$/.test(u)) return "gr";
  if (/^(l|lit|litres?|liters?|litara?)$/.test(u)) return "l";
  if (/^(kg|kilo|kilograms?|kilograma?)$/.test(u)) return "kg";
  if (/^(ml|millilitre|milliliter|millilitres|milliliters)$/.test(u)) return "ml";
  return "kom";
}
/** The note on a medicine line whose quantity is not in the unit the pharmacy prices it by. */
function checkNote(m: Billable["medicines"][number]) {
  if (!m.check) return undefined;
  if (m.check.count) return `Enter how many: the price is ${money(m.check.rate)} per ${m.check.unit}.`;
  const from = `${m.dispensed ? "Handed over" : "Prescribed"} in ${invoiceUnit(m.unit, "kom")}${m.dose && !m.dispensed ? ` (dose ${m.dose})` : ""}`;
  return m.check.unit?.trim()
    ? `Check the quantity and price. ${from}, but the pharmacy price is ${money(m.check.rate)} per ${m.check.unit.trim()}.`
    : `Check the quantity and price. ${from}, but the pharmacy price of ${money(m.check.rate)} has no unit in Pharmacy stock.`;
}
/** The ending of the "filled in" messages when some lines need a price. */
function priceHint(rows: Row[]) {
  const n = rows.filter(r => !r.unitPrice).length;
  return n ? ` ${n} ha${n === 1 ? "s" : "ve"} no price: enter ${n === 1 ? "it" : "them"}.` : "";
}
const TONE = { OPEN: "amber", PAID: "green", VOID: "gray" } as const;
const METHODS: [PayMethod, string][] = [["CASH", "Cash"], ["CARD", "Card"], ["BANK", "Bank transfer"], ["OTHER", "Other"]];
const METHOD_LABEL = { ...Object.fromEntries(METHODS), DEPOSIT: "From deposit" } as Record<PayMethod | "DEPOSIT", string>;
/** What a payment, refund or pay-from-deposit dialog needs to know about the invoice. */
interface MoneyTarget { id: string; invoice_number: string; kind: "PAYMENT" | "REFUND" | "FROM_DEPOSIT"; max: number }
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;


/** Line maths, identical to server/invoices.js priceLines. */
function priced(r: Row) {
  const gross = round2(r.quantity * r.unitPrice);
  const discount = round2(gross * (r.discountPct || 0) / 100);
  const net = round2(gross - discount);
  const vat = r.vat === "EXEMPT" ? 0 : round2(net * Number(r.vat) / 100);
  return { gross, discount, net, vat, total: round2(net + vat) };
}

/** An English label with the Montenegrin fiscal term after it in small grey (J-12): "Price excl. VAT · Cijena bez PDV". */
const Bi = ({ en, me }: { en: string; me: string }) => <>{en} <span className="font-normal text-muted" lang="sr-Latn-ME">· {me}</span></>;
/** The same for a narrow totals box: the Montenegrin term on a small second line. */
const Bi2 = ({ en, me }: { en: string; me: string }) => <>{en}<span className="block text-xs font-normal text-muted" lang="sr-Latn-ME">{me}</span></>;

/** All lines with a discount on the whole invoice spread over them before PDV, as server/invoices.js priceLines does. */
function pricedAll(rs: Row[], whole: { type: WholeType; value: number | null }) {
  const plain = rs.map(priced);
  const base = round2(plain.reduce((t, p) => t + p.net, 0)), before = round2(plain.reduce((t, p) => t + p.total, 0));
  if (whole.type === "TOTAL") {
    // A final total typed in: the discount before VAT that reaches it, to the cent where VAT rounding allows.
    if (whole.value === null || whole.value < 0 || whole.value >= before) return { ...spread(rs, 0), before };
    const target = round2(whole.value), first = round2(base - base * target / before);
    const off = (a: number) => Math.abs(round2(spread(rs, a).lines.reduce((t, p) => t + p.total, 0) - target));
    const best = [0, 0.01, -0.01, 0.02, -0.02].map(d => round2(first + d)).filter(a => a >= 0 && a <= base).reduce((b, a) => (off(a) < off(b) ? a : b), Math.min(first, base));
    return { ...spread(rs, best), before };
  }
  return { ...spread(rs, !whole.value || whole.value < 0 ? 0 : round2(whole.type === "PCT" ? base * Math.min(whole.value, 100) / 100 : Math.min(whole.value, base))), before };
}
function spread(rs: Row[], amount: number) {
  const ps = rs.map(priced);
  const base = round2(ps.reduce((t, p) => t + p.net, 0));
  if (amount > 0) {
    let left = amount;
    const last = ps.map(p => p.net > 0).lastIndexOf(true);
    ps.forEach((p, n) => {
      const take = Math.min(round2(n === last ? left : base ? amount * p.net / base : 0), p.net);
      left = round2(left - take);
      p.discount = round2(p.discount + take);
      p.net = round2(p.net - take);
      p.vat = rs[n].vat === "EXEMPT" ? 0 : round2(p.net * Number(rs[n].vat) / 100);
      p.total = round2(p.net + p.vat);
    });
  }
  return { lines: ps, base, wholeAmount: amount };
}
/** A discount on the whole invoice: a %, an amount, or the final total the invoice should come to. */
type WholeType = "PCT" | "AMOUNT" | "TOTAL";
const DISCOUNT_REASONS = ["Programme package", "Returning patient", "Staff / family", "Goodwill", "Price match", "Charity / hardship"];

/** Link to every invoice in the clinic (the left menu's Billing); inside a patient the page shows only that patient. */
const ALL_INVOICES = "/billing?view=all";

export default function BillingPage() {
  return <Suspense><BillingView /></Suspense>;
}

// With a patient open, Billing is that patient's billing only: New invoice first, then their invoices. Other patients'
// invoices never show there; the clinic-wide list is the left menu's Billing (?view=all), or Billing with no patient open.
function BillingView() {
  const { patient } = usePatient();
  const all = useSearchParams().get("view") === "all";
  if (patient && !all) {
    return (
      <>
        <PageHead title="Billing" subtitle={`Invoices, payments and deposits for ${patient.name}.`} />
        <Billing key={patient.patient_id} />
        <p className="m-0 mt-2 text-sm text-muted">Looking for another patient&apos;s invoice? <Link href={ALL_INVOICES} className="font-semibold text-brand hover:underline">All invoices in the clinic</Link></p>
      </>
    );
  }
  return (
    <>
      <PageHead title="Billing" subtitle="Every invoice in the clinic. To create an invoice, open the patient and go to their Billing tab." />
      <Overview />
      <HerbalPricesCard />
      <InvoiceSettingsCard />
    </>
  );
}

/** Invoices across all patients with the headline totals, filterable by status and searchable. */
function Overview() {
  const { can } = useAuth();
  const toast = useToast();
  const { open } = usePatient();
  const [status, setStatus] = useState<"" | "OPEN" | "PAID" | "VOID">("OPEN");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data, error, loading, reload } = useFetch<{ summary: InvoiceSummary; invoices: InvoiceRow[] }>(`/api/billing/invoices?status=${status}&q=${encodeURIComponent(term)}`);

  const [payFor, setPayFor] = useState<MoneyTarget | null>(null);
  const owedOn = (i: InvoiceRow) => round2(Number(i.total) - Number(i.paid_net ?? 0));
  async function setInvoice(i: InvoiceRow, next: "PAID" | "VOID") {
    const body = next === "VOID" ? await voidBody(i.invoice_number) : { status: next };
    if (!body) return;
    try {
      await api(`/api/billing/${i.id}`, { method: "PUT", body });
      toast(next === "PAID" ? "Marked as paid" : "Invoice voided");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  const sum = data?.summary;
  return (
    <>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[["Outstanding", sum ? money(sum.open_owed ?? sum.open_total) : "…", sum ? `${sum.open_count} open invoice${sum.open_count === 1 ? "" : "s"}` : ""], ["Invoiced this month", sum ? money(sum.invoiced_month) : "…", "Invoices dated this month, excluding voided"], ["Invoices paid (dated this month)", sum ? money(sum.paid_month) : "…", "Totals of this month's invoices now fully paid. Money taken: Finance"]].map(([label, value, hint]) => (
          <section key={label} className="rounded-2xl bg-white p-5 shadow-card">
            <div className="text-sm font-medium text-muted">{label}</div>
            <div className="mt-2 text-[28px] font-semibold leading-8 text-ink">{value}</div>
            <div className="mt-1 text-xs text-muted">{hint}</div>
          </section>
        ))}
      </div>
      <Card
        title="All invoices"
        aside={<input value={q} onChange={e => setQ(e.target.value)} placeholder="Invoice no., fiscal no., patient, company" aria-label="Search invoices" className="w-full max-w-[280px] rounded-xl border border-line-strong bg-white px-3.5 py-2 text-sm placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring" />}
      >
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Status">
          {([["OPEN", "Open"], ["PAID", "Paid"], ["VOID", "Void"], ["", "All"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${status === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
        {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.invoices.length ? <Empty>No invoices match.</Empty> : (
          <Table head={["Invoice", "Fiscal no.", "Date", "Billed to", "Total", "Still owed", "Status", ""]}>
            {data.invoices.map(i => (
              <tr key={i.id}>
                <Td>{i.invoice_number}</Td>
                <Td>{i.fiscal_number || (i.status === "VOID" ? <span className="text-muted">—</span> : <span className="text-muted" title={NO_FISCAL}>Not issued</span>)}</Td>
                <Td>{fmtDate(i.account_date)}</Td>
                <Td>{i.buyer_name && i.buyer_name !== i.name ? <>{i.buyer_name} <span className="text-xs text-muted">for {i.name}</span></> : <>{i.name} <span className="text-xs text-muted">{i.uhid}</span></>}</Td>
                <Td>{money(i.total)}</Td>
                <Td>{i.status !== "OPEN" ? <span className="text-muted">—</span> : owedOn(i) > 0 ? money(owedOn(i)) : <span className="text-muted">{money(0)}</span>}</Td>
                <Td><Pill tone={TONE[i.status as keyof typeof TONE] ?? "gray"}>{i.status}</Pill></Td>
                <Td>
                  <span className="flex flex-wrap gap-1.5">
                    {can("billing.write") && i.status === "OPEN" && (owedOn(i) > 0
                      ? <Button variant="primary" onClick={() => setPayFor({ id: i.id, invoice_number: i.invoice_number, kind: "PAYMENT", max: owedOn(i) })}>Take payment · {money(owedOn(i))}</Button>
                      : <Button variant="primary" onClick={() => setInvoice(i, "PAID")}>Mark paid</Button>)}
                    <Button onClick={() => open(i.patient_id).catch(e => toast(errMsg(e)))}>Open patient</Button>
                    {can("billing.write") && i.status === "OPEN" && <RowMenu label={`More actions for invoice ${i.invoice_number}`} items={[
                      { label: Number(i.paid_net ?? 0) > 0 ? REFUND_FIRST : "Void…", onClick: () => setInvoice(i, "VOID"), danger: true, disabled: Number(i.paid_net ?? 0) > 0 },
                    ]} />}
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <MoneyModal target={payFor} onClose={() => setPayFor(null)} onSaved={() => { setPayFor(null); reload(); }} />
    </>
  );
}

function Billing() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, post, reload } = usePatientData<{ accounts: BillingAccount[]; items: BillingItem[] }>("billing");
  const { patient } = usePatient();
  const { data: catalog } = useFetch<BillingCatalog>(can("billing.write") ? "/api/billing/catalog" : null);
  const { data: settings } = useFetch<InvoiceSettings>("/api/settings/invoice");
  const defaults = { unit: settings?.defaultUnit ?? "kom", vat: vatOf(settings?.defaultVat) };
  const newRow = (): Row => ({ description: "", category: "Treatment", unit: defaults.unit, quantity: 1, unitPrice: 0, discountPct: 0, vat: defaults.vat });
  const lineFor = (item: CatalogItem, kind: "treatment" | "medicine", quantity = 1): Row => ({
    ...newRow(), description: item.name, category: kind === "medicine" ? "Herbal therapy" : item.category || "Treatment", quantity, unitPrice: Number(item.rate ?? 0),
    unit: kind === "medicine" ? invoiceUnit(item.unit, defaults.unit) : defaults.unit,
    ...(kind === "medicine" && item.form ? { form: item.form } : {}),
  });

  const [rows, setRows] = useState<Row[]>([]);
  const [billTo, setBillTo] = useState<"patient" | "company">("patient");
  const [buyer, setBuyer] = useState<Required<InvoiceParty>>({ name: "", address: "", city: "", country: "Crna Gora", pib: "", pdv: "" });
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [wholeType, setWholeType] = useState<WholeType>("PCT");
  const [wholeValue, setWholeValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [fiscalFor, setFiscalFor] = useState<BillingAccount | null>(null);
  const [payFor, setPayFor] = useState<MoneyTarget | null>(null);
  const [receiptsNonce, setReceiptsNonce] = useState(0);
  const paidOf = (a: BillingAccount) => round2(Number(a.paid ?? 0) - Number(a.refunded ?? 0));
  const owedOf = (a: BillingAccount) => round2(Number(a.total) - paidOf(a));
  // The patient's deposit at this location; what is not held back for a requested return can pay invoices.
  const [moneyNonce, setMoneyNonce] = useState(0);
  const { data: deposits } = useFetch<PatientDeposits>(patient && can("billing.read") ? `/api/patients/${patient.patient_id}/deposits?n=${moneyNonce}` : null);
  const depositFree = round2((deposits?.balance ?? 0) - (deposits?.pendingReturns ?? 0));

  // The form always ends with one empty line ready for typing; filling it in makes it a real line and a new empty one appears.
  const lines = [...rows, newRow()];
  const update = (i: number, patch: Partial<Row>) =>
    setRows(rs => (i >= rs.length ? [...rs, { ...newRow(), ...patch }] : rs.map((r, j) => (j === i ? { ...r, ...patch } : r))));
  // The form lists herbal therapy first, then treatments and everything else, then the empty line for a new item.
  const idx = rows.map((_, i) => i);
  const sections = [
    { title: "Herbal therapy", rows: idx.filter(i => isHerbal(rows[i].category)) },
    { title: rows.some(r => isHerbal(r.category)) ? "Treatments and other items" : "", rows: idx.filter(i => !isHerbal(rows[i].category)) },
    { title: "", rows: [rows.length] },
  ];
  const filled = rows.filter(r => r.description.trim() || r.unitPrice > 0);
  const all = pricedAll(filled, { type: wholeType, value: wholeType === "TOTAL" && !wholeValue.trim() ? null : Number(wholeValue) || 0 });
  const sums = all.lines.reduce((s, p) => ({ gross: s.gross + p.gross, discount: s.discount + p.discount, vat: s.vat + p.vat, total: s.total + p.total }), { gross: 0, discount: 0, vat: 0, total: 0 });

  const groupOf = (r: Row) => discountGroup(isHerbal(r.category), r.form);
  function applyDiscount(groups: DiscountGroup[], pct: number) {
    setRows(rs => rs.map(r => ((r.description.trim() || r.unitPrice > 0) && groups.includes(groupOf(r)) ? { ...r, discountPct: pct } : r)));
  }

  // Everything that can be billed, by name, so typing or picking a known item fills in its category and rate.
  const known = new Map<string, Row>();
  catalog?.treatments.forEach(t => known.set(t.name.toLowerCase(), lineFor(t, "treatment")));
  catalog?.medicines.forEach(m => known.set(m.name.toLowerCase(), lineFor(m, "medicine")));
  const categories = [...new Set([...BASE_CATEGORIES, ...(catalog?.treatments.map(t => t.category).filter((c): c is string => !!c) ?? [])])];
  const treatmentGroups = new Map<string, CatalogItem[]>();
  catalog?.treatments.forEach(t => treatmentGroups.set(t.category || "Other", [...(treatmentGroups.get(t.category || "Other") ?? []), t]));

  function setDescription(i: number, description: string) {
    const hit = known.get(description.trim().toLowerCase());
    update(i, hit ? { ...hit, quantity: lines[i].quantity, check: undefined } : { description });
  }

  function quickAdd(key: string) {
    const [kind, name] = key.split("|");
    const item = (kind === "medicine" ? catalog?.medicines : catalog?.treatments)?.find(x => x.name === name);
    if (item) setRows(rs => [...rs, lineFor(item, kind as "treatment" | "medicine")]);
  }

  // Pulls in what the prescriptions written since the last invoice ask for: herbal therapy (each medicine for its
  // course, or what was dispensed) and treatments (the sessions prescribed), plus sessions and retreats given.
  const linesOf = (b: Billable) => [
    ...b.medicines.map((x): Row => { const check = checkNote(x); return { ...lineFor(x, "medicine", Number(x.quantity)), ...(check ? { check } : {}) }; }),
    ...b.sessions.map(x => lineFor(x, "treatment", Number(x.quantity))),
  ];
  async function addFromVisit() {
    if (!patient) return;
    try {
      const found = linesOf(await api<Billable>(`/api/patients/${patient.patient_id}/billable`));
      if (!found.length) return toast("Nothing prescribed or given since the last invoice");
      // What is already on the form (it fills itself in when opened) is not added a second time.
      const there = new Set(rows.map(r => r.description.trim().toLowerCase()));
      const added = found.filter(l => !there.has(l.description.trim().toLowerCase()));
      if (!added.length) return toast("Everything from this visit is already on the invoice");
      setRows(rs => [...rs, ...added]);
      toast(`Added ${added.length} item${added.length === 1 ? "" : "s"}.${priceHint(added)}`);
    } catch (e) {
      toast(errMsg(e));
    }
  }
  // Opening Billing (also coming back to it, e.g. from Prescription) fills the new invoice in from what is not billed
  // yet. Lines staff added or changed are never replaced: only an empty form, or one still as it was filled in here.
  const autoFilled = useRef<Row[]>([]);
  const canBill = can("billing.write");
  const settingsReady = !!settings; // the lines take the clinic's default VAT
  useEffect(() => {
    const id = patient?.patient_id;
    if (!id || !canBill || !settingsReady) return;
    let gone = false;
    api<Billable>(`/api/patients/${id}/billable`).then(b => {
      const added = linesOf(b), before = autoFilled.current;
      if (gone || JSON.stringify(added) === JSON.stringify(before)) return;
      autoFilled.current = added;
      setRows(rs => (!rs.length || rs === before ? added : rs));
      if (added.length) toast(`Filled in from the prescription: ${added.length} item${added.length === 1 ? "" : "s"}. Check them before creating the invoice.${priceHint(added)}`);
    }).catch(() => {});
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the page is opened, not on every edit
  }, [patient?.patient_id, canBill, settingsReady]);

  async function save() {
    if (!filled.length) return;
    if (filled.some(r => !r.description.trim())) return toast("Every line needs a description");
    if (filled.some(r => r.quantity <= 0 || r.unitPrice < 0)) return toast("Quantity must be above 0 and price cannot be negative");
    if (filled.some(r => r.discountPct < 0 || r.discountPct > 100)) return toast("Discount must be between 0 and 100 %");
    const wv = Number(wholeValue) || 0;
    if (wv < 0 || (wholeType === "PCT" && wv > 100)) return toast("Invoice discount must be between 0 and 100 %");
    if (wholeType === "AMOUNT" && wv > all.base + 0.004) return toast(`The invoice discount cannot be more than ${money(all.base)}`);
    const finalTotal = wholeType === "TOTAL" && !!wholeValue.trim();
    if (finalTotal && wv > all.before) return toast(`The final total cannot be more than ${money(all.before)}. To charge more, change the price of a line`);
    if (sums.discount > 0 && !discountReason.trim()) return toast("Give the reason for the discount");
    if (billTo === "company" && !buyer.name.trim()) return toast("Enter the company name, or bill the patient");
    if (periodFrom && periodTo && periodTo < periodFrom) return toast("The service period ends before it starts");
    const body = {
      items: filled.map(r => ({ description: r.description, category: r.category, unit: r.unit, quantity: r.quantity, unitPrice: r.unitPrice, discountPct: r.discountPct, vatRate: r.vat === "EXEMPT" ? null : Number(r.vat) })),
      buyer: billTo === "company" ? buyer : undefined,
      periodFrom: periodFrom || undefined, periodTo: periodTo || undefined, dueDate: dueDate || undefined, notes: notes || undefined,
      invoiceDiscount: wv || finalTotal ? { type: wholeType, value: wv } : undefined,
      discountReason: sums.discount > 0 ? discountReason.trim() : undefined,
    };
    if (await post(body, "Invoice saved. Print it, enter it in the fiscal software, then record the fiscal codes.")) {
      setRows([]); autoFilled.current = []; setPeriodFrom(""); setPeriodTo(""); setDueDate(""); setNotes(""); setWholeValue(""); setDiscountReason("");
    }
  }

  async function setStatus(a: BillingAccount, status: "PAID" | "VOID" | "OPEN") {
    const body = status === "VOID" ? await voidBody(a.invoice_number) : { status };
    if (!body) return;
    try {
      await api(`/api/billing/${a.id}`, { method: "PUT", body });
      toast(status === "PAID" ? "Marked as paid" : status === "VOID" ? "Invoice voided" : "Invoice reopened");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const today = new Date();
  const defaultDue = new Date(today.getTime() + (settings?.dueDays ?? 30) * 864e5).toISOString().slice(0, 10);

  return (
    <>
      {can("billing.write") && (
        <Card title="New invoice" aside={<Pill tone="amber">Predračun · not fiscal</Pill>}>
          {/* Who pays */}
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Bill to">
            {([["patient", `Patient: ${patient?.name ?? ""}`], ["company", "Company or other payer"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={billTo === k} onClick={() => setBillTo(k)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${billTo === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
            ))}
          </div>
          {billTo === "company" && (
            <div className="mb-3 rounded-xl bg-subtle p-4">
              <Grid cols={3}>
                <TextField label="Company name *" value={buyer.name} onChange={v => setBuyer(b => ({ ...b, name: v }))} placeholder="e.g. FINANCE PLUS" />
                <TextField label="Address" value={buyer.address} onChange={v => setBuyer(b => ({ ...b, address: v }))} />
                <TextField label="Postcode and city" value={buyer.city} onChange={v => setBuyer(b => ({ ...b, city: v }))} placeholder="81000 PODGORICA" />
                <TextField label="Country" value={buyer.country} onChange={v => setBuyer(b => ({ ...b, country: v }))} />
                <TextField label="PIB" value={buyer.pib} onChange={v => setBuyer(b => ({ ...b, pib: v }))} />
                <TextField label="VAT no. · PDV broj" value={buyer.pdv} onChange={v => setBuyer(b => ({ ...b, pdv: v }))} />
              </Grid>
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={addFromVisit}>Add from this visit</Button>
            <Select aria-label="Add an item from the price list" className="!w-auto min-w-[260px]" value="" onChange={e => quickAdd(e.target.value)}>
              <option value="">+ Add from price list…</option>
              {[...treatmentGroups].map(([group, items]) => (
                <optgroup key={group} label={group}>
                  {items.map(t => <option key={t.name} value={`treatment|${t.name}`}>{t.name}{t.rate == null ? " (no rate)" : ` · ${money(t.rate)}`}</option>)}
                </optgroup>
              ))}
              {!!catalog?.medicines.length && (
                <optgroup label="Medicines">
                  {catalog.medicines.map(m => <option key={m.name} value={`medicine|${m.name}`}>{m.name}{m.rate == null ? " (no rate)" : ` · ${money(m.rate)}`}</option>)}
                </optgroup>
              )}
            </Select>
            <span className="text-xs text-muted">Rates come from Treatment master, the Pharmacy selling price and, for mixed formulas, the herbal price of the type (elixir per litre, powder per gram).</span>
          </div>
          <datalist id="billing-items">{[...known.values()].map(r => <option key={r.description} value={r.description} />)}</datalist>
          <datalist id="billing-units">{UNITS.map(u => <option key={u} value={u} />)}</datalist>

          <div className="mb-2 hidden gap-2 text-xs font-medium text-ink-2 xl:grid xl:grid-cols-[2.2fr_1.1fr_0.7fr_1fr_1fr_0.7fr_1.2fr_1fr_auto]">
            <span><Bi en="Description" me="Naziv" /></span><span>Category</span><span><Bi en="Unit" me="JM" /></span><span><Bi en="Qty" me="Kol." /></span><span><Bi en="Price excl. VAT" me="Cijena bez PDV" /></span><span><Bi en="Discount %" me="Popust" /></span><span><Bi en="VAT" me="PDV" /></span><span className="text-right"><Bi en="Line total" me="Vrijednost" /></span><span />
          </div>
          {sections.map((sec, k) => sec.rows.length > 0 && (
            <div key={k}>
              {sec.title && <h3 className="mb-2 mt-4 text-sm font-semibold text-ink-2">{sec.title}</h3>}
              {sec.rows.map(i => { const r = lines[i]; return (
            <div key={i} className="mb-2 grid grid-cols-2 gap-2 rounded-xl bg-subtle p-2 md:grid-cols-4 xl:grid-cols-[2.2fr_1.1fr_0.7fr_1fr_1fr_0.7fr_1.2fr_1fr_auto] xl:items-center xl:bg-transparent xl:p-0 xl:[&_input]:!px-2 xl:[&_select]:!px-2">
              <Input className="col-span-2 md:col-span-4 xl:col-span-1" placeholder="Pick or type an item" aria-label="Description" list="billing-items" value={r.description} onChange={e => setDescription(i, e.target.value)} />
              <Select aria-label="Category" value={r.category} onChange={e => update(i, { category: e.target.value })}>
                {(categories.includes(r.category) ? categories : [r.category, ...categories]).map(c => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Input aria-label="Unit" list="billing-units" value={r.unit} onChange={e => update(i, { unit: e.target.value })} />
              <Input type="number" min={0} step="any" aria-label="Quantity" value={r.quantity} onChange={e => update(i, { quantity: Number(e.target.value) })} />
              <Input type="number" min={0} step="0.01" aria-label="Price excluding VAT" value={r.unitPrice} onChange={e => update(i, { unitPrice: Number(e.target.value), check: undefined })} />
              <Input type="number" min={0} max={100} step="1" aria-label="Discount %" value={r.discountPct} onChange={e => update(i, { discountPct: Number(e.target.value) })} />
              <Select aria-label="VAT rate" value={r.vat} onChange={e => update(i, { vat: e.target.value as Vat })}>
                {VATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
              <span className="self-center text-right text-sm font-semibold">{money(priced(r).total)}</span>
              {i < rows.length ? <Button variant="danger" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>Remove</Button> : <span />}
              {r.check && <p className="col-span-full m-0 rounded-lg bg-warn-soft px-3 py-1.5 text-xs font-medium text-warn">{r.check}</p>}
            </div>
              ); })}
            </div>
          ))}

          <QuickDiscounts present={filled.map(groupOf)} onApply={applyDiscount} />

          <div className="mt-4 grid grid-cols-1 gap-x-6 lg:grid-cols-[1fr_320px]">
            <div>
              <Grid cols={3}>
                <TextField label="Service from · Datum prometa" type="date" value={periodFrom} onChange={setPeriodFrom} />
                <TextField label="Service to" type="date" value={periodTo} onChange={setPeriodTo} />
                <Field label={`Pay by · Datum valute (default ${fmtDate(defaultDue)})`}><Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} /></Field>
              </Grid>
              <AreaField label="Note on the invoice · Napomena" value={notes} onChange={setNotes} placeholder={settings?.note || "Optional"} />
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <Field label={wholeType === "TOTAL" ? "Final total to pay" : "Discount on the whole invoice"}>
                  <div className="flex gap-2">
                    <Input type="number" min={0} step="0.01" aria-label="Invoice discount" value={wholeValue} onChange={e => setWholeValue(e.target.value)} placeholder={wholeType === "TOTAL" ? all.before.toFixed(2) : "0"} />
                    <Select aria-label="Invoice discount type" value={wholeType} onChange={e => setWholeType(e.target.value as WholeType)} className="w-36">
                      <option value="PCT">% off</option><option value="AMOUNT">€ off</option><option value="TOTAL">Final total</option>
                    </Select>
                  </div>
                </Field>
                <Field label={sums.discount > 0 ? "Reason for the discount (required, not printed)" : "Reason for the discount (when there is one)"}>
                  <Input list="discount-reasons" value={discountReason} onChange={e => setDiscountReason(e.target.value)} placeholder="e.g. Programme package" aria-label="Reason for the discount" />
                  <datalist id="discount-reasons">{DISCOUNT_REASONS.map(r => <option key={r} value={r} />)}</datalist>
                </Field>
              </div>
              {all.wholeAmount > 0 && <p className="m-0 mt-1 text-xs text-muted">{money(all.wholeAmount)} off the whole invoice, shared over the lines before VAT.</p>}
            </div>
            <dl className="m-0 self-end rounded-xl bg-subtle p-4 text-sm">
              {([["Total excl. VAT", "Iznos bez PDV-a", sums.gross], ["Discount", "Popust", sums.discount], ["Net excl. VAT", "Neto iznos bez PDV-a", sums.gross - sums.discount], ["VAT", "Ukupno PDV", sums.vat]] as const).map(([en, me, v]) => (
                <div key={en} className="flex justify-between gap-3 py-0.5 text-ink-2"><dt><Bi2 en={en} me={me} /></dt><dd className="m-0 whitespace-nowrap">{money(v)}</dd></div>
              ))}
              <div className="mt-1 flex justify-between gap-3 border-t border-line pt-1.5 text-base font-bold text-ink"><dt><Bi2 en="Total incl. VAT" me="Ukupno sa PDV-om" /></dt><dd className="m-0 whitespace-nowrap">{money(sums.total)}</dd></div>
            </dl>
          </div>
          <div className="mt-4">
            <Button variant="primary" onClick={save} disabled={!filled.length}>Create invoice</Button>
          </div>
        </Card>
      )}

      {patient && can("billing.read") && <DepositsCard patientId={patient.patient_id} data={deposits} onChanged={() => setMoneyNonce(n => n + 1)} />}
      {patient && <RefundRequests patientId={patient.patient_id} nonce={moneyNonce} hideWhenEmpty onChanged={() => { setMoneyNonce(n => n + 1); setReceiptsNonce(n => n + 1); reload(); }} />}

      <Card title="Invoices">
        {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.accounts.length ? <Empty>No invoices.</Empty> : data.accounts.map(a => {
          const items = data.items.filter(i => i.account_id === a.id);
          const isOpen = openId === a.id;
          return (
            <div key={a.id} className="border-b border-line py-3 last:border-0">
              <div className="flex flex-wrap items-center gap-2">
                <b>{a.invoice_number}</b>
                {a.fiscal_number ? <Pill tone="green">Fiscal {a.fiscal_number}</Pill> : a.status !== "VOID" && <span title={NO_FISCAL}><Pill tone="gray">No fiscal invoice yet</Pill></span>}
                <span className="text-sm text-muted">{fmtDate(a.account_date)}{a.buyer?.name && a.buyer.name !== patient?.name ? ` · billed to ${a.buyer.name}` : ""}</span>
                <span className="font-semibold">{money(a.total)}</span>
                <Pill tone={TONE[a.status as keyof typeof TONE] ?? "gray"}>{a.status}</Pill>
                {a.status === "OPEN" && paidOf(a) !== 0 && owedOf(a) > 0 && <span className="text-sm text-muted">paid {money(paidOf(a))} · owes {money(owedOf(a))}</span>}
                {Number(a.refunded ?? 0) > 0 && <Pill tone="gray">Refunded {money(a.refunded)}</Pill>}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  <Button onClick={() => setOpenId(isOpen ? null : a.id)}>{isOpen ? "Hide details" : "Details"}</Button>
                  {patient && <Button onClick={() => { if (!printInvoice(patient, a, items, settings?.seller)) toast("Allow pop-ups for this site to print"); }}>Print</Button>}
                  {can("billing.write") && a.status === "OPEN" && (owedOf(a) > 0
                    ? <Button variant="primary" onClick={() => setPayFor({ id: a.id, invoice_number: a.invoice_number, kind: "PAYMENT", max: owedOf(a) })}>Take payment · {money(owedOf(a))}</Button>
                    : <Button variant="primary" onClick={() => setStatus(a, "PAID")}>Mark paid</Button>)}
                  {can("billing.write") && a.status === "OPEN" && owedOf(a) > 0 && depositFree > 0 && <Button onClick={() => setPayFor({ id: a.id, invoice_number: a.invoice_number, kind: "FROM_DEPOSIT", max: Math.min(owedOf(a), depositFree) })}>Pay from deposit · {money(Math.min(owedOf(a), depositFree))}</Button>}
                  {can("billing.write") && <RowMenu label={`More actions for invoice ${a.invoice_number}`} items={[
                    { label: "Fiscal codes", onClick: () => setFiscalFor(a), hidden: a.status === "VOID" },
                    { label: `Request refund (up to ${money(paidOf(a))})`, onClick: () => setPayFor({ id: a.id, invoice_number: a.invoice_number, kind: "REFUND", max: paidOf(a) }), hidden: !(paidOf(a) > 0) },
                    { label: "Reopen", onClick: () => setStatus(a, "OPEN"), hidden: a.status === "OPEN" },
                    { label: paidOf(a) > 0 ? REFUND_FIRST : "Void…", onClick: () => setStatus(a, "VOID"), danger: true, disabled: paidOf(a) > 0, hidden: a.status !== "OPEN" },
                  ]} />}
                </span>
              </div>
              {isOpen && (
                <div className="mt-2 rounded-xl bg-subtle p-3 text-sm">
                  {items.map(i => (
                    <div key={i.id} className="flex justify-between gap-3 py-0.5">
                      <span>{i.description} <span className="text-muted">× {Number(i.quantity)}{i.unit ? ` ${i.unit}` : ""}{Number(i.discount_pct) > 0 ? ` · −${Number(i.discount_pct)}%` : ""} · VAT {i.vat_rate === null || i.vat_rate === undefined ? "exempt" : `${Number(i.vat_rate)}%`}</span></span>
                      <span>{money(Number(i.amount) + Number(i.vat_amount ?? 0))}</span>
                    </div>
                  ))}
                  <div className="mt-1 flex justify-between border-t border-line pt-1 text-muted"><span><Bi en="Total excl. VAT" me="Iznos bez PDV-a" /></span><span>{money(a.subtotal)}</span></div>
                  {Number(a.discount) > 0 && <div className="flex justify-between text-muted"><span>Discount{a.invoice_discount_type ? ` (incl. ${a.invoice_discount_type === "PCT" ? `${Number(a.invoice_discount_value)} %` : money(a.invoice_discount_value)} on the whole invoice)` : ""}</span><span>−{money(a.discount)}</span></div>}
                  {a.custom_total != null && <div className="text-xs text-muted">Final total of {money(a.custom_total)} set by {a.created_by_name ?? "—"}</div>}
                  {Number(a.discount) > 0 && a.discount_reason && <div className="text-xs text-muted">Discount reason: {a.discount_reason}</div>}
                  {Number(a.tax) > 0 && <div className="flex justify-between text-muted"><span><Bi en="VAT" me="PDV" /></span><span>{money(a.tax)}</span></div>}
                  <div className="flex justify-between font-semibold"><span><Bi en="Total" me="Ukupno" /></span><span>{money(a.total)}</span></div>
                  {a.due_date && <div className="mt-1 text-muted">Pay by {fmtDate(a.due_date)}{a.period_from ? ` · service ${fmtDate(a.period_from)} – ${fmtDate(a.period_to)}` : ""}</div>}
                  {(a.fiscal_ikof || a.fiscal_jikr) && <div className="mt-1 break-all text-xs text-muted">IKOF {a.fiscal_ikof || "—"} · JIKR {a.fiscal_jikr || "—"}</div>}
                  <Receipts accountId={a.id} nonce={receiptsNonce} onPrint={r => { if (patient && !printReceipt(patient, a, r, settings?.seller)) toast("Allow pop-ups for this site to print"); }} />
                </div>
              )}
            </div>
          );
        })}
      </Card>
      <FiscalModal invoice={fiscalFor} onClose={() => setFiscalFor(null)} onSaved={() => { setFiscalFor(null); reload(); }} />
      <MoneyModal target={payFor} onClose={() => setPayFor(null)} onSaved={() => { setPayFor(null); setReceiptsNonce(n => n + 1); setMoneyNonce(n => n + 1); reload(); }} />
    </>
  );
}

const ENTRY_LABEL = { DEPOSIT: "Deposit received", APPLIED: "Used on invoice", RETURNED: "Returned to patient" } as const;

/** The patient's deposit (money paid in advance) at this location: balance, taking one, asking to return it, history. */
function DepositsCard({ patientId, data, onChanged }: { patientId: string; data: PatientDeposits | null; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<"take" | "return" | null>(null);
  const [f, setF] = useState({ amount: "", method: "CASH" as PayMethod, reference: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const free = round2((data?.balance ?? 0) - (data?.pendingReturns ?? 0));
  if (!data) return null;
  if (!data.entries.length && !can("billing.write")) return null;

  async function save() {
    const n = Number(f.amount);
    if (!(n > 0)) return toast("Enter the amount");
    if (mode === "return" && !f.note.trim()) return toast("Give the reason for returning the deposit");
    if (mode === "return" && n > free + 0.004) return toast(`At most ${money(free)} can be returned`);
    setBusy(true);
    try {
      if (mode === "take") {
        const r = await api<{ entry: { entry_number: string } }>(`/api/patients/${patientId}/deposits`, { body: { amount: n, method: f.method, reference: f.reference || undefined, note: f.note || undefined } });
        toast(`Deposit received · ${r.entry.entry_number}`);
      } else {
        await api(`/api/patients/${patientId}/deposits/return`, { body: { amount: n, method: f.method, reference: f.reference || undefined, reason: f.note } });
        toast("Return requested · another person must approve it");
      }
      setMode(null);
      setF({ amount: "", method: "CASH", reference: "", note: "" });
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    } finally { setBusy(false); }
  }

  const entries = showAll ? data.entries : data.entries.slice(0, 5);
  return (
    <Card title="Deposit" aside={
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-2">Balance <b className="text-base text-ink">{money(data.balance)}</b></span>
        {data.pendingReturns > 0 && <Pill tone="amber">{money(data.pendingReturns)} return waiting</Pill>}
        {can("billing.write") && <Button variant="primary" onClick={() => setMode(m => (m === "take" ? null : "take"))}>Take deposit</Button>}
        {can("billing.write") && free > 0 && <Button onClick={() => { setMode(m => (m === "return" ? null : "return")); setF(s => ({ ...s, amount: String(free) })); }}>Return deposit</Button>}
      </span>}>
      <p className="m-0 mb-2 text-sm text-muted">Money paid in advance at this location. Use it on an invoice with <b>Pay from deposit</b>.</p>
      {mode && (
        <div className="mb-3 rounded-xl border border-line bg-subtle p-3">
          <Grid cols={4}>
            <TextField label={mode === "take" ? "Amount received *" : "Amount to return *"} type="number" min={0} step="0.01" value={f.amount} onChange={v => setF(s => ({ ...s, amount: v }))} />
            <Field label={mode === "take" ? "Paid by" : "Paid back by"}>
              <Select value={f.method} onChange={e => setF(s => ({ ...s, method: e.target.value as PayMethod }))}>
                {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <TextField label="Reference" value={f.reference} onChange={v => setF(s => ({ ...s, reference: v }))} placeholder="Optional" maxLength={200} />
            <TextField label={mode === "take" ? "Note" : "Reason *"} value={f.note} onChange={v => setF(s => ({ ...s, note: v }))} placeholder={mode === "take" ? "e.g. Advance for 7-day retreat" : "e.g. Treatment ended early"} maxLength={500} />
          </Grid>
          {mode === "return" && <p className="m-0 mb-2 text-sm text-muted">The return is paid only after another person approves it.</p>}
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : mode === "take" ? "Record deposit" : "Request return"}</Button>
            <Button onClick={() => setMode(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {data.entries.length ? (
        <div className="text-sm">
          {entries.map(e => (
            <div key={e.entry_id} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0">
              <span>
                <span className="font-medium">{ENTRY_LABEL[e.kind]}</span>{" "}
                <span className="text-muted">· {e.entry_number ?? e.receipt_number ?? ""}{e.invoice_number ? ` · ${e.invoice_number}` : ""} · {fmtDateTime(e.created_at)}{e.method ? ` · ${METHOD_LABEL[e.method]}` : ""}{e.created_by_name ? ` · ${e.created_by_name}` : ""}{e.note ? ` · ${e.note}` : ""}</span>
              </span>
              <span className={e.kind === "DEPOSIT" ? "" : "text-red-600"}>{e.kind === "DEPOSIT" ? "+" : "−"}{money(e.amount)}</span>
            </div>
          ))}
          {data.entries.length > 5 && <button type="button" className="mt-1 text-sm font-medium text-brand hover:underline" onClick={() => setShowAll(v => !v)}>{showAll ? "Show fewer" : `Show all ${data.entries.length}`}</button>}
        </div>
      ) : <p className="m-0 text-sm text-muted">No deposit.</p>}
    </Card>
  );
}

/** Payments and refunds recorded against one invoice, shown in its details. */
function Receipts({ accountId, nonce, onPrint }: { accountId: string; nonce: number; onPrint: (r: Receipt) => void }) {
  const { data } = useFetch<Receipt[]>(`/api/billing/${accountId}/receipts?n=${nonce}`);
  if (!data?.length) return null;
  return (
    <div className="mt-2 border-t border-line pt-2">
      <div className="mb-1 text-xs font-medium text-ink-2">Payments and refunds</div>
      {data.map(r => (
        <div key={r.receipt_id} className="flex justify-between gap-3 py-0.5">
          <span>
            <span className="font-medium">{r.receipt_number}</span> <span className="text-muted">· {fmtDateTime(r.received_at)} · {METHOD_LABEL[r.method]}{r.reference ? ` · Ref: ${r.reference}` : ""}{r.created_by_name ? ` · by ${r.created_by_name}` : ""}{r.reason ? ` · Reason: ${r.reason}` : ""}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className={r.kind === "REFUND" ? "text-red-600" : ""}>{r.kind === "REFUND" ? "−" : ""}{money(r.amount)}</span>
            <button type="button" onClick={() => onPrint(r)} className="text-xs font-semibold text-brand hover:underline" aria-label={`Print receipt ${r.receipt_number}`}>Print</button>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Takes a payment (part or all of what is owed) or pays money back (Finance), each with a receipt number. */
function MoneyModal({ target, onClose, onSaved }: { target: MoneyTarget | null; onClose: () => void; onSaved: () => void }) {
  const refund = target?.kind === "REFUND", fromDeposit = target?.kind === "FROM_DEPOSIT";
  return (
    <Modal open={target !== null} onClose={onClose} title={`${refund ? "Request a refund on" : fromDeposit ? "Pay from deposit:" : "Payment for"} ${target?.invoice_number ?? ""}`}
      description={refund ? `At most ${money(target?.max)} can be paid back. Another person (Finance or a Manager) must approve it before the money is paid.`
        : fromDeposit ? `Up to ${money(target?.max)} can be taken from the patient's deposit. It gets a receipt number.`
        : `Still owed: ${money(target?.max)}. A part payment leaves the invoice open.`}>
      {target && <MoneyForm key={target.id + target.kind} target={target} onCancel={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function MoneyForm({ target, onCancel, onSaved }: { target: MoneyTarget; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast();
  const refund = target.kind === "REFUND", fromDeposit = target.kind === "FROM_DEPOSIT";
  const [amount, setAmount] = useState(String(target.max));
  const [method, setMethod] = useState<PayMethod>("CASH");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(amount);
    if (!(n > 0)) return toast("Enter the amount");
    if (n > target.max + 0.004) return toast(`The most is ${money(target.max)}`);
    if (refund && !reason.trim()) return toast("Give the reason for the refund");
    setBusy(true);
    try {
      if (refund) {
        await api(`/api/billing/${target.id}/refunds`, { method: "POST", body: { amount: n, method, reference: reference || undefined, reason } });
        toast("Refund requested · another person must approve it");
      } else {
        const r = await api<{ receipt: Receipt }>(`/api/billing/${target.id}/${fromDeposit ? "apply-deposit" : "payments"}`, { method: "POST", body: { amount: n, method, reference: reference || undefined } });
        toast(`${fromDeposit ? "Paid from deposit" : "Payment recorded"} · receipt ${r.receipt.receipt_number}`);
      }
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Grid cols={2}>
        <TextField label={refund ? "Amount to pay back" : fromDeposit ? "Amount from deposit" : "Amount received"} type="number" min={0} step="0.01" value={amount} onChange={setAmount} />
        {!fromDeposit && <Field label={refund ? "Paid back by" : "Paid by"}>
          <Select value={method} onChange={e => setMethod(e.target.value as PayMethod)}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>}
      </Grid>
      {!fromDeposit && <TextField label="Reference (card slip, transfer no.)" value={reference} onChange={setReference} placeholder="Optional" maxLength={200} />}
      {refund && <AreaField label="Reason for the refund *" value={reason} onChange={setReason} maxLength={500} />}
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant={refund ? "danger" : "primary"} onClick={save} disabled={busy}>{busy ? "Saving…" : refund ? "Request refund" : fromDeposit ? "Pay from deposit" : "Record payment"}</Button>
      </div>
    </>
  );
}

/** Records the fiscal invoice issued in the clinic's fiscal software for this EPR pre-invoice. */
function FiscalModal({ invoice, onClose, onSaved }: { invoice: BillingAccount | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  return (
    <Modal open={invoice !== null} onClose={onClose} title={`Fiscal invoice for ${invoice?.invoice_number ?? ""}`}
      description="Copy these from the fiscal invoice printed by your fiscal software (bottom of the page).">
      {invoice && <FiscalForm key={invoice.id} invoice={invoice} onCancel={onClose} onSaved={() => { toast("Fiscal codes saved"); onSaved(); }} />}
    </Modal>
  );
}

function FiscalForm({ invoice, onCancel, onSaved }: { invoice: BillingAccount; onCancel: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ fiscalNumber: invoice.fiscal_number ?? "", ikof: invoice.fiscal_ikof ?? "", jikr: invoice.fiscal_jikr ?? "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/billing/${invoice.id}/fiscal`, { method: "PUT", body: f });
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <TextField label="Fiscal invoice number · Broj računa" value={f.fiscalNumber} onChange={v => setF(s => ({ ...s, fiscalNumber: v }))} placeholder="5 / 2026" />
      <TextField label="IKOF" value={f.ikof} onChange={v => setF(s => ({ ...s, ikof: v.trim() }))} placeholder="503507115990435ef3d73abce67a05ef" />
      <TextField label="JIKR" value={f.jikr} onChange={v => setF(s => ({ ...s, jikr: v.trim() }))} placeholder="9397109d-3479-4ae5-aeb9-0e1ea261959f" />
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </>
  );
}
