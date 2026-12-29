// Patient safety and data protection: red-flag alerts, privacy / contact preferences, the GDPR export of everything
// held on a patient, appointment change history and the print log.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { prescriptionSettings } from './prescription-settings.js';
import { herbalPrices, invoiceSettings } from './invoices.js';
import { reviewWeeks } from './reviews.js';
import { kpiSettings } from './reports.js';
import { letterTemplates } from './clinical-documents.js';
import { backupPolicy } from './monitoring.js';

const text = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const PRIVACY_KEYS = { contactEmail: 'contact_email', contactSms: 'contact_sms', contactPhone: 'contact_phone', reminders: 'reminders', marketing: 'marketing', shareWithGp: 'share_with_gp', research: 'research', photos: 'photos' };
const PRINT_KINDS = ['INVOICE', 'PRESCRIPTION', 'LABELS', 'REPORT', 'RECEIPTS', 'DISCHARGE', 'LETTER', 'INVESTIGATION', 'DOCUMENT', 'OTHER'];
// Tables never included in a patient export (security data, not the patient's record).
const EXPORT_SKIP = new Set(['sessions', 'audit_log', 'integration_outbox']);

/**
 * One summary of the clinic's configuration for the Settings page: each setting with its current value in short, when
 * and by whom it was last changed (where that is kept), the page where it is changed and the permission that page needs.
 * Only the settings the user may open are returned.
 */
