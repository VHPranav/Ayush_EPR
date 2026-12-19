// Retreats and multi-day programmes (e.g. a 7-day Panchakarma retreat): a template lists which therapies are given on
// which days; enrolling a patient books all of those sessions on the room schedule at once. Attendance and completion
// come from the sessions (done / missed / still planned).
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { checkBooking, isUuid } from './therapy-rooms.js';
import { sessionDetails } from './validation.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/** Checks a programme template from the request; returns { error } or { value }. */
function readProgramme(b) {
  const name = text(b.name, 150);
  if (!name) return { error: 'Programme name is required' };
  const days = Number(b.days);
  if (!Number.isInteger(days) || days < 1 || days > 90) return { error: 'Number of days must be 1 to 90' };
  let price = null;
  if (b.price !== undefined && b.price !== null && String(b.price).trim() !== '') {
    price = Number(b.price);
    if (!Number.isFinite(price) || price < 0) return { error: 'Price is not valid' };
  }
  if (!Array.isArray(b.items) || !b.items.length) return { error: 'Add at least one therapy to the programme' };
  if (b.items.length > 100) return { error: 'At most 100 therapy lines' };
  const items = [];
  for (const [i, it] of b.items.entries()) {
    const line = `Line ${i + 1}`;
    const treatmentName = text(it?.treatmentName, 200);
    const dayFrom = Number(it?.dayFrom), dayTo = Number(it?.dayTo ?? it?.dayFrom), duration = Number(it?.durationMinutes);
    if (!treatmentName) return { error: `${line}: choose the therapy` };
    if (!Number.isInteger(dayFrom) || !Number.isInteger(dayTo) || dayFrom < 1 || dayTo < dayFrom || dayTo > days) return { error: `${line}: days must be within 1–${days}` };
    if (!TIME.test(it?.startTime || '')) return { error: `${line}: give a start time` };
    if (!Number.isInteger(duration) || duration < 5 || duration > 600) return { error: `${line}: duration must be 5–600 minutes` };
    if (toMin(it.startTime) + duration >= 24 * 60) return { error: `${line}: the therapy must end before midnight` };
    if (it.roomId && !isUuid(it.roomId)) return { error: `${line}: that room does not exist` };
    items.push({ treatmentName, dayFrom, dayTo, startTime: it.startTime, duration, roomId: it.roomId || null });
  }
  return { value: { name, description: text(b.description), days, price, items } };
}

