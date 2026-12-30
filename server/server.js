import express from 'express';
import helmet from 'helmet';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import multer from 'multer';
import { closeDatabase, getDatabasePool } from './db.js';
import { ALL_ROLES, permissionsFor, requirePerm } from './permissions.js';
import { bootstrapAccounts } from './bootstrap.js';
import { patientLinks } from './patient-links.js';
import { transactional } from './transaction.js';
import { registerChartSafety, visitForWrite, checkPrescriptionLine } from './chart-safety.js';
import { validateUpload } from './uploads.js';
import { registerIntake } from './intake.js';
import { phoneError } from './phone.js';
import { registerWafloAdmin } from './waflo-admin.js';
import { registerWaflo } from './waflo.js';
import { herbalItemLine, herbalItems, herbalPrices, herbalTypeLine, registerInvoices } from './invoices.js';
import { registerPrescriptionSettings } from './prescription-settings.js';
import { registerShipping } from './shipping.js';
import { registerPatientImport } from './patient-import.js';
import { registerTherapyRooms, checkBooking, checkAppointmentRoom, isUuid, syncSessionPain } from './therapy-rooms.js';
import { registerProgrammes, prescribedSessions } from './programmes.js';
import { registerLocations, ensureSessionLocation, userLocations } from './locations.js';
import { registerFinance, accountMoney, recordReceipt, METHODS } from './finance.js';
const round2 = n => Math.round(n * 100) / 100;
import { registerReviews, scoreError, TIMEPOINTS } from './reviews.js';
import { registerReports } from './reports.js';
import { registerPurchases } from './purchases.js';
import { registerGovernance } from './governance.js';
import { logError, registerMonitoring, requestLogger } from './monitoring.js';
import { registerPortal } from './portal.js';
import { registerPatientMerge } from './patient-merge.js';
import { registerStockAdjustments, recordAdjustment } from './stock-adjustments.js';
import { registerClinicalDocuments } from './clinical-documents.js';
import { registerDepartments, departmentFrom } from './departments.js';
import { registerCalendar, findClash, clashesFor, clashError, clashMessage, minutesOf, startTimes } from './calendar.js';
import { dispensePrescription } from './dispensing.js';
import { clinicToday, dobError, emailError, futureSessionError, hasText, finiteNumber, missing, nonNegative, prescriptionError, requiredText, sessionDetails } from './validation.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const PASSWORD_SALT = process.env.PASSWORD_SALT || '';
if (IS_PROD && (PASSWORD_SALT.length < 16 || PASSWORD_SALT.includes('CHANGE_ME'))) {
  console.error('Refusing to start: set PASSWORD_SALT to a long random value (16+ characters) in .env.');
  process.exit(1);
}
// Number of reverse proxies in front of the API (the Next.js server counts as one), so req.ip is the real client.
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
app.disable('x-powered-by');
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 8);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 20);
const STORAGE_DIR = process.env.STORAGE_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'storage');
fs.mkdirSync(STORAGE_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, STORAGE_DIR),
  filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});
const ALLOWED_UPLOADS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.txt', '.csv']);
const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    ALLOWED_UPLOADS.has(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(Object.assign(new Error('That file type is not allowed'), { status: 400 })),
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use('/api', requestLogger);
const parseClinicalBody = express.json({ limit: '4mb' });
app.use((req,res,next)=> /^\/api\/integration\/v1(?:\/|$)/i.test(req.path) ? next() : parseClinicalBody(req,res,next));
// API responses carry patient data: never let a browser or proxy cache them.
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Patient numbers: the clinic's "4063/2026" (see migrations/007_patient_numbers.sql) or the older "AY-2026-00001".
// In a URL the slash is sent encoded (4063%2F2026).
const UHID_RE = /^(\d{1,9}\/\d{4}|AY-\d{4}-\d{5,})$/;
// Every :id in a route is a UUID (a patient may also be looked up by UHID); reject anything else before it reaches SQL.
app.param('id', (req, res, next, id) => {
  if (UUID_RE.test(id) || (UHID_RE.test(id) && req.method === 'GET' && req.route?.path === '/api/patients/:id')) return next();
  res.status(404).json({ error: 'Not found' });
});

app.param('recordId', (req, res, next, id) => UUID_RE.test(id) ? next() : res.status(404).json({ error: 'Not found' }));

const pool = await getDatabasePool();
await pool.query('INSERT INTO roles(name) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [ALL_ROLES]);

const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const scryptHash = s => crypto.scryptSync(s, PASSWORD_SALT || 'CHANGE_ME_SALT', 32).toString('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
// Accounts still on the old unsalted SHA-256 format are refused in production (reset their password first).
const passwordMatches = (password, stored) =>
  stored?.startsWith('scrypt$')
    ? safeEqual(stored.slice(7), scryptHash(password))
    : !IS_PROD && !!stored && safeEqual(sha256(password), stored);
const securePassword = s => 'scrypt$' + scryptHash(s);
await bootstrapAccounts(pool, { isProd: IS_PROD, hash: securePassword, minPassword: 12 });
const token = () => crypto.randomBytes(32).toString('hex');

/** The location a patient is registered at, and whether that is another location than the one given. A patient booked
 *  or treated at the given location counts as that location's patient as well. */
async function patientLocationInfo(db, patientId, locationId) {
  const r = (await db.query(
    `SELECT p.location_id,
            EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=p.patient_id AND a.location_id=$2)
         OR EXISTS (SELECT 1 FROM treatment_sessions t WHERE t.patient_id=p.patient_id AND t.location_id=$2) AS seen_here
       FROM patients p WHERE p.patient_id::text=$1`, [String(patientId), locationId])).rows[0];
  if (!r?.location_id) return {};
  return { patientLocation: r.location_id, otherLocation: r.location_id !== locationId && !r.seen_here };
}

const audit = async (c, optsOrAction, ...rest) => {
  let userId = null, sessionId = null, action, tableName = null, recordId = null, req = null, details = null;
  let client = pool;

  if (typeof optsOrAction === 'string') {
    req = c;
    client = req.db || pool;
    action = optsOrAction;
    tableName = rest[0] || null;
    recordId = rest[1] || null;
    // Details are kept even without a patient (e.g. the reason for removing a stock line, U-11).
    details = rest[2] || rest[3] ? { ...(rest[2] ? { patientId: rest[2] } : {}), ...(rest[3] || {}) } : null;
    userId = req?.auth?.user_id || null;
    sessionId = req?.auth?.session_id || null;
  } else {
    if (c && typeof c.query === 'function') client = c;
    const opts = optsOrAction || {};
    userId = opts.userId || null;
    sessionId = opts.sessionId || null;
    action = opts.action;
    tableName = opts.tableName || null;
    recordId = opts.recordId || null;
    req = opts.req || null;
    details = opts.details || null;
  }

  // Where the user was working, and for a look at a patient's record, whether the patient belongs to another location
  // (registered there and never booked or treated at the user's location). The Audit page filters on otherLocation.
  const location = req?.auth?.location_id || null;
  if (location) {
    details = details === null || details === undefined ? {} : typeof details === 'object' ? { ...details } : { detail: String(details) };
    details.location = location;
    if (details.patientId && /^VIEW_/.test(action)) Object.assign(details, await patientLocationInfo(client, details.patientId, location));
    if (!Object.keys(details).length) details = null;
  }
  const jsonDetails = details !== null && details !== undefined
    ? (typeof details === 'object' ? JSON.stringify(details) : JSON.stringify({ detail: String(details) }))
    : null;

  await client.query(
    'INSERT INTO audit_log(user_id,session_id,action,table_name,record_id,ip_address,user_agent,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [userId, sessionId, action, tableName, recordId, req?.ip || null, req?.get?.('user-agent') || null, jsonDetails]
  );
};

app.get('/api/health', async (_req, res) => {
  try {
    const r = await pool.query('SELECT now() AS server_time');
    res.json({ ok: true, database: 'connected', serverTime: r.rows[0].server_time });
  } catch (e) {
    res.status(503).json({ ok: false, error: 'database unavailable' });
  }
});

async function auth(req, res, next) {
  if (req.auth) return next(); // already checked for this request (the record-access guard runs it first)
  const raw = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!raw) return res.status(401).json({ error: 'Authentication required' });
  const { rows } = await pool.query(
    `SELECT s.session_id,s.user_id,u.username,u.display_name,(SELECT billing_currency FROM integration_settings) AS billing_currency,array_agg(r.name) roles,
            s.location_id, l.name AS location_name, l.code AS location_code,
            -- the session's location is still open and still one of the user's (Super Administrators may use every location)
            (l.active AND (bool_or(r.name='SUPER_ADMIN') OR EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id AND ul.location_id=l.location_id))) AS location_ok
     FROM sessions s
     JOIN users u ON u.user_id=s.user_id
     LEFT JOIN locations l ON l.location_id=s.location_id
     LEFT JOIN user_roles ur ON ur.user_id=u.user_id
     LEFT JOIN roles r ON r.role_id=ur.role_id
     WHERE s.token_hash=$1 AND s.logout_at IS NULL AND s.expires_at>now() AND u.active
     GROUP BY s.session_id,u.user_id,l.location_id`,
    [sha256(raw)]
  );
  if (!rows[0]) return res.status(401).json({ error: 'Session expired or invalid' });
  res.set('X-Clinic-Currency',rows[0].billing_currency);
  const roles = rows[0].roles.filter(Boolean);
  req.auth = { ...rows[0], roles, permissions: permissionsFor(roles) };
  if (!rows[0].location_ok) {
    // No location yet (a session from before locations), or it was closed or taken from the user: use an allowed one.
    const { current } = await ensureSessionLocation(pool, req.auth);
    Object.assign(req.auth, { location_id: current?.id ?? null, location_name: current?.name ?? null, location_code: current?.code ?? null });
  }
  next();
}

// Failed-login throttle: 10 failures per account+IP and 40 per IP in 15 minutes, in memory (resets on restart).
const FAIL_WINDOW_MS = 15 * 60e3;
const failures = new Map();
const failKeys = (req, username) => [`u:${req.ip}:${username.toLowerCase()}`, `i:${req.ip}`];
const failLimits = [10, 40];
function throttled(keys) {
  const now = Date.now();
  return keys.some((k, i) => (failures.get(k) || []).filter(t => now - t < FAIL_WINDOW_MS).length >= failLimits[i]);
}
function recordFailure(keys) {
  const now = Date.now();
  for (const k of keys) failures.set(k, [...(failures.get(k) || []).filter(t => now - t < FAIL_WINDOW_MS), now]);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of failures) if (!v.some(t => now - t < FAIL_WINDOW_MS)) failures.delete(k);
}, 5 * 60e3).unref();

app.post('/api/auth/login', transactional(pool, async (req, res, c) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.status(400).json({ error: 'Username and password required' });
  const keys = failKeys(req, username);
  if (throttled(keys)) return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes.' });
  const { rows } = await c.query(
    `SELECT u.*,array_remove(array_agg(r.name),NULL) roles
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id=u.user_id
     LEFT JOIN roles r ON r.role_id=ur.role_id
     WHERE lower(u.username)=lower($1)
     GROUP BY u.user_id`,
    [username]
  );
  const u = rows[0];
  const ok = u && u.active && passwordMatches(password, u.password_hash);
  await audit(c, { userId: ok ? u.user_id : null, action: ok ? 'LOGIN_SUCCESS' : 'LOGIN_FAILURE', tableName: 'users', recordId: u?.user_id || null, req, details: { username } });
  if (!ok || !u.active) { recordFailure(keys); req.commitOnError = true; return res.status(401).json({ error: 'Invalid credentials' }); }
  failures.delete(keys[0]);

  const raw = token();
  const exp = new Date(Date.now() + SESSION_HOURS * 3600e3);
  const s = await c.query(
    'INSERT INTO sessions(user_id,token_hash,expires_at,ip_address,user_agent) VALUES($1,$2,$3,$4,$5) RETURNING session_id',
    [u.user_id, sha256(raw), exp, req.ip, req.get('user-agent')]
  );
  await audit(c, { userId: u.user_id, sessionId: s.rows[0].session_id, action: 'SESSION_CREATED', tableName: 'sessions', recordId: s.rows[0].session_id, req });
  // The session starts in the user's first location; with more than one, the app asks which one (POST /api/auth/location).
  const { current, allowed } = await ensureSessionLocation(c, { session_id: s.rows[0].session_id, user_id: u.user_id, roles: u.roles, location_id: null });
  res.json({ token: raw, expiresAt: exp, user: { currency:(await c.query("SELECT billing_currency FROM integration_settings")).rows[0].billing_currency, id: u.user_id, username: u.username, name: u.display_name, roles: u.roles, permissions: permissionsFor(u.roles),
    location: current, locations: allowed, chooseLocation: allowed.length > 1 } });
}));

app.post('/api/auth/logout', auth, transactional(pool, async (req, res, c) => {
  await c.query('UPDATE sessions SET logout_at=now() WHERE session_id=$1', [req.auth.session_id]);
  await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'LOGOUT', tableName: 'sessions', recordId: req.auth.session_id, req });
  res.json({ ok: true });
}));

app.get('/api/me', auth, async (req, res) => res.json({ id: req.auth.user_id, username: req.auth.username, name: req.auth.display_name, roles: req.auth.roles, permissions: req.auth.permissions,
  location: { id: req.auth.location_id, name: req.auth.location_name, code: req.auth.location_code }, locations: await userLocations(pool, req.auth.user_id, req.auth.roles) }));

// Re-checks the signed-in user's password, e.g. before a tablet handed to a patient returns to the EPR.
// Shares the failed-login throttle so it cannot be used to guess passwords.
app.post('/api/auth/verify-password', auth, async (req, res) => {
  const { password } = req.body || {};
  const keys = failKeys(req, req.auth.username);
  if (throttled(keys)) return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
  const r = await pool.query('SELECT password_hash FROM users WHERE user_id=$1', [req.auth.user_id]);
  if (typeof password !== 'string' || !passwordMatches(password, r.rows[0]?.password_hash)) {
    recordFailure(keys);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VERIFY_PASSWORD_FAILURE', tableName: 'users', recordId: req.auth.user_id, req });
    return res.status(403).json({ error: 'Incorrect password' });
  }
  failures.delete(keys[0]);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', auth, transactional(pool, async (req, res, c) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 12)
    return res.status(400).json({ error: 'New password must be at least 12 characters' });
  const r = await c.query('SELECT password_hash FROM users WHERE user_id=$1', [req.auth.user_id]);
  if (!r.rows[0] || !passwordMatches(currentPassword, r.rows[0].password_hash))
    return res.status(401).json({ error: 'Current password is incorrect' });
  await c.query('UPDATE users SET password_hash=$1 WHERE user_id=$2', [securePassword(newPassword), req.auth.user_id]);
  await c.query('UPDATE sessions SET logout_at=now() WHERE user_id=$1 AND logout_at IS NULL AND session_id<>$2', [req.auth.user_id, req.auth.session_id]);
  await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'PASSWORD_CHANGED', tableName: 'users', recordId: req.auth.user_id, req });
  res.json({ ok: true });
}));

// ---- User management (Super Admin) ----
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/i;
const MIN_PASSWORD = 12;
const validRoles = r => Array.isArray(r) && r.length > 0 && r.every(x => ALL_ROLES.includes(x));

const USER_SELECT = `
  SELECT u.user_id, u.username, u.display_name, u.active, u.created_at,
         COALESCE(array_remove(array_agg(DISTINCT r.name), NULL), '{}') AS roles,
         (SELECT max(s.created_at) FROM sessions s WHERE s.user_id = u.user_id) AS last_login,
         (u.password_hash NOT LIKE 'scrypt$%') AS legacy_password,
         (SELECT COALESCE(array_agg(ul.location_id::text), '{}') FROM user_locations ul WHERE ul.user_id = u.user_id) AS location_ids,
         (SELECT COALESCE(array_agg(ud.department_id::text), '{}') FROM user_departments ud JOIN departments d ON d.department_id=ud.department_id AND d.active WHERE ud.user_id = u.user_id) AS department_ids
  FROM users u
  LEFT JOIN user_roles ur ON ur.user_id = u.user_id
  LEFT JOIN roles r ON r.role_id = ur.role_id`;

async function setUserRoles(c, userId, roles) {
  await c.query('DELETE FROM user_roles WHERE user_id=$1', [userId]);
  await c.query('INSERT INTO user_roles(user_id, role_id) SELECT $1, role_id FROM roles WHERE name = ANY($2::text[])', [userId, roles]);
}

// Active Super Admins other than `excludeId`: there must always be at least one, or nobody can manage users.
async function otherActiveAdmins(c, excludeId) {
  const { rows } = await c.query(
    `SELECT count(*)::int AS n FROM users u JOIN user_roles ur ON ur.user_id=u.user_id JOIN roles r ON r.role_id=ur.role_id
     WHERE r.name='SUPER_ADMIN' AND u.active AND u.user_id <> $1`, [excludeId]);
  return rows[0].n;
}

app.get('/api/users', auth, requirePerm('users.manage'), async (_req, res) => {
  const { rows } = await pool.query(`${USER_SELECT} GROUP BY u.user_id ORDER BY lower(u.username)`);
  res.json(rows);
});

app.post('/api/users', auth, requirePerm('users.manage'), async (req, res) => {
  const { username, displayName, password, roles } = req.body || {};
  if (!USERNAME_RE.test(username || '')) return res.status(400).json({ error: 'Username must be 3-32 characters: letters, numbers, dot, dash or underscore' });
  if (!displayName?.trim()) return res.status(400).json({ error: 'Full name is required' });
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
  if (!validRoles(roles)) return res.status(400).json({ error: 'Choose at least one valid role' });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const u = await c.query('INSERT INTO users(username, display_name, password_hash) VALUES($1,$2,$3) RETURNING user_id', [username.toLowerCase(), displayName.trim(), securePassword(password)]);
    await setUserRoles(c, u.rows[0].user_id, roles);
    // Works at the locations chosen, or else at the main one.
    const locs = Array.isArray(req.body.locationIds) ? req.body.locationIds.filter(x => typeof x === 'string' && UUID_RE.test(x)) : [];
    await c.query(`INSERT INTO user_locations(user_id,location_id) SELECT $1, location_id FROM locations
      WHERE active AND (CASE WHEN cardinality($2::uuid[])>0 THEN location_id=ANY($2::uuid[]) ELSE is_default END)`, [u.rows[0].user_id, locs]);
    const deps = Array.isArray(req.body.departmentIds) ? req.body.departmentIds.filter(x => typeof x === 'string' && UUID_RE.test(x)) : [];
    if (deps.length) await c.query('INSERT INTO user_departments(user_id,department_id) SELECT $1, department_id FROM departments WHERE active AND department_id=ANY($2::uuid[])', [u.rows[0].user_id, deps]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'CREATE_USER', tableName: 'users', recordId: u.rows[0].user_id, req, details: { username: username.toLowerCase(), roles } });
    await c.query('COMMIT');
    const { rows } = await pool.query(`${USER_SELECT} WHERE u.user_id=$1 GROUP BY u.user_id`, [u.rows[0].user_id]);
    res.status(201).json(rows[0]);
  } catch (e) {
    await c.query('ROLLBACK');
    res.status(e.code === '23505' ? 409 : 400).json({ error: e.code === '23505' ? 'That username is already taken' : 'User could not be created' });
  } finally {
    c.release();
  }
});

