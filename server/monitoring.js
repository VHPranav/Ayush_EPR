// Monitoring: a request id on every API response, one JSON log line per slow or failed request, an error log in the
// database (API failures and errors reported by staff browsers) and the System health summary for administrators.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

export function registerMonitoring({ app, pool, auth, storageDir }) {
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
      backups: latestBackup(process.env.BACKUP_DIR),
      sessions,
      outbox,
      errors: { ...errors, recent: recentErrors },
    });
  });
}
