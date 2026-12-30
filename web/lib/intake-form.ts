// The clinic's bilingual (English / Montenegrin) patient intake form, SAGLASNOST.
// Keys must match SECTIONS in server/intake.js, which validates the answers and prints the PDF with the paper
// form's wording. The questions here are phrased for a patient filling them in on a tablet.

import { phoneCountryMismatch } from "./phone";
export type FieldKind = "text" | "long" | "yesno" | "date" | "email" | "tel" | "number" | "range" | "amount";
export interface IntakeField {
  key: string;
  en: string;
  me: string;
  kind: FieldKind;
  /** Only shown (and kept) when this yes/no field is answered YES, or NO with `showOn: "NO"`. */
  showIf?: string;
  showOn?: "NO";
  placeholder?: string;
  /** kind "amount": the units the patient picks from, [English, Montenegrin]; the first is the default. */
  units?: (readonly [string, string])[];
  /** kind "amount": an optional "which?" box (e.g. which drugs). */
  note?: readonly [string, string];
}
export interface IntakeStep { en: string; me: string; fields: IntakeField[] }

export const INTAKE_STEPS: IntakeStep[] = [
  {
    en: "Personal details", me: "Lični podaci",
    fields: [
      { key: "name", en: "Name and surname", me: "Ime i prezime", kind: "text" },
      { key: "dob", en: "Date of birth", me: "Datum rođenja", kind: "date" },
      { key: "phone", en: "Phone no.", me: "Broj telefona", kind: "tel", placeholder: "69 123 456" },
      { key: "email", en: "Email", me: "Email", kind: "email" },
      { key: "address", en: "Address", me: "Adresa", kind: "text" },
      { key: "city", en: "City", me: "Grad", kind: "text" },
      { key: "weight", en: "Weight (kg)", me: "Kilaža (kg)", kind: "number" },
      { key: "referredBy", en: "Referred by", me: "Preporučeni od strane", kind: "text" },
    ],
  },
  {
    en: "Diagnosis and symptoms", me: "Dijagnoza i simptomi",
    fields: [
      { key: "diagnosis", en: "Diagnosis", me: "Dijagnoza", kind: "long" },
      { key: "symptoms", en: "Symptoms", me: "Simptomi", kind: "long" },
      { key: "additional", en: "Additional symptoms or diagnosis", me: "Dodatne tegobe ili dijagnoze", kind: "long" },
    ],
  },
  {
    en: "Medical history", me: "Anamneza (istorija bolesti)",
    fields: [
      { key: "history", en: "Medical history", me: "Anamneza", kind: "long" },
      { key: "surgeries", en: "Surgeries", me: "Operacije", kind: "long" },
      { key: "allergiesAny", en: "Do you have any allergies?", me: "Da li imate alergije?", kind: "yesno" },
      { key: "allergies", en: "Which allergies?", me: "Koje alergije?", kind: "long", showIf: "allergiesAny" },
      { key: "hereditary", en: "Hereditary diseases", me: "Nasljedne bolesti", kind: "long" },
    ],
  },
  {
    en: "Habits", me: "Navike",
    fields: [
      { key: "smoking", en: "Do you smoke cigarettes?", me: "Da li konzumirate cigarete?", kind: "yesno" },
      { key: "smokingAmount", en: "How much?", me: "Koliko?", kind: "amount", showIf: "smoking", units: [["cigarettes", "cigareta"], ["packs", "paklica"]] },
      { key: "alcohol", en: "Do you drink alcohol?", me: "Da li konzumirate alkohol?", kind: "yesno" },
      { key: "alcoholAmount", en: "How much?", me: "Koliko?", kind: "amount", showIf: "alcohol", units: [["glasses", "čaša"], ["bottles", "flaša"], ["ml", "ml"]], note: ["Which drink? (wine, beer, rakija …)", "Koje piće? (vino, pivo, rakija …)"] },
      { key: "drugs", en: "Do you take drugs?", me: "Da li konzumirate droge?", kind: "yesno" },
      { key: "drugsAmount", en: "How much?", me: "Koliko?", kind: "amount", showIf: "drugs", units: [["times", "puta"], ["grams", "grama"], ["pills", "tableta"]], note: ["Which drugs?", "Koje droge?"] },
      { key: "sleepHours", en: "How many hours of sleep do you get?", me: "Koliko sati sna imate?", kind: "range", placeholder: "7 / 6-7" },
      { key: "sleepInterrupted", en: "Is your sleep interrupted?", me: "Da li je san sa prekidima?", kind: "yesno" },
      { key: "bowelDaily", en: "Do you have daily bowel movements?", me: "Da li imate stolicu dnevno?", kind: "yesno" },
      { key: "bowelOften", en: "If not daily, how often?", me: "Ako ne svaki dan, koliko često?", kind: "text", showIf: "bowelDaily", showOn: "NO", placeholder: "e.g. once every 7 days, with medicine / npr. jednom u 7 dana, uz lijek" },
    ],
  },
  {
    en: "Therapies and supplements", me: "Terapije i suplementacija",
    fields: [
      { key: "therapies", en: "Present therapies in use", me: "Trenutne terapije koje koristite", kind: "long" },
      { key: "supplements", en: "Supplements", me: "Suplementacija", kind: "long" },
    ],
  },
];

