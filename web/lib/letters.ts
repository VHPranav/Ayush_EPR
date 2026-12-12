// Letter templates (Edit letter templates) and filling their placeholders from the record.
export type LetterLang = "en" | "me";
export interface LetterText { subject: string; body: string }
export interface LetterTemplate { id: string; name: string; en: LetterText; me: LetterText }

/** What each placeholder stands for, as shown to whoever edits a template. */
export const PLACEHOLDER_HELP: [string, string][] = [
  ["patient_name", "patient's name"], ["dob", "date of birth"], ["uhid", "patient number"], ["sex", "sex"],
  ["date", "today's date"], ["doctor", "signing doctor"], ["diagnosis", "latest diagnosis"], ["recipient", "recipient"],
];

/** Puts the values in a template's {placeholders}; unknown or empty ones are left blank. */
export function fillLetter(text: string, values: Record<string, string | null | undefined>) {
  return text.replace(/\{([a-z_]+)\}/g, (_, k: string) => values[k] ?? "");
}