app.put('/api/users/:id', auth, requirePerm('users.manage'), async (req, res) => {
  const { displayName, roles, active } = req.body || {};
  const id = req.params.id;
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const cur = await c.query(`${USER_SELECT} WHERE u.user_id::text=$1 GROUP BY u.user_id`, [id]);
    const user = cur.rows[0];
    if (!user) { await c.query('ROLLBACK'); return res.status(404).json({ error: 'User not found' }); }
    if (displayName !== undefined && !String(displayName).trim()) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Full name is required' }); }
    if (roles !== undefined && !validRoles(roles)) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Choose at least one valid role' }); }
    if (active !== undefined && typeof active !== 'boolean') { await c.query('ROLLBACK'); return res.status(400).json({ error: 'active must be true or false' }); }

    const self = user.user_id === req.auth.user_id;
    const losesAdmin = user.roles.includes('SUPER_ADMIN') && (active === false || (roles && !roles.includes('SUPER_ADMIN')));
    if (self && active === false) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'You cannot deactivate your own account' }); }
    if (losesAdmin && (await otherActiveAdmins(c, user.user_id)) === 0) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: 'At least one active Super Administrator must remain' });
    }

    if (displayName !== undefined) await c.query('UPDATE users SET display_name=$1 WHERE user_id=$2', [String(displayName).trim(), user.user_id]);
    if (active !== undefined) await c.query('UPDATE users SET active=$1 WHERE user_id=$2', [active, user.user_id]);
    if (roles !== undefined) await setUserRoles(c, user.user_id, roles);
    // A deactivated user is signed out everywhere immediately.
    if (active === false) await c.query('UPDATE sessions SET logout_at=now() WHERE user_id=$1 AND logout_at IS NULL', [user.user_id]);

    const action = active === false ? 'DEACTIVATE_USER' : active === true && !user.active ? 'ACTIVATE_USER' : 'UPDATE_USER';
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action, tableName: 'users', recordId: user.user_id, req, details: { username: user.username, roles: roles ?? undefined, active } });
    await c.query('COMMIT');
    const { rows } = await pool.query(`${USER_SELECT} WHERE u.user_id=$1 GROUP BY u.user_id`, [user.user_id]);
    res.json(rows[0]);
  } catch (e) {
    await c.query('ROLLBACK');
    res.status(400).json({ error: 'User could not be updated' });
  } finally {
    c.release();
  }
});

app.post('/api/users/:id/reset-password', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
  const { newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD) return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
  const u = await c.query('SELECT user_id, username FROM users WHERE user_id::text=$1', [req.params.id]);
  if (!u.rows[0]) return res.status(404).json({ error: 'User not found' });
  const target = u.rows[0];
  await c.query('UPDATE users SET password_hash=$1 WHERE user_id=$2', [securePassword(newPassword), target.user_id]);
  // Sign the user out everywhere (an admin resetting their own password keeps their current session).
  await c.query('UPDATE sessions SET logout_at=now() WHERE user_id=$1 AND logout_at IS NULL AND session_id <> $2', [target.user_id, target.user_id === req.auth.user_id ? req.auth.session_id : '00000000-0000-0000-0000-000000000000']);
  await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'RESET_PASSWORD', tableName: 'users', recordId: target.user_id, req, details: { username: target.username } });
  res.json({ ok: true });
}));

// ---- Patient numbers (Super Admin sets where the running number continues) ----
async function patientNumbers(db) {
  const seq = (await db.query('SELECT last_number FROM patient_number_sequence WHERE id')).rows[0];
  const used = (await db.query(String.raw`SELECT COALESCE(max(split_part(uhid,'/',1)::bigint),0) AS n FROM patients WHERE uhid ~ '^\d{1,9}/\d{4}$'`)).rows[0];
  const last = Number(seq?.last_number ?? 0);
  return { next: last + 1, highestUsed: Number(used.n), year: new Date().getFullYear() };
}
app.get('/api/settings/patient-number', auth, requirePerm('patients.view'), async (_req, res) => res.json(await patientNumbers(pool)));
app.put('/api/settings/patient-number', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
  const next = Number(req.body?.next);
  if (!Number.isInteger(next) || next < 1 || next > 999999999) return res.status(400).json({ error: 'Enter a whole number from 1 upwards' });
  await c.query('SELECT 1 FROM patient_number_sequence WHERE id FOR UPDATE');
  const { highestUsed } = await patientNumbers(c);
  if (next <= highestUsed) return res.status(400).json({ error: `Number ${highestUsed} is already used: the next number must be ${highestUsed + 1} or higher` });
  await c.query('UPDATE patient_number_sequence SET last_number=$1 WHERE id', [next - 1]);
  await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SET_PATIENT_NUMBER', tableName: 'patient_number_sequence', recordId: String(next), req, details: { next } });
  res.json(await patientNumbers(c));
}));

// Records of patients from another location. Patient records are shared, but the clinic chooses (Locations page) whether
// staff may open the record of a patient registered at another location who was never booked or treated at theirs:
//   OPEN: yes (default; the Audit log marks it), REASON: after giving a reason (it stays open to them for 12 hours;
//   Super Administrators too, as a clinic may have only administrators), RESTRICTED: only Super Administrators and the
//   Medical Director. Guards every /api/patients/:id/... route.
const CROSS_LOCATION_POLICIES = ['OPEN', 'REASON', 'RESTRICTED'];
const CROSS_LOCATION_REASONS = ['Continuing care', 'Emergency', 'Administration', 'Other'];
const CROSS_LOCATION_HOURS = 12;
const ALWAYS_CROSS_LOCATION = ['SUPER_ADMIN', 'MEDICAL_DIRECTOR'];
let crossPolicyCache = { at: 0, value: 'OPEN' };
async function crossLocationPolicy(db = pool, fresh = false) {
  if (!fresh && Date.now() - crossPolicyCache.at < 15000) return crossPolicyCache.value;
  const v = (await db.query(`SELECT value->>'policy' AS policy FROM app_settings WHERE key='cross_location_access'`)).rows[0]?.policy;
  crossPolicyCache = { at: Date.now(), value: CROSS_LOCATION_POLICIES.includes(v) ? v : 'OPEN' };
  return crossPolicyCache.value;
}
/** Whether the user gave a reason for this patient at this location in the last hours. */
async function hasCrossLocationGrant(db, req, patientId) {
  return (await db.query(
    `SELECT 1 FROM audit_log WHERE user_id=$1 AND action='OPEN_OTHER_LOCATION_RECORD' AND record_id=$2 AND details->>'location'=$3
        AND event_time > now() - make_interval(hours => $4) LIMIT 1`,
    [req.auth.user_id, patientId, req.auth.location_id, CROSS_LOCATION_HOURS])).rowCount > 0;
}
/** The patient a /api/patients/:id path names (by id or number, following a merge), or null. */
async function resolvePatient(db, idOrUhid) {
  const r = (await db.query('SELECT patient_id, merged_into FROM patients WHERE patient_id::text=$1 OR uhid=$1', [idOrUhid])).rows[0];
  return r ? (r.merged_into || r.patient_id) : null;
}
// Matched by hand rather than app.use('/api/patients/:id'): a mounted path would rewrite req.url, which breaks patient
// numbers with an encoded slash (/api/patients/4170%2F2026).
const PATIENT_PATH = /^\/api\/patients\/([^/]+)(?:\/|$)/;
app.use(async (req, res, next) => {
  const m = PATIENT_PATH.exec(req.path);
  if (!m) return next();
  try {
    const policy = await crossLocationPolicy();
    if (policy === 'OPEN') return next();
    let idOrUhid;
    try { idOrUhid = decodeURIComponent(m[1]); } catch { return next(); }
    // Sign-in check first; when it answers (401) itself, the request ends here.
    await new Promise((resolve, reject) => { res.once('finish', resolve); auth(req, res, e => (e ? reject(e) : resolve())).catch(reject); });
    if (res.headersSent || !req.auth) return;
    if (!req.auth.location_id) return next();
    const privileged = req.auth.roles.some(r => ALWAYS_CROSS_LOCATION.includes(r));
    if (privileged && policy === 'RESTRICTED') return next();
    const patientId = await resolvePatient(pool, idOrUhid);
    if (!patientId) return next(); // not a patient (e.g. /api/patients/export) or not found: the route answers
    const info = await patientLocationInfo(pool, patientId, req.auth.location_id);
    if (!info.otherLocation) return next();
    const where = (await pool.query('SELECT name FROM locations WHERE location_id=$1', [info.patientLocation])).rows[0]?.name ?? 'another location';
    if (policy === 'REASON') {
      if (await hasCrossLocationGrant(pool, req, String(patientId))) return next();
      return res.status(403).json({ error: `This patient is registered at ${where}. Give a reason to open the record.`, code: 'REASON_REQUIRED', patientId, patientLocation: where, reasons: CROSS_LOCATION_REASONS, hours: CROSS_LOCATION_HOURS });
    }
    await audit(req, 'REFUSE_OTHER_LOCATION_RECORD', 'patients', String(patientId), String(patientId));
    return res.status(403).json({ error: `This patient is registered at ${where}. Only a Super Administrator or the Medical Director can open records from another location.`, code: 'OTHER_LOCATION', patientId, patientLocation: where });
  } catch (e) { next(e); }
});

// GET / PUT /api/cross-location-access: the clinic's choice (read by everyone signed in, so the screens can explain it).
app.get('/api/cross-location-access', auth, async (_req, res) => {
  res.json({ policy: await crossLocationPolicy(pool, true), reasons: CROSS_LOCATION_REASONS, hours: CROSS_LOCATION_HOURS });
});
app.put('/api/cross-location-access', auth, requirePerm('users.manage'), async (req, res) => {
  const policy = String(req.body?.policy || '');
  if (!CROSS_LOCATION_POLICIES.includes(policy)) return res.status(400).json({ error: 'Choose Open, Ask for a reason or Restricted' });
  await pool.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('cross_location_access',$1,$2,now())
                    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify({ policy }), req.auth.user_id]);
  crossPolicyCache = { at: 0, value: 'OPEN' };
  await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SET_CROSS_LOCATION_ACCESS', tableName: 'app_settings', recordId: 'cross_location_access', req, details: { policy } });
  res.json({ policy, reasons: CROSS_LOCATION_REASONS, hours: CROSS_LOCATION_HOURS });
});
// POST /api/cross-location-access/:patientId { reason, note }: give the reason to open a patient from another location.
app.post('/api/cross-location-access/:patientId', auth, requirePerm('patients.view'), async (req, res) => {
  const reason = String(req.body?.reason || ''), note = String(req.body?.note || '').trim().slice(0, 500);
  if (!CROSS_LOCATION_REASONS.includes(reason)) return res.status(400).json({ error: 'Choose a reason' });
  if (reason === 'Other' && !note) return res.status(400).json({ error: 'Write the reason' });
  const patientId = await resolvePatient(pool, req.params.patientId);
  if (!patientId) return res.status(404).json({ error: 'Patient not found' });
  await audit(req, 'OPEN_OTHER_LOCATION_RECORD', 'patients', String(patientId), String(patientId), { reason, note: note || undefined });
  res.status(201).json({ ok: true, hours: CROSS_LOCATION_HOURS });
});

registerChartSafety({ app, pool, auth, audit });
registerIntake({ app, pool, auth, audit, storageDir: STORAGE_DIR, findPossibleDuplicates });
registerWafloAdmin({app,pool,auth});
registerWaflo({app,pool,auth});
registerInvoices({ app, pool, auth, audit });
registerPrescriptionSettings({ app, pool, auth, audit });
registerShipping({ app, pool, auth, audit, storageDir: STORAGE_DIR });
registerPatientImport({ app, pool, auth, audit });
registerTherapyRooms({ app, pool, auth, audit });
registerProgrammes({ app, pool, auth, audit });
registerLocations({ app, pool, auth, audit });
registerFinance({ app, pool, auth, audit });
registerReviews({ app, pool, auth, audit });
registerReports({ app, pool, auth, audit });
registerPurchases({ app, pool, auth, audit });
registerGovernance({ app, pool, auth, audit });
registerMonitoring({ app, pool, auth, storageDir: STORAGE_DIR, audit });
registerPortal({ app, pool, auth, audit });
registerPatientMerge({ app, pool, auth, audit });
registerStockAdjustments({ app, pool, auth, audit });
registerCalendar({ app, pool, auth, audit });
registerClinicalDocuments({ app, pool, auth, audit, storageDir: STORAGE_DIR });
registerDepartments({ app, pool, auth, audit });

app.post('/api/patients', auth, requirePerm('patients.register'), async (req, res) => {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const b = req.body || {};
    if (typeof b.name !== 'string' || !b.name.trim()) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Patient name is required' }); }
    const phoneProblem = phoneError(b.phone) || dobError(b.dob) || emailError(b.email);
    if (phoneProblem) { await c.query('ROLLBACK'); return res.status(400).json({ error: phoneProblem }); }
    // Quick booking from the calendar may give only an age: the date of birth is then estimated as 1 January of the birth year.
    let dob = b.dob || null, dobEstimated = false;
    if (!dob && b.ageYears !== undefined && b.ageYears !== null && b.ageYears !== '') {
      const age = Number(b.ageYears);
      if (!Number.isInteger(age) || age < 0 || age > 130) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Age must be a whole number from 0 to 130' }); }
      dob = `${new Date().getFullYear() - age}-01-01`; dobEstimated = true;
    }
    const { rows } = await c.query(
      `INSERT INTO patients(name,dob,sex,phone,email,nationality,blood_group,insurance,emergency_contact,referral,primary_physician,address,registration_user,location_id,dob_estimated)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [b.name.trim(), dob, b.sex || null, b.phone || null, b.email || null, b.nationality || null, b.blood || null, b.insurance || null, b.emergency || null, b.referral || null, b.physician || null, b.address || null, req.auth.user_id, req.auth.location_id, dobEstimated]
    );
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'CREATE_PATIENT', tableName: 'patients', recordId: rows[0].patient_id, req, details: { uhid: rows[0].uhid, ...(dobEstimated ? { dobEstimated: true, source: 'appointment booking' } : {}) } });
    await c.query('COMMIT');
    res.status(201).json(rows[0]);
  } catch (e) {
    await c.query('ROLLBACK');
    console.error('Patient registration failed:', e.message);
    res.status(400).json({ error: e.code === '23505' ? 'Patient identifier conflict; please retry.' : 'Patient registration failed' });
  } finally {
    c.release();
  }
});

app.get('/api/patients', auth, requirePerm('patients.view'), async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const { rows } = await pool.query(
    `SELECT p.patient_id,p.uhid,p.name,p.dob,p.sex,p.phone,p.registered_at,
            -- registered at another location than the one the user works in (shown as a label in the search)
            CASE WHEN p.location_id IS DISTINCT FROM $3 THEN l.name END AS other_location
     FROM patients p LEFT JOIN locations l ON l.location_id=p.location_id
     WHERE p.archived_at IS NULL AND ($1='' OR p.uhid ILIKE $2 OR p.name ILIKE $2 OR p.phone ILIKE $2
       -- the number of a merged duplicate still finds the kept record
       OR p.patient_id IN (SELECT merged_into FROM patients WHERE merged_into IS NOT NULL AND uhid ILIKE $2))
     ORDER BY p.registered_at DESC LIMIT 100`,
    [q, `%${q.replace(/[\\%_]/g, '\\$&')}%`, req.auth.location_id]
  );
  res.json(rows);
});

/** Existing records that may be the same person: same phone (in any format) or email, the same name with the same or a
 *  missing date of birth, or the same surname and date of birth. `excludeId` leaves out the record being checked.
 *  Used before registering (below) and after a patient registers themselves on the intake tablet (intake.js). */
async function findPossibleDuplicates(db, { name = '', dob = null, phone = '', email = '', excludeId = null }) {
  const { rows } = await db.query(
    `WITH q AS (SELECT regexp_replace(lower($1), '\\s+', ' ', 'g') AS nname, $2::date AS dob,
                       integration_phone(NULLIF($3, ''), (SELECT default_country_code FROM integration_settings)) AS nphone,
                       NULLIF($4, '') AS email)
     SELECT p.patient_id, p.uhid, p.name, to_char(p.dob,'YYYY-MM-DD') AS dob, p.phone, p.email,
            array_remove(ARRAY[
              CASE WHEN q.nphone IS NOT NULL AND p.phone_normalized=q.nphone THEN 'same phone' END,
              CASE WHEN q.email IS NOT NULL AND lower(btrim(p.email))=q.email THEN 'same email' END,
              CASE WHEN q.nname<>'' AND regexp_replace(lower(btrim(p.name)), '\\s+', ' ', 'g')=q.nname THEN 'same name'
                   WHEN q.nname<>'' AND substring(lower(btrim(p.name)) from '[^\\s]+$')=substring(q.nname from '[^ ]+$') THEN 'same surname' END,
              CASE WHEN q.dob IS NOT NULL AND p.dob=q.dob THEN 'same date of birth' END], NULL) AS reasons
       FROM patients p, q
      WHERE p.archived_at IS NULL AND ($5::uuid IS NULL OR p.patient_id<>$5) AND (
            (q.nphone IS NOT NULL AND p.phone_normalized=q.nphone)
         OR (q.email IS NOT NULL AND lower(btrim(p.email))=q.email)
         OR (q.nname<>'' AND regexp_replace(lower(btrim(p.name)), '\\s+', ' ', 'g')=q.nname AND (q.dob IS NULL OR p.dob IS NULL OR p.dob=q.dob))
         OR (q.dob IS NOT NULL AND p.dob=q.dob AND q.nname<>'' AND substring(lower(btrim(p.name)) from '[^\\s]+$')=substring(q.nname from '[^ ]+$')))
      ORDER BY p.registered_at DESC LIMIT 5`,
    [name, dob, phone, email, excludeId]);
  return rows;
}

// GET /api/patients/possible-duplicates?name=&dob=&phone=&email=  Checked before registering a new patient.
// GET /api/patients/data-quality (T-10): patients whose details need checking, for System health. Read-only: nothing
// is changed; staff open each record and correct it (Visits & corrections).
app.get('/api/patients/data-quality', auth, requirePerm('users.manage'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT patient_id, uhid, name, to_char(dob,'YYYY-MM-DD') AS dob, phone FROM patients
     WHERE archived_at IS NULL AND merged_into IS NULL ORDER BY registered_at DESC NULLS LAST`);
  const found = [];
  for (const p of rows) {
    const problems = [];
    const phone = p.phone && phoneError(p.phone);
    if (phone) problems.push(phone.replace(/^Phone number: /, 'Phone: '));
    const dob = p.dob && dobError(p.dob);
    if (dob) problems.push(dob);
    if (!/\S\s+\S/.test(p.name || '')) problems.push('No surname (one-word name)');
    if (!p.dob && !p.phone) problems.push('No date of birth and no phone');
    if (problems.length) found.push({ patient_id: p.patient_id, uhid: p.uhid, name: p.name, problems });
  }
  await audit(req, 'VIEW_DATA_QUALITY', 'patients');
  res.json({ checked: rows.length, count: found.length, patients: found.slice(0, 300) });
});

app.get('/api/patients/possible-duplicates', auth, requirePerm('patients.register'), async (req, res) => {
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const name = str(req.query.name, 200), phone = str(req.query.phone, 40), email = str(req.query.email, 200).toLowerCase();
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.dob || '')) ? String(req.query.dob) : null;
  if (!name && !phone && !email) return res.json([]);
  res.json(await findPossibleDuplicates(pool, { name, dob, phone, email }));
});

