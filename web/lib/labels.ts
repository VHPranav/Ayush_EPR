// Mixing labels for making the therapy, printed on the clinic's label maker: patient name and the total at the
// top (e.g. 80gr), then each part of the formula with its weight. Numbers in brackets in a formula are parts:
// "SD + GRO + RA(2)" for 80gr is 80 / 4 parts: SD 20gr, GRO 20gr, RA 40gr. Each name has one row with its whole
// amount (clinic's request, Dec 2026). The elixir and the powder of a patient go on one label, in separate blocks.
import type { RxMedicine } from "./types";
import { formOf, parseDose, suggestedQuantity, type Lang } from "./prescription-text.ts";

/** `amount` is a plain number ("125") that gets the label's unit when shown, or any other text as typed ("2 drops"). */
export interface LabelRow { code: string; amount: string }
export interface Label { key: string; source: string; heading: string; include: boolean; title: string; total: string; unit: string; rows: LabelRow[]; edited: boolean }
export interface LabelSize { width: number; height: number }
export const DEFAULT_LABEL_SIZE: LabelSize = { width: 62, height: 40 };

/** Splits a formula at "+" outside brackets: "Elixir-6F + 15(2) + 16" -> parts with their counts. */
export function parseFormula(formula: string): { code: string; parts: number }[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of formula) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "+" && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean).map(s => {
    const m = /^(.*?)\s*\((\d+(?:[.,]\d+)?)\)$/.exec(s);
    const parts = m ? Number(m[2].replace(",", ".")) : 1;
    return m && parts > 0 ? { code: m[1].trim(), parts } : { code: s, parts: 1 };
  });
}

const round1 = (n: number) => String(Math.round(n * 10) / 10);
const isNumber = (v: string) => /^\d+([.,]\d+)?$/.test(v.trim());
const toNumber = (v: string) => Number(v.trim().replace(",", "."));

/** "450" -> "450ml"; an amount typed with its own unit stays as it is. */
export const withUnit = (amount: string, unit: string) => (isNumber(amount) ? `${amount.trim()}${unit}` : amount.trim());

/** The rows for a total: one per name, with its parts added up (27P(4) of 8 parts in 250 is one row of 125). */
export function labelRows(formula: string, total: number): LabelRow[] {
  const parts = new Map<string, number>();
  for (const i of parseFormula(formula)) parts.set(i.code, (parts.get(i.code) ?? 0) + i.parts);
  const sum = [...parts.values()].reduce((a, b) => a + b, 0);
  return [...parts].map(([code, n]) => ({ code, amount: sum && total > 0 ? round1((total / sum) * n) : "" }));
}

/** What the rows add up to, or null when one is not a plain number. */
export function rowsTotal(rows: LabelRow[]): string | null {
  const filled = rows.filter(r => r.code.trim() || r.amount.trim());
  return filled.length && filled.every(r => isNumber(r.amount)) ? round1(filled.reduce((a, r) => a + toNumber(r.amount), 0)) : null;
}

const HEADINGS: Record<string, Record<Lang, string>> = {
  ELIXIR: { en: "Herbal elixir", me: "Biljni eliksir" }, POWDER: { en: "Herbal powder", me: "Biljni prah" },
  CAPSULE: { en: "Capsules", me: "Kapsule" }, TABLET: { en: "Tablets", me: "Tablete" },
  OIL_CAPSULE: { en: "Oil capsules", me: "Kapsule ulja" }, OIL: { en: "Herbal oil", me: "Biljno ulje" },
};

/**
 * The labels a prescription needs: one per powder / elixir line, and one for a powder it is mixed with
 * ("pomiješati sa 1 gr biljnog praha ( Manasam(2) + Manasanthi )"). Elixirs and oils are in ml, the rest in gr.
 * An elixir starts with the amount for the whole course (30 ml, 4 times a day, 30 days = 3600ml) when that is known.
 */
