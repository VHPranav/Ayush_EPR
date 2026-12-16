// Letter templates (Edit letter templates) and filling their placeholders from the record.
export type LetterLang = "en" | "me";
export interface LetterText { subject: string; body: string }
export interface LetterTemplate { id: string; name: string; en: LetterText; me: LetterText }

/** What each placeholder stands for, as shown to whoever edits a template. */
export const PLACEHOLDER_HELP: [string, string][] = [
  ["patient_name", "patient's name"], ["dob", "date of birth"], ["uhid", "patient number"], ["sex", "sex"],
  ["date", "today's date"], ["doctor", "signing doctor"], ["diagnosis", "latest diagnosis"], ["recipient", "recipient"],
  ["medicines", "medicines of the latest prescription"], ["treatments", "treatments of the latest prescription and the treatment plan"],
  ["programme", "running or prescribed programme"], ["plan_goals", "goals of the treatment plan"], ["next_review", "treatment plan review date"],
];

type Rec = { section?: string; payload?: unknown };
type Rx = { status?: string; medicines?: { medicine_name: string; dose: string | null; frequency: string | null; timing?: string | null; anupana?: string | null }[];
  treatments?: { treatment_name: string; frequency: string | null; duration: string | null }[]; programme_name?: string | null; programme_days?: number | null; programme_start?: string | null };
type Enrolment = { name: string; status: string; start_date: string; end_date: string };
const dmy = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-"); return d && m && y ? `${d}.${m}.${y}` : iso; };
const join = (...v: (string | null | undefined)[]) => v.map(x => (x ?? "").trim()).filter(Boolean);

/**
 * The treatment placeholders of a letter, from the record: medicines and treatments of the latest prescription (not
 * cancelled), the treatment plan's therapies, goals and review date, and the running programme (else the one prescribed).
 * Lists are one item per line; an empty value is "—" so the letter does not read as cut off.
 */
export function treatmentValues(records: Rec[] | undefined, prescriptions: Rx[] | undefined, enrolments: Enrolment[] | undefined, lang: LetterLang) {
  const none = "—";
  const rx = (prescriptions ?? []).find(p => p.status !== "CANCELLED");
  const plan = (records ?? []).find(r => r.section === "TREATMENT_PLAN")?.payload as Record<string, unknown> | undefined;
  const medicines = (rx?.medicines ?? []).map(m => `- ${join(m.medicine_name, join(m.dose, m.frequency, m.timing, m.anupana).join(", ")).join(" — ")}`);
  const planItems = ["panchakarma", "yoga", "physio", "speech", "neuro"].flatMap(k => (Array.isArray(plan?.[k]) ? plan[k] as { name?: string; frequency?: string; duration?: string }[] : []))
    .filter(i => i?.name?.trim()).map(i => `- ${join(i.name, join(i.frequency, i.duration).join(", ")).join(" — ")}`);
  const rxItems = (rx?.treatments ?? []).map(t => `- ${join(t.treatment_name, join(t.frequency, t.duration).join(", ")).join(" — ")}`);
  const running = (enrolments ?? []).find(e => e.status === "ACTIVE");
  const until = lang === "me" ? "do" : "to", days = lang === "me" ? "dana" : "days", from = lang === "me" ? "od" : "from";
  const programme = running ? `${running.name}, ${dmy(running.start_date)} ${until} ${dmy(running.end_date)}`
    : rx?.programme_name ? join(rx.programme_name, rx.programme_days ? `${rx.programme_days} ${days}` : "", rx.programme_start ? `${from} ${dmy(rx.programme_start)}` : "").join(", ") : "";
  const goals = typeof plan?.goals === "string" ? plan.goals.trim() : "";
  const review = typeof plan?.reviewDate === "string" && plan.reviewDate ? dmy(plan.reviewDate) : "";
  return {
    medicines: medicines.join("\n") || none,
    treatments: [...new Set([...planItems, ...rxItems])].join("\n") || none,
    programme: programme || none, plan_goals: goals || none, next_review: review || none,
  };
}

/** Puts the values in a template's {placeholders}; unknown or empty ones are left blank. */
export function fillLetter(text: string, values: Record<string, string | null | undefined>) {
  return text.replace(/\{([a-z_]+)\}/g, (_, k: string) => values[k] ?? "");
}
