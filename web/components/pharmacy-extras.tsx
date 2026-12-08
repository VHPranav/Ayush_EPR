"use client";
// Pharmacy: purchase orders (what was ordered from a supplier), purchases (receive a delivery into stock batches, on its
// own or against an order), suppliers, and the pharmacy report.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, money } from "@/lib/format";
import { printReport } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { StockItem } from "@/lib/types";
import { Button, Card, Empty, Field, Grid, Input, Pill, Select, StatCard, Table, Td, TextField } from "./ui";

export interface Supplier {
  supplier_id: string; name: string; contact_person: string | null; phone: string | null; email: string | null; address: string | null; tax_number: string | null;
  notes: string | null; active: boolean; purchases?: number; last_purchase?: string | null;
}
interface PurchaseItem { item_id: string; medicine_name: string; form: string | null; batch_no: string | null; expiry_date: string | null; quantity: number | string; unit: string | null; unit_cost: number | string | null; sale_price: number | string | null; amount: number | string }
interface Purchase { purchase_id: string; purchase_number: string; po_number?: string | null; purchase_date: string; supplier_name: string | null; supplier_reference: string | null; total: number | string; notes: string | null; created_by_name: string | null; items: PurchaseItem[] }
interface PharmacyReportData {
  from: string; to: string;
  stock: { batches: number; medicines: number; cost_value: number; sale_value: number; low: number; expired: number; expiring_90: number; expired_value: number };
  purchases: { purchases: number; total: number; bySupplier: { supplier: string; purchases: number; total: number }[] };
  dispensed: { prescriptions: number; units: number; sale_value: number; cost_value: number; margin: number };
  top: { name: string; units: number; sale_value: number; unit: string | null }[];
  slow: { name: string; quantity: number; unit: string | null; cost_value: number }[];
  expiring: { stock_id: string; name: string; batch_no: string | null; expiry_date: string; quantity: number; unit: string | null; expired: boolean }[];
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export interface PurchaseOrderItem { po_item_id: string; medicine_name: string; form: string | null; strength: string | null; quantity: number | string; unit: string | null; unit_cost: number | string | null; received_quantity: number | string }
export interface PurchaseOrder {
  po_id: string; po_number: string; supplier_id: string; supplier_name: string; supplier_email: string | null; supplier_phone: string | null; supplier_address: string | null; supplier_tax_number: string | null;
  order_date: string; expected_date: string | null; status: "ORDERED" | "PARTLY_RECEIVED" | "RECEIVED" | "CLOSED" | "CANCELLED"; total: number | string; notes: string | null;
  created_by_name: string | null; ended_by_name: string | null; ended_at: string | null; end_reason: string | null;
  items: PurchaseOrderItem[]; deliveries: { purchase_id: string; purchase_number: string; purchase_date: string }[];
}
const PO_STATUS: Record<PurchaseOrder["status"], [string, "amber" | "sky" | "green" | "gray" | "red"]> = {
  ORDERED: ["Ordered", "amber"], PARTLY_RECEIVED: ["Partly received", "sky"], RECEIVED: ["Received", "green"], CLOSED: ["Closed", "gray"], CANCELLED: ["Cancelled", "red"],
};
const outstanding = (i: PurchaseOrderItem) => Math.round((Number(i.quantity) - Number(i.received_quantity)) * 1000) / 1000;

const line = () => ({ poItemId: "", medicineName: "", form: "", strength: "", batchNo: "", expiryDate: "", quantity: "", unit: "", unitCost: "", salePrice: "", reorderLevel: "" });
type Line = ReturnType<typeof line>;

/** Receive a delivery: supplier, their invoice number, and each medicine with batch, expiry, quantity and price. */
export function PurchasesView({ onReceived, fromOrder, onOrderUsed }: { onReceived: () => void; fromOrder?: string | null; onOrderUsed?: () => void }) {
  const toast = useToast();
  const { can } = useAuth();
  const canWrite = can("pharmacy.write");
  const { data: suppliers } = useFetch<Supplier[]>("/api/suppliers");
  const { data: stock } = useFetch<StockItem[]>("/api/pharmacy/stock");
  const [nonce, setNonce] = useState(0);
  const { data: purchases, error } = useFetch<Purchase[]>(`/api/purchases?n=${nonce}`);
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<Line[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Receiving against a purchase order: its outstanding lines are filled in.
  const { data: orders } = useFetch<PurchaseOrder[]>(canWrite ? `/api/purchase-orders?n=${nonce}` : null);
  const [poId, setPoId] = useState("");
  function applyOrder(id: string) {
    setPoId(id);
    const o = orders?.find(x => x.po_id === id);
    if (!o) { setRows([]); return; }
    setSupplierId(o.supplier_id);
    setRows(o.items.filter(i => outstanding(i) > 0).map(i => ({ ...line(), poItemId: i.po_item_id, medicineName: i.medicine_name, form: i.form ?? "", strength: i.strength ?? "",
      quantity: String(outstanding(i)), unit: i.unit ?? "", unitCost: i.unit_cost == null ? "" : String(Number(i.unit_cost)) })));
  }
  // Opened from Orders → Receive.
  useEffect(() => {
    if (!fromOrder || !orders) return;
    const tm = setTimeout(() => { applyOrder(fromOrder); onOrderUsed?.(); }, 0);
    return () => clearTimeout(tm);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromOrder, orders]);
  const order = orders?.find(x => x.po_id === poId);
  useEffect(() => { const t = setTimeout(() => setDate(d => d || iso(new Date())), 0); return () => clearTimeout(t); }, []);

  const lines = [...rows, line()];
  const update = (i: number, patch: Partial<Line>) => setRows(rs => (i >= rs.length ? [...rs, { ...line(), ...patch }] : rs.map((r, j) => (j === i ? { ...r, ...patch } : r))));
  const filled = rows.filter(r => r.medicineName.trim() || r.quantity);
  const total = filled.reduce((n, r) => n + (Number(r.quantity) || 0) * (Number(r.unitCost) || 0), 0);
  // Picking a medicine already in stock fills in its form, unit and selling price.
  const known = new Map<string, StockItem>();
  stock?.forEach(s => { if (!known.has(s.medicine_name.toLowerCase())) known.set(s.medicine_name.toLowerCase(), s); });
  function setName(i: number, name: string) {
    const hit = known.get(name.trim().toLowerCase());
    update(i, hit ? { medicineName: hit.medicine_name, form: lines[i].form || hit.form || "", unit: lines[i].unit || hit.unit || "", salePrice: lines[i].salePrice || (hit.sale_price == null ? "" : String(hit.sale_price)) } : { medicineName: name });
  }

  async function save() {
    if (!filled.length) return toast("Add at least one medicine");
    if (filled.some(r => !r.medicineName.trim() || !(Number(r.quantity) > 0))) return toast("Every line needs a medicine and a quantity above 0");
    setBusy(true);
    try {
      const r = await api<{ purchase: Purchase; purchaseOrderStatus: PurchaseOrder["status"] | null }>("/api/purchases", { body: {
        supplierId: supplierId || undefined, purchaseDate: date, supplierReference: reference, notes, purchaseOrderId: poId || undefined,
        items: filled.map(r => ({ ...r, poItemId: r.poItemId || undefined })),
      } });
      toast(`Purchase ${r.purchase.purchase_number} received into stock${r.purchaseOrderStatus ? ` · order ${PO_STATUS[r.purchaseOrderStatus][0].toLowerCase()}` : ""}`);
      setRows([]); setReference(""); setNotes(""); setPoId("");
      setNonce(n => n + 1);
      onReceived();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canWrite && (
        <Card title="Receive a purchase" aside={<Pill tone="gray">Adds to stock at this location</Pill>}>
          <Grid cols={4}>
            <Field label="Against purchase order">
              <Select value={poId} onChange={e => applyOrder(e.target.value)}>
                <option value="">No order</option>
                {orders?.map(o => <option key={o.po_id} value={o.po_id}>{o.po_number} · {o.supplier_name}{o.status === "PARTLY_RECEIVED" ? " (partly received)" : ""}</option>)}
              </Select>
            </Field>
            <Field label="Supplier">
              <Select value={supplierId} disabled={!!poId} onChange={e => setSupplierId(e.target.value)}>
                <option value="">No supplier</option>
                {suppliers?.map(s => <option key={s.supplier_id} value={s.supplier_id}>{s.name}</option>)}
              </Select>
            </Field>
            <TextField label="Date received" type="date" value={date} onChange={setDate} />
            <TextField label="Supplier's invoice / delivery no." value={reference} onChange={setReference} maxLength={100} />
          </Grid>
          <Grid cols={4}><TextField label="Note" value={notes} onChange={setNotes} maxLength={1000} /></Grid>
          {order && <p className="-mt-1 mb-3 text-sm text-ink-2">Receiving against <b className="text-ink">{order.po_number}</b>: the quantities still outstanding are filled in. Change them to what actually arrived, remove lines that did not come, and add any extra line.</p>}
          <datalist id="purchase-medicines">{[...known.values()].map(s => <option key={s.stock_id} value={s.medicine_name} />)}</datalist>
          <div className="mb-2 hidden gap-2 text-xs font-medium text-ink-2 xl:grid xl:grid-cols-[2fr_0.9fr_0.9fr_1.1fr_0.8fr_0.7fr_0.9fr_0.9fr_auto]">
            <span>Medicine</span><span>Form</span><span>Batch</span><span>Expiry</span><span>Quantity</span><span>Unit</span><span>Cost / unit</span><span>Selling price</span><span />
          </div>
          {lines.map((r, i) => (
            <div key={i} className="mb-2 grid grid-cols-2 gap-2 rounded-xl bg-subtle p-2 md:grid-cols-4 xl:grid-cols-[2fr_0.9fr_0.9fr_1.1fr_0.8fr_0.7fr_0.9fr_0.9fr_auto] xl:items-center xl:bg-transparent xl:p-0">
              <Input className="col-span-2 md:col-span-4 xl:col-span-1" placeholder="Pick or type a medicine" aria-label="Medicine" list="purchase-medicines" value={r.medicineName} readOnly={!!r.poItemId} title={r.poItemId ? "Line of the purchase order" : undefined} onChange={e => setName(i, e.target.value)} />
              <Input aria-label="Form" placeholder="Form" value={r.form} onChange={e => update(i, { form: e.target.value })} />
              <Input aria-label="Batch" placeholder="Batch" value={r.batchNo} onChange={e => update(i, { batchNo: e.target.value })} />
              <Input aria-label="Expiry" type="date" value={r.expiryDate} onChange={e => update(i, { expiryDate: e.target.value })} />
              <Input aria-label="Quantity" type="number" min={0} step="0.001" placeholder="Qty" value={r.quantity} onChange={e => update(i, { quantity: e.target.value })} />
              <Input aria-label="Unit" placeholder="Unit" value={r.unit} onChange={e => update(i, { unit: e.target.value })} />
              <Input aria-label="Cost per unit" type="number" min={0} step="0.0001" placeholder="Cost" value={r.unitCost} onChange={e => update(i, { unitCost: e.target.value })} />
              <Input aria-label="Selling price" type="number" min={0} step="0.01" placeholder="Price" value={r.salePrice} onChange={e => update(i, { salePrice: e.target.value })} />
              {i < rows.length ? <Button variant="danger" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>Remove</Button> : <span />}
            </div>
          ))}
          <p className="m-0 mb-3 text-xs text-muted">A line with the same medicine and batch as stock already here is added to that batch; otherwise it becomes a new batch.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={save} disabled={busy || !filled.length}>{busy ? "Saving…" : "Receive into stock"}</Button>
            <span className="text-sm text-ink-2">Total cost <b className="text-ink">{money(total)}</b></span>
          </div>
        </Card>
      )}
      <Card title="Purchase history">
        {error ? <Empty>Could not load: {error}</Empty> : purchases === null ? <Empty>Loading…</Empty> : !purchases.length ? <Empty>No purchases recorded at this location.</Empty> : purchases.map(p => (
          <div key={p.purchase_id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b>{p.purchase_number}</b>{p.po_number && <Pill tone="sky">{p.po_number}</Pill>}
              <span className="text-sm text-muted">{fmtDate(p.purchase_date)} · {p.supplier_name ?? "No supplier"}{p.supplier_reference ? ` · ref. ${p.supplier_reference}` : ""}</span>
              <span className="font-semibold">{money(p.total)}</span>
              <Pill tone="gray">{p.items.length} line{p.items.length === 1 ? "" : "s"}</Pill>
              <span className="ml-auto"><Button onClick={() => setOpenId(openId === p.purchase_id ? null : p.purchase_id)}>{openId === p.purchase_id ? "Hide" : "Details"}</Button></span>
            </div>
            {openId === p.purchase_id && (
              <div className="mt-2 rounded-xl bg-subtle p-3 text-sm">
                {p.items.map(i => (
                  <div key={i.item_id} className="flex justify-between gap-3 py-0.5">
                    <span>{i.medicine_name}{i.form ? ` (${i.form})` : ""} <span className="text-muted">· batch {i.batch_no || "—"} · exp. {fmtDate(i.expiry_date)} · {Number(i.quantity)} {i.unit ?? ""}{i.unit_cost != null ? ` × ${money(i.unit_cost)}` : ""}</span></span>
                    <span>{money(i.amount)}</span>
                  </div>
                ))}
                {(p.notes || p.created_by_name) && <div className="mt-1 text-muted">{p.notes}{p.notes && p.created_by_name ? " · " : ""}{p.created_by_name ? `received by ${p.created_by_name}` : ""}</div>}
              </div>
            )}
          </div>
        ))}
      </Card>
    </>
  );
}

const blankSupplier = { name: "", contactPerson: "", phone: "", email: "", address: "", taxNumber: "", notes: "" };

export function SuppliersView() {
  const toast = useToast();
  const { can } = useAuth();
  const canWrite = can("pharmacy.write");
  const { data, error, reload } = useFetch<Supplier[]>("/api/suppliers?all=1");
  const [f, setF] = useState(blankSupplier);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const set = (k: keyof typeof blankSupplier) => (v: string) => setF(s => ({ ...s, [k]: v }));
  const reset = () => { setF(blankSupplier); setEditing(null); };

  async function save() {
    if (!f.name.trim()) return toast("Supplier name is required");
    try {
      if (editing) await api(`/api/suppliers/${editing.supplier_id}`, { method: "PUT", body: f });
      else await api("/api/suppliers", { body: f });
      toast(editing ? "Supplier updated" : "Supplier added");
      reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  async function setActive(s: Supplier, active: boolean) {
    try {
      await api(`/api/suppliers/${s.supplier_id}`, { method: "PUT", body: { active } });
      toast(active ? "Supplier back in use" : "Supplier no longer used");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      {canWrite && (
        <Card title={editing ? `Edit ${editing.name}` : "Add supplier"}>
          <Grid cols={4}>
            <TextField label="Name*" value={f.name} onChange={set("name")} maxLength={150} />
            <TextField label="Contact person" value={f.contactPerson} onChange={set("contactPerson")} maxLength={120} />
            <TextField label="Phone" value={f.phone} onChange={set("phone")} maxLength={50} />
            <TextField label="Email" type="email" value={f.email} onChange={set("email")} maxLength={200} />
          </Grid>
          <Grid cols={3}>
            <TextField label="Address" value={f.address} onChange={set("address")} maxLength={300} />
            <TextField label="PIB / tax number" value={f.taxNumber} onChange={set("taxNumber")} maxLength={40} />
            <TextField label="Notes" value={f.notes} onChange={set("notes")} maxLength={1000} />
          </Grid>
          <div className="flex gap-2">
            <Button variant="primary" onClick={save}>{editing ? "Update supplier" : "Add supplier"}</Button>
            {editing && <Button onClick={reset}>Cancel</Button>}
          </div>
        </Card>
      )}
      <Card title="Suppliers">
        {error ? <Empty>Could not load: {error}</Empty> : data === null ? <Empty>Loading…</Empty> : !data.length ? <Empty>No suppliers yet.</Empty> : (
          <Table head={canWrite ? ["Supplier", "Contact", "Purchases", "Last purchase", ""] : ["Supplier", "Contact", "Purchases", "Last purchase"]}>
            {data.map(s => (
              <tr key={s.supplier_id} className={s.active ? "" : "opacity-60"}>
                <Td>{s.name}{!s.active && <> <Pill tone="gray">Not used</Pill></>}{s.tax_number ? <span className="block text-xs text-muted">PIB {s.tax_number}</span> : null}</Td>
                <Td>{[s.contact_person, s.phone, s.email].filter(Boolean).join(" · ") || "—"}</Td>
                <Td>{s.purchases ?? 0}</Td>
                <Td>{fmtDate(s.last_purchase ?? null)}</Td>
                {canWrite && (
                  <Td>
                    <span className="flex gap-1.5">
                      <Button onClick={() => { setEditing(s); setF({ name: s.name, contactPerson: s.contact_person ?? "", phone: s.phone ?? "", email: s.email ?? "", address: s.address ?? "", taxNumber: s.tax_number ?? "", notes: s.notes ?? "" }); }}>Edit</Button>
                      {s.active ? <Button variant="danger" onClick={() => setActive(s, false)}>Stop using</Button> : <Button onClick={() => setActive(s, true)}>Use again</Button>}
                    </span>
                  </Td>
                )}
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

export function PharmacyReport() {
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
  const { data: d, error } = useFetch<PharmacyReportData>(valid ? `/api/reports/pharmacy?from=${from}&to=${to}` : null);

  function print() {
    if (!d) return;
    const ok = printReport(`Pharmacy report · ${fmtDate(from)} – ${fmtDate(to)}`, user?.location?.name ?? "", [
      { heading: "Stock now", head: ["", "Value"], rows: [["Medicines / batches", `${d.stock.medicines} / ${d.stock.batches}`], ["Stock value at cost", d.stock.cost_value], ["Stock value at selling price", d.stock.sale_value], ["Low-stock batches", String(d.stock.low)], ["Expired batches (value at cost)", `${d.stock.expired} (${d.stock.expired_value.toFixed(2)})`], ["Expiring within 90 days", String(d.stock.expiring_90)]] },
      { heading: "In the period", head: ["", "Value"], rows: [["Purchases", `${d.purchases.purchases}`], ["Purchased (cost)", d.purchases.total], ["Prescriptions dispensed", String(d.dispensed.prescriptions)], ["Dispensed at selling price", d.dispensed.sale_value], ["Dispensed at cost", d.dispensed.cost_value], ["Margin", d.dispensed.margin]] },
      { heading: "Purchases by supplier", head: ["Supplier", "Purchases", "Total"], rows: d.purchases.bySupplier.map(s => [s.supplier, String(s.purchases), s.total]) },
      { heading: "Most dispensed", head: ["Medicine", "Quantity", "Value"], rows: d.top.map(t => [t.name, `${t.units} ${t.unit ?? ""}`, t.sale_value]) },
      { heading: "In stock, not dispensed in the period", head: ["Medicine", "Quantity", "Value at cost"], rows: d.slow.map(s => [s.name, `${s.quantity} ${s.unit ?? ""}`, s.cost_value]) },
      { heading: "Expired or expiring within 90 days", head: ["Medicine", "Batch", "Expiry", "Quantity"], rows: d.expiring.map(e => [e.name, e.batch_no ?? "", fmtDate(e.expiry_date), `${e.quantity} ${e.unit ?? ""}`]) },
    ]);
    if (!ok) toast("Allow pop-ups for this site to print");
  }

  return (
    <>
      <Card title="Period" aside={<Button onClick={print} disabled={!d}>Print</Button>}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
        </div>
        {!valid && from && to && <p className="m-0 text-sm text-red-600">The period ends before it starts.</p>}
      </Card>
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : !d ? <Card><Empty>Loading…</Empty></Card> : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Stock value" value={money(d.stock.cost_value)} hint={`at cost · ${money(d.stock.sale_value)} at selling price`} />
            <StatCard label="Purchased" value={money(d.purchases.total)} hint={`${d.purchases.purchases} purchase${d.purchases.purchases === 1 ? "" : "s"} in the period`} />
            <StatCard label="Dispensed" value={money(d.dispensed.sale_value)} hint={`${d.dispensed.prescriptions} prescription${d.dispensed.prescriptions === 1 ? "" : "s"} · margin ${money(d.dispensed.margin)}`} />
            <StatCard label="Expiry" value={d.stock.expired + d.stock.expiring_90} hint={`${d.stock.expired} expired · ${d.stock.expiring_90} within 90 days`} />
          </div>
          <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start">
            <Card title="Most dispensed">
              {!d.top.length ? <Empty>Nothing dispensed in this period.</Empty> : (
                <Table head={["Medicine", "Quantity", "Value"]}>{d.top.map(t => <tr key={t.name}><Td>{t.name}</Td><Td>{t.units} {t.unit ?? ""}</Td><Td>{money(t.sale_value)}</Td></tr>)}</Table>
              )}
            </Card>
            <Card title="Not dispensed in the period">
              {!d.slow.length ? <Empty>Every medicine in stock was dispensed.</Empty> : (
                <Table head={["Medicine", "In stock", "Value at cost"]}>{d.slow.map(s => <tr key={s.name}><Td>{s.name}</Td><Td>{s.quantity} {s.unit ?? ""}</Td><Td>{money(s.cost_value)}</Td></tr>)}</Table>
              )}
            </Card>
            <Card title="Purchases by supplier">
              {!d.purchases.bySupplier.length ? <Empty>No purchases in this period.</Empty> : (
                <Table head={["Supplier", "Purchases", "Total"]}>{d.purchases.bySupplier.map(s => <tr key={s.supplier}><Td>{s.supplier}</Td><Td>{s.purchases}</Td><Td>{money(s.total)}</Td></tr>)}</Table>
              )}
            </Card>
            <Card title="Expired or expiring within 90 days">
              {!d.expiring.length ? <Empty>Nothing expires within 90 days.</Empty> : (
                <Table head={["Medicine", "Batch", "Expiry", "Qty"]}>
                  {d.expiring.map(e => <tr key={e.stock_id}><Td>{e.name}</Td><Td>{e.batch_no || "—"}</Td><Td>{fmtDate(e.expiry_date)} <Pill tone={e.expired ? "red" : "amber"}>{e.expired ? "Expired" : "Soon"}</Pill></Td><Td>{e.quantity} {e.unit ?? ""}</Td></tr>)}
                </Table>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}

const orderLine = () => ({ medicineName: "", form: "", strength: "", quantity: "", unit: "", unitCost: "" });
type OrderLine = ReturnType<typeof orderLine>;

/** Prints a purchase order to send to the supplier. */
function printOrder(o: PurchaseOrder, clinic: string) {
  const supplier = [o.supplier_name, o.supplier_address, o.supplier_tax_number && `PIB ${o.supplier_tax_number}`, o.supplier_email, o.supplier_phone].filter(Boolean).join(" · ");
  return printReport(`Purchase order ${o.po_number}`, `${clinic} · ordered ${fmtDate(o.order_date)}${o.expected_date ? ` · expected ${fmtDate(o.expected_date)}` : ""} · To: ${supplier}`, [
    { head: ["Medicine", "Form", "Strength", "Quantity", "Unit", "Cost / unit", "Amount"],
      rows: o.items.map(i => [i.medicine_name, i.form ?? "", i.strength ?? "", Number(i.quantity), i.unit ?? "", i.unit_cost == null ? "" : Number(i.unit_cost), Number(i.quantity) * Number(i.unit_cost ?? 0)]),
      foot: ["Total", "", "", "", "", "", Number(o.total)] },
    ...(o.notes ? [{ heading: "Notes", head: [""], rows: [[o.notes]] }] : []),
  ]);
}

/** Purchase orders: order from a supplier (optionally starting from the low-stock list), print it, then receive against it. */
export function PurchaseOrdersView({ onReceive }: { onReceive: (poId: string) => void }) {
  const toast = useToast();
  const { can, user } = useAuth();
  const canWrite = can("pharmacy.write");
  const [all, setAll] = useState(false);
  const { data: orders, error, reload } = useFetch<PurchaseOrder[]>(`/api/purchase-orders${all ? "?status=ALL" : ""}`);
  const { data: suppliers } = useFetch<Supplier[]>(canWrite ? "/api/suppliers" : null);
  const { data: stock } = useFetch<StockItem[]>(canWrite ? "/api/pharmacy/stock" : null);
  const [f, setF] = useState({ supplierId: "", orderDate: "", expectedDate: "", notes: "" });
  const [rows, setRows] = useState<OrderLine[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const tm = setTimeout(() => setF(s => (s.orderDate ? s : { ...s, orderDate: iso(new Date()) })), 0); return () => clearTimeout(tm); }, []);

  const lines = [...rows, orderLine()];
  const update = (i: number, patch: Partial<OrderLine>) => setRows(rs => (i >= rs.length ? [...rs, { ...orderLine(), ...patch }] : rs.map((r, j) => (j === i ? { ...r, ...patch } : r))));
  const filled = rows.filter(r => r.medicineName.trim() || r.quantity);
  const total = filled.reduce((n, r) => n + (Number(r.quantity) || 0) * (Number(r.unitCost) || 0), 0);
  const known = new Map<string, StockItem>();
  stock?.forEach(s => { if (!known.has(s.medicine_name.toLowerCase())) known.set(s.medicine_name.toLowerCase(), s); });

  /** Adds every low-stock medicine, ordering enough to reach twice its reorder level. */
  function addLowStock() {
    const totals = new Map<string, { s: StockItem; qty: number }>();
    stock?.forEach(s => { const k = s.medicine_name.toLowerCase(); const t = totals.get(k); totals.set(k, { s: t?.s ?? s, qty: (t?.qty ?? 0) + (s.expired ? 0 : Number(s.quantity)) }); });
    const have = new Set(rows.map(r => r.medicineName.trim().toLowerCase()));
    const add = [...totals.values()].filter(({ s, qty }) => Number(s.reorder_level) > 0 && qty <= Number(s.reorder_level) && !have.has(s.medicine_name.toLowerCase()))
      .map(({ s, qty }) => ({ ...orderLine(), medicineName: s.medicine_name, form: s.form ?? "", strength: s.strength ?? "", unit: s.unit ?? "",
        quantity: String(Math.max(1, Math.ceil(Number(s.reorder_level) * 2 - qty))), unitCost: s.purchase_price == null ? "" : String(Number(s.purchase_price)) }));
    if (!add.length) return toast("No low-stock medicines to add");
    setRows(rs => [...rs, ...add]);
    toast(`${add.length} low-stock medicine${add.length === 1 ? "" : "s"} added`);
  }

  async function save() {
    if (!f.supplierId) return toast("Choose the supplier");
    if (!filled.length) return toast("Add at least one medicine");
    if (filled.some(r => !r.medicineName.trim() || !(Number(r.quantity) > 0))) return toast("Every line needs a medicine and a quantity above 0");
    setBusy(true);
    try {
      const o = await api<PurchaseOrder>("/api/purchase-orders", { body: { ...f, expectedDate: f.expectedDate || undefined, items: filled } });
      toast(`Purchase order ${o.po_number} saved`);
      setRows([]); setF(s => ({ ...s, supplierId: "", expectedDate: "", notes: "" }));
      setOpenId(o.po_id);
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally { setBusy(false); }
  }

  async function end(o: PurchaseOrder, action: "close" | "cancel") {
    const reason = window.prompt(action === "close" ? `Close ${o.po_number}: why will the rest not be received?` : `Cancel ${o.po_number}: why?`);
    if (!reason?.trim()) return;
    try {
      await api(`/api/purchase-orders/${o.po_id}/${action}`, { body: { reason } });
      toast(action === "close" ? `${o.po_number} closed` : `${o.po_number} cancelled`);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      {canWrite && (
        <Card title="New purchase order" aside={<Button onClick={addLowStock}>Add low-stock medicines</Button>}>
          <Grid cols={4}>
            <Field label="Supplier*">
              <Select value={f.supplierId} onChange={e => setF(s => ({ ...s, supplierId: e.target.value }))}>
                <option value="">Choose…</option>
                {suppliers?.map(s => <option key={s.supplier_id} value={s.supplier_id}>{s.name}</option>)}
              </Select>
            </Field>
            <TextField label="Order date" type="date" value={f.orderDate} onChange={v => setF(s => ({ ...s, orderDate: v }))} />
            <TextField label="Expected delivery" type="date" value={f.expectedDate} onChange={v => setF(s => ({ ...s, expectedDate: v }))} />
            <TextField label="Note" value={f.notes} onChange={v => setF(s => ({ ...s, notes: v }))} maxLength={1000} />
          </Grid>
          <datalist id="order-medicines">{[...known.values()].map(s => <option key={s.stock_id} value={s.medicine_name} />)}</datalist>
          <div className="mb-2 hidden gap-2 text-xs font-medium text-ink-2 xl:grid xl:grid-cols-[2fr_1fr_1fr_0.8fr_0.8fr_0.9fr_auto]">
            <span>Medicine</span><span>Form</span><span>Strength</span><span>Quantity</span><span>Unit</span><span>Cost / unit</span><span />
          </div>
          {lines.map((r, i) => (
            <div key={i} className="mb-2 grid grid-cols-2 gap-2 rounded-xl bg-subtle p-2 md:grid-cols-3 xl:grid-cols-[2fr_1fr_1fr_0.8fr_0.8fr_0.9fr_auto] xl:items-center xl:bg-transparent xl:p-0">
              <Input className="col-span-2 md:col-span-3 xl:col-span-1" placeholder="Pick or type a medicine" aria-label="Medicine" list="order-medicines" value={r.medicineName}
                onChange={e => { const hit = known.get(e.target.value.trim().toLowerCase()); update(i, hit ? { medicineName: hit.medicine_name, form: r.form || hit.form || "", strength: r.strength || hit.strength || "", unit: r.unit || hit.unit || "", unitCost: r.unitCost || (hit.purchase_price == null ? "" : String(Number(hit.purchase_price))) } : { medicineName: e.target.value }); }} />
              <Input aria-label="Form" placeholder="Form" value={r.form} onChange={e => update(i, { form: e.target.value })} />
              <Input aria-label="Strength" placeholder="Strength" value={r.strength} onChange={e => update(i, { strength: e.target.value })} />
              <Input aria-label="Quantity" type="number" min={0} step="0.001" placeholder="Qty" value={r.quantity} onChange={e => update(i, { quantity: e.target.value })} />
              <Input aria-label="Unit" placeholder="Unit" value={r.unit} onChange={e => update(i, { unit: e.target.value })} />
              <Input aria-label="Cost per unit" type="number" min={0} step="0.0001" placeholder="Cost" value={r.unitCost} onChange={e => update(i, { unitCost: e.target.value })} />
              {i < rows.length ? <Button variant="danger" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>Remove</Button> : <span />}
            </div>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={save} disabled={busy || !filled.length}>{busy ? "Saving…" : "Save purchase order"}</Button>
            <span className="text-sm text-ink-2">Estimated total <b className="text-ink">{money(total)}</b></span>
          </div>
        </Card>
      )}
      <Card title="Purchase orders" aside={
        <span className="flex gap-2" role="group" aria-label="Show">
          {([[false, "Open"], [true, "All"]] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={all === v} onClick={() => setAll(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${all === v ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </span>}>
        {error ? <Empty>Could not load: {error}</Empty> : orders === null ? <Empty>Loading…</Empty> : !orders.length ? <Empty>{all ? "No purchase orders at this location." : "No open purchase orders."}</Empty> : orders.map(o => {
          const received = o.items.filter(i => outstanding(i) <= 0).length;
          const open = o.status === "ORDERED" || o.status === "PARTLY_RECEIVED";
          return (
            <div key={o.po_id} className="border-b border-line py-3 last:border-0">
              <div className="flex flex-wrap items-center gap-2">
                <b>{o.po_number}</b>
                <Pill tone={PO_STATUS[o.status][1]}>{PO_STATUS[o.status][0]}</Pill>
                <span className="text-sm text-muted">{fmtDate(o.order_date)} · {o.supplier_name}{o.expected_date ? ` · expected ${fmtDate(o.expected_date)}` : ""}</span>
                <span className="font-semibold">{money(o.total)}</span>
                <span className="text-sm text-ink-2">{received} of {o.items.length} line{o.items.length === 1 ? "" : "s"} received</span>
                <span className="ml-auto flex flex-wrap gap-1.5">
                  {canWrite && open && <Button variant="primary" onClick={() => onReceive(o.po_id)}>Receive</Button>}
                  <Button onClick={() => { if (!printOrder(o, user?.location?.name ?? "")) toast("Allow pop-ups to print"); }}>Print</Button>
                  <Button onClick={() => setOpenId(openId === o.po_id ? null : o.po_id)}>{openId === o.po_id ? "Hide" : "Details"}</Button>
                  {canWrite && o.status === "PARTLY_RECEIVED" && <Button onClick={() => end(o, "close")}>Close</Button>}
                  {canWrite && o.status === "ORDERED" && <Button variant="danger" onClick={() => end(o, "cancel")}>Cancel</Button>}
                </span>
              </div>
              {openId === o.po_id && (
                <div className="mt-2 rounded-xl bg-subtle p-3 text-sm">
                  {o.items.map(i => (
                    <div key={i.po_item_id} className="flex flex-wrap justify-between gap-3 py-0.5">
                      <span>{i.medicine_name}{i.form ? ` (${i.form})` : ""}{i.strength ? ` ${i.strength}` : ""} <span className="text-muted">· ordered {Number(i.quantity)} {i.unit ?? ""}{i.unit_cost != null ? ` × ${money(i.unit_cost)}` : ""}</span></span>
                      <span>{outstanding(i) > 0 ? <span className="text-warn">{Number(i.received_quantity)} received · {outstanding(i)} outstanding</span> : <span className="text-good">received</span>}</span>
                    </div>
                  ))}
                  <div className="mt-1 text-muted">
                    {[o.created_by_name && `ordered by ${o.created_by_name}`, o.deliveries.length ? `deliveries: ${o.deliveries.map(d => d.purchase_number).join(", ")}` : null, o.notes,
                      o.end_reason && `${o.status === "CLOSED" ? "closed" : "cancelled"}${o.ended_by_name ? ` by ${o.ended_by_name}` : ""}: ${o.end_reason}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </>
  );
}
