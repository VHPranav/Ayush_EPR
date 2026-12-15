// Patient safety and data protection: red-flag alerts, privacy / contact preferences, the GDPR export of everything
// held on a patient, appointment change history and the print log.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

const text = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const PRIVACY_KEYS = { contactEmail: 'contact_email', contactSms: 'contact_sms', contactPhone: 'contact_phone', reminders: 'reminders', marketing: 'marketing', shareWithGp: 'share_with_gp', research: 'research', photos: 'photos' };
const PRINT_KINDS = ['INVOICE', 'PRESCRIPTION', 'LABELS', 'REPORT', 'RECEIPTS', 'DISCHARGE', 'LETTER', 'INVESTIGATION', 'DOCUMENT', 'OTHER'];
// Tables never included in a patient export (security data, not the patient's record).
const EXPORT_SKIP = new Set(['sessions', 'audit_log', 'integration_outbox']);

export function registerGovernance({ app, pool, auth, audit }) {
  // ---- Red-flag alerts ---------------------------------------------------------------------------------------------
  app.get('/api/patients/:id/alerts', auth, requirePerm('patients.view'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT a.*, u.display_name AS created_by_name, r.display_name AS resolved_by_name FROM patient_alerts a
         LEFT JOIN users u ON u.user_id=a.created_by LEFT JOIN users r ON r.user_id=a.resolved_by
        WHERE a.patient_id=$1 ORDER BY a.active DESC, (a.severity='CRITICAL') DESC, a.created_at DESC`, [req.params.id]);
    res.json(rows);
  });

  app.post('/api/patients/:id/alerts', auth, requirePerm('chart.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const title = text(b.title, 200);
    if (!title) return res.status(400).json({ error: 'Describe the red flag' });
    const severity = b.severity === 'WARNING' ? 'WARNING' : 'CRITICAL';
    const category = ['RED_FLAG', 'CLINICAL', 'SAFEGUARDING', 'ADMIN'].includes(b.category) ? b.category : 'RED_FLAG';
    if (!(await c.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
    const { rows } = await c.query(`INSERT INTO patient_alerts(patient_id,severity,category,title,details,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.params.id, severity, category, title, text(b.details), req.auth.user_id]);
    await audit(req, 'CREATE_ALERT', 'patient_alerts', rows[0].alert_id, req.params.id, { severity, category, title });
    res.status(201).json(rows[0]);
  }));

  // PATCH /api/alerts/:id { active: false, resolution } resolves; { active: true } brings it back.
  app.patch('/api/alerts/:id', auth, requirePerm('chart.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (typeof b.active !== 'boolean') return res.status(400).json({ error: 'Say whether the alert is still active' });
    const resolution = text(b.resolution);
    if (!b.active && !resolution) return res.status(400).json({ error: 'Say how the red flag was dealt with' });
    const { rows } = await c.query(
      `UPDATE patient_alerts SET active=$1, resolution=CASE WHEN $1 THEN NULL ELSE $2 END, resolved_by=CASE WHEN $1 THEN NULL ELSE $3::uuid END,
              resolved_at=CASE WHEN $1 THEN NULL ELSE now() END WHERE alert_id=$4 RETURNING *`, [b.active, resolution, req.auth.user_id, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Alert not found' });
    await audit(req, b.active ? 'REOPEN_ALERT' : 'RESOLVE_ALERT', 'patient_alerts', rows[0].alert_id, rows[0].patient_id, { title: rows[0].title, resolution });
    res.json(rows[0]);
  }));

  // GET /api/alerts/active: active red flags of patients seen at this location (or registered there), critical first.
  app.get('/api/alerts/active', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT a.alert_id, a.severity, a.category, a.title, a.created_at, p.patient_id, p.name, p.uhid
         FROM patient_alerts a JOIN patients p ON p.patient_id=a.patient_id
        WHERE a.active AND (p.location_id=$1 OR EXISTS (SELECT 1 FROM appointments ap WHERE ap.patient_id=p.patient_id AND ap.location_id=$1 AND ap.appointment_at > now() - interval '90 days'))
        ORDER BY (a.severity='CRITICAL') DESC, a.created_at DESC LIMIT 50`, [req.auth.location_id]);
    res.json(rows);
  });

  // ---- Privacy and contact preferences -----------------------------------------------------------------------------
  app.get('/api/patients/:id/privacy', auth, requirePerm('patients.view'), async (req, res) => {
    const r = (await pool.query(
      `SELECT pp.*, u.display_name AS updated_by_name FROM patient_privacy pp LEFT JOIN users u ON u.user_id=pp.updated_by WHERE pp.patient_id=$1`, [req.params.id])).rows[0];
    // Not recorded yet: the defaults (contact for care yes, anything else no).
    res.json(r ?? { patient_id: req.params.id, contact_email: true, contact_sms: true, contact_phone: true, reminders: true, marketing: false, share_with_gp: false, research: false, photos: false, notes: null, updated_at: null, recorded: false });
  });

  app.put('/api/patients/:id/privacy', auth, requirePerm('patients.register'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!(await c.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
    const vals = Object.keys(PRIVACY_KEYS).map(k => b[k] === true);
    const { rows } = await c.query(
      `INSERT INTO patient_privacy(patient_id,${Object.values(PRIVACY_KEYS).join(',')},notes,updated_by,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
       ON CONFLICT(patient_id) DO UPDATE SET ${Object.values(PRIVACY_KEYS).map(col => `${col}=EXCLUDED.${col}`).join(',')}, notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=now(), updated_via='STAFF' RETURNING *`,
      [req.params.id, ...vals, text(b.notes, 1000), req.auth.user_id]);
    await audit(req, 'UPDATE_PRIVACY', 'patient_privacy', req.params.id, req.params.id, Object.fromEntries(Object.keys(PRIVACY_KEYS).map((k, i) => [k, vals[i]])));
    res.json(rows[0]);
  }));

  // ---- GDPR: everything held on one patient, as JSON ----------------------------------------------------------------
  app.get('/api/patients/:id/export', auth, requirePerm('users.manage'), async (req, res) => {
    const patient = (await pool.query('SELECT * FROM patients WHERE patient_id=$1', [req.params.id])).rows[0];
    if (!patient) return res.status(404).json({ error: 'Patient not found' });
    // Every table with a patient_id column; plus rows linked through an invoice, prescription or appointment.
    const tables = (await pool.query(
      `SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='patient_id' AND table_name<>'patients'
        AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') ORDER BY table_name`)).rows.map(r => r.table_name);
    const data = {};
    for (const t of tables) {
      if (EXPORT_SKIP.has(t)) continue;
      const rows = (await pool.query(`SELECT * FROM "${t}" WHERE patient_id=$1`, [req.params.id])).rows;
      if (rows.length) data[t] = rows;
    }
    const linked = [
      ['billing_items', 'SELECT bi.* FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id WHERE ba.patient_id=$1'],
      ['prescription_medicines', 'SELECT pm.* FROM prescription_medicines pm JOIN prescriptions r ON r.prescription_id=pm.prescription_id WHERE r.patient_id=$1'],
      ['prescription_treatments', 'SELECT pt.* FROM prescription_treatments pt JOIN prescriptions r ON r.prescription_id=pt.prescription_id WHERE r.patient_id=$1'],
      ['dispensing_items', 'SELECT di.* FROM dispensing_items di JOIN prescriptions r ON r.prescription_id=di.prescription_id WHERE r.patient_id=$1'],
      ['appointment_changes', 'SELECT ac.* FROM appointment_changes ac JOIN appointments a ON a.appointment_id=ac.appointment_id WHERE a.patient_id=$1'],
    ];
    for (const [name, sql] of linked) {
      if (data[name]) continue;
      const rows = (await pool.query(sql, [req.params.id]).catch(() => ({ rows: [] }))).rows;
      if (rows.length) data[name] = rows;
    }
    // Who looked at or changed the record (access log), without other patients' details.
    data.access_log = (await pool.query(
      `SELECT a.event_time, a.action, a.table_name, u.display_name AS staff FROM audit_log a LEFT JOIN users u ON u.user_id=a.user_id
        WHERE a.details->>'patientId'=$1 ORDER BY a.event_time`, [req.params.id]).catch(() => ({ rows: [] }))).rows;
    await audit(req, 'EXPORT_PATIENT_DATA', 'patients', req.params.id, req.params.id, { tables: Object.keys(data) });
    res.setHeader('Content-Disposition', `attachment; filename="patient-${String(patient.uhid || patient.patient_id).replace(/[^\w-]/g, '_')}-export.json"`);
    res.json({ exportedAt: new Date().toISOString(), note: 'All data held on this patient in the Ayush EPR (GDPR Art. 15 / 20). Uploaded files are listed in documents and are provided separately.', patient, data });
  });

  // ---- Appointment change history ----------------------------------------------------------------------------------
  app.get('/api/appointments/:id/history', auth, requirePerm('appointments.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT ac.*, u.display_name AS changed_by_name, op.display_name AS old_provider_name, np.display_name AS new_provider_name
         FROM appointment_changes ac LEFT JOIN users u ON u.user_id=ac.changed_by LEFT JOIN users op ON op.user_id=ac.old_provider LEFT JOIN users np ON np.user_id=ac.new_provider
        WHERE ac.appointment_id=$1 ORDER BY ac.changed_at DESC`, [req.params.id]);
    res.json(rows);
  });

  // ---- Print log -----------------------------------------------------------------------------------------------------
  // POST /api/audit/print { kind, recordId?, patientId?, title? }: written whenever something is printed.
  app.post('/api/audit/print', auth, async (req, res) => {
    const b = req.body || {};
    const kind = PRINT_KINDS.includes(b.kind) ? b.kind : 'OTHER';
    const uuid = v => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: `PRINT_${kind}`, tableName: 'print', recordId: uuid(b.recordId), req,
      details: { patientId: uuid(b.patientId) ?? undefined, title: text(b.title, 200) ?? undefined } });
    res.status(204).end();
  });
}