export const INTAKE_FIELDS = INTAKE_STEPS.flatMap(s => s.fields);
export type IntakeAnswers = Record<string, string>;
/** Whether a question is asked: always, or for a follow-up when its yes/no question has the answer it belongs to. */
export const isShown = (f: IntakeField, a: IntakeAnswers) => !f.showIf || a[f.showIf] === (f.showOn ?? "YES");
export const blankAnswers = (): IntakeAnswers => Object.fromEntries(INTAKE_FIELDS.map(f => [f.key, ""]));

/** Answers with follow-up questions cleared when their yes/no is not YES (the server does the same). */
export function visibleAnswers(a: IntakeAnswers): IntakeAnswers {
  const out = { ...a };
  for (const f of INTAKE_FIELDS) if (!isShown(f, a)) out[f.key] = "";
  return out;
}

/** How often an amount is taken: stored in English ("per day"), shown in both languages. */
export const PERIODS: (readonly [string, string])[] = [["day", "dnevno"], ["week", "sedmično"], ["month", "mjesečno"]];

/** An amount answer is stored as readable English: "10 cigarettes per day" or "2 glasses per week (wine)". */
export interface Amount { n: string; unit: string; period: string; note: string }
export function parseAmount(v: string, f: IntakeField): Amount {
  const units = f.units ?? [];
  const m = /^([\d.,]+) (.+?) per (day|week|month)(?: \((.*)\))?$/.exec(v.trim());
  if (m && units.some(u => u[0] === m[2])) return { n: m[1], unit: m[2], period: m[3], note: m[4] ?? "" };
  // Anything else (e.g. typed on an older version of the form) is kept in the note so nothing is lost.
  return { n: "", unit: units[0]?.[0] ?? "", period: "day", note: v.trim() };
}
export const amountValue = (a: Amount) =>
  a.n.trim() ? `${a.n.trim()} ${a.unit} per ${a.period}${a.note.trim() ? ` (${a.note.trim()})` : ""}` : a.note.trim();

