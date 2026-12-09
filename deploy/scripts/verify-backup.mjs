#!/usr/bin/env node
// Verifies an encrypted backup (.ayushbak) WITHOUT touching the running installation.
//
//   node deploy/scripts/verify-backup.mjs /backups/ayush_….ayushbak /secure/offline-backup.key [--restore-test] [--status-file F]
//
// Always: authenticates and decrypts the bundle, checks every file against the manifest checksums, checks the database
// dump is a PostgreSQL custom-format archive, lists the documents archive and the migrations it contains.
// --restore-test (needs Docker): restores the dump into a throwaway postgres:16 container, counts patients, records,
// invoices and documents, checks every recorded migration is in the bundle and every document file is in the archive,
// then removes the container. Nothing is written to the live database or document storage.
// --status-file F: writes the result as JSON (for a monitor), e.g. next to the backups.
// Exit code 0 = verified, 1 = failed. Schedule it after each backup and alert on a nonzero exit code.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { crypt } from './backup-crypto.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const [backup, key] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--status-file');
if (!backup || !key) {
  console.error('Usage: node verify-backup.mjs BACKUP.ayushbak KEYFILE [--restore-test] [--status-file FILE]');
  process.exit(1);
}

const checks = [];
const ok = (name, detail = '') => { checks.push({ name, ok: true, detail }); console.log(`  ok    ${name}${detail ? ` — ${detail}` : ''}`); };
const fail = (name, detail) => { checks.push({ name, ok: false, detail }); console.log(`  FAIL  ${name} — ${detail}`); };
const run = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const sha256 = file => new Promise((resolve, reject) => {
  const h = createHash('sha256');
  createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});

