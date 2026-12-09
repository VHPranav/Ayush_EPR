// Moving patients over from the clinic's previous EPR: import a list of patients (read from a CSV / Excel export in the
// browser and sent here as rows) and export the patient list in the same columns.
// The old patient number is kept when it is given (e.g. 1054/2025), so paper records and the old system still match;
// new patients then continue after the highest number in use.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

export const MAX_IMPORT_ROWS = 5000;

/** Columns of the export, and the fields an import row may carry (the same names). */
export const PATIENT_COLUMNS = [
  ['uhid', 'Patient number'], ['name', 'Name'], ['dob', 'Date of birth'], ['sex', 'Sex'], ['phone', 'Phone'], ['email', 'Email'],
  ['address', 'Address'], ['nationality', 'Nationality'], ['blood', 'Blood group'], ['insurance', 'Payment type'],
  ['emergency', 'Emergency contact'], ['referral', 'Referral source'], ['physician', 'Primary physician'],
  ['allergies', 'Allergies'], ['registeredAt', 'Registered on'],
];

const text = (v, max = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

/**
 * A date as the clinic and old systems write it: 2025-03-14, 14.03.2025, 14/03/2025, 14-03-2025 (day first), with an
 * optional trailing dot or time. Returns YYYY-MM-DD, '' when empty, or null when it cannot be read.
 */
export function parseDate(v) {
  const s = text(v, 40).replace(/\.$/, '');
  if (!s) return '';
  let y, m, d, x;
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[ ,T].*)?$/.exec(s))) [, d, m, y] = x;
  else return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso || Number(y) < 1900) return null;
  return iso;
}

/** Male / Female / Other from what old systems write (M, F, Ž, muško, žensko …); anything else is kept as written. */
export function parseSex(v) {
  const s = text(v, 30).toLowerCase();
  if (!s) return '';
  if (['m', 'male', 'man', 'muški', 'muski', 'muško', 'musko', 'm.'].includes(s)) return 'Male';
  if (['f', 'female', 'woman', 'ž', 'z', 'ženski', 'zenski', 'žensko', 'zensko', 'w', 'f.', 'ž.'].includes(s)) return 'Female';
  if (['o', 'other', 'drugo'].includes(s)) return 'Other';
  return text(v, 30);
}

const digits = s => s.replace(/\D/g, '');

/** Checks every row against the file and the database. Rows with an error are never imported. */
async function checkRows(db, rawRows, { skipDuplicates }) {
  const existing = (await db.query("SELECT uhid,name,to_char(dob,'YYYY-MM-DD') AS dob,phone FROM patients")).rows;
  const byUhid = new Map(existing.map(p => [p.uhid.toLowerCase(), p]));
  const byNameDob = new Set(existing.filter(p => p.dob).map(p => `${p.name.toLowerCase()}|${p.dob}`));
  const byPhone = new Set(existing.map(p => digits(p.phone || '')).filter(d => d.length >= 6));
  const seenUhid = new Set();
  return rawRows.map((raw, i) => {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const errors = [], warnings = [];
    const row = {
      uhid: text(r.uhid, 40), name: text(r.name, 200), sex: parseSex(r.sex), phone: text(r.phone, 60).replace(/^'/, ''), email: text(r.email, 200),
      address: text(r.address, 1000), nationality: text(r.nationality, 100), blood: text(r.blood, 10), insurance: text(r.insurance, 100),
      emergency: text(r.emergency, 300), referral: text(r.referral, 200), physician: text(r.physician, 200), allergies: text(r.allergies, 500),
      dob: parseDate(r.dob), registeredAt: parseDate(r.registeredAt),
    };
    if (!row.name) errors.push('Name is missing');
    if (row.dob === null) { errors.push(`Date of birth "${text(r.dob, 40)}" cannot be read`); row.dob = ''; }
    else if (row.dob && row.dob > new Date().toISOString().slice(0, 10)) errors.push('Date of birth is in the future');
    if (row.registeredAt === null) { warnings.push(`Registration date "${text(r.registeredAt, 40)}" cannot be read: today is used`); row.registeredAt = ''; }
    if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) { warnings.push('Email does not look valid: left out'); row.email = ''; }
    if (row.uhid) {
      const key = row.uhid.toLowerCase();
      if (byUhid.has(key)) errors.push(`Patient number ${row.uhid} is already used by ${byUhid.get(key).name}`);
      else if (seenUhid.has(key)) errors.push(`Patient number ${row.uhid} appears twice in the file`);
      seenUhid.add(key);
    }
    if (row.name && !errors.length) {
      const dup = (row.dob && byNameDob.has(`${row.name.toLowerCase()}|${row.dob}`)) || (digits(row.phone).length >= 6 && byPhone.has(digits(row.phone)));
      if (dup) (skipDuplicates ? errors : warnings).push('Looks like a patient already in the EPR (same name and date of birth, or same phone)');
    }
    return { line: i + 1, row, errors, warnings };
  });
}

