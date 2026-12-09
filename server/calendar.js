// Calendar extras:
//  - clash checks shared by appointments and blocks (a doctor's patients, meetings and lunch must not overlap unless
//    staff confirm),
//  - repeated bookings ("every day" / "every weekday"): the browser sends the extra start times in its own time zone,
//    so a repeat stays at the same clock time across summer/winter time changes,
//  - deleting an appointment booked by mistake (or the rest of its series),
//  - calendar blocks: a meeting or lunch for one doctor/therapist, or for the whole clinic when no one is set.
import crypto from 'node:crypto';
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

export const BLOCK_KINDS = ['MEETING', 'LUNCH'];
export const MAX_REPEAT = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status, message, extra) => { throw Object.assign(new Error(message), { status, ...extra }); };
const text = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const KIND_LABEL = { MEETING: 'a meeting', LUNCH: 'lunch' };

/** Length in minutes (default when not given), 5 to 480. */
export function minutesOf(v, fallback = 30) {
  const m = v === undefined || v === null || v === '' ? fallback : Number(v);
  if (!Number.isInteger(m) || m < 5 || m > 480) fail(400, 'Length must be between 5 and 480 minutes');
  return m;
}

/** The first start time plus the repeats (`alsoAt`), checked: valid, not in the past, at most MAX_REPEAT in all. */
export function startTimes(first, alsoAt) {
  const start = new Date(first);
  if (!first || Number.isNaN(start.getTime())) fail(400, 'Choose a valid date and time');
  if (alsoAt === undefined || alsoAt === null) return [start];
  if (!Array.isArray(alsoAt)) fail(400, 'Repeats must be a list of times');
  if (alsoAt.length + 1 > MAX_REPEAT) fail(400, `A booking can repeat at most ${MAX_REPEAT} times`);
  const all = [start];
  for (const v of alsoAt) {
    const d = new Date(v);
    if (typeof v !== 'string' || Number.isNaN(d.getTime())) fail(400, 'One of the repeat times is not valid');
    if (d <= start) fail(400, 'Repeats must come after the first booking');
    if (all.some(x => x.getTime() === d.getTime())) continue;
    all.push(d);
  }
  return all.sort((a, b) => a - b);
}

/**
 * What already fills [start, start+minutes) for this doctor/therapist: a scheduled patient appointment, or a meeting /
 * lunch of theirs or of the whole clinic. With patientId, the same patient already booked then (with anyone) also
 * counts; with no doctor set, any patient already booked at that time at this location counts.
 */
export async function findClash(c, { providerId, patientId = null, start, minutes, locationId, ignoreAppointment = null, ignoreBlock = null }) {
  const overlap = `a.status='SCHEDULED' AND ($4::uuid IS NULL OR a.appointment_id<>$4::uuid)
          AND a.appointment_at < $2::timestamptz + make_interval(mins => $3) AND a.appointment_at + make_interval(mins => a.duration_minutes) > $2::timestamptz`;
  if (patientId) {
    const a = (await c.query(
      `SELECT a.appointment_at AS at, p.name AS label, u.display_name AS provider_name FROM appointments a
         JOIN patients p ON p.patient_id=a.patient_id LEFT JOIN users u ON u.user_id=a.provider_user
        WHERE a.patient_id=$1 AND ${overlap} ORDER BY a.appointment_at LIMIT 1`, [patientId, start.toISOString(), minutes, ignoreAppointment])).rows[0];
    if (a) return { ...a, kind: 'SAME_PATIENT' };
  }
  if (!providerId) {
    const a = (await c.query(
      `SELECT a.appointment_at AS at, p.name AS label, u.display_name AS provider_name FROM appointments a
         JOIN patients p ON p.patient_id=a.patient_id LEFT JOIN users u ON u.user_id=a.provider_user
        WHERE a.location_id=$1 AND ${overlap} ORDER BY a.appointment_at LIMIT 1`, [locationId, start.toISOString(), minutes, ignoreAppointment])).rows[0];
    if (a) return { ...a, kind: 'SLOT_TAKEN' };
  }
  if (providerId) {
    const a = (await c.query(
      `SELECT a.appointment_at AS at, p.name AS label, u.display_name AS provider_name FROM appointments a
         JOIN patients p ON p.patient_id=a.patient_id LEFT JOIN users u ON u.user_id=a.provider_user
        WHERE a.provider_user=$1 AND a.status='SCHEDULED' AND ($4::uuid IS NULL OR a.appointment_id<>$4::uuid)
          AND a.appointment_at < $2::timestamptz + make_interval(mins => $3) AND a.appointment_at + make_interval(mins => a.duration_minutes) > $2::timestamptz
        ORDER BY a.appointment_at LIMIT 1`, [providerId, start.toISOString(), minutes, ignoreAppointment])).rows[0];
    if (a) return { ...a, kind: 'APPOINTMENT' };
  }
  const b = (await c.query(
    `SELECT b.starts_at AS at, b.kind, b.title, b.provider_user, u.display_name AS provider_name FROM calendar_blocks b LEFT JOIN users u ON u.user_id=b.provider_user
      WHERE ((b.provider_user=$1::uuid) OR (b.provider_user IS NULL AND b.location_id=$5)) AND ($4::uuid IS NULL OR b.block_id<>$4::uuid)
        AND b.starts_at < $2::timestamptz + make_interval(mins => $3) AND b.starts_at + make_interval(mins => b.duration_minutes) > $2::timestamptz
      ORDER BY b.starts_at LIMIT 1`, [providerId || null, start.toISOString(), minutes, ignoreBlock, locationId])).rows[0];
  if (b) return { at: b.at, kind: 'BLOCK', label: b.title || KIND_LABEL[b.kind] || 'a block', provider_name: b.provider_user ? b.provider_name : 'The whole clinic' };
  return null;
}