app.get('/api/patients/:id', auth, requirePerm('patients.view'), async (req, res) => {
  let p = await pool.query('SELECT * FROM patients WHERE patient_id::text=$1 OR uhid=$1', [req.params.id]);
  if (!p.rows[0]) return res.status(404).json({ error: 'Patient not found' });
  // A merged duplicate (by its id or old number) opens the record it was merged into.
  const mergedFrom = p.rows[0].merged_into ? p.rows[0].uhid : null;
  if (mergedFrom) p = await pool.query('SELECT * FROM patients WHERE patient_id=$1', [p.rows[0].merged_into]);
  const id = p.rows[0].patient_id;
  const [cr, rx, lt, ds, ap] = await Promise.all([
    pool.query('SELECT cr.*, u.display_name AS author_name FROM clinical_records cr LEFT JOIN users u ON u.user_id=cr.authored_by WHERE cr.patient_id=$1 ORDER BY cr.created_at DESC', [id]),
    pool.query(`SELECT r.*, to_char(r.programme_start,'YYYY-MM-DD') AS programme_start,
                       (SELECT e.enrolment_id FROM patient_programmes e WHERE e.prescription_id=r.prescription_id AND e.status<>'CANCELLED' ORDER BY e.created_at DESC LIMIT 1) AS programme_enrolment_id
                  FROM prescriptions r WHERE r.patient_id=$1 ORDER BY r.prescribed_at DESC`, [id]),
    pool.query('SELECT * FROM letters WHERE patient_id=$1 ORDER BY created_at DESC', [id]),
    pool.query('SELECT * FROM discharge_summaries WHERE patient_id=$1 ORDER BY created_at DESC', [id]),
    pool.query('SELECT * FROM appointments WHERE patient_id=$1 ORDER BY appointment_at DESC', [id])
  ]);
  const can = perm => req.auth.permissions.includes(perm);
  // Prescription lines and allergies travel with the patient so every screen (and the allergy banner) can show them.
  let prescriptions = [];
  if (can('prescriptions.read') && rx.rows.length) {
    const ids = rx.rows.map(r => r.prescription_id);
    const [meds, trs] = await Promise.all([
      pool.query('SELECT * FROM prescription_medicines WHERE prescription_id = ANY($1) ORDER BY sort_order', [ids]),
      pool.query('SELECT * FROM prescription_treatments WHERE prescription_id = ANY($1) ORDER BY sort_order', [ids]),
    ]);
    prescriptions = rx.rows.map(r => ({
      ...r,
      medicines: meds.rows.filter(m => m.prescription_id === r.prescription_id),
      treatments: trs.rows.filter(t => t.prescription_id === r.prescription_id),
    }));
  }
  const allergies = can('allergies.read') ? (await pool.query("SELECT id,allergen,reaction,severity FROM allergies WHERE patient_id=$1 AND COALESCE(status,'ACTIVE')='ACTIVE' ORDER BY created_at DESC", [id])).rows : [];
  // Active red flags travel with the patient too, for the alert banner.
  const alerts = (await pool.query("SELECT alert_id,severity,category,title,details FROM patient_alerts WHERE patient_id=$1 AND active ORDER BY (severity='CRITICAL') DESC, created_at DESC", [id])).rows;
  await audit(req, 'VIEW_PATIENT', 'patients', id, id);
  const encounters = can('clinical.read') ? (await pool.query('SELECT * FROM encounters WHERE patient_id=$1 ORDER BY started_at DESC', [id])).rows : [];
  res.json({
    ...p.rows[0],
    encounters,
    id: p.rows[0].patient_id,
    allergies,
    alerts,
    clinicalRecords: can('clinical.read') ? cr.rows : [],
    prescriptions,
    letters: can('clinical.read') ? lt.rows : [],
    discharges: can('clinical.read') ? ds.rows : [],
    appointments: can('appointments.read') ? ap.rows : [],
    merged_records: (await pool.query("SELECT patient_id, uhid, to_char(merged_at,'YYYY-MM-DD') AS merged_at FROM patients WHERE merged_into=$1 ORDER BY merged_at", [id])).rows,
    opened_as: mergedFrom
  });
});

app.post('/api/patients/:id/clinical-records', auth, requirePerm('clinical.write'), patientLinks(pool, 'encounterId', 'amendedFrom'), transactional(pool, async (req, res, c) => {
  const { section, payload, encounterId = null, amendedFrom = null } = req.body || {};
  if (!hasText(section) || !payload || typeof payload !== 'object' || Array.isArray(payload)) return res.status(400).json({ error: 'section and payload required' });
  if (section === 'NOTE' && !hasText(payload.text)) return res.status(400).json({ error: 'Note text is required' });
  let version = 1, visit = null;
  if (amendedFrom) {
    if (!hasText(req.body.amendmentReason) || req.body.amendmentReason.trim().length < 5) return res.status(400).json({ error: 'An amendment reason of at least 5 characters is required' });
    const original = (await c.query('SELECT * FROM clinical_records WHERE record_id=$1 AND patient_id=$2 FOR UPDATE', [amendedFrom, req.params.id])).rows[0];
    if (original && original.authored_by !== req.auth.user_id && !req.auth.permissions.includes('prescriptions.write')) return res.status(403).json({ error: 'Only the original author or a prescribing clinician may amend this record' });
    if (!original || original.section !== section) return res.status(400).json({ error: 'Amendment must use the original record section' });
    if ((await c.query('SELECT 1 FROM clinical_records WHERE amended_from=$1', [amendedFrom])).rowCount) return res.status(409).json({ error: 'This record has already been amended. Reload and amend its latest version.' });
    version = original.version + 1;
    visit = original.encounter_id;
  } else {
    visit = await visitForWrite(c, req.params.id, encounterId);
  }
  const { rows } = await c.query(
    'INSERT INTO clinical_records(patient_id,encounter_id,section,payload,authored_by,amended_from,version,amendment_reason,signed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()) RETURNING *',
    [req.params.id, visit, section, J(payload), req.auth.user_id, amendedFrom, version, amendedFrom ? req.body.amendmentReason.trim() : null]
  );
  // The signed record replaces the author's draft of this form (a correction of an older record leaves it alone).
  if (!amendedFrom) await c.query('DELETE FROM clinical_drafts WHERE patient_id=$1 AND section=$2 AND user_id=$3', [req.params.id, section, req.auth.user_id]);
  await audit(req, amendedFrom ? 'AMEND_CLINICAL_RECORD' : 'CREATE_CLINICAL_RECORD', 'clinical_records', rows[0].record_id, req.params.id,
    { amendedFrom, version, reason: rows[0].amendment_reason });
  res.status(201).json(rows[0]);
}));

// ── Unsigned drafts, saved automatically while a clinician types ─────────────────────────────────────────
// Each user sees and changes only their own drafts. Saving a draft again only updates it (no audit entry per
// keystroke); starting and discarding a draft are audited. Signing the record (above) removes the draft.
const DRAFT_SECTIONS = ['INTEGRATED_CLINICAL_ASSESSMENT', 'INITIAL_EXAM', 'AYURVEDA_ASSESSMENT', 'TREATMENT_PLAN', 'NOTE'];
const DRAFT_MAX_BYTES = 200_000;

// GET /api/drafts/mine: the signed-in user's unsigned drafts on every patient, newest first (dashboard).
app.get('/api/drafts/mine', auth, requirePerm('clinical.write'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT d.patient_id, p.name AS patient_name, p.uhid, d.section, d.created_at, d.updated_at
       FROM clinical_drafts d JOIN patients p ON p.patient_id=d.patient_id
      WHERE d.user_id=$1 ORDER BY d.updated_at DESC LIMIT 50`, [req.auth.user_id]);
  res.json(rows);
});

app.get('/api/patients/:id/drafts', auth, requirePerm('clinical.write'), async (req, res) => {
  const { rows } = await pool.query(
    'SELECT section, payload, created_at, updated_at FROM clinical_drafts WHERE patient_id=$1 AND user_id=$2 ORDER BY updated_at DESC',
    [req.params.id, req.auth.user_id]);
  res.json(rows);
});

app.put('/api/patients/:id/drafts/:section', auth, requirePerm('clinical.write'), async (req, res) => {
  const { section } = req.params;
  if (!DRAFT_SECTIONS.includes(section)) return res.status(400).json({ error: 'This form has no drafts' });
  const payload = req.body?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return res.status(400).json({ error: 'payload required' });
  const text = J(payload);
  if (Buffer.byteLength(text) > DRAFT_MAX_BYTES) return res.status(413).json({ error: 'The draft is too large' });
  if (!(await pool.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
  const { rows: [d] } = await pool.query(
    `INSERT INTO clinical_drafts(patient_id, section, user_id, payload) VALUES($1,$2,$3,$4)
     ON CONFLICT (patient_id, section, user_id) DO UPDATE SET payload=EXCLUDED.payload, updated_at=now()
     RETURNING section, created_at, updated_at, (xmax = 0) AS created`, [req.params.id, section, req.auth.user_id, text]);
  if (d.created) await audit(req, 'START_CLINICAL_DRAFT', 'clinical_drafts', null, req.params.id, { section });
  res.json({ section: d.section, created_at: d.created_at, updated_at: d.updated_at });
});

app.delete('/api/patients/:id/drafts/:section', auth, requirePerm('clinical.write'), async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM clinical_drafts WHERE patient_id=$1 AND section=$2 AND user_id=$3',
    [req.params.id, req.params.section, req.auth.user_id]);
  if (rowCount) await audit(req, 'DISCARD_CLINICAL_DRAFT', 'clinical_drafts', null, req.params.id, { section: req.params.section });
  res.json({ ok: true, discarded: rowCount > 0 });
});

const nonNeg = nonNegative;
// jsonb parameters must be sent as JSON text: node-pg would turn a JS array into a Postgres array literal and a bare string is not JSON.
const J = v => JSON.stringify(v ?? null);
const needText = (res, v, label) => hasText(v) ? false : (res.status(400).json({ error: `${label} is required` }), true);

app.post('/api/pharmacy/stock', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (needText(res, b.medicineName, 'Medicine name')) return;
  if (![b.quantity, b.reorderLevel, b.purchasePrice, b.salePrice].every(nonNeg)) return res.status(400).json({ error: 'Quantity, reorder level and prices cannot be negative' });
  if (await badMedicine(c, b.medicineId)) return res.status(400).json({ error: 'That medicine is not in the medicine list' });
  const { rows } = await c.query(
    `INSERT INTO pharmacy_stock(medicine_id,medicine_name,form,strength,batch_no,expiry_date,quantity,unit,reorder_level,supplier,purchase_price,location,sale_price,location_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [b.medicineId || null, b.medicineName, b.form || null, b.strength || null, b.batchNo || null, b.expiryDate || null, b.quantity || 0, b.unit || null, b.reorderLevel || 0, b.supplier || null, missing(b.purchasePrice) ? null : Number(b.purchasePrice), b.location || null, missing(b.salePrice) ? null : Number(b.salePrice), req.auth.location_id]
  );
  await audit(req, 'CREATE_STOCK', 'pharmacy_stock', rows[0].stock_id);
  res.status(201).json(rows[0]);
}));

app.put('/api/pharmacy/stock/:id', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (needText(res, b.medicineName, 'Medicine name')) return;
  if (![b.quantity, b.reorderLevel, b.purchasePrice, b.salePrice].every(nonNeg)) return res.status(400).json({ error: 'Quantity, reorder level and prices cannot be negative' });
  if (await badMedicine(c, b.medicineId)) return res.status(400).json({ error: 'That medicine is not in the medicine list' });
  // A changed quantity is written to the stock adjustment ledger as a batch edit.
  const old = (await c.query('SELECT quantity FROM pharmacy_stock WHERE stock_id=$1 AND location_id=$2 FOR UPDATE', [req.params.id, req.auth.location_id])).rows[0];
  const { rows } = await c.query(
    `UPDATE pharmacy_stock SET medicine_name=$1,form=$2,strength=$3,batch_no=$4,expiry_date=$5,quantity=$6,unit=$7,reorder_level=$8,supplier=$9,purchase_price=$10,location=$11,sale_price=$12,medicine_id=COALESCE($15::uuid,medicine_id),updated_at=now() WHERE stock_id=$13 AND location_id=$14 RETURNING *`,
    [b.medicineName, b.form || null, b.strength || null, b.batchNo || null, b.expiryDate || null, b.quantity || 0, b.unit || null, b.reorderLevel || 0, b.supplier || null, missing(b.purchasePrice) ? null : Number(b.purchasePrice), b.location || null, missing(b.salePrice) ? null : Number(b.salePrice), req.params.id, req.auth.location_id, b.medicineId || null]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Stock item not found' });
  await recordAdjustment(c, { stockId: rows[0].stock_id, locationId: rows[0].location_id, before: old.quantity, after: rows[0].quantity, reason: 'BATCH_EDIT', note: hasText(b.adjustmentNote) ? String(b.adjustmentNote).trim().slice(0, 500) : null, userId: req.auth.user_id });
  await audit(req, 'UPDATE_STOCK', 'pharmacy_stock', rows[0].stock_id);
  res.json(rows[0]);
}));

app.delete('/api/pharmacy/stock/:id', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
  const r = await c.query('UPDATE pharmacy_stock SET active=false,updated_at=now() WHERE stock_id=$1 AND active AND location_id=$2', [req.params.id, req.auth.location_id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Stock item not found' });
  await audit(req, 'DELETE_STOCK', 'pharmacy_stock', req.params.id, null, (typeof req.body?.reason === 'string' && req.body.reason.trim() ? { reason: req.body.reason.trim().slice(0, 500) } : {}));
  res.json({ ok: true });
}));

// Undo of a removal (U-11): the stock line comes back as it was.
app.post('/api/pharmacy/stock/:id/restore', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
  const r = await c.query('UPDATE pharmacy_stock SET active=true,updated_at=now() WHERE stock_id=$1 AND NOT active AND location_id=$2', [req.params.id, req.auth.location_id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Removed stock item not found' });
  await audit(req, 'RESTORE_STOCK', 'pharmacy_stock', req.params.id);
  res.json({ ok: true });
}));

// Prescriptions waiting to be dispensed, newest first, with each patient's active allergies for the safety check.
app.get('/api/pharmacy/queue', auth, requirePerm('pharmacy.write'), async (req, res) => {
  // ?patientId= : only that patient's (the Dispensing tab of the patient).
  const patientId = req.query.patientId ? String(req.query.patientId) : null;
  const rx = await pool.query(
    `SELECT r.prescription_id, r.prescription_no, r.prescribed_at, r.notes, p.patient_id, p.name, p.uhid,
            r.review_status, r.review_note, r.reviewed_at, (SELECT display_name FROM users WHERE user_id=r.reviewed_by) AS reviewed_by_name,
            r.prescriber_user, (SELECT display_name FROM users WHERE user_id=r.prescriber_user) AS prescriber_name,
            COALESCE((SELECT json_agg(a.allergen) FROM allergies a WHERE a.patient_id=p.patient_id AND COALESCE(a.status,'ACTIVE')='ACTIVE'), '[]'::json) AS allergies
     FROM prescriptions r JOIN patients p ON p.patient_id=r.patient_id
     WHERE r.status='ISSUED'
       -- T-12: a prescription with treatments only has nothing to dispense (its sessions are booked on Treatments).
       AND EXISTS (SELECT 1 FROM prescription_medicines m WHERE m.prescription_id=r.prescription_id)
       AND ($1::text IS NULL OR r.patient_id::text=$1)
     ORDER BY r.prescribed_at DESC LIMIT 100`, [patientId]);
  if (!rx.rows.length) return res.json([]);
  const ids = rx.rows.map(r => r.prescription_id);
  const meds = await pool.query('SELECT * FROM prescription_medicines WHERE prescription_id = ANY($1) ORDER BY sort_order', [ids]);
  res.json(rx.rows.map(r => ({ ...r, medicines: meds.rows.filter(m => m.prescription_id === r.prescription_id) })));
});

// GET /api/prescriptions/mine/waiting: the signed-in prescriber's prescriptions not yet dispensed, those the pharmacist
// queried first (then oldest first), for the doctor's dashboard. Read-only: an issued prescription cannot be edited, so the doctor answers a query by writing a corrected one.
app.get('/api/prescriptions/mine/waiting', auth, requirePerm('prescriptions.write'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.prescription_id, r.prescription_no, r.prescribed_at, p.patient_id, p.name, p.uhid,
            r.review_status, r.review_note, r.reviewed_at, (SELECT display_name FROM users WHERE user_id=r.reviewed_by) AS reviewed_by_name,
            (SELECT count(*)::int FROM prescription_medicines m WHERE m.prescription_id=r.prescription_id) AS medicines
     FROM prescriptions r JOIN patients p ON p.patient_id=r.patient_id
     WHERE r.status='ISSUED' AND r.prescriber_user=$1
       AND EXISTS (SELECT 1 FROM prescription_medicines m WHERE m.prescription_id=r.prescription_id)
     ORDER BY (r.review_status='QUERIED') DESC NULLS LAST, r.prescribed_at ASC LIMIT 100`, [req.auth.user_id]);
  res.json(rows);
});

app.post('/api/prescriptions/:id/dispense', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
  const result = await dispensePrescription(c, req.params.id, req.body?.items ?? [], req.auth.user_id, req.auth.location_id);
  await audit(req, 'DISPENSE_PRESCRIPTION', 'prescriptions', result.prescription_id, result.patient_id,
    { prescriptionNo: result.prescription_no, items: req.body?.items ?? [] });
  res.json(result);
}));

// A patient's dispensing history: every medicine line handed out (batch, expiry, quantity, who, where), newest first,
// plus the prescriptions with medicines that are still waiting at the pharmacy.
app.get('/api/patients/:id/dispensing', auth, (req, res, next) =>
  (['prescriptions.read', 'pharmacy.read', 'clinical.read'].some(p => req.auth.permissions.includes(p)) ? next() : res.status(403).json({ error: 'Not allowed' })),
async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Patient not found' });
  const { rows: items } = await pool.query(
    `SELECT d.id, d.created_at AS dispensed_at, d.quantity, p.prescription_id, p.prescription_no, p.prescribed_at,
            pm.medicine_name AS prescribed_name, pm.form AS prescribed_form, pm.dose, pm.frequency, pm.duration, d.stock_id IS NULL AS mixed,
            COALESCE(s.medicine_name,pm.medicine_name) AS medicine_name, COALESCE(s.form,pm.form) AS form, s.strength, COALESCE(s.unit,d.unit) AS unit, s.batch_no, to_char(s.expiry_date,'YYYY-MM-DD') AS expiry_date,
            u.display_name AS dispensed_by_name, l.name AS location_name
       FROM dispensing_items d JOIN prescriptions p ON p.prescription_id=d.prescription_id
       JOIN prescription_medicines pm ON pm.row_id=d.prescription_medicine_id
       LEFT JOIN pharmacy_stock s ON s.stock_id=d.stock_id
       LEFT JOIN users u ON u.user_id=d.dispensed_by LEFT JOIN locations l ON l.location_id=COALESCE(s.location_id,d.location_id)
      WHERE p.patient_id=$1 ORDER BY d.created_at DESC, pm.sort_order`, [req.params.id]);
  const { rows: waiting } = await pool.query(
    `SELECT p.prescription_id, p.prescription_no, p.prescribed_at, p.review_status, u.display_name AS prescriber_name,
            (SELECT count(*)::int FROM prescription_medicines pm WHERE pm.prescription_id=p.prescription_id) AS medicines
       FROM prescriptions p LEFT JOIN users u ON u.user_id=p.prescriber_user
      WHERE p.patient_id=$1 AND p.status='ISSUED'
        AND EXISTS (SELECT 1 FROM prescription_medicines pm WHERE pm.prescription_id=p.prescription_id)
      ORDER BY p.prescribed_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'dispensing' });
  res.json({ items, waiting });
});