async function saveItems(c, programmeId, items) {
  // Rooms must be at the programme's location. Returns an error message, or null once saved.
  const roomIds = items.map(i => i.roomId).filter(Boolean);
  const known = (await c.query('SELECT room_id FROM treatment_rooms WHERE room_id=ANY($1::uuid[]) AND location_id=(SELECT location_id FROM programmes WHERE programme_id=$2)', [roomIds, programmeId])).rows.map(r => r.room_id);
  if (roomIds.some(id => !known.includes(id))) return 'A chosen room is not at this location';
  await c.query('DELETE FROM programme_items WHERE programme_id=$1', [programmeId]);
  for (const [i, it] of items.entries()) {
    await c.query(`INSERT INTO programme_items(programme_id,treatment_name,day_from,day_to,start_time,duration_minutes,room_id,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [programmeId, it.treatmentName, it.dayFrom, it.dayTo, it.startTime, it.duration, it.roomId, i]);
  }
  return null;
}

const PROGRAMME_SELECT = `SELECT p.*, COALESCE((SELECT json_agg(json_build_object('item_id',i.item_id,'treatment_name',i.treatment_name,'day_from',i.day_from,'day_to',i.day_to,
    'start_time',to_char(i.start_time,'HH24:MI'),'duration_minutes',i.duration_minutes,'room_id',i.room_id,'room_name',r.name) ORDER BY i.sort_order)
    FROM programme_items i LEFT JOIN treatment_rooms r ON r.room_id=i.room_id WHERE i.programme_id=p.programme_id),'[]') AS items FROM programmes p`;

/** Sessions a day for a prescribed treatment's frequency (the Prescription page's choices); "As required" has none. */
const TIMES_PER_DAY = { 'Once daily': 1, 'Twice daily': 2, 'Thrice daily': 3 };
/** How many sessions a prescribed treatment asks for (times a day × days), or null when it cannot be told. */
export function prescribedSessions(frequency, duration) {
  const perDay = TIMES_PER_DAY[(frequency ?? '').trim()];
  const days = /^(\d+)\s*days?$/i.exec((duration ?? '').trim());
  return perDay && days ? perDay * Number(days[1]) : null;
}
const withCounts = r => {
  const prescribed = prescribedSessions(r.frequency, r.duration);
  return { ...r, prescribed, remaining: prescribed === null ? null : Math.max(prescribed - r.planned - r.done - r.missed, 0) };
};

export function registerProgrammes({ app, pool, auth, audit }) {
  // GET /api/patients/:id/prescribed-treatments: the treatments written in the patient's prescriptions (not cancelled)
  // with how many sessions were prescribed (times a day × days; none for "As required") and how many are booked,
  // done or missed, so reception and therapists can see what is still to schedule.
  app.get('/api/patients/:id/prescribed-treatments', auth, requirePerm('clinical.read'), async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Patient not found' });
    const { rows } = await pool.query(
      `SELECT pt.row_id, pt.treatment_name, pt.frequency, pt.duration, rx.prescription_id, rx.prescription_no, rx.prescribed_at,
              u.display_name AS prescriber_name,
              count(ts.id) FILTER (WHERE upper(ts.status)='PLANNED')::int AS planned,
              count(ts.id) FILTER (WHERE upper(ts.status)='COMPLETED')::int AS done,
              count(ts.id) FILTER (WHERE upper(ts.status)='MISSED')::int AS missed
         FROM prescription_treatments pt JOIN prescriptions rx ON rx.prescription_id=pt.prescription_id
         LEFT JOIN users u ON u.user_id=rx.prescriber_user
         LEFT JOIN treatment_sessions ts ON ts.prescription_treatment_id=pt.row_id
        WHERE rx.patient_id=$1 AND rx.status<>'CANCELLED'
        GROUP BY pt.row_id, rx.prescription_id, u.display_name ORDER BY rx.prescribed_at DESC, pt.sort_order`, [req.params.id]);
    res.json(rows.map(withCounts));
  });

  // GET /api/treatments/to-schedule: for the Dashboard, what doctors prescribed in the last 180 days for patients of
  // this location that is not scheduled yet: treatment lines with sessions still to book ("As required" ones with none
  // booked) and prescribed programmes nobody enrolled the patient in. Oldest first.
  app.get('/api/treatments/to-schedule', auth, requirePerm('clinical.read'), async (req, res) => {
    const [lines, progs] = await Promise.all([
      pool.query(
        `SELECT pt.row_id, pt.treatment_name, pt.frequency, pt.duration, rx.prescription_id, rx.prescription_no, rx.prescribed_at,
                p.patient_id, p.name AS patient_name, p.uhid, u.display_name AS prescriber_name,
                count(ts.id) FILTER (WHERE upper(ts.status)='PLANNED')::int AS planned,
                count(ts.id) FILTER (WHERE upper(ts.status)='COMPLETED')::int AS done,
                count(ts.id) FILTER (WHERE upper(ts.status)='MISSED')::int AS missed
           FROM prescription_treatments pt JOIN prescriptions rx ON rx.prescription_id=pt.prescription_id
           JOIN patients p ON p.patient_id=rx.patient_id
           LEFT JOIN users u ON u.user_id=rx.prescriber_user
           LEFT JOIN treatment_sessions ts ON ts.prescription_treatment_id=pt.row_id AND upper(ts.status)<>'CANCELLED'
          WHERE rx.status<>'CANCELLED' AND rx.prescribed_at > now() - interval '180 days' AND p.merged_into IS NULL
            AND COALESCE(p.location_id, default_location_id())=$1
          GROUP BY pt.row_id, rx.prescription_id, p.patient_id, u.display_name
          ORDER BY rx.prescribed_at, pt.sort_order`, [req.auth.location_id]),
      pool.query(
        `SELECT rx.prescription_id, rx.prescription_no, rx.prescribed_at, rx.programme_name, rx.programme_days,
                to_char(rx.programme_start,'YYYY-MM-DD') AS programme_start, p.patient_id, p.name AS patient_name, p.uhid,
                u.display_name AS prescriber_name
           FROM prescriptions rx JOIN patients p ON p.patient_id=rx.patient_id LEFT JOIN users u ON u.user_id=rx.prescriber_user
          WHERE rx.programme_id IS NOT NULL AND rx.status<>'CANCELLED' AND rx.prescribed_at > now() - interval '180 days' AND p.merged_into IS NULL
            AND COALESCE(p.location_id, default_location_id())=$1
            AND NOT EXISTS (SELECT 1 FROM patient_programmes e WHERE e.prescription_id=rx.prescription_id AND e.status<>'CANCELLED')
          ORDER BY rx.prescribed_at`, [req.auth.location_id]),
    ]);
    const treatments = lines.rows.map(withCounts)
      .filter(l => (l.prescribed === null ? l.planned + l.done + l.missed === 0 : l.remaining > 0));
    res.json({ treatments, programmes: progs.rows });
  });

  // POST /api/prescription-treatments/:id/book { startDate, times: ['09:00', …], durationMinutes, roomId?, therapistId?,
  //   sessionType?, sessions? } books the sessions of a prescribed treatment still to schedule, one per time a day from
  //   the start date. sessions: how many to book (default: all still to schedule; required for "As required").
  //   A room or therapist not free at a time is left empty on that session and reported, as for a programme.
  app.post('/api/prescription-treatments/:id/book', auth, requirePerm('sessions.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Treatment not found' });
    const line = (await c.query(
      `SELECT pt.*, rx.patient_id, rx.status AS rx_status,
              (SELECT count(*)::int FROM treatment_sessions ts WHERE ts.prescription_treatment_id=pt.row_id AND upper(ts.status) IN ('PLANNED','COMPLETED','MISSED')) AS used
         FROM prescription_treatments pt JOIN prescriptions rx ON rx.prescription_id=pt.prescription_id WHERE pt.row_id=$1 FOR UPDATE OF pt`, [req.params.id])).rows[0];
    if (!line) return res.status(404).json({ error: 'Treatment not found' });
    if (line.rx_status === 'CANCELLED') return res.status(409).json({ error: 'This prescription was cancelled' });
    if (!DATE.test(b.startDate || '')) return res.status(400).json({ error: 'Choose a start date' });
    const perDay = TIMES_PER_DAY[(line.frequency ?? '').trim()] ?? 1;
    const times = Array.isArray(b.times) ? b.times : [];
    if (times.length !== perDay || times.some(t => !TIME.test(t ?? ''))) return res.status(400).json({ error: perDay === 1 ? 'Choose the start time' : `Choose ${perDay} start times, one for each session of the day` });
    if ([...times].sort().join() !== times.join() || new Set(times).size !== times.length) return res.status(400).json({ error: 'Give the times of the day in order' });
    const minutes = Number(b.durationMinutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 600) return res.status(400).json({ error: 'Session length must be 5 to 600 minutes' });
    if (times.some(t => toMin(t) + minutes > 24 * 60)) return res.status(400).json({ error: 'A session would end after midnight' });
    if (b.therapistId && !isUuid(b.therapistId)) return res.status(400).json({ error: 'That therapist cannot be chosen' });
    if (b.roomId && !isUuid(b.roomId)) return res.status(400).json({ error: 'That room does not exist or is no longer in use' });
    const kind = b.sessionType ? sessionDetails(b.sessionType, null) : { type: null };
    if (kind.error) return res.status(400).json({ error: kind.error });
    const prescribed = prescribedSessions(line.frequency, line.duration);
    const left = prescribed === null ? null : Math.max(prescribed - line.used, 0);
    let count = b.sessions === undefined || b.sessions === null || b.sessions === '' ? left : Number(b.sessions);
    if (count === null) return res.status(400).json({ error: 'This treatment is "as required": give the number of sessions to book' });
    if (!Number.isInteger(count) || count < 1 || count > 90) return res.status(400).json({ error: left === 0 ? 'All prescribed sessions are already booked' : 'Number of sessions must be 1 to 90' });
    if (left !== null && count > left) return res.status(409).json({ error: `Only ${left} session(s) of this treatment are still to schedule` });

    const conflicts = [];
    const booked = [];
    for (let i = 0; i < count; i++) {
      const startTime = times[i % perDay];
      const slot = { sessionDate: addDays(b.startDate, Math.floor(i / perDay)), startTime, endTime: toTime(toMin(startTime) + minutes), status: 'PLANNED', locationId: req.auth.location_id, patientId: line.patient_id };
      let roomId = b.roomId || null, tid = b.therapistId || null, problem = await checkBooking(c, { ...slot, roomId, therapistId: tid });
      const notes = [];
      if (problem && roomId && tid) {
        const roomOnly = await checkBooking(c, { ...slot, roomId, therapistId: null });
        if (!roomOnly) { notes.push(problem); tid = null; problem = null; }
        else if (!(await checkBooking(c, { ...slot, roomId: null, therapistId: tid }))) { notes.push(roomOnly); roomId = null; problem = null; }
      }
      if (problem) { notes.push(problem); roomId = null; tid = null; }
      const s = (await c.query(
        `INSERT INTO treatment_sessions(patient_id,session_date,start_time,end_time,practitioner_id,status,room_id,therapist_id,prescription_treatment_id,treatment_name,session_type,location_id)
         VALUES($1,$2,$3,$4,$5,'PLANNED',$6,$7,$8,$9,$10,$11) RETURNING id`,
        [line.patient_id, slot.sessionDate, slot.startTime, slot.endTime, req.auth.user_id, roomId, tid, line.row_id, line.treatment_name, kind.type, req.auth.location_id])).rows[0];
      booked.push(s.id);
      if (notes.length) conflicts.push({ date: slot.sessionDate, time: `${slot.startTime}–${slot.endTime}`, treatment: line.treatment_name, problem: notes.join('; ') });
    }
    await audit(req, 'BOOK_PRESCRIBED_SESSIONS', 'prescription_treatments', line.row_id, line.patient_id,
      { treatment: line.treatment_name, startDate: b.startDate, sessions: booked.length, conflicts: conflicts.length });
    res.status(201).json({ booked: booked.length, conflicts });
  }));


  // ── Templates ───────────────────────────────────────────────────────────────
  app.get('/api/programmes', auth, async (req, res) => {
    const { rows } = await pool.query(`${PROGRAMME_SELECT} WHERE p.location_id=$1 ${req.query.all ? '' : 'AND p.active'} ORDER BY p.active DESC, lower(p.name)`, [req.auth.location_id]);
    res.json(rows);
  });

  app.post('/api/programmes', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
    const { error, value: v } = readProgramme(req.body || {});
    if (error) return res.status(400).json({ error });
    const p = (await c.query('INSERT INTO programmes(name,description,days,price,location_id) VALUES($1,$2,$3,$4,$5) RETURNING programme_id', [v.name, v.description, v.days, v.price, req.auth.location_id])).rows[0];
    const bad = await saveItems(c, p.programme_id, v.items);
    if (bad) return res.status(400).json({ error: bad });
    await audit(req, 'CREATE_PROGRAMME', 'programmes', p.programme_id);
    res.status(201).json((await c.query(`${PROGRAMME_SELECT} WHERE p.programme_id=$1`, [p.programme_id])).rows[0]);
  }));

  // PUT /api/programmes/:id  (the same body as POST; { active: false } alone removes it from use)
  app.put('/api/programmes/:id', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (b.active === false && b.name === undefined) {
      const r = await c.query('UPDATE programmes SET active=false WHERE programme_id=$1 AND location_id=$2 RETURNING programme_id', [req.params.id, req.auth.location_id]);
      if (!r.rowCount) return res.status(404).json({ error: 'Programme not found' });
      await audit(req, 'REMOVE_PROGRAMME', 'programmes', req.params.id, null, (typeof req.body?.reason === 'string' && req.body.reason.trim() ? { reason: req.body.reason.trim().slice(0, 500) } : {}));
      return res.json({ ok: true });
    }
    // { active: true } alone brings a removed programme back (Undo, U-11).
    if (b.active === true && b.name === undefined) {
      const r = await c.query('UPDATE programmes SET active=true WHERE programme_id=$1 AND NOT active AND location_id=$2 RETURNING programme_id', [req.params.id, req.auth.location_id]);
      if (!r.rowCount) return res.status(404).json({ error: 'Removed programme not found' });
      await audit(req, 'RESTORE_PROGRAMME', 'programmes', req.params.id);
      return res.json({ ok: true });
    }
    const { error, value: v } = readProgramme(b);
    if (error) return res.status(400).json({ error });
    const r = await c.query('UPDATE programmes SET name=$1,description=$2,days=$3,price=$4 WHERE programme_id=$5 AND active AND location_id=$6 RETURNING programme_id', [v.name, v.description, v.days, v.price, req.params.id, req.auth.location_id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Programme not found' });
    const bad = await saveItems(c, req.params.id, v.items);
    if (bad) return res.status(400).json({ error: bad });
    await audit(req, 'UPDATE_PROGRAMME', 'programmes', req.params.id);
    res.json((await c.query(`${PROGRAMME_SELECT} WHERE p.programme_id=$1`, [req.params.id])).rows[0]);
  }));

  // ── Programmes running now at this location (Dashboard) ─────────────────────
  // Active enrolments that have started; one that is past its end date but not yet closed is listed too (ended: true).
  app.get('/api/programmes/ongoing', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT e.enrolment_id, e.patient_id, p.name AS patient_name, p.uhid, e.name AS programme_name,
              to_char(e.start_date,'YYYY-MM-DD') AS start_date, to_char(e.end_date,'YYYY-MM-DD') AS end_date,
              (CURRENT_DATE - e.start_date + 1)::int AS day_number, (e.end_date - e.start_date + 1)::int AS days,
              (e.end_date < CURRENT_DATE) AS ended,
              count(ts.id) FILTER (WHERE ts.status<>'CANCELLED')::int AS total,
              count(ts.id) FILTER (WHERE ts.status='COMPLETED')::int AS completed,
              count(ts.id) FILTER (WHERE ts.status='MISSED')::int AS missed,
              count(ts.id) FILTER (WHERE ts.status<>'CANCELLED' AND ts.session_date=CURRENT_DATE)::int AS today,
              (SELECT json_build_object('reviewed_at',pr.reviewed_at,'decision',pr.decision,'reviewed_by_name',u.display_name)
                 FROM programme_reviews pr LEFT JOIN users u ON u.user_id=pr.reviewed_by WHERE pr.enrolment_id=e.enrolment_id ORDER BY pr.reviewed_at DESC LIMIT 1) AS last_review
         FROM patient_programmes e JOIN patients p ON p.patient_id=e.patient_id
         LEFT JOIN treatment_sessions ts ON ts.enrolment_id=e.enrolment_id
        WHERE e.status='ACTIVE' AND e.start_date<=CURRENT_DATE AND e.location_id=$1
        GROUP BY e.enrolment_id, p.name, p.uhid ORDER BY e.end_date, p.name`, [req.auth.location_id]);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_ONGOING_PROGRAMMES', tableName: 'patient_programmes', req, details: { programmes: rows.length } });
    res.json(rows);
  });

  // ── A patient's programmes ──────────────────────────────────────────────────
  app.get('/api/patients/:id/programmes', auth, requirePerm('clinical.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT e.*, to_char(e.start_date,'YYYY-MM-DD') AS start_date, to_char(e.end_date,'YYYY-MM-DD') AS end_date, l.name AS location_name,
              count(ts.id) FILTER (WHERE ts.status<>'CANCELLED')::int AS total,
              count(ts.id) FILTER (WHERE ts.status='COMPLETED')::int AS completed,
              count(ts.id) FILTER (WHERE ts.status='MISSED')::int AS missed,
              count(ts.id) FILTER (WHERE ts.status='PLANNED')::int AS planned,
              count(ts.id) FILTER (WHERE ts.status='PLANNED' AND ts.room_id IS NULL)::int AS without_room,
              (SELECT count(*)::int FROM programme_reviews pr WHERE pr.enrolment_id=e.enrolment_id) AS review_count,
              (SELECT json_build_object('reviewed_at',pr.reviewed_at,'decision',pr.decision,'tolerance',pr.tolerance,'day_number',pr.day_number,'reviewed_by_name',u.display_name)
                 FROM programme_reviews pr LEFT JOIN users u ON u.user_id=pr.reviewed_by WHERE pr.enrolment_id=e.enrolment_id ORDER BY pr.reviewed_at DESC LIMIT 1) AS last_review
         FROM patient_programmes e JOIN locations l ON l.location_id=e.location_id LEFT JOIN treatment_sessions ts ON ts.enrolment_id=e.enrolment_id
        WHERE e.patient_id=$1 GROUP BY e.enrolment_id, l.name ORDER BY e.start_date DESC, e.created_at DESC`, [req.params.id]);
    await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'programmes' });
    res.json(rows);
  });

  // POST /api/patients/:id/programmes { programmeId, startDate, therapistId?, price?, notes? }
  // Books every therapy of the programme. A planned room that is taken is swapped for a free room at the location. When
  // no room is free, or the chosen therapist is busy, nothing is booked: the enrolment is refused with the first clash.
  // POST .../programmes/check takes the same body and answers the same way, keeping nothing: the form's availability
  // check. It has its own path so that an older server without it answers 404 instead of booking.
  const enrol = transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!isUuid(b.programmeId)) return res.status(400).json({ error: 'Choose a programme' });
    if (!DATE.test(b.startDate || '')) return res.status(400).json({ error: 'Choose a start date' });
    if (b.therapistId && !isUuid(b.therapistId)) return res.status(400).json({ error: 'That therapist cannot be chosen' });
    if (b.startTime && !TIME.test(b.startTime)) return res.status(400).json({ error: 'Start time is not valid' });
    const dryRun = req.programmeCheck === true;
    if (dryRun) req.rollbackOnly = true;
    if (b.prescriptionId) {
      // Enrolling from a doctor's prescription: it must be this patient's, and not already enrolled.
      if (!isUuid(b.prescriptionId)) return res.status(400).json({ error: 'That prescription cannot be used' });
      const rx = (await c.query('SELECT programme_id FROM prescriptions WHERE prescription_id=$1 AND patient_id=$2 FOR UPDATE', [b.prescriptionId, req.params.id])).rows[0];
      if (!rx || !rx.programme_id) return res.status(404).json({ error: 'Prescribed programme not found' });
      if ((await c.query("SELECT 1 FROM patient_programmes WHERE prescription_id=$1 AND status<>'CANCELLED'", [b.prescriptionId])).rowCount)
        return res.status(409).json({ error: 'The patient is already enrolled in this prescribed programme' });
    }
    const p = (await c.query(`${PROGRAMME_SELECT} WHERE p.programme_id=$1 AND p.active AND p.location_id=$2`, [b.programmeId, req.auth.location_id])).rows[0];
    if (!p) return res.status(404).json({ error: 'Programme not found' });
    let price = p.price;
    if (b.price !== undefined && b.price !== null && String(b.price).trim() !== '') {
      price = Number(b.price);
      if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: 'Price is not valid' });
    }
    const endDate = addDays(b.startDate, p.days - 1);
    // The same patient in the same programme on overlapping dates is a duplicate (e.g. Enrol pressed twice): its
    // sessions would only clash with the first enrolment's. One that was cancelled or stopped does not count.
    await c.query("SELECT pg_advisory_xact_lock(hashtext('programme-enrol:' || $1))", [req.params.id]);
    const twin = (await c.query(
      `SELECT to_char(start_date,'DD.MM.YYYY') AS s, to_char(end_date,'DD.MM.YYYY') AS e FROM patient_programmes
        WHERE patient_id=$1 AND programme_id=$2 AND status IN ('ACTIVE','COMPLETED') AND start_date <= $4::date AND end_date >= $3::date
        ORDER BY start_date LIMIT 1`, [req.params.id, p.programme_id, b.startDate, endDate])).rows[0];
    if (twin) return res.status(409).json({ error: `The patient is already enrolled in ${p.name} from ${twin.s} to ${twin.e}. Cancel that enrolment first, or choose dates after it.` });
    const e = (await c.query(
      `INSERT INTO patient_programmes(patient_id,programme_id,name,start_date,end_date,price,notes,created_by,location_id,prescription_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date`,
      [req.params.id, p.programme_id, p.name, b.startDate, endDate, price, text(b.notes), req.auth.user_id, req.auth.location_id, b.prescriptionId || null])).rows[0];

    const therapistId = b.therapistId || null;
    // startTime moves the whole day's plan: the first therapy starts then, the others keep their gaps after it.
    const earliest = Math.min(...p.items.map(it => toMin(it.start_time)));
    const shift = b.startTime && p.items.length ? toMin(b.startTime) - earliest : 0;
    if (p.items.some(it => toMin(it.start_time) + shift + it.duration_minutes > 24 * 60))
      return res.status(400).json({ error: 'With this start time a therapy would end after midnight: choose an earlier time' });
    const conflicts = [];
    let booked = 0;
    for (const it of p.items) {
      // Rooms that can stand in when the planned room is taken: active rooms at this location, in the planned room's
      // department when it has one, in the clinic's room order.
      const spare = it.room_id ? (await c.query(
        `SELECT r.room_id, r.name FROM treatment_rooms r, (SELECT department_id FROM treatment_rooms WHERE room_id=$1) planned
          WHERE r.active AND r.location_id=$2 AND r.room_id<>$1 AND (planned.department_id IS NULL OR r.department_id=planned.department_id)
          ORDER BY r.sort_order, r.name`, [it.room_id, req.auth.location_id])).rows : [];
      for (let day = it.day_from; day <= it.day_to; day++) {
        const startMin = toMin(it.start_time) + shift;
        const slot = { sessionDate: addDays(b.startDate, day - 1), startTime: toTime(startMin), endTime: toTime(startMin + it.duration_minutes), status: 'PLANNED', locationId: req.auth.location_id, patientId: req.params.id };
        const taken = (room, therapist) => checkBooking(c, { ...slot, roomId: room, therapistId: therapist });
        // The planned room; when it is taken, the first spare room that is free; else no room.
        let roomId = it.room_id, tid = therapistId, moved = false;
        const notes = [];
        const busy = roomId ? await taken(roomId, null) : null;
        if (busy) {
          let alt = null;
          for (const r of spare) if (!(await taken(r.room_id, null))) { alt = r; break; }
          roomId = alt ? alt.room_id : null;
          moved = !!alt;
          notes.push(alt ? `${alt.name} used instead: ${busy}` : busy);
        }
        // The therapist, in whichever room the session got.
        const therapistBusy = tid ? await taken(roomId, tid) : null;
        if (therapistBusy) { notes.push(therapistBusy); tid = null; }
        // Needs attention when a planned room or therapist is missing; a session moved to another room does not.
        const gap = (!!it.room_id && !roomId) || !!therapistBusy;
        await c.query(
          `INSERT INTO treatment_sessions(patient_id,session_date,start_time,end_time,practitioner_id,status,room_id,therapist_id,enrolment_id,treatment_name,location_id)
           VALUES($1,$2,$3,$4,$5,'PLANNED',$6,$7,$8,$9,$10)`,
          [req.params.id, slot.sessionDate, slot.startTime, slot.endTime, req.auth.user_id, roomId, tid, e.enrolment_id, it.treatment_name, req.auth.location_id]);
        booked++;
        if (notes.length) conflicts.push({ date: slot.sessionDate, time: `${slot.startTime}–${slot.endTime}`, treatment: it.treatment_name, problem: notes.join('; '), moved, gap });
      }
    }
    // A room or therapist that is not free: refuse the whole enrolment (the transaction is rolled back) with one message.
    const gaps = conflicts.filter(x => x.gap);
    if (gaps.length) {
      const first = gaps[0];
      const on = first.date.split('-').reverse().join('.');
      const more = gaps.length > 1 ? ` (and ${gaps.length - 1} more session${gaps.length > 2 ? 's' : ''})` : '';
      const why = first.problem.replace(/^.+? used instead: /, '');
      const todo = 'choose another start date, time, therapist or room, or cancel the other booking (Room schedule) first';
      return res.status(409).json({ error: `Already booked on ${on}: ${why}${more}. ${dryRun ? '' : 'Nothing was booked: '}${dryRun ? todo[0].toUpperCase() + todo.slice(1) : todo}.`, clashes: gaps.length });
    }
    if (dryRun) return res.json({ dryRun: true, booked, conflicts });
    await audit(req, 'ENROL_PROGRAMME', 'patient_programmes', e.enrolment_id, req.params.id, { programme: p.name, startDate: b.startDate, sessions: booked, conflicts: conflicts.filter(x => x.gap).length, otherRoom: conflicts.filter(x => x.moved).length });
    res.status(201).json({ enrolment: e, booked, conflicts });
  });
  app.post('/api/patients/:id/programmes/check', auth, requirePerm('sessions.write'), (req, res, next) => { req.programmeCheck = true; next(); }, enrol);
  app.post('/api/patients/:id/programmes', auth, requirePerm('sessions.write'), enrol);

  // PATCH /api/patient-programmes/:id { status: 'COMPLETED' | 'CANCELLED', notes? }
  // Cancelling also cancels the sessions not yet given; completing leaves any still planned as they are.
  app.patch('/api/patient-programmes/:id', auth, requirePerm('sessions.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!['COMPLETED', 'CANCELLED', 'ACTIVE'].includes(b.status)) return res.status(400).json({ error: 'Invalid programme status' });
    const cur = (await c.query('SELECT * FROM patient_programmes WHERE enrolment_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Programme not found' });
    if (cur.location_id !== req.auth.location_id) return res.status(403).json({ error: 'This programme is at another location: switch to it to change the programme' });
    if (cur.status === 'CANCELLED') return res.status(409).json({ error: 'This programme was cancelled' });
    if (cur.status === 'STOPPED') return res.status(409).json({ error: 'This programme was stopped by the doctor' });
    if (b.status === 'ACTIVE' && cur.status !== 'COMPLETED') return res.status(409).json({ error: 'Only a completed programme can be reopened' });
    const r = (await c.query('UPDATE patient_programmes SET status=$1, notes=COALESCE($2,notes) WHERE enrolment_id=$3 RETURNING *', [b.status, text(b.notes), cur.enrolment_id])).rows[0];
    let cancelled = 0;
    if (b.status === 'CANCELLED') cancelled = (await c.query("UPDATE treatment_sessions SET status='CANCELLED' WHERE enrolment_id=$1 AND status='PLANNED'", [cur.enrolment_id])).rowCount;
    await audit(req, 'UPDATE_PROGRAMME_ENROLMENT', 'patient_programmes', cur.enrolment_id, cur.patient_id, { status: b.status, cancelledSessions: cancelled });
    res.json({ ...r, cancelledSessions: cancelled });
  }));

  // ── Doctor review of a running programme ────────────────────────────────────
  // Therapies still to come (planned, from today) and every review so far.
  app.get('/api/patient-programmes/:id/reviews', auth, requirePerm('clinical.read'), async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Programme not found' });
    const e = (await pool.query('SELECT enrolment_id, patient_id FROM patient_programmes WHERE enrolment_id=$1', [req.params.id])).rows[0];
    if (!e) return res.status(404).json({ error: 'Programme not found' });
    const [remaining, reviews] = await Promise.all([
      pool.query(`SELECT treatment_name, count(*)::int AS planned, to_char(min(session_date),'YYYY-MM-DD') AS next_date, to_char(max(session_date),'YYYY-MM-DD') AS last_date,
                         to_char(min(start_time),'HH24:MI') AS start_time
                    FROM treatment_sessions WHERE enrolment_id=$1 AND status='PLANNED' AND session_date >= CURRENT_DATE
                   GROUP BY treatment_name ORDER BY min(session_date), treatment_name`, [e.enrolment_id]),
      pool.query(`SELECT r.*, u.display_name AS reviewed_by_name FROM programme_reviews r LEFT JOIN users u ON u.user_id=r.reviewed_by
                   WHERE r.enrolment_id=$1 ORDER BY r.reviewed_at DESC`, [e.enrolment_id]),
    ]);
    await audit(req, 'VIEW_PATIENT_MODULE', 'patients', e.patient_id, e.patient_id, { module: 'programme reviews' });
    res.json({ remaining: remaining.rows, reviews: reviews.rows });
  });

  // POST /api/patient-programmes/:id/reviews { tolerance, progress, decision, changes? }
  //   decision CONTINUE: no change. STOP: every session still to come is cancelled and the programme is marked stopped.
  //   MODIFY: changes, applied to sessions still planned from today on:
  //     { type: 'STOP_THERAPY', treatment }                 cancel the remaining sessions of a therapy
  //     { type: 'REPLACE_THERAPY', treatment, with }        give another therapy in the same slots
  //     { type: 'ADD_THERAPY', treatment, fromDate, toDate, startTime, durationMinutes }   book new sessions (no room yet)
  app.post('/api/patient-programmes/:id/reviews', auth, requirePerm('prescriptions.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Programme not found' });
    const e = (await c.query(`SELECT *, to_char(start_date,'YYYY-MM-DD') AS start_ymd, to_char(end_date,'YYYY-MM-DD') AS end_ymd,
        (CURRENT_DATE - start_date + 1) AS day_number, to_char(CURRENT_DATE,'YYYY-MM-DD') AS today FROM patient_programmes WHERE enrolment_id=$1 FOR UPDATE`, [req.params.id])).rows[0];
    if (!e) return res.status(404).json({ error: 'Programme not found' });
    if (e.location_id !== req.auth.location_id) return res.status(403).json({ error: 'This programme is at another location: switch to it to review the programme' });
    if (e.status !== 'ACTIVE') return res.status(409).json({ error: 'Only a running programme can be reviewed' });
    if (!['GOOD', 'FAIR', 'POOR'].includes(b.tolerance)) return res.status(400).json({ error: 'Choose how the patient tolerates the therapies' });
    const progress = text(b.progress, 4000);
    if (!progress || progress.length < 3) return res.status(400).json({ error: 'Write how the patient is progressing' });
    if (!['CONTINUE', 'MODIFY', 'STOP'].includes(b.decision)) return res.status(400).json({ error: 'Choose continue, modify or stop' });
    const changes = b.decision === 'MODIFY' ? b.changes : [];
    if (b.decision === 'MODIFY' && (!Array.isArray(changes) || !changes.length)) return res.status(400).json({ error: 'Add at least one change to the programme' });
    if (changes.length > 20) return res.status(400).json({ error: 'At most 20 changes in one review' });

    const FUTURE = `enrolment_id=$1 AND status='PLANNED' AND session_date >= CURRENT_DATE`;
    const applied = [];
    for (const [i, ch] of changes.entries()) {
      const line = `Change ${i + 1}`;
      const treatment = text(ch?.treatment, 200);
      if (!treatment) return res.status(400).json({ error: `${line}: choose the therapy` });
      if (ch.type === 'STOP_THERAPY' || ch.type === 'REPLACE_THERAPY') {
        let r;
        if (ch.type === 'STOP_THERAPY') {
          r = await c.query(`UPDATE treatment_sessions SET status='CANCELLED' WHERE ${FUTURE} AND treatment_name=$2`, [e.enrolment_id, treatment]);
        } else {
          const replacement = text(ch.with, 200);
          if (!replacement) return res.status(400).json({ error: `${line}: choose the therapy to give instead` });
          if (replacement === treatment) return res.status(400).json({ error: `${line}: the new therapy is the same as the old one` });
          r = await c.query(`UPDATE treatment_sessions SET treatment_name=$3 WHERE ${FUTURE} AND treatment_name=$2`, [e.enrolment_id, treatment, replacement]);
          applied.push({ type: ch.type, treatment, with: replacement, sessions: r.rowCount });
        }
        if (!r.rowCount) return res.status(409).json({ error: `${line}: ${treatment} has no sessions still to come` });
        if (ch.type === 'STOP_THERAPY') applied.push({ type: ch.type, treatment, sessions: r.rowCount });
      } else if (ch.type === 'ADD_THERAPY') {
        const { fromDate, toDate, startTime } = ch;
        const duration = Number(ch.durationMinutes);
        if (!DATE.test(fromDate || '') || !DATE.test(toDate || '') || toDate < fromDate) return res.status(400).json({ error: `${line}: give the first and last day` });
        if (fromDate < e.today) return res.status(400).json({ error: `${line}: new sessions cannot start in the past` });
        if (toDate > addDays(e.end_ymd, 30)) return res.status(400).json({ error: `${line}: new sessions can extend the programme by at most 30 days` });
        if (!TIME.test(startTime || '')) return res.status(400).json({ error: `${line}: give a start time` });
        if (!Number.isInteger(duration) || duration < 5 || duration > 600) return res.status(400).json({ error: `${line}: duration must be 5–600 minutes` });
        if (toMin(startTime) + duration >= 24 * 60) return res.status(400).json({ error: `${line}: the therapy must end before midnight` });
        let n = 0;
        for (let d = fromDate; d <= toDate; d = addDays(d, 1)) {
          await c.query(`INSERT INTO treatment_sessions(patient_id,session_date,start_time,end_time,practitioner_id,status,enrolment_id,treatment_name,location_id)
                         VALUES($1,$2,$3,$4,$5,'PLANNED',$6,$7,$8)`,
            [e.patient_id, d, startTime, toTime(toMin(startTime) + duration), req.auth.user_id, e.enrolment_id, treatment, e.location_id]);
          n++;
        }
        if (toDate > e.end_ymd) await c.query('UPDATE patient_programmes SET end_date=$1 WHERE enrolment_id=$2', [toDate, e.enrolment_id]);
        applied.push({ type: ch.type, treatment, fromDate, toDate, startTime, durationMinutes: duration, sessions: n });
      } else return res.status(400).json({ error: `${line}: unknown change` });
    }
    let cancelled = 0;
    if (b.decision === 'STOP') {
      cancelled = (await c.query(`UPDATE treatment_sessions SET status='CANCELLED' WHERE ${FUTURE}`, [e.enrolment_id])).rowCount;
      await c.query("UPDATE patient_programmes SET status='STOPPED' WHERE enrolment_id=$1", [e.enrolment_id]);
      applied.push({ type: 'STOP_PROGRAMME', sessions: cancelled });
    }
    const dayNumber = Math.max(1, Number(e.day_number));
    const r = (await c.query(`INSERT INTO programme_reviews(enrolment_id,patient_id,day_number,tolerance,progress,decision,changes,reviewed_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [e.enrolment_id, e.patient_id, dayNumber, b.tolerance, progress, b.decision, JSON.stringify(applied), req.auth.user_id])).rows[0];
    await audit(req, 'REVIEW_PROGRAMME', 'patient_programmes', e.enrolment_id, e.patient_id, { programme: e.name, day: dayNumber, decision: b.decision, changes: applied });
    res.status(201).json({ ...r, reviewed_by_name: req.auth.display_name ?? null });
  }));
}
