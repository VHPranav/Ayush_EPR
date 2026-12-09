/**
 * Phone-number check, mirrored by server/phone.js. A number saved as "+382 69123456" is checked against its country
 * (length and first digit). Anything else only gets the generic check: an optional leading +, digits and the separators
 * space ( ) . - with 7 to 15 digits. Returns an error message, or null when the value is empty or valid.
 */
const RULES: Record<string, [number, number, string]> = {
  '382': [7, 8, '2-9'], '381': [7, 9, '1-9'], '387': [8, 9, '3-6'], '385': [8, 9, '1-9'], '383': [8, 9, '2-4'],
  '355': [8, 9, '2-6'], '389': [8, 8, '2-7'], '386': [8, 8, '1-7'], '359': [8, 9, '2-9'], '40': [9, 9, '2-7'],
  '30': [10, 10, '2-8'], '90': [10, 10, '2-5'], '39': [9, 11, '0-9'], '49': [7, 12, '1-9'], '43': [7, 13, '1-9'],
  '41': [9, 9, '1-9'], '33': [9, 9, '1-9'], '44': [9, 10, '1-9'], '31': [9, 9, '1-9'], '32': [8, 9, '1-9'],
  '46': [7, 10, '1-9'], '47': [8, 8, '2-9'], '45': [8, 8, '2-9'], '358': [5, 10, '1-9'], '48': [9, 9, '1-9'],
  '420': [9, 9, '2-9'], '36': [8, 9, '1-9'], '380': [9, 9, '3-9'], '7': [10, 10, '3-9'], '34': [9, 9, '5-9'],
  '351': [9, 9, '2-9'], '353': [7, 9, '1-9'], '1': [10, 10, '2-9'], '61': [9, 9, '2-9'], '971': [8, 9, '2-9'],
  '972': [8, 9, '2-9'], '91': [10, 10, '6-9'], '86': [10, 11, '1-9'],
};
const CODES = Object.keys(RULES).sort((a, b) => b.length - a.length);

/** The country the number belongs to (by its +code) when it is wrong for that country; null otherwise. */
export function phoneCountryMismatch(raw: string): { code: string; min: number; max: number; first: string } | null {
  const s = (raw ?? "").trim();
  if (!s.startsWith("+")) return null;
  const digits = s.replace(/\D/g, "");
  const cc = CODES.find(c => digits.startsWith(c));
  if (!cc) return null;
  const [min, max, first] = RULES[cc];
  const national = digits.slice(cc.length).replace(/^0+/, "");
  const bad = national.length < min || national.length > max || !new RegExp(`^[${first}]`).test(national) || /^(\d)\1+$/.test(national);
  return bad ? { code: `+${cc}`, min, max, first } : null;
}

export function phoneError(raw: string, label = "Phone number"): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (!/^\+?[\d\s().\/-]+$/.test(s)) return `${label}: use digits only (optionally starting with +, spaces or dashes)`;
  const digits = s.replace(/\D/g, "");
  if (digits.length < 7) return `${label}: too short (at least 7 digits)`;
  if (digits.length > 15) return `${label}: too long (at most 15 digits)`;
  if (/^(\d)\1+$/.test(digits)) return `${label}: enter a real number`;
  const m = phoneCountryMismatch(s);
  if (m) return `${label}: not a valid ${m.code} number (expected ${m.min === m.max ? m.min : `${m.min} to ${m.max}`} digits after the country code, starting ${m.first.replace("-", " to ")})`;
  return null;
}
