// Assessment scales, review points and progress. A patient's scores on a standard scale (pain, sleep, wellbeing…) are
// recorded at baseline, before / after sessions and at planned review points (by default 2, 4 and 12 weeks after the
// start of treatment); the progress view compares each scale's latest score with the baseline.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { isUuid } from './therapy-rooms.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = v => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : NaN);
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const TIMEPOINTS = ['BASELINE', 'BEFORE', 'AFTER', 'REVIEW', 'FOLLOW_UP'];
const DEFAULT_WEEKS = [2, 4, 12];

/** The clinic's review schedule in weeks (app_settings 'reviews'). */
export async function reviewWeeks(db) {
  const v = (await db.query("SELECT value FROM app_settings WHERE key='reviews'")).rows[0]?.value;
  const w = Array.isArray(v?.weeks) ? v.weeks.filter(n => Number.isInteger(n) && n > 0 && n <= 260) : [];
  return w.length ? w : DEFAULT_WEEKS;
}

const weeksLabel = w => (w % 52 === 0 && w >= 52 ? `${w / 52}-year review` : `${w}-week review`);

/** Checks a scale from the request; returns { error } or { value }. */
function readScale(b) {
  const name = text(b.name, 120), domain = text(b.domain, 80);
  if (!name) return { error: 'Scale name is required' };
  if (!domain) return { error: 'Domain is required (e.g. Pain, Sleep)' };
  const min = num(b.minScore), max = num(b.maxScore);
  if (min === null || max === null || Number.isNaN(min) || Number.isNaN(max)) return { error: 'Give the lowest and highest score' };
  if (max <= min) return { error: 'The highest score must be above the lowest' };
  const hib = b.higherIsBetter === true || b.higherIsBetter === false ? b.higherIsBetter : null;
  return { value: { name, domain, min, max, hib, unit: text(b.unit, 20), pr: b.patientReported === true, description: text(b.description, 500) } };
}

/** Score validation for an outcome on a scale; returns an error message or null. */
export function scoreError(scale, score) {
  if (score === null) return 'Give the score';
  if (Number.isNaN(score)) return 'Score must be a number';
  if (score < Number(scale.min_score) || score > Number(scale.max_score)) return `${scale.name}: the score must be between ${Number(scale.min_score)} and ${Number(scale.max_score)}`;
  return null;
}