export async function settingsOverview(db, permissions) {
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const one = async (sql, params = []) => (await q(sql, params))[0] ?? {};
  const changed = async keyPattern => one(
    `SELECT s.updated_at AS "changedAt", u.display_name AS "changedBy" FROM app_settings s LEFT JOIN users u ON u.user_id=s.updated_by
      WHERE s.key LIKE $1 ORDER BY s.updated_at DESC NULLS LAST LIMIT 1`, [keyPattern]);
  const firstLine = t => String(t ?? '').split('\n').map(x => x.trim()).find(Boolean) ?? '';
  const items = [];
  const add = async (perm, item) => { if (permissions.includes(perm)) items.push({ perm, changedAt: null, changedBy: null, ...(await item()) }); };

  // Clinic and documents
  await add('users.manage', async () => {
    const p = await prescriptionSettings(db);
    return { group: 'Clinic and documents', id: 'letterhead', title: 'Letterhead and prescription text', href: '/prescription',
      summary: [firstLine(p.en.letterhead), p.en.doctor.split('\n').map(x => x.trim()).filter(Boolean).slice(-1)[0], 'English and Crnogorski'].filter(Boolean).join(' · '),
      where: 'Prescription > Edit letterhead', ...(await changed('prescription')) };
  });
  await add('users.manage', async () => {
    const inv = await invoiceSettings(db);
    const own = await one("SELECT count(*)::int AS n FROM app_settings WHERE key LIKE 'invoice:%'");
    return { group: 'Clinic and documents', id: 'invoice', title: 'Invoice seller and bank details', href: '/billing',
      summary: [inv.seller?.name, inv.seller?.pib ? `PIB ${inv.seller.pib}` : '', inv.seller?.bankAccount ? `account ${inv.seller.bankAccount}` : '', own.n ? `own details at ${own.n} location(s)` : ''].filter(Boolean).join(' · ') || 'Not set',
      where: 'Billing > Invoice settings', ...(await changed('invoice%')) };
  });
  await add('templates.write', async () => {
    const saved = (await one("SELECT value FROM app_settings WHERE key='document_templates'")).value ?? {};
    const n = Object.keys(saved).length;
    return { group: 'Clinic and documents', id: 'document-templates', title: 'Document templates', href: '/documents',
      summary: `Consultation report, clinical assessment, Ayurveda assessment, treatment plan, discharge summary · ${n ? `${n} changed from the default` : 'all default'}`,
      where: 'Documents > Clinical documents > Edit templates', ...(await changed('document_templates')) };
  });
  await add('templates.write', async () => {
    const t = await letterTemplates(db);
    return { group: 'Clinic and documents', id: 'letter-templates', title: 'Letter templates', href: '/documents',
      summary: `${t.length} templates: ${t.map(x => x.name).join(', ')}`, where: 'Documents > Clinical documents > Letter templates', ...(await changed('letter_templates')) };
  });

  // Clinical
  await add('users.manage', async () => ({ group: 'Clinical', id: 'reviews', title: 'Review schedule', href: '/treatment-master',
    summary: `Reviews at ${(await reviewWeeks(db)).join(', ')} weeks`, where: 'Treatment Master > Assessment scales > Review schedule', ...(await changed('reviews')) }));
  await add('templates.write', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n, count(*)::int AS total FROM assessment_scales');
    return { group: 'Clinical', id: 'scales', title: 'Assessment scales', href: '/treatment-master', summary: `${r.n} active of ${r.total}`, where: 'Treatment Master > Assessment scales' };
  });
  await add('reports.manage', async () => {
    const k = await kpiSettings(db);
    const on = Object.values(k.kpis).filter(x => x.enabled).length;
    return { group: 'Clinical', id: 'kpi', title: 'KPI targets', href: '/reports/targets', summary: `${on} of ${Object.keys(k.kpis).length} key figures switched on`,
      where: 'Reports > KPI targets', ...(await changed('kpi_targets')) };
  });

  // Services and prices
  await add('treatments.read', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n, count(*) FILTER (WHERE active AND rate IS NOT NULL)::int AS priced, count(DISTINCT category) FILTER (WHERE active)::int AS cats FROM treatment_master');
    return { group: 'Services and prices', id: 'treatments', title: 'Treatments and prices', href: '/treatment-master',
      summary: `${r.n} active treatments in ${r.cats} categories · ${r.priced} with a price`, where: 'Treatment Master' };
  });
  await add('users.manage', async () => {
    const p = await herbalPrices(db);
    const n = Object.values(p).filter(v => v !== null).length;
    return { group: 'Services and prices', id: 'herbal-prices', title: 'Herbal prices by type', href: '/billing?view=all',
      summary: [p.ELIXIR === null ? '' : `elixir ${p.ELIXIR} per litre`, p.POWDER === null ? '' : `powder ${p.POWDER} per gram`, `${n} of ${Object.keys(p).length} types priced`].filter(Boolean).join(' · '),
      where: 'Billing > Herbal prices by type', ...(await changed('herbal_prices')) };
  });
  await add('treatments.read', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n FROM treatment_rooms');
    return { group: 'Services and prices', id: 'rooms', title: 'Treatment rooms', href: '/treatment-master', summary: `${r.n} active rooms`, where: 'Treatment Master > Rooms' };
  });
  await add('treatments.read', async () => {
    const r = await q('SELECT days FROM programmes WHERE active ORDER BY days');
    return { group: 'Services and prices', id: 'programmes', title: 'Retreats and programmes', href: '/programmes',
      summary: r.length ? `${r.length} active (${[...new Set(r.map(x => x.days))].join(', ')} days)` : 'None yet', where: 'Retreats & programmes' };
  });
  await add('products.read', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n, count(*) FILTER (WHERE active AND btrim(ingredients)<>\'\')::int AS ing, max(updated_at) AS "changedAt" FROM medicine_master');
    return { group: 'Services and prices', id: 'medicines', title: 'Medicines', href: '/medicines', summary: `${r.n} active · ${r.ing} with ingredients`, where: 'Medicines', changedAt: r.changedAt };
  });
  await add('products.read', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n, max(updated_at) AS "changedAt" FROM herbal_products');
    return { group: 'Services and prices', id: 'products', title: 'Herbal products', href: '/products', summary: `${r.n} active`, where: 'Herbal products', changedAt: r.changedAt };
  });

  // Locations and people
  await add('users.manage', async () => {
    const l = await q('SELECT name, is_default FROM locations WHERE active ORDER BY is_default DESC, sort_order, name');
    const d = await one('SELECT count(*) FILTER (WHERE active)::int AS n FROM departments');
    const policy = (await one("SELECT value->>'policy' AS p FROM app_settings WHERE key='cross_location_access'")).p ?? 'OPEN';
    return { group: 'Locations and people', id: 'locations', title: 'Locations, departments and access', href: '/locations',
      summary: `${l.length} location(s): ${l.map(x => x.name).join(', ')} · ${d.n} departments · other locations' records: ${policy === 'OPEN' ? 'open' : policy.toLowerCase().replace(/_/g, ' ')}`,
      where: 'Locations & departments', ...(await changed('cross_location_access')) };
  });
  await add('users.manage', async () => {
    const r = await one('SELECT count(*) FILTER (WHERE active)::int AS n, count(*) FILTER (WHERE NOT active)::int AS off FROM users');
    return { group: 'Locations and people', id: 'users', title: 'Users and roles', href: '/users', summary: `${r.n} active users${r.off ? ` · ${r.off} switched off` : ''}`, where: 'Users' };
  });

  // Integration and system
  await add('integration.manage', async () => {
    const i = await one('SELECT timezone, billing_currency, default_country_code, enabled FROM integration_settings LIMIT 1');
    const d = await one('SELECT count(*)::int AS n FROM doctor_availability');
    return { group: 'Integration and system', id: 'integration', title: 'Timezone and Waflo integration', href: '/integration',
      summary: [i.timezone ? `Timezone ${i.timezone}` : '', i.billing_currency ? `currency ${i.billing_currency}` : '', i.default_country_code ? `country code +${String(i.default_country_code).replace(/^\+/, '')}` : '',
        `Waflo ${i.enabled ? 'on' : 'off'}`, `${d.n} doctor(s) with online booking hours`].filter(Boolean).join(' · '),
      where: 'Waflo integration', warning: [i.timezone && i.timezone !== 'Europe/Podgorica' ? `Timezone is ${i.timezone}; the clinic is in Europe/Podgorica` : '',
        i.default_country_code && String(i.default_country_code).replace(/^\+/, '') !== '382' ? `Default country code is +${String(i.default_country_code).replace(/^\+/, '')}; Montenegro is +382` : ''].filter(Boolean).join('. ') || null };
  });
  await add('users.manage', async () => ({ group: 'Integration and system', id: 'system', title: 'System health', href: '/system', summary: 'Database, storage, errors and sign-ins', where: 'System health' }));
  await add('users.manage', async () => {
    const p = await backupPolicy(db);
    const last = await one(`SELECT max(taken_at) AS at FROM backup_log WHERE kind <> 'RESTORE_DRILL'`);
    const drill = await one(`SELECT max(taken_at) AS at FROM backup_log WHERE kind = 'RESTORE_DRILL'`);
    const ageDays = last.at ? (Date.now() - new Date(last.at).getTime()) / 864e5 : null;
    return { group: 'Integration and system', id: 'backups', title: 'Backups', href: '/system',
      summary: [`A backup at least every ${p.maxAgeDays} day${p.maxAgeDays === 1 ? '' : 's'}`, last.at ? `last ${new Date(last.at).toISOString().slice(0, 10)}` : 'none recorded',
        drill.at ? `last restore drill ${new Date(drill.at).toISOString().slice(0, 10)}` : 'no restore drill recorded'].join(' · '),
      where: 'System health > Backups', ...(await changed('backup_policy')),
      warning: process.env.BACKUP_DIR ? null : ageDays == null ? 'No backup is recorded' : ageDays > p.maxAgeDays ? `The last backup is ${Math.floor(ageDays)} days old` : null };
  });
  await add('audit.read', async () => {
    const r = await one(`SELECT count(*)::int AS n FROM audit_log WHERE event_time > now() - interval '7 days'`);
    return { group: 'Integration and system', id: 'audit', title: 'Audit log', href: '/audit', summary: `${r.n} entries in the last 7 days`, where: 'Audit' };
  });
  return items;
}

export function registerGovernance({ app, pool, auth, audit }) {
  // ---- Settings overview -------------------------------------------------------------------------------------------
  app.get('/api/settings/overview', auth, async (req, res) => {
    res.json(await settingsOverview(pool, req.auth.permissions));
  });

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