// Medicine master: the catalogue of medicines (name, formulation, strength, unit, ingredients). Read by anyone who can
// see products or the pharmacy; kept by doctors and pharmacists (products.write).
const MEDICINE_FORMS = ['ELIXIR', 'POWDER', 'CAPSULE', 'TABLET', 'OIL_CAPSULE', 'OIL', 'OTHER'];
const MEDICINE_SELECT = `SELECT m.*, hp.code AS herbal_product_code, hp.name AS herbal_product_name,
    (SELECT count(*)::int FROM pharmacy_stock s WHERE s.active AND (s.medicine_id=m.medicine_id OR (s.medicine_id IS NULL AND lower(s.medicine_name)=lower(m.name)))) AS stock_batches
  FROM medicine_master m LEFT JOIN herbal_products hp ON hp.id=m.herbal_product_id`;
const canReadMedicines = (req, res, next) =>
  (['products.read', 'pharmacy.read', 'prescriptions.write'].some(p => req.auth.permissions.includes(p)) ? next() : res.status(403).json({ error: 'Not allowed' }));
function medicineInput(b) {
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const name = str(b.name, 200);
  if (!name) return { error: 'Medicine name is required' };
  const form = b.form ? String(b.form) : null;
  if (form && !MEDICINE_FORMS.includes(form)) return { error: 'Choose a formulation from the list' };
  if (typeof b.ingredients === 'string' && b.ingredients.length > 5000) return { error: 'Ingredients are too long (up to 5000 characters)' };
  if (b.herbalProductId && !isUuid(b.herbalProductId)) return { error: 'That herbal product does not exist' };
  return { value: { name, form, strength: str(b.strength, 100) || null, unit: str(b.unit, 30) || null, ingredients: str(b.ingredients, 5000),
    category: str(b.category, 100) || null, notes: str(b.notes, 2000) || null, herbalProductId: b.herbalProductId || null } };
}
/** True when a medicine id is given but is not an active entry of the medicine list. */
const badMedicine = async (c, id) => !!id && (!isUuid(id) || !(await c.query('SELECT 1 FROM medicine_master WHERE medicine_id=$1 AND active', [id])).rowCount);
const duplicateMedicine = e => e.code === '23505' ? 'This medicine is already in the list with the same formulation and strength' : null;

app.get('/api/medicines', auth, canReadMedicines, async (req, res) => {
  const all = req.query.all === '1';
  const { rows } = await pool.query(`${MEDICINE_SELECT} ${all ? '' : 'WHERE m.active'} ORDER BY m.active DESC, lower(m.name), m.form, m.strength`);
  res.json(rows);
});

app.post('/api/medicines', auth, requirePerm('products.write'), transactional(pool, async (req, res, c) => {
  const v = medicineInput(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const m = v.value;
  try {
    await c.query('SAVEPOINT med');
    const { rows } = await c.query(
      `INSERT INTO medicine_master(name,form,strength,unit,ingredients,category,notes,herbal_product_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [m.name, m.form, m.strength, m.unit, m.ingredients, m.category, m.notes, m.herbalProductId]);
    await audit(req, 'CREATE_MEDICINE', 'medicine_master', rows[0].medicine_id, null, { name: m.name, form: m.form, strength: m.strength });
    res.status(201).json(rows[0]);
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT med');
    const dup = duplicateMedicine(e);
    if (dup) return res.status(409).json({ error: dup });
    if (e.code === '23503') return res.status(400).json({ error: 'That herbal product does not exist' });
    throw e;
  }
}));

app.patch('/api/medicines/:id', auth, requirePerm('products.write'), transactional(pool, async (req, res, c) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Medicine not found' });
  const cur = (await c.query('SELECT * FROM medicine_master WHERE medicine_id=$1 FOR UPDATE', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Medicine not found' });
  const b = req.body || {};
  // { active: false|true } alone archives or restores; otherwise the whole entry is replaced.
  const onlyActive = Object.keys(b).length === 1 && typeof b.active === 'boolean';
  const v = onlyActive ? { value: null } : medicineInput({ ...b });
  if (v.error) return res.status(400).json({ error: v.error });
  try {
    await c.query('SAVEPOINT med');
    const { rows } = onlyActive
      ? await c.query('UPDATE medicine_master SET active=$2, updated_at=now() WHERE medicine_id=$1 RETURNING *', [cur.medicine_id, b.active])
      : await c.query(`UPDATE medicine_master SET name=$2,form=$3,strength=$4,unit=$5,ingredients=$6,category=$7,notes=$8,herbal_product_id=$9,updated_at=now()
                        WHERE medicine_id=$1 RETURNING *`,
          [cur.medicine_id, v.value.name, v.value.form, v.value.strength, v.value.unit, v.value.ingredients, v.value.category, v.value.notes, v.value.herbalProductId]);
    await audit(req, onlyActive ? (b.active ? 'RESTORE_MEDICINE' : 'ARCHIVE_MEDICINE') : 'UPDATE_MEDICINE', 'medicine_master', cur.medicine_id, null, { name: rows[0].name });
    res.json(rows[0]);
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT med');
    const dup = duplicateMedicine(e);
    if (dup) return res.status(409).json({ error: dup });
    if (e.code === '23503') return res.status(400).json({ error: 'That herbal product does not exist' });
    throw e;
  }
}));

// POST /api/medicines/import: adds a master entry for every medicine name in stock (batches not linked to the list yet)
// and every herbal product that is not in the list yet (same name + formulation + strength), so the clinic starts from
// what it already has.
app.post('/api/medicines/import', auth, requirePerm('products.write'), transactional(pool, async (req, res, c) => {
  const FORM_WORDS = [['ELIXIR', /elixir|liquid|kashaya|arishta|asava/i], ['POWDER', /powder|churna/i], ['OIL_CAPSULE', /oil cap/i],
    ['CAPSULE', /caps/i], ['TABLET', /tab|vati|gulika|guggulu/i], ['OIL', /oil|taila|thailam/i]];
  const formFrom = t => (t ? (FORM_WORDS.find(([, re]) => re.test(t))?.[0] ?? 'OTHER') : null);
  const products = (await c.query('SELECT id, name, product_type, ingredients FROM herbal_products WHERE active')).rows;
  const stock = (await c.query(`SELECT DISTINCT ON (lower(medicine_name), lower(COALESCE(form,'')), lower(COALESCE(strength,'')))
      medicine_name, form, strength, unit FROM pharmacy_stock WHERE active AND medicine_id IS NULL ORDER BY lower(medicine_name), lower(COALESCE(form,'')), lower(COALESCE(strength,'')), updated_at DESC`)).rows;
  const wanted = [
    ...products.map(p => ({ name: p.name, form: MEDICINE_FORMS.includes(p.product_type) ? p.product_type : 'OTHER', strength: null, unit: null, ingredients: p.ingredients || '', herbalProductId: p.id })),
    ...stock.map(s => ({ name: s.medicine_name.trim(), form: formFrom(s.form), strength: s.strength?.trim() || null, unit: s.unit?.trim() || null, ingredients: '', herbalProductId: null })),
  ];
  let added = 0;
  for (const m of wanted) {
    const r = await c.query(
      `INSERT INTO medicine_master(name,form,strength,unit,ingredients,herbal_product_id)
       SELECT $1,$2,$3,$4,$5,$6 WHERE NOT EXISTS (SELECT 1 FROM medicine_master WHERE active AND lower(name)=lower($1) AND COALESCE(form,'')=COALESCE($2,'') AND lower(COALESCE(strength,''))=lower(COALESCE($3,'')))`,
      [m.name, m.form, m.strength, m.unit, m.ingredients, m.herbalProductId]);
    added += r.rowCount;
  }
  // Link stock batches to the entry with their name when there is exactly one.
  const linked = (await c.query(`UPDATE pharmacy_stock s SET medicine_id=m.medicine_id FROM medicine_master m
      WHERE s.medicine_id IS NULL AND m.active AND lower(m.name)=lower(s.medicine_name)
        AND (SELECT count(*) FROM medicine_master x WHERE x.active AND lower(x.name)=lower(s.medicine_name))=1`)).rowCount;
  await audit(req, 'IMPORT_MEDICINES', 'medicine_master', null, null, { added, linkedBatches: linked });
  res.json({ added, linkedBatches: linked, checked: wanted.length });
}));

app.get('/api/pharmacy/stock', auth, requirePerm('pharmacy.read'), async (req, res) => {
  const { rows } = await pool.query(`SELECT ps.*, (ps.quantity<=ps.reorder_level) AS low_stock, (ps.expiry_date IS NOT NULL AND ps.expiry_date<CURRENT_DATE) AS expired, s.name AS supplier_name,
           mm.ingredients AS medicine_ingredients
    FROM pharmacy_stock ps LEFT JOIN suppliers s ON s.supplier_id=ps.supplier_id LEFT JOIN medicine_master mm ON mm.medicine_id=ps.medicine_id WHERE ps.active AND ps.location_id=$1 ORDER BY ps.medicine_name`, [req.auth.location_id]);
  res.json(rows);
});

app.post('/api/treatment-master', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (needText(res, b.name, 'Treatment name')) return;
  if (!nonNeg(b.rate)) return res.status(400).json({ error: 'Rate cannot be negative' });
  const departmentId = await departmentFrom(c, b.departmentId);
  const { rows } = await c.query(
    'INSERT INTO treatment_master(name,category,default_frequency,default_duration,practitioner,instructions,precautions,rate,department_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
    [b.name, b.category || null, b.frequency || null, b.duration || null, b.practitioner || null, b.instructions || null, b.precautions || null, missing(b.rate) ? null : Number(b.rate), departmentId]
  );
  await audit(req, 'CREATE_TREATMENT', 'treatment_master', rows[0].treatment_id);
  res.status(201).json(rows[0]);
}));

app.put('/api/treatment-master/:id', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (needText(res, b.name, 'Treatment name')) return;
  if (!nonNeg(b.rate)) return res.status(400).json({ error: 'Rate cannot be negative' });
  // departmentId left out keeps the current department (older clients do not send it).
  const keepDepartment = b.departmentId === undefined;
  const departmentId = keepDepartment ? null : await departmentFrom(c, b.departmentId);
  // Practitioner and precautions (the safety note) are also kept when the request leaves them out.
  const { rows } = await c.query(
    'UPDATE treatment_master SET name=$1,category=$2,default_frequency=$3,default_duration=$4,practitioner=CASE WHEN $12 THEN practitioner ELSE $5 END,instructions=$6,precautions=CASE WHEN $13 THEN precautions ELSE $7 END,rate=$8,department_id=CASE WHEN $10 THEN department_id ELSE $11::uuid END WHERE treatment_id=$9 RETURNING *',
    [b.name, b.category || null, b.frequency || null, b.duration || null, b.practitioner || null, b.instructions || null, b.precautions || null, missing(b.rate) ? null : Number(b.rate), req.params.id, keepDepartment, departmentId, b.practitioner === undefined, b.precautions === undefined]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Treatment not found' });
  await audit(req, 'UPDATE_TREATMENT', 'treatment_master', rows[0].treatment_id);
  res.json(rows[0]);
}));

app.delete('/api/treatment-master/:id', auth, requirePerm('treatments.delete'), transactional(pool, async (req, res, c) => {
  const r = await c.query('UPDATE treatment_master SET active=false WHERE treatment_id=$1 AND active', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Treatment not found' });
  await audit(req, 'DELETE_TREATMENT', 'treatment_master', req.params.id, null, (typeof req.body?.reason === 'string' && req.body.reason.trim() ? { reason: req.body.reason.trim().slice(0, 500) } : {}));
  res.json({ ok: true });
}));

// Undo of a removal (U-11).
app.post('/api/treatment-master/:id/restore', auth, requirePerm('treatments.delete'), transactional(pool, async (req, res, c) => {
  const r = await c.query('UPDATE treatment_master SET active=true WHERE treatment_id=$1 AND NOT active', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Removed treatment not found' });
  await audit(req, 'RESTORE_TREATMENT', 'treatment_master', req.params.id);
  res.json({ ok: true });
}));

// rate is the standard price; location_rate is this location's own price, when it has one. offered_here is false when
// the location the user works in does not offer the service (pick lists hide it; Treatment Master shows it).
app.get('/api/treatment-master', auth, requirePerm('treatments.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT tm.*, tlp.rate AS location_rate, d.name AS department_name,
            NOT EXISTS (SELECT 1 FROM treatment_location_unavailable tu WHERE tu.treatment_id=tm.treatment_id AND tu.location_id=$1) AS offered_here
       FROM treatment_master tm LEFT JOIN treatment_location_prices tlp ON tlp.treatment_id=tm.treatment_id AND tlp.location_id=$1
       LEFT JOIN departments d ON d.department_id=tm.department_id
      WHERE tm.active ORDER BY tm.name`, [req.auth.location_id]);
  res.json(rows);
});

// PUT /api/treatment-master/:id/location-price { rate }: this location's own price; rate null/empty goes back to the standard rate.
app.put('/api/treatment-master/:id/location-price', auth, requirePerm('treatments.write'), transactional(pool, async (req, res, c) => {
  const rate = req.body?.rate;
  if (!(await c.query('SELECT 1 FROM treatment_master WHERE treatment_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Treatment not found' });
  if (missing(rate)) {
    await c.query('DELETE FROM treatment_location_prices WHERE treatment_id=$1 AND location_id=$2', [req.params.id, req.auth.location_id]);
  } else {
    if (!finiteNumber(rate) || Number(rate) < 0) return res.status(400).json({ error: 'Price cannot be negative' });
    await c.query(`INSERT INTO treatment_location_prices(treatment_id,location_id,rate,updated_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(treatment_id,location_id) DO UPDATE SET rate=EXCLUDED.rate, updated_by=EXCLUDED.updated_by, updated_at=now()`, [req.params.id, req.auth.location_id, Number(rate), req.auth.user_id]);
  }
  await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'SET_LOCATION_PRICE', tableName: 'treatment_master', recordId: req.params.id, req, details: { rate: missing(rate) ? null : Number(rate) } });
  res.json({ ok: true });
}));

app.post('/api/patients/:id/prescriptions', auth, requirePerm('prescriptions.write'), async (req, res) => {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const b = req.body || {};
    const invalid = prescriptionError(b);
    if (invalid) { await c.query('ROLLBACK'); return res.status(400).json({ error: invalid }); }
    const encounterId = await visitForWrite(c, req.params.id, b.encounterId);
    const language = b.language === 'me' ? 'me' : 'en';
    const short = v => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 4000) : null);
    const p = await c.query(
      'INSERT INTO prescriptions(patient_id,prescriber_user,status,notes,encounter_id,diagnosis,language,medication_changes,diet) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
      [req.params.id, req.auth.user_id, b.status || 'ISSUED', b.notes || null, encounterId, short(b.diagnosis), language, short(b.medicationChanges), short(b.diet)]);
    const rx = p.rows[0];
    if (b.programme) {
      // The programme is copied by name and length, so the prescription still reads right if the programme changes.
      const prog = (await c.query('SELECT programme_id,name,days FROM programmes WHERE programme_id=$1 AND active AND location_id=$2', [b.programme.programmeId, req.auth.location_id])).rows[0];
      if (!prog) { await c.query('ROLLBACK'); return res.status(404).json({ error: 'Programme not found' }); }
      await c.query('UPDATE prescriptions SET programme_id=$2,programme_name=$3,programme_days=$4,programme_start=$5,programme_notes=$6 WHERE prescription_id=$1',
        [rx.prescription_id, prog.programme_id, prog.name, prog.days, b.programme.startDate || null, short(b.programme.notes)]);
    }
    for (const [i, t] of (b.treatments || []).entries()) {
      await c.query(
        'INSERT INTO prescription_treatments(prescription_id,treatment_name,frequency,duration,practitioner,instructions,precautions,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [rx.prescription_id, t.name, t.frequency || null, t.duration || null, t.practitioner || null, t.instructions || null, t.precautions || null, i]
      );
    }
    for (const [i, m] of (b.medicines || []).entries()) {
      await c.query(
        'INSERT INTO prescription_medicines(prescription_id,medicine_name,form,dose,route,frequency,duration,timing,anupana,indication,instructions,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [rx.prescription_id, m.name, m.form || null, m.dose || null, m.route || null, m.frequency || null, m.duration || null, m.timing || null, m.anupana || null, m.indication || null, m.instructions || null, i]
      );
    }
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'ISSUE_PRESCRIPTION', tableName: 'prescriptions', recordId: rx.prescription_id, req, details: { prescriptionNo: rx.prescription_no, programme: b.programme ? b.programme.programmeId : undefined } });
    await c.query('COMMIT');
    res.status(201).json(rx);
  } catch (e) {
    await c.query('ROLLBACK');
    console.error('Prescription failed:', e.message);
    res.status(e.status || (e.code === '23503' ? 404 : 400)).json({ error: e.status ? e.message : e.code === '23503' ? 'Patient not found' : 'Prescription could not be saved' });
  } finally {
    c.release();
  }
});

// Letters (referral, certificates…) written from a letter template; saved as written and printed on the letterhead.
app.get('/api/patients/:id/letters', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.letter_id, l.id, l.letter_type, l.recipient, l.subject, l.body, l.language, l.created_at, u.display_name AS author_name
       FROM letters l LEFT JOIN users u ON u.user_id=COALESCE(l.author_id,l.authored_by) WHERE l.patient_id=$1 ORDER BY l.created_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'letters' });
  res.json(rows);
});

app.post('/api/patients/:id/letters', auth, requirePerm('discharge.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
  const body = str(b.body, 10000), subject = str(b.subject, 200), recipient = str(b.recipient, 300), type = str(b.type, 100);
  const language = b.language === 'me' ? 'me' : 'en';
  if (!body) return res.status(400).json({ error: 'Write the text of the letter' });
  if (typeof b.body === 'string' && b.body.length > 10000) return res.status(400).json({ error: 'The letter is too long (up to 10 000 characters)' });
  if (!(await c.query('SELECT 1 FROM patients WHERE patient_id::text=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
  const { rows } = await c.query(
    'INSERT INTO letters(patient_id,letter_type,recipient,subject,body,authored_by,author_id,language) VALUES($1,$2,$3,$4,$5,$6,$6,$7) RETURNING *',
    [req.params.id, type || null, recipient || null, subject || null, body, req.auth.user_id, language]
  );
  await audit(req, 'CREATE_LETTER', 'letters', rows[0].letter_id, req.params.id);
  res.status(201).json(rows[0]);
}));

app.post('/api/patients/:id/discharge-summaries', auth, requirePerm('discharge.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const { rows } = await c.query(
    `INSERT INTO discharge_summaries(patient_id,admission_date,discharge_date,attending_provider,discharge_status,reason,final_diagnosis,clinical_course,procedures,discharge_medicines,diet_lifestyle,followup_plan,warning_signs,remarks,authored_by,author_id)
     VALUES($1,$2,COALESCE($3,CURRENT_DATE),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`,
    [req.params.id, b.admissionDate || null, b.dischargeDate || null, b.attendingProvider, b.status, b.reason, b.finalDiagnosis, b.clinicalCourse, b.procedures, b.dischargeMedicines, b.dietLifestyle, b.followupPlan, b.warningSigns, b.remarks, req.auth.user_id]
  );
  await audit(req, 'CREATE_DISCHARGE', 'discharge_summaries', rows[0].discharge_id, req.params.id);
  res.status(201).json(rows[0]);
}));

