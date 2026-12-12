// Clinic locations and which location a signed-in session works in. Patient records are shared; rooms, schedules,
// appointments, programmes and invoices are filtered to the session's location (req.auth.location_id).
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** The active locations a user may work in: all of them for a Super Administrator, else the ones assigned. */
export async function userLocations(db, userId, roles) {
  const all = (roles || []).includes('SUPER_ADMIN');
  const { rows } = await db.query(
    `SELECT l.location_id AS id, l.name, l.code FROM locations l
      WHERE l.active AND ($2 OR EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=$1 AND ul.location_id=l.location_id))
      ORDER BY l.is_default DESC, l.sort_order, l.name`, [userId, all]);
  // Someone with no location assigned (e.g. added before locations existed) works in the default location.
  if (!rows.length) return (await db.query(`SELECT location_id AS id, name, code FROM locations WHERE is_default`)).rows;
  return rows;
}

/** Makes sure a session has a location the user may use; returns { id, name, code } of it. */
export async function ensureSessionLocation(db, session) {
  const allowed = await userLocations(db, session.user_id, session.roles);
  const current = allowed.find(l => l.id === session.location_id) ?? allowed[0] ?? null;
  if (current && current.id !== session.location_id) await db.query('UPDATE sessions SET location_id=$1 WHERE session_id=$2', [current.id, session.session_id]);
  return { current, allowed };
}

