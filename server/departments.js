// Departments (Consultation, Panchakarma, Yoga, Physiotherapy…) and which services each location offers.
// Departments are clinic-wide. Staff (user_departments), treatment rooms and treatments each name their department;
// a treatment is offered at every location unless it is switched off at one (treatment_location_unavailable).
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

/**
 * Reads an optional department from a request body: null when none is given, else the id of an open department.
 * Throws a 400 for an unknown or closed department.
 */
export async function departmentFrom(db, value) {
  if (value === undefined || value === null || value === '') return null;
  if (!UUID.test(String(value))) fail(400, 'Department must be a valid identifier');
  if (!(await db.query('SELECT 1 FROM departments WHERE department_id=$1 AND active', [value])).rowCount) fail(400, 'That department does not exist or is closed');
  return value;
}

export function registerDepartments({ app, pool, auth, audit }) {
  // GET /api/departments: open departments (?all=1 for administrators: also closed ones), with how many staff,
  // rooms at the current location and services belong to each.
  app.get('/api/departments', auth, async (req, res) => {
    const all = req.query.all && req.auth.permissions.includes('users.manage');
    const { rows } = await pool.query(
      `SELECT d.department_id, d.name, d.description, d.active, d.sort_order,
              (SELECT count(*)::int FROM user_departments ud JOIN users u ON u.user_id=ud.user_id WHERE ud.department_id=d.department_id AND u.active) AS staff,
              (SELECT count(*)::int FROM treatment_rooms r WHERE r.department_id=d.department_id AND r.active AND r.location_id=$1) AS rooms,
              (SELECT count(*)::int FROM treatment_master t WHERE t.department_id=d.department_id AND t.active) AS services
         FROM departments d ${all ? '' : 'WHERE d.active'} ORDER BY d.active DESC, d.sort_order, lower(d.name)`, [req.auth.location_id]);
    res.json(rows);
  });

  const read = b => {
    const name = text(b.name, 100);
    if (!name) fail(400, 'Department name is required');
    return { name, description: text(b.description, 500), sortOrder: Number.isInteger(Number(b.sortOrder)) ? Number(b.sortOrder) : 0 };
  };
  const nameTaken = async (c, name, id) => (await c.query('SELECT 1 FROM departments WHERE lower(name)=lower($1) AND active AND ($2::uuid IS NULL OR department_id<>$2)', [name, id ?? null])).rowCount > 0;

  app.post('/api/departments', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const v = read(req.body || {});
    if (await nameTaken(c, v.name)) fail(409, `There is already a department called ${v.name}`);
    const r = (await c.query('INSERT INTO departments(name,description,sort_order,created_by) VALUES($1,$2,$3,$4) RETURNING *', [v.name, v.description, v.sortOrder, req.auth.user_id])).rows[0];
    await audit(req, 'CREATE_DEPARTMENT', 'departments', r.department_id, null, { name: r.name });
    res.status(201).json(r);
  }));

  // PUT /api/departments/:id { name, description, sortOrder, active }: active false closes it (links are kept).
  app.put('/api/departments/:id', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    if (!UUID.test(req.params.id)) fail(404, 'Department not found');
    const v = read(req.body || {});
    const active = req.body?.active !== false;
    if (active && await nameTaken(c, v.name, req.params.id)) fail(409, `There is already a department called ${v.name}`);
    const r = (await c.query('UPDATE departments SET name=$1,description=$2,sort_order=$3,active=$4 WHERE department_id=$5 RETURNING *',
      [v.name, v.description, v.sortOrder, active, req.params.id])).rows[0];
    if (!r) fail(404, 'Department not found');
    await audit(req, active ? 'UPDATE_DEPARTMENT' : 'CLOSE_DEPARTMENT', 'departments', r.department_id, null, { name: r.name });
    res.json(r);
  }));

  // PUT /api/users/:id/departments { departmentIds: [...] } (may be empty).
  app.put('/api/users/:id/departments', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const ids = req.body?.departmentIds;
    if (!Array.isArray(ids) || ids.length > 50 || ids.some(x => !UUID.test(String(x)))) fail(400, 'departmentIds must be a list of departments');
    if (!UUID.test(req.params.id) || !(await c.query('SELECT 1 FROM users WHERE user_id=$1', [req.params.id])).rowCount) fail(404, 'User not found');
    const ok = (await c.query('SELECT department_id FROM departments WHERE department_id=ANY($1::uuid[]) AND active', [ids])).rows.map(r => r.department_id);
    if (ok.length !== new Set(ids).size) fail(400, 'A chosen department does not exist or is closed');
    await c.query('DELETE FROM user_departments WHERE user_id=$1', [req.params.id]);
    if (ok.length) await c.query('INSERT INTO user_departments(user_id,department_id) SELECT $1, unnest($2::uuid[])', [req.params.id, ok]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SET_USER_DEPARTMENTS', tableName: 'users', recordId: req.params.id, req, details: { departments: ok } });
    res.json({ departmentIds: ok });
  }));

  // PUT /api/treatment-master/:id/offered { offered }: whether the location the user works in offers this service.
  app.put('/api/treatment-master/:id/offered', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
    if (typeof req.body?.offered !== 'boolean') fail(400, 'offered must be true or false');
    if (!UUID.test(req.params.id) || !(await c.query('SELECT 1 FROM treatment_master WHERE treatment_id=$1', [req.params.id])).rowCount) fail(404, 'Treatment not found');
    if (req.body.offered) await c.query('DELETE FROM treatment_location_unavailable WHERE treatment_id=$1 AND location_id=$2', [req.params.id, req.auth.location_id]);
    else await c.query(`INSERT INTO treatment_location_unavailable(treatment_id,location_id,set_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [req.params.id, req.auth.location_id, req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: req.body.offered ? 'OFFER_TREATMENT_AT_LOCATION' : 'STOP_TREATMENT_AT_LOCATION', tableName: 'treatment_master', recordId: req.params.id, req, details: { location: req.auth.location_id } });
    res.json({ offered: req.body.offered });
  }));
}