/** Country calling codes for the phone number; Montenegro first (the default), then the region, then the rest. */
export const COUNTRY_CODES: { code: string; iso: string; en: string; me: string }[] = [
  { code: "+382", iso: "ME", en: "Montenegro", me: "Crna Gora" },
  { code: "+381", iso: "RS", en: "Serbia", me: "Srbija" },
  { code: "+387", iso: "BA", en: "Bosnia and Herzegovina", me: "Bosna i Hercegovina" },
  { code: "+385", iso: "HR", en: "Croatia", me: "Hrvatska" },
  { code: "+383", iso: "XK", en: "Kosovo", me: "Kosovo" },
  { code: "+355", iso: "AL", en: "Albania", me: "Albanija" },
  { code: "+389", iso: "MK", en: "North Macedonia", me: "Sjeverna Makedonija" },
  { code: "+386", iso: "SI", en: "Slovenia", me: "Slovenija" },
  { code: "+359", iso: "BG", en: "Bulgaria", me: "Bugarska" },
  { code: "+40", iso: "RO", en: "Romania", me: "Rumunija" },
  { code: "+30", iso: "GR", en: "Greece", me: "Grčka" },
  { code: "+90", iso: "TR", en: "Turkey", me: "Turska" },
  { code: "+39", iso: "IT", en: "Italy", me: "Italija" },
  { code: "+49", iso: "DE", en: "Germany", me: "Njemačka" },
  { code: "+43", iso: "AT", en: "Austria", me: "Austrija" },
  { code: "+41", iso: "CH", en: "Switzerland", me: "Švajcarska" },
  { code: "+33", iso: "FR", en: "France", me: "Francuska" },
  { code: "+44", iso: "GB", en: "United Kingdom", me: "Velika Britanija" },
  { code: "+31", iso: "NL", en: "Netherlands", me: "Holandija" },
  { code: "+32", iso: "BE", en: "Belgium", me: "Belgija" },
  { code: "+46", iso: "SE", en: "Sweden", me: "Švedska" },
  { code: "+47", iso: "NO", en: "Norway", me: "Norveška" },
  { code: "+45", iso: "DK", en: "Denmark", me: "Danska" },
  { code: "+358", iso: "FI", en: "Finland", me: "Finska" },
  { code: "+48", iso: "PL", en: "Poland", me: "Poljska" },
  { code: "+420", iso: "CZ", en: "Czechia", me: "Češka" },
  { code: "+36", iso: "HU", en: "Hungary", me: "Mađarska" },
  { code: "+380", iso: "UA", en: "Ukraine", me: "Ukrajina" },
  { code: "+7", iso: "RU", en: "Russia", me: "Rusija" },
  { code: "+34", iso: "ES", en: "Spain", me: "Španija" },
  { code: "+351", iso: "PT", en: "Portugal", me: "Portugal" },
  { code: "+353", iso: "IE", en: "Ireland", me: "Irska" },
  { code: "+1", iso: "US", en: "USA / Canada", me: "SAD / Kanada" },
  { code: "+61", iso: "AU", en: "Australia", me: "Australija" },
  { code: "+971", iso: "AE", en: "United Arab Emirates", me: "Ujedinjeni Arapski Emirati" },
  { code: "+972", iso: "IL", en: "Israel", me: "Izrael" },
  { code: "+91", iso: "IN", en: "India", me: "Indija" },
  { code: "+86", iso: "CN", en: "China", me: "Kina" },
];
export const DEFAULT_COUNTRY_CODE = "+382";

/** "+382 69123456" -> code and number; a number typed without a code (e.g. 069/123-456) keeps Montenegro. */
export function splitPhone(v: string): { code: string; number: string } {
  const t = v.trim();
  if (!t.startsWith("+")) return { code: DEFAULT_COUNTRY_CODE, number: t };
  const c = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length).find(x => t.startsWith(x.code));
  return c ? { code: c.code, number: t.slice(c.code.length).trim() } : { code: DEFAULT_COUNTRY_CODE, number: t };
}
/**
 * What is wrong with a mobile number, or null when it looks right. Montenegrin mobiles have 8 digits after +382 and
 * start with 6 (e.g. 69 123 456; a leading 0 is allowed); other countries need 6 to 13 digits (15 in all with the code).
 */