// POST { appointmentAt, durationMinutes?, type?, reason?, providerUser?, alsoAt?: [ISO times of the repeats], confirmClash? }
// With alsoAt the booking repeats (e.g. every day): all are made together as one series, or none when one clashes and
// staff have not confirmed.
app.post('/api/patients/:id/appointments', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const times = startTimes(b.appointmentAt, b.alsoAt);
  // A time that has passed (e.g. recording a visit that already took place) needs allowPast: staff confirm it first.
  const backdated = times[0].getTime() < Date.now() - 5 * 60e3;
  if (backdated && b.allowPast !== true) return res.status(400).json({ error: 'This time has already passed. Confirm to add it to the calendar.' });
  const minutes = minutesOf(b.durationMinutes);
  if (b.providerUser) await c.query('SELECT doctor_id FROM doctor_availability WHERE doctor_id=$1 FOR UPDATE',[b.providerUser]);
  if (!b.confirmClash) {
    const found = await clashesFor(c, times, { providerId: b.providerUser || null, patientId: req.params.id, minutes, locationId: req.auth.location_id });
    if (found) return res.status(409).json(clashError(found, times.length, 'Book anyway?'));
  }
  const series = times.length > 1 ? crypto.randomUUID() : null;
  const roomId = b.roomId || null;
  const made = [];
  for (const t of times) {
    // A room is never double-booked (unlike a doctor's time, this cannot be confirmed past).
    const roomProblem = await checkAppointmentRoom(c, { roomId, start: t, minutes, locationId: req.auth.location_id });
    if (roomProblem) return res.status(409).json({ error: times.length > 1 ? `${roomProblem} (${t.toISOString().slice(0, 10)})` : roomProblem });
    const { rows } = await c.query(
      'INSERT INTO appointments(patient_id,appointment_at,provider_user,type,reason,reception_reminder,created_by,duration_minutes,location_id,series_id,room_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *',
      [req.params.id, t.toISOString(), b.providerUser || null, b.type || null, b.reason || null, b.receptionReminder !== false, req.auth.user_id, minutes, req.auth.location_id, series, roomId]
    );
    made.push(rows[0]);
    const details = { ...(series ? { series: true, count: times.length } : {}), ...(backdated ? { backdated: true } : {}) };
    await audit(req, 'CREATE_APPOINTMENT', 'appointments', rows[0].appointment_id, req.params.id, Object.keys(details).length ? details : undefined);
  }
  res.status(201).json({ ...made[0], created: made.length });
}));

// Who an appointment can be booked with: doctors, then therapists (kind tells them apart).
// Doctors and therapists who work at the location the user is working in (staff with no location assigned count as
// working at the main one), with the departments they belong to.
app.get('/api/providers', auth, requirePerm('appointments.write'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.user_id, u.display_name,
            CASE WHEN bool_or(r.name IN ('DOCTOR','AYURVEDA_PHYSICIAN','MODERN_MEDICAL_CONSULTANT')) THEN 'DOCTOR' ELSE 'THERAPIST' END AS kind,
            (SELECT COALESCE(array_agg(d.name ORDER BY d.sort_order, d.name), '{}') FROM user_departments ud JOIN departments d ON d.department_id=ud.department_id AND d.active WHERE ud.user_id=u.user_id) AS departments
       FROM users u JOIN user_roles ur ON ur.user_id=u.user_id JOIN roles r ON r.role_id=ur.role_id
      WHERE u.active AND r.name IN ('DOCTOR','AYURVEDA_PHYSICIAN','MODERN_MEDICAL_CONSULTANT','PANCHAKARMA_THERAPIST','YOGA_THERAPIST','PHYSIOTHERAPIST')
        AND (EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id AND ul.location_id=$1)
             OR (NOT EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id=u.user_id) AND $1=default_location_id()))
      GROUP BY u.user_id, u.display_name ORDER BY kind, u.display_name`, [req.auth.location_id]);
  res.json(rows);
});

app.put('/api/appointments/:id', auth, requirePerm('appointments.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const cur = await c.query('SELECT * FROM appointments WHERE appointment_id=$1', [req.params.id]);
  if (!cur.rows[0]) return res.status(404).json({ error: 'Appointment not found' });
  const a = cur.rows[0];
  if (b.status !== undefined && !['SCHEDULED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(b.status)) return res.status(400).json({ error: 'Invalid status' });
  let when = new Date(a.appointment_at);
  if (b.appointmentAt !== undefined) {
    when = new Date(b.appointmentAt);
    if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'Choose a valid date and time' });
    if (when.getTime() < Date.now() - 5 * 60e3 && b.allowPast !== true && when.getTime() !== new Date(a.appointment_at).getTime()) return res.status(400).json({ error: 'This time has already passed. Confirm to move it there.' });
  }
  const minutes = b.durationMinutes === undefined ? a.duration_minutes : Number(b.durationMinutes);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) return res.status(400).json({ error: 'Appointment length must be between 5 and 480 minutes' });
  const provider = b.providerUser === undefined ? a.provider_user : (b.providerUser || null);
  // Only a real change of time, length or doctor counts as a move (saving the same values back is just an edit).
  const moved = when.getTime() !== new Date(a.appointment_at).getTime() || minutes !== a.duration_minutes || (provider || null) !== (a.provider_user || null);
  if (provider) await c.query('SELECT doctor_id FROM doctor_availability WHERE doctor_id=$1 FOR UPDATE',[provider]);
  if (moved && !b.confirmClash && (b.status ?? a.status) === 'SCHEDULED') {
    const clash = await findClash(c, { providerId: provider, patientId: a.patient_id, start: when, minutes, locationId: a.location_id, ignoreAppointment: a.appointment_id });
    if (clash) return res.status(409).json({ error: clashMessage(clash, 'Book anyway?'), clash: true });
  }
  // The room: kept unless given ('' or null clears it). Checked when it, the time or the length changes.
  const room = b.roomId === undefined ? a.room_id : (b.roomId || null);
  const status = b.status ?? a.status;
  if (room && ['SCHEDULED', 'CHECKED_IN', 'IN_CONSULTATION'].includes(status)
      && (room !== a.room_id || when.getTime() !== new Date(a.appointment_at).getTime() || minutes !== a.duration_minutes || ['CANCELLED', 'NO_SHOW'].includes(a.status))) {
    const roomProblem = await checkAppointmentRoom(c, { roomId: room, start: when, minutes, locationId: a.location_id, excludeAppointment: a.appointment_id });
    if (roomProblem) return res.status(409).json({ error: roomProblem });
  }
  // Who made the change (and why) for the appointment history trigger.
  await c.query("SELECT set_config('ayush.user_id', $1, true), set_config('ayush.change_reason', $2, true)", [req.auth.user_id, typeof b.changeReason === 'string' ? b.changeReason.slice(0, 500) : '']);
  const { rows } = await c.query(
    'UPDATE appointments SET status=$1, appointment_at=$2, duration_minutes=$3, provider_user=$4, type=COALESCE($5,type), reason=COALESCE($6,reason), room_id=$8 WHERE appointment_id=$7 RETURNING appointment_id,patient_id,status,appointment_at,duration_minutes,provider_user,room_id',
    [status, when.toISOString(), minutes, provider, b.type ?? null, b.reason ?? null, a.appointment_id, room]);
  await audit(req, moved ? 'RESCHEDULE_APPOINTMENT' : 'UPDATE_APPOINTMENT', 'appointments', a.appointment_id, a.patient_id, { status: rows[0].status });
  res.json(rows[0]);
}));

// Registration counts for the dashboard, computed over all patients (the directory list is capped at 100).
app.get('/api/stats/patients', auth, requirePerm('patients.view'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT to_char(date_trunc('month', registered_at), 'YYYY-MM') AS month, count(*)::int AS n
     FROM patients WHERE archived_at IS NULL AND registered_at >= date_trunc('month', now()) - interval '11 months' GROUP BY 1 ORDER BY 1`);
  // first: the month of the earliest registration, so the dashboard chart can say when the EPR's records start.
  const t = (await pool.query(`SELECT count(*)::int AS n, to_char(min(registered_at), 'YYYY-MM') AS first FROM patients WHERE archived_at IS NULL`)).rows[0];
  res.json({ total: t.n, first: t.first, months: rows });
});

// Filters: ?q= (user, action, table or record), ?action=, ?from=YYYY-MM-DD, ?to=YYYY-MM-DD, ?limit= (default 500, max 5000 for export).
// Paging: ?before=<audit_id> returns the entries older than that one (stable while new entries arrive).
// Each row carries refs: a name for every id in its details or record_id that is a user, patient, room, programme,
// department or location, so the page never has to show a raw id.
function auditIds(row) {
  const out = new Set();
  const add = v => { if (typeof v === 'string' && UUID_RE.test(v)) out.add(v.toLowerCase()); };
  add(row.record_id);
  for (const v of Object.values(row.details || {})) (Array.isArray(v) ? v : [v]).forEach(add);
  return out;
}
async function auditRefs(rows) {
  const all = new Set();
  for (const r of rows) for (const id of auditIds(r)) all.add(id);
  if (!all.size) return rows.map(r => ({ ...r, refs: {} }));
  const { rows: names } = await pool.query(
    `SELECT user_id::text AS id, coalesce(nullif(display_name,''), username) AS label FROM users WHERE user_id = ANY($1::uuid[])
     UNION ALL SELECT patient_id::text, name || ' (' || uhid || ')' FROM patients WHERE patient_id = ANY($1::uuid[])
     UNION ALL SELECT room_id::text, name FROM treatment_rooms WHERE room_id = ANY($1::uuid[])
     UNION ALL SELECT programme_id::text, name FROM programmes WHERE programme_id = ANY($1::uuid[])
     UNION ALL SELECT department_id::text, name FROM departments WHERE department_id = ANY($1::uuid[])
     UNION ALL SELECT location_id::text, name FROM locations WHERE location_id = ANY($1::uuid[])`, [[...all]]);
  const label = new Map(names.map(n => [n.id, n.label]));
  return rows.map(r => {
    const refs = {};
    for (const id of auditIds(r)) if (label.has(id)) refs[id] = label.get(id);
    return { ...r, refs };
  });
}

app.get('/api/audit', auth, requirePerm('audit.read'), async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const action = String(req.query.action || '').trim().slice(0, 60);
  const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 5000);
  const other = req.query.otherLocation === '1';
  const before = /^\d{1,18}$/.test(String(req.query.before || '')) ? String(req.query.before) : null;
  const { rows } = await pool.query(
    `SELECT a.audit_id, a.event_time, a.action, a.table_name, a.record_id, a.ip_address, a.details, u.username, u.display_name,
            ls.name AS location_name, lp.name AS patient_location_name, p.uhid AS patient_uhid
     FROM audit_log a LEFT JOIN users u ON u.user_id=a.user_id
     LEFT JOIN locations ls ON ls.location_id::text = a.details->>'location'
     LEFT JOIN locations lp ON lp.location_id::text = a.details->>'patientLocation'
     LEFT JOIN patients p ON p.patient_id::text = a.details->>'patientId'
     WHERE ($1='' OR a.action=$1)
       AND (NOT $7 OR a.details->>'otherLocation' = 'true')
       AND ($2='' OR u.username ILIKE $3 OR a.action ILIKE $3 OR a.table_name ILIKE $3 OR a.record_id ILIKE $3)
       AND ($4::date IS NULL OR a.event_time >= $4::date) AND ($5::date IS NULL OR a.event_time < $5::date + 1)
       AND ($8::bigint IS NULL OR (a.event_time, a.audit_id) < (SELECT b.event_time, b.audit_id FROM audit_log b WHERE b.audit_id = $8::bigint))
     ORDER BY a.event_time DESC, a.audit_id DESC LIMIT $6`,
    [action, q, `%${q.replace(/[\\%_]/g, '\\$&')}%`, day(req.query.from), day(req.query.to), limit, other, before]);
  res.json(await auditRefs(rows));
});

