export const hasText = value => typeof value === 'string' && !!value.trim();
export const missing = value => value === undefined || value === null || value === '';
export const finiteNumber = value =>
  (typeof value === 'number' || (typeof value === 'string' && !!value.trim())) && Number.isFinite(Number(value));
export const nonNegative = value => missing(value) || (finiteNumber(value) && Number(value) >= 0);

export function prescriptionError(body) {
  for (const key of ['medicines', 'treatments']) {
    if (body[key] !== undefined && (!Array.isArray(body[key]) || body[key].length > 200))
      return `${key} must be a list of up to 200 items`;
  }
  if (!(body.medicines?.length || body.treatments?.length || body.programme)) return 'Add at least one treatment, medicine or programme';
  if (body.programme !== undefined && body.programme !== null) {
    const p = body.programme;
    if (typeof p !== 'object' || !/^[0-9a-f-]{36}$/i.test(String(p.programmeId || ''))) return 'Choose the programme';
    if (p.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.startDate)) return 'The programme start date is not valid';
  }
  if (body.status !== undefined && body.status !== 'ISSUED') return 'New prescriptions must have ISSUED status';
  if ((body.medicines || []).some(m => !hasText(m?.name) || !hasText(m?.dose) || !hasText(m?.frequency)))
    return 'Every medicine needs a name, dose and frequency';
  if ((body.treatments || []).some(t => !hasText(t?.name) || !hasText(t?.frequency) || !hasText(t?.duration)))
    return 'Every treatment needs a name, frequency and duration';
  return null;
}

export const requiredText = (...fields) => (req, res, next) => {
  for (const field of fields) {
    if (!hasText(req.body?.[field])) return res.status(400).json({ error: `${field} is required` });
  }
  next();
};

// Treatment session kinds and the fields each kind records in treatment_sessions.details.
// Today's date at the clinic (YYYY-MM-DD). The server runs in UTC; the clinic is in Montenegro.
export const clinicToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: process.env.CLINIC_TZ || 'Europe/Podgorica', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

// Date of birth (T-10): YYYY-MM-DD, a real calendar day (no 31 February), from 1900, not after today at the clinic.
// Returns an error message, or null when empty or valid.
export function dobError(value, label = 'Date of birth') {
  if (value === undefined || value === null || value === '') return null;
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return `${label}: use a date like 1985-03-12`;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return `${label}: this date does not exist`;
  if (+m[1] < 1900) return `${label}: the year must be 1900 or later`;
  if (s > clinicToday()) return `${label}: cannot be in the future`;
  return null;
}

export const emailError = value =>
  value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim()) ? 'Email: enter an address like name@example.com' : null;

// A session dated after today cannot be done or missed yet (T-08): it can only be planned or cancelled.
export function futureSessionError(sessionDate, status) {
  if (!['COMPLETED', 'MISSED'].includes(status) || !sessionDate) return null;
  return String(sessionDate).slice(0, 10) > clinicToday()
    ? 'A session dated in the future cannot be marked done or missed. Record it on the day.'
    : null;
}

export const SESSION_TYPES = ['PANCHAKARMA', 'YOGA', 'PHYSIOTHERAPY', 'SPEECH_THERAPY', 'NEURO_REHAB', 'OTHER'];
export const SESSION_DETAIL_FIELDS = {
  YOGA: ['asanas', 'pranayama', 'meditation', 'modifications', 'homePractice'],
  PHYSIOTHERAPY: ['bodyRegion', 'painBefore', 'painAfter', 'rangeOfMotion', 'techniques', 'exercises', 'homeProgramme', 'functionalProgress'],
  SPEECH_THERAPY: ['speechArea', 'goals', 'activities', 'performance', 'swallowing', 'homePractice'],
  NEURO_REHAB: ['condition', 'assistance', 'balanceGait', 'motorFunction', 'techniques', 'functionalProgress', 'homeProgramme'],
};
const PAIN_FIELDS = ['painBefore', 'painAfter'];
// Fields chosen from a fixed list (keep in step with web/lib/session-types.ts).
export const SESSION_SELECT_FIELDS = {
  speechArea: ['Speech / articulation', 'Language', 'Voice', 'Fluency', 'Swallowing', 'Cognitive-communication'],
  assistance: ['Independent', 'Supervision', 'Minimal assistance', 'Moderate assistance', 'Maximal assistance', 'Dependent'],
};

// Checks a session's type and details. Returns { error } or { type, details } ready to store; details keep only the
// fields of that type, text trimmed and pain scores as whole numbers 0-10.
export function sessionDetails(typeValue, detailsValue) {
  const type = missing(typeValue) ? null : typeValue;
  if (type !== null && !SESSION_TYPES.includes(type)) return { error: 'Invalid session type' };
  if (detailsValue !== undefined && detailsValue !== null && (typeof detailsValue !== 'object' || Array.isArray(detailsValue)))
    return { error: 'Session details are not valid' };
  const fields = SESSION_DETAIL_FIELDS[type] ?? [];
  const out = {};
  for (const key of fields) {
    const v = detailsValue?.[key];
    if (missing(v)) continue;
    if (PAIN_FIELDS.includes(key)) {
      const n = Number(v);
      if (!finiteNumber(v) || !Number.isInteger(n) || n < 0 || n > 10) return { error: 'Pain must be a whole number from 0 to 10' };
      out[key] = n;
    } else if (SESSION_SELECT_FIELDS[key]) {
      if (!SESSION_SELECT_FIELDS[key].includes(v)) return { error: `Choose a value from the list for ${key === 'assistance' ? 'the assistance level' : 'the area'}` };
      out[key] = v;
    } else {
      if (typeof v !== 'string') return { error: 'Session details are not valid' };
      if (v.trim()) out[key] = v.trim().slice(0, 4000);
    }
  }
  return { type, details: Object.keys(out).length ? out : null };
}
