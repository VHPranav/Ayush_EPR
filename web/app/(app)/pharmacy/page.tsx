"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { DispensedLogLine, Medicine, StockAdjustment, StockItem } from "@/lib/types";
import { FORMS } from "@/lib/prescription-text";
import { Button, Card, Empty, Field, Grid, Input, PageHead, Pill, RowMenu, Select, Table, TextField, Td } from "@/components/ui";
import { askReason } from "@/components/confirm-dialog";
import { PharmacyReport, PurchaseOrdersView, PurchasesView, SuppliersView } from "@/components/pharmacy-extras";

/** Adjustment reasons: which way each one moves stock. BATCH_EDIT is recorded when a batch is edited. */
const REASONS = {
  EXPIRED: { label: "Expired — write-off", dir: "out" }, DAMAGED: { label: "Damaged — write-off", dir: "out" },
  LOST: { label: "Lost / missing", dir: "out" }, RETURNED_TO_SUPPLIER: { label: "Returned to supplier", dir: "out" },
  FOUND: { label: "Found in count", dir: "in" }, PATIENT_RETURN: { label: "Returned by patient", dir: "in" },
  COUNT_CORRECTION: { label: "Stock count correction", dir: "either" }, OTHER: { label: "Other", dir: "either" },
  BATCH_EDIT: { label: "Batch edited", dir: "either" },
} as const;
type Reason = keyof typeof REASONS;
const CHOOSABLE = (Object.keys(REASONS) as Reason[]).filter(r => r !== "BATCH_EDIT");
const blankAdj = { reason: "" as Reason | "", direction: "out" as "out" | "in", quantity: "", note: "" };

const blank = { medicineId: "", medicineName: "", form: "", strength: "", batchNo: "", expiryDate: "", quantity: "", unit: "", reorderLevel: "", supplier: "", location: "", salePrice: "" };

