"use client";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { DispensedItem, DispensingHistory } from "@/lib/types";
import { Card, Empty, Pill } from "@/components/ui";

const qty = (v: string | number) => String(Number(v));

/** Dispensed lines grouped by prescription and time they were handed out, newest first. */
export function dispensingGroups(items: DispensedItem[]) {
  const groups: { key: string; at: string; rxNo: string; rxId: string; by: string | null; where: string | null; lines: DispensedItem[] }[] = [];
  for (const it of items) {
    const key = `${it.prescription_id}|${it.dispensed_at}`;
    const g = groups.find(x => x.key === key);
    if (g) g.lines.push(it);
    else groups.push({ key, at: it.dispensed_at, rxNo: it.prescription_no, rxId: it.prescription_id, by: it.dispensed_by_name, where: it.location_name, lines: [it] });
  }
  return groups;
}

/** One dispensed line: medicine, batch, expiry and quantity. */
export function DispensedLine({ it }: { it: DispensedItem }) {
  const name = [it.medicine_name, it.strength].filter(Boolean).join(" ");
  const expired = it.expiry_date && it.expiry_date < it.dispensed_at.slice(0, 10);
  return (
    <li className="py-0.5">
      <b className="text-ink">{name}</b>
      {it.prescribed_name && it.prescribed_name.toLowerCase() !== it.medicine_name.toLowerCase() ? <span className="text-muted"> (for {it.prescribed_name})</span> : null}
      {` · ${qty(it.quantity)}${it.unit ? ` ${it.unit}` : ""}`}
      {it.batch_no ? ` · batch ${it.batch_no}` : it.mixed ? " · mixed for this patient" : ""}
      {it.expiry_date ? <> · <span className={expired ? "font-semibold text-danger" : ""}>exp {fmtDate(it.expiry_date)}</span></> : ""}
    </li>
  );
}

/** The patient's dispensing history: what is still waiting at the pharmacy, then everything handed out. */
export function DispensingHistoryCard({ data, error }: { data: DispensingHistory | null; error?: string | null }) {
  const groups = data ? dispensingGroups(data.items) : [];
  return (
    <Card title="Dispensing history" aside={data ? <span className="text-sm text-muted">{data.items.length} line{data.items.length === 1 ? "" : "s"} dispensed</span> : null}>
      {error ? <p className="m-0 text-sm text-danger">{error}</p> : !data ? <p className="m-0 text-sm text-muted">Loading…</p> : (
        <>
          {!!data.waiting.length && (
            <div className="mb-3 rounded-xl border border-warn bg-warn-soft p-3">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-warn">Waiting at the pharmacy</div>
              <ul className="m-0 list-none p-0 text-sm text-ink-2">
                {data.waiting.map(w => (
                  <li key={w.prescription_id} className="py-0.5">
                    <b className="text-ink">{w.prescription_no}</b> · {fmtDate(w.prescribed_at)}{w.prescriber_name ? ` · ${w.prescriber_name}` : ""} · {w.medicines} medicine{w.medicines === 1 ? "" : "s"}{" "}
                    <Pill tone={w.review_status === "QUERIED" ? "red" : w.review_status === "VALIDATED" ? "green" : "amber"}>
                      {w.review_status === "QUERIED" ? "Queried" : w.review_status === "VALIDATED" ? "Checked, to dispense" : "To check"}
                    </Pill>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {groups.length ? groups.map(g => (
            <div key={g.key} className="border-b border-line py-3 first:pt-0 last:border-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <b className="text-ink">{fmtDateTime(g.at)}</b>
                <span className="text-muted">{g.rxNo}</span>
                {g.by && <span className="text-muted">· by {g.by}</span>}
                {g.where && <Pill tone="sky">{g.where}</Pill>}
              </div>
              <ul className="m-0 mt-1 pl-5 text-sm text-ink-2">{g.lines.map(it => <DispensedLine key={it.id} it={it} />)}</ul>
            </div>
          )) : <Empty>Nothing dispensed yet.</Empty>}
        </>
      )}
    </Card>
  );
}
