// Structured treatment plan (patient > More > Treatment plan). Saved as a signed clinical record, linked to the
// doctor's and the Ayurveda assessment it was made from. Shared by the page, the Patient record and the summary.
import { fmtDate } from "@/lib/format";

/** Clinical record section of a treatment plan. */
export const TREATMENT_PLAN_SECTION = "TREATMENT_PLAN";

export const PLAN_STATUSES = ["Active", "On hold", "Completed"] as const;

/** One therapy in a part of the plan. */
export interface PlanItem { name: string; frequency: string; duration: string; notes: string }

/** The therapy parts of the plan; `categories` are the Treatment Master categories offered in that part. */
export const PLAN_PARTS = [
  { key: "panchakarma", label: "Panchakarma", categories: ["panchakarma"] },
  { key: "yoga", label: "Yoga", categories: ["yoga"] },
  { key: "physio", label: "Physiotherapy", categories: ["physiotherapy", "physio"] },
] as const;
export type PlanPartKey = (typeof PLAN_PARTS)[number]["key"];

/** The assessments the plan was made from, copied in at save time so the plan still reads right later. */
export interface PlanBasis {
  assessmentId?: string; assessmentAt?: string; diagnosis?: string;
  ayurvedaId?: string; ayurvedaAt?: string; prakriti?: string; vikriti?: string; ayurvedaDiagnosis?: string;
}

export interface TreatmentPlan extends Record<PlanPartKey, PlanItem[]> {
  basedOn: PlanBasis;
  diet: string; lifestyle: string; goals: string; reviewDate: string; status: string;
}

export const blankItem = (): PlanItem => ({ name: "", frequency: "", duration: "", notes: "" });

/** "Abhyanga · daily · 7 days — note" */
export const itemText = (i: PlanItem) =>
  [i.name, i.frequency, i.duration].filter(s => s?.trim()).join(" · ") + (i.notes?.trim() ? ` — ${i.notes.trim()}` : "");

/** A saved plan's payload, with every part present. */
export function readPlan(payload: unknown): TreatmentPlan {
  const p = (payload ?? {}) as Partial<TreatmentPlan>;
  const items = (v: unknown) => (Array.isArray(v) ? (v as Partial<PlanItem>[]).map(i => ({ ...blankItem(), ...i })) : []);
  return {
    basedOn: p.basedOn ?? {},
    panchakarma: items(p.panchakarma), yoga: items(p.yoga), physio: items(p.physio),
    diet: p.diet ?? "", lifestyle: p.lifestyle ?? "", goals: p.goals ?? "", reviewDate: p.reviewDate ?? "", status: p.status ?? "Active",
  };
}

/** Label / text rows of a saved plan for read-only views; empty parts are left out. */
export function planRows(payload: unknown): [string, string][] {
  const p = readPlan(payload);
  const b = p.basedOn;
  const basis = [b.diagnosis && `Diagnosis: ${b.diagnosis}`, b.prakriti && `Prakriti: ${b.prakriti}`, b.vikriti && `Vikriti: ${b.vikriti}`, b.ayurvedaDiagnosis && `Ayurvedic diagnosis: ${b.ayurvedaDiagnosis}`].filter(Boolean).join("\n");
  const rows: [string, string][] = [
    ["Based on", basis],
    ...PLAN_PARTS.map(({ key, label }): [string, string] => [label, p[key].filter(i => i.name.trim()).map(i => `• ${itemText(i)}`).join("\n")]),
    ["Diet", p.diet], ["Lifestyle", p.lifestyle], ["Goals", p.goals],
    ["Review date", p.reviewDate ? fmtDate(p.reviewDate) : ""], ["Status", p.status],
  ];
  return rows.filter(([, v]) => v?.trim());
}