export function registerLocations({ app, pool, auth, audit }) {
  // GET /api/locations: the active locations (?all=1, for administrators: also those no longer in use, with staff counts).
  app.get('/api/locations', auth, async (req, res) => {
    const all = req.query.all && req.auth.permissions.includes('users.manage');
    const { rows } = await pool.query(
      `SELECT l.*, (SELECT count(*)::int FROM user_locations ul JOIN users u ON u.user_id=ul.user_id WHERE ul.location_id=l.location_id AND u.active) AS staff
         FROM locations l ${all ? '' : 'WHERE l.active'} ORDER BY l.active DESC, l.is_default DESC, l.sort_order, l.name`);
    res.json(rows);
  });

  const readLocation = b => {
    const name = text(b.name, 100), code = String(b.code || '').trim().toUpperCase();
    if (!name) return { error: 'Location name is required' };
    if (!/^[A-Z0-9]{2,8}$/.test(code)) return { error: 'Short code must be 2–8 letters or digits (e.g. ME, LDN)' };
    const prefix = String(b.invoicePrefix ?? '').trim().toUpperCase() || null;
    if (prefix && !/^[A-Z0-9-]{1,12}$/.test(prefix)) return { error: 'Invoice series must be 1–12 letters, digits or dashes (e.g. PR-LDN)' };
    return { value: { name, code, address: text(b.address, 500), country: text(b.country, 100), prefix } };
  };

  app.post('/api/locations', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const { error, value: v } = readLocation(req.body || {});
    if (error) return res.status(400).json({ error });
    if ((await c.query('SELECT 1 FROM locations WHERE code=$1', [v.code])).rowCount) return res.status(409).json({ error: `The code ${v.code} is already used` });
    const r = (await c.query('INSERT INTO locations(name,code,address,country,invoice_prefix) VALUES($1,$2,$3,$4,$5) RETURNING *', [v.name, v.code, v.address, v.country, v.prefix])).rows[0];
    await audit(req, 'CREATE_LOCATION', 'locations', r.location_id);
    res.status(201).json(r);
  }));

  // PUT /api/locations/:id  { name, code, address, country, active }
  app.put('/api/locations/:id', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const { error, value: v } = readLocation(b);
    if (error) return res.status(400).json({ error });
    const cur = (await c.query('SELECT * FROM locations WHERE location_id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Location not found' });
    const active = b.active !== false;
    if (!active && cur.is_default) return res.status(400).json({ error: 'The main location cannot be closed' });
    if ((await c.query('SELECT 1 FROM locations WHERE code=$1 AND location_id<>$2', [v.code, cur.location_id])).rowCount) return res.status(409).json({ error: `The code ${v.code} is already used` });
    const r = (await c.query('UPDATE locations SET name=$1,code=$2,address=$3,country=$4,active=$5,invoice_prefix=$6 WHERE location_id=$7 RETURNING *',
      [v.name, v.code, v.address, v.country, active, b.invoicePrefix === undefined ? cur.invoice_prefix : v.prefix, cur.location_id])).rows[0];
    await audit(req, active ? 'UPDATE_LOCATION' : 'CLOSE_LOCATION', 'locations', r.location_id);
    res.json(r);
  }));

  // PUT /api/users/:id/locations { locationIds: [...] }: where a staff member works.
  app.put('/api/users/:id/locations', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const ids = req.body?.locationIds;
    if (!Array.isArray(ids) || !ids.length || ids.some(x => !UUID.test(String(x)))) return res.status(400).json({ error: 'Choose at least one location' });
    if (!(await c.query('SELECT 1 FROM users WHERE user_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'User not found' });
    const ok = (await c.query('SELECT location_id FROM locations WHERE location_id=ANY($1::uuid[]) AND active', [ids])).rows.map(r => r.location_id);
    if (ok.length !== new Set(ids).size) return res.status(400).json({ error: 'A chosen location does not exist or is closed' });
    await c.query('DELETE FROM user_locations WHERE user_id=$1', [req.params.id]);
    await c.query('INSERT INTO user_locations(user_id,location_id) SELECT $1, unnest($2::uuid[])', [req.params.id, ok]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SET_USER_LOCATIONS', tableName: 'users', recordId: req.params.id, req, details: { locations: ok } });
    res.json({ locationIds: ok });
  }));

  // GET /api/locations/:id/overview: one location at a glance: its staff, rooms, services (offered or not, with the
  // location's price beside the clinic rate) and a few counts. Read-only; editing stays on the Users and Treatment Master pages.
  app.get('/api/locations/:id/overview', auth, requirePerm('users.manage'), async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Location not found' });
    const loc = (await pool.query('SELECT * FROM locations WHERE location_id=$1', [req.params.id])).rows[0];
    if (!loc) return res.status(404).json({ error: 'Location not found' });
    const id = loc.location_id;
    const [staff, rooms, services, counts] = await Promise.all([
      // A Super Administrator works everywhere, so they are listed at every location as well.
      pool.query(`SELECT u.user_id, u.display_name, u.username,
                          COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles,
                          COALESCE((SELECT array_agg(d.name ORDER BY d.sort_order, d.name) FROM user_departments ud JOIN departments d ON d.department_id=ud.department_id
                                     WHERE ud.user_id=u.user_id AND d.active), '{}') AS departments,
                          EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id AND ul.location_id=$1) AS assigned
                     FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.user_id LEFT JOIN roles r ON r.role_id=ur.role_id
                    WHERE u.active
                    GROUP BY u.user_id
                   HAVING EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id AND ul.location_id=$1)
                       OR bool_or(r.name='SUPER_ADMIN')
                       OR ($2 AND NOT EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id))
                    ORDER BY lower(u.display_name)`, [id, loc.is_default]),
      pool.query(`SELECT r.room_id, r.name, r.description, d.name AS department
                     FROM treatment_rooms r LEFT JOIN departments d ON d.department_id=r.department_id
                    WHERE r.location_id=$1 AND r.active ORDER BY r.sort_order, lower(r.name)`, [id]),
      pool.query(`SELECT t.treatment_id, t.name, t.category, d.name AS department, t.rate, p.rate AS location_rate,
                          NOT EXISTS (SELECT 1 FROM treatment_location_unavailable x WHERE x.treatment_id=t.treatment_id AND x.location_id=$1) AS offered
                     FROM treatment_master t LEFT JOIN departments d ON d.department_id=t.department_id
                     LEFT JOIN treatment_location_prices p ON p.treatment_id=t.treatment_id AND p.location_id=$1
                    WHERE t.active ORDER BY lower(COALESCE(t.category,'')), lower(t.name)`, [id]),
      pool.query(`SELECT (SELECT count(*)::int FROM patients WHERE location_id=$1) AS patients,
                          (SELECT count(*)::int FROM appointments WHERE location_id=$1 AND appointment_at >= now() AND status NOT IN ('CANCELLED','NO_SHOW')) AS upcoming_appointments,
                          (SELECT count(*)::int FROM patient_programmes WHERE location_id=$1 AND status='ACTIVE') AS active_programmes`, [id]),
    ]);
    res.json({ location: loc, staff: staff.rows, rooms: rooms.rows, services: services.rows, counts: counts.rows[0] });
  });

  // POST /api/auth/location { locationId }: switch the signed-in session to another of the user's locations.
  app.post('/api/auth/location', auth, transactional(pool, async (req, res, c) => {
    const id = req.body?.locationId;
    const allowed = await userLocations(c, req.auth.user_id, req.auth.roles);
    const loc = allowed.find(l => l.id === id);
    if (!loc) return res.status(403).json({ error: 'You do not work at that location' });
    await c.query('UPDATE sessions SET location_id=$1 WHERE session_id=$2', [loc.id, req.auth.session_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SWITCH_LOCATION', tableName: 'sessions', recordId: req.auth.session_id, req, details: { location: loc.name } });
    res.json({ location: loc, locations: allowed });
  }));
}
