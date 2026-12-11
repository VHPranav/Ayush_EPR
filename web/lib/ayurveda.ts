// Structured Ayurveda assessment fields shared by the Doctor page (entry) and the Patient record (display).

/** Ashtavidha Pariksha — the eightfold examination, one box each (stored in payload.ashtavidhaParts). */
export const ASHTAVIDHA = [
  ["nadi", "Nadi (pulse)"], ["mutra", "Mutra (urine)"], ["mala", "Mala (stool)"], ["jihwa", "Jihwa (tongue)"],
  ["shabda", "Shabda (voice / speech)"], ["sparsha", "Sparsha (touch / skin)"], ["drik", "Drik (eyes)"], ["akriti", "Akriti (build / appearance)"],
] as const;
export type AshtavidhaKey = (typeof ASHTAVIDHA)[number][0];

/** Clinical record section of the Ayurveda assessment tab. */
export const AYURVEDA_SECTION = "AYURVEDA_ASSESSMENT";

export const PRAKRITI = ["Vata", "Pitta", "Kapha", "Vata-Pitta", "Pitta-Kapha", "Vata-Kapha", "Tridoshic"];
export const AGNI = ["Sama", "Manda", "Tikshna", "Vishama"];
export const AMA = ["Present", "Absent", "Uncertain"];
export const KOSHTA = ["Mridu (soft)", "Madhyama (moderate)", "Krura (hard)"];
export const OJAS = ["Normal", "Ojo-kshaya (depleted)", "Ojo-visramsa (displaced)", "Ojo-vyapat (vitiated)"];
export const NIDRA = ["Normal", "Anidra / insufficient", "Disturbed / interrupted", "Atinidra / excessive", "Daytime sleep"];

/** Labelled Ayurveda details of a saved assessment, in display order (empty ones left out). */
export function ayurvedaRows(p: { koshta?: string; dhatu?: string; srotas?: string; ojas?: string; nidra?: string; ashtavidhaParts?: Partial<Record<AshtavidhaKey, string>> }) {
  const parts = p.ashtavidhaParts ?? {};
  const rows: [string, string | undefined][] = [
    ...ASHTAVIDHA.map(([k, label]): [string, string | undefined] => [label, parts[k]]),
    ["Koshta", p.koshta], ["Dhatu", p.dhatu], ["Srotas", p.srotas], ["Ojas", p.ojas], ["Nidra (sleep)", p.nidra],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]?.trim());
}

/** Rows of a saved Ayurveda assessment, for this page and the Clinical history summary. */
export function ayurvedaSummaryRows(r: { payload: unknown }): [string, string][] {
  const p = (r.payload ?? {}) as Record<string, string | undefined> & { ashtavidhaParts?: Partial<Record<AshtavidhaKey, string>> };
  const head: [string, string | undefined][] = [["Prakriti", p.prakriti], ["Vikriti", p.vikriti], ["Agni", p.agni], ["Ama", p.ama]];
  const tail: [string, string | undefined][] = [["Examination notes", p.ashtavidha], ["Ayurvedic diagnosis / assessment", p.ayurvedaDiagnosis]];
  return [...head, ...ayurvedaRows(p), ...tail].filter((x): x is [string, string] => !!x[1]?.trim());
}
