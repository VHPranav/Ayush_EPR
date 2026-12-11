// Kinds of treatment session and the fields each kind records (saved in treatment_sessions.details).
// Keep in step with SESSION_TYPES / SESSION_DETAIL_FIELDS in server/validation.js.

export type SessionType = "PANCHAKARMA" | "YOGA" | "PHYSIOTHERAPY" | "OTHER";

export const SESSION_TYPES: { value: SessionType; label: string }[] = [
  { value: "PANCHAKARMA", label: "Panchakarma" },
  { value: "YOGA", label: "Yoga" },
  { value: "PHYSIOTHERAPY", label: "Physiotherapy" },
  { value: "OTHER", label: "Other" },
];

export const sessionTypeLabel = (t: string | null | undefined) => SESSION_TYPES.find(x => x.value === t)?.label ?? "Other";

export type DetailField = { key: string; label: string; kind: "text" | "area" | "pain"; placeholder?: string };

export const SESSION_FIELDS: Partial<Record<SessionType, DetailField[]>> = {
  YOGA: [
    { key: "asanas", label: "Asanas", kind: "area", placeholder: "Postures practised, holds, repetitions…" },
    { key: "pranayama", label: "Pranayama", kind: "area", placeholder: "Breathing practices and rounds…" },
    { key: "meditation", label: "Meditation / relaxation", kind: "area", placeholder: "Yoga nidra, meditation, relaxation…" },
    { key: "modifications", label: "Modifications / contraindications", kind: "area", placeholder: "Props used, postures avoided and why…" },
    { key: "homePractice", label: "Home practice given", kind: "area" },
  ],
  PHYSIOTHERAPY: [
    { key: "bodyRegion", label: "Body region", kind: "text", placeholder: "e.g. lumbar spine, right knee" },
    { key: "painBefore", label: "Pain before (0–10)", kind: "pain" },
    { key: "painAfter", label: "Pain after (0–10)", kind: "pain" },
    { key: "rangeOfMotion", label: "Range of motion / measurements", kind: "area", placeholder: "e.g. knee flexion 95°, SLR 60°" },
    { key: "techniques", label: "Techniques used", kind: "area", placeholder: "Exercise, manual therapy, electrotherapy, taping…" },
    { key: "exercises", label: "Exercises given (sets / reps)", kind: "area" },
    { key: "homeProgramme", label: "Home exercise programme", kind: "area" },
    { key: "functionalProgress", label: "Functional progress", kind: "area", placeholder: "Walking, stairs, sitting tolerance…" },
  ],
};

export type SessionDetails = Record<string, string>;

/** The details of a saved session as form values (pain scores as text). */
export function detailsForm(details: Record<string, unknown> | null | undefined): SessionDetails {
  const out: SessionDetails = {};
  for (const [k, v] of Object.entries(details ?? {})) if (v != null) out[k] = String(v);
  return out;
}

/** Only the filled-in fields of the chosen type, ready to send. */
export function detailsPayload(type: string, form: SessionDetails): Record<string, string | number> | null {
  const out: Record<string, string | number> = {};
  for (const f of SESSION_FIELDS[type as SessionType] ?? []) {
    const v = (form[f.key] ?? "").trim();
    if (v) out[f.key] = f.kind === "pain" ? Number(v) : v;
  }
  return Object.keys(out).length ? out : null;
}

/** A problem with the pain scores, or null. */
export function detailsProblem(type: string, form: SessionDetails): string | null {
  for (const f of SESSION_FIELDS[type as SessionType] ?? []) {
    const v = (form[f.key] ?? "").trim();
    if (f.kind === "pain" && v && !/^(10|[0-9])$/.test(v)) return `${f.label}: give a whole number from 0 to 10`;
  }
  return null;
}

/** Saved details as label/value rows for display, in the type's field order. */
export function detailRows(type: string | null | undefined, details: Record<string, unknown> | null | undefined): [string, string][] {
  if (!details) return [];
  return (SESSION_FIELDS[type as SessionType] ?? [])
    .filter(f => details[f.key] != null && String(details[f.key]).trim() !== "")
    .map(f => [f.label.replace(" (0–10)", ""), f.kind === "pain" ? `${details[f.key]}/10` : String(details[f.key])]);
}

/** A sensible type for a new session: from the therapy's Treatment Master category, else the user's therapist role. */
export function guessSessionType(category: string | null | undefined, roles: string[]): SessionType | "" {
  const c = (category ?? "").toLowerCase();
  if (c.includes("panchakarma")) return "PANCHAKARMA";
  if (c.includes("yoga")) return "YOGA";
  if (c.includes("physio")) return "PHYSIOTHERAPY";
  if (roles.includes("YOGA_THERAPIST")) return "YOGA";
  if (roles.includes("PHYSIOTHERAPIST")) return "PHYSIOTHERAPY";
  if (roles.includes("PANCHAKARMA_THERAPIST")) return "PANCHAKARMA";
  return "";
}
