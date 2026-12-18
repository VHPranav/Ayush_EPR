// Structured treatment plan (patient > More > Treatment plan). Saved as a signed clinical record, linked to the
// doctor's and the Ayurveda assessment it was made from. Shared by the page, the Patient record and the summary.
import { fmtDate } from "@/lib/format";

/** Clinical record section of a treatment plan. */
export const TREATMENT_PLAN_SECTION = "TREATMENT_PLAN";

export const PLAN_STATUSES = ["Active", "On hold", "Completed"] as const;

/** One therapy in a part of the plan. */
export interface PlanItem { name: string; frequency: string; duration: string; notes: string }

/** The therapy parts of the plan; `categories` are the Treatment master categories offered in that part. */
export const PLAN_PARTS = [
  { key: "panchakarma", label: "Panchakarma", categories: ["panchakarma"] },
  { key: "yoga", label: "Yoga", categories: ["yoga"] },
  { key: "physio", label: "Physiotherapy", categories: ["physiotherapy", "physio"] },
  { key: "speech", label: "Speech therapy", categories: ["speech therapy", "speech"] },
  { key: "neuro", label: "Neuro-rehabilitation", categories: ["neuro-rehabilitation", "neuro rehabilitation", "neuro-rehab", "neuro"] },
] as const;
export type PlanPartKey = (typeof PLAN_PARTS)[number]["key"];

/** The assessments the plan was made from, copied in at save time so the plan still reads right later. */
export interface PlanBasis {
  assessmentId?: string; assessmentAt?: string; diagnosis?: string;
  ayurvedaId?: string; ayurvedaAt?: string; prakriti?: string; vikriti?: string; ayurvedaDiagnosis?: string;
}

/** Doctor's review of the plan (Review plan): saved on the plan version it produced. */
export const REVIEW_DECISIONS = ["Continue", "Modify", "Stop"] as const;
export const REVIEW_PROGRESS = ["Better", "Same", "Worse"] as const;
export interface PlanReview {
  decision: (typeof REVIEW_DECISIONS)[number];
  progress: (typeof REVIEW_PROGRESS)[number];
  note: string;
  /** The plan version that was reviewed. */
  reviewedId?: string; reviewedAt?: string;
}

export interface TreatmentPlan extends Record<PlanPartKey, PlanItem[]> {
  basedOn: PlanBasis;
  diet: string; lifestyle: string; goals: string; reviewDate: string; status: string;
  review?: PlanReview;
}

/** "Modified · Better — note" */
export const reviewText = (r: PlanReview) =>
  `${r.decision === "Modify" ? "Modified" : r.decision === "Stop" ? "Stopped" : "Continued"} · progress ${r.progress.toLowerCase()}${r.note ? ` — ${r.note}` : ""}`;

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
    panchakarma: items(p.panchakarma), yoga: items(p.yoga), physio: items(p.physio), speech: items(p.speech), neuro: items(p.neuro),
    diet: p.diet ?? "", lifestyle: p.lifestyle ?? "", goals: p.goals ?? "", reviewDate: p.reviewDate ?? "", status: p.status ?? "Active",
    ...(p.review?.decision ? { review: p.review } : {}),
  };
}

/** What changed from the previous plan version to this one, one line each ("+ added", "− removed", "~ changed"). */
export function planChanges(prevPayload: unknown, payload: unknown): string[] {
  const a = readPlan(prevPayload), b = readPlan(payload);
  const out: string[] = [];
  const key = (i: PlanItem) => i.name.trim().toLowerCase();
  for (const { key: part, label } of PLAN_PARTS) {
    const before = a[part].filter(i => i.name.trim()), after = b[part].filter(i => i.name.trim());
    for (const i of after) {
      const old = before.find(o => key(o) === key(i));
      if (!old) { out.push(`+ ${label}: ${itemText(i)}`); continue; }
      const diffs = (["frequency", "duration", "notes"] as const)
        .filter(k => (old[k] ?? "").trim() !== (i[k] ?? "").trim())
        .map(k => `${k} ${(old[k] ?? "").trim() || "—"} → ${(i[k] ?? "").trim() || "—"}`);
      if (diffs.length) out.push(`~ ${label}: ${i.name.trim()}: ${diffs.join(", ")}`);
    }
    for (const o of before) if (!after.some(i => key(i) === key(o))) out.push(`− ${label}: ${o.name.trim()}`);
  }
  for (const [k, label] of [["diet", "Diet"], ["lifestyle", "Lifestyle"], ["goals", "Goals"]] as const) {
    if (a[k].trim() !== b[k].trim()) out.push(`~ ${label} ${!a[k].trim() ? "added" : !b[k].trim() ? "removed" : "changed"}`);
  }
  if (a.status !== b.status) out.push(`~ Status: ${a.status} → ${b.status}`);
  if (a.reviewDate !== b.reviewDate) out.push(`~ Next review: ${a.reviewDate ? fmtDate(a.reviewDate) : "—"} → ${b.reviewDate ? fmtDate(b.reviewDate) : "—"}`);
  if ((a.basedOn.assessmentId ?? "") !== (b.basedOn.assessmentId ?? "") || (a.basedOn.ayurvedaId ?? "") !== (b.basedOn.ayurvedaId ?? "")) {
    out.push("~ Linked to a newer assessment");
  }
  return out;
}

/** The plan version saved just before this one (records newest first), or undefined for the first plan. */
export function previousPlan<T extends { record_id: string; section: string; created_at: string }>(records: T[], r: T): T | undefined {
  return records
    .filter(x => x.section === TREATMENT_PLAN_SECTION && x.created_at < r.created_at)
    .sort((x, y) => (x.created_at < y.created_at ? 1 : -1))[0];
}

/** Label / text rows of a saved plan for read-only views; empty parts are left out. With the previous version's
 *  payload, a "Changes" row lists what this version changed. */
export function planRows(payload: unknown, prevPayload?: unknown): [string, string][] {
  const p = readPlan(payload);
  const b = p.basedOn;
  const basis = [b.diagnosis && `Diagnosis: ${b.diagnosis}`, b.prakriti && `Prakriti: ${b.prakriti}`, b.vikriti && `Vikriti: ${b.vikriti}`, b.ayurvedaDiagnosis && `Ayurvedic diagnosis: ${b.ayurvedaDiagnosis}`].filter(Boolean).join("\n");
  const rows: [string, string][] = [
    ["Doctor review", p.review ? reviewText(p.review) : ""],
    ...(prevPayload !== undefined ? [["Changes", planChanges(prevPayload, payload).join("\n") || "No change to the plan"] as [string, string]] : []),
    ["Based on", basis],
    ...PLAN_PARTS.map(({ key, label }): [string, string] => [label, p[key].filter(i => i.name.trim()).map(i => `• ${itemText(i)}`).join("\n")]),
    ["Diet", p.diet], ["Lifestyle", p.lifestyle], ["Goals", p.goals],
    ["Review date", p.reviewDate ? fmtDate(p.reviewDate) : ""], ["Status", p.status],
  ];
  return rows.filter(([, v]) => v?.trim());
}