const csvCell = v => {
  const raw = v === null || v === undefined ? '' : String(v);
  // A cell Excel would run as a formula (=…, @…, or + / - not followed by a number) gets a leading apostrophe;
  // phone numbers such as +382 67 … stay as they are.
  const s = /^[=@]|^[+-](?![\d\s(])/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function registerPatientImport({ app, pool, auth, audit }) {
  // POST /api/patients/import  { rows: [{ uhid?, name, dob?, sex?, phone?, … }], dryRun?: boolean, skipDuplicates?: boolean }
  // dryRun checks the rows and changes nothing; otherwise every row without an error is imported in one transaction.
  app.post('/api/patients/import', auth, requirePerm('users.manage'), requirePerm('patients.register'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!Array.isArray(b.rows) || !b.rows.length) return res.status(400).json({ error: 'No patients to import' });
    if (b.rows.length > MAX_IMPORT_ROWS) return res.status(400).json({ error: `At most ${MAX_IMPORT_ROWS} patients at a time: split the file` });
    // Serialise imports and keep the numbers checked here valid until the commit.
    await c.query('LOCK TABLE patients IN SHARE ROW EXCLUSIVE MODE');
    const checked = await checkRows(c, b.rows, { skipDuplicates: b.skipDuplicates !== false });
    const good = checked.filter(x => !x.errors.length);
    const summary = { total: checked.length, ready: good.length, withErrors: checked.length - good.length, withWarnings: checked.filter(x => x.warnings.length).length };
    if (b.dryRun) return res.json({ summary, rows: checked });
    if (!good.length) return res.status(400).json({ error: 'None of the rows can be imported', summary, rows: checked });

    // Old patients are not new leads: keep the Waflo "lead created" trigger quiet for the import (as migration 013 does).
    await c.query('ALTER TABLE patients DISABLE TRIGGER patient_lead');
    let allergies = 0;
    for (const { row } of good) {
      const p = (await c.query(
        `INSERT INTO patients(uhid,name,dob,sex,phone,email,nationality,blood_group,insurance,emergency_contact,referral,primary_physician,address,registration_user,registered_at,location_id)
         VALUES(COALESCE($1,generate_ayush_uhid()),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::date::timestamptz,now()),$16) RETURNING patient_id,uhid`,
        [row.uhid || null, row.name, row.dob || null, row.sex || null, row.phone || null, row.email || null, row.nationality || null, row.blood || null,
          row.insurance || null, row.emergency || null, row.referral || null, row.physician || null, row.address || null, req.auth.user_id, row.registeredAt || null, req.auth.location_id])).rows[0];
      if (row.allergies) {
        await c.query(`INSERT INTO allergies(patient_id,allergen,reaction,recorded_by) VALUES($1,$2,$3,$4)`, [p.patient_id, row.allergies, 'Imported from the previous EPR', req.auth.user_id]);
        allergies++;
      }
    }
    await c.query('ALTER TABLE patients ENABLE TRIGGER patient_lead');
    // New registrations continue after the highest number now in use, so they never collide with an imported one.
    await c.query(String.raw`UPDATE patient_number_sequence SET last_number=GREATEST(last_number,
      (SELECT COALESCE(max(split_part(uhid,'/',1)::bigint),0) FROM patients WHERE uhid ~ '^\d{1,9}/\d{4}$')) WHERE id`);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'IMPORT_PATIENTS', tableName: 'patients', recordId: null, req,
      details: { imported: good.length, skipped: summary.withErrors, allergies } });
    res.status(201).json({ summary: { ...summary, imported: good.length, allergies }, rows: checked });
  }));

  // GET /api/patients/export  -> CSV (UTF-8 with BOM so Excel shows č, ć, đ, š, ž), the same columns the import reads.
  app.get('/api/patients/export', auth, requirePerm('users.manage'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT p.*, to_char(p.dob,'YYYY-MM-DD') AS dob_text, to_char(p.registered_at,'YYYY-MM-DD') AS registered_text, (SELECT string_agg(a.allergen, '; ' ORDER BY a.created_at) FROM allergies a WHERE a.patient_id=p.patient_id AND COALESCE(a.status,'ACTIVE')='ACTIVE') AS allergy_list
       FROM patients p WHERE p.archived_at IS NULL ORDER BY p.registered_at, p.uhid`);
    const value = (p, k) => ({
      uhid: p.uhid, name: p.name, dob: p.dob_text, sex: p.sex, phone: p.phone, email: p.email, address: p.address, nationality: p.nationality,
      blood: p.blood_group, insurance: p.insurance, emergency: p.emergency_contact, referral: p.referral, physician: p.primary_physician,
      allergies: p.allergy_list, registeredAt: p.registered_text,
    })[k];
    const lines = [PATIENT_COLUMNS.map(([, label]) => csvCell(label)).join(','), ...rows.map(p => PATIENT_COLUMNS.map(([k]) => csvCell(value(p, k))).join(','))];
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'EXPORT_PATIENTS', tableName: 'patients', req, details: { count: rows.length } });
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="patients_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + lines.join('\r\n') + '\r\n');
  });
}