// GET /api/activity/mine: the patients the signed-in user worked on in the last 14 days (from their own audit entries),
// most recent first, with the last thing they changed (or looked at). Any signed-in user; only their own entries.
app.get('/api/activity/mine', auth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.patient_id, p.name, p.uhid, x.last_at, x.events, x.last_action, x.last_change, x.last_change_at
       FROM (SELECT a.details->>'patientId' AS pid, max(a.event_time) AS last_at, count(*)::int AS events,
                    (array_agg(a.action ORDER BY a.event_time DESC))[1] AS last_action,
                    (array_agg(a.action ORDER BY a.event_time DESC) FILTER (WHERE a.action !~ '^(VIEW|PRINT|EXPORT|SEARCH|LIST)_'))[1] AS last_change,
                    max(a.event_time) FILTER (WHERE a.action !~ '^(VIEW|PRINT|EXPORT|SEARCH|LIST)_') AS last_change_at
               FROM audit_log a
              WHERE a.user_id=$1 AND a.event_time > now() - interval '14 days'
                AND a.details->>'patientId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              GROUP BY 1) x
       JOIN patients p ON p.patient_id = x.pid::uuid
      ORDER BY x.last_at DESC LIMIT 8`, [req.auth.user_id]);
  res.json(rows);
});

// Every appointment starting in [from, to) for the calendar view (all statuses; the UI lists cancelled ones in red under the day).
app.get('/api/appointments', auth, requirePerm('appointments.read'), async (req, res) => {
  const from = new Date(String(req.query.from || '')), to = new Date(String(req.query.to || ''));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to - from > 100 * 864e5) return res.status(400).json({ error: 'Choose a valid date range (up to 100 days)' });
  const { rows } = await pool.query(
    `SELECT a.appointment_id, a.patient_id, a.appointment_at, a.duration_minutes, a.type, a.reason, a.status, a.provider_user,
            a.series_id, a.external_source, u.display_name AS provider_name, p.name, p.uhid, a.room_id, rm.name AS room_name
     FROM appointments a JOIN patients p ON p.patient_id=a.patient_id LEFT JOIN users u ON u.user_id=a.provider_user
     LEFT JOIN treatment_rooms rm ON rm.room_id=a.room_id
     WHERE a.appointment_at >= $1 AND a.appointment_at < $2 AND a.location_id=$3 ORDER BY a.appointment_at LIMIT 1000`, [from.toISOString(), to.toISOString(), req.auth.location_id]);
  res.json(rows);
});

// Reception waiting queue: the day's appointments at this location with arrival and consultation times.
// ?from=&to= are the start and end of the clinic day in the browser's time zone (at most two days apart).
app.get('/api/queue', auth, requirePerm('appointments.read'), async (req, res) => {
  const from = new Date(String(req.query.from || '')), to = new Date(String(req.query.to || ''));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to - from > 2 * 864e5) return res.status(400).json({ error: 'Choose a valid day' });
  const { rows } = await pool.query(
    `SELECT a.appointment_id, a.patient_id, a.appointment_at, a.duration_minutes, a.type, a.reason, a.status, a.provider_user,
            a.checked_in_at, a.consultation_started_at, a.completed_at, u.display_name AS provider_name, p.name, p.uhid, p.dob, p.sex,
            (SELECT count(*)::int FROM patient_alerts al WHERE al.patient_id=a.patient_id AND al.active) AS red_flags,
            (SELECT count(*)::int FROM patient_alerts al WHERE al.patient_id=a.patient_id AND al.active AND al.severity='CRITICAL') AS critical_flags
       FROM appointments a JOIN patients p ON p.patient_id=a.patient_id LEFT JOIN users u ON u.user_id=a.provider_user
      WHERE a.location_id=$3 AND a.status <> 'CANCELLED'
        AND ((a.appointment_at >= $1 AND a.appointment_at < $2)
             -- still in the building from an earlier slot (e.g. booked for yesterday evening, checked in today)
             OR (a.status IN ('CHECKED_IN', 'IN_CONSULTATION') AND a.checked_in_at >= $1))
      ORDER BY a.appointment_at LIMIT 500`, [from.toISOString(), to.toISOString(), req.auth.location_id]);
  res.json({ serverTime: new Date().toISOString(), appointments: rows });
});

app.get('/api/reception/followups', auth, requirePerm('appointments.read'), async (req, res) => {
  const days = Math.min(Number(req.query.days || 30), 365);
  const { rows } = await pool.query(
    `SELECT a.*,p.uhid,p.name,p.patient_id,pu.display_name AS provider_name, rm.name AS room_name FROM appointments a
     JOIN patients p ON p.patient_id=a.patient_id
     LEFT JOIN users pu ON pu.user_id=a.provider_user LEFT JOIN treatment_rooms rm ON rm.room_id=a.room_id
     WHERE a.reception_reminder AND a.status='SCHEDULED' AND a.appointment_at BETWEEN now() AND now()+($1||' days')::interval AND a.location_id=$2
     ORDER BY a.appointment_at`,
    [days, req.auth.location_id]
  );
  res.json(rows);
});

// ---- Full EPR module APIs ----
app.get('/api/patients/:id/timeline', auth, requirePerm('clinical.read'), async (req, res) => {
  const id = req.params.id;
  {
    // Invoices only for users who may see billing; amended clinical records show only their latest version.
    const invoices = req.auth.permissions.includes('billing.read')
      ? `UNION ALL SELECT COALESCE(issued_at,created_at),'INVOICE',id::text,COALESCE(invoice_number,'Invoice'),concat_ws(' · ',to_char(total,'FM999999990.00'),status) FROM billing_accounts WHERE patient_id=$1`
      : '';
    const r = await pool.query(
      `SELECT * FROM (
        SELECT started_at AS event_time,'ENCOUNTER' AS event_type, encounter_id::text AS event_id, status AS title, '' AS detail FROM encounters WHERE patient_id=$1
        UNION ALL SELECT cr.created_at,CASE cr.section WHEN 'INITIAL_EXAM' THEN 'INITIAL EXAM' ELSE 'DOCTOR' END,cr.record_id::text,
          CASE cr.section WHEN 'INITIAL_EXAM' THEN 'Initial exam' ELSE 'Doctor''s assessment' END,
          concat_ws(' · ',NULLIF(CASE cr.section WHEN 'INITIAL_EXAM' THEN cr.payload->>'diagnosis' ELSE COALESCE(NULLIF(cr.payload->>'integratedImpression',''),cr.payload->>'modernDiagnosis') END,''),u.display_name)
          FROM clinical_records cr LEFT JOIN users u ON u.user_id=cr.authored_by
          WHERE cr.patient_id=$1 AND cr.section IN ('INITIAL_EXAM','INTEGRATED_CLINICAL_ASSESSMENT')
            AND NOT EXISTS (SELECT 1 FROM clinical_records n WHERE n.amended_from=cr.record_id)
            -- the initial exam is one document: each save is a newer version, so only the latest is shown
            AND (cr.section<>'INITIAL_EXAM' OR cr.record_id=(SELECT l.record_id FROM clinical_records l WHERE l.patient_id=$1 AND l.section='INITIAL_EXAM' ORDER BY l.created_at DESC LIMIT 1))
        UNION ALL SELECT (ts.session_date + COALESCE(ts.start_time,'12:00'::time))::timestamp AT TIME ZONE current_setting('TimeZone'),'THERAPY SESSION',ts.id::text,
          COALESCE(ts.treatment_name,pt.treatment_name,'Therapy session'),concat_ws(' · ',ts.status,NULLIF(ts.procedure_notes,''))
          FROM treatment_sessions ts LEFT JOIN prescription_treatments pt ON pt.row_id=ts.prescription_treatment_id WHERE ts.patient_id=$1
        ${invoices}
        UNION ALL SELECT created_at,'NOTE',record_id::text,COALESCE(payload->>'type','Note'),COALESCE(payload->>'text','') FROM clinical_records WHERE patient_id=$1 AND section='NOTE'
        -- what the patient filled in on the tablet (the answers are on the Doctor page; the signed PDF in Documents)
        UNION ALL SELECT created_at,'INTAKE FORM',record_id::text,'Patient intake form (tablet)',
          left(concat_ws(' · ',NULLIF(payload->>'diagnosis',''),NULLIF(payload->>'symptoms',''),NULLIF(payload->>'history','')),300)
          FROM clinical_records WHERE patient_id=$1 AND section='INTAKE_FORM'
        UNION ALL SELECT created_at,'NOTE',id::text,note_type,note_text FROM clinical_notes WHERE patient_id=$1
        UNION ALL SELECT prescribed_at,'PRESCRIPTION',prescription_id::text,prescription_no,status FROM prescriptions WHERE patient_id=$1
        UNION ALL SELECT appointment_at,'APPOINTMENT',appointment_id::text,type,COALESCE(reason,'') FROM appointments WHERE patient_id=$1
        UNION ALL SELECT created_at,'PROBLEM',id::text,problem,COALESCE(notes,'') FROM patient_problems WHERE patient_id=$1
        UNION ALL SELECT created_at,'REFERRAL',id::text,COALESCE(specialty,''),COALESCE(reason,'') FROM referrals WHERE patient_id=$1
      ) x ORDER BY event_time DESC`,
      [id]
    );
    await audit(req, 'VIEW_TIMELINE', 'patients', id, id);
    res.json(r.rows);
  }
});

// GET /api/patients/:id/timeline/:eventId?type=  One timeline entry in full ({ title, fields, lines, history }): its
// details, its lines (medicines, dispensed batches, invoice items, payments) and its history from the audit log (every
// change, print and status step; looks at the record are left out).
const TIMELINE_SOURCES = {
  APPOINTMENT: ['appointments', 'appointment_id'], 'THERAPY SESSION': ['treatment_sessions', 'id'], INVOICE: ['billing_accounts', 'id'],
  PRESCRIPTION: ['prescriptions', 'prescription_id'], ENCOUNTER: ['encounters', 'encounter_id'], PROBLEM: ['patient_problems', 'id'],
  REFERRAL: ['referrals', 'id'], 'INITIAL EXAM': ['clinical_records', 'record_id'], DOCTOR: ['clinical_records', 'record_id'],
  'INTAKE FORM': ['clinical_records', 'record_id'], NOTE: ['clinical_records', 'record_id'],
};
const HIDDEN_COLUMNS = new Set(['patient_id', 'location_id', 'series_id', 'external_id', 'integration_status', 'amended_from', 'encounter_id',
  'enrolment_id', 'prescription_treatment_id', 'details', 'payload', 'signature', 'search_text', 'seq_year', 'seq_no', 'section', 'version',
  'reception_reminder', 'mode', 'created_at', 'seller']);
// Columns that name a person: their id is shown as the person's name, under a plain label.
const PERSON_LABEL = k => ({ provider_user: 'Doctor', prescriber_user: 'Prescribed by', practitioner_id: 'Practitioner', therapist_id: 'Therapist',
  authored_by: 'Written by', author_id: 'Written by', created_by: 'Entered by', recorded_by: 'Recorded by', reviewed_by: 'Reviewed by',
  dispensed_by: 'Dispensed by', registration_user: 'Registered by' })[k];
const humanLabel = k => { const s = k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
const fieldValue = v => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) {
    const parts = v.map(x => (x && typeof x === 'object' ? Object.values(x).filter(y => y !== null && y !== '' && typeof y !== 'object').join(' · ') : String(x))).filter(Boolean);
    return parts.length ? parts.join('\n') : null;
  }
  if (typeof v === 'object') {
    const parts = Object.entries(v).filter(([, y]) => y !== null && y !== '' && typeof y !== 'object').map(([k, y]) => `${humanLabel(k)}: ${y}`);
    return parts.length ? parts.join('\n') : null;
  }
  return String(v);
};

app.get('/api/patients/:id/timeline/:eventId', auth, requirePerm('clinical.read'), async (req, res) => {
  const { id, eventId } = req.params;
  const type = String(req.query.type || '');
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !TIMELINE_SOURCES[type]) return res.status(404).json({ error: 'Entry not found' });
  if (type === 'INVOICE' && !req.auth.permissions.includes('billing.read')) return res.status(403).json({ error: 'Insufficient permission' });
  let [table, key] = TIMELINE_SOURCES[type];
  let row = (await pool.query(`SELECT * FROM ${table} WHERE ${key}=$1 AND patient_id=$2`, [eventId, id])).rows[0];
  // A note is either a clinical record or a nursing / clinical note.
  if (!row && type === 'NOTE') { [table, key] = ['clinical_notes', 'id']; row = (await pool.query('SELECT * FROM clinical_notes WHERE id=$1 AND patient_id=$2', [eventId, id])).rows[0]; }
  if (!row) return res.status(404).json({ error: 'Entry not found' });

  // Names for the people and the room on the entry.
  const userIds = Object.values(row).filter(v => typeof v === 'string' && UUID_RE.test(v));
  const names = new Map(userIds.length ? (await pool.query('SELECT user_id, display_name FROM users WHERE user_id = ANY($1)', [userIds])).rows.map(r => [r.user_id, r.display_name]) : []);
  const room = row.room_id ? (await pool.query('SELECT name FROM treatment_rooms WHERE room_id=$1', [row.room_id])).rows[0]?.name : null;
  const fields = [];
  for (const [k, v] of Object.entries(row)) {
    if (k === key || HIDDEN_COLUMNS.has(k)) continue;
    if (k === 'room_id') { if (room) fields.push(['Room', room]); continue; }
    if (typeof v === 'string' && UUID_RE.test(v)) { if (names.has(v)) fields.push([PERSON_LABEL(k) ?? humanLabel(k.replace(/_(id|user|by)$/, '')), names.get(v)]); continue; }
    if (k.endsWith('_id')) continue;
    const value = fieldValue(v);
    if (value !== null) fields.push([humanLabel(k), value]);
  }
  // Clinical records: what was written (the form's answers), and every earlier version in the history.
  const recordIds = [eventId];
  if (table === 'clinical_records') {
    for (const [k, v] of Object.entries(row.payload ?? {})) { if (k === 'textStyle') continue; const value = fieldValue(v); if (value !== null) fields.push([humanLabel(k), value]); }
    const chain = row.section === 'INITIAL_EXAM'
      ? await pool.query("SELECT record_id FROM clinical_records WHERE patient_id=$1 AND section='INITIAL_EXAM'", [id])
      : await pool.query(`WITH RECURSIVE back AS (SELECT record_id, amended_from FROM clinical_records WHERE record_id=$1
                            UNION SELECT c.record_id, c.amended_from FROM clinical_records c JOIN back b ON c.record_id=b.amended_from)
                          SELECT record_id FROM back`, [eventId]);
    for (const r of chain.rows) if (!recordIds.includes(r.record_id)) recordIds.push(r.record_id);
  }
  const lines = [];
  if (type === 'PRESCRIPTION') {
    for (const m of (await pool.query('SELECT * FROM prescription_medicines WHERE prescription_id=$1 ORDER BY sort_order', [eventId])).rows)
      lines.push({ group: 'Medicines', text: [m.medicine_name, m.form, m.dose, m.frequency, m.duration, m.timing, m.instructions].filter(Boolean).join(' · ') });
    for (const t of (await pool.query('SELECT * FROM prescription_treatments WHERE prescription_id=$1 ORDER BY sort_order', [eventId])).rows)
      lines.push({ group: 'Treatments', text: [t.treatment_name, t.frequency, t.duration, t.instructions].filter(Boolean).join(' · ') });
    for (const d of (await pool.query(
      `SELECT di.quantity, di.created_at, COALESCE(s.medicine_name,pm.medicine_name) AS medicine_name, s.batch_no, COALESCE(s.unit,di.unit) AS unit, di.stock_id IS NULL AS mixed, u.display_name FROM dispensing_items di
         JOIN prescription_medicines pm ON pm.row_id=di.prescription_medicine_id LEFT JOIN pharmacy_stock s ON s.stock_id=di.stock_id LEFT JOIN users u ON u.user_id=di.dispensed_by WHERE di.prescription_id=$1 ORDER BY di.created_at`, [eventId])).rows)
      lines.push({ group: 'Dispensed', at: d.created_at, text: [d.medicine_name, `${Number(d.quantity)}${d.unit ? ' ' + d.unit : ''}`, d.batch_no ? `batch ${d.batch_no}` : d.mixed ? 'mixed for this patient' : null, d.display_name].filter(Boolean).join(' · ') });
  }
  if (type === 'INVOICE') {
    for (const i of (await pool.query('SELECT * FROM billing_items WHERE account_id=$1 ORDER BY created_at', [eventId])).rows)
      lines.push({ group: 'Items', text: [i.description, `${Number(i.quantity)} × ${Number(i.unit_price).toFixed(2)}`, Number(i.discount_pct) ? `−${Number(i.discount_pct)} %` : null, `= ${Number(i.amount).toFixed(2)} €`].filter(Boolean).join(' · ') });
    for (const r of (await pool.query('SELECT * FROM receipts WHERE account_id=$1 ORDER BY received_at', [eventId])).rows) {
      recordIds.push(r.receipt_id);
      lines.push({ group: 'Payments and refunds', at: r.received_at, text: [r.receipt_number, r.kind === 'REFUND' ? 'Refund' : 'Payment', `${r.kind === 'REFUND' ? '−' : ''}${Number(r.amount).toFixed(2)} €`, r.method, r.reason].filter(Boolean).join(' · ') });
    }
  }
  const history = (await pool.query(
    `SELECT a.event_time, a.action, a.details, u.display_name FROM audit_log a LEFT JOIN users u ON u.user_id=a.user_id
      WHERE a.record_id = ANY($1) AND a.action NOT LIKE 'VIEW%' AND a.action NOT LIKE 'PREVIEW%' ORDER BY a.event_time`, [recordIds])).rows;
  await audit(req, 'VIEW_TIMELINE_ENTRY', table, eventId, id, { type });
  // The patient is the one on screen: their id adds nothing to each history line.
  for (const h of history) if (h.details) { delete h.details.patientId; if (!Object.keys(h.details).length) h.details = null; }
  res.json({ type, fields, lines, history });
});

app.get('/api/patients/:id/problems', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM patient_problems WHERE patient_id=$1 ORDER BY created_at DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'problems' });
  res.json(rows);
});

app.post('/api/patients/:id/problems', auth, requirePerm('chart.write'), requiredText('problem'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (!['ACTIVE', 'RESOLVED', 'HISTORICAL'].includes(b.status || 'ACTIVE')) return res.status(400).json({ error: 'Invalid initial status; use a reasoned correction for existing records' });
  const r = await c.query(
    `INSERT INTO patient_problems(patient_id,problem,type,onset_date,status,notes,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.params.id, b.problem, b.type || 'ACTIVE', b.onsetDate || null, b.status || 'ACTIVE', b.notes || null, req.auth.user_id]
  );
  await audit(req, 'CREATE_PROBLEM', 'patient_problems', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/allergies', auth, requirePerm('allergies.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM allergies WHERE patient_id=$1 ORDER BY created_at DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'allergies' });
  res.json(rows);
});

app.post('/api/patients/:id/allergies', auth, requirePerm('allergies.write'), requiredText('allergen'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  if (!['ACTIVE'].includes(b.status || 'ACTIVE')) return res.status(400).json({ error: 'Invalid initial status; use a reasoned correction for existing records' });
  const r = await c.query(
    `INSERT INTO allergies(patient_id,allergen,reaction,severity,recorded_by) VALUES($1,$2,$3,$4,$5) RETURNING *`,
    [req.params.id, b.allergen, b.reaction || null, b.severity || null, req.auth.user_id]
  );
  await audit(req, 'CREATE_ALLERGY', 'allergies', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/medication-reconciliation', auth, requirePerm('medrec.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM medication_reconciliation WHERE patient_id=$1 ORDER BY reconciled_at DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'medication-reconciliation' });
  res.json(rows);
});

app.post('/api/patients/:id/medication-reconciliation', auth, requirePerm('chart.write'), requiredText('medicineName'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const r = await c.query(
    `INSERT INTO medication_reconciliation(patient_id,medicine_name,dose,route,frequency,source,reconciled_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.params.id, b.medicineName, b.dose || null, b.route || null, b.frequency || null, b.source || null, req.auth.user_id]
  );
  await audit(req, 'RECONCILE_MEDICATION', 'medication_reconciliation', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/outcomes', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.*, s.higher_is_better, s.min_score, s.max_score, r.label AS review_label, u.display_name AS assessor_name
       FROM outcomes o LEFT JOIN assessment_scales s ON s.scale_id=o.scale_id LEFT JOIN review_points r ON r.review_id=o.review_id LEFT JOIN users u ON u.user_id=o.assessor_id
      WHERE o.patient_id=$1 ORDER BY o.assessment_date DESC, o.created_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'outcomes' });
  res.json(rows);
});

// A score on a standard scale (scaleId: domain, name and unit come from the scale and the score must be in its range),
// or a free-text outcome (domain required). Optional: timepoint, patient-reported, the session or review it belongs to.
app.post('/api/patients/:id/outcomes', auth, requirePerm('outcomes.write'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  let scale = null;
  if (b.scaleId) {
    scale = isUuid(b.scaleId) ? (await c.query('SELECT * FROM assessment_scales WHERE scale_id=$1', [b.scaleId])).rows[0] : null;
    if (!scale) return res.status(400).json({ error: 'Scale not found' });
    const err = scoreError(scale, missing(b.score) ? null : finiteNumber(b.score) ? Number(b.score) : NaN);
    if (err) return res.status(400).json({ error: err });
  } else if (!hasText(b.domain)) return res.status(400).json({ error: 'domain is required' });
  if (!missing(b.score) && !finiteNumber(b.score)) return res.status(400).json({ error: 'Score must be a finite number' });
  if (b.timepoint && !TIMEPOINTS.includes(b.timepoint)) return res.status(400).json({ error: 'Invalid timepoint' });
  if (b.date && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date))) return res.status(400).json({ error: 'Invalid date' });
  const linked = async (sql, id) => !id || (isUuid(id) && (await c.query(sql, [id, req.params.id])).rowCount > 0);
  if (!(await linked('SELECT 1 FROM treatment_sessions WHERE id=$1 AND patient_id=$2', b.sessionId))) return res.status(400).json({ error: 'Session not found for this patient' });
  if (!(await linked('SELECT 1 FROM review_points WHERE review_id=$1 AND patient_id=$2', b.reviewId))) return res.status(400).json({ error: 'Review not found for this patient' });
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  const r = await c.query(
    `INSERT INTO outcomes(patient_id,encounter_id,assessment_date,domain,scale_name,score,unit,narrative,assessor_id,scale_id,timepoint,patient_reported,session_id,review_id)
     VALUES($1,$2,COALESCE($3::date,CURRENT_DATE),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [req.params.id, b.encounterId || null, b.date || null, scale ? scale.domain : b.domain.trim(), scale ? scale.name : b.scaleName || null, missing(b.score) ? null : Number(b.score),
      scale ? scale.unit : b.unit || null, b.narrative || null, req.auth.user_id, scale?.scale_id ?? null, b.timepoint || (b.reviewId ? 'REVIEW' : null),
      b.patientReported === undefined ? !!scale?.patient_reported : b.patientReported === true, b.sessionId || null, b.reviewId || null]
  );
  await audit(req, 'CREATE_OUTCOME', 'outcomes', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/investigations', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.*, o.display_name AS ordered_by_name, rb.display_name AS result_by_name, rv.display_name AS reviewed_by_name, cx.display_name AS cancelled_by_name,
            d.file_name AS document_file_name, d.title AS document_title
       FROM investigations i LEFT JOIN users o ON o.user_id=i.ordered_by LEFT JOIN users rb ON rb.user_id=i.result_by LEFT JOIN users rv ON rv.user_id=i.reviewed_by LEFT JOIN users cx ON cx.user_id=i.cancelled_by
       LEFT JOIN documents d ON d.id=i.document_id
      WHERE i.patient_id=$1 ORDER BY COALESCE(i.result_date,i.requested_date,i.created_at::date) DESC, i.created_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'investigations' });
  res.json(rows);
});

app.post('/api/patients/:id/investigations', auth, requirePerm('chart.write'), requiredText('testName'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  // A request first; given a result straight away (as before) it is saved as a result.
  const short = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
  if (b.urgency !== undefined && !['ROUTINE', 'URGENT'].includes(b.urgency)) return res.status(400).json({ error: 'Choose routine or urgent' });
  if (b.requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(b.requestedDate)) return res.status(400).json({ error: 'Requested date is not valid' });
  const resulted = !!(short(b.summary, 4000) || b.resultDate);
  const r = await c.query(
    `INSERT INTO investigations(patient_id,encounter_id,investigation_type,test_name,requested_date,result_date,result_summary,result_data,abnormal_flag,ordered_by,status,urgency,reason,lab,result_by)
     VALUES($1,$2,$3,$4,COALESCE($5::date,CURRENT_DATE),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [req.params.id, b.encounterId || null, short(b.type, 100), short(b.testName, 300), b.requestedDate || null, b.resultDate || null, short(b.summary, 4000), b.data == null ? null : J(b.data), b.abnormal === true,
     req.auth.user_id, resulted ? 'RESULTED' : 'REQUESTED', b.urgency || 'ROUTINE', short(b.reason, 1000), short(b.lab, 200), resulted ? req.auth.user_id : null]
  );
  await audit(req, resulted ? 'CREATE_INVESTIGATION' : 'REQUEST_INVESTIGATION', 'investigations', r.rows[0].id, req.params.id, { test: r.rows[0].test_name, urgency: r.rows[0].urgency });
  res.status(201).json(r.rows[0]);
}));

// GET /api/investigations/pending: for the dashboard, investigations still open for patients registered at this
// location: requests waiting for their result (oldest first) and results waiting for a doctor's review (abnormal first).
app.get('/api/investigations/pending', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.id, i.patient_id, p.name AS patient_name, p.uhid, i.test_name, i.investigation_type, i.status, i.urgency, i.lab,
            i.abnormal_flag, to_char(i.requested_date,'YYYY-MM-DD') AS requested_date, to_char(i.result_date,'YYYY-MM-DD') AS result_date,
            (CURRENT_DATE - COALESCE(i.requested_date, i.created_at::date))::int AS days_waiting,
            o.display_name AS ordered_by_name, (i.ordered_by = $2) AS mine
       FROM investigations i JOIN patients p ON p.patient_id=i.patient_id LEFT JOIN users o ON o.user_id=i.ordered_by
      WHERE i.status IN ('REQUESTED','RESULTED') AND p.location_id=$1
      ORDER BY i.status DESC, i.abnormal_flag DESC, (i.urgency='URGENT') DESC, COALESCE(i.requested_date, i.created_at::date), i.created_at
      LIMIT 200`, [req.auth.location_id, req.auth.user_id]);
  await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_PENDING_INVESTIGATIONS', tableName: 'investigations', req, details: { investigations: rows.length } });
  res.json(rows);
});

// POST /api/investigations/:id/cancel { reason }: a request no longer needed (only while waiting for its result).
app.post('/api/investigations/:id/cancel', auth, requirePerm('chart.write'), transactional(pool, async (req, res, c) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Investigation not found' });
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!reason) return res.status(400).json({ error: 'Give a reason for cancelling' });
  const { rows } = await c.query(
    `UPDATE investigations SET status='CANCELLED', cancelled_by=$2, cancelled_at=now(), cancel_reason=$3
      WHERE id=$1 AND status='REQUESTED' RETURNING id, patient_id, test_name`, [req.params.id, req.auth.user_id, reason]);
  if (!rows[0]) return res.status(409).json({ error: 'Only a request still waiting for its result can be cancelled' });
  await audit(req, 'CANCEL_INVESTIGATION', 'investigations', rows[0].id, rows[0].patient_id, { test: rows[0].test_name, reason });
  res.json({ ok: true });
}));

