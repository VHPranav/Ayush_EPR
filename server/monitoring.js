// Monitoring: a request id on every API response, one JSON log line per slow or failed request, an error log in the
// database (API failures and errors reported by staff browsers) and the System health summary for administrators.
import { spawn } from 'node:child_process';
import { createCipheriv, createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { requirePerm } from './permissions.js';

const SLOW_MS = Number(process.env.SLOW_REQUEST_MS) || 3000;
const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
// Patient identifiers can appear in URLs (UHIDs, search text): keep the path, drop the query string.
const cleanPath = url => cut(String(url || '').split('?')[0], 300);

export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  req.requestId = randomUUID();
  res.set('X-Request-Id', req.requestId);
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (res.statusCode >= 500 || ms >= SLOW_MS) {
      console.log(JSON.stringify({ level: res.statusCode >= 500 ? 'error' : 'warn', time: new Date().toISOString(), requestId: req.requestId,
        method: req.method, path: cleanPath(req.originalUrl), status: res.statusCode, ms: Math.round(ms), user: req.auth?.user_id ?? null }));
    }
  });
  next();
}

let lastPrune = 0;
/** Writes one row to system_errors; never throws (monitoring must not break the request). */
export async function logError(pool, { source = 'API', req, message, detail }) {
  try {
    await pool.query('INSERT INTO system_errors(source,method,path,message,detail,request_id,user_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [source, cut(req?.method, 10), req ? cleanPath(req.originalUrl) : null, cut(message || 'Unknown error', 1000), cut(detail, 4000), req?.requestId ?? null, req?.auth?.user_id ?? null]);
    if (Date.now() - lastPrune > 864e5) {
      lastPrune = Date.now();
      await pool.query("DELETE FROM system_errors WHERE occurred_at < now() - interval '90 days'");
    }
  } catch (e) {
    console.error('Could not write to the error log:', e.message);
  }
}

// ── Backup download ────────────────────────────────────────────────────────────────────────────────────────
// The same bundle as deploy/scripts/backup.sh (database.dump, documents.tar, environment.env, schema.sql, migrations,
// manifest.json), encrypted with a passphrase the administrator types: AYUSHBK2 = magic(8) + scrypt salt(16) + iv(12),
// AES-256-GCM ciphertext, tag(16). deploy/scripts/backup-crypto.mjs, verify-backup.mjs and restore-encrypted.sh read it
// with a file holding the passphrase. Used where backup.sh cannot run (Render). The passphrase is never stored.
const BACKUP_MAGIC = Buffer.from('AYUSHBK2');
const KDF = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function encryptWithPassphrase(input, output, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(String(passphrase).normalize('NFC'), salt, 32, KDF);
  try {
    const header = Buffer.concat([BACKUP_MAGIC, salt]);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(header);
    fs.writeFileSync(output, Buffer.concat([header, iv]), { mode: 0o600, flag: 'wx' });
    await pipeline(fs.createReadStream(input), cipher, fs.createWriteStream(output, { flags: 'a', mode: 0o600 }));
    fs.appendFileSync(output, cipher.getAuthTag());
  } finally { key.fill(0); }
}

/** Runs a program; rejects with its last error lines. Arguments are passed as a list (no shell). */
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], ...opts });
  let err = '';
  p.stderr.on('data', d => { err = (err + d).slice(-2000); });
  p.on('error', e => reject(new Error(e.code === 'ENOENT' ? `${cmd} is not installed on the server` : e.message)));
  p.on('close', code => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-2).join(' ') || `${cmd} failed (${code})`))));
});
const sha256 = file => new Promise((resolve, reject) => {
  const h = createHash('sha256');
  fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});

