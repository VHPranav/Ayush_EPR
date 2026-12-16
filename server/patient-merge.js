import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

// Merging duplicate patient records (migration 025). One person requests the merge with a reason; a second, senior
// person approves it. On approval every record linked to the duplicate moves to the kept record, empty details on the
// kept record are filled from the duplicate, and the duplicate is archived with merged_into set: it is never deleted,
// its patient number still opens the kept record, and the audit log keeps the history of both numbers.

const isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const note = (v, max = 1000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const fail = (status, message) => Object.assign(new Error(message), { status });

// Details copied to the kept record when it has none of its own.
const FILL = ['dob', 'sex', 'phone', 'email', 'nationality', 'blood_group', 'insurance', 'emergency_contact', 'referral', 'primary_physician', 'address', 'external_source', 'external_id'];

// Plain-language names for the summary of what moved.
const LABELS = {
  appointments: 'Appointments', encounters: 'Visits', clinical_records: 'Clinical records', clinical_notes: 'Clinical notes',
  chart_changes: 'Chart corrections', prescriptions: 'Prescriptions', billing_accounts: 'Invoices', receipts: 'Receipts',
  documents: 'Documents', letters: 'Letters', discharge_summaries: 'Discharge summaries', allergies: 'Allergies',
  treatment_sessions: 'Therapy sessions', patient_programmes: 'Programmes', review_points: 'Review points', outcomes: 'Outcome scores',
  patient_alerts: 'Red flags', patient_problems: 'Problems', investigations: 'Investigations', referrals: 'Referrals',
  care_plans: 'Care plans', exam_results: 'Exam results', medication_reconciliation: 'Medication reconciliation',
  medication_administration: 'Medication given', patient_contacts: 'Contacts', patient_privacy: 'Privacy preferences', portal_links: 'Portal links',
  programme_reviews: 'Programme reviews', deposit_entries: 'Deposits', refund_requests: 'Refund requests',
  duplicate_flags: 'Duplicate warnings', clinical_drafts: 'Unsigned drafts',
};

/** Every table with a patient_id that references patients, read from the database so new modules are always included. */
async function linkedTables(c) {
  const { rows } = await c.query(
    `SELECT DISTINCT k.conrelid::regclass::text AS t FROM pg_constraint k
       JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=ANY(k.conkey) AND a.attname='patient_id'
      WHERE k.contype='f' AND k.confrelid='patients'::regclass AND k.conrelid<>'patient_merges'::regclass ORDER BY 1`);
  return rows.map(r => r.t).filter(t => /^[a-z_]+$/.test(t));
}

async function linkedCounts(c, tables, patientId) {
  const out = {};
  const { rows } = await c.query(tables.map((t, i) => `SELECT ${i} AS i, count(*)::int AS n FROM ${t} WHERE patient_id=$1`).join(' UNION ALL '), [patientId]);
  for (const r of rows) if (r.n) out[tables[r.i]] = r.n;
  return out;
}

const PATIENT_COLS = `patient_id, uhid, name, to_char(dob,'YYYY-MM-DD') AS dob, sex, phone, email, address, nationality,
  registered_at, archived_at, merged_into`;

async function patientCard(c, tables, id) {
  const p = (await c.query(`SELECT ${PATIENT_COLS} FROM patients WHERE patient_id=$1`, [id])).rows[0];
  if (!p) return null;
  return { ...p, linked: await linkedCounts(c, tables, id) };
}

export function registerPatientMerge({ app, pool, auth, audit }) {
  // GET /api/patient-merges/candidates
  // Pairs of active records that look like the same person: same mobile number, same email, or the same name with the
  // same (or a missing) date of birth. Pairs with an open request are left out.
  app.get('/api/patient-merges/candidates', auth, requirePerm('patients.merge'), async (_req, res) => {
    const { rows } = await pool.query(
      `WITH p AS (SELECT patient_id, uhid, name, dob, phone, email, phone_normalized, registered_at,
                         regexp_replace(lower(btrim(name)), '\\s+', ' ', 'g') AS nname, NULLIF(lower(btrim(email)), '') AS nemail
                    FROM patients WHERE archived_at IS NULL)
       SELECT a.patient_id AS a_id, a.uhid AS a_uhid, a.name AS a_name, to_char(a.dob,'YYYY-MM-DD') AS a_dob, a.phone AS a_phone, a.registered_at AS a_registered,
              b.patient_id AS b_id, b.uhid AS b_uhid, b.name AS b_name, to_char(b.dob,'YYYY-MM-DD') AS b_dob, b.phone AS b_phone, b.registered_at AS b_registered,
              array_remove(ARRAY[
                CASE WHEN a.nname=b.nname THEN 'Same name' END,
                CASE WHEN a.dob=b.dob THEN 'Same date of birth' END,
                CASE WHEN a.phone_normalized=b.phone_normalized THEN 'Same phone' END,
                CASE WHEN a.nemail=b.nemail THEN 'Same email' END], NULL) AS reasons
         FROM p a JOIN p b ON a.patient_id < b.patient_id
          AND (a.phone_normalized=b.phone_normalized OR a.nemail=b.nemail
               OR (a.nname=b.nname AND (a.dob=b.dob OR a.dob IS NULL OR b.dob IS NULL)))
        WHERE NOT EXISTS (SELECT 1 FROM patient_merges m WHERE m.status='REQUESTED'
                           AND ((m.keep_id=a.patient_id AND m.duplicate_id=b.patient_id) OR (m.keep_id=b.patient_id AND m.duplicate_id=a.patient_id)))
        ORDER BY GREATEST(a.registered_at, b.registered_at) DESC
        LIMIT 100`);
    res.json(rows);
  });

  // GET /api/patient-merges/compare?keep=&duplicate=  Both records side by side with what is linked to each.
  app.get('/api/patient-merges/compare', auth, requirePerm('patients.merge'), async (req, res) => {
    const { keep, duplicate } = req.query;
    if (!isUuid(keep) || !isUuid(duplicate)) return res.status(400).json({ error: 'Choose both records' });
    const tables = await linkedTables(pool);
    const [k, d] = await Promise.all([patientCard(pool, tables, keep), patientCard(pool, tables, duplicate)]);
    if (!k || !d) return res.status(404).json({ error: 'Patient not found' });
    res.json({ keep: k, duplicate: d, labels: LABELS });
  });

  // GET /api/patient-merges?status=REQUESTED|ALL
  app.get('/api/patient-merges', auth, requirePerm('patients.merge'), async (req, res) => {
    const open = req.query.status !== 'ALL';
    const { rows } = await pool.query(
      `SELECT m.*, k.name AS keep_name, d.name AS duplicate_name, ru.display_name AS requested_by_name, du.display_name AS decided_by_name
         FROM patient_merges m JOIN patients k ON k.patient_id=m.keep_id JOIN patients d ON d.patient_id=m.duplicate_id
         JOIN users ru ON ru.user_id=m.requested_by LEFT JOIN users du ON du.user_id=m.decided_by
        WHERE ($1::boolean IS FALSE OR m.status='REQUESTED')
        ORDER BY m.requested_at DESC LIMIT 200`, [open]);
    res.json({ requests: rows, labels: LABELS });
  });

  // POST /api/patient-merges { keepId, duplicateId, reason }
  app.post('/api/patient-merges', auth, requirePerm('patients.merge'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!isUuid(b.keepId) || !isUuid(b.duplicateId)) return res.status(400).json({ error: 'Choose the record to keep and the duplicate' });
    if (b.keepId === b.duplicateId) return res.status(400).json({ error: 'Choose two different records' });
    const reason = note(b.reason);
    if (!reason || reason.length < 5) return res.status(400).json({ error: 'Give the reason for the merge (at least 5 characters)' });
    const ps = (await c.query('SELECT patient_id, uhid, name, archived_at FROM patients WHERE patient_id = ANY($1) ORDER BY patient_id FOR UPDATE', [[b.keepId, b.duplicateId]])).rows;
    const keep = ps.find(p => p.patient_id === b.keepId), dup = ps.find(p => p.patient_id === b.duplicateId);
    if (!keep || !dup) return res.status(404).json({ error: 'Patient not found' });
    if (keep.archived_at || dup.archived_at) return res.status(409).json({ error: 'One of these records is archived or already merged' });
    const open = (await c.query("SELECT 1 FROM patient_merges WHERE status='REQUESTED' AND (duplicate_id = ANY($1) OR keep_id = ANY($1))", [[keep.patient_id, dup.patient_id]])).rows[0];
    if (open) return res.status(409).json({ error: 'There is already an open merge request for one of these records' });
    const m = (await c.query(
      `INSERT INTO patient_merges(keep_id, duplicate_id, keep_uhid, duplicate_uhid, reason, requested_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [keep.patient_id, dup.patient_id, keep.uhid, dup.uhid, reason, req.auth.user_id])).rows[0];
    await audit(req, 'REQUEST_PATIENT_MERGE', 'patient_merges', m.merge_id, keep.patient_id, { keepUhid: keep.uhid, duplicateUhid: dup.uhid, duplicateId: dup.patient_id, reason });
    res.status(201).json(m);
  }));

  /** Locks an open request, or fails. */
  async function openRequest(c, id) {
    if (!isUuid(id)) throw fail(404, 'Merge request not found');
    const m = (await c.query('SELECT * FROM patient_merges WHERE merge_id=$1 FOR UPDATE', [id])).rows[0];
    if (!m) throw fail(404, 'Merge request not found');
    if (m.status !== 'REQUESTED') throw fail(409, `This request was already ${m.status.toLowerCase()}`);
    return m;
  }

  // POST /api/patient-merges/:id/approve { note? }  Carries out the merge. The approver must not be the requester.
  app.post('/api/patient-merges/:id/approve', auth, requirePerm('patients.merge_approve'), transactional(pool, async (req, res, c) => {
    const m = await openRequest(c, req.params.id);
    if (m.requested_by === req.auth.user_id) return res.status(403).json({ error: 'A second person must approve the merge: you requested it' });
    // Lock both records in a fixed order so two merges cannot deadlock.
    const ps = (await c.query('SELECT * FROM patients WHERE patient_id = ANY($1) ORDER BY patient_id FOR UPDATE', [[m.keep_id, m.duplicate_id]])).rows;
    const keep = ps.find(p => p.patient_id === m.keep_id), dup = ps.find(p => p.patient_id === m.duplicate_id);
    if (keep.archived_at || dup.archived_at) return res.status(409).json({ error: 'One of these records has been archived or merged since the request' });

    // Allows the append-only clinical tables to change patient_id (and nothing else) in this transaction only.
    await c.query("SELECT set_config('ayush.patient_merge', 'on', true), set_config('ayush.user_id', $1, true)", [req.auth.user_id]);
    // A possible-duplicate warning on either record is settled by the merge.
    await c.query("UPDATE duplicate_flags SET resolved_at=now(), resolved_by=$2, resolution='MERGED' WHERE patient_id = ANY($1) AND resolved_at IS NULL",
      [[keep.patient_id, dup.patient_id], req.auth.user_id]);

    // Portal links sent for the duplicate stop working; the patient can be sent a new link for the kept record.
    const revokedLinks = (await c.query('UPDATE portal_links SET revoked_at=now(), revoked_by=$2 WHERE patient_id=$1 AND revoked_at IS NULL', [dup.patient_id, req.auth.user_id])).rowCount;
    // One set of privacy preferences per patient: the kept record's wins when both have one.
    if ((await c.query('SELECT 1 FROM patient_privacy WHERE patient_id=$1', [keep.patient_id])).rows[0])
      await c.query('DELETE FROM patient_privacy WHERE patient_id=$1', [dup.patient_id]);

    const moved = {};
    for (const t of await linkedTables(c)) {
      const n = (await c.query(`UPDATE ${t} SET patient_id=$1 WHERE patient_id=$2`, [keep.patient_id, dup.patient_id])).rowCount;
      if (n) moved[t] = n;
    }

    const filled = FILL.filter(k => (keep[k] === null || keep[k] === '') && dup[k] !== null && dup[k] !== '');
    if (filled.length)
      await c.query(`UPDATE patients SET ${filled.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE patient_id=$1`, [keep.patient_id, ...filled.map(k => dup[k])]);
    // Records merged into the duplicate earlier now point at the kept record too, so every old number resolves in one step.
    await c.query('UPDATE patients SET merged_into=$1 WHERE merged_into=$2', [keep.patient_id, dup.patient_id]);
    await c.query('UPDATE patients SET merged_into=$1, merged_at=now(), archived_at=COALESCE(archived_at, now()) WHERE patient_id=$2', [keep.patient_id, dup.patient_id]);

    const decisionNote = note(req.body?.note);
    const r = (await c.query(
      "UPDATE patient_merges SET status='APPROVED', decided_by=$2, decided_at=now(), decision_note=$3, moved=$4 WHERE merge_id=$1 RETURNING *",
      [m.merge_id, req.auth.user_id, decisionNote, { records: moved, filled, revokedPortalLinks: revokedLinks }])).rows[0];
    const details = { mergeId: m.merge_id, keepUhid: keep.uhid, duplicateUhid: dup.uhid, keepId: keep.patient_id, duplicateId: dup.patient_id, moved, filled, requestedBy: m.requested_by };
    await audit(req, 'MERGE_PATIENT', 'patients', keep.patient_id, keep.patient_id, details);
    await audit(req, 'MERGED_INTO_OTHER_RECORD', 'patients', dup.patient_id, dup.patient_id, details);
    res.json(r);
  }));

  // POST /api/patient-merges/:id/reject { note }
  app.post('/api/patient-merges/:id/reject', auth, requirePerm('patients.merge_approve'), transactional(pool, async (req, res, c) => {
    const m = await openRequest(c, req.params.id);
    if (m.requested_by === req.auth.user_id) return res.status(403).json({ error: 'Cancel your own request instead' });
    const decisionNote = note(req.body?.note);
    if (!decisionNote) return res.status(400).json({ error: 'Give the reason for rejecting the merge' });
    const r = (await c.query("UPDATE patient_merges SET status='REJECTED', decided_by=$2, decided_at=now(), decision_note=$3 WHERE merge_id=$1 RETURNING *",
      [m.merge_id, req.auth.user_id, decisionNote])).rows[0];
    await audit(req, 'REJECT_PATIENT_MERGE', 'patient_merges', m.merge_id, m.keep_id, { keepUhid: m.keep_uhid, duplicateUhid: m.duplicate_uhid, note: decisionNote });
    res.json(r);
  }));

  // POST /api/patient-merges/:id/cancel  The requester withdraws the request (or an approver clears it).
  app.post('/api/patient-merges/:id/cancel', auth, requirePerm('patients.merge'), transactional(pool, async (req, res, c) => {
    const m = await openRequest(c, req.params.id);
    if (m.requested_by !== req.auth.user_id && !req.auth.permissions.includes('patients.merge_approve'))
      return res.status(403).json({ error: 'Only the person who asked for the merge can cancel it' });
    const r = (await c.query("UPDATE patient_merges SET status='CANCELLED', decided_by=$2, decided_at=now() WHERE merge_id=$1 RETURNING *",
      [m.merge_id, req.auth.user_id])).rows[0];
    await audit(req, 'CANCEL_PATIENT_MERGE', 'patient_merges', m.merge_id, m.keep_id, { keepUhid: m.keep_uhid, duplicateUhid: m.duplicate_uhid });
    res.json(r);
  }));

  // Possible duplicates found after registration (migration 046; today: patients who registered on the intake tablet).
  // GET /api/duplicate-flags[?patientId=]  Open warnings, newest first; the matched records still active are listed.
  app.get('/api/duplicate-flags', auth, requirePerm('patients.view'), async (req, res) => {
    const patientId = isUuid(req.query.patientId) ? req.query.patientId : null;
    const { rows } = await pool.query(
      `SELECT f.flag_id, f.patient_id, p.uhid, p.name, f.source, f.created_at, f.matches
         FROM duplicate_flags f JOIN patients p ON p.patient_id=f.patient_id
        WHERE f.resolved_at IS NULL AND p.archived_at IS NULL AND ($1::uuid IS NULL OR f.patient_id=$1)
        ORDER BY f.created_at DESC LIMIT 50`, [patientId]);
    const ids = [...new Set(rows.flatMap(r => r.matches.map(m => m.patient_id)))];
    const active = new Set(ids.length ? (await pool.query('SELECT patient_id FROM patients WHERE patient_id = ANY($1) AND archived_at IS NULL', [ids])).rows.map(r => r.patient_id) : []);
    res.json(rows.map(r => ({ ...r, matches: r.matches.filter(m => active.has(m.patient_id)) })));
  });

  // POST /api/duplicate-flags/:id/not-duplicate { note? }  Staff checked: a different person. The warning goes.
  app.post('/api/duplicate-flags/:id/not-duplicate', auth, requirePerm('patients.merge'), transactional(pool, async (req, res, c) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Warning not found' });
    const f = (await c.query(
      `UPDATE duplicate_flags SET resolved_at=now(), resolved_by=$2, resolution='NOT_DUPLICATE'
        WHERE flag_id=$1 AND resolved_at IS NULL RETURNING *`, [req.params.id, req.auth.user_id])).rows[0];
    if (!f) return res.status(404).json({ error: 'This warning has already been settled' });
    await audit(req, 'DISMISS_POSSIBLE_DUPLICATE', 'duplicate_flags', f.flag_id, f.patient_id, { note: note(req.body?.note) });
    res.json(f);
  }));
}
