"use client";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { errMsg, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { useRouter } from "next/navigation";
import type { RxMedicine, StockItem } from "@/lib/types";
import { suggestedQuantity } from "@/lib/prescription-text";
import { useNow } from "@/lib/queue";
import { RxAgePill } from "@/components/rx-age";
import { Button, Card, Empty, Field, Input, Pill, Select } from "@/components/ui";

interface QueueItem {
  prescription_id: string; prescription_no: string; prescribed_at: string; notes: string | null;
  patient_id: string; name: string; uhid: string; allergies: string[]; medicines: RxMedicine[];
  prescriber_user: string | null; prescriber_name: string | null;
  /** The pharmacist's review: VALIDATED may be dispensed; QUERIED waits for the prescriber. */
  review_status: "VALIDATED" | "QUERIED" | null; review_note: string | null; reviewed_at: string | null; reviewed_by_name: string | null;
}

/** What the pharmacist confirms before validating a prescription. */
const CHECKS = [
  "Right patient, and allergies checked against every medicine",
  "Doses, frequency and duration are appropriate",
  "No interactions or duplicate medicines",
  "The prescription is complete and signed by the prescriber",
];

/** Total quantity on hand for a medicine name across batches (null when the name is not in stock at all). */
function onHand(stock: StockItem[] | null, name: string) {
  if (!stock) return undefined;
  const rows = stock.filter(s => !s.expired && s.medicine_name.trim().toLowerCase() === name.trim().toLowerCase());
  return rows.length ? rows.reduce((n, r) => n + Number(r.quantity), 0) : null;
}

/** The batch choice for a formula mixed for this patient, which is not kept in the pharmacy stock. */
const MIXED = "MIXED";
/** A formula written in parts or numbers: "3(1) + 27P(3) + 33", "SD + RA(2)", "27P". */
const isFormula = (name: string) => /\+/.test(name) || /^\d+\s*[a-z]?\s*(\(\d+\))?$/i.test(name.trim());

/**
 * Prescriptions waiting to be dispensed: the whole clinic's (the Dispensing page), or only one patient's when
 * `patientId` is given (the Dispensing tab of the patient).
 */
export function DispensingQueue({ patientId, onSaved }: { patientId?: string; onSaved?: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const { open } = usePatient();
  const { data: waiting, error, reload } = useFetch<QueueItem[]>(`/api/pharmacy/queue${patientId ? `?patientId=${encodeURIComponent(patientId)}` : ""}`);
  const all = waiting && (patientId ? waiting.filter(x => x.patient_id === patientId) : waiting);
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const queue = all && (term ? all.filter(x => [x.name, x.uhid, x.prescription_no].some(v => v?.toLowerCase().includes(term))) : all);
  const { data: stock, reload: reloadStock } = useFetch<StockItem[]>("/api/pharmacy/stock");
  const now = useNow(60_000);
  // T-12: another waiting prescription for the same patient written within 2 hours may be a duplicate.
  const nearby = (x: QueueItem) => (all ?? []).filter(o => o.prescription_id !== x.prescription_id && o.patient_id === x.patient_id
    && Math.abs(new Date(o.prescribed_at).getTime() - new Date(x.prescribed_at).getTime()) <= 2 * 3_600_000);

  async function view(q: QueueItem) {
    try {
      if (!patientId) await open(q.patient_id); // on the patient's own tab the chart is already open
      router.push("/prescription");
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      {!patientId && all && all.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a patient, UHID or prescription no." aria-label="Find a prescription"
            className="w-full max-w-[360px] rounded-xl border border-line-strong bg-white px-3.5 py-2 text-sm placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring" />
          <span className="text-sm text-muted">{term ? `${queue?.length ?? 0} of ${all.length}` : `${all.length} waiting`}</span>
        </div>
      )}
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : queue === null ? <Card><Empty>Loading…</Empty></Card> : !queue.length ? (
        <Card><Empty>{term ? "No waiting prescription matches." : patientId ? "Nothing waiting for this patient. A new prescription with medicines appears here." : "Nothing waiting. New prescriptions from doctors appear here."}</Empty></Card>
      ) : queue.map(q => (
        <Card key={q.prescription_id}>
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-base">{q.name}</b><Pill>{q.uhid}</Pill>
            <span className="text-sm text-muted">{q.prescription_no} · {fmtDateTime(q.prescribed_at)}{q.prescriber_name ? ` · ${q.prescriber_name}` : ""}</span>
            <span className="ml-auto flex gap-1.5"><RxAgePill prescribedAt={q.prescribed_at} now={now} />{q.review_status === "VALIDATED" ? <Pill tone="green">Validated</Pill> : q.review_status === "QUERIED" ? <Pill tone="amber">Queried</Pill> : <Pill tone="gray">Awaiting review</Pill>}</span>
          </div>
          {(() => {
            const near = nearby(q);
            if (!near.length) return null;
            const when = (o: QueueItem) => {
              const mins = Math.round(Math.abs(new Date(o.prescribed_at).getTime() - new Date(q.prescribed_at).getTime()) / 60_000);
              return mins < 1 ? "same time" : `${mins} min ${new Date(o.prescribed_at) < new Date(q.prescribed_at) ? "earlier" : "later"}`;
            };
            return (
              <div className="mt-3 rounded-xl border border-warn bg-warn-soft px-3.5 py-2.5 text-sm text-ink">
                <b>Possible duplicate:</b> {near.length === 1 ? "another prescription" : `${near.length} other prescriptions`} for this patient written within 2 hours:{" "}
                {near.map(o => `${o.prescription_no} (${when(o)}${o.prescriber_name ? `, ${o.prescriber_name}` : ""})`).join("; ")}. Check with the prescriber before dispensing more than one.
              </div>
            );
          })()}
          {q.allergies.length > 0 && (
            <div role="alert" className="mt-3 rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger"><b>Allergies:</b> {[...new Set(q.allergies)].join(", ")}</div>
          )}
          {q.medicines.length ? (
            <ul className="m-0 mt-3 list-none divide-y divide-line p-0">
              {q.medicines.map((m, i) => {
                const qty = onHand(stock, m.medicine_name);
                return (
                  <li key={i} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <b className="text-ink">{m.medicine_name}</b>
                    <span className="text-ink-2">{[m.dose, m.frequency].filter(Boolean).join(" · ")}{m.instructions ? ` — ${m.instructions}` : ""}</span>
                    <span className="ml-auto">
                      {qty === undefined ? null : qty === null ? (isFormula(m.medicine_name) ? <Pill tone="gray">Mixed for this patient</Pill> : <Pill tone="red">Not in stock</Pill>) : qty <= 0 ? <Pill tone="red">Out of stock</Pill> : <Pill tone="green">{qty} in stock</Pill>}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">No medicines on this prescription (treatments only).</p>}
          {q.notes && <p className="mb-0 mt-2 text-sm text-ink-2">Notes: {q.notes}</p>}
          {q.review_status === "VALIDATED" ? (
            <>
              <p className="mb-0 mt-3 text-sm text-muted">Validated by {q.reviewed_by_name ?? "—"} · {fmtDateTime(q.reviewed_at)}{q.review_note ? ` — ${q.review_note}` : ""}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <DispenseForm prescription={q} stock={stock} onDone={() => { reload(); reloadStock(); onSaved?.(); }} />
                <Button onClick={() => view(q)}>Open prescription</Button>
              </div>
            </>
          ) : (
            <ReviewForm key={(q.reviewed_at ?? "") + q.prescription_id} prescription={q} onDone={() => { reload(); onSaved?.(); }} onOpen={() => view(q)} />
          )}
        </Card>
      ))}
    </>
  );
}

/** The pharmacist's check before dispensing: confirm each point and validate, or query the prescriber with a note. */
function ReviewForm({ prescription, onDone, onOpen }: { prescription: QueueItem; onDone: () => void; onOpen: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const [ticked, setTicked] = useState<boolean[]>(() => CHECKS.map(() => false));
  const [note, setNote] = useState("");
  // The person who wrote the prescription should not check it; with two staff they may, but only with a reason.
  const own = !!user && prescription.prescriber_user === user.id;
  const [selfReason, setSelfReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function decide(decision: "VALIDATED" | "QUERIED") {
    if (busy) return;
    if (decision === "VALIDATED" && ticked.some(x => !x)) return toast("Confirm every check before validating");
    if (decision === "QUERIED" && !note.trim()) return toast("Write what the prescriber needs to check");
    if (decision === "VALIDATED" && own && selfReason.trim().length < 5) return toast("You wrote this prescription: give the reason you are validating it yourself");
    setBusy(true);
    try {
      await api(`/api/prescriptions/${prescription.prescription_id}/review`, { body: { decision, note, ...(own && decision === "VALIDATED" ? { selfReason } : {}) } });
      toast(decision === "VALIDATED" ? `${prescription.prescription_no} validated; ready to dispense` : `${prescription.prescription_no} queried with the prescriber`);
      onDone();
    } catch (e) {
      toast(errMsg(e));
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-subtle p-4">
      <b className="text-sm">Pharmacist review</b>
      {prescription.review_status === "QUERIED" && (
        <div role="note" className="mt-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-sm text-ink-2">
          <b>Queried</b> by {prescription.reviewed_by_name ?? "—"} · {fmtDateTime(prescription.reviewed_at)}: {prescription.review_note}
        </div>
      )}
      {own && (
        <div role="note" className="mt-2 rounded-xl border border-warn bg-warn-soft px-3.5 py-2.5 text-sm text-ink-2">
          <b>You wrote this prescription.</b> Another person should check and validate it. If nobody else can, give the reason;
          it is kept with the prescription and in the audit log.
          <Input className="mt-2" disabled={busy} value={selfReason} maxLength={500} onChange={e => setSelfReason(e.target.value)} placeholder="e.g. Only doctor on duty today" aria-label="Reason for validating your own prescription" />
        </div>
      )}
      <ul className="m-0 mt-3 list-none space-y-2 p-0">
        {CHECKS.map((c, i) => (
          <li key={c}>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-2">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand" disabled={busy} checked={ticked[i]} onChange={e => setTicked(all => all.map((x, j) => (j === i ? e.target.checked : x)))} />
              {c}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <Field label="Note (needed to query the prescriber)"><Input disabled={busy} value={note} maxLength={1000} onChange={e => setNote(e.target.value)} placeholder="e.g. Dose higher than usual, please confirm" /></Field>
      </div>
      <div className="mt-1 flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => decide("VALIDATED")}>Validate</Button>
        <Button disabled={busy} onClick={() => decide("QUERIED")}>Query prescriber</Button>
        <Button onClick={onOpen}>Open prescription</Button>
      </div>
    </div>
  );
}

interface Allocation { key: number; medicineId: string; stockId: string; quantity: string }

function DispenseForm({ prescription, stock, onDone }: { prescription: QueueItem; stock: StockItem[] | null; onDone: () => void }) {
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const normalize = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
  // The prescription stores the formulation key (POWDER), stock may hold its label (Herbal powder): same formulation.
  const formKey = (value: string | null | undefined) => normalize(value).replace(/^herbal\s+/, "").replace(/s$/, "").replace(/[\s-]+/g, "_");
  const batchesFor = (m: RxMedicine) => (stock ?? [])
    .filter(s => !s.expired && Number(s.quantity) > 0 && normalize(s.medicine_name) === normalize(m.medicine_name) && (!m.form || formKey(s.form) === formKey(m.form)))
    .sort((a, b) => (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999"));
  // A name that is not in the pharmacy stock at all can be handed over as mixed for this patient (the server checks it too).
  const canMix = (m: RxMedicine) => !!stock && !stock.some(s => normalize(s.medicine_name) === normalize(m.medicine_name));
  // Suggested: the quantity for the whole course (dose × times a day × days) from the batch that expires first and has
  // enough, else the one that expires first. The pharmacist checks and can change both.
  const suggest = (m: RxMedicine, key: number): Allocation => {
    const qty = suggestedQuantity(m);
    const batches = batchesFor(m);
    const batch = (qty ? batches.find(s => Number(s.quantity) >= qty) : null) ?? batches[0];
    return { key, medicineId: m.row_id!, stockId: batch?.stock_id ?? (canMix(m) && isFormula(m.medicine_name) ? MIXED : ""), quantity: qty ? String(qty) : "" };
  };
  const [rows, setRows] = useState<Allocation[]>(() => prescription.medicines.map((m, key) => suggest(m, key)));
  const patch = (key: number, values: Partial<Allocation>) => setRows(all => all.map(r => r.key === key ? { ...r, ...values } : r));

  async function save() {
    if (busy) return;
    if (rows.some(r => !r.stockId || !r.quantity.trim() || !Number.isFinite(Number(r.quantity)) || Number(r.quantity) <= 0)) {
      toast("Choose a batch and enter a positive quantity for each medicine");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/prescriptions/${prescription.prescription_id}/dispense`, { body: {
        items: rows.map(r => ({ prescriptionMedicineId: r.medicineId, ...(r.stockId === MIXED ? { mixed: true } : { stockId: r.stockId }), quantity: r.quantity })),
      } });
      toast(`${prescription.prescription_no} dispensed${rows.some(r => r.stockId !== MIXED) ? "; stock updated" : ""}`);
      onDone();
    } catch (e) {
      toast(errMsg(e));
      onDone();
    } finally { setBusy(false); }
  }

  // Suggestions are worked out when the form opens, so the stock list has loaded by then.
  if (!expanded) return <Button variant="primary" onClick={() => { setRows(prescription.medicines.map((m, key) => suggest(m, key))); setExpanded(true); }}>Dispense</Button>;
  return (
    <div className="w-full rounded-xl border border-line bg-subtle p-4">
      {prescription.medicines.map(m => {
        const batches = batchesFor(m);
        const qty = suggestedQuantity(m);
        const allocations = rows.filter(r => r.medicineId === m.row_id);
        return (
          <div key={m.row_id} className="mb-4">
            <b className="text-sm">{m.medicine_name}</b>
            {qty !== null && <span className="ml-2 text-sm text-muted">Suggested for the course: {qty} ({[m.dose, m.frequency, m.duration && `for ${m.duration}`].filter(Boolean).join(", ")})</span>}
            {allocations.map(r => (
              <div key={r.key} className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_140px_auto]">
                <Field label="Stock batch">
                  <Select disabled={busy} value={r.stockId} onChange={e => patch(r.key, { stockId: e.target.value })}>
                    <option value="">{canMix(m) ? "Choose…" : "Choose a batch…"}</option>
                    {canMix(m) && <option value={MIXED}>Mixed for this patient (not from stock)</option>}
                    {batches.map(s => <option key={s.stock_id} value={s.stock_id}>{[s.batch_no || "No batch number", s.form, s.strength, s.expiry_date ? `expires ${s.expiry_date}` : "No expiry date", `${s.quantity} ${s.unit || "units"} available`].filter(Boolean).join(" · ")}</option>)}
                  </Select>
                </Field>
                <Field label="Quantity handed over"><Input disabled={busy} type="number" min="0.001" step="0.001" value={r.quantity} onChange={e => patch(r.key, { quantity: e.target.value })} /></Field>
                {allocations.length > 1 && <Button disabled={busy} onClick={() => setRows(all => all.filter(x => x.key !== r.key))}>Remove batch</Button>}
              </div>
            ))}
            {!stock ? <p className="text-sm text-muted">Loading stock…</p> : canMix(m) ? <p className="text-sm text-muted">Not in the pharmacy stock. Handed over as mixed for this patient; no stock is deducted.</p>
              : !batches.length ? <p className="text-sm text-danger">No matching unexpired stock is available.</p> : null}
            {!canMix(m) && <Button disabled={busy || !batches.length} onClick={() => setRows(all => [...all, { key: Math.max(-1, ...all.map(r => r.key)) + 1, medicineId: m.row_id!, stockId: "", quantity: "" }])}>+ Another batch</Button>}
          </div>
        );
      })}
      {!prescription.medicines.length && <p className="text-sm">This prescription has treatments only; no medicine stock will be deducted.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy || (!!prescription.medicines.length && !stock)} onClick={save}>{busy ? "Saving…" : "Confirm dispensing"}</Button>
        <Button disabled={busy} onClick={() => setExpanded(false)}>Cancel</Button>
      </div>
    </div>
  );
}