/** Builds the encrypted backup in a new temporary folder; returns { dir, file, bytes, documents }. The caller removes dir. */
export async function buildBackup({ databaseUrl, storageDir, passphrase }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayush-backup-'));
  try {
    const stage = path.join(dir, 'stage');
    fs.mkdirSync(stage);
    // pg_dump takes one consistent snapshot of the database. PGCONNECT_TIMEOUT stops a hang on a wrong address.
    await run(process.env.PG_DUMP || 'pg_dump', ['-Fc', '-f', path.join(stage, 'database.dump'), '-d', databaseUrl], { env: { ...process.env, PGCONNECT_TIMEOUT: '15' } });
    fs.mkdirSync(storageDir, { recursive: true });
    // Archive names are relative to cwd: GNU tar reads "C:\…" as a remote host.
    await run('tar', ['-cf', 'documents.tar', '-C', storageDir, '.'], { cwd: stage });
    // Only the password salt: without it no one could sign in after a restore. Other secrets stay on the server.
    fs.writeFileSync(path.join(stage, 'environment.env'), `PASSWORD_SALT=${process.env.PASSWORD_SALT || ''}\n`, { mode: 0o600 });
    fs.copyFileSync(path.join(HERE, '..', 'schema.sql'), path.join(stage, 'schema.sql'));
    fs.cpSync(path.join(HERE, 'migrations'), path.join(stage, 'migrations'), { recursive: true });
    const files = ['database.dump', 'documents.tar', 'environment.env', 'schema.sql'];
    const sums = Object.fromEntries(await Promise.all(files.map(async f => [f, await sha256(path.join(stage, f))])));
    // The pg_dump version decides which pg_restore can read the dump (the same major version or newer).
    const pgDump = await new Promise(resolve => {
      const p = spawn(process.env.PG_DUMP || 'pg_dump', ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
      let out = ''; p.stdout.on('data', d => { out += d; }); p.on('error', () => resolve(null)); p.on('close', () => resolve(out.trim() || null));
    });
    fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify({ format: 1, createdAt: new Date().toISOString(), source: 'EPR download', pgDump, files: sums }, null, 2));
    const bundle = path.join(dir, 'bundle.tar');
    await run('tar', ['-cf', 'bundle.tar', '-C', stage, ...files, 'migrations', 'manifest.json'], { cwd: dir });
    fs.rmSync(stage, { recursive: true, force: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const file = path.join(dir, `ayush_${stamp}.ayushbak`);
    await encryptWithPassphrase(bundle, file, passphrase);
    fs.rmSync(bundle, { force: true });
    return { dir, file, bytes: fs.statSync(file).size, documents: dirStats(storageDir)?.files ?? 0 };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

function dirStats(dir) {
  let files = 0, bytes = 0;
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) { files++; bytes += fs.statSync(p).size; }
    }
  };
  try { walk(dir); return { files, bytes }; } catch { return null; }
}

function latestBackup(dir) {
  if (!dir) return null;
  try {
    const list = fs.readdirSync(dir).filter(f => f.endsWith('.ayushbak')).map(f => ({ name: f, ...fs.statSync(path.join(dir, f)) }));
    if (!list.length) return { configured: true, latest: null };
    const newest = list.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    return { configured: true, latest: newest.mtime.toISOString(), name: newest.name, bytes: newest.size, count: list.length };
  } catch {
    return { configured: true, latest: null, unreadable: true };
  }
}

// ── Backup log and policy ─────────────────────────────────────────────────────────────────────────────────
export const BACKUP_KINDS = { DOWNLOAD: 'Downloaded from System health', RENDER_BACKUP: 'Render database backup checked',
  MANUAL_EXPORT: 'Manual database export', SERVER_BACKUP: 'Server backup (backup.sh)', RESTORE_DRILL: 'Restore drill' };
const DEFAULT_BACKUP_DAYS = 7;
/** { maxAgeDays }: a backup older than this shows amber on System health and the Dashboard (1–90 days, default 7). */
export async function backupPolicy(db) {
  const v = (await db.query(`SELECT value FROM app_settings WHERE key='backup_policy'`)).rows[0]?.value;
  const days = Number(v?.maxAgeDays);
  return { maxAgeDays: Number.isInteger(days) && days >= 1 && days <= 90 ? days : DEFAULT_BACKUP_DAYS };
}
/** The newest backup in the log (restore drills are not backups), with the policy. */
async function latestLoggedBackup(db) {
  const [row, policy, drill] = await Promise.all([
    db.query(`SELECT b.kind, b.taken_at, b.file_name, b.bytes, b.stored_where, u.display_name AS by_name, count(*) OVER () AS count
                FROM backup_log b LEFT JOIN users u ON u.user_id=b.recorded_by WHERE b.kind <> 'RESTORE_DRILL' ORDER BY b.taken_at DESC LIMIT 1`).then(r => r.rows[0]),
    backupPolicy(db),
    db.query(`SELECT max(taken_at) AS at FROM backup_log WHERE kind='RESTORE_DRILL'`).then(r => r.rows[0]?.at ?? null),
  ]);
  return { configured: true, source: 'log', latest: row?.taken_at?.toISOString?.() ?? null, kind: row?.kind ?? null, by: row?.by_name ?? null,
    storedWhere: row?.stored_where ?? null, name: row?.file_name ?? undefined, bytes: row?.bytes != null ? Number(row.bytes) : undefined,
    count: row ? Number(row.count) : 0, maxAgeHours: policy.maxAgeDays * 24, maxAgeDays: policy.maxAgeDays, lastDrill: drill ? new Date(drill).toISOString() : null };
}

export function registerMonitoring({ app, pool, auth, storageDir, audit }) {
  // GET: the backup log, newest first (last 100). POST: record a backup made outside the EPR, or a restore drill.
  app.get('/api/system/backups', auth, requirePerm('users.manage'), async (_req, res) => {
    const { rows } = await pool.query(`SELECT b.log_id, b.kind, b.taken_at, b.file_name, b.bytes, b.stored_where, b.verified, b.note, b.created_at, u.display_name AS recorded_by
      FROM backup_log b LEFT JOIN users u ON u.user_id=b.recorded_by ORDER BY b.taken_at DESC LIMIT 100`);
    res.json({ entries: rows.map(r => ({ ...r, bytes: r.bytes != null ? Number(r.bytes) : null })), kinds: BACKUP_KINDS, policy: await backupPolicy(pool) });
  });
  app.post('/api/system/backups', auth, requirePerm('users.manage'), async (req, res) => {
    const b = req.body || {};
    if (!['RENDER_BACKUP', 'MANUAL_EXPORT', 'SERVER_BACKUP', 'RESTORE_DRILL'].includes(b.kind)) return res.status(400).json({ error: 'Choose what was done: Render backup checked, manual export, server backup or restore drill' });
    const at = new Date(b.takenAt);
    if (!b.takenAt || Number.isNaN(at.getTime())) return res.status(400).json({ error: 'Give the date and time it was done' });
    if (at.getTime() > Date.now() + 5 * 60e3) return res.status(400).json({ error: 'The date cannot be in the future' });
    if (at.getTime() < Date.now() - 366 * 864e5) return res.status(400).json({ error: 'The date is more than a year ago' });
    const where = typeof b.storedWhere === 'string' ? b.storedWhere.trim() : '';
    if (!where) return res.status(400).json({ error: b.kind === 'RESTORE_DRILL' ? 'Say where the backup was restored (the test machine or database)' : 'Say where the backup is kept' });
    if (where.length > 300) return res.status(400).json({ error: 'Where: up to 300 characters' });
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 2000) : '';
    if (b.verified != null && typeof b.verified !== 'boolean') return res.status(400).json({ error: 'verified must be true or false' });
    const { rows } = await pool.query(`INSERT INTO backup_log(kind,taken_at,recorded_by,stored_where,verified,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [b.kind, at.toISOString(), req.auth.user_id, where, b.verified ?? null, note || null]);
    await audit?.(pool, { action: 'RECORD_BACKUP', tableName: 'backup_log', recordId: rows[0].log_id, req, userId: req.auth.user_id, sessionId: req.auth.session_id,
      details: { kind: b.kind, takenAt: rows[0].taken_at } });
    res.status(201).json(rows[0]);
  });
  // PUT { maxAgeDays }: how old the last backup may be before it is shown as overdue.
  app.put('/api/system/backup-policy', auth, requirePerm('users.manage'), async (req, res) => {
    const days = req.body?.maxAgeDays;
    if (!Number.isInteger(days) || days < 1 || days > 90) return res.status(400).json({ error: 'Days: a whole number from 1 to 90' });
    await pool.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('backup_policy',$1,$2,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify({ maxAgeDays: days }), req.auth.user_id]);
    await audit?.(pool, { action: 'UPDATE_BACKUP_POLICY', tableName: 'app_settings', recordId: 'backup_policy', req, userId: req.auth.user_id, sessionId: req.auth.session_id, details: { maxAgeDays: days } });
    res.json(await backupPolicy(pool));
  });

  // One backup at a time: each holds a full copy of the database and documents in the temporary folder.
  let backupRunning = false;
  app.post('/api/system/backup', auth, requirePerm('users.manage'), async (req, res) => {
    if (!req.auth.roles?.includes('SUPER_ADMIN')) return res.status(403).json({ error: 'Only a Super Administrator can download a backup' });
    const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : '';
    if (passphrase.length < 12) return res.status(400).json({ error: 'Use a passphrase of at least 12 characters' });
    if (passphrase.length > 200) return res.status(400).json({ error: 'The passphrase is too long (200 characters at most)' });
    if (!process.env.DATABASE_URL) return res.status(500).json({ error: 'DATABASE_URL is not set on the server, so a backup cannot be made here' });
    if (backupRunning) return res.status(409).json({ error: 'A backup is already being made; try again in a minute' });
    backupRunning = true;
    let built = null;
    try {
      built = await buildBackup({ databaseUrl: process.env.DATABASE_URL, storageDir, passphrase });
      await pool.query(`INSERT INTO backup_log(kind,taken_at,recorded_by,file_name,bytes,stored_where) VALUES('DOWNLOAD',now(),$1,$2,$3,'Downloaded to the user''s computer')`,
        [req.auth.user_id, path.basename(built.file), built.bytes]);
      await audit?.(pool, { action: 'BACKUP_DOWNLOAD', tableName: 'system', req, userId: req.auth.user_id, sessionId: req.auth.session_id,
        details: { file: path.basename(built.file), bytes: built.bytes, documents: built.documents } });
      res.set('X-Backup-File', path.basename(built.file));
      res.download(built.file, path.basename(built.file), () => fs.rmSync(built.dir, { recursive: true, force: true }));
    } catch (e) {
      if (built) fs.rmSync(built.dir, { recursive: true, force: true });
      await logError(pool, { req, message: 'Backup download failed', detail: e.message });
      if (!res.headersSent) res.status(500).json({ error: `The backup could not be made: ${e.message}` });
    } finally { backupRunning = false; }
  });

  // Browser errors from signed-in staff (window errors, failed renders). At most 30 a minute per session.
  const recent = new Map();
  app.post('/api/client-errors', auth, async (req, res) => {
    const key = req.auth.session_id, now = Date.now();
    const hits = (recent.get(key) ?? []).filter(t => now - t < 60e3);
    if (hits.length >= 30) return res.status(204).end();
    hits.push(now); recent.set(key, hits);
    if (recent.size > 5000) recent.clear();
    const b = req.body || {};
    await logError(pool, { source: 'WEB', req: { method: 'PAGE', originalUrl: cut(b.page, 300), requestId: null, auth: req.auth },
      message: cut(b.message, 1000) || 'Browser error', detail: cut(b.stack, 4000) });
    res.status(204).end();
  });

  app.get('/api/system/health', auth, requirePerm('users.manage'), async (_req, res) => {
    const one = async (sql, params) => (await pool.query(sql, params).catch(() => ({ rows: [{}] }))).rows[0];
    const [db, migrations, errors, sessions, outbox, recentErrors] = await Promise.all([
      one(`SELECT current_setting('server_version') AS version, pg_database_size(current_database())::bigint AS bytes`),
      one(`SELECT count(*)::int AS count, max(name) AS latest, max(applied_at) AS applied_at FROM schema_migrations`),
      one(`SELECT count(*) FILTER (WHERE occurred_at > now() - interval '24 hours')::int AS day, count(*) FILTER (WHERE occurred_at > now() - interval '7 days')::int AS week,
                  count(*) FILTER (WHERE occurred_at > now() - interval '24 hours' AND source='WEB')::int AS web_day FROM system_errors`),
      one(`SELECT count(*)::int AS active FROM sessions WHERE logout_at IS NULL AND expires_at > now()`),
      one(`SELECT count(*) FILTER (WHERE delivered_at IS NULL AND attempts < 8)::int AS pending, count(*) FILTER (WHERE delivered_at IS NULL AND attempts >= 8)::int AS dead FROM integration_outbox`),
      pool.query(`SELECT e.error_id, e.occurred_at, e.source, e.method, e.path, e.message, e.detail, e.request_id, u.display_name AS user_name
                    FROM system_errors e LEFT JOIN users u ON u.user_id=e.user_id ORDER BY e.occurred_at DESC LIMIT 50`).then(r => r.rows),
    ]);
    const mem = process.memoryUsage();
    res.json({
      checkedAt: new Date().toISOString(),
      api: { uptimeSeconds: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(mem.rss / 1048576), env: process.env.NODE_ENV || 'development' },
      database: { version: db.version ?? null, bytes: db.bytes != null ? Number(db.bytes) : null },
      migrations,
      storage: dirStats(storageDir),
      // A backup folder on this server (own server, BACKUP_DIR) is checked directly; otherwise the backup log is used.
      backups: process.env.BACKUP_DIR ? { ...latestBackup(process.env.BACKUP_DIR), source: 'files', maxAgeHours: 26 } : await latestLoggedBackup(pool).catch(() => null),
      sessions,
      outbox,
      errors: { ...errors, recent: recentErrors },
    });
  });
}
