"use client";
// Labels for making the therapy (label maker): one per powder / elixir of a prescription, with each part's weight
// worked out from the total. Every value can be changed before printing; nothing is saved.
import { useState } from "react";
import { Plus, Printer, Trash2 } from "lucide-react";
import type { Prescription } from "@/lib/types";
import { DEFAULT_LABEL_SIZE, labelPages, labelRows, labelsFor, printLabels, rowsTotal, withUnit, type Label, type LabelSize } from "@/lib/labels";
import { logPrint } from "@/lib/print";
import { Button, Field, Input } from "./ui";

const SIZE_KEY = "ayush.labelSize";
function savedSize(): LabelSize {
  try {
    const s = JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null");
    if (s && s.width > 10 && s.height > 10) return { width: Number(s.width), height: Number(s.height) };
  } catch {}
  return DEFAULT_LABEL_SIZE;
}

export function TherapyLabels({ rx, patientName, onDone }: { rx: Prescription; patientName: string; onDone: () => void }) {
  const [together, setTogether] = useState(true);
  const [labels, setLabels] = useState<Label[]>(() => labelsFor(rx.medicines ?? [], patientName, rx.language === "me" ? "me" : "en"));
  const [size, setSize] = useState<LabelSize>(savedSize);

  const formulaOf = (l: Label) => l.source.replace(/^[^:]+:\s*/, "");
  const update = (key: string, patch: Partial<Label>) => setLabels(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const rowsFor = (l: Label, total = l.total) => labelRows(formulaOf(l), Number(total.replace(",", ".")));
  // A new total works the rows out again, unless rows were added, removed or renamed by hand.
  const setTotal = (l: Label, total: string) => {
    const rows = rowsFor(l, total), same = rows.length === l.rows.length && rows.every((r, i) => r.code === l.rows[i].code);
    update(l.key, { total, ...(same ? { rows, edited: false } : {}) });
  };
  // Amounts changed by hand set the total at the top, so the label always adds up.
  const setRows = (l: Label, rows: Label["rows"], sum = true) => update(l.key, { edited: true, rows, total: (sum ? rowsTotal(rows) : null) ?? l.total });
  const setRow = (l: Label, i: number, k: "code" | "amount", v: string) => setRows(l, l.rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)), k === "amount");
  const recalc = (l: Label) => update(l.key, { edited: false, rows: rowsFor(l) });

  function setDim(k: keyof LabelSize, v: string) {
    const next = { ...size, [k]: Number(v) || 0 };
    setSize(next);
    try { localStorage.setItem(SIZE_KEY, JSON.stringify(next)); } catch {}
  }
  const chosen = labels.filter(l => l.include);
  const pages = labelPages(chosen, together);
  function print() {
    if (printLabels(chosen, size, together)) logPrint("LABELS", { title: `${pages.length} label${pages.length === 1 ? "" : "s"}: ${chosen.map(l => l.title).join(", ").slice(0, 150)}` });
  }

  if (!labels.length) return <p className="text-sm text-muted">This prescription has no herbal therapy lines.</p>;
  return (
    <>
      <p className="mt-0 text-sm text-ink-2">
        Numbers in brackets are parts: <b>SD + GRO + RA(2)</b> for <b>80gr</b> is 80 ÷ 4 = <b>20gr</b> a part, so RA is <b>40gr</b>. Change the total and the weights follow; any row can be changed by hand.
      </p>
      {labels.length > 1 && (
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={together} onChange={e => setTogether(e.target.checked)} className="h-4 w-4 accent-brand" />
          Print them together on one label, each under its own heading
        </label>
      )}

      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[1fr_210px]">
      <div className="min-w-0 space-y-3">
        {labels.map(l => (
          <div key={l.key} className={`rounded-2xl border p-3 ${l.include ? "border-line-strong bg-white" : "border-line bg-subtle opacity-60"}`}>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input type="checkbox" checked={l.include} onChange={e => update(l.key, { include: e.target.checked })} className="h-4 w-4 accent-brand" />
              <span className="truncate">{l.source}</span>
            </label>
            {l.include && (
              <div className="mt-2">
                  <div className="grid grid-cols-[1fr_120px_auto] gap-2">
                    <Input aria-label="Name on the label" value={l.title} onChange={e => update(l.key, { title: e.target.value })} />
                    <div className="flex items-center gap-1">
                      <Input aria-label="Total" inputMode="decimal" value={l.total} onChange={e => setTotal(l, e.target.value)} className="text-right" />
                      <span className="w-5 text-sm text-muted">{l.unit}</span>
                    </div>
                    <span className="w-[43px]" />
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {l.rows.map((r, i) => (
                      <div key={i} className="grid grid-cols-[1fr_120px_auto] gap-2">
                        <Input aria-label="Part" value={r.code} onChange={e => setRow(l, i, "code", e.target.value)} />
                        <div className="flex items-center gap-1">
                          <Input aria-label="Amount" value={r.amount} onChange={e => setRow(l, i, "amount", e.target.value)} className="text-right" />
                          <span className="w-5 text-sm text-muted">{!r.amount.trim() || withUnit(r.amount, l.unit) !== r.amount.trim() ? l.unit : ""}</span>
                        </div>
                        <Button aria-label="Remove row" onClick={() => setRows(l, l.rows.filter((_, j) => j !== i))}><Trash2 size={15} /></Button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button onClick={() => setRows(l, [...l.rows, { code: "", amount: "" }], false)}><Plus size={15} /> Add row</Button>
                    {l.edited && <Button onClick={() => recalc(l)}>Recalculate</Button>}
                  </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {/* Preview at the label's proportions. */}
      <div className="space-y-3 md:sticky md:top-0">
        {pages.map((group, n) => (
          <div key={n} data-label-preview className="rounded-md border border-dashed border-line-strong bg-white p-2 font-sans text-[11px] leading-tight text-black" style={{ aspectRatio: `${size.width} / ${size.height || 1}` }}>
            <div className="flex justify-between gap-2"><span className="truncate">{group[0].title}</span>{group.length === 1 && <span className="underline">{withUnit(group[0].total, group[0].unit)}</span>}</div>
            {group.map(l => (
              <div key={l.key} className={group.length > 1 ? "mt-1 border-t border-black pt-1" : ""}>
                {group.length > 1 && <div className="flex justify-between gap-2 font-bold"><span className="truncate">{l.heading || l.source.replace(/:.*$/, "")}</span><span className="underline">{withUnit(l.total, l.unit)}</span></div>}
                {l.rows.map((r, i) => <div key={i} className="grid grid-cols-[52%_48%]"><span className="truncate">{r.code}</span><span>{withUnit(r.amount, l.unit)}</span></div>)}
              </div>
            ))}
          </div>
        ))}
      </div>
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
        <div className="flex items-end gap-2">
          <div className="w-28"><Field label="Label width (mm)"><Input inputMode="numeric" value={String(size.width)} onChange={e => setDim("width", e.target.value)} /></Field></div>
          <div className="w-28"><Field label="Height (mm)"><Input inputMode="numeric" value={String(size.height)} onChange={e => setDim("height", e.target.value)} /></Field></div>
          <p className="mb-4 max-w-[220px] text-xs text-muted">The size is remembered on this computer. In the print window choose the label maker.</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={onDone}>Close</Button>
          <Button variant="primary" disabled={!chosen.length || size.width < 10 || size.height < 10} onClick={print}>
            <Printer size={16} /> Print {pages.length} label{pages.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </>
  );
}
