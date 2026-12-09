// Phone-number validation shared by every place the server accepts a patient's number (mirrored by web/lib/phone.ts).
// A number saved as "+382 69123456" is checked against its country: length and first digit. Anything else (no +, or a
// country not listed) only gets the generic check: an optional leading +, digits and the separators space ( ) . - ; 7 to 15 digits.
// Returns an error message, or null when the value is empty (callers decide whether it is required) or valid.
const RULES = {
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

export function phoneError(raw, label = 'Phone number') {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return `${label}: invalid value`;
  const s = raw.trim();
  if (!s) return null;
  if (!/^\+?[\d\s().\/-]+$/.test(s)) return `${label}: use digits only (optionally starting with +, spaces or dashes)`;
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7) return `${label}: too short (at least 7 digits)`;
  if (digits.length > 15) return `${label}: too long (at most 15 digits)`;
  if (/^(\d)\1+$/.test(digits)) return `${label}: enter a real number`;
  if (s.startsWith('+')) {
    const cc = CODES.find(c => digits.startsWith(c));
    if (cc) {
      const [min, max, first] = RULES[cc];
      const national = digits.slice(cc.length).replace(/^0+/, '');
      if (national.length < min || national.length > max || !new RegExp(`^[${first}]`).test(national) || /^(\d)\1+$/.test(national)) {
        return `${label}: not a valid +${cc} number (expected ${min === max ? min : `${min} to ${max}`} digits after the country code, starting ${first.replace('-', ' to ')})`;
      }
    }
  }
  return null;
}
