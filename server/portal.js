// Patient portal. Staff create an expiring private link for a patient; the patient opens it without an account and sees
// a read-only summary (appointments, prescriptions, allergies, invoices, planned reviews) and can set their contact and
// data-sharing preferences. The token travels in the request body (never in a URL the server logs) and only its
// SHA-256 hash is stored. Every view and change is in the audit log.
import { createHash, randomBytes } from 'node:crypto';
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

const hash = t => createHash('sha256').update(t).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const PRIVACY_KEYS = { contactEmail: 'contact_email', contactSms: 'contact_sms', contactPhone: 'contact_phone', reminders: 'reminders', marketing: 'marketing', shareWithGp: 'share_with_gp', research: 'research', photos: 'photos' };

// Wrong or expired tokens: at most 20 per 15 minutes per address, so links cannot be guessed.
const failures = new Map();
const blocked = ip => (failures.get(ip) ?? []).filter(t => Date.now() - t < 15 * 60e3).length >= 20;
const failed = ip => {
  const list = (failures.get(ip) ?? []).filter(t => Date.now() - t < 15 * 60e3);
  list.push(Date.now()); failures.set(ip, list);
  if (failures.size > 10000) failures.clear();
};

export function registerPortal({ app, pool, auth, audit }) {
  // ---- Staff: links for a patient ---------------------------------------------------------------------------------
  app.get('/api/patients/:id/portal-links', auth, requirePerm('patients.view'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT pl.link_id, pl.created_at, pl.expires_at, pl.revoked_at, pl.last_used_at, pl.use_count, u.display_name AS created_by_name,
              (pl.revoked_at IS NULL AND pl.expires_at > now()) AS active
         FROM portal_links pl LEFT JOIN users u ON u.user_id=pl.created_by WHERE pl.patient_id=$1 ORDER BY pl.created_at DESC LIMIT 20`, [req.params.id]);
    res.json(rows);
  });

  app.post('/api/patients/:id/portal-links', auth, requirePerm('patients.register'), transactional(pool, async (req, res, c) => {
    const days = Number(req.body?.days ?? 14);
    if (!Number.isInteger(days) || days < 1 || days > 90) return res.status(400).json({ error: 'A link can be valid for 1 to 90 days' });
    if (!(await c.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
    const token = randomBytes(24).toString('base64url');
    const { rows } = await c.query(
      `INSERT INTO portal_links(patient_id,token_hash,location_id,created_by,expires_at) VALUES($1,$2,$3,$4, now() + make_interval(days => $5))
       RETURNING link_id, created_at, expires_at`, [req.params.id, hash(token), req.auth.location_id ?? null, req.auth.user_id, days]);
    await audit(req, 'CREATE_PORTAL_LINK', 'portal_links', rows[0].link_id, req.params.id, { days });
    // The token is returned once only; it cannot be shown again.
    res.status(201).json({ ...rows[0], token });
  }));

  app.delete('/api/portal-links/:id', auth, requirePerm('patients.register'), transactional(pool, async (req, res, c) => {
    const { rows } = await c.query(`UPDATE portal_links SET revoked_at=now(), revoked_by=$1 WHERE link_id=$2 AND revoked_at IS NULL RETURNING link_id, patient_id`, [req.auth.user_id, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Link not found or already revoked' });
    await audit(req, 'REVOKE_PORTAL_LINK', 'portal_links', rows[0].link_id, rows[0].patient_id);
    res.json({ revoked: true });
  }));

  // ---- Patient: the portal itself (no staff session) ---------------------------------------------------------------
  async function link(req, res) {
    const ip = req.ip || 'unknown';
    if (blocked(ip)) { res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' }); return null; }
    const token = req.body?.token;
    const row = typeof token === 'string' && TOKEN_RE.test(token)
      ? (await pool.query(`SELECT * FROM portal_links WHERE token_hash=$1`, [hash(token)])).rows[0] : null;
    if (!row || row.revoked_at || new Date(row.expires_at) <= new Date()) {
      failed(ip);
      res.status(404).json({ error: row ? 'This link has expired. Ask the clinic for a new one.' : 'This link is not valid. Check it, or ask the clinic for a new one.' });
      return null;
    }
    return row;
  }
  const portalAudit = (req, row, action, extra = {}) =>
    audit(pool, { action, tableName: 'portal_links', recordId: row.link_id, req, details: { patientId: row.patient_id, via: 'PORTAL', ...extra } });

  // POST /api/portal/view { token }: the patient's read-only summary (public; the private link's token is the credential).
  app.post('/api/portal/view', async (req, res) => {
    const row = await link(req, res);
    if (!row) return;
    const p = row.patient_id;
    const q = async (sql, params = [p]) => (await pool.query(sql, params)).rows;
    const [patient] = await q(`SELECT name, uhid, dob, phone, email FROM patients WHERE patient_id=$1`);
    const [location] = row.location_id ? await q(`SELECT name, address, country FROM locations WHERE location_id=$1`, [row.location_id]) : [null];
    const upcoming = await q(`SELECT a.appointment_at, a.duration_minutes, a.type, a.status, u.display_name AS doctor, l.name AS location
        FROM appointments a LEFT JOIN users u ON u.user_id=a.provider_user LEFT JOIN locations l ON l.location_id=a.location_id
       WHERE a.patient_id=$1 AND a.appointment_at >= now() - interval '2 hours' AND a.status NOT IN ('CANCELLED') ORDER BY a.appointment_at LIMIT 20`);
    const past = await q(`SELECT a.appointment_at, a.type, a.status, u.display_name AS doctor FROM appointments a LEFT JOIN users u ON u.user_id=a.provider_user
       WHERE a.patient_id=$1 AND a.appointment_at < now() - interval '2 hours' AND a.status <> 'CANCELLED' ORDER BY a.appointment_at DESC LIMIT 10`);
    const rx = await q(`SELECT r.prescription_id, r.prescription_no, r.prescribed_at, r.diet, u.display_name AS doctor FROM prescriptions r LEFT JOIN users u ON u.user_id=r.prescriber_user
       WHERE r.patient_id=$1 AND r.cancelled_at IS NULL AND r.status <> 'CANCELLED' ORDER BY r.prescribed_at DESC LIMIT 5`);
    const ids = rx.map(r => r.prescription_id);
    const meds = ids.length ? await q(`SELECT prescription_id, medicine_name, form, dose, route, frequency, duration, timing, anupana, instructions FROM prescription_medicines WHERE prescription_id = ANY($1) ORDER BY sort_order`, [ids]) : [];
    const therapies = ids.length ? await q(`SELECT prescription_id, treatment_name, frequency, duration, instructions, precautions FROM prescription_treatments WHERE prescription_id = ANY($1) ORDER BY sort_order`, [ids]) : [];
    const allergies = await q(`SELECT allergen, reaction, severity FROM allergies WHERE patient_id=$1 AND COALESCE(status,'ACTIVE')='ACTIVE' ORDER BY created_at`);
    const invoices = await q(`SELECT b.invoice_number, b.account_date, b.status, b.total::float AS total,
        COALESCE((SELECT sum(CASE WHEN kind='PAYMENT' THEN amount ELSE -amount END) FROM receipts r WHERE r.account_id=b.id),0)::float AS paid
        FROM billing_accounts b WHERE b.patient_id=$1 AND b.invoice_number IS NOT NULL AND b.status <> 'VOID' ORDER BY b.account_date DESC LIMIT 20`);
    const reviews = await q(`SELECT label, due_date FROM review_points WHERE patient_id=$1 AND status='DUE' ORDER BY due_date LIMIT 10`);
    const [privacy] = await q(`SELECT contact_email, contact_sms, contact_phone, reminders, marketing, share_with_gp, research, photos, notes, updated_at, updated_via FROM patient_privacy WHERE patient_id=$1`);
    const [currency] = await q(`SELECT billing_currency FROM integration_settings LIMIT 1`, []);
    await pool.query(`UPDATE portal_links SET last_used_at=now(), use_count=use_count+1 WHERE link_id=$1`, [row.link_id]);
    await portalAudit(req, row, 'PORTAL_VIEW');
    res.json({
      expiresAt: row.expires_at, clinic: location, currency: currency?.billing_currency ?? 'EUR', patient,
      appointments: { upcoming, past },
      prescriptions: rx.map(r => ({ number: r.prescription_no, date: r.prescribed_at, doctor: r.doctor, diet: r.diet,
        medicines: meds.filter(m => m.prescription_id === r.prescription_id).map(({ prescription_id: _, ...m }) => m),
        therapies: therapies.filter(t => t.prescription_id === r.prescription_id).map(({ prescription_id: _, ...t }) => t) })),
      allergies,
      invoices: invoices.map(i => ({ ...i, balance: i.status === 'OPEN' ? Math.max(0, Math.round((i.total - i.paid) * 100) / 100) : 0 })),
      reviews,
      privacy: privacy ?? { contact_email: true, contact_sms: true, contact_phone: true, reminders: true, marketing: false, share_with_gp: false, research: false, photos: false, notes: null, updated_at: null, updated_via: null },
    });
  });

  // POST /api/portal/privacy { token, privacy }: the patient sets their contact and data-sharing preferences.
  app.post('/api/portal/privacy', async (req, res) => {
    const row = await link(req, res);
    if (!row) return;
    const b = req.body?.privacy || {};
    const vals = Object.keys(PRIVACY_KEYS).map(k => b[k] === true);
    const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim().slice(0, 1000) : null;
    const cols = Object.values(PRIVACY_KEYS);
    const { rows } = await pool.query(
      `INSERT INTO patient_privacy(patient_id,${cols.join(',')},notes,updated_by,updated_at,updated_via) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,now(),'PORTAL')
       ON CONFLICT(patient_id) DO UPDATE SET ${cols.map(col => `${col}=EXCLUDED.${col}`).join(',')}, notes=EXCLUDED.notes, updated_by=NULL, updated_at=now(), updated_via='PORTAL'
       RETURNING ${cols.join(',')}, notes, updated_at, updated_via`, [row.patient_id, ...vals, notes]);
    await portalAudit(req, row, 'UPDATE_PRIVACY', Object.fromEntries(Object.keys(PRIVACY_KEYS).map((k, i) => [k, vals[i]])));
    res.json(rows[0]);
  });
}