export function phoneProblem(code: string, number: string): string | null {
  return phoneProblemBi(code, number)?.[0] ?? null;
}
/** The same check with the message in English and Montenegrin (for the patient's tablet form). */
export function phoneProblemBi(code: string, number: string): readonly [string, string] | null {
  const n = number.trim();
  if (!n) return ["Enter the mobile number", "Unesite broj mobilnog telefona"];
  if (!/^\+?[\d\s()/.-]+$/.test(n)) return ["Use digits only in the mobile number", "Broj telefona može sadržati samo cifre"];
  if (n.startsWith("+")) {
    const all = n.replace(/\D/g, "");
    return all.length < 8 || all.length > 15 ? ["Check the mobile number: it should have 8 to 15 digits with the country code", "Provjerite broj: treba da ima 8 do 15 cifara sa pozivnim brojem"] : null;
  }
  const d = n.replace(/\D/g, "").replace(/^0+/, "");
  if (code === "+382") {
    if (d.length !== 8) return ["A Montenegrin mobile number has 8 digits, e.g. 69 123 456", "Crnogorski broj mobilnog ima 8 cifara, npr. 69 123 456"];
    if (!d.startsWith("6")) return ["A Montenegrin mobile number starts with 6, e.g. 69 123 456", "Crnogorski broj mobilnog počinje sa 6, npr. 69 123 456"];
    return null;
  }
  if (d.length < 6 || d.length > 13 || d.length + code.replace(/\D/g, "").length > 15) return ["Check the mobile number: it has too few or too many digits", "Provjerite broj: ima premalo ili previše cifara"];
  // Also check the number against its country (length and first digit): an Indian number under +382 is rejected.
  const mm = phoneCountryMismatch(`${code} ${d}`);
  const cc = mm && COUNTRY_CODES.find(x => x.code === mm.code);
  if (mm && cc) {
    const len = mm.min === mm.max ? `${mm.min}` : `${mm.min}–${mm.max}`;
    return [`This doesn't look like a ${cc.en} (${cc.code}) number: it needs ${len} digits. Check the country code and the number.`, `Ovo nije ispravan broj za ${cc.me} (${cc.code}): potrebno je ${len} cifara. Provjerite pozivni broj i broj telefona.`];
  }
  return null;
}
/** The full number as saved: "+382 69123456" (a leading 0 of the local number is dropped after the code). */
export function joinPhone(code: string, number: string) {
  const n = number.trim();
  if (!n) return "";
  if (n.startsWith("+")) return n;
  return `${code} ${n.replace(/^0+/, "")}`;
}

export const MONTHS: [string, string][] = [
  ["January", "Januar"], ["February", "Februar"], ["March", "Mart"], ["April", "April"], ["May", "Maj"], ["June", "Jun"],
  ["July", "Jul"], ["August", "Avgust"], ["September", "Septembar"], ["October", "Oktobar"], ["November", "Novembar"], ["December", "Decembar"],
];

/** Interface text shown to the patient, English first. */
export const T = {
  title: ["Patient form", "Upitnik za pacijente"],
  step: ["Step", "Korak"],
  of: ["of", "od"],
  next: ["Next", "Dalje"],
  back: ["Back", "Nazad"],
  review: ["Check and sign", "Provjera i potpis"],
  reviewHint: ["Please check your answers. Tap a section to change it.", "Molimo provjerite odgovore. Dodirnite dio koji želite promijeniti."],
  edit: ["Change", "Izmijeni"],
  yes: ["Yes", "Da"],
  no: ["No", "Ne"],
  optional: ["Leave empty if it does not apply.", "Ostavite prazno ako se ne odnosi na vas."],
  day: ["Day", "Dan"],
  month: ["Month", "Mjesec"],
  year: ["Year", "Godina"],
  sign: ["Sign here with your finger", "Potpišite se ovdje prstom"],
  clear: ["Clear", "Obriši"],
  consent: ["I confirm that the information I have given is true and complete.", "Potvrđujem da su podaci koje sam naveo/la tačni i potpuni."],
  submit: ["Submit", "Pošalji"],
  sending: ["Sending…", "Slanje…"],
  needName: ["Please enter your name.", "Molimo unesite ime i prezime."],
  needSign: ["Please sign the form.", "Molimo potpišite upitnik."],
  needConsent: ["Please tick the confirmation.", "Molimo označite potvrdu."],
  needPhone: ["Please enter your phone number.", "Molimo unesite broj telefona."],
  badPhone: ["Please check the phone number (7 to 15 digits).", "Molimo provjerite broj telefona (7 do 15 cifara)."],
  badEmail: ["Please check the email address.", "Molimo provjerite email adresu."],
  badDate: ["Please choose the full date of birth.", "Molimo izaberite cijeli datum rođenja."],
  amount: ["Amount", "Količina"],
  per: ["per", ""],
  countryCode: ["Country code", "Pozivni broj"],
  phoneNumber: ["Phone number", "Broj telefona"],
  thanks: ["Thank you!", "Hvala vam!"],
  thanksHint: ["Your form has been saved. Please return the tablet to our staff.", "Vaš upitnik je sačuvan. Molimo vratite tablet osoblju."],
  thanksNext: ["Your form has been saved. Please pass the tablet to the next patient.", "Vaš upitnik je sačuvan. Molimo predajte tablet sljedećem pacijentu."],
  thanksNextOrStaff: ["Your form has been saved. Please pass the tablet to the next patient, or return it to our staff.", "Vaš upitnik je sačuvan. Molimo predajte tablet sljedećem pacijentu ili ga vratite osoblju."],
  nextForm: ["Next patient's form", "Upitnik za sljedećeg pacijenta"],
  date: ["Date", "Datum"],
  signature: ["Signature", "Potpis"],
  empty: ["—", "—"],
  needFullName: ["Please enter your first and last name.", "Molimo unesite ime i prezime."],
  badName: ["The name can contain letters only.", "Ime može sadržati samo slova."],
  needDate: ["Please choose your date of birth.", "Molimo izaberite datum rođenja."],
  futureDate: ["The date of birth cannot be in the future.", "Datum rođenja ne može biti u budućnosti."],
  badCity: ["Please check the city name.", "Molimo provjerite naziv grada."],
  badWeight: ["Please enter your weight in kg as a number, e.g. 72.", "Molimo unesite kilažu u kg kao broj, npr. 72."],
  needAllergies: ["Please write which allergies you have.", "Molimo navedite koje alergije imate."],
  needAmount: ["Please tell us how much.", "Molimo navedite koliko."],
  badAmount: ["Please enter a number greater than 0.", "Molimo unesite broj veći od 0."],
  badSleep: ["Hours of sleep: write a number from 0 to 24, or a range such as 6-7.", "Sati sna: upišite broj od 0 do 24, ili raspon, npr. 6-7."],
  tooLong: ["This answer is too long.", "Ovaj odgovor je predug."],
} as const;

