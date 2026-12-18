"use client";
// Import patients from the clinic's previous EPR (a CSV or Excel export), and export the patient list.
// The file is read in the browser; its columns are matched to the EPR fields (guessed from the headers, English or
// Montenegrin), every row is checked by the server first, and only then imported. Old patient numbers are kept.
import { useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { api, download } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { excelDate, readTable } from "@/lib/spreadsheet";
import { useToast } from "@/lib/toast";
import { Button, Card, Empty, PageHead, Pill, Select } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

type Field = "uhid" | "name" | "first" | "last" | "dob" | "sex" | "phone" | "email" | "address" | "nationality" | "blood" | "insurance" | "emergency" | "referral" | "physician" | "allergies" | "registeredAt";

/** EPR fields and the header words that usually mean them (lower case; English and Montenegrin). */
const FIELDS: { key: Field; label: string; hint?: string; words: string[] }[] = [
  { key: "uhid", label: "Patient number", hint: "kept as it is, e.g. 1054/2025", words: ["patient number", "patient no", "uhid", "id", "broj", "broj pacijenta", "reg no", "regn no", "registration number", "file number", "karton"] },
  { key: "name", label: "Full name", hint: "or first and last name below", words: ["name", "full name", "patient", "patient name", "ime i prezime", "pacijent", "pat ime"] },
  { key: "first", label: "First name", words: ["first name", "given name", "firstname", "ime"] },
  { key: "last", label: "Last name", words: ["last name", "surname", "family name", "lastname", "prezime"] },
  { key: "dob", label: "Date of birth", words: ["date of birth", "dob", "birth date", "birthdate", "born", "datum rođenja", "datum rodjenja", "rođen", "rodjen"] },
  { key: "sex", label: "Sex", words: ["sex", "gender", "pol", "spol"] },
  { key: "phone", label: "Phone", words: ["phone", "telephone", "mobile", "tel", "telefon", "mob", "mobilni", "phone number", "broj telefona"] },
  { key: "email", label: "Email", words: ["email", "e-mail", "mail", "e-pošta", "email address"] },
  { key: "address", label: "Address", words: ["address", "adresa", "street", "city", "grad", "mjesto"] },
  { key: "nationality", label: "Nationality", words: ["nationality", "country", "državljanstvo", "drzavljanstvo", "država", "drzava"] },
  { key: "blood", label: "Blood group", words: ["blood group", "blood", "krvna grupa"] },
  { key: "insurance", label: "Payment type", words: ["payment type", "insurance", "osiguranje", "payer"] },
  { key: "emergency", label: "Emergency contact", words: ["emergency contact", "emergency", "kontakt", "hitni kontakt"] },
  { key: "referral", label: "Referral source", words: ["referral", "referral source", "referred by", "source", "preporuka"] },
  { key: "physician", label: "Primary physician", words: ["physician", "doctor", "primary physician", "doktor", "ljekar", "lekar"] },
  { key: "allergies", label: "Allergies", words: ["allergies", "allergy", "alergije", "alergija"] },
  { key: "registeredAt", label: "Registered on", hint: "the date they first came", words: ["registered on", "registered", "registration date", "first visit", "date", "datum", "datum upisa", "created"] },
];

interface Checked { line: number; row: Record<string, string>; errors: string[]; warnings: string[] }
interface Result { summary: { total: number; ready: number; withErrors: number; withWarnings: number; imported?: number; allergies?: number }; rows: Checked[] }

const norm = (s: string) => s.toLowerCase().replace(/[_.:*#]/g, " ").replace(/\s+/g, " ").trim();

/** Guesses which file column holds each field from the header row. */
function guess(headers: string[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  const used = new Set<number>();
  // Exact header matches first, then headers that contain a word, so "Ime" does not steal "Ime i prezime".
  for (const pass of ["exact", "contains"] as const) {
    for (const f of FIELDS) {
      if (out[f.key] !== undefined) continue;
      const i = headers.findIndex((h, j) => !used.has(j) && (pass === "exact" ? f.words.includes(norm(h)) : f.words.some(w => w.length > 3 && norm(h).includes(w))));
      if (i >= 0) { out[f.key] = i; used.add(i); }
    }
  }
  if (out.name !== undefined && (out.first !== undefined || out.last !== undefined)) { delete out.first; delete out.last; }
  return out;
}

export default function PatientImportPage() {
  return (
    <>
      <PageHead title="Import & export patients" subtitle="Bring the patient list over from the previous EPR (CSV or Excel), or download every patient as a spreadsheet." />
      <ExportCard />
      <ImportCard />
    </>
  );
}

function ExportCard() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function exportAll() {
    setBusy(true);
    try { await download("/api/patients/export", `patients_${new Date().toISOString().slice(0, 10)}.csv`); }
    catch (e) { toast(errMsg(e)); }
    finally { setBusy(false); }
  }
  function template() {
    const header = FIELDS.filter(f => f.key !== "first" && f.key !== "last").map(f => f.label).join(",");
    const blob = new Blob(["﻿" + header + "\r\n"], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "patients_template.csv" });
    a.click();
    URL.revokeObjectURL(a.href);
  }
  return (
    <Card title="Export patients">
      <p className="mb-4 mt-0 text-sm text-ink-2">Every patient as a CSV file that opens in Excel: number, name, date of birth, contact details, allergies and the date they were registered. The same columns can be imported again.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={exportAll} disabled={busy}><Download size={16} /> {busy ? "Preparing…" : "Export all patients (CSV)"}</Button>
        <Button onClick={template}><FileSpreadsheet size={16} /> Empty template</Button>
      </div>
    </Card>
  );
}

function ImportCard() {
  const toast = useToast();
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Partial<Record<Field, number>>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [check, setCheck] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);

  const headers = table[0] ?? [];
  const body = hasHeader ? table.slice(1) : table;
  const columns = Math.max(0, ...table.slice(0, 50).map(r => r.length));
  const colName = (i: number) => (hasHeader && headers[i]?.trim() ? headers[i] : `Column ${i + 1}`);

  async function pick(file: File | undefined) {
    if (!file) return;
    setCheck(null); setDone(null);
    try {
      const rows = await readTable(file);
      if (!rows.length) return toast("The file is empty");
      setFileName(file.name); setTable(rows); setHasHeader(true); setMap(guess(rows[0]));
    } catch (e) { toast(errMsg(e)); }
  }

  /** The rows to send: each mapped column's text; first + last name joined when there is no full-name column. */
  function rowsToSend() {
    const cell = (r: string[], f: Field) => (map[f] === undefined ? "" : (r[map[f]!] ?? "").trim());
    return body.map(r => {
      const out: Record<string, string> = {};
      for (const f of FIELDS) if (f.key !== "first" && f.key !== "last") out[f.key] = cell(r, f.key);
      if (!out.name) out.name = [cell(r, "first"), cell(r, "last")].filter(Boolean).join(" ");
      for (const k of ["dob", "registeredAt"]) out[k] = excelDate(out[k]);
      return out;
    });
  }

  async function run(dryRun: boolean) {
    if (map.name === undefined && map.first === undefined && map.last === undefined) return toast("Choose the column with the patient's name");
    if (!dryRun && !await askConfirm(`Import ${check?.summary.ready ?? 0} patients into the EPR? Rows with a problem are left out.`)) return;
    setBusy(true);
    try {
      const r = await api<Result>("/api/patients/import", { body: { rows: rowsToSend(), dryRun, skipDuplicates } });
      if (dryRun) setCheck(r);
      else { setDone(r); setCheck(null); toast(`${r.summary.imported} patients imported`); }
    } catch (e) { toast(errMsg(e)); }
    finally { setBusy(false); }
  }

  const setField = (f: Field, v: string) => { setMap(m => { const n = { ...m }; if (v === "") delete n[f]; else n[f] = Number(v); return n; }); setCheck(null); };
  const shown = (done ?? check)?.rows.filter(x => !onlyProblems || x.errors.length || x.warnings.length) ?? [];

  return (
    <Card title="Import from the previous EPR">
      <ol className="mt-0 mb-4 pl-5 text-sm text-ink-2">
        <li>In the old system, export the patient list to Excel or CSV (one patient per row).</li>
        <li>Choose the file here and check that each EPR field below points to the right column.</li>
        <li>Press <b>Check file</b>: nothing is saved yet. Then <b>Import</b>. Patient numbers from the old system are kept.</li>
      </ol>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line-strong bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle">
        <Upload size={16} /> {fileName ? "Choose another file" : "Choose file (CSV or Excel .xlsx)"}
        <input type="file" accept=".csv,.txt,.xlsx" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {fileName && <span className="ml-3 text-sm text-muted">{fileName} · {body.length} rows</span>}

      {table.length > 0 && !done && (
        <>
          <label className="mt-4 flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={hasHeader} onChange={e => { setHasHeader(e.target.checked); setMap(e.target.checked ? guess(table[0]) : {}); setCheck(null); }} className="h-4 w-4 accent-[var(--color-brand)]" />
            The first row holds the column names
          </label>

          <h4 className="mb-2 mt-5 text-sm font-semibold text-ink">Match the columns</h4>
          <div className="grid grid-cols-1 gap-x-5 gap-y-2 md:grid-cols-2 xl:grid-cols-3">
            {FIELDS.map(f => (
              <label key={f.key} className="block text-sm">
                <span className="text-ink-2">{f.label}{f.hint && <span className="text-muted"> · {f.hint}</span>}</span>
                <Select value={map[f.key] ?? ""} onChange={e => setField(f.key, e.target.value)} className="mt-1">
                  <option value="">— not in the file —</option>
                  {Array.from({ length: columns }, (_, i) => <option key={i} value={i}>{colName(i)}{body[0]?.[i] ? ` (e.g. ${body[0][i].slice(0, 30)})` : ""}</option>)}
                </Select>
              </label>
            ))}
          </div>

          <h4 className="mb-2 mt-5 text-sm font-semibold text-ink">First rows of the file</h4>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-subtle text-muted"><tr>{Array.from({ length: columns }, (_, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">{colName(i)}</th>)}</tr></thead>
              <tbody>{body.slice(0, 5).map((r, j) => <tr key={j} className="border-t border-line">{Array.from({ length: columns }, (_, i) => <td key={i} className="whitespace-nowrap px-3 py-2 text-ink-2">{r[i] ?? ""}</td>)}</tr>)}</tbody>
            </table>
          </div>

          <label className="mt-4 flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={skipDuplicates} onChange={e => { setSkipDuplicates(e.target.checked); setCheck(null); }} className="h-4 w-4 accent-[var(--color-brand)]" />
            Leave out patients who are already in the EPR (same name and date of birth, or same phone)
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => run(true)} disabled={busy}>{busy && !check ? "Checking…" : "Check file"}</Button>
            {check && <Button variant="primary" onClick={() => run(false)} disabled={busy || !check.summary.ready}>{busy ? "Importing…" : `Import ${check.summary.ready} patients`}</Button>}
          </div>
        </>
      )}

      {(check || done) && (
        <div className="mt-5">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            {done ? <Pill>{done.summary.imported} imported</Pill> : <Pill>{check!.summary.ready} ready to import</Pill>}
            {(done ?? check)!.summary.withErrors > 0 && <Pill tone="red">{(done ?? check)!.summary.withErrors} left out</Pill>}
            {(done ?? check)!.summary.withWarnings > 0 && <Pill tone="amber">{(done ?? check)!.summary.withWarnings} with a note</Pill>}
            {done?.summary.allergies ? <Pill tone="sky">{done.summary.allergies} {done.summary.allergies === 1 ? "allergy" : "allergies"} added</Pill> : null}
            <label className="ml-auto flex items-center gap-2 text-ink-2">
              <input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" /> Only rows with a problem
            </label>
          </div>
          {shown.length ? (
            <div className="max-h-[480px] overflow-auto rounded-xl border border-line">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-subtle text-xs text-muted"><tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Number</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Born</th><th className="px-3 py-2">Phone</th><th className="px-3 py-2">Result</th></tr></thead>
                <tbody>
                  {shown.slice(0, 1000).map(x => (
                    <tr key={x.line} className="border-t border-line align-top">
                      <td className="px-3 py-2 text-muted">{x.line + (hasHeader ? 1 : 0)}</td>
                      <td className="px-3 py-2">{x.row.uhid || <span className="text-muted">new</span>}</td>
                      <td className="px-3 py-2 text-ink">{x.row.name}</td>
                      <td className="px-3 py-2">{x.row.dob}</td>
                      <td className="px-3 py-2">{x.row.phone}</td>
                      <td className="px-3 py-2">
                        {x.errors.length ? <span className="text-danger">{x.errors.join("; ")}</span> : <span className="text-good">{done ? "Imported" : "OK"}</span>}
                        {x.warnings.length > 0 && <div className="text-warn">{x.warnings.join("; ")}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No rows with a problem.</Empty>}
          {done && <Button className="mt-4" onClick={() => { setDone(null); setTable([]); setFileName(""); }}>Import another file</Button>}
        </div>
      )}
    </Card>
  );
}
