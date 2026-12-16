import { api } from "./api";
import { currencySymbol } from "./format";
import type { BillingAccount, BillingItem, Discharge, InvoiceParty, InvoiceSeller, Investigation, Patient, Prescription, PrescriptionSettings, Receipt } from "./types";
import { LABELS, prescriptionItems, segHtml, type Lang } from "./prescription-text";

/** Records in the audit log that something was printed (who, what, for which patient). Never blocks printing. */
export function logPrint(kind: "INVOICE" | "RECEIPTS" | "PRESCRIPTION" | "LABELS" | "REPORT" | "DISCHARGE" | "LETTER" | "INVESTIGATION", info: { recordId?: string; patientId?: string; title?: string } = {}) {
  api("/api/audit/print", { body: { kind, ...info } }).catch(() => {});
}

/** Text for a CSS string literal (page footer), so a name cannot break out of the quotes. */
/** The Ayush logo at the top of every printout (web/public/logo.png). Absolute, because the print window is about:blank. */
const brandLogo = (cls = "brand") => `<img class="${cls}" src="${esc(window.location.origin)}/logo.png" alt="Ayush Ayurveda &amp; Yoga Therapy Centre">`;
const BRAND_CSS = ".brand{display:block;height:58px;margin:0 auto 4px}.brand-l{display:block;height:62px}";
const cssStr = (v: string) => v.replace(/[\\"\n<>]/g, c => (c === "\n" ? " " : `\\${c.charCodeAt(0).toString(16)} `));
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Letterhead line: "Mob:" / "Email:" / "Web:" in italics, email addresses and web addresses as blue underlined links. */
const contactHtml = (line: string) => esc(line)
  .replace(/\b(Mob(?:ile)?|Tel|Email|E-mail|Web)\s*:/g, "<i>$1</i>:")
  .replace(/([\w.+-]+@[\w-]+\.[\w.]+|(?:https?:\/\/|www\.)[\w.-]+\.[a-z]{2,}\/?)/g, '<span class="lnk">$1</span>');

/**
 * Opens the prescription in the clinic's "CG PRESCRIPTION - DETAILED" layout (title, letterhead, doctor, a box with
 * PAT IME / REGN NO / DATE and the numbered advice, highlighted dose and formula) in English or Montenegrin,
 * and starts the print dialog. Internal notes and the diagnosis are not printed.
 */
export function printPrescription(patient: Patient, rx: Prescription, settings: PrescriptionSettings, lang: Lang = rx.language ?? "en") {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  logPrint("PRESCRIPTION", { recordId: rx.prescription_id, patientId: patient.patient_id });
  const t = settings[lang], L = LABELS[lang];
  const lines = (s: string) => s.split("\n").map(x => x.trim()).filter(Boolean);
  const head = lines(t.letterhead), doc = lines(t.doctor);
  const items = prescriptionItems(rx, lang, t.oralNote, t.advice);
  const date = dmy(rx.prescribed_at);
  // "4062-Katarina Vukadinovic Page 1": the running number without the year.
  const footer = `${patient.uhid.split("/")[0]}-${patient.name} ${L.page} `;
  const who = [patient.name, patient.dob ? `( ${patient.dob_estimated ? `~${patient.dob.slice(0, 4)}` : `${dmy(patient.dob)}.`})` : "", (patient.address ?? "").replace(/\s*\n\s*/g, ", "), patient.phone ?? ""].filter(Boolean).join(" ");
  const body = items.map(it => {
    const text = segHtml(it.segs);
    if (!it.heading) return `<li${it.tight ? ' class="t"' : ""}>${text}</li>`;
    const h = `<b>${esc(it.heading)}${/[:.]$/.test(it.heading) ? "" : ":"}</b>`;
    return it.block ? `<li>${h}<div class="ind">${text}</div></li>` : `<li>${h} ${text}</li>`;
  }).join("");
  w.document.write(`<!doctype html><html lang="${lang === "me" ? "sr-Latn-ME" : "en"}"><head><meta charset="utf-8"><title>${esc(footer.trim())}</title>
<style>
@page{size:A4;margin:14mm 12mm 16mm;@bottom-center{content:"${cssStr(footer)}" counter(page);font:11px "Times New Roman",serif}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12px/1.45 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#000;margin:0}
.top{font-size:21px;white-space:pre;margin:0 0 10px 52px;letter-spacing:.2px}
.lh{text-align:center;line-height:1.3;margin-bottom:4px}
${BRAND_CSS}
.lh .t1{font-size:16px;font-weight:700}
.lnk{color:#0563c1;text-decoration:underline}
.doc div:nth-child(2){font-weight:700}
.doc div:nth-child(3){font-weight:700;font-size:11px}
.doc div:nth-child(4){font-weight:700}
.doc div:nth-child(5){font-size:11px}
.frame{border:1px solid #808080;min-height:128mm}
.pat{padding:2px 6px 3px;border-bottom:1px solid #808080;line-height:1.6}
.adv{padding:4px 8px 12px}
.adv h2{font-size:12px;margin:0 0 1px 10px}
ol{margin:0;padding-left:16px}
li{margin:0 0 12px;padding-left:2px}
li.t{margin-bottom:1px}
.ind{padding-left:22px}
.hl,.hlu{background:#ff0;font-weight:700}
.hlu,.bu{text-decoration:underline}
.bu,.b{font-weight:700}
.red{color:#c00000;font-weight:700;white-space:nowrap}
</style></head><body>
<div class="top">${esc(t.title)}</div>
<div class="lh">
  ${brandLogo()}
  ${head.map((l, i) => `<div class="${i === 0 ? "t1" : ""}">${contactHtml(l)}</div>`).join("")}
  <div class="sep">----------------------</div>
  <div class="doc">${doc.map(l => `<div>${esc(l)}</div>`).join("")}</div>
</div>
<div class="frame">
  <div class="pat"><div>${esc(L.name)}: ${esc(who)}</div><div>${esc(L.reg)}: ${esc(patient.uhid)}</div><div>${esc(L.date)}: ${esc(date)}.</div></div>
  <div class="adv"><h2>${esc(L.advice)}</h2><ol>${body}</ol></div>
</div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

// ── Invoice (Montenegrin layout, as on the clinic's fiscal "Faktura") ──────────────────────────────────────

const d2 = (n: number) => String(n).padStart(2, "0");
/** "07.10.2026" from a YYYY-MM-DD or ISO string, without timezone shifts for plain dates. */
const dmy = (v: string | null | undefined) => {
  if (!v) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v);
  return `${d2(d.getDate())}.${d2(d.getMonth() + 1)}.${d.getFullYear()}`;
};
const dmyTime = (v: string) => { const d = new Date(v); return `${dmy(v)} ${d2(d.getHours())}:${d2(d.getMinutes())}:${d2(d.getSeconds())}`; };
/** "1 225.00" (no currency sign), the number style used throughout the invoice. */
const num = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0);
  const [i, dec] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "−" : ""}${i.replace(/\B(?=(\d{3})+(?!\d))/g, " ")}.${dec}`;
};
const vatLabel = (rate: number | string | null | undefined) => (rate === null || rate === undefined ? "Oslobođeno" : `${Number(rate)}%`);

/**
 * Opens the invoice in the clinic's Montenegrin layout and starts the print dialog. The EPR is not registered for
 * fiscalization, so this is a pre-invoice ("Predračun"); a recorded fiscal invoice number / IKOF / JIKR is shown for reference.
 */
export function printInvoice(patient: Patient, inv: BillingAccount, items: BillingItem[], fallbackSeller?: InvoiceSeller) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  logPrint("INVOICE", { recordId: inv.id, patientId: patient.patient_id, title: inv.invoice_number });
  const s: InvoiceSeller = inv.seller ?? fallbackSeller ?? { name: "" };
  const b: InvoiceParty = inv.buyer ?? { name: patient.name, address: patient.address ?? "" };
  const issued = inv.issued_at ?? inv.created_at ?? inv.account_date ?? new Date().toISOString();
  const issuedDate = new Date(issued);
  const period = inv.period_from || inv.period_to ? `${dmy(inv.period_from ?? inv.period_to)} - ${dmy(inv.period_to ?? inv.period_from)}` : dmy(issued);

  const lines = items.map((i, n) => {
    const gross = Number(i.quantity) * Number(i.unit_price);
    const net = Number(i.amount);
    const vat = Number(i.vat_amount ?? 0);
    return `<tr class="line"><td>${n + 1}</td><td>${esc(i.unit || "")}</td><td class="r">${esc(Number(i.quantity))}</td><td class="r">${num(i.unit_price)}</td>
<td class="r">${esc((Number(i.invoice_discount ?? 0) > 0 || i.discount_pct === null || i.discount_pct === undefined
  ? (gross ? (1 - net / gross) * 100 : 0) : Number(i.discount_pct)).toFixed(Number(i.invoice_discount ?? 0) > 0 ? 1 : 0))}%</td><td class="r">${num(net)}</td>
<td class="r">${num(vat)} (${i.vat_rate === null || i.vat_rate === undefined ? "0%" : `${Number(i.vat_rate)}%`})</td><td class="r">${num(net + vat)}</td></tr>
<tr class="desc"><td></td><td colspan="7"><b>${esc(i.description)}</b></td></tr>`;
  }).join("");

  // PDV summary per rate ("Poreske stope").
  const groups = new Map<string, { base: number; vat: number }>();
  for (const i of items) {
    const k = vatLabel(i.vat_rate);
    const g = groups.get(k) ?? { base: 0, vat: 0 };
    g.base += Number(i.amount);
    g.vat += Number(i.vat_amount ?? 0);
    groups.set(k, g);
  }
  const rates = [...groups].map(([k, g]) => `<tr><td>${esc(k)}</td><td>${num(g.base)}</td><td>${num(g.vat)}</td><td>${num(g.base + g.vat)}</td></tr>`).join("");
  const sub = Number(inv.subtotal ?? 0), disc = Number(inv.discount ?? 0), tax = Number(inv.tax ?? 0);
  const paid = Number(inv.paid ?? 0), refunded = Number(inv.refunded ?? 0);
  const party = (p: InvoiceParty) => [p.address, p.city, p.country].filter(Boolean).map(x => esc(x)).join("<br>")
    + (p.pdv ? `<br>PDV: ${esc(p.pdv)}` : "") + (p.pib ? `<br>PIB: ${esc(p.pib)}` : "");
  const fiscal = inv.fiscal_number || inv.fiscal_ikof || inv.fiscal_jikr;

  w.document.write(`<!doctype html><html lang="sr-Latn-ME"><head><meta charset="utf-8"><title>${esc(inv.invoice_number)}</title>
<style>
@page{size:A4;margin:14mm}
body{font:12px/1.4 "DejaVu Sans",Verdana,system-ui,sans-serif;color:#111;margin:0}
.top{display:flex;justify-content:space-between;align-items:flex-start}
${BRAND_CSS}
.seller{text-align:right;max-width:420px}
.bank{margin-top:6px;border:1px solid #bbb;padding:4px 8px;text-align:right}
.mid{display:flex;gap:32px;margin-top:28px}
.buyer{width:240px;flex-shrink:0}
h1{font-size:34px;font-weight:400;margin:0 0 6px;border-bottom:2px solid #111;padding-bottom:4px}
.nf{font-size:10px;color:#a00;margin:-2px 0 8px}
.meta{display:grid;grid-template-columns:repeat(4,auto);justify-content:space-between;gap:2px 14px;font-size:11px;white-space:nowrap}
.meta b{display:block}
table{border-collapse:collapse;width:100%}
.items{margin-top:34px}
.items th{font-weight:400;text-align:left;border-bottom:3px solid #111;padding:4px;vertical-align:bottom}
.items td{padding:4px;vertical-align:top}
.items .desc td{border-bottom:1px solid #999;padding-bottom:8px}
.r{text-align:right}
.below{display:flex;justify-content:space-between;align-items:flex-start;margin-top:28px;gap:24px}
.rates{width:auto}.rates th,.rates td{border:1px solid #111;padding:2px 10px;text-align:center;font-weight:400;white-space:nowrap}
.totals{width:auto}.totals td{white-space:nowrap}
.rates caption{text-align:left;font-size:13px}
.totals td{padding:2px 6px;text-align:right}
.totals .grand td{background:#111;color:#fff;font-weight:700}
.notes{display:flex;justify-content:space-between;margin-top:40px;gap:24px}
.notes>div{width:48%}
.fiscal{margin-top:30px;font-size:10px;color:#333;border-top:1px solid #ccc;padding-top:6px}
</style></head><body>
<div class="top">${brandLogo("brand-l")}<div class="seller"><b>${esc(s.name)}</b><br>${esc(s.address || "")}${s.city ? `<br>${esc(s.city)}` : ""}<br>PDV: ${esc(s.pdv || "")}<br>PIB: ${esc(s.pib || "")}
${s.phone ? `<br>${esc(s.phone)} ☎` : ""}${s.email ? `<br>${esc(s.email)} ✉` : ""}${s.bankAccount ? `<br><b>Žiro račun:</b><br>${esc(s.bankAccount)}` : ""}
<div class="bank"><b>Žiro račun/IBAN:</b> ${esc(s.bankAccount || "")}<br><b>Naziv banke/Adresa:</b> ${esc(s.bankName || "")}<br><b>SWIFT Kod:</b> ${esc(s.swift || "")}</div></div></div>
<div class="mid">
  <div class="buyer"><b>Račun na ime:</b><br><b>${esc(b.name)}</b><br>${party(b)}</div>
  <div style="flex:1">
    <h1>Predračun</h1>
    <div class="nf">Nije fiskalni račun · Not a fiscal invoice</div>
    <div class="meta">
      <div style="grid-column:span 3;font-size:15px">Broj: <b style="display:inline">${esc(inv.invoice_number)}</b></div>
      <div><b>Poreski period:</b> ${d2(issuedDate.getMonth() + 1)}/${issuedDate.getFullYear()}</div>
      <div><b>Datum izdavanja</b>${esc(dmyTime(issued))}</div>
      <div><b>Datum valute</b>${esc(dmy(inv.due_date))}</div>
      <div><b>Mjesto</b>${esc(inv.place || s.place || "")}</div>
      <div><b>Datum prometa</b>${esc(period)}</div>
    </div>
  </div>
</div>
<table class="items"><thead><tr><th>R.br. Naziv</th><th>JM</th><th class="r">Kol.</th><th class="r">Cijena bez PDV</th><th class="r">Popust</th><th class="r">Cijena sa popustom</th><th class="r">PDV (stopa %)</th><th class="r">Vrijednost sa PDV</th></tr></thead>
<tbody>${lines}</tbody></table>
<div class="below">
  <table class="rates"><caption>Poreske stope</caption><tr><th>Stopa PDV-a</th><th>Osnovica</th><th>Iznos PDV-a</th><th>Iznos</th></tr>${rates}</table>
  <table class="totals">
    <tr><td>Iznos bez PDV-a</td><td>${num(sub)} ${esc(currencySymbol())}</td></tr>
    <tr><td>Popust</td><td>${num(disc)} ${esc(currencySymbol())}</td></tr>
    <tr><td>Neto iznos bez PDV-a</td><td>${num(sub - disc)} ${esc(currencySymbol())}</td></tr>
    <tr><td>Ukupno PDV</td><td>${num(tax)} ${esc(currencySymbol())}</td></tr>
    <tr class="grand"><td>UKUPNO SA PDV-om:</td><td>${num(inv.total)} ${esc(currencySymbol())}</td></tr>
    ${paid || refunded ? `<tr><td>Uplaćeno / Paid</td><td>${num(paid)} ${esc(currencySymbol())}</td></tr>${refunded ? `<tr><td>Vraćeno / Refunded</td><td>−${num(refunded)} ${esc(currencySymbol())}</td></tr><tr><td>Neto uplaćeno / Net paid</td><td>${num(paid - refunded)} ${esc(currencySymbol())}</td></tr>` : ""}
    <tr><td><b>Preostalo za uplatu / Balance due</b></td><td><b>${num(Math.max(0, Number(inv.total) - paid))} ${esc(currencySymbol())}</b></td></tr>` : ""}
  </table>
</div>
<div class="notes">
  <div>Napomena<br>${esc(inv.notes || "").replace(/\n/g, "<br>")}</div>
  <div>Važno!<br><br>Pri plaćanju kao vrijednost za polje "poziv na broj" obavezno unesite vrijednost: <b>${esc(inv.seq_no ?? inv.invoice_number)}</b></div>
</div>
${fiscal ? `<div class="fiscal">Fiskalni račun: <b>${esc(inv.fiscal_number || "")}</b>${inv.fiscal_ikof ? ` · IKOF: ${esc(inv.fiscal_ikof)}` : ""}${inv.fiscal_jikr ? ` · JIKR: ${esc(inv.fiscal_jikr)}` : ""}</div>` : ""}
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

/** A payment or refund receipt (Priznanica / Povraćaj novca) in Montenegrin and English, with the seller from the invoice. */
export function printReceipt(patient: Patient, inv: BillingAccount, r: Receipt, fallbackSeller?: InvoiceSeller) {
  const w = window.open("", "_blank", "width=800,height=900");
  if (!w) return false;
  logPrint("RECEIPTS", { recordId: r.receipt_id, patientId: patient.patient_id, title: r.receipt_number });
  const s: InvoiceSeller = inv.seller ?? fallbackSeller ?? { name: "" };
  const refund = r.kind === "REFUND";
  const cur = esc(currencySymbol());
  const method: Record<string, string> = { CASH: "Gotovina / Cash", CARD: "Kartica / Card", BANK: "Bankovni transfer / Bank transfer", OTHER: "Drugo / Other", DEPOSIT: "Iz depozita / From deposit" };
  const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  w.document.write(`<!doctype html><html lang="sr-Latn-ME"><head><meta charset="utf-8"><title>${esc(r.receipt_number)}</title>
<style>
@page{size:A5 landscape;margin:12mm}
body{font:13px/1.45 "DejaVu Sans",Verdana,system-ui,sans-serif;color:#111;margin:0}
.seller{text-align:right;font-size:12px}
${BRAND_CSS}
h1{font-size:24px;font-weight:400;margin:18px 0 2px;border-bottom:2px solid #111;padding-bottom:4px}
.nf{font-size:10px;color:#a00;margin:0 0 10px}
table{border-collapse:collapse;width:100%}
th{text-align:left;font-weight:400;color:#444;width:42%;padding:3px 8px 3px 0;vertical-align:top}
td{padding:3px 0}
.amount td{font-size:20px;font-weight:700}
.sign{display:flex;justify-content:space-between;margin-top:40px;font-size:11px;color:#444}
.sign div{width:42%;border-top:1px solid #111;padding-top:4px}
</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:flex-start">${brandLogo("brand-l")}<div class="seller"><b>${esc(s.name)}</b><br>${esc(s.address || "")}${s.city ? ` · ${esc(s.city)}` : ""}${s.pib ? `<br>PIB: ${esc(s.pib)}` : ""}${s.pdv ? ` · PDV: ${esc(s.pdv)}` : ""}</div></div>
<h1>${refund ? "Povraćaj novca / Refund" : "Priznanica / Payment receipt"}</h1>
<div class="nf">Nije fiskalni račun · Not a fiscal receipt</div>
<table>
${row("Broj / Number", `<b>${esc(r.receipt_number)}</b>`)}
${row("Datum / Date", esc(dmyTime(r.received_at)))}
${row(refund ? "Vraćeno / Paid back to" : "Primljeno od / Received from", `${esc(patient.name)}${patient.uhid ? ` (${esc(patient.uhid)})` : ""}`)}
${row("Predračun / Invoice", `${esc(inv.invoice_number)} · ${num(inv.total)} ${cur}`)}
${row("Način / Method", esc(method[r.method] ?? r.method))}
${r.reference ? row("Referenca / Reference", esc(r.reference)) : ""}
${refund && r.reason ? row("Razlog / Reason", esc(r.reason)) : ""}
<tr class="amount">${`<th>Iznos / Amount</th><td>${refund ? "−" : ""}${num(r.amount)} ${cur}</td>`}</tr>
${r.created_by_name ? row("Izdao / Issued by", esc(r.created_by_name)) : ""}
</table>
<div class="sign"><div>${refund ? "Primio / Received by (patient)" : "Uplatio / Paid by"}</div><div>Za ustanovu / For the clinic</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

/** A plain printed report (daily receipts, summaries): a title, a subtitle line and simple tables. Cells are escaped. */
export function printReport(title: string, subtitle: string, sections: { heading?: string; head: string[]; rows: (string | number)[][]; foot?: (string | number)[] }[],
  opts: { footer?: string } = {}) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  logPrint("REPORT", { title: `${title} · ${subtitle}` });
  const cell = (v: string | number, tag: "td" | "th") => `<${tag}${typeof v === "number" ? ' class="r"' : ""}>${esc(typeof v === "number" ? num(v) : v)}</${tag}>`;
  const body = sections.map(s => `${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}<table><thead><tr>${s.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
<tbody>${s.rows.map(r => `<tr>${r.map(v => cell(v, "td")).join("")}</tr>`).join("") || `<tr><td colspan="${s.head.length}">Nothing recorded.</td></tr>`}</tbody>
${s.foot ? `<tfoot><tr>${s.foot.map(v => cell(v, "th")).join("")}</tr></tfoot>` : ""}</table>`).join("");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:12px/1.45 Arial,Helvetica,sans-serif;color:#111;margin:24px}h1{font-size:18px;margin:0}h2{font-size:13px;margin:18px 0 6px}.sub{color:#555;margin:2px 0 12px}
table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}thead th{background:#f3f3f3}tfoot th{border-top:2px solid #111}.r{text-align:right}
.cur{color:#555;font-size:11px;margin-top:14px}</style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div>${body}
<div class="cur">${esc(opts.footer ?? `Amounts in ${currencySymbol()}.`)} Printed ${esc(dmyTime(new Date().toISOString()))}.</div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

// ── Discharge summary ───────────────────────────────────────────────────────────────────────────────────────

/** Text of a stored field: plain text, or a JSON list / string from the structured form. */
const fieldText = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(fieldText).filter(Boolean).join("\n");
  if (typeof v === "object") return Object.values(v as Record<string, unknown>).map(fieldText).filter(Boolean).join(" · ");
  return String(v).trim();
};

/**
 * Opens the discharge summary on the clinic letterhead (the one set for prescriptions) and starts the print dialog,
 * where it can also be saved as PDF. The print is recorded in the audit log.
 */
/** Printed labels of the discharge summary, per language. */
const DISCHARGE_TEXT = {
  en: { reason: "Reason for admission / presenting summary", diagnoses: "Diagnoses", procedures: "Procedures and treatments", course: "Treatment course",
    medicines: "Medicines on discharge", condition: "Condition at discharge", diet: "Diet and lifestyle", followup: "Follow-up plan",
    warnings: "Warnings and safety advice", remarks: "Remarks", patient: "Patient", number: "Patient number", dob: "Date of birth", sex: "Sex",
    admitted: "Admitted", discharged: "Discharged", attending: "Attending", signed: "Signed", date: "Date", signature: "Signature",
    estimated: (y: string) => `about ${y} (estimated)`, none: "No details recorded.", page: "Page", doc: "Discharge summary" },
  me: { reason: "Razlog prijema / prikaz stanja", diagnoses: "Dijagnoze", procedures: "Procedure i tretmani", course: "Tok liječenja",
    medicines: "Lijekovi pri otpustu", condition: "Stanje pri otpustu", diet: "Ishrana i način života", followup: "Plan kontrola",
    warnings: "Upozorenja i savjeti", remarks: "Napomene", patient: "Pacijent", number: "Broj pacijenta", dob: "Datum rođenja", sex: "Pol",
    admitted: "Primljen", discharged: "Otpušten", attending: "Ljekar", signed: "Potpisano", date: "Datum", signature: "Potpis",
    estimated: (y: string) => `oko ${y} (procjena)`, none: "Nema unesenih podataka.", page: "Strana", doc: "Otpusna lista" },
};

/**
 * Opens the discharge summary on the clinic letterhead (the one set for prescriptions) and starts the print dialog,
 * where it can also be saved as PDF. Title, opening and closing text come from the discharge template (Edit templates),
 * in English or Montenegrin. The print is recorded in the audit log.
 */
export function printDischarge(patient: Patient, d: Discharge, letterhead?: { letterhead: string; doctor: string } | null,
  template?: { title: string; intro: string; closing: string } | null, lang: Lang = "en") {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  const T = DISCHARGE_TEXT[lang];
  logPrint("DISCHARGE", { recordId: d.id, patientId: patient.patient_id, title: "Discharge summary" });
  const head = (letterhead?.letterhead ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const doc = (letterhead?.doctor ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const sections: [string, unknown][] = [
    [T.reason, d.admission_summary ?? d.reason], [T.diagnoses, d.diagnoses ?? d.final_diagnosis],
    [T.procedures, d.procedures_data ?? d.procedures], [T.course, d.treatment_course ?? d.clinical_course],
    [T.medicines, d.medicines ?? d.discharge_medicines], [T.condition, d.condition_at_discharge],
    [T.diet, d.diet_lifestyle], [T.followup, d.followup_plan], [T.warnings, d.warnings ?? d.warning_signs],
    [T.remarks, d.remarks],
  ];
  const para = (t?: string) => (t?.trim() ? `<p class="txt">${esc(t.trim()).replace(/\n/g, "<br>")}</p>` : "");
  const body = sections.map(([h, v]) => [h, fieldText(v)] as const).filter(([, v]) => v)
    .map(([h, v]) => `<section><h2>${esc(h)}</h2><div class="v">${esc(v).replace(/\n/g, "<br>")}</div></section>`).join("");
  const date = d.discharge_date ?? d.summary_date ?? d.created_at ?? new Date().toISOString();
  const footer = `${patient.uhid.split("/")[0]}-${patient.name} · ${T.doc} · ${T.page} `;
  const row = (k: string, v: string) => (v ? `<div><span>${esc(k)}</span>${esc(v)}</div>` : "");
  w.document.write(`<!doctype html><html lang="${lang === "me" ? "sr-Latn-ME" : "en"}"><head><meta charset="utf-8"><title>${esc(T.doc)} · ${esc(patient.name)}</title>
<style>
@page{size:A4;margin:14mm 14mm 16mm;@bottom-center{content:"${cssStr(footer)}" counter(page);font:10px Arial,sans-serif;color:#555}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12px/1.5 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;margin:0}
.lh{text-align:center;line-height:1.3;border-bottom:1px solid #808080;padding-bottom:8px;margin-bottom:12px}
${BRAND_CSS}
.lh .t1{font-size:16px;font-weight:700}.lnk{color:#0563c1;text-decoration:underline}.doc{margin-top:4px;font-weight:700}
h1{font-size:20px;margin:0 0 10px;text-align:center;letter-spacing:.3px}
.pat{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;border:1px solid #808080;padding:8px 10px;margin-bottom:14px}
.pat span{display:inline-block;min-width:110px;color:#555}
section{margin:0 0 10px;break-inside:avoid}h2{font-size:12.5px;margin:0 0 2px;color:#1f4d3a;text-transform:uppercase;letter-spacing:.4px}
.v{white-space:normal}.sign{margin-top:28px;display:flex;justify-content:space-between;align-items:flex-end}
.sign .line{border-top:1px solid #111;padding-top:3px;min-width:220px;text-align:center}
.txt{margin:0 0 12px}
</style></head><body>
${head.length ? `<div class="lh">${brandLogo()}${head.map((l, i) => `<div class="${i === 0 ? "t1" : ""}">${contactHtml(l)}</div>`).join("")}${doc.length ? `<div class="doc">${doc.map(esc).join("<br>")}</div>` : ""}</div>` : ""}
<h1>${esc(template?.title?.trim() || T.doc)}</h1>
<div class="pat">
  ${row(T.patient, patient.name)}${row(T.number, patient.uhid)}
  ${row(T.dob, patient.dob ? (patient.dob_estimated ? T.estimated(patient.dob.slice(0, 4)) : dmy(patient.dob)) : "")}${row(T.sex, patient.sex ?? "")}
  ${row(T.admitted, d.admission_date ? dmy(d.admission_date) : "")}${row(T.discharged, dmy(date))}
  ${row(T.attending, d.attending_provider ?? d.author_name ?? "")}${row(T.signed, d.signed_at ? dmyTime(d.signed_at) : "")}
</div>
${para(template?.intro)}
${body || `<p>${esc(T.none)}</p>`}
${para(template?.closing)}
<div class="sign"><div>${esc(T.date)}: ${esc(dmy(date))}</div><div class="line">${esc(d.author_name ?? "")}<br>${esc(T.signature)}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

/** A saved letter, as listed for the patient. */
export interface SavedLetter { id: string; letter_type: string | null; recipient: string | null; subject: string | null; body: string; created_at: string; author_name: string | null; language?: Lang | null }

const LETTER_TEXT = {
  en: { patient: "Patient", born: "born", number: "patient no.", date: "Date", signature: "Signature", page: "Page", doc: "Letter" },
  me: { patient: "Pacijent", born: "rođen/a", number: "broj pacijenta", date: "Datum", signature: "Potpis", page: "Strana", doc: "Pismo" },
};

/**
 * Opens a letter on the clinic letterhead (the one set for prescriptions) and starts the print dialog, where it can
 * also be saved as PDF, with labels in the language the letter was written in; the text is printed as it was written.
 */
export function printLetter(patient: Patient, l: SavedLetter, letterhead?: { letterhead: string; doctor: string } | null, lang: Lang = l.language ?? "en") {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  const T = LETTER_TEXT[lang];
  logPrint("LETTER", { recordId: l.id, patientId: patient.patient_id, title: l.subject || l.letter_type || "Letter" });
  const head = (letterhead?.letterhead ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const doc = (letterhead?.doctor ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const footer = `${patient.uhid.split("/")[0]}-${patient.name} · ${l.subject || T.doc} · ${T.page} `;
  const dob = patient.dob ? (patient.dob_estimated ? patient.dob.slice(0, 4) : dmy(patient.dob)) : "";
  const about = [patient.name, dob ? `${T.born} ${dob}` : "", `${T.number} ${patient.uhid}`].filter(Boolean).join(", ");
  const paras = l.body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  w.document.write(`<!doctype html><html lang="${lang === "me" ? "sr-Latn-ME" : "en"}"><head><meta charset="utf-8"><title>${esc(l.subject || T.doc)} · ${esc(patient.name)}</title>
<style>
@page{size:A4;margin:16mm 18mm 18mm;@bottom-center{content:"${cssStr(footer)}" counter(page);font:10px Arial,sans-serif;color:#555}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12.5px/1.55 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;margin:0}
.lh{text-align:center;line-height:1.3;border-bottom:1px solid #808080;padding-bottom:8px;margin-bottom:18px}
${BRAND_CSS}
.lh .t1{font-size:16px;font-weight:700}.lnk{color:#0563c1;text-decoration:underline}.doc{margin-top:4px;font-weight:700}
.meta{display:flex;justify-content:space-between;gap:24px;margin-bottom:16px}.to{white-space:pre-line}
.subj{font-weight:700;font-size:14px;margin:0 0 4px}.re{color:#444;margin:0 0 14px}
p{margin:0 0 10px}.sign{margin-top:36px;display:flex;justify-content:flex-end}
.sign .line{border-top:1px solid #111;padding-top:3px;min-width:220px;text-align:center}
</style></head><body>
${head.length ? `<div class="lh">${brandLogo()}${head.map((x, i) => `<div class="${i === 0 ? "t1" : ""}">${contactHtml(x)}</div>`).join("")}${doc.length ? `<div class="doc">${doc.map(esc).join("<br>")}</div>` : ""}</div>` : ""}
<div class="meta"><div class="to">${esc(l.recipient ?? "")}</div><div>${esc(T.date)}: ${esc(dmy(l.created_at))}</div></div>
${l.subject ? `<div class="subj">${esc(l.subject)}</div>` : ""}
<div class="re">${esc(T.patient)}: ${esc(about)}</div>
${paras}
<div class="sign"><div class="line">${esc(l.author_name ?? "")}<br>${esc(T.signature)}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}


const INVESTIGATION_TEXT = {
  en: { title: "INVESTIGATION REQUEST", patient: "Patient", born: "Date of birth", number: "Patient no.", sex: "Sex", test: "Investigation", type: "Type",
    reason: "Clinical information / reason", urgency: "Urgency", urgent: "URGENT", routine: "Routine", lab: "To", date: "Date", requestedBy: "Requested by", signature: "Signature", page: "Page",
    allergies: "Allergies" },
  me: { title: "UPUT ZA DIJAGNOSTIČKU PRETRAGU", patient: "Pacijent", born: "Datum rođenja", number: "Broj pacijenta", sex: "Pol", test: "Pretraga", type: "Vrsta",
    reason: "Klinički podaci / razlog", urgency: "Hitnost", urgent: "HITNO", routine: "Redovno", lab: "Za", date: "Datum", requestedBy: "Uputio", signature: "Potpis", page: "Strana",
    allergies: "Alergije" },
};

const RESULT_TEXT = {
  en: { title: "INVESTIGATION REPORT", titleAll: "INVESTIGATION RESULTS", patient: "Patient", born: "Date of birth", number: "Patient no.", sex: "Sex", allergies: "Allergies",
    test: "Investigation", type: "Type", lab: "Laboratory / centre", requested: "Requested", requestedBy: "requested by", resultDate: "Result date", result: "Result",
    abnormal: "Abnormal", normal: "Within normal limits", seeReport: "See the attached report", enteredBy: "Result entered by", reviewed: "Reviewed", notReviewed: "Not reviewed yet",
    report: "Attached report", period: "Period", none: "No investigation results.", signature: "Signature", doctor: "Doctor", page: "Page" },
  me: { title: "IZVJEŠTAJ O PRETRAZI", titleAll: "REZULTATI PRETRAGA", patient: "Pacijent", born: "Datum rođenja", number: "Broj pacijenta", sex: "Pol", allergies: "Alergije",
    test: "Pretraga", type: "Vrsta", lab: "Laboratorija / centar", requested: "Upućeno", requestedBy: "uputio", resultDate: "Datum nalaza", result: "Nalaz",
    abnormal: "Odstupa od normale", normal: "U granicama normale", seeReport: "Vidjeti priloženi nalaz", enteredBy: "Nalaz unio/la", reviewed: "Pregledano", notReviewed: "Još nije pregledano",
    report: "Priloženi nalaz", period: "Period", none: "Nema rezultata pretraga.", signature: "Potpis", doctor: "Doktor", page: "Strana" },
};

/**
 * Opens the results of one or more investigations on the clinic letterhead (one: "Investigation report"; several:
 * "Investigation results", optionally for a period) and starts the print dialog (also "Save as PDF"). Only results
 * (resulted or reviewed) are printed; the result text, lab and notes are printed as written.
 */
export function printInvestigationResults(patient: Patient, list: Investigation[], letterhead?: { letterhead: string; doctor: string } | null,
  lang: Lang = "en", period?: { from?: string; to?: string }) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  const T = RESULT_TEXT[lang];
  const results = list.filter(x => x.status === "RESULTED" || x.status === "REVIEWED");
  const one = results.length === 1 && !period;
  const title = one ? T.title : T.titleAll;
  logPrint("INVESTIGATION", { recordId: one ? results[0].id : undefined, patientId: patient.patient_id, title: one ? `Result: ${results[0].test_name}` : `Results (${results.length})` });
  const head = (letterhead?.letterhead ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const doc = (letterhead?.doctor ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const dob = patient.dob ? (patient.dob_estimated ? patient.dob.slice(0, 4) : dmy(patient.dob)) : "—";
  const allergies = (patient.allergies ?? []).map(a => a.allergen).join(", ");
  const row = (k: string, v: string) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  const footer = `${patient.uhid.split("/")[0]}-${patient.name} · ${title} · ${T.page} `;
  const block = (x: Investigation) => `<table class="res">
${row(T.test, `<b>${esc(x.test_name)}</b>`)}${x.investigation_type ? row(T.type, esc(x.investigation_type)) : ""}${x.lab ? row(T.lab, esc(x.lab)) : ""}
${row(T.requested, esc([dmy(x.requested_date ?? x.created_at ?? ""), x.ordered_by_name ? `${T.requestedBy} ${x.ordered_by_name}` : ""].filter(Boolean).join(" · ")))}
${x.result_date ? row(T.resultDate, esc(dmy(x.result_date))) : ""}
${row(T.result, `<span class="text">${esc(x.result_summary || T.seeReport)}</span>${x.abnormal_flag ? ` <span class="abn">${esc(T.abnormal)}</span>` : x.result_summary ? ` <span class="muted">(${esc(T.normal)})</span>` : ""}`)}
${x.document_id ? row(T.report, esc(x.document_title || x.document_file_name || "")) : ""}
${x.result_by_name ? row(T.enteredBy, esc(x.result_by_name)) : ""}
${row(T.reviewed, x.status === "REVIEWED" ? esc([x.reviewed_by_name, x.reviewed_at ? dmy(x.reviewed_at) : "", x.review_note].filter(Boolean).join(" · ")) : `<span class="muted">${esc(T.notReviewed)}</span>`)}
</table>`;
  const span = period && (period.from || period.to) ? `<p class="period">${esc(T.period)}: ${esc(period.from ? dmy(period.from) : "…")} – ${esc(period.to ? dmy(period.to) : "…")}</p>` : "";
  w.document.write(`<!doctype html><html lang="${lang === "me" ? "sr-Latn-ME" : "en"}"><head><meta charset="utf-8"><title>${esc(title)} · ${esc(patient.name)}</title>
<style>
@page{size:A4;margin:16mm 18mm 18mm;@bottom-center{content:"${cssStr(footer)}" counter(page);font:10px Arial,sans-serif;color:#555}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12.5px/1.55 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;margin:0}
.lh{text-align:center;line-height:1.3;border-bottom:1px solid #808080;padding-bottom:8px;margin-bottom:18px}
${BRAND_CSS}
.lh .t1{font-size:16px;font-weight:700}.lnk{color:#0563c1;text-decoration:underline}.doc{margin-top:4px;font-weight:700}
h1{font-size:16px;text-align:center;margin:0 0 6px;letter-spacing:.04em}.period{text-align:center;margin:0 0 12px;color:#444}
table{border-collapse:collapse;width:100%;margin-bottom:14px}th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top}th{width:32%;background:#f2f2f2;font-weight:600}
table.res{break-inside:avoid}.abn{color:#b00020;font-weight:700}.muted{color:#666}.text{white-space:pre-line}
.sign{margin-top:40px;display:flex;justify-content:flex-end}.sign .line{border-top:1px solid #111;padding-top:3px;min-width:220px;text-align:center}
</style></head><body>
${head.length ? `<div class="lh">${brandLogo()}${head.map((x, i) => `<div class="${i === 0 ? "t1" : ""}">${contactHtml(x)}</div>`).join("")}${doc.length ? `<div class="doc">${doc.map(esc).join("<br>")}</div>` : ""}</div>` : ""}
<h1>${esc(title)}</h1>${span}
<table>
${row(T.patient, esc(patient.name))}${row(T.number, esc(patient.uhid))}${row(T.born, esc(dob))}${patient.sex ? row(T.sex, esc(patient.sex)) : ""}
${allergies ? row(T.allergies, esc(allergies)) : ""}
</table>
${results.length ? results.map(block).join("") : `<p>${esc(T.none)}</p>`}
<div class="sign"><div class="line">${esc(T.doctor)} · ${esc(T.signature)}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}

/**
 * Opens an investigation request on the clinic letterhead, to hand to the laboratory or imaging centre, and starts the
 * print dialog (also "Save as PDF"). Labels are in the chosen language; the request text is printed as written.
 */
export function printInvestigationRequest(patient: Patient, inv: Investigation, letterhead?: { letterhead: string; doctor: string } | null, lang: Lang = "en") {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  const T = INVESTIGATION_TEXT[lang];
  logPrint("INVESTIGATION", { recordId: inv.id, patientId: patient.patient_id, title: inv.test_name });
  const head = (letterhead?.letterhead ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const doc = (letterhead?.doctor ?? "").split("\n").map(x => x.trim()).filter(Boolean);
  const dob = patient.dob ? (patient.dob_estimated ? patient.dob.slice(0, 4) : dmy(patient.dob)) : "—";
  const allergies = (patient.allergies ?? []).map(a => a.allergen).join(", ");
  const row = (k: string, v: string) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  const footer = `${patient.uhid.split("/")[0]}-${patient.name} · ${T.title} · ${T.page} `;
  w.document.write(`<!doctype html><html lang="${lang === "me" ? "sr-Latn-ME" : "en"}"><head><meta charset="utf-8"><title>${esc(T.title)} · ${esc(patient.name)}</title>
<style>
@page{size:A4;margin:16mm 18mm 18mm;@bottom-center{content:"${cssStr(footer)}" counter(page);font:10px Arial,sans-serif;color:#555}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12.5px/1.55 Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;margin:0}
.lh{text-align:center;line-height:1.3;border-bottom:1px solid #808080;padding-bottom:8px;margin-bottom:18px}
${BRAND_CSS}
.lh .t1{font-size:16px;font-weight:700}.lnk{color:#0563c1;text-decoration:underline}.doc{margin-top:4px;font-weight:700}
h1{font-size:16px;text-align:center;margin:0 0 14px;letter-spacing:.04em}
table{border-collapse:collapse;width:100%;margin-bottom:14px}th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top}th{width:32%;background:#f2f2f2;font-weight:600}
.urgent{color:#b00020;font-weight:700}.text{white-space:pre-line}
.sign{margin-top:40px;display:flex;justify-content:space-between;align-items:flex-end}.sign .line{border-top:1px solid #111;padding-top:3px;min-width:220px;text-align:center}
</style></head><body>
${head.length ? `<div class="lh">${brandLogo()}${head.map((x, i) => `<div class="${i === 0 ? "t1" : ""}">${contactHtml(x)}</div>`).join("")}${doc.length ? `<div class="doc">${doc.map(esc).join("<br>")}</div>` : ""}</div>` : ""}
<h1>${esc(T.title)}</h1>
<table>
${row(T.patient, esc(patient.name))}${row(T.number, esc(patient.uhid))}${row(T.born, esc(dob))}${patient.sex ? row(T.sex, esc(patient.sex)) : ""}
${allergies ? row(T.allergies, esc(allergies)) : ""}
</table>
<table>
${row(T.test, `<b>${esc(inv.test_name)}</b>`)}${inv.investigation_type ? row(T.type, esc(inv.investigation_type)) : ""}
${row(T.urgency, inv.urgency === "URGENT" ? `<span class="urgent">${esc(T.urgent)}</span>` : esc(T.routine))}
${inv.reason ? row(T.reason, `<span class="text">${esc(inv.reason)}</span>`) : ""}${inv.lab ? row(T.lab, esc(inv.lab)) : ""}
${row(T.date, esc(dmy(inv.requested_date ?? inv.created_at ?? "")))}
</table>
<div class="sign"><div>${esc(T.requestedBy)}: ${esc(inv.ordered_by_name ?? "")}</div><div class="line">${esc(T.signature)}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
  return true;
}