const num = (v: string) => Number(v.trim().replace(",", "."));
const isNum = (v: string) => /^\d+([.,]\d+)?$/.test(v.trim());

/**
 * The first problem with the answers on one step of the form, with the field it belongs to (so the form can mark it
 * and scroll to it), or null when the step is fine. Hidden follow-up questions are not checked.
 */
export function intakeProblem(step: number, a: IntakeAnswers): { key: string; t: readonly [string, string] } | null {
  const fields = (INTAKE_STEPS[step]?.fields ?? []).filter(f => isShown(f, a));
  for (const f of fields) {
    const v = (a[f.key] ?? "").trim();
    const bad = (t: readonly [string, string]) => ({ key: f.key, t });
    if (v.length > (f.kind === "long" ? 4000 : 200)) return bad(T.tooLong);
    switch (f.key) {
      case "name":
        if (!v) return bad(T.needName);
        if (!/^[\p{L}\p{M}' .-]+$/u.test(v)) return bad(T.badName);
        if (v.split(/\s+/).filter(w => /\p{L}/u.test(w)).length < 2) return bad(T.needFullName);
        break;
      case "dob":
        if (!v) return bad(T.needDate);
        if (v === "invalid") return bad(T.badDate);
        if (new Date(`${v}T00:00:00`) > new Date()) return bad(T.futureDate);
        break;
      case "phone": {
        const p = splitPhone(v);
        const problem = phoneProblemBi(p.code, p.number);
        if (problem) return bad(problem);
        break;
      }
      case "email":
        // Optional: many older patients have no email address.
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v)) return bad(T.badEmail);
        break;
      case "city":
        if (v && !/^[\p{L}\p{M}' .()-]+$/u.test(v)) return bad(T.badCity);
        break;
      case "weight":
        if (v && (!isNum(v) || num(v) < 2 || num(v) > 400)) return bad(T.badWeight);
        break;
      case "sleepHours":
        // One number, or a range: "7", "6-7", "6,5 - 7".
        if (v && (v.split("-").length > 2 || v.split("-").some(x => !isNum(x) || num(x) > 24))) return bad(T.badSleep);
        break;
      case "allergies":
        if (!v) return bad(T.needAllergies);
        break;
    }
    if (f.kind === "amount") {
      const m = parseAmount(v, f);
      if (!m.n && !m.note) return bad(T.needAmount);
      if (m.n && (!isNum(m.n) || num(m.n) <= 0 || num(m.n) > 10000)) return bad(T.badAmount);
    }
  }
  return null;
}