const stage = mkdtempSync(path.join(tmpdir(), 'ayush-verify-'));
const started = new Date();
let container = null;
console.log(`Verifying ${path.basename(backup)}`);
try {
  const info = statSync(backup);
  ok('Backup file readable', `${(info.size / 1048576).toFixed(1)} MB, written ${info.mtime.toISOString()}`);

  // 1. Authenticated decryption (AES-256-GCM: a wrong key or any changed byte fails here).
  const bundle = path.join(stage, 'bundle.tar');
  try { await crypt('decrypt', backup, bundle, key); ok('Decrypted and authenticated'); }
  catch (e) { fail('Decrypted and authenticated', e.message); throw new Error('stop'); }

  const x = run('tar', ['-xf', 'bundle.tar'], { cwd: stage });
  if (x.status !== 0) { fail('Bundle unpacked', x.stderr.trim() || 'tar failed'); throw new Error('stop'); }
  rmSync(bundle);
  ok('Bundle unpacked');

  // 2. Manifest checksums.
  const manifest = JSON.parse(readFileSync(path.join(stage, 'manifest.json'), 'utf8'));
  if (manifest.format !== 1) fail('Manifest format', `unknown format ${manifest.format}`);
  for (const [file, expected] of Object.entries(manifest.files ?? {})) {
    const p = path.join(stage, file);
    if (!existsSync(p)) { fail(`Checksum ${file}`, 'missing from the bundle'); continue; }
    (await sha256(p)) === expected ? ok(`Checksum ${file}`) : fail(`Checksum ${file}`, 'does not match the manifest');
  }
  ok('Backup taken', manifest.createdAt ?? 'unknown time');

  // 3. Contents look right.
  const dump = path.join(stage, 'database.dump');
  const head = existsSync(dump) ? readFileSync(dump).subarray(0, 5).toString('latin1') : '';
  head === 'PGDMP' ? ok('Database dump format', `PostgreSQL custom archive, ${(statSync(dump).size / 1048576).toFixed(1)} MB`) : fail('Database dump format', 'not a pg_dump custom-format file');
  const list = run('tar', ['-tf', 'documents.tar'], { cwd: stage });
  const docFiles = list.status === 0 ? list.stdout.split(/\r?\n/).map(f => f.replace(/^\.\//, '')).filter(f => f && !f.endsWith('/')) : null;
  docFiles ? ok('Documents archive readable', `${docFiles.length} files`) : fail('Documents archive readable', list.stderr.trim() || 'tar failed');
  const migDir = path.join(stage, 'migrations');
  const migrations = existsSync(migDir) ? readdirSync(migDir).filter(f => f.endsWith('.sql')).sort() : [];
  migrations.length ? ok('Migrations included', `${migrations.length}, latest ${migrations.at(-1)}`) : fail('Migrations included', 'none in the bundle');
  const env = existsSync(path.join(stage, 'environment.env')) ? readFileSync(path.join(stage, 'environment.env'), 'utf8') : '';
  /^PASSWORD_SALT=.{16,}/m.test(env) ? ok('Environment included', 'PASSWORD_SALT present') : fail('Environment included', 'PASSWORD_SALT missing: logins could not be restored');

  // 4. Optional: a real restore into a throwaway database.
  if (flag('--restore-test')) {
    if (run('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) { fail('Restore test', 'Docker is not available'); throw new Error('stop'); }
    container = `ayush-verify-${randomBytes(4).toString('hex')}`;
    const up = run('docker', ['run', '-d', '--rm', '--name', container, '-e', 'POSTGRES_PASSWORD=verify-only', '-e', 'POSTGRES_DB=verify', '--network', 'none', 'postgres:16']);
    if (up.status !== 0) { fail('Restore test', up.stderr.trim()); throw new Error('stop'); }
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready = run('docker', ['exec', container, 'pg_isready', '-U', 'postgres', '-d', 'verify']).status === 0;
      if (!ready) await new Promise(r => setTimeout(r, 1000));
    }
    if (!ready) { fail('Restore test', 'throwaway database did not start'); throw new Error('stop'); }
    const restore = run('docker', ['exec', '-i', container, 'pg_restore', '-U', 'postgres', '-d', 'verify', '--no-owner', '--exit-on-error', '--single-transaction'], { input: readFileSync(dump) });
    if (restore.status !== 0) { fail('Database restores', restore.stderr.trim().split('\n').slice(-3).join(' ')); throw new Error('stop'); }
    ok('Database restores', 'into a throwaway postgres:16 container');
    const sql = q => {
      const r = run('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', 'verify', '-At', '-F', '\t', '-c', q]);
      if (r.status !== 0) throw new Error(r.stderr.trim());
      return r.stdout.trim();
    };
    const count = t => { try { return Number(sql(`SELECT count(*) FROM ${t}`)); } catch { return null; } };
    const counts = Object.fromEntries(['patients', 'clinical_records', 'prescriptions', 'billing_accounts', 'documents', 'users', 'audit_log'].map(t => [t, count(t)]));
    counts.patients != null && counts.users > 0 ? ok('Restored data', Object.entries(counts).map(([k, v]) => `${k} ${v ?? '—'}`).join(', ')) : fail('Restored data', 'core tables are missing or there are no users');
    const applied = sql('SELECT name FROM schema_migrations ORDER BY name').split('\n').filter(Boolean);
    const missing = applied.filter(m => !migrations.includes(m));
    missing.length ? fail('Migrations match', `recorded but not in the bundle: ${missing.join(', ')}`) : ok('Migrations match', `${applied.length} recorded`);
    if (docFiles) {
      const keys = sql('SELECT storage_key FROM documents').split('\n').filter(Boolean);
      const have = new Set(docFiles.map(f => path.posix.basename(f)));
      const lost = keys.filter(k => !have.has(path.posix.basename(k)));
      lost.length ? fail('Document files present', `${lost.length} of ${keys.length} documents have no file in the archive`) : ok('Document files present', `${keys.length} documents`);
    }
  }
} catch (e) {
  if (e.message !== 'stop') fail('Verification', e.message);
} finally {
  if (container) run('docker', ['rm', '-f', container]);
  rmSync(stage, { recursive: true, force: true });
}

const passed = checks.length > 0 && checks.every(c => c.ok);
const result = { backup: path.resolve(backup), verifiedAt: started.toISOString(), restoreTest: flag('--restore-test'), passed, checks };
const statusFile = opt('--status-file');
if (statusFile) writeFileSync(statusFile, JSON.stringify(result, null, 2));
console.log(passed ? 'VERIFIED: the backup can be decrypted and its contents are complete.' : 'BACKUP VERIFICATION FAILED. Do not rely on this backup; investigate now.');
if (passed && !flag('--restore-test')) console.log('Run with --restore-test (Docker) regularly to prove the database actually restores.');
process.exitCode = passed ? 0 : 1;
