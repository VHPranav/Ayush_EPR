// Treatment rooms and the daily therapy schedule: which room and therapist each therapy session uses.
// A room or a therapist can only have one session at a time; a booking that overlaps another is refused.
import { PERMISSIONS, requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { departmentFrom } from './departments.js';
import { futureSessionError, sessionDetails } from './validation.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = v => typeof v === 'string' && UUID.test(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
/** The clinic's time zone (as set for online booking), in which session dates and times are written. */
const CLINIC_TZ = "COALESCE((SELECT timezone FROM integration_settings LIMIT 1), current_setting('TimeZone'))";
/** Session statuses. MISSED = the patient did not come (programme attendance). */
export const STATUSES = ['COMPLETED', 'PLANNED', 'CANCELLED', 'MISSED'];
/** Whether a session in this status takes its room and therapist. */
const OCCUPYING = status => !['CANCELLED', 'MISSED'].includes(status);

/** Roles that can be chosen as the therapist of a session (those who may record sessions, and Super Admin). */
const THERAPIST_ROLES = ['SUPER_ADMIN', ...PERMISSIONS['sessions.write']];
/** Staff who can be a session's therapist at a location: a therapist role, and working at that location. */
const THERAPIST_SQL = `SELECT DISTINCT u.user_id, u.display_name FROM users u JOIN user_roles ur ON ur.user_id=u.user_id JOIN roles r ON r.role_id=ur.role_id
  JOIN user_locations ul ON ul.user_id=u.user_id AND ul.location_id=$2 WHERE u.active AND r.name=ANY($1)`;

/**
 * Checks the room and therapist of a session: both must exist, need a start and end time, and must be free then.
 * The room must be at `locationId` and the therapist work there. A therapist cannot be in two places at once, so their
 * sessions at every location count. Returns an error message, or null when the booking is fine. Call inside the
 * saving transaction.
 */
export async function checkBooking(c, { sessionDate, startTime, endTime, roomId, therapistId, status, excludeId, locationId, patientId }) {
  if (startTime && !TIME.test(startTime)) return 'Start time is not valid';
  if (endTime && !TIME.test(endTime)) return 'End time is not valid';
  if (startTime && endTime && endTime <= startTime) return 'The end time must be after the start time';
  if (!roomId && !therapistId) return null;
  if (roomId && !isUuid(roomId)) return 'That room does not exist or is no longer in use';
  if (therapistId && !isUuid(therapistId)) return 'That therapist cannot be chosen';
  // A cancelled or missed session does not take its room or therapist.
  if (!OCCUPYING(status)) return null;
  if (roomId && !(await c.query('SELECT 1 FROM treatment_rooms WHERE room_id=$1 AND active AND location_id=$2', [roomId, locationId])).rowCount) return 'That room does not exist at this location or is no longer in use';
  if (therapistId && !(await c.query(`${THERAPIST_SQL} AND u.user_id=$3`, [THERAPIST_ROLES, locationId, therapistId])).rowCount) return 'That therapist does not work at this location';
  if (!startTime || !endTime) return 'Give a start and end time to book a room or therapist';
  if (!DATE.test(sessionDate || '')) return 'Date is not valid';
  // One booking at a time per day, so two people cannot take the same slot at once.
  await c.query("SELECT pg_advisory_xact_lock(hashtext('therapy-schedule:' || $1))", [sessionDate]);
  // Blocked times: maintenance of a room, leave of a therapist (a block without times is the whole day).
  const block = (await c.query(
    `SELECT b.room_id, r.name AS room, u.display_name AS therapist, to_char(b.start_time,'HH24:MI') AS s, to_char(b.end_time,'HH24:MI') AS e, b.reason
       FROM resource_blocks b LEFT JOIN treatment_rooms r ON r.room_id=b.room_id LEFT JOIN users u ON u.user_id=b.user_id
      WHERE b.block_date=$1 AND (b.start_time IS NULL OR (b.start_time < $3::time AND b.end_time > $2::time))
        AND (($4::uuid IS NOT NULL AND b.room_id=$4) OR ($5::uuid IS NOT NULL AND b.user_id=$5))
      ORDER BY b.start_time NULLS FIRST LIMIT 1`,
    [sessionDate, startTime, endTime, roomId || null, therapistId || null])).rows[0];
  if (block) {
    const when = block.s ? `${block.s}–${block.e}` : 'all day';
    return `${block.room_id ? block.room : block.therapist} is not available ${when}${block.reason ? ` (${block.reason})` : ''}`;
  }
  const clash = (await c.query(
    `SELECT ts.room_id, ts.therapist_id, ts.patient_id, ts.treatment_name, to_char(ts.start_time,'HH24:MI') AS s, to_char(ts.end_time,'HH24:MI') AS e, r.name AS room, u.display_name AS therapist
       FROM treatment_sessions ts LEFT JOIN treatment_rooms r ON r.room_id=ts.room_id LEFT JOIN users u ON u.user_id=ts.therapist_id
      WHERE ts.session_date=$1 AND ts.status NOT IN ('CANCELLED','MISSED') AND ts.start_time < $3::time AND ts.end_time > $2::time
        AND (($4::uuid IS NOT NULL AND ts.room_id=$4) OR ($5::uuid IS NOT NULL AND ts.therapist_id=$5))
        AND ($6::uuid IS NULL OR ts.id<>$6)
      ORDER BY ts.start_time LIMIT 1`,
    [sessionDate, startTime, endTime, roomId || null, therapistId || null, excludeId || null])).rows[0];
  if (!clash && roomId) {
    // An appointment (consultation) booked in the room at that time. Session times are the clinic's local time.
    const appt = (await c.query(
      `SELECT r.name AS room, to_char(a.appointment_at AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS s,
              to_char((a.appointment_at + make_interval(mins => a.duration_minutes)) AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS e
         FROM appointments a JOIN treatment_rooms r ON r.room_id=a.room_id
        WHERE a.room_id=$1 AND a.status NOT IN ('CANCELLED','NO_SHOW')
          AND a.appointment_at < ($2::date + $4::time) AT TIME ZONE ${CLINIC_TZ}
          AND a.appointment_at + make_interval(mins => a.duration_minutes) > ($2::date + $3::time) AT TIME ZONE ${CLINIC_TZ}
        ORDER BY a.appointment_at LIMIT 1`, [roomId, sessionDate, startTime, endTime])).rows[0];
    if (appt) return `${appt.room} is already booked ${appt.s}–${appt.e} (appointment)`;
  }
  if (!clash) return null;
  // Say whose session it is: this patient's own (often a duplicate booking) or another patient's (no name is given).
  const what = clash.treatment_name ? ` (${clash.treatment_name})` : '';
  const whose = !patientId ? '' : clash.patient_id === patientId ? ` by this patient's other session${what}` : ` by another patient${what}`;
  return roomId && clash.room_id === roomId
    ? `${clash.room} is already booked ${clash.s}–${clash.e}${whose}`
    : `${clash.therapist} already has a session ${clash.s}–${clash.e}${whose ? whose.replace(' by ', ' with ') : ''}`;
}

/**
 * Checks the room of an appointment starting at `start` for `minutes`: it must be an active room at `locationId`, not
 * blocked then, and not taken by another appointment or a therapy session. Returns an error message or null. Call inside
 * the saving transaction (it takes the same per-day lock as session bookings).
 */
export async function checkAppointmentRoom(c, { roomId, start, minutes, locationId, excludeAppointment }) {
  if (!roomId) return null;
  if (!isUuid(roomId) || !(await c.query('SELECT 1 FROM treatment_rooms WHERE room_id=$1 AND active AND location_id=$2', [roomId, locationId])).rowCount)
    return 'That room does not exist at this location or is no longer in use';
  const end = new Date(start.getTime() + minutes * 60e3);
  // The clinic-local day(s) and times of the appointment, to compare with sessions and room blocks.
  const local = (await c.query(
    `SELECT to_char(($1::timestamptz AT TIME ZONE ${CLINIC_TZ})::date,'YYYY-MM-DD') AS day,
            to_char($1::timestamptz AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS s, to_char($2::timestamptz AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS e`,
    [start.toISOString(), end.toISOString()])).rows[0];
  await c.query("SELECT pg_advisory_xact_lock(hashtext('therapy-schedule:' || $1))", [local.day]);
  const block = (await c.query(
    `SELECT r.name AS room, to_char(b.start_time,'HH24:MI') AS s, to_char(b.end_time,'HH24:MI') AS e, b.reason
       FROM resource_blocks b JOIN treatment_rooms r ON r.room_id=b.room_id
      WHERE b.room_id=$1 AND b.block_date=$2::date
        AND (b.start_time IS NULL OR ((b.block_date + b.start_time) AT TIME ZONE ${CLINIC_TZ} < $4::timestamptz
                                      AND (b.block_date + b.end_time) AT TIME ZONE ${CLINIC_TZ} > $3::timestamptz))
      ORDER BY b.start_time NULLS FIRST LIMIT 1`, [roomId, local.day, start.toISOString(), end.toISOString()])).rows[0];
  if (block) return `${block.room} is not available ${block.s ? `${block.s}–${block.e}` : 'all day'}${block.reason ? ` (${block.reason})` : ''}`;
  const taken = (await c.query(
    `SELECT r.name AS room, x.s, x.e, x.what FROM (
       SELECT a.room_id, a.appointment_at AS at, to_char(a.appointment_at AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS s,
              to_char((a.appointment_at + make_interval(mins => a.duration_minutes)) AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS e, 'appointment' AS what
         FROM appointments a
        WHERE a.room_id=$1 AND a.status NOT IN ('CANCELLED','NO_SHOW') AND ($4::uuid IS NULL OR a.appointment_id<>$4)
          AND a.appointment_at < $3::timestamptz AND a.appointment_at + make_interval(mins => a.duration_minutes) > $2::timestamptz
       UNION ALL
       SELECT ts.room_id, (ts.session_date + ts.start_time) AT TIME ZONE ${CLINIC_TZ}, to_char(ts.start_time,'HH24:MI'), to_char(ts.end_time,'HH24:MI'), 'therapy session'
         FROM treatment_sessions ts
        WHERE ts.room_id=$1 AND ts.status NOT IN ('CANCELLED','MISSED') AND ts.start_time IS NOT NULL AND ts.end_time IS NOT NULL
          AND (ts.session_date + ts.start_time) AT TIME ZONE ${CLINIC_TZ} < $3::timestamptz
          AND (ts.session_date + ts.end_time) AT TIME ZONE ${CLINIC_TZ} > $2::timestamptz
     ) x JOIN treatment_rooms r ON r.room_id=x.room_id ORDER BY x.at LIMIT 1`,
    [roomId, start.toISOString(), end.toISOString(), excludeAppointment || null])).rows[0];
  return taken ? `${taken.room} is already booked ${taken.s}–${taken.e} (${taken.what})` : null;
}

const text = (v, max = 4000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function registerTherapyRooms({ app, pool, auth, audit }) {
  // GET /api/rooms (?all=1 includes rooms no longer in use)
  app.get('/api/rooms', auth, async (req, res) => {
    const { rows } = await pool.query(`SELECT r.*, d.name AS department_name FROM treatment_rooms r LEFT JOIN departments d ON d.department_id=r.department_id
      WHERE r.location_id=$1 ${req.query.all ? '' : 'AND r.active'} ORDER BY r.active DESC, r.sort_order, lower(r.name)`, [req.auth.location_id]);
    res.json(rows);
  });

  const roomBody = b => ({ name: text(b.name, 100), description: text(b.description, 500), sortOrder: Number.isInteger(Number(b.sortOrder)) ? Number(b.sortOrder) : 0 });
  const nameTaken = async (c, name, locationId, id) => (await c.query('SELECT 1 FROM treatment_rooms WHERE lower(name)=lower($1) AND active AND location_id=$2 AND ($3::uuid IS NULL OR room_id<>$3)', [name, locationId, id || null])).rowCount > 0;

  app.post('/api/rooms', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
    const b = roomBody(req.body || {});
    if (!b.name) return res.status(400).json({ error: 'Room name is required' });
    if (await nameTaken(c, b.name, req.auth.location_id)) return res.status(409).json({ error: `There is already a room called ${b.name}` });
    const departmentId = await departmentFrom(c, req.body?.departmentId);
    const r = (await c.query('INSERT INTO treatment_rooms(name,description,sort_order,location_id,department_id) VALUES($1,$2,$3,$4,$5) RETURNING *', [b.name, b.description, b.sortOrder, req.auth.location_id, departmentId])).rows[0];
    await audit(req, 'CREATE_ROOM', 'treatment_rooms', r.room_id);
    res.status(201).json(r);
  }));

  app.put('/api/rooms/:id', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
    const b = roomBody(req.body || {});
    const active = req.body?.active !== false;
    if (!b.name) return res.status(400).json({ error: 'Room name is required' });
    if (active && await nameTaken(c, b.name, req.auth.location_id, req.params.id)) return res.status(409).json({ error: `There is already a room called ${b.name}` });
    // Only rooms of the location the user is working in.
    // departmentId left out keeps the room's department (e.g. when a room is removed).
    const keep = req.body?.departmentId === undefined;
    const departmentId = keep ? null : await departmentFrom(c, req.body.departmentId);
    const r = (await c.query('UPDATE treatment_rooms SET name=$1,description=$2,sort_order=$3,active=$4,department_id=CASE WHEN $7 THEN department_id ELSE $8::uuid END WHERE room_id=$5 AND location_id=$6 RETURNING *', [b.name, b.description, b.sortOrder, active, req.params.id, req.auth.location_id, keep, departmentId])).rows[0];
    if (!r) return res.status(404).json({ error: 'Room not found' });
    await audit(req, active ? 'UPDATE_ROOM' : 'REMOVE_ROOM', 'treatment_rooms', r.room_id);
    res.json(r);
  }));

  // GET /api/therapists: staff at this location who can be booked as the therapist of a session.
  app.get('/api/therapists', auth, async (req, res) => {
    const { rows } = await pool.query(`${THERAPIST_SQL} ORDER BY u.display_name`, [THERAPIST_ROLES, req.auth.location_id]);
    res.json(rows);
  });

  // GET /api/therapy-schedule?date=YYYY-MM-DD: every therapy session of the day, with patient, room and therapist.
  app.get('/api/therapy-schedule', auth, requirePerm('appointments.read'), async (req, res) => {
    const date = String(req.query.date || '');
    if (!DATE.test(date)) return res.status(400).json({ error: 'Give a date as YYYY-MM-DD' });
    const { rows } = await pool.query(
      `SELECT ts.id, ts.patient_id, p.name AS patient_name, p.uhid, to_char(ts.session_date,'YYYY-MM-DD') AS session_date,
              to_char(ts.start_time,'HH24:MI') AS start_time, to_char(ts.end_time,'HH24:MI') AS end_time, ts.status,
              ts.room_id, r.name AS room_name, ts.therapist_id, t.display_name AS therapist_name,
              COALESCE(ts.treatment_name, pt.treatment_name) AS treatment_name, pp.name AS programme_name
         FROM treatment_sessions ts JOIN patients p ON p.patient_id=ts.patient_id
         LEFT JOIN treatment_rooms r ON r.room_id=ts.room_id LEFT JOIN users t ON t.user_id=ts.therapist_id
         LEFT JOIN prescription_treatments pt ON pt.row_id=ts.prescription_treatment_id
         LEFT JOIN patient_programmes pp ON pp.enrolment_id=ts.enrolment_id
        WHERE ts.session_date=$1 AND ts.location_id=$2 ORDER BY ts.start_time NULLS LAST, p.name`, [date, req.auth.location_id]);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_THERAPY_SCHEDULE', tableName: 'treatment_sessions', req, details: { date, sessions: rows.length } });
    res.json(rows);
  });

  // GET /api/room-appointments?date=YYYY-MM-DD: appointments booked in a room at this location on that (clinic) day,
  // with their clinic-local start and end, for the Room schedule.
  app.get('/api/room-appointments', auth, requirePerm('appointments.read'), async (req, res) => {
    const date = String(req.query.date || '');
    if (!DATE.test(date)) return res.status(400).json({ error: 'Give a date as YYYY-MM-DD' });
    const { rows } = await pool.query(
      `SELECT a.appointment_id, a.patient_id, p.name AS patient_name, p.uhid, a.type, a.reason, a.status, a.room_id, r.name AS room_name,
              u.display_name AS provider_name,
              to_char(a.appointment_at AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS start_time,
              to_char((a.appointment_at + make_interval(mins => a.duration_minutes)) AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS end_time
         FROM appointments a JOIN patients p ON p.patient_id=a.patient_id JOIN treatment_rooms r ON r.room_id=a.room_id
         LEFT JOIN users u ON u.user_id=a.provider_user
        WHERE a.location_id=$2 AND (a.appointment_at AT TIME ZONE ${CLINIC_TZ})::date = $1::date
        ORDER BY a.appointment_at`, [date, req.auth.location_id]);
    res.json(rows);
  });

  // Availability: times a room (maintenance, cleaning) or a therapist (leave, training) cannot be booked.
  // GET /api/resource-blocks?date=YYYY-MM-DD
  app.get('/api/resource-blocks', auth, requirePerm('appointments.read'), async (req, res) => {
    const date = String(req.query.date || '');
    if (!DATE.test(date)) return res.status(400).json({ error: 'Give a date as YYYY-MM-DD' });
    const { rows } = await pool.query(
      `SELECT b.block_id, b.room_id, r.name AS room_name, b.user_id, u.display_name AS user_name, to_char(b.block_date,'YYYY-MM-DD') AS block_date,
              to_char(b.start_time,'HH24:MI') AS start_time, to_char(b.end_time,'HH24:MI') AS end_time, b.reason
         FROM resource_blocks b LEFT JOIN treatment_rooms r ON r.room_id=b.room_id LEFT JOIN users u ON u.user_id=b.user_id
        WHERE b.block_date=$1
          -- rooms of this location, and leave of the staff who work here
          AND (r.location_id=$2 OR (b.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=b.user_id AND ul.location_id=$2)))
        ORDER BY b.start_time NULLS FIRST, r.name, u.display_name`, [date, req.auth.location_id]);
    res.json(rows);
  });

  // POST /api/resource-blocks { roomId | userId, dateFrom, dateTo?, startTime?, endTime?, reason }
  // One block per day from dateFrom to dateTo (at most 60 days), so leave of several days is one step.
  app.post('/api/resource-blocks', auth, requirePerm('sessions.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const roomId = b.roomId || null, userId = b.userId || null;
    if (!roomId === !userId || (roomId && !isUuid(roomId)) || (userId && !isUuid(userId))) return res.status(400).json({ error: 'Choose a room or a therapist' });
    const from = String(b.dateFrom || ''), to = String(b.dateTo || b.dateFrom || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Give a valid date (and an end date that is not before it)' });
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (days > 60) return res.status(400).json({ error: 'At most 60 days at a time' });
    const startTime = b.startTime || null, endTime = b.endTime || null;
    if (!startTime !== !endTime) return res.status(400).json({ error: 'Give both a start and end time, or neither for the whole day' });
    if (startTime && (!TIME.test(startTime) || !TIME.test(endTime) || endTime <= startTime)) return res.status(400).json({ error: 'The end time must be after the start time' });
    if (roomId && !(await c.query('SELECT 1 FROM treatment_rooms WHERE room_id=$1 AND active AND location_id=$2', [roomId, req.auth.location_id])).rowCount) return res.status(400).json({ error: 'That room does not exist at this location or is no longer in use' });
    if (userId && !(await c.query('SELECT 1 FROM users WHERE user_id=$1 AND active', [userId])).rowCount) return res.status(400).json({ error: 'That staff member does not exist' });
    const reason = text(b.reason, 200) || '';
    const r = await c.query(
      `INSERT INTO resource_blocks(room_id,user_id,block_date,start_time,end_time,reason,created_by)
       SELECT $1,$2,d::date,$5,$6,$7,$8 FROM generate_series($3::date,$4::date,interval '1 day') d RETURNING block_id`,
      [roomId, userId, from, to, startTime, endTime, reason, req.auth.user_id]);
    // Sessions already booked in that time are not moved; they are listed so they can be rebooked.
    const affected = (await c.query(
      `SELECT ts.id, p.name AS patient_name, to_char(ts.session_date,'YYYY-MM-DD') AS session_date, to_char(ts.start_time,'HH24:MI') AS start_time, to_char(ts.end_time,'HH24:MI') AS end_time
         FROM treatment_sessions ts JOIN patients p ON p.patient_id=ts.patient_id
        WHERE ts.session_date BETWEEN $1 AND $2 AND ts.status='PLANNED' AND (ts.room_id=$3 OR ts.therapist_id=$4)
          AND ($5::time IS NULL OR (ts.start_time < $6::time AND ts.end_time > $5::time))
        ORDER BY ts.session_date, ts.start_time`, [from, to, roomId, userId, startTime, endTime])).rows;
    // Appointments in the room (or with the staff member) then are listed the same way.
    affected.push(...(await c.query(
      `SELECT a.appointment_id AS id, p.name AS patient_name, to_char((a.appointment_at AT TIME ZONE ${CLINIC_TZ})::date,'YYYY-MM-DD') AS session_date,
              to_char(a.appointment_at AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS start_time,
              to_char((a.appointment_at + make_interval(mins => a.duration_minutes)) AT TIME ZONE ${CLINIC_TZ},'HH24:MI') AS end_time, true AS appointment
         FROM appointments a JOIN patients p ON p.patient_id=a.patient_id
        WHERE a.status='SCHEDULED' AND (a.room_id=$3 OR a.provider_user=$4)
          AND (a.appointment_at AT TIME ZONE ${CLINIC_TZ})::date BETWEEN $1 AND $2
          AND ($5::time IS NULL OR ((a.appointment_at AT TIME ZONE ${CLINIC_TZ})::time < $6::time
               AND ((a.appointment_at + make_interval(mins => a.duration_minutes)) AT TIME ZONE ${CLINIC_TZ})::time > $5::time))
        ORDER BY a.appointment_at`, [from, to, roomId, userId, startTime, endTime])).rows);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'CREATE_RESOURCE_BLOCK', tableName: 'resource_blocks', req,
      details: { roomId, userId, from, to, startTime, endTime, reason, affected: affected.length } });
    res.status(201).json({ created: r.rowCount, affected });
  }));

  app.delete('/api/resource-blocks/:id', auth, requirePerm('sessions.write'), transactional(pool, async (req, res, c) => {
    const r = await c.query('DELETE FROM resource_blocks WHERE block_id=$1 RETURNING block_id', [req.params.id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
    await audit(req, 'DELETE_RESOURCE_BLOCK', 'resource_blocks', req.params.id);
    res.json({ ok: true });
  }));

  // PATCH /api/treatment-sessions/:id: change a planned session (move it, change room or therapist, cancel it, or record
  // it as done). Completed and cancelled sessions are part of the record and stay as they are.
  app.patch('/api/treatment-sessions/:id', auth, requirePerm('sessions.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const cur = (await c.query(`SELECT *, to_char(session_date,'YYYY-MM-DD') AS day, to_char(start_time,'HH24:MI') AS st, to_char(end_time,'HH24:MI') AS et
      FROM treatment_sessions WHERE id=$1 FOR UPDATE`, [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Session not found' });
    if (cur.location_id !== req.auth.location_id) return res.status(403).json({ error: 'This session is at another location: switch to it to change the session' });
    if (cur.status !== 'PLANNED') return res.status(409).json({ error: 'Only a planned session can be changed' });
    const has = k => Object.prototype.hasOwnProperty.call(b, k);
    const next = {
      sessionDate: has('sessionDate') ? b.sessionDate : cur.day,
      startTime: has('startTime') ? b.startTime || null : cur.st,
      endTime: has('endTime') ? b.endTime || null : cur.et,
      roomId: has('roomId') ? b.roomId || null : cur.room_id,
      therapistId: has('therapistId') ? b.therapistId || null : cur.therapist_id,
      status: has('status') ? b.status : cur.status,
    };
    if (!STATUSES.includes(next.status)) return res.status(400).json({ error: 'Invalid session status' });
    if (!DATE.test(next.sessionDate || '')) return res.status(400).json({ error: 'Date is not valid' });
    const future = futureSessionError(next.sessionDate, next.status);
    if (future) return res.status(400).json({ error: future });
    const notes = ['preAssessment', 'procedureNotes', 'materials', 'tolerance', 'adverseEvent', 'postAssessment', 'response'];
    const cols = { preAssessment: 'pre_assessment', procedureNotes: 'procedure_notes', materials: 'materials', tolerance: 'tolerance', adverseEvent: 'adverse_event', postAssessment: 'post_assessment', response: 'response' };
    const value = k => (has(k) ? text(b[k]) : cur[cols[k]]);
    if (next.status === 'COMPLETED' && !value('procedureNotes')) return res.status(400).json({ error: 'Describe the procedure that was done' });
    // Type and details: changed only when sent; a new type without details keeps no details from the old type.
    const kind = has('sessionType') || has('details')
      ? sessionDetails(has('sessionType') ? b.sessionType : cur.session_type, has('details') ? b.details : (has('sessionType') && b.sessionType !== cur.session_type ? null : cur.details))
      : { type: cur.session_type, details: cur.details };
    if (kind.error) return res.status(400).json({ error: kind.error });
    const problem = await checkBooking(c, { ...next, excludeId: cur.id, locationId: cur.location_id, patientId: cur.patient_id });
    if (problem) return res.status(409).json({ error: problem });
    const r = (await c.query(
      `UPDATE treatment_sessions SET session_date=$1,start_time=$2,end_time=$3,room_id=$4,therapist_id=$5,status=$6,
         pre_assessment=$7,procedure_notes=$8,materials=$9,tolerance=$10,adverse_event=$11,post_assessment=$12,response=$13,
         practitioner_id=CASE WHEN $6='COMPLETED' THEN $14::uuid ELSE practitioner_id END,
         session_type=$16, details=$17
       WHERE id=$15 RETURNING *`,
      [next.sessionDate, next.startTime, next.endTime, next.roomId, next.therapistId, next.status, ...notes.map(value), req.auth.user_id, cur.id, kind.type, kind.details])).rows[0];
    await syncSessionPain(c, r, req.auth.user_id);
    await audit(req, 'UPDATE_TREATMENT_SESSION', 'treatment_sessions', r.id, r.patient_id, { status: r.status });
    res.json(r);
  }));
}

// A physiotherapy session's pain before / after (0-10) also goes to the patient's Progress as "Pain (NRS 0–10)" scores
// (timepoint BEFORE / AFTER, linked to the session), so it is charted with the other outcome scores. The scores are
// written again whenever the session is saved; only completed physiotherapy sessions have them.
const SESSION_PAIN_NOTE = 'From physiotherapy session';
export async function syncSessionPain(c, session, userId) {
  await c.query('DELETE FROM outcomes WHERE session_id=$1 AND narrative=$2', [session.id, SESSION_PAIN_NOTE]);
  if (session.status !== 'COMPLETED' || session.session_type !== 'PHYSIOTHERAPY' || !session.details) return;
  const scale = (await c.query(`SELECT * FROM assessment_scales WHERE domain='Pain' AND name LIKE 'Pain (NRS%' ORDER BY active DESC, sort_order LIMIT 1`)).rows[0];
  if (!scale) return;
  for (const [key, timepoint] of [['painBefore', 'BEFORE'], ['painAfter', 'AFTER']]) {
    const score = session.details[key];
    if (score === undefined || score === null) continue;
    await c.query(
      `INSERT INTO outcomes(patient_id,assessment_date,domain,scale_name,score,unit,narrative,assessor_id,scale_id,timepoint,patient_reported,session_id)
       SELECT $1::uuid,session_date,$3::text,$4::text,$5::numeric,$6::text,$7::text,$8::uuid,$9::uuid,$10::text,$11::boolean,id FROM treatment_sessions WHERE id=$2`,
      [session.patient_id, session.id, scale.domain, scale.name, score, scale.unit, SESSION_PAIN_NOTE, userId, scale.scale_id, timepoint, scale.patient_reported]);
  }
}