// POST /api/investigations/:id/result { resultDate, summary, abnormal, documentId }: the result of a request
// (or a correction of it before a doctor has reviewed it). The report is a document already on the patient's record.
app.post('/api/investigations/:id/result', auth, requirePerm('chart.write'), transactional(pool, async (req, res, c) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Investigation not found' });
  const b = req.body || {};
  const summary = typeof b.summary === 'string' ? b.summary.trim().slice(0, 4000) : '';
  if (!b.resultDate || !/^\d{4}-\d{2}-\d{2}$/.test(b.resultDate)) return res.status(400).json({ error: 'Give the result date' });
  if (!summary && !b.documentId) return res.status(400).json({ error: 'Write the result or attach the report' });
  const { rows: [inv] } = await c.query('SELECT id, patient_id, status, test_name, requested_date FROM investigations WHERE id=$1 FOR UPDATE', [req.params.id]);
  if (!inv) return res.status(404).json({ error: 'Investigation not found' });
  if (!['REQUESTED', 'RESULTED'].includes(inv.status)) return res.status(409).json({ error: inv.status === 'REVIEWED' ? 'This result has already been reviewed' : 'This request was cancelled' });
  if (b.resultDate > new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'The result date cannot be in the future' });
  let documentId = null;
  if (b.documentId) {
    if (!isUuid(b.documentId)) return res.status(400).json({ error: 'Report not found' });
    const d = await c.query('SELECT id FROM documents WHERE id=$1 AND patient_id=$2', [b.documentId, inv.patient_id]);
    if (!d.rows[0]) return res.status(400).json({ error: "The report must be one of this patient's documents" });
    documentId = d.rows[0].id;
  }
  const { rows: [r] } = await c.query(
    `UPDATE investigations SET status='RESULTED', result_date=$2, result_summary=$3, abnormal_flag=$4, document_id=$5, result_by=$6
      WHERE id=$1 RETURNING *`, [inv.id, b.resultDate, summary || null, b.abnormal === true, documentId, req.auth.user_id]);
  await audit(req, inv.status === 'RESULTED' ? 'CORRECT_INVESTIGATION_RESULT' : 'RECORD_INVESTIGATION_RESULT', 'investigations', inv.id, inv.patient_id,
    { test: inv.test_name, abnormal: r.abnormal_flag, report: !!documentId });
  res.json(r);
}));

// POST /api/investigations/:id/review { note }: a doctor has seen the result.
app.post('/api/investigations/:id/review', auth, requirePerm('investigations.review'), transactional(pool, async (req, res, c) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Investigation not found' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const { rows } = await c.query(
    `UPDATE investigations SET status='REVIEWED', reviewed_by=$2, reviewed_at=now(), review_note=$3
      WHERE id=$1 AND status='RESULTED' RETURNING id, patient_id, test_name, abnormal_flag`, [req.params.id, req.auth.user_id, note || null]);
  if (!rows[0]) {
    const e = await c.query('SELECT status FROM investigations WHERE id=$1', [req.params.id]);
    if (!e.rows[0]) return res.status(404).json({ error: 'Investigation not found' });
    return res.status(409).json({ error: e.rows[0].status === 'REVIEWED' ? 'This result has already been reviewed' : 'There is no result to review yet' });
  }
  await audit(req, 'REVIEW_INVESTIGATION', 'investigations', rows[0].id, rows[0].patient_id, { test: rows[0].test_name, abnormal: rows[0].abnormal_flag, note: note || undefined });
  res.json({ ok: true });
}));

app.get('/api/patients/:id/exams', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT er.*,et.name template_name FROM exam_results er LEFT JOIN exam_templates et ON et.id=er.template_id WHERE er.patient_id=$1 ORDER BY er.created_at DESC`,
    [req.params.id]
  );
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'exams' });
  res.json(rows);
});

app.post('/api/patients/:id/exams', auth, requirePerm('chart.write'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  const r = await c.query(
    `INSERT INTO exam_results(patient_id,encounter_id,template_id,findings,examiner_id) VALUES($1,$2,$3,$4,$5) RETURNING *`,
    [req.params.id, b.encounterId || null, b.templateId || null, J(b.findings ?? {}), req.auth.user_id]
  );
  await audit(req, 'CREATE_EXAM', 'exam_results', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/exam-templates', auth, requirePerm('clinical.read'), async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM exam_templates WHERE active ORDER BY name');
  res.json(rows);
});

app.post('/api/exam-templates', auth, requirePerm('templates.write'), requiredText('name'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const r = await c.query(
    'INSERT INTO exam_templates(name,specialty,fields) VALUES($1,$2,$3) RETURNING *',
    [b.name, b.specialty || null, J(b.fields ?? [])]
  );
  await audit(req, 'CREATE_EXAM_TEMPLATE', 'exam_templates', r.rows[0].id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/referrals', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM referrals WHERE patient_id=$1 ORDER BY referral_date DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'referrals' });
  res.json(rows);
});

app.post('/api/patients/:id/referrals', auth, requirePerm('chart.write'), requiredText('referredTo'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  const r = await c.query(
    `INSERT INTO referrals(patient_id,encounter_id,referred_to,specialty,reason,urgency,status,referral_date,followup_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.params.id, b.encounterId || null, b.referredTo || null, b.specialty || null, b.reason || null, b.urgency || null, b.status || 'PENDING', b.referralDate || new Date().toISOString().slice(0, 10), b.followupDate || null, req.auth.user_id]
  );
  await audit(req, 'CREATE_REFERRAL', 'referrals', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/care-plans', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM care_plans WHERE patient_id=$1 ORDER BY created_at DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'care-plans' });
  res.json(rows);
});

app.post('/api/patients/:id/care-plans', auth, requirePerm('chart.write'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  const r = await c.query(
    `INSERT INTO care_plans(patient_id,encounter_id,plan_type,goals,interventions,monitoring,review_date,status,author_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.params.id, b.encounterId || null, b.planType || 'INTEGRATED', J(b.goals ?? []), J(b.interventions ?? []), J(b.monitoring ?? []), b.reviewDate || null, b.status || 'ACTIVE', req.auth.user_id]
  );
  await audit(req, 'CREATE_CARE_PLAN', 'care_plans', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/treatment-sessions', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ts.*, u.display_name AS practitioner_name, COALESCE(ts.treatment_name, pt.treatment_name) AS treatment_name, r.name AS room_name, t.display_name AS therapist_name, pp.name AS programme_name FROM treatment_sessions ts
     LEFT JOIN users u ON u.user_id=ts.practitioner_id LEFT JOIN prescription_treatments pt ON pt.row_id=ts.prescription_treatment_id
     LEFT JOIN treatment_rooms r ON r.room_id=ts.room_id LEFT JOIN users t ON t.user_id=ts.therapist_id
     LEFT JOIN patient_programmes pp ON pp.enrolment_id=ts.enrolment_id
     WHERE ts.patient_id=$1 ORDER BY ts.session_date DESC, ts.start_time DESC NULLS LAST, ts.created_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'treatment-sessions' });
  res.json(rows);
});

app.post('/api/patients/:id/treatment-sessions', auth, requirePerm('sessions.write'), patientLinks(pool, 'prescriptionTreatmentId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  await checkPrescriptionLine(c, req.params.id, b.prescriptionTreatmentId, 'treatment');
  if (!['COMPLETED', 'PLANNED', 'CANCELLED'].includes(b.status || 'COMPLETED')) return res.status(400).json({ error: 'Invalid session status' });
  const kind = sessionDetails(b.sessionType, b.details);
  if (kind.error) return res.status(400).json({ error: kind.error });
  const sessionDate = b.sessionDate || clinicToday();
  const future = futureSessionError(sessionDate, b.status || 'COMPLETED');
  if (future) return res.status(400).json({ error: future });
  // Room and therapist (optional): both must be free for the whole session.
  const problem = await checkBooking(c, { sessionDate, startTime: b.startTime || null, endTime: b.endTime || null, roomId: b.roomId || null, therapistId: b.therapistId || null, status: b.status || 'COMPLETED', locationId: req.auth.location_id, patientId: req.params.id });
  if (problem) return res.status(409).json({ error: problem });
  const r = await c.query(
    `INSERT INTO treatment_sessions(patient_id,prescription_treatment_id,session_date,start_time,end_time,practitioner_id,pre_assessment,procedure_notes,materials,tolerance,adverse_event,post_assessment,response,status,room_id,therapist_id,location_id,session_type,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [req.params.id, b.prescriptionTreatmentId || null, sessionDate, b.startTime || null, b.endTime || null, req.auth.user_id, b.preAssessment || null, b.procedureNotes || null, b.materials || null, b.tolerance || null, b.adverseEvent || null, b.postAssessment || null, b.response || null, b.status || 'COMPLETED', b.roomId || null, b.therapistId || null, req.auth.location_id, kind.type, kind.details]
  );
  await syncSessionPain(c, r.rows[0], req.auth.user_id);
  await audit(req, 'CREATE_TREATMENT_SESSION', 'treatment_sessions', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/administrations', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ma.*, u.display_name AS administered_by_name, pm.medicine_name FROM medication_administration ma
     LEFT JOIN users u ON u.user_id=ma.administered_by LEFT JOIN prescription_medicines pm ON pm.row_id=ma.prescription_medicine_id
     WHERE ma.patient_id=$1 ORDER BY COALESCE(ma.administered_at,ma.scheduled_at) DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'administrations' });
  res.json(rows);
});

app.post('/api/patients/:id/administrations', auth, requirePerm('chart.write'), patientLinks(pool, 'prescriptionMedicineId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  await checkPrescriptionLine(c, req.params.id, b.prescriptionMedicineId, 'medicine');
  if (b.status !== undefined && !['GIVEN', 'REFUSED', 'HELD', 'NOT_GIVEN'].includes(b.status)) return res.status(400).json({ error: 'Invalid administration status' });
  const r = await c.query(
    `INSERT INTO medication_administration(prescription_medicine_id,patient_id,scheduled_at,administered_at,dose,route,administered_by,status,response,adverse_event,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [b.prescriptionMedicineId || null, req.params.id, b.scheduledAt || null, b.administeredAt || new Date(), b.dose || null, b.route || null, req.auth.user_id, b.status || 'GIVEN', b.response || null, b.adverseEvent || null, b.notes || null]
  );
  await audit(req, 'CREATE_MEDICATION_ADMINISTRATION', 'medication_administration', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/patients/:id/discharge', auth, requirePerm('clinical.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT d.*, u.display_name AS author_name FROM discharge_summaries d LEFT JOIN users u ON u.user_id=d.author_id WHERE d.patient_id=$1 ORDER BY d.created_at DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'discharge' });
  res.json(rows);
});

// What is still open before a patient is discharged: exam, prescription, medicines handed over, invoice and payment,
// and the visit still open in the waiting room (checked in or in consultation), which signing can complete.
async function dischargeCheck(db, patientId) {
  const { rows: [r] } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM clinical_records WHERE patient_id=$1 AND section='INITIAL_EXAM') AS exam,
            EXISTS (SELECT 1 FROM prescriptions WHERE patient_id=$1 AND status<>'CANCELLED') AS prescription,
            (SELECT count(*)::int FROM prescriptions p WHERE p.patient_id=$1 AND p.status='ISSUED'
               AND EXISTS (SELECT 1 FROM prescription_medicines m WHERE m.prescription_id=p.prescription_id)) AS waiting,
            EXISTS (SELECT 1 FROM billing_accounts WHERE patient_id=$1 AND status<>'VOID') AS invoiced,
            (SELECT count(*)::int FROM billing_accounts WHERE patient_id=$1 AND status='OPEN') AS unpaid`, [patientId]);
  const visit = (await db.query(
    `SELECT appointment_id, appointment_at, status FROM appointments WHERE patient_id=$1 AND status IN ('CHECKED_IN','IN_CONSULTATION')
      ORDER BY appointment_at DESC LIMIT 1`, [patientId])).rows[0] ?? null;
  const items = [
    { key: 'exam', label: 'Initial exam', done: r.exam, detail: r.exam ? 'Recorded' : 'No initial exam' },
    { key: 'prescription', label: 'Prescription', done: r.prescription, detail: r.prescription ? 'Written' : 'No prescription' },
    { key: 'dispensed', label: 'Medicines handed over', done: r.waiting === 0, detail: r.waiting ? `${r.waiting} prescription${r.waiting === 1 ? '' : 's'} still at the pharmacy` : 'Nothing waiting at the pharmacy' },
    { key: 'invoiced', label: 'Invoice', done: r.invoiced, detail: r.invoiced ? 'Invoiced' : 'No invoice' },
    { key: 'paid', label: 'Paid', done: r.unpaid === 0, detail: r.unpaid ? `${r.unpaid} invoice${r.unpaid === 1 ? '' : 's'} not paid` : 'Nothing owed' },
  ];
  return { items, open: items.filter(i => !i.done).map(i => i.key), visit };
}

app.get('/api/patients/:id/discharge-check', auth, requirePerm('discharge.write'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Patient not found' });
  res.json(await dischargeCheck(pool, req.params.id));
});

// Signing with something still open (see dischargeCheck) needs skipReason, kept in the audit log. completeVisit: true
// also completes the visit still open in the waiting room.
app.post('/api/patients/:id/discharge', auth, requirePerm('discharge.write'), patientLinks(pool, 'encounterId'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const check = await dischargeCheck(c, req.params.id);
  const skipReason = typeof b.skipReason === 'string' ? b.skipReason.trim().slice(0, 500) : '';
  if (check.open.length && skipReason.length < 5) {
    return res.status(409).json({ error: `Not done yet: ${check.items.filter(i => !i.done).map(i => i.detail.toLowerCase()).join(', ')}. Give the reason to discharge anyway.`, check });
  }
  b.encounterId = await visitForWrite(c, req.params.id, b.encounterId);
  const r = await c.query(
    `INSERT INTO discharge_summaries(patient_id,encounter_id,author_id,authored_by,admission_summary,diagnoses,procedures_data,medicines,treatment_course,condition_at_discharge,followup_plan,warnings,signed_at) VALUES($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()) RETURNING *`,
    [req.params.id, b.encounterId || null, req.auth.user_id, b.admissionSummary || null, J(b.diagnoses ?? []), J(b.procedures ?? []), J(b.medicines ?? []), b.treatmentCourse || null, b.conditionAtDischarge || null, b.followupPlan || null, b.warnings || null]
  );
  await audit(req, 'CREATE_DISCHARGE', 'discharge_summaries', r.rows[0].discharge_id, req.params.id,
    check.open.length ? { openItems: check.open, skipReason } : {});
  let visitCompleted = false;
  if (b.completeVisit === true && check.visit) {
    await c.query("SELECT set_config('ayush.user_id', $1, true), set_config('ayush.change_reason', 'Discharged', true)", [req.auth.user_id]);
    await c.query("UPDATE appointments SET status='COMPLETED' WHERE appointment_id=$1", [check.visit.appointment_id]);
    await audit(req, 'UPDATE_APPOINTMENT', 'appointments', check.visit.appointment_id, req.params.id, { status: 'COMPLETED', reason: 'Discharged' });
    visitCompleted = true;
  }
  res.status(201).json({ ...r.rows[0], visitCompleted });
}));

// Price list for the invoice pick-lists: treatments (consultations included) at their fixed rate, and medicines at their
// selling price and stock unit (one entry per medicine; the newest priced batch wins). Read-only, for whoever writes invoices.
app.get('/api/billing/catalog', auth, requirePerm('billing.write'), async (req, res) => {
  const t = await pool.query(
    `SELECT tm.name, tm.category, COALESCE(tlp.rate, tm.rate) AS rate FROM treatment_master tm
       LEFT JOIN treatment_location_prices tlp ON tlp.treatment_id=tm.treatment_id AND tlp.location_id=$1
      WHERE tm.active AND NOT EXISTS (SELECT 1 FROM treatment_location_unavailable tu WHERE tu.treatment_id=tm.treatment_id AND tu.location_id=$1) ORDER BY tm.name`, [req.auth.location_id]);
  const m = await pool.query(
    `SELECT DISTINCT ON (lower(medicine_name)) medicine_name AS name, sale_price AS rate, unit, form FROM pharmacy_stock
     WHERE active AND location_id=$1 ORDER BY lower(medicine_name), (sale_price IS NULL), updated_at DESC`, [req.auth.location_id]);
  // Products in the clinic's own price list (per jar, litre…) come first and replace a stock entry of the same name.
  const items = await herbalItems(pool), named = new Set(items.map(i => i.name.toLowerCase()));
  res.json({ treatments: t.rows, medicines: [...items, ...m.rows.filter(x => !named.has(x.name.trim().toLowerCase()))] });
});