export function registerReviews({ app, pool, auth, audit }) {
  // GET /api/assessment-scales (?all=1 includes retired ones)
  app.get('/api/assessment-scales', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM assessment_scales ${req.query.all === '1' ? '' : 'WHERE active'} ORDER BY sort_order, name`);
    res.json(rows);
  });

  app.post('/api/assessment-scales', auth, requirePerm('templates.write'), transactional(pool, async (req, res, c) => {
    const r = readScale(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    const v = r.value;
    if ((await c.query('SELECT 1 FROM assessment_scales WHERE lower(name)=lower($1)', [v.name])).rowCount) return res.status(409).json({ error: 'A scale with this name already exists' });
    const { rows } = await c.query(
      `INSERT INTO assessment_scales(name,domain,min_score,max_score,higher_is_better,unit,patient_reported,description,sort_order)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,(SELECT COALESCE(max(sort_order),0)+1 FROM assessment_scales)) RETURNING *`,
      [v.name, v.domain, v.min, v.max, v.hib, v.unit, v.pr, v.description]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'CREATE_SCALE', tableName: 'assessment_scales', recordId: rows[0].scale_id, req, details: { name: v.name } });
    res.status(201).json(rows[0]);
  }));

  // PUT /api/assessment-scales/:id: edit, or { active: false } to retire / { active: true } to bring back.
  app.put('/api/assessment-scales/:id', auth, requirePerm('templates.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const cur = (await c.query('SELECT * FROM assessment_scales WHERE scale_id=$1', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Scale not found' });
    if (Object.keys(b).length === 1 && typeof b.active === 'boolean') {
      const { rows } = await c.query('UPDATE assessment_scales SET active=$1 WHERE scale_id=$2 RETURNING *', [b.active, req.params.id]);
      await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: b.active ? 'RESTORE_SCALE' : 'RETIRE_SCALE', tableName: 'assessment_scales', recordId: req.params.id, req });
      return res.json(rows[0]);
    }
    const r = readScale(b);
    if (r.error) return res.status(400).json({ error: r.error });
    const v = r.value;
    if ((await c.query('SELECT 1 FROM assessment_scales WHERE lower(name)=lower($1) AND scale_id<>$2', [v.name, req.params.id])).rowCount) return res.status(409).json({ error: 'A scale with this name already exists' });
    const { rows } = await c.query(
      `UPDATE assessment_scales SET name=$1,domain=$2,min_score=$3,max_score=$4,higher_is_better=$5,unit=$6,patient_reported=$7,description=$8 WHERE scale_id=$9 RETURNING *`,
      [v.name, v.domain, v.min, v.max, v.hib, v.unit, v.pr, v.description, req.params.id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_SCALE', tableName: 'assessment_scales', recordId: req.params.id, req, details: { name: v.name } });
    res.json(rows[0]);
  }));

  // Review schedule (weeks after the start of treatment).
  app.get('/api/settings/reviews', auth, requirePerm('clinical.read'), async (_req, res) => {
    res.json({ weeks: await reviewWeeks(pool) });
  });
  app.put('/api/settings/reviews', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const raw = Array.isArray(req.body?.weeks) ? req.body.weeks.map(Number) : [];
    const weeks = [...new Set(raw)].filter(n => Number.isInteger(n) && n > 0 && n <= 260).sort((a, b) => a - b);
    if (!weeks.length || weeks.length !== raw.length) return res.status(400).json({ error: 'Give each review as a whole number of weeks (1 to 260), without repeats' });
    if (weeks.length > 10) return res.status(400).json({ error: 'At most 10 review points' });
    await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('reviews',$1,$2,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify({ weeks }), req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_REVIEW_SETTINGS', tableName: 'app_settings', recordId: 'reviews', req, details: { weeks } });
    res.json({ weeks });
  }));

  // GET /api/patients/:id/reviews: the patient's review points with how many scores were recorded at each.
  app.get('/api/patients/:id/reviews', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT r.*, pp.start_date AS programme_start, p.name AS programme_name, u.display_name AS done_by_name, l.name AS location_name,
              (SELECT count(*)::int FROM outcomes o WHERE o.review_id=r.review_id) AS scores
         FROM review_points r LEFT JOIN patient_programmes pp ON pp.enrolment_id=r.enrolment_id LEFT JOIN programmes p ON p.programme_id=pp.programme_id
         LEFT JOIN users u ON u.user_id=r.done_by JOIN locations l ON l.location_id=r.location_id
        WHERE r.patient_id=$1 ORDER BY r.due_date, r.created_at`, [req.params.id]);
    res.json(rows);
  });

  // POST /api/patients/:id/reviews { startDate, weeks?: number[], enrolmentId? } plans the reviews from a start date;
  // or { dueDate, label } adds a single review.
  app.post('/api/patients/:id/reviews', auth, requirePerm('outcomes.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!(await c.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
    let enrolmentId = null;
    if (b.enrolmentId) {
      if (!isUuid(b.enrolmentId) || !(await c.query('SELECT 1 FROM patient_programmes WHERE enrolment_id=$1 AND patient_id=$2', [b.enrolmentId, req.params.id])).rowCount) return res.status(400).json({ error: 'Programme not found for this patient' });
      enrolmentId = b.enrolmentId;
    }
    const plan = [];
    if (b.dueDate !== undefined) {
      if (!DATE.test(String(b.dueDate))) return res.status(400).json({ error: 'Choose the review date' });
      plan.push({ label: text(b.label, 120) || 'Review', weeks: null, due: b.dueDate });
    } else {
      if (!DATE.test(String(b.startDate || ''))) return res.status(400).json({ error: 'Choose the start of treatment' });
      const weeks = Array.isArray(b.weeks) && b.weeks.length ? b.weeks.map(Number) : await reviewWeeks(c);
      if (weeks.some(n => !Number.isInteger(n) || n < 1 || n > 260)) return res.status(400).json({ error: 'Weeks must be whole numbers from 1 to 260' });
      for (const w of [...new Set(weeks)].sort((x, y) => x - y)) plan.push({ label: weeksLabel(w), weeks: w, due: addDays(b.startDate, w * 7) });
    }
    const created = [];
    for (const p of plan) {
      // The same review (same weeks for the same programme, or same label and date) is not planned twice.
      const dup = await c.query(
        `SELECT 1 FROM review_points WHERE patient_id=$1 AND status<>'CANCELLED' AND ((weeks IS NOT NULL AND weeks=$2 AND enrolment_id IS NOT DISTINCT FROM $3) OR (label=$4 AND due_date=$5))`,
        [req.params.id, p.weeks, enrolmentId, p.label, p.due]);
      if (dup.rowCount) continue;
      created.push((await c.query(
        `INSERT INTO review_points(patient_id,location_id,enrolment_id,label,weeks,due_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.params.id, req.auth.location_id, enrolmentId, p.label, p.weeks, p.due, req.auth.user_id])).rows[0]);
    }
    if (!created.length) return res.status(409).json({ error: 'These reviews are already planned' });
    await audit(req, 'PLAN_REVIEWS', 'review_points', created[0].review_id, req.params.id, { reviews: created.map(r => `${r.label} ${r.due_date}`) });
    res.status(201).json(created);
  }));

  // PATCH /api/reviews/:id { status?, notes?, dueDate? }
  app.patch('/api/reviews/:id', auth, requirePerm('outcomes.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const cur = (await c.query('SELECT * FROM review_points WHERE review_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Review not found' });
    if (b.status !== undefined && !['DUE', 'DONE', 'CANCELLED'].includes(b.status)) return res.status(400).json({ error: 'Invalid status' });
    if (b.dueDate !== undefined && !DATE.test(String(b.dueDate))) return res.status(400).json({ error: 'Choose a valid date' });
    const status = b.status ?? cur.status;
    const { rows } = await c.query(
      `UPDATE review_points SET status=$1, notes=$2, due_date=$3,
              done_at=CASE WHEN $1='DONE' THEN COALESCE(done_at, now()) ELSE NULL END,
              done_by=CASE WHEN $1='DONE' THEN COALESCE(done_by, $4::uuid) ELSE NULL END
        WHERE review_id=$5 RETURNING *`,
      [status, b.notes !== undefined ? text(b.notes, 2000) : cur.notes, b.dueDate ?? cur.due_date, req.auth.user_id, req.params.id]);
    await audit(req, status === 'DONE' && cur.status !== 'DONE' ? 'COMPLETE_REVIEW' : 'UPDATE_REVIEW', 'review_points', req.params.id, cur.patient_id, { status, label: cur.label });
    res.json(rows[0]);
  }));

  // GET /api/reviews/due?days=14: reviews still to do at this location, overdue first. kind SCALE is a scored review
  // point; kind PLAN (only for users who can read clinical records) is an active treatment plan whose latest signed
  // version has a review date in that window, for patients registered at this location.
  app.get('/api/reviews/due', auth, requirePerm('appointments.read'), async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 14, 0), 365);
    const { rows } = await pool.query(
      `SELECT r.review_id, 'SCALE' AS kind, r.label, to_char(r.due_date,'YYYY-MM-DD') AS due_date, r.weeks, p.patient_id, p.name, p.uhid, p.phone, (r.due_date < CURRENT_DATE) AS overdue
         FROM review_points r JOIN patients p ON p.patient_id=r.patient_id
        WHERE r.location_id=$1 AND r.status='DUE' AND r.due_date <= CURRENT_DATE + $2::int ORDER BY r.due_date LIMIT 200`,
      [req.auth.location_id, days]);
    if (req.auth.permissions?.includes('clinical.read')) {
      const plans = (await pool.query(
        `SELECT cr.record_id AS review_id, 'PLAN' AS kind, 'Treatment plan review' AS label, cr.payload->>'reviewDate' AS due_date, NULL::int AS weeks,
                p.patient_id, p.name, p.uhid, p.phone, ((cr.payload->>'reviewDate')::date < CURRENT_DATE) AS overdue
           FROM (SELECT DISTINCT ON (patient_id) * FROM clinical_records WHERE section='TREATMENT_PLAN' ORDER BY patient_id, created_at DESC) cr
           JOIN patients p ON p.patient_id=cr.patient_id
          WHERE p.location_id=$1 AND COALESCE(cr.payload->>'status','Active')='Active'
            AND cr.payload->>'reviewDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND (cr.payload->>'reviewDate')::date <= CURRENT_DATE + $2::int
          LIMIT 200`, [req.auth.location_id, days])).rows;
      rows.push(...plans);
      rows.sort((x, y) => (x.due_date < y.due_date ? -1 : x.due_date > y.due_date ? 1 : 0));
    }
    res.json(rows);
  });

  // GET /api/patients/:id/progress: every scored scale with its scores over time, baseline, latest and the change.
  app.get('/api/patients/:id/progress', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT o.id, o.assessment_date, o.score::float AS score, o.timepoint, o.patient_reported, o.created_at, s.scale_id, s.name, s.domain, s.unit,
              s.min_score::float AS min_score, s.max_score::float AS max_score, s.higher_is_better, r.label AS review_label
         FROM outcomes o JOIN assessment_scales s ON s.scale_id=o.scale_id LEFT JOIN review_points r ON r.review_id=o.review_id
        WHERE o.patient_id=$1 AND o.score IS NOT NULL ORDER BY s.sort_order, s.name, o.assessment_date, o.created_at`, [req.params.id]);
    const byScale = new Map();
    for (const r of rows) {
      if (!byScale.has(r.scale_id)) byScale.set(r.scale_id, { scale_id: r.scale_id, name: r.name, domain: r.domain, unit: r.unit, min_score: r.min_score, max_score: r.max_score, higher_is_better: r.higher_is_better, points: [] });
      byScale.get(r.scale_id).points.push({ id: r.id, date: r.assessment_date, score: r.score, timepoint: r.timepoint, patient_reported: r.patient_reported, review_label: r.review_label });
    }
    const scales = [...byScale.values()].map(s => {
      const base = s.points.find(p => p.timepoint === 'BASELINE') ?? s.points[0];
      const latest = s.points[s.points.length - 1];
      const change = Math.round((latest.score - base.score) * 100) / 100;
      const improved = s.higher_is_better === null || change === 0 ? null : (change > 0) === s.higher_is_better;
      return { ...s, baseline: base.score, latest: latest.score, change, improved };
    });
    await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'progress' });
    res.json(scales);
  });
}