/** "Dr X already has <patient> booked at that time." / "... has lunch at that time." */
export function clashMessage(clash, question) {
  const end = question ? `. ${question}` : '.';
  const withWhom = clash.provider_name ? ` with ${clash.provider_name}` : '';
  if (clash.kind === 'SAME_PATIENT') return `${clash.label} already has an appointment${withWhom} at that time${end}`;
  if (clash.kind === 'SLOT_TAKEN') return `${clash.label} is already booked${withWhom} at that time${end}`;
  const who = clash.provider_name || 'That doctor';
  const what = clash.kind === 'APPOINTMENT' ? `${clash.label} booked` : clash.label;
  return `${who} already has ${what} at that time${question ? `. ${question}` : '.'}`;
}

/** Checks every start time; the first clash (with how many in all) is returned for the 409 answer. */
export async function clashesFor(c, times, args) {
  let first = null, count = 0, firstAt = null;
  for (const t of times) {
    const clash = await findClash(c, { ...args, start: t });
    if (clash) { count += 1; if (!first) { first = clash; firstAt = t; } }
  }
  return first ? { first, count, firstAt } : null;
}

export function clashError(found, total, question) {
  const many = total > 1 && found.count > 1 ? ` (${found.count} of the ${total} bookings clash)` : total > 1 ? ` (on ${found.firstAt.toISOString().slice(0, 10)})` : '';
  return { error: `${clashMessage(found.first)}${many} ${question}`, clash: true, clashes: found.count };
}

const BLOCK_SELECT = `SELECT b.block_id, b.kind, b.title, b.provider_user, b.starts_at, b.duration_minutes, b.series_id, b.note, b.created_at,
  u.display_name AS provider_name, cu.display_name AS created_by_name
  FROM calendar_blocks b LEFT JOIN users u ON u.user_id=b.provider_user LEFT JOIN users cu ON cu.user_id=b.created_by`;

async function providerOk(c, id) {
  if (!id) return null;
  if (typeof id !== 'string' || !UUID.test(id)) fail(400, 'Choose a valid doctor or therapist');
  if (!(await c.query('SELECT 1 FROM users WHERE user_id=$1 AND active', [id])).rows[0]) fail(400, 'Choose a valid doctor or therapist');
  return id;
}