// What this patient received since their last invoice, so it can be added to a new invoice in one step:
// medicines handed over at the pharmacy and completed therapy sessions, each with its current rate.
// What a prescription line asks the patient to take in all (dose × times a day × days), as the Dispensing page
// suggests it; null when it cannot be told (custom timing, no duration, a dose that is not a number).
const DOSES_A_DAY = { '4X': 4, '3X': 3, '2X': 2, '1X_AM': 1, NIGHT: 1 };
function courseQuantity(dose, timing, duration) {
  const perDay = DOSES_A_DAY[timing ?? ''];
  const d = /^(\d+) (day|days|month|months)$/.exec((duration ?? '').trim());
  const amount = Number((/^\s*([\d.,]+)/.exec(dose ?? '')?.[1] ?? '').replace(',', '.'));
  if (!perDay || !d || !Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * perDay * Number(d[1]) * (d[2].startsWith('month') ? 30 : 1) * 100) / 100;
}
/** What a unit counts: 'ml', 'gr', 'piece' (capsules, tablets, kom), else the word itself (drop, bottle…); '' when blank. */
function unitKind(unit) {
  const u = (unit ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (/^(ml|millilitres?|milliliters?)$/.test(u)) return 'ml';
  if (/^(g|gr|gm|grams?|grama)$/.test(u)) return 'gr';
  if (/^(kom|komada?|pcs?|pieces?|caps?|capsules?|kapsul[aeu]|tabs?|tablets?|tablet[aeu])$/.test(u)) return 'piece';
  return u.replace(/s$/, '');
}
/** What a dose is counted in ("30 ml" → ml); a bare number means pieces. */
const doseKind = dose => unitKind(/^\s*[\d.,/½]+\s*(.*)$/.exec(dose ?? '')?.[1]) || 'piece';
const invoiceUnitOf = kind => (kind === 'ml' || kind === 'gr' ? kind : 'kom');

/** One medicine line for the invoice. The selling price is per stock unit, so it is only used when the quantity is in
 *  that same unit; otherwise the line has no price and `check` says what the pharmacy sells it by. A medicine without a
 *  price of its own (a formula mixed for this patient) takes the price of its type: elixir per litre, powder per gram.
 *  A product in the clinic's own price list (Malt-CE per jar, DA India per litre) always takes that price. */
function billableMedicine(m, typePrices, items) {
  const dispensed = Number(m.dispensed ?? 0) > 0;
  const prices = m.prices ?? [];
  const given = [...new Set((m.dispensed_units ?? []).map(unitKind))];
  const kind = dispensed ? given[0] ?? '' : doseKind(m.dose);
  const price = given.length > 1 ? undefined : prices.find(p => unitKind(p.unit) === kind);
  const amount = m.earlier ? Number(m.dispensed_since) : dispensed ? Number(m.dispensed) : courseQuantity(m.dose, m.timing, m.duration);
  const own = given.length > 1 ? null : herbalItemLine(items, m.name, kind || doseKind(m.dose), amount);
  if (own) return { name: m.name, form: m.form, dose: m.dose, duration: m.duration, prescription_no: m.prescription_no, dispensed,
    unit: invoiceUnitOf(kind || doseKind(m.dose)), quantity: amount ?? 1, ...own };
  const byType = prices.length || given.length > 1 ? null : herbalTypeLine(typePrices, m.form, kind || doseKind(m.dose), amount);
  return {
    name: m.name, form: m.form, dose: m.dose, duration: m.duration, prescription_no: m.prescription_no,
    rate: byType?.rate ?? price?.rate ?? null, unit: byType?.unit ?? invoiceUnitOf(kind || doseKind(m.dose)), dispensed,
    quantity: byType?.quantity ?? amount ?? 1,
    ...(!price && prices.length ? { check: { unit: prices[0].unit, rate: prices[0].rate } } : {}),
  };
}

// GET /api/patients/:id/billable: what to put on the next invoice, from the prescriptions written since the last
// invoice. Herbal therapy: each prescribed medicine for its whole course (or what the pharmacy handed over, once
// dispensed, in the stock's unit), at the pharmacy selling price when that is per the same unit. Treatments: each prescribed treatment for the
// sessions prescribed, therapy sessions given without a prescription, and retreats at their package price.
app.get('/api/patients/:id/billable', auth, requirePerm('billing.write'), async (req, res) => {
  const last = await pool.query(`SELECT max(created_at) AS at FROM billing_accounts WHERE patient_id=$1 AND status<>'VOID'`, [req.params.id]);
  const since = last.rows[0].at ?? new Date(0);
  const rx = [req.params.id, since, req.auth.location_id];
  const meds = await pool.query(
    `SELECT pm.medicine_name AS name, pm.form, pm.dose, pm.timing, pm.duration, r.prescription_no,
            (SELECT sum(di.quantity) FROM dispensing_items di WHERE di.prescription_medicine_id=pm.row_id) AS dispensed,
            r.prescribed_at<=$2 AS earlier,
            (SELECT sum(di.quantity) FROM dispensing_items di WHERE di.prescription_medicine_id=pm.row_id AND di.created_at>$2) AS dispensed_since,
            (SELECT json_agg(DISTINCT COALESCE(s.unit,di.unit,'')) FROM dispensing_items di LEFT JOIN pharmacy_stock s ON s.stock_id=di.stock_id
              WHERE di.prescription_medicine_id=pm.row_id AND (r.prescribed_at>$2 OR di.created_at>$2)) AS dispensed_units,
            (SELECT json_agg(json_build_object('unit', s2.unit, 'rate', s2.sale_price) ORDER BY (s2.location_id=$3) DESC, s2.updated_at DESC)
               FROM pharmacy_stock s2 WHERE lower(s2.medicine_name)=lower(pm.medicine_name) AND s2.sale_price IS NOT NULL) AS prices
       FROM prescription_medicines pm JOIN prescriptions r ON r.prescription_id=pm.prescription_id
      WHERE r.patient_id=$1 AND r.status<>'CANCELLED'
        AND (r.prescribed_at>$2
             -- An earlier prescription handed over since the last invoice, when no invoice after it billed it yet.
             OR (EXISTS (SELECT 1 FROM dispensing_items di WHERE di.prescription_medicine_id=pm.row_id AND di.created_at>$2)
                 AND NOT EXISTS (SELECT 1 FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id
                                  WHERE ba.patient_id=$1 AND ba.status<>'VOID' AND ba.created_at>r.prescribed_at AND lower(bi.description)=lower(pm.medicine_name))))
      ORDER BY r.prescribed_at, pm.sort_order`, rx);
  const treatments = await pool.query(
    `SELECT pt.treatment_name AS name, pt.frequency, pt.duration, r.prescription_no, tm.category, COALESCE(tlp.rate, tm.rate) AS rate,
            (SELECT count(*) FROM treatment_sessions ts WHERE ts.prescription_treatment_id=pt.row_id AND upper(ts.status)<>'CANCELLED')::int AS booked
       FROM prescription_treatments pt JOIN prescriptions r ON r.prescription_id=pt.prescription_id
       LEFT JOIN treatment_master tm ON lower(tm.name)=lower(pt.treatment_name) AND tm.active
       LEFT JOIN treatment_location_prices tlp ON tlp.treatment_id=tm.treatment_id AND tlp.location_id=$3
      WHERE r.patient_id=$1 AND r.prescribed_at>$2 AND r.status<>'CANCELLED' ORDER BY r.prescribed_at, pt.sort_order`, rx);
  const other = await pool.query(
    `SELECT 'Therapy session' AS name, count(*) AS quantity, NULL AS category, NULL::numeric AS rate
       FROM treatment_sessions ts WHERE ts.patient_id=$1 AND ts.created_at>$2 AND upper(COALESCE(ts.status,'COMPLETED'))='COMPLETED'
        AND ts.enrolment_id IS NULL AND ts.prescription_treatment_id IS NULL HAVING count(*) > 0
     UNION ALL
     -- A retreat or programme is billed once at its price (its sessions are not billed one by one).
     SELECT e.name, 1, 'Retreat / programme', e.price FROM patient_programmes e WHERE e.patient_id=$1 AND e.created_at>$2 AND e.status<>'CANCELLED'`, rx.slice(0, 2));
  const typePrices = await herbalPrices(pool), items = await herbalItems(pool);
  res.json({
    since: last.rows[0].at,
    medicines: meds.rows.map(m => billableMedicine(m, typePrices, items)),
    sessions: [
      ...treatments.rows.map(t => ({
        name: t.name, category: t.category, rate: t.rate, prescription_no: t.prescription_no, frequency: t.frequency, duration: t.duration,
        quantity: prescribedSessions(t.frequency, t.duration) ?? (t.booked || 1),
      })),
      ...other.rows,
    ],
  });
});

// GET /api/patients/:id/visit-today?from=&to= (the browser's day): where today's visit stands, for the visit bar on
// every patient page (J-13). Counts only, each part only for staff who may read it; not audited, since opening the
// patient already was and the bar asks again after each page change.
app.get('/api/patients/:id/visit-today', auth, requirePerm('patients.view'), async (req, res) => {
  const from = new Date(String(req.query.from || '')), to = new Date(String(req.query.to || ''));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to - from > 2 * 864e5) return res.status(400).json({ error: 'Give today as from and to' });
  const id = req.params.id;
  const can = perm => req.auth.permissions.includes(perm);
  const range = [id, from.toISOString(), to.toISOString()];
  const appt = can('appointments.read') ? (await pool.query(
    `SELECT appointment_id, appointment_at, type, status, checked_in_at FROM appointments
      WHERE patient_id=$1 AND appointment_at >= $2 AND appointment_at < $3 AND status <> 'CANCELLED'
      ORDER BY (status = 'COMPLETED' OR status = 'NO_SHOW'), appointment_at LIMIT 1`, range)).rows[0] ?? null : null;
  const exam = can('clinical.read') ? (await pool.query(
    `SELECT count(*) FILTER (WHERE section = 'INITIAL_EXAM')::int AS initial, count(*)::int AS any
       FROM clinical_records WHERE patient_id=$1 AND created_at >= $2 AND created_at < $3
        AND section IN ('INITIAL_EXAM','INTEGRATED_CLINICAL_ASSESSMENT','NOTE')`, range)).rows[0] : null;
  const ever = can('clinical.read') ? (await pool.query("SELECT EXISTS (SELECT 1 FROM clinical_records WHERE patient_id=$1 AND section='INITIAL_EXAM') AS e", [id])).rows[0].e : null;
  const rx = can('prescriptions.read') ? (await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM prescription_medicines m WHERE m.prescription_id=r.prescription_id))::int AS with_meds,
            count(*) FILTER (WHERE r.status = 'DISPENSED' AND EXISTS (SELECT 1 FROM prescription_medicines m WHERE m.prescription_id=r.prescription_id))::int AS dispensed
       FROM prescriptions r WHERE r.patient_id=$1 AND r.prescribed_at >= $2 AND r.prescribed_at < $3 AND r.status <> 'CANCELLED'`, range)).rows[0] : null;
  const bill = can('billing.read') ? (await pool.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'PAID')::int AS paid
       FROM billing_accounts WHERE patient_id=$1 AND created_at >= $2 AND created_at < $3 AND status <> 'VOID'`, range)).rows[0] : null;
  const discharge = can('clinical.read') ? (await pool.query(
    'SELECT count(*)::int AS n FROM discharge_summaries WHERE patient_id=$1 AND created_at >= $2 AND created_at < $3', range)).rows[0].n : null;
  res.json({ appointment: appt, exam: exam && { ...exam, everInitial: ever }, prescriptions: rx, invoices: bill, discharges: discharge });
});

app.get('/api/patients/:id/billing', auth, requirePerm('billing.read'), async (req, res) => {
  const a = await pool.query(
    `SELECT ba.*, l.name AS location_name, (SELECT display_name FROM users WHERE user_id=ba.created_by) AS created_by_name,
            COALESCE((SELECT sum(amount) FROM receipts r WHERE r.account_id=ba.id AND r.kind='PAYMENT'),0) AS paid,
            COALESCE((SELECT sum(amount) FROM receipts r WHERE r.account_id=ba.id AND r.kind='REFUND'),0) AS refunded
       FROM billing_accounts ba JOIN locations l ON l.location_id=ba.location_id WHERE ba.patient_id=$1 ORDER BY ba.account_date DESC`, [req.params.id]);
  const items = await pool.query(`SELECT bi.* FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id WHERE ba.patient_id=$1 ORDER BY bi.created_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'billing' });
  res.json({ accounts: a.rows, items: items.rows });
});

// POST /api/patients/:id/billing (create invoice), invoice settings and fiscal references: see invoices.js.

// All invoices across patients (with totals) for Finance and Management; ?status=OPEN|PAID|VOID, ?q= invoice no., patient name or UHID.
app.get('/api/billing/invoices', auth, requirePerm('billing.read'), async (req, res) => {
  const status = ['OPEN', 'PAID', 'VOID'].includes(req.query.status) ? req.query.status : '';
  const q = String(req.query.q || '').trim().slice(0, 100);
  const [list, sum, owed] = await Promise.all([
    pool.query(
      `SELECT ba.id, ba.invoice_number, ba.account_date, ba.status, ba.total, ba.payer_type, ba.fiscal_number, ba.buyer->>'name' AS buyer_name, p.patient_id, p.name, p.uhid,
              COALESCE((SELECT sum(CASE WHEN r.kind='PAYMENT' THEN r.amount ELSE -r.amount END) FROM receipts r WHERE r.account_id=ba.id),0) AS paid_net
       FROM billing_accounts ba JOIN patients p ON p.patient_id=ba.patient_id
       WHERE ba.location_id=$4 AND ($1='' OR ba.status=$1) AND ($2='' OR ba.invoice_number ILIKE $3 OR ba.fiscal_number ILIKE $3 OR ba.buyer->>'name' ILIKE $3 OR p.name ILIKE $3 OR p.uhid ILIKE $3)
       ORDER BY ba.created_at DESC LIMIT 200`, [status, q, `%${q.replace(/[\\%_]/g, '\\$&')}%`, req.auth.location_id]),
    pool.query(
      `SELECT count(*) FILTER (WHERE status='OPEN')::int AS open_count,
              COALESCE(sum(total) FILTER (WHERE status='OPEN'),0) AS open_total,
              COALESCE(sum(total) FILTER (WHERE status<>'VOID' AND date_trunc('month',account_date)=date_trunc('month',CURRENT_DATE)),0) AS invoiced_month,
              COALESCE(sum(total) FILTER (WHERE status='PAID' AND date_trunc('month',account_date)=date_trunc('month',CURRENT_DATE)),0) AS paid_month
       FROM billing_accounts WHERE location_id=$1`, [req.auth.location_id]),
    // What is still owed on open invoices: the total less payments, plus anything refunded (as Finance > Owed).
    pool.query(
      `SELECT COALESCE(sum(ba.total - COALESCE(x.net,0)),0) AS open_owed
       FROM billing_accounts ba LEFT JOIN LATERAL (SELECT sum(CASE WHEN r.kind='PAYMENT' THEN r.amount ELSE -r.amount END) AS net FROM receipts r WHERE r.account_id=ba.id) x ON true
       WHERE ba.location_id=$1 AND ba.status='OPEN'`, [req.auth.location_id]),
  ]);
  res.json({ summary: { ...sum.rows[0], open_owed: owed.rows[0].open_owed }, invoices: list.rows });
});

app.put('/api/billing/:id', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
  const { status, method } = req.body || {};
  if (!['OPEN', 'PAID', 'VOID'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const money = await accountMoney(c, req.params.id);
  if (!money) return res.status(404).json({ error: 'Invoice not found' });
  // U-11: voiding needs a written reason (kept in the audit log), and an invoice with money still taken on it cannot be
  // voided: the payment would vanish from the totals while the cash is still in the till. Refund it first.
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (status === 'VOID' && money.account.status !== 'VOID') {
    if (reason.length < 5) return res.status(400).json({ error: 'Write the reason for voiding this invoice (at least 5 characters)' });
    if (round2(money.paid - money.refunded) > 0) return res.status(409).json({ error: `${round2(money.paid - money.refunded).toFixed(2)} € has been paid on this invoice. Refund the payment first, then void it.` });
  }
  // "Mark paid" records what is still owed as one payment, so it shows in the day's receipts.
  if (status === 'PAID' && money.balance > 0) {
    if (money.account.status === 'VOID') return res.status(409).json({ error: 'This invoice was voided' });
    await recordReceipt(c, req, money.account, { kind: 'PAYMENT', amount: money.balance, method: METHODS.includes(method) ? method : 'OTHER' });
  }
  const { rows } = await c.query('UPDATE billing_accounts SET status=$1 WHERE id=$2 RETURNING id,patient_id,invoice_number,status', [status, req.params.id]);
  await audit(req, 'UPDATE_INVOICE_STATUS', 'billing_accounts', rows[0].id, rows[0].patient_id, { status, invoice: rows[0].invoice_number, ...(status === 'VOID' && reason ? { reason } : {}) });
  res.json(rows[0]);
}));

app.get('/api/patients/:id/documents', auth, requirePerm('documents.read'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT d.id,d.patient_id,d.document_type,d.file_name,d.mime_type,d.uploaded_by,d.uploaded_at,d.title,d.report_date,u.display_name AS uploaded_by_name
     FROM documents d LEFT JOIN users u ON u.user_id=d.uploaded_by WHERE d.patient_id=$1 ORDER BY COALESCE(d.report_date, d.uploaded_at::date) DESC, d.uploaded_at DESC`, [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'documents' });
  res.json(rows);
});

app.post('/api/patients/:id/documents', auth, requirePerm('documents.write'), upload.single('file'), transactional(pool, async (req, res, c) => {
  if (!req.file) return res.status(400).json({ error: 'File required' });
  req.onRollback = () => fs.promises.unlink(req.file.path).catch(() => {});
  const mimeType = await validateUpload(req.file);
  const title = typeof req.body.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
  const reportDate = typeof req.body.reportDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.reportDate) ? req.body.reportDate : null;
  if (req.body.reportDate && !reportDate) return res.status(400).json({ error: 'Report date has the wrong format' });
  let r;
  try {
    r = await c.query(
      `INSERT INTO documents(patient_id,document_type,file_name,storage_key,mime_type,uploaded_by,title,report_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,patient_id,document_type,file_name,mime_type,uploaded_at,title,report_date`,
      [req.params.id, req.body.documentType || 'OTHER', req.file.originalname, req.file.filename, mimeType, req.auth.user_id, title || null, reportDate]
    );
  } catch (e) {
    fs.unlink(req.file.path, () => {}); // don't leave an orphan file when the record could not be saved
    throw e;
  }
  await audit(req, 'UPLOAD_DOCUMENT', 'documents', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/api/documents/:id/download', auth, requirePerm('documents.read'), async (req, res) => {
  const r = await pool.query('SELECT * FROM documents WHERE id=$1', [req.params.id]);
  if (!r.rows[0]) return res.status(404).end();
  const f = path.join(STORAGE_DIR, r.rows[0].storage_key);
  if (!fs.existsSync(f)) return res.status(404).end();
  // ?view=1: shown on screen (thumbnail / full-screen preview) rather than saved as a file; audited separately.
  const view = req.query.view === '1';
  await audit(req, view ? 'VIEW_DOCUMENT' : 'DOWNLOAD_DOCUMENT', 'documents', req.params.id, r.rows[0].patient_id);
  res.setHeader('Content-Disposition', `${view ? 'inline' : 'attachment'}; filename="${r.rows[0].file_name.replace(/[^\w. -]/g, '_')}"`);
  res.setHeader('Content-Type', r.rows[0].mime_type || 'application/octet-stream');
  res.sendFile(f);
});

app.get('/api/patients/:id/contacts', auth, requirePerm('contacts.read'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM patient_contacts WHERE patient_id=$1 ORDER BY contact_date DESC', [req.params.id]);
  await audit(req, 'VIEW_PATIENT_MODULE', 'patients', req.params.id, req.params.id, { module: 'contacts' });
  res.json(rows);
});

app.post('/api/patients/:id/contacts', auth, requirePerm('contacts.write'), transactional(pool, async (req, res, c) => {
  const b = req.body || {};
  const r = await c.query(
    `INSERT INTO patient_contacts(patient_id,contact_type,subject,notes,outcome,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.params.id, b.type || 'TELEPHONE', b.subject || null, b.notes || null, b.outcome || null, req.auth.user_id]
  );
  await audit(req, 'CREATE_CONTACT', 'patient_contacts', r.rows[0].id, req.params.id);
  res.status(201).json(r.rows[0]);
}));

app.get('/healthz', async (_req, res) => {
  try { await pool.query('SELECT 1'); await fs.promises.access(STORAGE_DIR, fs.constants.R_OK | fs.constants.W_OK); res.send('ok'); }
  catch { res.status(503).send('unavailable'); }
});

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// Central error handler: map database/body-parsing errors to client errors, never leak internals.
app.use((err, req, res, _next) => {
  const PG = { '23503': [404, 'Referenced record not found'], '23505': [409, 'That record already exists'], '23502': [400, 'A required field is missing'],
    '22P02': [400, 'A value has the wrong format'], '22007': [400, 'A date or time has the wrong format'], '22008': [400, 'A date or time has the wrong format'],
    '22003': [400, 'A number is out of range'], '23514': [400, 'A value is not allowed'], '22001': [400, 'A value is too long'],
    AY409: [409, 'This patient record was merged into another record: open the kept record instead'] };
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `File is larger than ${MAX_UPLOAD_MB} MB` });
  if (err.name === 'MulterError') return res.status(400).json({ error: 'Upload failed' });
  if (PG[err.code]) return res.status(PG[err.code][0]).json({ error: PG[err.code][1] });
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) {
    console.error(`${req.method} ${req.originalUrl.split('?')[0]} [${req.requestId ?? '-'}]:`, err);
    logError(pool, { req, message: err.message, detail: err.stack });
  }
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.type === 'entity.parse.failed' ? 'Malformed JSON' : err.message });
});

const server = app.listen(PORT, () => console.log(`AYUSH EPR API listening on port ${PORT}${IS_PROD ? '' : ' (development mode)'}`));

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal} received: shutting down`);
  server.close();
  setTimeout(() => process.exit(1), 10e3).unref();
  await closeDatabase();
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', err => {
  console.error('Unhandled rejection:', err);
  logError(pool, { message: `Unhandled rejection: ${err?.message ?? err}`, detail: err?.stack });
});