export function labelsFor(meds: RxMedicine[], patientName: string, lang: Lang = "en"): Label[] {
  const labels: Label[] = [];
  const add = (key: string, source: string, heading: string, formula: string, total: number, unit: string) =>
    labels.push({ key, source, heading, include: true, title: patientName, total: String(total), unit, rows: labelRows(formula, total), edited: false });
  meds.forEach((m, i) => {
    const f = formOf(m.form);
    const liquid = f.key === "ELIXIR" || f.key === "OIL";
    const course = liquid && parseDose(m.dose).unit === "ml" ? suggestedQuantity(m) : null;
    add(`${i}`, `${f.short}: ${m.medicine_name}`, HEADINGS[f.key]?.[lang] ?? "", m.medicine_name, liquid ? course ?? 250 : 80, liquid ? "ml" : "gr");
    const inner = /\(\s*(.+)\s*\)\s*$/.exec(m.anupana?.trim() ?? "");
    const mix = inner?.[1].trim();
    if (mix) add(`${i}-mix`, `Mixed with: ${mix}`, HEADINGS.POWDER[lang], mix, 80, "gr");
  });
  return labels;
}

/** What is printed on one label: everything for one name together, or each formula on a label of its own. */
export function labelPages(labels: Label[], together: boolean): Label[][] {
  if (!together) return labels.map(l => [l]);
  const byName = new Map<string, Label[]>();
  for (const l of labels) byName.set(l.title.trim(), [...(byName.get(l.title.trim()) ?? []), l]);
  return [...byName.values()];
}

const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The printed page: each label at the label size. */
export function labelsHtml(labels: Label[], size: LabelSize, together: boolean): string {
  const pad = 2.5;
  const pages = labelPages(labels, together).map(group => {
    // Lines share the label height; the font follows (at most 11pt), so a long formula still fits.
    const several = group.length > 1;
    const lines = group.reduce((n, l) => n + l.rows.length + (several ? 1.35 : 0), 1);
    const pt = Math.min(11, Math.max(5, ((size.height - pad * 2) / lines) * 2.835 / 1.2));
    const total = (l: Label) => esc(withUnit(l.total, l.unit));
    return `<section style="font-size:${pt.toFixed(1)}pt">
  <div class="row head"><span class="code">${esc(group[0].title)}</span><span class="tot">${several ? "" : total(group[0])}</span></div>
  ${group.map(l => `<div class="${several ? "block" : ""}">${several ? `<div class="row head kind"><span class="code">${esc(l.heading || l.source.replace(/:.*$/, ""))}</span><span class="tot">${total(l)}</span></div>` : ""}
  ${l.rows.map(r => `<div class="row"><span class="code">${esc(r.code)}</span><span class="amt">${esc(withUnit(r.amount, l.unit))}</span></div>`).join("")}</div>`).join("")}
</section>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>
@page{size:${size.width}mm ${size.height}mm;margin:0}
html,body{margin:0;padding:0}
body{font-family:Aptos,Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000}
section{width:${size.width}mm;height:${size.height}mm;box-sizing:border-box;padding:${pad}mm ${pad + 1}mm;overflow:hidden;page-break-after:always;break-after:page;line-height:1.2}
section:last-child{page-break-after:auto;break-after:auto}
.row{display:grid;grid-template-columns:52% 28% 20%;white-space:nowrap}
.code{overflow:hidden;text-overflow:ellipsis}
.head{grid-template-columns:1fr auto}
.tot{text-decoration:underline;text-align:right}
.block{border-top:.35mm solid #000;margin-top:.12em;padding-top:.12em}
.kind{font-weight:700}
</style></head><body>${pages}<script>window.onload=()=>window.print()</script></body></html>`;
}

/** Opens the labels and starts the print dialog (choose the label maker there). */
export function printLabels(labels: Label[], size: LabelSize, together: boolean) {
  const w = window.open("", "_blank", "width=600,height=700");
  if (!w) return false;
  w.document.write(labelsHtml(labels, size, together));
  w.document.close();
  return true;
}