export function registerCalendar({ app, pool, auth, audit }) {
  // GET /api/calendar-blocks?from=&to=: meetings and lunch at this location starting in [from, to).
  app.get('/api/calendar-blocks', auth, requirePerm('appointments.read'), async (req, res) => {
    const from = new Date(String(req.query.from || '')), to = new Date(String(req.query.to || ''));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to - from > 100 * 864e5) return res.status(400).json({ error: 'Choose a valid date range (up to 100 days)' });
    const { rows } = await pool.query(`${BLOCK_SELECT} WHERE b.location_id=$1 AND b.starts_at >= $2 AND b.starts_at < $3 ORDER BY b.starts_at LIMIT 1000`,
      [req.auth.location_id, from.toISOString(), to.toISOString()]);
    res.json(rows);
  });

  // POST /api/calendar-blocks { kind, title?, providerUser?, startsAt, durationMinutes, note?, alsoAt?, confirmClash? }
  app.post('/api/calendar-blocks', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!BLOCK_KINDS.includes(b.kind)) fail(400, 'Choose meeting or lunch');
    const times = startTimes(b.startsAt, b.alsoAt);
    if (times[0].getTime() < Date.now() - 5 * 60e3 && b.allowPast !== true) fail(400, 'This time has already passed. Confirm to add it to the calendar.');
    const minutes = minutesOf(b.durationMinutes, b.kind === 'LUNCH' ? 60 : 30);
    const provider = await providerOk(c, b.providerUser);
    if (provider) await c.query('SELECT doctor_id FROM doctor_availability WHERE doctor_id=$1 FOR UPDATE', [provider]);
    if (provider && !b.confirmClash) {
      const found = await clashesFor(c, times, { providerId: provider, minutes, locationId: req.auth.location_id });
      if (found) return res.status(409).json(clashError(found, times.length, 'Add it anyway?'));
    }
    const series = times.length > 1 ? crypto.randomUUID() : null;
    const made = [];
    for (const t of times) {
      made.push((await c.query(
        `INSERT INTO calendar_blocks(location_id,kind,title,provider_user,starts_at,duration_minutes,series_id,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING block_id`,
        [req.auth.location_id, b.kind, text(b.title, 120), provider, t.toISOString(), minutes, series, text(b.note), req.auth.user_id])).rows[0].block_id);
    }
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'CREATE_CALENDAR_BLOCK', tableName: 'calendar_blocks', recordId: made[0], req,
      details: { kind: b.kind, count: made.length, starts_at: times[0].toISOString(), minutes } });
    const row = (await c.query(`${BLOCK_SELECT} WHERE b.block_id=$1`, [made[0]])).rows[0];
    res.status(201).json({ ...row, created: made.length });
  }));

  // PUT /api/calendar-blocks/:id { startsAt?, durationMinutes?, providerUser?, kind?, title?, note?, confirmClash? }
  app.put('/api/calendar-blocks/:id', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
    if (!UUID.test(req.params.id)) fail(404, 'Not found');
    const cur = (await c.query('SELECT * FROM calendar_blocks WHERE block_id=$1 AND location_id=$2 FOR UPDATE', [req.params.id, req.auth.location_id])).rows[0];
    if (!cur) fail(404, 'Not found');
    const b = req.body || {};
    const start = b.startsAt === undefined ? new Date(cur.starts_at) : startTimes(b.startsAt)[0];
    const minutes = b.durationMinutes === undefined ? cur.duration_minutes : minutesOf(b.durationMinutes);
    const provider = b.providerUser === undefined ? cur.provider_user : await providerOk(c, b.providerUser || null);
    const kind = b.kind === undefined ? cur.kind : b.kind;
    if (!BLOCK_KINDS.includes(kind)) fail(400, 'Choose meeting or lunch');
    const moved = b.startsAt !== undefined || b.durationMinutes !== undefined || b.providerUser !== undefined;
    if (moved && b.startsAt !== undefined && start.getTime() < Date.now() - 5 * 60e3 && b.allowPast !== true && start.getTime() !== new Date(cur.starts_at).getTime()) fail(400, 'This time has already passed. Confirm to move it there.');
    if (moved && provider && !b.confirmClash) {
      const clash = await findClash(c, { providerId: provider, start, minutes, locationId: req.auth.location_id, ignoreBlock: cur.block_id });
      if (clash) return res.status(409).json({ error: clashMessage(clash, 'Move it anyway?'), clash: true });
    }
    await c.query(`UPDATE calendar_blocks SET starts_at=$2, duration_minutes=$3, provider_user=$4, kind=$5, title=$6, note=$7, updated_by=$8, updated_at=now() WHERE block_id=$1`,
      [cur.block_id, start.toISOString(), minutes, provider, kind, b.title === undefined ? cur.title : text(b.title, 120), b.note === undefined ? cur.note : text(b.note), req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_CALENDAR_BLOCK', tableName: 'calendar_blocks', recordId: cur.block_id, req,
      details: { from: { starts_at: cur.starts_at, minutes: cur.duration_minutes }, to: { starts_at: start.toISOString(), minutes } } });
    res.json((await c.query(`${BLOCK_SELECT} WHERE b.block_id=$1`, [cur.block_id])).rows[0]);
  }));

  // DELETE /api/calendar-blocks/:id?scope=following: this one, or this one and the later ones of its series.
  app.delete('/api/calendar-blocks/:id', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
    if (!UUID.test(req.params.id)) fail(404, 'Not found');
    const cur = (await c.query('SELECT * FROM calendar_blocks WHERE block_id=$1 AND location_id=$2 FOR UPDATE', [req.params.id, req.auth.location_id])).rows[0];
    if (!cur) fail(404, 'Not found');
    const following = req.query.scope === 'following' && cur.series_id;
    const { rows } = following
      ? await c.query('DELETE FROM calendar_blocks WHERE series_id=$1 AND starts_at >= $2 AND location_id=$3 RETURNING block_id', [cur.series_id, cur.starts_at, req.auth.location_id])
      : await c.query('DELETE FROM calendar_blocks WHERE block_id=$1 RETURNING block_id', [cur.block_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'DELETE_CALENDAR_BLOCK', tableName: 'calendar_blocks', recordId: cur.block_id, req,
      details: { kind: cur.kind, title: cur.title, starts_at: cur.starts_at, minutes: cur.duration_minutes, deleted: rows.length } });
    res.json({ deleted: rows.length });
  }));

  // DELETE /api/appointments/:id?scope=following: removes an appointment booked by mistake (or it and the later ones of
  // its series). A visit that took place, has an invoice or payment, or was booked online is kept: cancel it instead.
  // A scheduled one is first marked cancelled so the online booking system is told the slot is free again.
  app.delete('/api/appointments/:id', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
    if (!UUID.test(req.params.id)) fail(404, 'Appointment not found');
    const cur = (await c.query('SELECT * FROM appointments WHERE appointment_id=$1 AND location_id=$2 FOR UPDATE', [req.params.id, req.auth.location_id])).rows[0];
    if (!cur) fail(404, 'Appointment not found');
    const blocker = async a => {
      if (a.external_source) return 'it was booked online; cancel it instead so the online booking is updated';
      if (!['SCHEDULED', 'CANCELLED', 'NO_SHOW'].includes(a.status)) return 'the visit has already started or taken place';
      const linked = (await c.query(`SELECT (SELECT count(*) FROM billing_accounts WHERE appointment_id=$1) + (SELECT count(*) FROM payments WHERE appointment_id=$1) AS n`, [a.appointment_id])).rows[0];
      if (Number(linked.n) > 0) return 'it has an invoice or payment; cancel it instead';
      return null;
    };
    const why = await blocker(cur);
    if (why) fail(409, `This appointment cannot be deleted: ${why}.`);
    let targets = [cur];
    if (req.query.scope === 'following' && cur.series_id) {
      targets = (await c.query(`SELECT * FROM appointments WHERE series_id=$1 AND location_id=$2 AND appointment_at >= $3 ORDER BY appointment_at FOR UPDATE`,
        [cur.series_id, req.auth.location_id, cur.appointment_at])).rows;
    }
    await c.query("SELECT set_config('ayush.user_id', $1, true), set_config('ayush.change_reason', 'Deleted', true)", [req.auth.user_id]);
    let deleted = 0, kept = 0;
    for (const a of targets) {
      if (await blocker(a)) { kept += 1; continue; }
      if (a.status === 'SCHEDULED') await c.query("UPDATE appointments SET status='CANCELLED' WHERE appointment_id=$1", [a.appointment_id]);
      await c.query('DELETE FROM appointments WHERE appointment_id=$1', [a.appointment_id]);
      deleted += 1;
      await audit(req, 'DELETE_APPOINTMENT', 'appointments', a.appointment_id, a.patient_id, {
        appointment_at: a.appointment_at, minutes: a.duration_minutes, type: a.type, status: a.status, provider_user: a.provider_user, reason: a.reason, series: !!a.series_id });
    }
    res.json({ deleted, kept });
  }));
}