export default function PharmacyPage() {
  const toast = useToast();
  const { can } = useAuth();
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "low" | "expiring">("all");
  const [tab, setTab] = useState<"stock" | "dispensed" | "adjustments" | "orders" | "purchases" | "suppliers" | "report">("stock");
  // An order chosen with Orders → Receive, filled into the Purchases form.
  const [receiveOrder, setReceiveOrder] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<StockItem | null>(null);
  const [adj, setAdj] = useState(blankAdj);
  // Wall-clock time can't be read during prerender, so "now" is set once mounted.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const t = setTimeout(() => setNow(Date.now()), 0); return () => clearTimeout(t); }, []);
  const daysLeft = (iso: string | null) => {
    const m = iso && now !== null && /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m && now !== null ? Math.ceil((new Date(+m[1], +m[2] - 1, +m[3]).getTime() - now) / 86_400_000) : Infinity;
  };
  const { data: stock, error, reload } = useFetch<StockItem[]>("/api/pharmacy/stock");
  // A typed name no longer belongs to the medicine chosen from the list.
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v, ...(k === "medicineName" ? { medicineId: "" } : {}) }));
  const { data: medicines } = useFetch<Medicine[]>(can("pharmacy.write") ? "/api/medicines" : null);
  // Choosing a medicine from the list fills its name, formulation, strength and unit and links the batch to it.
  function pickMedicine(id: string) {
    const m = medicines?.find(x => x.medicine_id === id);
    if (!m) return setF(s => ({ ...s, medicineId: "" }));
    setF(s => ({ ...s, medicineId: m.medicine_id, medicineName: m.name, form: m.form ? FORMS.find(x => x.key === m.form)?.short ?? m.form : s.form, strength: m.strength ?? s.strength, unit: m.unit ?? s.unit }));
  }

  async function save() {
    if (!f.medicineName.trim()) return toast("Medicine name is required");
    if ([f.quantity, f.reorderLevel].some(v => v !== "" && Number(v) < 0)) return toast("Quantity and reorder level cannot be negative");
    try {
      if (editing) await api(`/api/pharmacy/stock/${editing}`, { method: "PUT", body: f });
      else await api("/api/pharmacy/stock", { body: f });
      setF(blank);
      setEditing(null);
      setShowForm(false);
      toast(editing ? "Stock updated" : "Stock saved centrally");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  function startEdit(x: StockItem) {
    setEditing(x.stock_id);
    setShowForm(true);
    setF({
      medicineId: x.medicine_id ?? "", medicineName: x.medicine_name, form: x.form ?? "", strength: x.strength ?? "", batchNo: x.batch_no ?? "", expiryDate: x.expiry_date ?? "",
      quantity: String(x.quantity), unit: x.unit ?? "", reorderLevel: String(x.reorder_level), supplier: x.supplier ?? "", location: x.location ?? "",
      salePrice: x.sale_price == null ? "" : String(x.sale_price),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startAdjust(x: StockItem) {
    setAdjusting(x);
    setAdj(blankAdj);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveAdjust() {
    if (!adjusting) return;
    if (!adj.reason) return toast("Choose a reason");
    const qty = Number(adj.quantity);
    if (!adj.quantity.trim() || !Number.isFinite(qty) || qty <= 0) return toast("Enter a positive quantity");
    const dir = REASONS[adj.reason].dir === "either" ? adj.direction : REASONS[adj.reason].dir;
    try {
      await api(`/api/pharmacy/stock/${adjusting.stock_id}/adjust`, { body: { change: dir === "out" ? -qty : qty, reason: adj.reason, note: adj.note } });
      toast(dir === "out" ? `${qty} removed from ${adjusting.medicine_name}` : `${qty} added to ${adjusting.medicine_name}`);
      setAdjusting(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function remove(x: StockItem) {
    const what = `${x.medicine_name}${x.batch_no ? ` (batch ${x.batch_no})` : ""}`;
    // A stock line that disappears is a stock question later; the reason goes into the audit log (U-11).
    const reason = await askReason(`Remove ${what} from stock? ${x.quantity} ${x.unit || ""} will no longer be counted. To correct the quantity, use Adjust instead.`,
      { title: "Remove stock line", confirmLabel: "Remove", reasonLabel: "Why is it removed?", minLength: 3 });
    if (reason === null) return;
    try {
      await api(`/api/pharmacy/stock/${x.stock_id}`, { method: "DELETE", body: { reason } });
      toast(`${what} removed`, { action: { label: "Undo", run: async () => {
        try { await api(`/api/pharmacy/stock/${x.stock_id}/restore`, { method: "POST" }); toast(`${what} is back`); reload(); } catch (e) { toast(errMsg(e)); }
      } } });
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const shown = (stock ?? []).filter(x => {
    const text = `${x.medicine_name} ${x.batch_no ?? ""}`.toLowerCase();
    if (q.trim() && !text.includes(q.trim().toLowerCase())) return false;
    if (filter === "low") return !!x.low_stock;
    if (filter === "expiring") return daysLeft(x.expiry_date) <= 30;
    return true;
  });

  return (
    <>
      <PageHead
        title="Pharmacy Stock"
        subtitle={can("pharmacy.write") ? "Search, edit and remove stock. Low-stock and expiring items are flagged." : "Central stock database (read-only for your role)."}
        actions={tab === "stock" && can("pharmacy.write") && !showForm && !editing ? <Button variant="primary" onClick={() => setShowForm(true)}>+ Add stock</Button> : undefined}
      />
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="View">
        {([["stock", "Stock"], ["dispensed", "Dispensed"], ["adjustments", "Adjustments"], ["orders", "Orders"], ["purchases", "Purchases"], ["suppliers", "Suppliers"], ["report", "Report"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
        ))}
      </div>
      {tab === "orders" && <PurchaseOrdersView onReceive={id => { setReceiveOrder(id); setTab("purchases"); }} />}
      {tab === "purchases" && <PurchasesView onReceived={reload} fromOrder={receiveOrder} onOrderUsed={() => setReceiveOrder(null)} />}
      {tab === "suppliers" && <SuppliersView />}
      {tab === "adjustments" && <AdjustmentsView />}
      {tab === "dispensed" && <DispensedView />}
      {tab === "report" && <PharmacyReport />}
      {tab === "stock" && <>
      {can("pharmacy.write") && (showForm || editing) && (
      <Card title={editing ? "Edit stock item" : "Add stock"}>
        <div className="max-w-xl">
          <Field label="From the medicine list">
            <Select aria-label="Medicine from the list" value={f.medicineId} onChange={e => pickMedicine(e.target.value)}>
              <option value="">{medicines?.length ? "Choose, or type the details below" : "No medicines in the list yet"}</option>
              {(medicines ?? []).map(m => <option key={m.medicine_id} value={m.medicine_id}>{[m.name, m.form ? FORMS.find(x => x.key === m.form)?.short : null, m.strength].filter(Boolean).join(" · ")}</option>)}
            </Select>
          </Field>
        </div>
        {f.medicineId && medicines?.find(m => m.medicine_id === f.medicineId)?.ingredients && (
          <p className="-mt-1 mb-3 text-sm text-muted">Ingredients: {medicines.find(m => m.medicine_id === f.medicineId)!.ingredients}</p>
        )}
        <Grid cols={4}>
          <TextField label="Medicine name*" value={f.medicineName} onChange={set("medicineName")} />
          <TextField label="Form" value={f.form} onChange={set("form")} />
          <TextField label="Strength" value={f.strength} onChange={set("strength")} />
          <TextField label="Batch" value={f.batchNo} onChange={set("batchNo")} />
        </Grid>
        <Grid cols={4}>
          <TextField label="Expiry" type="date" value={f.expiryDate} onChange={set("expiryDate")} />
          <TextField label="Quantity" type="number" step="0.001" value={f.quantity} onChange={set("quantity")} />
          <TextField label="Unit" value={f.unit} onChange={set("unit")} />
          <TextField label="Reorder level" type="number" step="0.001" value={f.reorderLevel} onChange={set("reorderLevel")} />
        </Grid>
        <Grid cols={3}>
          <TextField label="Supplier" value={f.supplier} onChange={set("supplier")} />
          <TextField label="Storage place (shelf)" value={f.location} onChange={set("location")} />
          <TextField label="Selling price per unit" type="number" min={0} step="0.01" value={f.salePrice} onChange={set("salePrice")} />
        </Grid>
        <div className="flex gap-2">
          <Button variant="primary" onClick={save}>{editing ? "Update stock" : "Save stock"}</Button>
          {editing && <Button onClick={() => { setEditing(null); setF(blank); setShowForm(false); }}>Cancel</Button>}
        </div>
      </Card>
      )}
      {can("pharmacy.write") && adjusting && (
      <Card title={`Adjust stock — ${adjusting.medicine_name}${adjusting.batch_no ? ` · batch ${adjusting.batch_no}` : ""}`} aside={<Pill tone="gray">{adjusting.quantity} {adjusting.unit || "units"} now</Pill>}>
        <Grid cols={4}>
          <Field label="Reason*">
            <Select value={adj.reason} onChange={e => setAdj(s => ({ ...s, reason: e.target.value as Reason }))}>
              <option value="">Select…</option>
              {CHOOSABLE.map(r => <option key={r} value={r}>{REASONS[r].label}</option>)}
            </Select>
          </Field>
          {adj.reason && REASONS[adj.reason].dir === "either"
            ? <Field label="Add or remove"><Select value={adj.direction} onChange={e => setAdj(s => ({ ...s, direction: e.target.value as "out" | "in" }))}><option value="out">Remove from stock</option><option value="in">Add to stock</option></Select></Field>
            : <TextField label="Add or remove" value={!adj.reason ? "" : REASONS[adj.reason].dir === "out" ? "Remove from stock" : "Add to stock"} onChange={() => {}} readOnly />}
          <TextField label={`Quantity${adjusting.unit ? ` (${adjusting.unit})` : ""}*`} type="number" min={0} step="0.001" value={adj.quantity} onChange={v => setAdj(s => ({ ...s, quantity: v }))} />
          <TextField label={adj.reason === "OTHER" || adj.reason === "COUNT_CORRECTION" ? "Note*" : "Note"} value={adj.note} onChange={v => setAdj(s => ({ ...s, note: v }))} placeholder="e.g. Jar broken on the shelf" />
        </Grid>
        <div className="flex gap-2">
          <Button variant="primary" onClick={saveAdjust}>Save adjustment</Button>
          <Button onClick={() => setAdjusting(null)}>Cancel</Button>
        </div>
      </Card>
      )}
      <Card
        title="Current stock"
        aside={<input value={q} onChange={e => setQ(e.target.value)} placeholder="Search medicine or batch" aria-label="Search stock" className="w-full max-w-[260px] rounded-xl border border-line-strong bg-white px-3.5 py-2 text-sm placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring" />}
      >
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter">
          {([["all", "All"], ["low", "Low stock"], ["expiring", "Expiring / expired"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${filter === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
        {error ? <Empty>Could not load stock: {error}</Empty> : stock === null ? <Empty>Loading…</Empty> : shown.length ? (
          <Table head={can("pharmacy.write") ? ["Medicine", "Form", "Batch", "Expiry", "Qty", "Unit", "Reorder", ""] : ["Medicine", "Form", "Batch", "Expiry", "Qty", "Unit", "Reorder"]}>
            {shown.map(x => (
              <tr key={x.stock_id}>
                <Td><span title={x.medicine_ingredients ? `Ingredients: ${x.medicine_ingredients}` : undefined}>{x.medicine_name}</span>{x.medicine_ingredients && <span className="block max-w-xs truncate text-xs text-muted">{x.medicine_ingredients}</span>}</Td><Td>{x.form || "—"}</Td><Td>{x.batch_no || "—"}</Td><Td>{fmtDate(x.expiry_date)}{daysLeft(x.expiry_date) <= 30 && <span className="ml-2"><Pill tone="red">{daysLeft(x.expiry_date) < 0 ? "Expired" : `${daysLeft(x.expiry_date)}d left`}</Pill></span>}</Td>
                <Td>{x.quantity}{x.low_stock && <span className="ml-2"><Pill tone="amber">Low</Pill></span>}</Td><Td>{x.unit || "—"}</Td><Td>{x.reorder_level}</Td>
                {can("pharmacy.write") && <Td><span className="flex gap-1.5"><Button onClick={() => startEdit(x)}>Edit</Button><Button onClick={() => startAdjust(x)}>Adjust</Button><RowMenu label={`More actions for ${x.medicine_name}`} items={[{ label: "Remove…", onClick: () => remove(x), danger: true }]} /></span></Td>}
              </tr>
            ))}
          </Table>
        ) : <Empty>{stock.length ? "No stock matches your search or filter." : "No stock recorded."}</Empty>}
      </Card>
      </>}
    </>
  );
}

const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;

/** Every medicine line dispensed from this location's stock: date range, search, and batch trace (who got a batch). */
function DispensedView() {
  const toast = useToast();
  const router = useRouter();
  const { open } = usePatient();
  const { can } = useAuth();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [batch, setBatch] = useState("");
  const [term, setTerm] = useState({ q: "", batch: "" });
  useEffect(() => { const t = setTimeout(() => setTerm({ q: q.trim(), batch: batch.trim() }), 300); return () => clearTimeout(t); }, [q, batch]);
  const qs = `from=${from}&to=${to}&q=${encodeURIComponent(term.q)}&batch=${encodeURIComponent(term.batch)}`;
  const { data, error } = useFetch<DispensedLogLine[]>(`/api/pharmacy/dispensed?${qs}`);
  const patients = new Set((data ?? []).map(d => d.patient_id)).size;
  const total = (data ?? []).reduce((n, d) => n + Number(d.quantity), 0);
  const units = new Set((data ?? []).map(d => d.unit ?? "")).size === 1 ? (data?.[0]?.unit ?? "") : null;

  function exportCsv() {
    if (!data?.length) return;
    const head = ["Dispensed", "Patient", "Patient number", "Prescription", "Medicine", "Form", "Strength", "Batch", "Expiry", "Quantity", "Unit", "Prescribed as", "Dispensed by"];
    const body = data.map(d => [d.dispensed_at, d.patient_name, d.uhid ?? "", d.prescription_no, d.medicine_name, d.form ?? "", d.strength ?? "", d.batch_no ?? "", d.expiry_date ?? "", Number(d.quantity), d.unit ?? "", d.prescribed_name, d.dispensed_by_name ?? ""]);
    const url = URL.createObjectURL(new Blob(["\uFEFF" + [head, ...body].map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `dispensed-${term.batch ? `batch-${term.batch}-` : ""}${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    toast(`Exported ${data.length} line${data.length === 1 ? "" : "s"}`);
  }
  async function openPatient(id: string) {
    try { await open(id); router.push("/prescription"); } catch (e) { toast(errMsg(e)); }
  }

  return (
    <Card title="Dispensed medicines" aside={<Button onClick={exportCsv} disabled={!data?.length}>Export CSV</Button>}>
      <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Patient, number, medicine or prescription" aria-label="Search dispensed" />
        <Input value={batch} onChange={e => setBatch(e.target.value)} placeholder="Batch number (who received it)" aria-label="Batch number" />
        <label className="flex items-center gap-2 text-sm text-ink-2">From <Input type="date" aria-label="From date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm text-ink-2">To <Input type="date" aria-label="To date" value={to} onChange={e => setTo(e.target.value)} /></label>
      </div>
      {data && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>{data.length}{data.length >= 2000 ? "+ (latest 2000)" : ""} line{data.length === 1 ? "" : "s"} · {patients} patient{patients === 1 ? "" : "s"}{units !== null && data.length ? ` · ${Number(total.toFixed(3))} ${units}` : ""}</span>
          {term.batch && <Pill tone="amber">{`Batch ${term.batch}: ${patients} patient${patients === 1 ? "" : "s"} received it`}</Pill>}
          {(q || batch || from || to) && <Button onClick={() => { setQ(""); setBatch(""); setFrom(""); setTo(""); }}>Clear filters</Button>}
        </div>
      )}
      {error ? <Empty>Could not load the dispensing log: {error}</Empty> : data === null ? <Empty>Loading…</Empty> : data.length ? (
        <Table head={["Dispensed", "Patient", "Prescription", "Medicine", "Batch", "Expiry", "Qty", "By"]}>
          {data.map(d => (
            <tr key={d.id}>
              <Td>{fmtDateTime(d.dispensed_at)}</Td>
              <Td>
                <button type="button" disabled={!can("patients.view")} onClick={() => openPatient(d.patient_id)} className="text-left font-semibold text-brand hover:underline disabled:text-ink disabled:no-underline">{d.patient_name}</button>
                {d.uhid && <div className="text-xs text-muted">{d.uhid}</div>}
              </Td>
              <Td>{d.prescription_no}</Td>
              <Td>{[d.medicine_name, d.strength].filter(Boolean).join(" ")}{d.form ? <div className="text-xs text-muted">{d.form}</div> : null}</Td>
              <Td>{d.batch_no ? <button type="button" onClick={() => setBatch(d.batch_no!)} className="text-brand hover:underline" title="Show everyone who received this batch">{d.batch_no}</button> : "—"}</Td>
              <Td>{d.expiry_date ? fmtDate(d.expiry_date) : "—"}</Td>
              <Td>{Number(d.quantity)} {d.unit ?? ""}</Td>
              <Td>{d.dispensed_by_name ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>{q || batch || from || to ? "Nothing dispensed matches." : "Nothing dispensed from this location yet."}</Empty>}
    </Card>
  );
}

/** Every stock adjustment at this location, newest first: write-offs, corrections and batch edits. */
function AdjustmentsView() {
  const { data, error } = useFetch<StockAdjustment[]>("/api/pharmacy/adjustments");
  return (
    <Card title="Stock adjustments" aside={<span className="text-sm text-muted">Write-offs, corrections and batch edits · latest 500</span>}>
      {error ? <Empty>Could not load adjustments: {error}</Empty> : data === null ? <Empty>Loading…</Empty> : data.length ? (
        <Table head={["When", "Medicine", "Batch", "Reason", "Change", "Before → after", "Note", "By"]}>
          {data.map(a => (
            <tr key={a.adjustment_id}>
              <Td>{fmtDateTime(a.created_at)}</Td><Td>{a.medicine_name}{a.form ? ` · ${a.form}` : ""}</Td><Td>{a.batch_no || "—"}</Td>
              <Td>{REASONS[a.reason as Reason]?.label ?? a.reason}</Td>
              <Td><Pill tone={Number(a.change) < 0 ? "red" : "green"}>{Number(a.change) > 0 ? "+" : ""}{Number(a.change)} {a.unit ?? ""}</Pill></Td>
              <Td>{Number(a.quantity_before)} → {Number(a.quantity_after)}</Td><Td>{a.note || "—"}</Td><Td>{a.created_by_name ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No stock adjustments recorded yet.</Empty>}
    </Card>
  );
}
