// Reads a table from a CSV or Excel (.xlsx) file in the browser, without any library: used to import patients from the
// clinic's previous EPR. Returns the rows as arrays of text; the first non-empty row is usually the header.

/** Splits CSV text; the separator (comma, semicolon or tab, as European Excel often uses ";") is detected. */
export function parseCsv(input: string): string[][] {
  const textIn = input.replace(/^﻿/, "");
  const firstLine = textIn.slice(0, textIn.search(/\r?\n|$/));
  const sep = [";", "\t", ","].map(s => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (quoted) {
      if (ch === '"' && textIn[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && textIn[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

// ── .xlsx: a zip of XML files ────────────────────────────────────────────────

async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf), bytes = new Uint8Array(buf), files = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not a valid Excel (.xlsx) file");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()));
  }
  return files;
}

const xml = (data: Uint8Array | undefined) => (data ? new DOMParser().parseFromString(new TextDecoder().decode(data), "application/xml") : null);
const colIndex = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of an .xlsx file. Numbers stay as written by Excel (dates as day numbers: see `excelDate`). */
export async function parseXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf);
  const shared = [...(xml(files.get("xl/sharedStrings.xml"))?.getElementsByTagName("si") ?? [])].map(si => [...si.getElementsByTagName("t")].map(t => t.textContent ?? "").join(""));
  // The first sheet in the workbook's order, found through its relationship id.
  const wb = xml(files.get("xl/workbook.xml"));
  const rels = xml(files.get("xl/_rels/workbook.xml.rels"));
  const rid = wb?.getElementsByTagName("sheet")[0]?.getAttribute("r:id");
  const target = [...(rels?.getElementsByTagName("Relationship") ?? [])].find(r => r.getAttribute("Id") === rid)?.getAttribute("Target");
  const sheetName = target ? "xl/" + target.replace(/^\/?xl\//, "") : [...files.keys()].filter(k => k.startsWith("xl/worksheets/")).sort()[0];
  const sheet = xml(files.get(sheetName ?? ""));
  if (!sheet) throw new Error("No sheet found in this Excel file");
  const rows: string[][] = [];
  for (const r of [...sheet.getElementsByTagName("row")]) {
    const row: string[] = [];
    for (const c of [...r.getElementsByTagName("c")]) {
      const t = c.getAttribute("t"), ref = c.getAttribute("r");
      const raw = c.getElementsByTagName("v")[0]?.textContent ?? "";
      const value = t === "s" ? shared[Number(raw)] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent ?? "").join("") : raw;
      const i = ref ? colIndex(ref) : row.length;
      while (row.length < i) row.push("");
      row[i] = value;
    }
    if (row.some(x => x.trim())) rows.push(row);
  }
  return rows;
}

/** An Excel day number (e.g. 45366) as YYYY-MM-DD; other text is returned unchanged. */
export function excelDate(v: string) {
  if (!/^\d{4,5}(\.\d+)?$/.test(v.trim())) return v;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Reads a CSV, TXT or XLSX file into rows. */
export async function readTable(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) return parseXlsx(await file.arrayBuffer());
  if (/\.xls$/i.test(file.name)) throw new Error("Old .xls files cannot be read: open it in Excel and save it as .xlsx or CSV");
  const buf = await file.arrayBuffer();
  // UTF-8 first; an old Windows export that is not valid UTF-8 is read as Central European (Windows-1250).
  try { return parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(buf)); }
  catch { return parseCsv(new TextDecoder("windows-1250").decode(buf)); }
}
