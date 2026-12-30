import { verifyWaflo } from './waflo-checks.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, cp, writeFile, appendFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { runMigrations } from './migrations.js';

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('API integrity on an isolated PostgreSQL database', { timeout: 120000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ayush-regression-'));
  const dbPort = await freePort(), apiPort = await freePort();
  const database = new EmbeddedPostgres({ databaseDir: path.join(dir, 'pg'), port: dbPort,
    user: 'regression', password: 'isolated-test-password', persistent: true, onLog() {}, onError() {},
    // UTF-8 like production; the Windows default (WIN1252) rejects names such as "Šćepanović".
    initdbFlags: ['--encoding=UTF8', '--locale=C'] });
  let child, pool, logs = '';
  try {
    await database.initialise();
    await database.start();
    await database.createDatabase('regression');
    const databaseUrl = `postgresql://regression:isolated-test-password@127.0.0.1:${dbPort}/regression`;
    pool = new pg.Pool({ connectionString: databaseUrl });
    child = spawn(process.execPath, ['server.js'], { cwd: import.meta.dirname,
      env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: databaseUrl, PORT: String(apiPort),
        PASSWORD_SALT: 'isolated-regression-salt-32-characters', ADMIN_USERNAME: 'regression',
        ADMIN_PASSWORD: 'Regression-Only-Password!', INTEGRATION_ENCRYPTION_KEY: randomBytes(32).toString('base64'), STORAGE_DIR: path.join(dir, 'documents') },
      stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', b => { logs += b; });
    child.stderr.on('data', b => { logs += b; });
    const base = `http://127.0.0.1:${apiPort}`;
    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) throw new Error(logs);
      try { ready = (await fetch(base + '/api/health')).ok; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, logs);
    let token;
    async function call(method, route, body) {
      const response = await fetch(base + route, { method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    }
    const login = await call('POST', '/api/auth/login', { username: 'regression', password: 'Regression-Only-Password!' });
    assert.equal(login.status, 200);
    token = login.body.token;
    const a = (await call('POST', '/api/patients', { name: 'Patient A' })).body.patient_id;
    const b = (await call('POST', '/api/patients', { name: 'Patient B' })).body.patient_id;
    assert.ok(a && b);
    await t.test('registration refuses a date of birth that is not a real past day, and a malformed email (T-10)', async () => {
      for (const [dob, message] of [['2026-02-31', /does not exist/], ['1899-12-31', /1900 or later/], ['2999-01-01', /future/], ['12.03.1985', /like 1985-03-12/]]) {
        const r = await call('POST', '/api/patients', { name: 'Test Dob Check', dob });
        assert.equal(r.status, 400, dob);
        assert.match(r.body.error, message);
      }
      const badEmail = await call('POST', '/api/patients', { name: 'Test Dob Check', email: 'bad@' });
      assert.equal(badEmail.status, 400);
      assert.match(badEmail.body.error, /Email/);
      const ok = await call('POST', '/api/patients', { name: 'Test Dob Check', dob: '1985-03-12', email: 'test@example.com' });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      // Older records (from before the checks, or imported) are listed for System health, unchanged.
      const old = (await pool.query(`INSERT INTO patients(name, phone) VALUES('TestOneWord', '+382 123480y29') RETURNING patient_id`)).rows[0].patient_id;
      const quality = await call('GET', '/api/patients/data-quality');
      assert.equal(quality.status, 200);
      const row = quality.body.patients.find(p => p.patient_id === old);
      assert.ok(row, 'listed');
      assert.ok(row.problems.some(x => /^Phone/.test(x)) && row.problems.includes('No surname (one-word name)'), JSON.stringify(row));
      assert.ok(!quality.body.patients.some(p => p.patient_id === ok.body.patient_id), 'a complete record is not listed');
      assert.equal((await pool.query('SELECT phone FROM patients WHERE patient_id=$1', [old])).rows[0].phone, '+382 123480y29');
    });
    await t.test("Waflo events and billing",()=>verifyWaflo({pool,base,call,patient:b}));
    await t.test('Waflo webhook settings accept an existing secret and keep it private', async () => {
      const settings = '/api/settings/integration';
      const webhookUrl = 'https://app.getwaflo.com/webhooks/erp/test';
      const payload = { webhook_url: webhookUrl, enabled: true, default_country_code: '91' };
      const importedSecret = 'test-only-waflo-webhook-secret';
      assert.equal((await call('PUT', settings, { ...payload, webhook_secret: 'invalid' })).status, 422);
      // Keep delivery disabled so this test never sends the queued fixtures to a live site.
      const saved = await call('PUT', settings, { ...payload, enabled: false, webhook_secret: importedSecret });
      assert.equal(saved.status, 200);
      assert.deepEqual(saved.body, { saved: true });
      const configuration = (await call('GET', settings)).body;
      assert.equal(configuration.webhook_url, webhookUrl);
      assert.equal(configuration.has_secret, true);
      assert.ok(!JSON.stringify(configuration).includes(importedSecret));
      assert.equal((await call('PUT', settings, { ...payload, enabled: false })).status, 200);
      assert.equal((await call('GET', settings)).body.has_secret, true);
    });
    await t.test('Waflo polling pages, commit order, webhook parity and expiry', async () => {
      const settings = '/api/settings/integration';
      const key = (await call('POST', settings + '/keys', { scopes: ['integration.read'] })).body.key;
      async function poll(query = '') {
        const response = await fetch(base + '/api/integration/v1/events' + query, { headers: { 'X-API-Key': key } });
        return { status: response.status, body: await response.json() };
      }
      const {rows: outbox} = await pool.query('SELECT seq, created_at, payload FROM integration_outbox ORDER BY seq');
      assert.ok(outbox.length >= 3);
      let after = null;
      for (const [index, row] of outbox.entries()) {
        const result = await poll('?limit=1' + (after === null ? '' : '&after=' + after));
        assert.equal(result.status, 200);
        const { items, next_cursor, has_more } = result.body;
        assert.deepEqual(Object.keys(result.body).sort(), ['has_more', 'items', 'next_cursor']);
        assert.equal(items.length, 1);
        assert.deepEqual(Object.keys(items[0]).sort(), ['event', 'occurred_at', 'seq']);
        assert.equal(items[0].seq, Number(row.seq));
        assert.ok(Number.isSafeInteger(items[0].seq) && items[0].seq > Number(after));
        assert.match(items[0].occurred_at, /(?:Z|[+-]\d{2}:\d{2})$/);
        assert.equal(Date.parse(items[0].occurred_at), +row.created_at);
        assert.deepEqual(items[0].event, row.payload);
        assert.equal(next_cursor, row.seq);
        assert.equal(has_more, index < outbox.length - 1);
        after = next_cursor;
      }
      const empty = { status: 200, body: { items: [], next_cursor: null, has_more: false } };
      assert.deepEqual(await poll('?after=' + after), empty);
      assert.deepEqual(await poll('?since=ignored'), await poll());
      for (const value of ['0', '101', '1.5', '1e1', '1&limit=2', '']) {
        assert.deepEqual(await poll('?limit=' + value), { status: 422, body: { error: 'invalid_limit' } });
      }
      for (const value of ['-1', '1.5', 'bogus', '1&after=2', '9'.repeat(65), '']) {
        assert.deepEqual(await poll('?after=' + value), { status: 422, body: { error: 'invalid_cursor' } });
      }

      const slow = await pool.connect();
      try {
        await slow.query('BEGIN');
        const insert = "SELECT integration_event('doctor_schedule_changed', jsonb_build_object('doctor_id', $1::text))";
        await slow.query(insert, ['commits-second']);
        await pool.query(insert, ['commits-first']);
        const first = (await poll('?after=' + after)).body;
        assert.deepEqual(first.items.map(item => item.event.doctor_id), ['commits-first']);
        await slow.query('COMMIT');
        const second = (await poll('?after=' + first.next_cursor)).body;
        assert.deepEqual(second.items.map(item => item.event.doctor_id), ['commits-second']);
        assert.ok(second.items[0].seq > first.items[0].seq);
        assert.ok(Date.parse(second.items[0].occurred_at) <= Date.parse(first.items[0].occurred_at));
      } finally {
        await slow.query('ROLLBACK');
        slow.release();
      }

      let receive;
      const delivered = new Promise(resolve => { receive = resolve; });
      const webhook = createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        res.writeHead(204).end();
        receive(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      });
      await new Promise(resolve => webhook.listen(0, '127.0.0.1', resolve));
      try {
        assert.equal((await call('POST', settings + '/secret', {})).status, 200);
        // Use a local HTTP receiver in the fixture. The settings endpoint still requires HTTPS.
        await pool.query('UPDATE integration_settings SET enabled=true, webhook_url=$1', [
          'http://127.0.0.1:' + webhook.address().port,
        ]);
        const timeout = AbortSignal.timeout(5000);
        const payload = await Promise.race([delivered, new Promise((_, reject) => {
          timeout.addEventListener('abort', () => reject(new Error('Webhook did not arrive')), { once: true });
        })]);
        const { body } = await poll();
        assert.deepEqual(payload, body.items.find(item => item.event.event_id === payload.event_id).event);
      } finally {
        await pool.query('UPDATE integration_settings SET enabled=false, webhook_url=NULL');
        await new Promise(resolve => webhook.close(resolve));
      }

      const expiredThrough = outbox[1].seq;
      await pool.query("UPDATE integration_outbox SET published_at = now() - interval '31 days' WHERE seq <= $1", [expiredThrough]);
      assert.deepEqual(await poll('?after=' + outbox[0].seq), { status: 410, body: { error: 'cursor_expired' } });
      assert.deepEqual(await poll('?after=' + expiredThrough), await poll());
      assert.ok((await poll()).body.items.every(item => item.seq > Number(expiredThrough)));
    });
    await t.test('doctor availability keeps multiple periods and saves optional time off details', async t => {
      const addedRole = await pool.query(`INSERT INTO user_roles(user_id,role_id)
        SELECT u.user_id,r.role_id FROM users u CROSS JOIN roles r
        WHERE u.username='regression' AND r.name='DOCTOR' ON CONFLICT DO NOTHING RETURNING user_id,role_id`);
      if (addedRole.rowCount) t.after(() => {
        const { user_id, role_id } = addedRole.rows[0];
        return pool.query('DELETE FROM user_roles WHERE user_id=$1 AND role_id=$2', [user_id, role_id]);
      });
      const settings = '/api/settings/integration/schedules';
      const available = (await call('GET', settings)).body;
      const doctor = available.doctors.find(item => item.slot_minutes);
      assert.ok(doctor);
      const path = settings + '/' + doctor.id;
      const schedule = {
        ...doctor, speciality: doctor.speciality ?? '', timezone: available.timezone, slot_minutes: 20,
        hours: [
          { weekday: 1, starts: '09:00', ends: '17:00', is_break: false },
          { weekday: 1, starts: '12:00', ends: '13:00', is_break: true },
          { weekday: 2, starts: '09:00', ends: '11:00', is_break: false },
          { weekday: 2, starts: '14:00', ends: '17:00', is_break: false },
        ],
        leave: [{ starts: '2030-01-01T00:00:00+05:30', ends: '2030-01-03T00:00:00+05:30', reason: 'Clinic holiday' }],
      };
      assert.equal((await call('PUT', path, schedule)).status, 200);
      const saved = (await call('GET', settings)).body.doctors.find(item => item.id === doctor.id);
      assert.equal(saved.slot_minutes, 20);
      assert.equal(saved.hours.length, 4);
      assert.equal(saved.hours.filter(period => period.is_break).length, 1);
      assert.equal(saved.leave[0].reason, 'Clinic holiday');
      assert.equal(Date.parse(saved.leave[0].starts), Date.parse(schedule.leave[0].starts));
      assert.equal(Date.parse(saved.leave[0].ends), Date.parse(schedule.leave[0].ends));
      assert.equal((await call('PUT', path, { ...schedule, leave: [{ ...schedule.leave[0], reason: 'x'.repeat(201) }] })).status, 422);
      assert.equal((await call('PUT', path, { ...doctor, speciality: doctor.speciality ?? '', timezone: available.timezone })).status, 200);
    });
    const rx = await call('POST', `/api/patients/${a}/prescriptions`, {
      medicines: [{ name: 'Test medicine', dose: '1 g', frequency: 'Once daily' }],
      treatments: [{ name: 'Test therapy', frequency: 'Once daily', duration: '7 days' }] });
    assert.equal(rx.status, 201);
    const medicine = (await pool.query('SELECT row_id FROM prescription_medicines WHERE prescription_id=$1', [rx.body.prescription_id])).rows[0].row_id;
    const treatment = (await pool.query('SELECT row_id FROM prescription_treatments WHERE prescription_id=$1', [rx.body.prescription_id])).rows[0].row_id;
    const encounter = (await pool.query("INSERT INTO encounters(patient_id,encounter_type) VALUES($1,'OPD') RETURNING encounter_id", [a])).rows[0].encounter_id;
    const record = (await call('POST', `/api/patients/${a}/clinical-records`, { section: 'TEST', payload: {} })).body.record_id;

    await t.test('prescription lines belong to the patient being treated', async () => {
      for (const [route, field, value, table] of [
        ['treatment-sessions', 'prescriptionTreatmentId', treatment, 'treatment_sessions'],
        ['administrations', 'prescriptionMedicineId', medicine, 'medication_administration'],
      ]) {
        assert.equal((await call('POST', `/api/patients/${b}/${route}`, { [field]: value })).status, 404);
        assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE patient_id=$1`, [b])).rows[0].n, 0);
        assert.equal((await call('POST', `/api/patients/${a}/${route}`, { [field]: value })).status, 201);
        assert.equal((await call('POST', `/api/patients/${a}/${route}`, { [field]: 'invalid' })).status, 400);
      }
    });
    await t.test('encounters and amendments cannot cross patient charts', async () => {
      for (const route of ['clinical-records', 'outcomes', 'investigations', 'exams', 'referrals', 'care-plans', 'discharge']) {
        const result = await call('POST', `/api/patients/${b}/${route}`, { encounterId: encounter, section: 'TEST', payload: {}, domain: 'Pain', testName: 'CBC', referredTo: 'Specialist' });
        assert.equal(result.status, 404, route);
      }
      assert.equal((await call('POST', `/api/patients/${b}/clinical-records`, { section: 'TEST', payload: {}, amendedFrom: record })).status, 404);
      assert.equal((await call('POST', `/api/patients/${a}/clinical-records`, { section: 'TEST', payload: {}, amendedFrom: record, amendmentReason: 'Corrected test entry', encounterId: encounter })).status, 201);
    });

    await t.test('every clinical module write records an audit event', async () => {
      const cases = [
        ['medication-reconciliation', { medicineName: 'Reconciled medicine' }, 'RECONCILE_MEDICATION'],
        ['outcomes', { domain: 'Pain', score: 2 }, 'CREATE_OUTCOME'],
        ['investigations', { testName: 'CBC' }, 'REQUEST_INVESTIGATION'], // without a result it is a request
        ['exams', { findings: { observation: 'normal' } }, 'CREATE_EXAM'],
        ['referrals', { referredTo: 'Specialist' }, 'CREATE_REFERRAL'],
        ['care-plans', { goals: ['Recovery'] }, 'CREATE_CARE_PLAN'],
        ['treatment-sessions', { prescriptionTreatmentId: treatment }, 'CREATE_TREATMENT_SESSION'],
        ['administrations', { prescriptionMedicineId: medicine }, 'CREATE_MEDICATION_ADMINISTRATION'],
        ['contacts', { subject: 'Follow-up call' }, 'CREATE_CONTACT'],
      ];
      for (const [route, body, action] of cases) {
        const result = await call('POST', `/api/patients/${a}/${route}`, body);
        assert.equal(result.status, 201, route + JSON.stringify(result.body));
        const audit = (await pool.query('SELECT details,user_id,session_id FROM audit_log WHERE action=$1 AND record_id=$2', [action, result.body.id])).rows;
        assert.equal(audit.length, 1, route);
        assert.equal(audit[0].details.patientId, a);
        assert.ok(audit[0].user_id && audit[0].session_id);
      }
    });
    await t.test('audit failure rolls back the clinical write', async () => {
      await pool.query(`CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'injected audit failure'; END $$;
        CREATE TRIGGER reject_test_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_test_audit()`);
      try {
        const result = await call('POST', `/api/patients/${a}/investigations`, { testName: 'Must roll back' });
        assert.equal(result.status, 500);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM investigations WHERE test_name='Must roll back'")).rows[0].n, 0);
        const registration = await call('POST', '/api/patients', { name: 'Must roll back' });
        assert.equal(registration.status, 400);
        assert.equal((await pool.query("SELECT count(*)::int AS n FROM patients WHERE name='Must roll back'")).rows[0].n, 0);
      } finally { await pool.query('DROP TRIGGER reject_test_audit ON audit_log; DROP FUNCTION reject_test_audit()'); }
    });
    await t.test('failed logins remain audited', async () => {
      assert.equal((await call('POST', '/api/auth/login', { username: 'regression', password: 'wrong' })).status, 401);
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='LOGIN_FAILURE'")).rows[0].n, 1);
    });
    await t.test('clinical zero scores and default assessment dates are preserved', async () => {
      for (const score of [0, '0', -2, '']) {
        const result = await call('POST', `/api/patients/${a}/outcomes`, { domain: 'Test scale', score });
        assert.equal(result.status, 201);
        assert.equal(result.body.score, score === '' ? null : String(Number(score)));
        assert.ok(result.body.assessment_date);
      }
      for (const score of [true, [], {}, 'NaN', 'Infinity', ' '])
        assert.equal((await call('POST', `/api/patients/${a}/outcomes`, { domain: 'Test', score })).status, 400);
    });
    await t.test('backend rejects incomplete prescriptions and invalid invoice amounts', async () => {
      for (const body of [
        { medicines: [{ name: 'Missing dose' }] }, { medicines: {} },
        { medicines: [null] }, { treatments: [{ name: 'Missing schedule' }] },
        { medicines: [{ name: 'Valid', dose: '1 g', frequency: 'Once daily' }], status: 'DISPENSED' },
      ]) assert.equal((await call('POST', `/api/patients/${a}/prescriptions`, body)).status, 400);
      for (const quantity of [0, '0', -1, true, [], {}, '', null])
        assert.equal((await call('POST', `/api/patients/${a}/billing`, { items: [{ description: 'Consult', quantity, unitPrice: 5 }] })).status, 400);
      const free = await call('POST', `/api/patients/${a}/billing`, { items: [{ description: 'Free consult', quantity: 1, unitPrice: 0 }] });
      assert.equal(free.status, 201);
      assert.equal(Number(free.body.total), 0);
      assert.equal((await call('POST', `/api/patients/${a}/billing`, { items: [{ description: 'Consult', quantity: 1, unitPrice: 5 }], discount: 6 })).status, 400);
    });
    await t.test('invoice discounts need a reason and a whole-invoice discount is spread over the lines before PDV', async () => {
      const items = [{ description: 'Disc consult', quantity: 1, unitPrice: 60, vatRate: 21 }, { description: 'Disc therapy', quantity: 2, unitPrice: 45, discountPct: 10, vatRate: 21 },
        { description: 'Disc powder', quantity: 1, unitPrice: 20, vatRate: 7 }];
      const route = `/api/patients/${a}/billing`;
      assert.equal((await call('POST', route, { items })).status, 400); // a line discount without a reason
      assert.equal((await call('POST', route, { items, invoiceDiscount: { type: 'PCT', value: 101 }, discountReason: 'x' })).status, 400);
      assert.equal((await call('POST', route, { items, invoiceDiscount: { type: 'AMOUNT', value: 162 }, discountReason: 'x' })).status, 400);
      const inv = await call('POST', route, { items, invoiceDiscount: { type: 'AMOUNT', value: 20 }, discountReason: 'Programme package' });
      assert.equal(inv.status, 201);
      assert.equal(Number(inv.body.discount), 29); // 9 on the therapy line + 20 on the whole invoice
      assert.equal(inv.body.discount_reason, 'Programme package');
      const lines = (await pool.query('SELECT amount, vat_amount, invoice_discount FROM billing_items WHERE account_id=$1', [inv.body.id])).rows;
      assert.equal(lines.reduce((t, l) => t + Number(l.invoice_discount), 0).toFixed(2), '20.00');
      assert.equal(lines.reduce((t, l) => t + Number(l.amount) + Number(l.vat_amount), 0).toFixed(2), Number(inv.body.total).toFixed(2));
      const plain = await call('POST', route, { items: [{ description: 'No discount', quantity: 1, unitPrice: 10 }] });
      assert.equal(plain.status, 201);
      assert.equal(plain.body.discount_reason, null);
      const today = new Date().toISOString().slice(0, 10);
      const list = await call('GET', `/api/finance/discounts?from=2000-01-01&to=${today}`);
      assert.equal(list.status, 200);
      const row = list.body.find(d => d.id === inv.body.id);
      assert.deepEqual([row.discount, row.line_discount, row.whole_discount, row.discount_reason], [29, 9, 20, 'Programme package']);
      assert.ok(!list.body.some(d => d.id === plain.body.id));
      assert.equal((await call('GET', '/api/finance/discounts?from=2026-02-01&to=2026-01-01')).status, 400);
    });
    await t.test('new clinical notes appear once and legacy notes remain visible', async () => {
      const note = await call('POST', `/api/patients/${a}/clinical-records`, { section: 'NOTE', payload: { type: 'SOAP', text: 'Single canonical note' } });
      assert.equal(note.status, 201);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM clinical_notes WHERE patient_id=$1', [a])).rows[0].n, 0);
      await pool.query("INSERT INTO clinical_notes(patient_id,note_type,note_text) VALUES($1,'LEGACY','Legacy note')", [a]);
      const timeline = await call('GET', `/api/patients/${a}/timeline`);
      assert.equal(timeline.body.filter(e => e.detail === 'Single canonical note').length, 1);
      assert.equal(timeline.body.filter(e => e.detail === 'Legacy note').length, 1);
    });
    await t.test('migrations are repeatable, detect modified history, and roll back failed upgrades', async () => {
      await runMigrations(pool);
      // One row per migration file shipped in this release.
      const shipped = (await readdir(new URL('./migrations/', import.meta.url))).filter(n => n.endsWith('.sql')).length;
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n, shipped);
      const migrationsDir = path.join(dir, 'migrations');
      await cp(new URL('./migrations/', import.meta.url), migrationsDir, { recursive: true });
      const url = pathToFileURL(migrationsDir + '/');
      await writeFile(path.join(migrationsDir, '999_failure.sql'), 'CREATE TABLE must_rollback(id integer); SELECT nonexistent_column;');
      await assert.rejects(runMigrations(pool, url), /nonexistent_column/);
      assert.equal((await pool.query("SELECT to_regclass('must_rollback') AS relation")).rows[0].relation, null);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n, shipped);
      await appendFile(path.join(migrationsDir, '001_appointment_duration.sql'), '\n-- changed applied migration');
      await assert.rejects(runMigrations(pool, url), /Applied migration was modified/);
    });
    await t.test('a pre-migration database upgrades without changing its patient records', async () => {
      await database.createDatabase('legacy');
      const legacyUrl = new URL(databaseUrl);
      legacyUrl.pathname = '/legacy';
      const legacy = new pg.Pool({ connectionString: legacyUrl.toString() });
      try {
        await legacy.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
        const patient = (await legacy.query("INSERT INTO patients(name) VALUES('Existing patient') RETURNING patient_id,uhid")).rows[0];
        await legacy.query('ALTER TABLE appointments DROP COLUMN duration_minutes');
        const previousMigrations = path.join(dir, 'previous-migrations');
        await cp(new URL('./migrations/', import.meta.url), previousMigrations, {
          recursive: true,
          filter: source => path.basename(source) !== '011_integration_event_seq.sql',
        });
        await runMigrations(legacy, pathToFileURL(previousMigrations + '/'));
        await legacy.query(`INSERT INTO integration_outbox(event_id, payload, created_at) VALUES
          ('00000000-0000-0000-0000-000000000003', '{}', '2020-01-02T00:00:00Z'),
          ('00000000-0000-0000-0000-000000000002', '{}', '2020-01-01T00:00:00Z'),
          ('00000000-0000-0000-0000-000000000001', '{}', '2020-01-01T00:00:00Z')`);
        await runMigrations(legacy);
        await legacy.query(`INSERT INTO integration_outbox(event_id, payload)
          VALUES ('00000000-0000-0000-0000-000000000004', '{}')`);
        const { rows: backfilled } = await legacy.query(
          'SELECT event_id, seq FROM integration_outbox ORDER BY seq');
        assert.deepEqual(backfilled.map(row => [row.event_id.at(-1), row.seq]),
          [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']]);
        const preserved = (await legacy.query('SELECT patient_id,uhid FROM patients')).rows;
        assert.deepEqual(preserved, [patient]);
        assert.equal((await legacy.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='appointments' AND column_name='duration_minutes'")).rows[0].n, 1);
        assert.equal((await legacy.query('SELECT count(*)::int AS n FROM dispensing_items')).rows[0].n, 0);
      } finally { await legacy.end(); }
    });
    await t.test('dispensing validates batches, deducts stock, and cannot dispense twice', async () => {
      const stock = await call('POST', '/api/pharmacy/stock', { medicineName: 'Test medicine', quantity: 10, unit: 'g', batchNo: 'REG-1', expiryDate: '2099-12-31' });
      assert.equal(stock.status, 201);
      const expired = await call('POST', '/api/pharmacy/stock', { medicineName: 'Test medicine', quantity: 10, expiryDate: '2000-01-01' });
      const wrong = await call('POST', '/api/pharmacy/stock', { medicineName: 'Different medicine', quantity: 10 });
      const route = `/api/prescriptions/${rx.body.prescription_id}/dispense`;
      const allocation = { prescriptionMedicineId: medicine, stockId: stock.body.stock_id, quantity: 2.5 };
      assert.equal((await call('POST', route, {})).status, 400);
      // Nothing is dispensed before the pharmacist validates the prescription; a query needs a note.
      const review = `/api/prescriptions/${rx.body.prescription_id}/review`;
      assert.equal((await call('POST', route, { items: [allocation] })).status, 409);
      assert.equal((await call('POST', review, { decision: 'QUERIED' })).status, 400);
      assert.equal((await call('POST', review, { decision: 'QUERIED', note: 'Check the dose' })).status, 200);
      assert.equal((await call('POST', route, { items: [allocation] })).status, 409);
      // The prescriber validating their own prescription must say why; the reason is kept on it and in the audit log.
      assert.equal((await call('POST', review, { decision: 'VALIDATED' })).status, 409);
      assert.equal((await call('POST', review, { decision: 'VALIDATED', selfReason: 'ok' })).status, 409);
      const selfOk = await call('POST', review, { decision: 'VALIDATED', selfReason: 'Only doctor on duty today' });
      assert.equal(selfOk.status, 200);
      assert.equal(selfOk.body.review_note, 'Validated by the prescriber: Only doctor on duty today');
      assert.ok((await call('GET', '/api/audit')).body.some(e => e.action === 'VALIDATE_PRESCRIPTION' && e.details?.selfValidated && e.details.reason === 'Only doctor on duty today'));
      // The dispensing queue is newest first.
      const queue = (await call('GET', '/api/pharmacy/queue')).body;
      assert.ok(queue.every((x, i) => !i || queue[i - 1].prescribed_at >= x.prescribed_at));
      // The patient's Dispensing tab asks for one patient only.
      const own = (await call('GET', `/api/pharmacy/queue?patientId=${rx.body.patient_id}`)).body;
      assert.ok(own.some(x => x.prescription_id === rx.body.prescription_id) && own.every(x => x.patient_id === rx.body.patient_id));
      assert.deepEqual((await call('GET', '/api/pharmacy/queue?patientId=no-such-patient')).body, []);
      // T-12: a prescription with treatments only has nothing to dispense, so it waits neither at the pharmacy nor on
      // the prescriber's list; one with a medicine does.
      const treatOnly = await call('POST', `/api/patients/${rx.body.patient_id}/prescriptions`, { treatments: [{ name: 'Test therapy', frequency: 'Once daily', duration: '3 days' }] });
      assert.equal(treatOnly.status, 201, JSON.stringify(treatOnly.body));
      const queueNow = (await call('GET', '/api/pharmacy/queue')).body;
      assert.ok(!queueNow.some(x => x.prescription_id === treatOnly.body.prescription_id));
      assert.ok(queueNow.some(x => x.prescription_id === rx.body.prescription_id));
      const mineNow = (await call('GET', '/api/prescriptions/mine/waiting')).body;
      assert.ok(!mineNow.some(x => x.prescription_id === treatOnly.body.prescription_id));
      assert.ok(mineNow.every(x => x.medicines > 0));
      for (const [extra, status] of [
        [{ quantity: 0 }, 400], [{ quantity: 11 }, 409], [{ quantity: 'NaN' }, 400], [{ quantity: 0.0001 }, 400],
        [{ stockId: expired.body.stock_id }, 409], [{ stockId: wrong.body.stock_id }, 400],
        [{ prescriptionMedicineId: record }, 400],
      ]) assert.equal((await call('POST', route, { items: [{ ...allocation, ...extra }] })).status, status, JSON.stringify(extra));
      assert.equal((await pool.query('SELECT quantity FROM pharmacy_stock WHERE stock_id=$1', [stock.body.stock_id])).rows[0].quantity, '10');
      const results = await Promise.all([call('POST', route, { items: [allocation] }), call('POST', route, { items: [allocation] })]);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      assert.equal(Number((await pool.query('SELECT quantity FROM pharmacy_stock WHERE stock_id=$1', [stock.body.stock_id])).rows[0].quantity), 7.5);
      assert.equal((await pool.query('SELECT quantity FROM dispensing_items WHERE prescription_id=$1', [rx.body.prescription_id])).rows.length, 1);
      // The patient's dispensing history shows the line with its batch and who handed it out.
      const history = await call('GET', `/api/patients/${a}/dispensing`);
      assert.equal(history.status, 200);
      const line = history.body.items.find(i => i.prescription_id === rx.body.prescription_id);
      assert.equal(line.batch_no, 'REG-1');
      assert.equal(Number(line.quantity), 2.5);
      assert.equal(line.expiry_date, '2099-12-31');
      assert.ok(line.dispensed_by_name);
      assert.ok(!history.body.waiting.some(w => w.prescription_id === rx.body.prescription_id));
      // Billing is filled in from the prescriptions: a dispensed medicine for what was handed over, in the dose's
      // unit (grams here, not pieces); a prescribed treatment for its sessions (once daily × 3 days).
      const billable = (await call('GET', `/api/patients/${rx.body.patient_id}/billable`)).body;
      const billed = billable.medicines.find(m => m.name === 'Test medicine');
      assert.equal(Number(billed?.quantity), 2.5, JSON.stringify(billable));
      assert.equal(billed.unit, 'gr');
      assert.equal(billable.sessions.find(x => x.name === 'Test therapy')?.quantity, 3, JSON.stringify(billable.sessions));
      // Not dispensed yet: the whole course (30 ml × 4 a day × 14 days), in ml.
      const course = await call('POST', `/api/patients/${rx.body.patient_id}/prescriptions`, { medicines: [{ name: 'Course elixir', form: 'ELIXIR', dose: '30 ml', frequency: '4 times a day', timing: '4X', duration: '14 days' }] });
      assert.equal(course.status, 201, JSON.stringify(course.body));
      const elixir = (await call('GET', `/api/patients/${rx.body.patient_id}/billable`)).body.medicines.find(m => m.name === 'Course elixir');
      // It has no price of its own, so it takes the price of its type: elixir per litre (1680 ml = 1.68 l).
      assert.deepEqual([elixir?.quantity, elixir?.unit, elixir?.rate, elixir?.dispensed], [1.68, 'l', 25, false]);
      {
        const p = (await call('POST', '/api/patients', { name: 'Formula Prices' })).body.patient_id;
        const med = (name, form, dose, extra = {}) => ({ name, form, dose, frequency: '4 times a day', timing: '4X', duration: '30 days', ...extra });
        assert.equal((await call('POST', `/api/patients/${p}/prescriptions`, { medicines: [med('3(1) + 27P(3) + 33', 'ELIXIR', '30 ml'), med('SD + Chandra(2) + DWNT', 'POWDER', '1 gr'),
          med('Formula caps', 'CAPSULE', '1 capsule'), med('Formula drops', 'ELIXIR', '5 drops'), med('Formula no length', 'POWDER', '1 gr', { duration: '' })] })).status, 201);
        const lines = async () => Object.fromEntries((await call('GET', `/api/patients/${p}/billable`)).body.medicines.map(m => [m.name, [m.quantity, m.unit, m.rate]]));
        const l = await lines();
        assert.deepEqual(l['3(1) + 27P(3) + 33'], [3.6, 'l', 25]);
        assert.deepEqual(l['SD + Chandra(2) + DWNT'], [120, 'gr', 0.65]);
        assert.deepEqual(l['Formula caps'], [120, 'kom', 0.4]);
        assert.equal(l['Formula drops'][2], null); // priced per litre, not per drop
        assert.equal(l['Formula no length'][2], null); // the amount is not known, so no price is guessed
        assert.equal((await call('PUT', '/api/settings/herbal-prices', { prices: { ELIXIR: -1 } })).status, 400);
        assert.equal((await call('PUT', '/api/settings/herbal-prices', { prices: { ELIXIR: 30, CAPSULE: 0.5 } })).status, 200);
        const changed = await lines();
        assert.deepEqual([changed['3(1) + 27P(3) + 33'][2], changed['Formula caps'][2], changed['SD + Chandra(2) + DWNT'][2]], [30, 0.5, 0.65]);
        assert.equal((await call('PUT', '/api/settings/herbal-prices', { prices: { ELIXIR: 25, CAPSULE: 0.4 } })).status, 200);
        const inv = await call('POST', `/api/patients/${p}/billing`, { items: [{ description: 'Elixir', unit: 'l', quantity: 3.6, unitPrice: 25 }, { description: 'Powder', unit: 'gr', quantity: 120, unitPrice: 0.65 }, { description: 'Small', unit: 'l', quantity: 0.105, unitPrice: 25 }] });
        assert.equal(inv.status, 201, JSON.stringify(inv.body));
        assert.equal(Number(inv.body.total), 170.63); // 90 + 78 + 2.63
        assert.equal(Number((await pool.query("SELECT quantity FROM billing_items WHERE account_id=$1 AND description='Small'", [inv.body.id])).rows[0].quantity), 0.105);
      }
      assert.equal((await call('GET', '/api/billing/catalog')).body.medicines.find(m => m.name === 'Test medicine')?.unit, 'g');
      // The selling price is per stock unit: used when the quantity is in that unit, else no price and a check.
      for (const [medicineName, unit, salePrice] of [['Bill tablets', 'tablet', 0.12], ['Bill syrup', 'ml', 0.2], ['Bill capsules', 'capsules', 0.5], ['Bill no unit', '', 9], ['Bill churna', 'g', 0.3]])
        assert.equal((await call('POST', '/api/pharmacy/stock', { medicineName, form: 'POWDER', quantity: 1000, unit, batchNo: medicineName, salePrice })).status, 201);
      const line2 = (name, dose) => ({ name, form: 'POWDER', dose, frequency: 'Twice daily', timing: '2X', duration: '7 days' });
      const mixed = await call('POST', `/api/patients/${rx.body.patient_id}/prescriptions`, { medicines: [
        line2('Bill tablets', '30 ml'), line2('Bill syrup', '10 ml'), line2('Bill capsules', '2 capsules'), line2('Bill no unit', '5 gr')] });
      assert.equal(mixed.status, 201, JSON.stringify(mixed.body));
      const powder = await call('POST', `/api/patients/${rx.body.patient_id}/prescriptions`, { medicines: [line2('Bill churna', '6 ml')] });
      assert.equal(powder.status, 201, JSON.stringify(powder.body));
      const billLines = async () => Object.fromEntries((await call('GET', `/api/patients/${rx.body.patient_id}/billable`)).body.medicines
        .map(m => [m.name, [m.quantity, m.unit, m.rate, m.check ? [m.check.unit, m.check.rate] : null]]));
      const before = await billLines();
      assert.deepEqual(before['Bill tablets'], [420, 'ml', null, ['tablet', 0.12]]);
      assert.deepEqual(before['Bill syrup'], [140, 'ml', 0.2, null]);
      assert.deepEqual(before['Bill capsules'], [28, 'kom', 0.5, null]);
      assert.deepEqual(before['Bill no unit'], [70, 'gr', null, [null, 9]]);
      assert.deepEqual(before['Bill churna'], [84, 'ml', null, ['g', 0.3]]);
      // Handed over: the quantity is in the stock's unit, whatever the dose says, so the price fits.
      const churna = (await pool.query("SELECT row_id FROM prescription_medicines WHERE prescription_id=$1 AND medicine_name='Bill churna'", [powder.body.prescription_id])).rows[0].row_id;
      const churnaStock = (await pool.query("SELECT stock_id FROM pharmacy_stock WHERE medicine_name='Bill churna'")).rows[0].stock_id;
      assert.equal((await call('POST', `/api/prescriptions/${powder.body.prescription_id}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' })).status, 200);
      const handed = await call('POST', `/api/prescriptions/${powder.body.prescription_id}/dispense`, { items: [{ prescriptionMedicineId: churna, stockId: churnaStock, quantity: 100 }] });
      assert.equal(handed.status, 200, JSON.stringify(handed.body));
      assert.deepEqual((await billLines())['Bill churna'], [100, 'gr', 0.3, null]);
    });
    await t.test('products with their own price, a final total, and formulas mixed for one patient', async () => {
      const p = (await call('POST', '/api/patients', { name: 'Own Prices' })).body.patient_id;
      const med = (name, form, dose) => ({ name, form, dose, frequency: 'Twice daily', timing: '2X', duration: '30 days' });
      const rx = await call('POST', `/api/patients/${p}/prescriptions`, { medicines: [med('Malt-CE', 'OTHER', '10 gr'), med('da india', 'ELIXIR', '15 ml'), med('Triphala ghee', 'OTHER', '5 gr'),
        med('Bella oil', 'OIL', '5 drops'), med('Some oil', 'OIL', '5 ml'), med('27P(3) + 33', 'ELIXIR', '30 ml')] });
      assert.equal(rx.status, 201, JSON.stringify(rx.body));
      const lines = async () => Object.fromEntries((await call('GET', `/api/patients/${p}/billable`)).body.medicines.map(m => [m.name, [m.quantity, m.unit, m.rate, m.check ?? null]]));
      const l = await lines();
      assert.deepEqual(l['Malt-CE'], [1, 'kom', 30, { unit: 'jar', rate: 30, count: true }]); // how many jars is not known
      assert.deepEqual(l['da india'], [0.9, 'l', 75, null]);
      assert.deepEqual(l['Triphala ghee'], [0.3, 'kg', 378, null]);
      assert.deepEqual(l['Bella oil'].slice(2), [null, { unit: 'l', rate: 126 }]); // drops are not litres
      assert.deepEqual(l['Some oil'], [0.3, 'l', 126, null]);
      const catalog = (await call('GET', '/api/billing/catalog')).body.medicines;
      assert.deepEqual([catalog.find(m => m.name === 'Malt India')?.rate, catalog.find(m => m.name === 'Malt India')?.unit], [45, 'jar']);
      const before = (await call('GET', '/api/settings/herbal-prices')).body.items;
      for (const bad of [[{ name: '', unit: 'l', rate: 1 }], [{ name: 'X', unit: 'spoon', rate: 1 }], [{ name: 'X', unit: 'l', rate: -1 }], [{ name: 'X', unit: 'l', rate: 1 }, { name: 'x', unit: 'l', rate: 2 }]])
        assert.equal((await call('PUT', '/api/settings/herbal-prices', { items: bad })).status, 400, JSON.stringify(bad));
      assert.equal((await call('PUT', '/api/settings/herbal-prices', { items: before.map(i => (i.name === 'DA India' ? { ...i, rate: 80 } : i)) })).status, 200);
      assert.equal((await lines())['da india'][2], 80);
      assert.equal((await call('GET', '/api/settings/herbal-prices')).body.prices.POWDER, 0.65); // the prices by type are kept

      // A final total becomes a discount on the whole invoice, to the cent, also with VAT; it needs a reason.
      const two = [{ description: 'Elixir', quantity: 3.6, unitPrice: 25 }, { description: 'Powder', quantity: 120, unitPrice: 0.65 }];
      const bill = (items, value, extra = { discountReason: 'Goodwill' }) => call('POST', `/api/patients/${p}/billing`, { items, invoiceDiscount: { type: 'TOTAL', value }, ...extra });
      assert.equal((await bill(two, 150, {})).status, 400);
      assert.equal((await bill(two, 200)).status, 400);
      assert.equal((await bill(two, -1)).status, 400);
      const cut = await bill(two, 150);
      assert.equal(cut.status, 201, JSON.stringify(cut.body));
      assert.deepEqual([cut.body.total, cut.body.discount, cut.body.custom_total, cut.body.invoice_discount_type].map(String), ['150.00', '18.00', '150.00', 'AMOUNT']);
      assert.equal(Number((await bill(two, 0)).body.total), 0);
      const same = await bill(two, 168, {});
      assert.deepEqual([Number(same.body.total), same.body.custom_total], [168, null]);
      for (const target of [99.99, 100, 123.45]) {
        const vat = await bill([{ description: 'A', quantity: 1, unitPrice: 77.7, vatRate: 21 }, { description: 'B', quantity: 3, unitPrice: 20, vatRate: 7 }, { description: 'C', quantity: 1, unitPrice: 10 }], target);
        assert.ok(Math.abs(Number(vat.body.total) - target) < 0.015, `${vat.body.total} for ${target}`);
      }
      assert.ok((await call('GET', `/api/patients/${p}/billing`)).body.accounts.find(x => x.id === cut.body.id).created_by_name);

      // Not in the pharmacy stock: handed over as mixed, without a batch; a stocked medicine still needs its batch.
      assert.equal((await call('POST', '/api/pharmacy/stock', { medicineName: 'Mixed test stocked', form: 'POWDER', quantity: 100, unit: 'g', batchNo: 'MIX-1' })).status, 201);
      const dose = (name, form, d) => ({ name, form, dose: d, frequency: '4 times a day', timing: '4X', duration: '30 days' });
      const order = async medicines => {
        const r = (await call('POST', `/api/patients/${p}/prescriptions`, { medicines })).body.prescription_id;
        assert.equal((await call('POST', `/api/prescriptions/${r}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' })).status, 200);
        return { r, rows: (await pool.query('SELECT row_id FROM prescription_medicines WHERE prescription_id=$1 ORDER BY sort_order', [r])).rows.map(x => x.row_id) };
      };
      const stocked = await order([dose('mixed test stocked', 'POWDER', '1 gr')]);
      assert.equal((await call('POST', `/api/prescriptions/${stocked.r}/dispense`, { items: [{ prescriptionMedicineId: stocked.rows[0], mixed: true, quantity: 5 }] })).status, 409);
      const f = await order([dose('5(1) + 28P(3)', 'ELIXIR', '30 ml'), dose('SD + RA(2)', 'POWDER', '1 gr')]);
      assert.equal((await call('POST', `/api/prescriptions/${f.r}/dispense`, { items: [{ prescriptionMedicineId: f.rows[0], mixed: true, quantity: 3000 }] })).status, 400); // both lines
      const done = await call('POST', `/api/prescriptions/${f.r}/dispense`, { items: [{ prescriptionMedicineId: f.rows[0], mixed: true, quantity: 3000 }, { prescriptionMedicineId: f.rows[1], mixed: true, quantity: 120 }] });
      assert.equal(done.status, 200, JSON.stringify(done.body));
      const handed = (await call('GET', `/api/patients/${p}/dispensing`)).body.items;
      assert.deepEqual(handed.map(i => [i.medicine_name, Number(i.quantity), i.unit, i.mixed, i.batch_no]), [['5(1) + 28P(3)', 3000, 'ml', true, null], ['SD + RA(2)', 120, 'gr', true, null]]);
      assert.equal((await call('GET', '/api/pharmacy/dispensed?q=28P')).body.length, 1);
      const b = await lines(); // billed for what was handed over
      assert.deepEqual([b['5(1) + 28P(3)'], b['SD + RA(2)']], [[3, 'l', 25, null], [120, 'gr', 0.65, null]]);
    });
    await t.test('dispensing accepts a batch whose formulation is written as its label (Herbal powder for POWDER)', async () => {
      const p = await call('POST', `/api/patients/${a}/prescriptions`, { medicines: [{ name: 'Label form medicine', form: 'POWDER', dose: '3 g', frequency: 'Once daily' }] });
      assert.equal(p.status, 201);
      const history = (await call('GET', `/api/patients/${a}/dispensing`)).body;
      assert.ok(history.waiting.some(w => w.prescription_id === p.body.prescription_id));
      const batch = await call('POST', '/api/pharmacy/stock', { medicineName: 'Label form medicine', form: 'Herbal powder', quantity: 10, unit: 'g', batchNo: 'LBL-1' });
      const other = await call('POST', '/api/pharmacy/stock', { medicineName: 'Label form medicine', form: 'Herbal oil', quantity: 10, batchNo: 'LBL-2' });
      const row = (await pool.query('SELECT row_id FROM prescription_medicines WHERE prescription_id=$1', [p.body.prescription_id])).rows[0].row_id;
      assert.equal((await call('POST', `/api/prescriptions/${p.body.prescription_id}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' })).status, 200);
      const route = `/api/prescriptions/${p.body.prescription_id}/dispense`;
      assert.equal((await call('POST', route, { items: [{ prescriptionMedicineId: row, stockId: other.body.stock_id, quantity: 1 }] })).status, 400);
      assert.equal((await call('POST', route, { items: [{ prescriptionMedicineId: row, stockId: batch.body.stock_id, quantity: 3 }] })).status, 200);
      // Pharmacy dispensing log: batch trace finds who received the batch; search and dates filter it.
      const trace = await call('GET', '/api/pharmacy/dispensed?batch=lbl-1');
      assert.equal(trace.status, 200);
      assert.deepEqual(trace.body.map(l => [l.patient_id, l.batch_no, Number(l.quantity)]), [[a, 'LBL-1', 3]]);
      assert.equal((await call('GET', '/api/pharmacy/dispensed?batch=LBL-2')).body.length, 0);
      assert.ok((await call('GET', '/api/pharmacy/dispensed?q=Label%20form')).body.every(l => l.medicine_name === 'Label form medicine'));
      assert.equal((await call('GET', '/api/pharmacy/dispensed?from=2999-01-01')).body.length, 0);
      assert.equal((await call('GET', '/api/pharmacy/dispensed?from=01-01-2020')).status, 400);
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='VIEW_DISPENSING_LOG'")).rows[0].n > 0, true);
    });
    await t.test('stock adjustments need a reason, cannot go below zero, and are kept in an append-only ledger', async () => {
      const batch = await call('POST', '/api/pharmacy/stock', { medicineName: 'Adjusted medicine', quantity: 10 });
      const route = `/api/pharmacy/stock/${batch.body.stock_id}/adjust`;
      for (const [body, status] of [
        [{ change: -2 }, 400], [{ change: 0, reason: 'DAMAGED' }, 400], [{ change: 2, reason: 'EXPIRED' }, 400],
        [{ change: -2, reason: 'FOUND' }, 400], [{ change: -1, reason: 'OTHER' }, 400], [{ change: -11, reason: 'LOST' }, 409],
      ]) assert.equal((await call('POST', route, body)).status, status, JSON.stringify(body));
      assert.equal((await call('POST', route, { change: -3, reason: 'DAMAGED', note: 'Broken jar' })).status, 201);
      assert.equal((await call('POST', route, { change: 1, reason: 'COUNT_CORRECTION', note: 'Recount' })).status, 201);
      const edit = await call('PUT', `/api/pharmacy/stock/${batch.body.stock_id}`, { medicineName: 'Adjusted medicine', quantity: 5 });
      assert.equal(edit.status, 200);
      const ledger = (await call('GET', `/api/pharmacy/adjustments?stockId=${batch.body.stock_id}`)).body;
      assert.deepEqual(ledger.map(a => [a.reason, Number(a.change), Number(a.quantity_after)]),
        [['BATCH_EDIT', -3, 5], ['COUNT_CORRECTION', 1, 8], ['DAMAGED', -3, 7]]);
      await assert.rejects(pool.query('DELETE FROM stock_adjustments WHERE stock_id=$1', [batch.body.stock_id]), /append-only/);
    });
    await t.test('concurrent prescriptions cannot oversell a shared batch', async () => {
      const batch = await call('POST', '/api/pharmacy/stock', { medicineName: 'Limited medicine', quantity: 3 });
      async function prepare() {
        const r = await call('POST', `/api/patients/${a}/prescriptions`, { medicines: [{ name: 'Limited medicine', dose: '1 g', frequency: 'Once daily' }] });
        const m = (await pool.query('SELECT row_id FROM prescription_medicines WHERE prescription_id=$1', [r.body.prescription_id])).rows[0].row_id;
        assert.equal((await call('POST', `/api/prescriptions/${r.body.prescription_id}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' })).status, 200);
        return { id: r.body.prescription_id, medicineId: m };
      }
      const prescriptions = [await prepare(), await prepare()];
      const results = await Promise.all(prescriptions.map(r => call('POST', `/api/prescriptions/${r.id}/dispense`, {
        items: [{ prescriptionMedicineId: r.medicineId, stockId: batch.body.stock_id, quantity: 2 }],
      })));
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      assert.equal(Number((await pool.query('SELECT quantity FROM pharmacy_stock WHERE stock_id=$1', [batch.body.stock_id])).rows[0].quantity), 1);
    });
    await t.test('audit failure rolls back dispensing stock, ledger and status together', async () => {
      const batch = await call('POST', '/api/pharmacy/stock', { medicineName: 'Rollback medicine', quantity: 3 });
      const r = await call('POST', `/api/patients/${a}/prescriptions`, { medicines: [{ name: 'Rollback medicine', dose: '1 g', frequency: 'Once daily' }] });
      const m = (await pool.query('SELECT row_id FROM prescription_medicines WHERE prescription_id=$1', [r.body.prescription_id])).rows[0].row_id;
      assert.equal((await call('POST', `/api/prescriptions/${r.body.prescription_id}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' })).status, 200);
      await pool.query(`CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'injected audit failure'; END $$;
        CREATE TRIGGER reject_test_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_test_audit()`);
      try {
        assert.equal((await call('POST', `/api/prescriptions/${r.body.prescription_id}/dispense`, { items: [{ prescriptionMedicineId: m, stockId: batch.body.stock_id, quantity: 1 }] })).status, 500);
        assert.equal(Number((await pool.query('SELECT quantity FROM pharmacy_stock WHERE stock_id=$1', [batch.body.stock_id])).rows[0].quantity), 3);
        assert.equal((await pool.query('SELECT status FROM prescriptions WHERE prescription_id=$1', [r.body.prescription_id])).rows[0].status, 'ISSUED');
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM dispensing_items WHERE prescription_id=$1', [r.body.prescription_id])).rows[0].n, 0);
      } finally { await pool.query('DROP TRIGGER reject_test_audit ON audit_log; DROP FUNCTION reject_test_audit()'); }
    });
    await t.test('visit lifecycle links records and rejects closed/cross-patient visits', async () => {
      const patient = (await call('POST', '/api/patients', { name: 'Visit safety' })).body.patient_id;
      const starts = await Promise.all([1,2].map(() => call('POST', `/api/patients/${patient}/encounters`, { type: 'OPD' })));
      assert.deepEqual(starts.map(r => r.status).sort(), [201,409]);
      const visit = starts.find(r => r.status === 201).body.encounter_id;
      const note = await call('POST', `/api/patients/${patient}/clinical-records`, { section: 'NOTE', payload: { text: 'Visit note' } });
      assert.equal(note.body.encounter_id, visit);
      assert.ok(note.body.signed_at);
      const order = await call('POST', `/api/patients/${patient}/prescriptions`, { medicines: [{ name: 'Visit med', dose: '1 g', frequency: 'Daily' }] });
      assert.equal(order.body.encounter_id, visit);
      assert.equal((await call('POST', `/api/patients/${b}/encounters/${visit}/close`, {})).status,409);
      assert.equal((await call('POST', `/api/patients/${patient}/encounters/${visit}/close`, {})).status,200);
      assert.equal((await call('POST', `/api/patients/${patient}/clinical-records`, { section: 'NOTE', payload: { text: 'Late note' }, encounterId: visit })).status,409);
      const amend = await call('POST', `/api/patients/${patient}/clinical-records`, { section: 'NOTE', payload: { text: 'Corrected visit note' }, amendedFrom: note.body.record_id, amendmentReason: 'Corrected wording' });
      assert.equal(amend.status,201);
      assert.equal(amend.body.encounter_id,visit);
      assert.equal(amend.body.version,2);
      assert.equal((await call('POST', `/api/patients/${patient}/clinical-records`, { section: 'NOTE', payload: { text: 'Competing correction' }, amendedFrom: note.body.record_id, amendmentReason: 'Concurrent amendment' })).status,409);
      assert.equal((await pool.query('SELECT payload FROM clinical_records WHERE record_id=$1',[note.body.record_id])).rows[0].payload.text,'Visit note');
    });
    await t.test('demographic and allergy corrections retain originals and reject stale changes', async () => {
      const before = (await call('GET', `/api/patients/${b}`)).body;
      const fields = ['name','dob','sex','phone','email','address'];
      const expected = Object.fromEntries(fields.map(k => [k,before[k]]));
      const correction = { ...expected, name: 'Corrected Patient B', reason: 'Corrected registration typo', expected };
      assert.equal((await call('PATCH', `/api/patients/${b}`, { ...correction, reason: '' })).status,400);
      assert.equal((await call('PATCH', `/api/patients/${b}`, correction)).status,200);
      assert.equal((await call('PATCH', `/api/patients/${b}`, correction)).status,409);
      const history = (await call('GET', `/api/patients/${b}/corrections`)).body;
      assert.equal(history[0].before_data.name,before.name);
      assert.equal(history[0].after_data.name,'Corrected Patient B');
      assert.ok(history[0].changed_by);
      const allergy = (await call('POST', `/api/patients/${b}/allergies`, { allergen: 'Test allergen' })).body;
      const route = `/api/patients/${b}/allergies/${allergy.id}`;
      const body = { status: 'ENTERED_IN_ERROR', expectedStatus: 'ACTIVE', reason: 'Wrong allergen selected' };
      assert.equal((await call('PATCH', `/api/patients/${a}/allergies/${allergy.id}`, body)).status,404);
      assert.equal((await call('PATCH',route,body)).status,200);
      assert.equal((await call('PATCH',route,body)).status,409);
      assert.ok(!(await call('GET', `/api/patients/${b}`)).body.allergies.some(x => x.id === allergy.id));
      assert.equal((await pool.query('SELECT allergen FROM allergies WHERE id=$1',[allergy.id])).rows[0].allergen,'Test allergen');
      await pool.query(`CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'injected audit failure'; END $$;
        CREATE TRIGGER reject_test_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_test_audit()`);
      try {
        assert.equal((await call('PATCH',route,{ status:'ACTIVE',expectedStatus:'ENTERED_IN_ERROR',reason:'Restore verified allergy' })).status,500);
        assert.equal((await pool.query('SELECT status FROM allergies WHERE id=$1',[allergy.id])).rows[0].status,'ENTERED_IN_ERROR');
        assert.equal((await pool.query('SELECT count(*)::int n FROM chart_changes WHERE record_id=$1',[allergy.id])).rows[0].n,1);
        assert.equal((await call('GET',`/api/patients/${b}`)).status,500, 'No chart response when access audit fails');
      } finally { await pool.query('DROP TRIGGER reject_test_audit ON audit_log; DROP FUNCTION reject_test_audit()'); }
    });
    await t.test('cancellation removes prescriptions from queue and races safely with dispensing', async () => {
      const order = (await call('POST', `/api/patients/${b}/prescriptions`, { treatments: [{ name:'Test therapy',frequency:'Daily',duration:'1 day' }] })).body;
      const route = `/api/patients/${b}/prescriptions/${order.prescription_id}/cancel`;
      assert.equal((await call('POST',route,{ reason:'' })).status,400);
      assert.equal((await call('POST',`/api/patients/${a}/prescriptions/${order.prescription_id}/cancel`,{ reason:'Wrong patient attempt' })).status,404);
      const results = await Promise.all([call('POST',route,{reason:'Cancelled before treatment'}),call('POST',`/api/prescriptions/${order.prescription_id}/dispense`,{items:[]})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
      assert.ok(!(await call('GET','/api/pharmacy/queue')).body.some(r=>r.prescription_id===order.prescription_id));
      const state = (await pool.query('SELECT status,cancellation_reason FROM prescriptions WHERE prescription_id=$1',[order.prescription_id])).rows[0];
      if (state.status === 'CANCELLED') assert.equal(state.cancellation_reason,'Cancelled before treatment');
    });
    await t.test('document content validation rejects disguised files and removes failed uploads', async () => {
      const send = async (content, name, mime) => {
        const form = new FormData(); form.append('file',new Blob([content],{type:mime}),name);
        return fetch(base+`/api/patients/${b}/documents`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});
      };
      const before = (await pool.query('SELECT count(*)::int n FROM documents')).rows[0].n;
      assert.equal((await send('<html>fake pdf</html>','fake.pdf','application/pdf')).status,400);
      assert.equal((await send('archive','file.docx','application/octet-stream')).status,400);
      assert.equal((await send('plain text','note.txt','application/x-msdownload')).status,201);
      assert.equal((await pool.query('SELECT count(*)::int n FROM documents')).rows[0].n,before+1);
      const doc = (await pool.query("SELECT * FROM documents WHERE file_name='note.txt'")).rows[0];
      assert.equal(doc.mime_type,'text/plain');
      assert.equal(await readFile(path.join(dir,'documents',doc.storage_key),'utf8'),'plain text');
      const files = await (await import('node:fs/promises')).readdir(path.join(dir,'documents'));
      assert.ok(!files.some(f=>f.endsWith('.pdf')));
      assert.equal((await fetch(base+'/healthz')).status,200);
    });
    await t.test('clinical originals and correction history reject SQL mutation or truncation', async () => {
      await assert.rejects(pool.query('UPDATE clinical_records SET payload=$1 WHERE record_id=$2',[JSON.stringify({text:'overwritten'}),record]), /append-only/);
      await assert.rejects(pool.query('DELETE FROM clinical_records WHERE record_id=$1',[record]), /append-only/);
      await assert.rejects(pool.query('TRUNCATE clinical_records CASCADE'), /append-only/);
      await assert.rejects(pool.query('UPDATE chart_changes SET reason=$1',['changed reason']), /append-only/);
      await assert.rejects(pool.query('TRUNCATE chart_changes'), /append-only/);
      await assert.rejects(pool.query('TRUNCATE audit_log'), /append-only/);
    });
    await t.test('location access: own locations only, per-location records and records from other locations', async () => {
      // Calls as another signed-in user (token) without touching the administrator's token.
      const as = async (tok, method, route, body) => {
        const response = await fetch(base + route, { method,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
          body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: response.status, body: await response.json().catch(() => ({})) };
      };
      const signIn = async username => (await call('POST', '/api/auth/login', { username, password: 'Location-Test-Password-1!' })).body.token;
      const adminToken = token;
      const main = (await call('GET', '/api/locations')).body.find(l => l.is_default).location_id;
      const second = await call('POST', '/api/locations', { name: 'Test Second Site', code: 'TST2' });
      assert.equal(second.status, 201);
      const other = second.body.location_id;
      const user = async (username, locationIds) => {
        const created = await call('POST', '/api/users', { username, displayName: username, password: 'Location-Test-Password-1!', roles: ['DOCTOR'] });
        assert.equal(created.status, 201);
        const id = created.body.user_id ?? (await call('GET', '/api/users')).body.find(u => u.username === username).user_id;
        assert.equal((await call('PUT', `/api/users/${id}/locations`, { locationIds })).status, 200);
      };
      await user('loc.one', [main]);
      await user('loc.two', [main, other]);
      const one = await signIn('loc.one'), two = await signIn('loc.two');
      // A user cannot switch to a location they are not given.
      assert.equal((await as(one, 'POST', '/api/auth/location', { locationId: other })).status, 403);
      assert.equal((await as(two, 'POST', '/api/auth/location', { locationId: other })).status, 200);

      // A patient registered at the main location, with a planned session there.
      const p = (await call('POST', '/api/patients', { name: 'Test Location Patient' })).body.patient_id;
      const session = await call('POST', `/api/patients/${p}/treatment-sessions`, { status: 'PLANNED', procedureNotes: 'Test session', sessionDate: '2030-01-07' });
      assert.equal(session.status, 201, JSON.stringify(session.body));
      // Records kept per location: a session at the main location cannot be changed from the second one.
      const patched = await as(two, 'PATCH', `/api/treatment-sessions/${session.body.id}`, { status: 'CANCELLED' });
      assert.equal(patched.status, 403);
      assert.match(patched.body.error, /another location/);

      const policy = async value => assert.equal((await call('PUT', '/api/cross-location-access', { policy: value })).status, 200);
      assert.equal((await call('PUT', '/api/cross-location-access', { policy: 'NONE' })).status, 400);
      try {
        // OPEN (default): the record opens, and the audit log marks it as opened from another location.
        assert.equal((await call('GET', '/api/cross-location-access')).body.policy, 'OPEN');
        assert.equal((await as(two, 'GET', `/api/patients/${p}`)).status, 200);
        const marked = (await call('GET', '/api/audit?otherLocation=1&action=VIEW_PATIENT')).body;
        assert.ok(marked.some(e => e.username === 'loc.two' && e.details.patientId === p && e.location_name === 'Test Second Site'));
        // The search shows where the patient is registered.
        assert.ok((await as(two, 'GET', '/api/patients?q=Test%20Location%20Patient')).body[0].other_location);

        // RESTRICTED: refused for a doctor, also on a module; a Super Administrator still opens it.
        await policy('RESTRICTED');
        const refused = await as(two, 'GET', `/api/patients/${p}`);
        assert.equal(refused.status, 403);
        assert.equal(refused.body.code, 'OTHER_LOCATION');
        assert.equal((await as(two, 'GET', `/api/patients/${p}/allergies`)).status, 403);
        assert.equal((await as(one, 'GET', `/api/patients/${p}`)).status, 200, 'at the patient\'s own location');
        assert.equal((await as(adminToken, 'POST', '/api/auth/location', { locationId: other })).status, 200);
        assert.equal((await as(adminToken, 'GET', `/api/patients/${p}`)).status, 200);
        // A patient booked at the second location belongs there as well.
        const q = (await as(adminToken, 'POST', '/api/patients', { name: 'Test Location Patient Two' })).body.patient_id;
        await pool.query('UPDATE patients SET location_id=$1 WHERE patient_id=$2', [main, q]);
        const booked = await as(adminToken, 'POST', `/api/patients/${q}/appointments`, { appointmentAt: '2030-01-08T09:00:00Z', durationMinutes: 30, type: 'CONSULTATION' });
        assert.equal(booked.status, 201, JSON.stringify(booked.body));
        assert.equal((await as(two, 'GET', `/api/patients/${q}`)).status, 200);
        assert.equal((await as(adminToken, 'POST', '/api/auth/location', { locationId: main })).status, 200);

        // REASON: a reason is asked first; "Other" needs details; afterwards the record opens.
        await policy('REASON');
        const asked = await as(two, 'GET', `/api/patients/${p}/timeline`);
        assert.equal(asked.status, 403);
        assert.equal(asked.body.code, 'REASON_REQUIRED');
        assert.ok(asked.body.reasons.includes('Emergency'));
        assert.equal((await as(two, 'POST', `/api/cross-location-access/${p}`, { reason: 'Other' })).status, 400);
        assert.equal((await as(two, 'POST', `/api/cross-location-access/${p}`, { reason: 'Nope' })).status, 400);
        assert.equal((await as(two, 'POST', `/api/cross-location-access/${p}`, { reason: 'Continuing care', note: 'Test follow-up' })).status, 201);
        assert.equal((await as(two, 'GET', `/api/patients/${p}`)).status, 200);
        const given = (await call('GET', '/api/audit?action=OPEN_OTHER_LOCATION_RECORD')).body.find(e => e.username === 'loc.two');
        assert.equal(given.details.reason, 'Continuing care');
        assert.equal(given.location_name, 'Test Second Site');
        // A Super Administrator gives a reason as well (the clinic may have only administrators).
        assert.equal((await as(adminToken, 'POST', '/api/auth/location', { locationId: other })).status, 200);
        const adminAsked = await as(adminToken, 'GET', `/api/patients/${p}`);
        assert.equal(adminAsked.status, 403);
        assert.equal(adminAsked.body.code, 'REASON_REQUIRED');
        assert.equal((await as(adminToken, 'POST', `/api/cross-location-access/${p}`, { reason: 'Administration' })).status, 201);
        assert.equal((await as(adminToken, 'GET', `/api/patients/${p}`)).status, 200);
        assert.equal((await as(adminToken, 'POST', '/api/auth/location', { locationId: main })).status, 200);
        // Only the user who gave the reason is let in.
        const three = await (async () => { await user('loc.three', [main, other]); const tok = await signIn('loc.three'); await as(tok, 'POST', '/api/auth/location', { locationId: other }); return tok; })();
        assert.equal((await as(three, 'GET', `/api/patients/${p}`)).status, 403);
        // Sign-in still comes first.
        assert.equal((await fetch(base + `/api/patients/${p}`)).status, 401);
      } finally {
        token = adminToken;
        await call('POST', '/api/auth/location', { locationId: main });
        await policy('OPEN');
      }
    });
    await t.test('rooms: an appointment and a therapy session never share a room at the same time', async () => {
      const room = (await call('POST', '/api/rooms', { name: 'IT Room ' + Date.now() })).body.room_id;
      const other = (await call('POST', '/api/rooms', { name: 'IT Room B ' + Date.now() })).body.room_id;
      assert.ok(room && other);
      // Appointment times as the clinic's local time (the time zone online booking uses), like the session times.
      const at = async local => (await pool.query("SELECT ($1::timestamp AT TIME ZONE (SELECT timezone FROM integration_settings LIMIT 1)) AS t", [local])).rows[0].t.toISOString();
      const book = async (p, local, roomId, minutes = 30) => call('POST', `/api/patients/${p}/appointments`, { appointmentAt: await at(local), durationMinutes: minutes, type: 'CONSULTATION', roomId, confirmClash: true });
      const first = await book(a, '2031-03-04 10:00', room);
      assert.equal(first.status, 201);
      assert.equal(first.body.room_id, room);
      // Same room, overlapping: refused, and not something to confirm past.
      const overlap = await book(b, '2031-03-04 10:15', room);
      assert.equal(overlap.status, 409);
      assert.match(overlap.body.error, /already booked 10:00–10:30 \(appointment\)/);
      assert.ok(!overlap.body.clash);
      assert.equal((await book(b, '2031-03-04 10:15', other)).status, 201);
      const after = await book(b, '2031-03-04 10:30', room);
      assert.equal(after.status, 201);
      // A therapy session in the room during the appointment is refused, and an appointment during a session.
      const session = await call('POST', `/api/patients/${a}/treatment-sessions`, { sessionDate: '2031-03-04', startTime: '10:20', endTime: '10:40', roomId: room, status: 'PLANNED' });
      assert.equal(session.status, 409);
      assert.match(session.body.error, /\(appointment\)/);
      const planned = await call('POST', `/api/patients/${a}/treatment-sessions`, { sessionDate: '2031-03-04', startTime: '12:00', endTime: '13:00', roomId: room, status: 'PLANNED' });
      assert.equal(planned.status, 201);
      // T-08: a future session can be planned or cancelled, never done or missed ahead of its day.
      for (const status of ['COMPLETED', 'MISSED']) {
        const early = await call('PATCH', `/api/treatment-sessions/${planned.body.id}`, { status, procedureNotes: 'Test early' });
        assert.equal(early.status, 400);
        assert.match(early.body.error, /future cannot be marked done or missed/);
      }
      const doneAhead = await call('POST', `/api/patients/${a}/treatment-sessions`, { sessionDate: '2031-03-05', procedureNotes: 'Test early' });
      assert.equal(doneAhead.status, 400, 'a session without a status is recorded as done, so not on a future date');
      const during = await book(b, '2031-03-04 12:30', room);
      assert.equal(during.status, 409);
      assert.match(during.body.error, /already booked 12:00–13:00 \(therapy session\)/);
      // Moving into a taken room is refused; cancelling frees the room, and restoring is checked again.
      assert.equal((await call('PUT', `/api/appointments/${after.body.appointment_id}`, { appointmentAt: await at('2031-03-04 10:10') })).status, 409);
      assert.equal((await call('PUT', `/api/appointments/${first.body.appointment_id}`, { status: 'CANCELLED' })).status, 200);
      assert.equal((await book(b, '2031-03-04 10:00', room)).status, 201);
      assert.equal((await call('PUT', `/api/appointments/${first.body.appointment_id}`, { status: 'SCHEDULED' })).status, 409);
      // Clearing the room is always allowed; an unknown room is refused.
      assert.equal((await call('PUT', `/api/appointments/${first.body.appointment_id}`, { status: 'SCHEDULED', roomId: null })).status, 200);
      assert.equal((await book(a, '2031-03-05 09:00', '00000000-0000-0000-0000-000000000000')).status, 409);
      const list = (await call('GET', `/api/appointments?from=${await at('2031-03-04 00:00')}&to=${await at('2031-03-05 00:00')}`)).body;
      assert.ok(list.some(x => x.room_id === room && x.room_name?.startsWith('IT Room')));
      // The Room schedule lists the day's room appointments with clinic-local times.
      const day = (await call('GET', '/api/room-appointments?date=2031-03-04')).body;
      assert.ok(day.some(x => x.room_id === room && x.start_time === '10:30' && x.end_time === '11:00'));
      assert.ok(day.some(x => x.room_id === other && x.start_time === '10:15'));
      assert.equal((await call('GET', '/api/room-appointments?date=nope')).status, 400);
    });
    await t.test('investigations: requested first, cancelled only while waiting, a result given at once is saved as a result', async () => {
      const req = await call('POST', `/api/patients/${a}/investigations`, { testName: 'CBC', type: 'Blood test', reason: 'Fatigue', urgency: 'URGENT', lab: 'City lab' });
      assert.equal(req.status, 201);
      assert.equal(req.body.status, 'REQUESTED');
      assert.equal(req.body.urgency, 'URGENT');
      assert.ok(req.body.requested_date);
      assert.equal((await call('POST', `/api/patients/${a}/investigations`, { testName: 'X', urgency: 'SOON' })).status, 400);
      const done = await call('POST', `/api/patients/${a}/investigations`, { testName: 'Vitamin D', summary: '18 ng/mL' });
      assert.equal(done.body.status, 'RESULTED');
      assert.equal((await call('POST', `/api/investigations/${req.body.id}/cancel`, {})).status, 400);
      assert.equal((await call('POST', `/api/investigations/${req.body.id}/cancel`, { reason: 'Done elsewhere' })).status, 200);
      assert.equal((await call('POST', `/api/investigations/${req.body.id}/cancel`, { reason: 'Again' })).status, 409);
      assert.equal((await call('POST', `/api/investigations/${done.body.id}/cancel`, { reason: 'No' })).status, 409);
      const list = (await call('GET', `/api/patients/${a}/investigations`)).body;
      const cancelled = list.find(x => x.id === req.body.id);
      assert.equal(cancelled.status, 'CANCELLED');
      assert.equal(cancelled.cancel_reason, 'Done elsewhere');
      assert.ok(cancelled.ordered_by_name);
    });
    await t.test('clinical drafts: one per author and form, private to the author, removed when the record is signed', async () => {
      const route = `/api/patients/${a}/drafts`;
      assert.equal((await call('PUT', route + '/VITALS', { payload: { a: 1 } })).status, 400);
      assert.equal((await call('PUT', route + '/NOTE', { payload: [1] })).status, 400);
      const first = await call('PUT', route + '/INTEGRATED_CLINICAL_ASSESSMENT', { payload: { cc: 'Draft one' } });
      assert.equal(first.status, 200);
      const second = await call('PUT', route + '/INTEGRATED_CLINICAL_ASSESSMENT', { payload: { cc: 'Draft two' } });
      assert.equal(second.body.created_at, first.body.created_at);
      const mine = (await call('GET', route)).body;
      assert.equal(mine.length, 1);
      assert.equal(mine[0].payload.cc, 'Draft two');
      // Another clinician neither sees nor removes it.
      const other = await call('POST', '/api/users', { username: 'draft.doctor', displayName: 'draft.doctor', password: 'Draft-Test-Password-1!', roles: ['DOCTOR'] });
      assert.equal(other.status, 201);
      const otherToken = (await call('POST', '/api/auth/login', { username: 'draft.doctor', password: 'Draft-Test-Password-1!' })).body.token;
      const asOther = (method, path) => fetch(base + path, { method, headers: { Authorization: `Bearer ${otherToken}` } }).then(r => r.json());
      assert.deepEqual(await asOther('GET', route), []);
      assert.equal((await asOther('DELETE', route + '/INTEGRATED_CLINICAL_ASSESSMENT')).discarded, false);
      assert.equal((await call('GET', route)).body.length, 1);
      // Signing the record removes the draft; discarding is audited once.
      assert.equal((await call('POST', `/api/patients/${a}/clinical-records`, { section: 'INTEGRATED_CLINICAL_ASSESSMENT', payload: { cc: 'Signed' } })).status, 201);
      assert.equal((await call('GET', route)).body.length, 0);
      await call('PUT', route + '/NOTE', { payload: { text: 'Note draft' } });
      // Correcting an older note keeps the draft of the new one; the dashboard list shows it.
      const old = await call('POST', `/api/patients/${a}/clinical-records`, { section: 'NOTE', payload: { text: 'Old note' } });
      assert.equal(old.status, 201);
      assert.equal((await call('GET', route)).body.length, 0, 'signing a new note removes the note draft');
      await call('PUT', route + '/NOTE', { payload: { text: 'Note draft' } });
      assert.equal((await call('POST', `/api/patients/${a}/clinical-records`, { section: 'NOTE', payload: { text: 'Old note, corrected' }, amendedFrom: old.body.record_id, amendmentReason: 'Typo fixed' })).status, 201);
      assert.equal((await call('GET', route)).body.length, 1);
      const list = (await call('GET', '/api/drafts/mine')).body;
      assert.ok(list.some(d => d.patient_id === a && d.section === 'NOTE' && d.patient_name));
      assert.equal((await call('DELETE', route + '/NOTE')).body.discarded, true);
      assert.equal((await call('DELETE', route + '/NOTE')).body.discarded, false);
      const actions = (await pool.query("SELECT action, count(*)::int n FROM audit_log WHERE action IN ('START_CLINICAL_DRAFT','DISCARD_CLINICAL_DRAFT') GROUP BY action ORDER BY action")).rows;
      assert.deepEqual(actions, [{ action: 'DISCARD_CLINICAL_DRAFT', n: 1 }, { action: 'START_CLINICAL_DRAFT', n: 3 }]);
    });
    await t.test('treatment plan reviews due: latest active plan only, clinical staff only', async () => {
      const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
      const plan = (extra) => call('POST', `/api/patients/${a}/clinical-records`, { section: 'TREATMENT_PLAN', payload: { goals: 'Less pain', status: 'Active', reviewDate: soon, ...extra } });
      assert.equal((await plan({})).status, 201);
      const planRows = async (token) => {
        const r = token ? await fetch(base + '/api/reviews/due?days=14', { headers: { Authorization: `Bearer ${token}` } }).then(x => x.json()) : (await call('GET', '/api/reviews/due?days=14')).body;
        return r.filter(x => x.kind === 'PLAN' && x.patient_id === a);
      };
      const due = await planRows();
      assert.equal(due.length, 1);
      assert.equal(due[0].due_date, soon);
      assert.equal(due[0].overdue, false);
      // Reception can see review points but not clinical plans.
      assert.equal((await call('POST', '/api/users', { username: 'plan.reception', displayName: 'plan.reception', password: 'Plan-Test-Password-1!', roles: ['RECEPTION'] })).status, 201);
      const rt = (await call('POST', '/api/auth/login', { username: 'plan.reception', password: 'Plan-Test-Password-1!' })).body.token;
      assert.deepEqual(await planRows(rt), []);
      // A newer version that stops the plan (review: Stop) takes it off the list.
      assert.equal((await plan({ status: 'Completed', reviewDate: '', review: { decision: 'Stop', progress: 'Better', note: 'Goals reached' } })).status, 201);
      assert.deepEqual(await planRows(), []);
    });
    await t.test('settings overview lists each setting the user may change', async () => {
      const all = await call('GET', '/api/settings/overview');
      assert.equal(all.status, 200);
      const ids = all.body.map(x => x.id);
      for (const id of ['letterhead', 'invoice', 'document-templates', 'letter-templates', 'reviews', 'kpi', 'treatments', 'rooms', 'medicines', 'locations', 'users', 'integration', 'audit'])
        assert.ok(ids.includes(id), id);
      for (const x of all.body) assert.ok(x.title && x.summary && x.href.startsWith('/') && x.where, x.id);
      assert.match(all.body.find(x => x.id === 'reviews').summary, /^Reviews at \d/);
      // Reception sees no administrator settings.
      const rt = (await call('POST', '/api/auth/login', { username: 'plan.reception', password: 'Plan-Test-Password-1!' })).body.token;
      const rec = await fetch(base + '/api/settings/overview', { headers: { Authorization: `Bearer ${rt}` } }).then(x => x.json());
      for (const id of ['letterhead', 'invoice', 'users', 'locations', 'integration', 'kpi']) assert.ok(!rec.some(x => x.id === id), id);
      assert.equal((await fetch(base + '/api/settings/overview')).status, 401);
    });
    await t.test('a document preview is a PDF and its audit entry is kept', async () => {
      const exam = await call('POST', `/api/patients/${a}/clinical-records`, { section: 'INITIAL_EXAM', payload: { chiefComplaint: 'TEST knee pain' } });
      assert.equal(exam.status, 201, JSON.stringify(exam.body));
      const r = await fetch(base + `/api/patients/${a}/clinical-documents`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ kind: 'CLINICAL_ASSESSMENT', language: 'en', preview: true }) });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'application/pdf');
      assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
      const log = (await call('GET', '/api/audit?action=PREVIEW_CLINICAL_DOCUMENT')).body;
      assert.ok(log.some(e => e.details?.kind === 'CLINICAL_ASSESSMENT'), 'preview audit entry was rolled back');
    });
    await t.test('one patient journey: registration to discharge, each step seeing the one before', async () => {
      const ok = (r, status = 201) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
      // 1. Registration and booking.
      const p = ok(await call('POST', '/api/patients', { name: 'Journey Test Patient', phone: '+382 67 321 654' })).patient_id;
      const at = new Date(Date.now() + 60 * 60e3);
      at.setUTCSeconds(0, 0);
      const booked = ok(await call('POST', `/api/patients/${p}/appointments`, { appointmentAt: at.toISOString(), durationMinutes: 30, type: 'CONSULTATION', reason: 'Back pain', confirmClash: true }));
      const appt = booked.appointment_id;
      assert.ok(appt);
      // 2. Waiting room: expected, checked in, called in.
      const day = `/api/queue?from=${encodeURIComponent(new Date(Date.now() - 12 * 36e5).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 24 * 36e5).toISOString())}`;
      const inQueue = async () => ok(await call('GET', day), 200).appointments.find(a => a.appointment_id === appt);
      assert.equal((await inQueue()).status, 'SCHEDULED');
      ok(await call('PUT', `/api/appointments/${appt}`, { status: 'CHECKED_IN' }), 200);
      const waiting = await inQueue();
      assert.equal(waiting.status, 'CHECKED_IN');
      assert.ok(waiting.checked_in_at, 'check-in time is kept');
      ok(await call('PUT', `/api/appointments/${appt}`, { status: 'IN_CONSULTATION' }), 200);
      assert.ok((await inQueue()).consultation_started_at, 'consultation start is kept');
      // 3. Consultation: exam and assessment.
      ok(await call('POST', `/api/patients/${p}/clinical-records`, { section: 'INITIAL_EXAM', payload: { diagnosis: 'Lumbago', observations: 'Low back pain', medicines: [] } }));
      ok(await call('POST', `/api/patients/${p}/clinical-records`, { section: 'INTEGRATED_CLINICAL_ASSESSMENT', payload: { chiefComplaints: 'Low back pain', diagnosis: 'Lumbago' } }));
      // 4. Prescription (medicine and treatment) and treatment plan.
      const rx = ok(await call('POST', `/api/patients/${p}/prescriptions`, {
        medicines: [{ name: 'Journey medicine', form: 'POWDER', dose: '3 g', frequency: 'Twice daily' }],
        treatments: [{ name: 'Journey therapy', frequency: 'Daily', duration: '3 days' }] }));
      ok(await call('POST', `/api/patients/${p}/clinical-records`, { section: 'TREATMENT_PLAN', payload: { basedOn: 'Lumbago', panchakarma: 'Journey therapy daily', goals: 'Less pain' } }));
      // 5. Scheduling and delivery of a session from the prescribed treatment.
      let rec = ok(await call('GET', `/api/patients/${p}`), 200);
      const rxRow = rec.prescriptions.find(r => r.prescription_id === rx.prescription_id);
      const treatmentLine = (rxRow.treatments ?? rxRow.prescription_treatments ?? [])[0];
      assert.ok(treatmentLine?.row_id, 'the prescribed treatment is on the record: ' + JSON.stringify(rxRow).slice(0, 300));
      const today = new Date().toISOString().slice(0, 10);
      const session = ok(await call('POST', `/api/patients/${p}/treatment-sessions`, { status: 'PLANNED', sessionDate: today, prescriptionTreatmentId: treatmentLine.row_id }));
      ok(await call('PATCH', `/api/treatment-sessions/${session.id}`, { status: 'COMPLETED', procedureNotes: 'Journey therapy given' }), 200);
      // 6. Pharmacy: validate and dispense.
      const batch = ok(await call('POST', '/api/pharmacy/stock', { medicineName: 'Journey medicine', form: 'POWDER', quantity: 50, unit: 'g', batchNo: 'JRN-1' }));
      ok(await call('POST', `/api/prescriptions/${rx.prescription_id}/review`, { decision: 'VALIDATED', selfReason: 'Test: one user' }), 200);
      const line = (rxRow.medicines ?? rxRow.prescription_medicines ?? [])[0];
      ok(await call('POST', `/api/prescriptions/${rx.prescription_id}/dispense`, { items: [{ prescriptionMedicineId: line.row_id, stockId: batch.stock_id, quantity: 6 }] }), 200);
      // 7. Billing: invoice and full payment.
      const invoice = ok(await call('POST', `/api/patients/${p}/billing`, { items: [{ description: 'Consultation', quantity: 1, unitPrice: 60 }, { description: 'Journey therapy', quantity: 1, unitPrice: 45 }] }));
      const paid = ok(await call('POST', `/api/billing/${invoice.id}/payments`, { amount: invoice.total ?? 105, method: 'CASH' }));
      assert.equal(paid.status, 'PAID');
      // 8. The visit ends, then discharge.
      ok(await call('PUT', `/api/appointments/${appt}`, { status: 'COMPLETED' }), 200);
      ok(await call('POST', `/api/patients/${p}/discharge`, { admissionSummary: 'Back pain', treatmentCourse: 'Journey therapy', conditionAtDischarge: 'Improved', followupPlan: 'Review in 4 weeks' }));
      // The record holds every step.
      rec = ok(await call('GET', `/api/patients/${p}`), 200);
      const sections = rec.clinicalRecords.map(r => r.section);
      for (const s of ['INITIAL_EXAM', 'INTEGRATED_CLINICAL_ASSESSMENT', 'TREATMENT_PLAN']) assert.ok(sections.includes(s), s);
      assert.equal(rec.prescriptions.find(r => r.prescription_id === rx.prescription_id).status, 'DISPENSED');
      assert.equal(rec.appointments.find(a => a.appointment_id === appt).status, 'COMPLETED');
      const sessions = ok(await call('GET', `/api/patients/${p}/treatment-sessions`), 200);
      assert.ok(sessions.some(s => s.id === session.id && s.status === 'COMPLETED'));
      const history = ok(await call('GET', `/api/patients/${p}/dispensing`), 200);
      assert.ok(JSON.stringify(history).includes('JRN-1'), 'dispensing history shows the batch');
      assert.equal(ok(await call('GET', `/api/patients/${p}/discharge`), 200).length, 1);
      // Timeline: each entry opens in full with its history.
      const timeline = ok(await call('GET', `/api/patients/${p}/timeline`), 200);
      const apptEntry = ok(await call('GET', `/api/patients/${p}/timeline/${appt}?type=APPOINTMENT`), 200);
      assert.ok(timeline.some(e => e.event_id === appt));
      assert.ok(apptEntry.fields.some(([k]) => k === 'Checked in at'), 'arrival time shown');
      assert.deepEqual(apptEntry.history.map(h => h.action).slice(0, 1), ['CREATE_APPOINTMENT']);
      assert.ok(apptEntry.history.length >= 4, 'booking and each status step are in the history');
      assert.ok(apptEntry.history.every(h => !h.details?.patientId));
      const rxEntry = ok(await call('GET', `/api/patients/${p}/timeline/${rx.prescription_id}?type=PRESCRIPTION`), 200);
      assert.ok(rxEntry.lines.some(l => l.group === 'Dispensed' && l.text.includes('JRN-1')));
      assert.ok(!rxEntry.fields.some(([, v]) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)), 'people are named, not ids');
      assert.equal((await call('GET', `/api/patients/${p}/timeline/${appt}?type=INVOICE`)).status, 404);
      assert.equal((await call('GET', `/api/patients/${p}/timeline/not-an-id?type=APPOINTMENT`)).status, 404);
    });
    await t.test('a new patient from the intake tablet who may already be registered is flagged for staff', async () => {
      const sig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      const existing = (await call('POST', '/api/patients', { name: 'Test Dup Person', phone: '+382 67 555 123' })).body;
      const intake = await call('POST', '/api/intake-forms', { answers: { name: 'Test Dup Person', phone: '+382 67 555 123', email: 'test.dup.new@example.com' }, signature: sig });
      assert.equal(intake.status, 201, JSON.stringify(intake.body));
      let flags = (await call('GET', `/api/duplicate-flags?patientId=${intake.body.patientId}`)).body;
      assert.equal(flags.length, 1);
      assert.deepEqual(flags[0].matches.map(m => m.patient_id), [existing.patient_id]);
      assert.ok(flags[0].matches[0].reasons.includes('same phone'));
      // Email is optional (older patients may have none), but one that is given must look right.
      const noEmail = await call('POST', '/api/intake-forms', { answers: { name: 'Test No Email', phone: '+382 67 818 171' }, signature: sig });
      assert.equal(noEmail.status, 201, JSON.stringify(noEmail.body));
      assert.equal((await pool.query('SELECT email FROM patients WHERE patient_id=$1', [noEmail.body.patientId])).rows[0].email, null);
      assert.equal((await call('POST', '/api/intake-forms', { answers: { name: 'Test Bad Email', phone: '+382 67 818 172', email: 'bad@' }, signature: sig })).status, 400);
      // How often the bowels move is kept after "No" to daily movements, and dropped after "Yes".
      for (const [n, daily, kept] of [[3, 'NO', 'Once every 7 days, with medicine'], [4, 'YES', '']]) {
        const r = await call('POST', '/api/intake-forms', { answers: { name: `Test Bowels ${daily}`, phone: `+382 67 818 17${n}`, bowelDaily: daily, bowelOften: ' Once every 7 days, with medicine ' }, signature: sig });
        assert.equal(r.status, 201, JSON.stringify(r.body));
        const saved = await pool.query("SELECT payload FROM clinical_records WHERE patient_id=$1 AND section='INTAKE_FORM'", [r.body.patientId]);
        assert.equal(saved.rows[0].payload.bowelOften, kept);
      }
      // A different person: no warning.
      const other = await call('POST', '/api/intake-forms', { answers: { name: 'Test Unique Person', phone: '+382 67 999 000', email: 'test.unique@example.com' }, signature: sig });
      assert.equal((await call('GET', `/api/duplicate-flags?patientId=${other.body.patientId}`)).body.length, 0);
      // Staff settle it once; the second time is refused.
      assert.equal((await call('POST', `/api/duplicate-flags/${flags[0].flag_id}/not-duplicate`, {})).status, 200);
      assert.equal((await call('POST', `/api/duplicate-flags/${flags[0].flag_id}/not-duplicate`, {})).status, 404);
      flags = (await call('GET', `/api/duplicate-flags?patientId=${intake.body.patientId}`)).body;
      assert.equal(flags.length, 0);
      const log = (await call('GET', '/api/audit')).body.map(e => e.action);
      assert.ok(log.includes('FLAG_POSSIBLE_DUPLICATE') && log.includes('DISMISS_POSSIBLE_DUPLICATE'));
    });
    await t.test('audit log pages with a cursor and names the ids it holds', async () => {
      const p = (await call('POST', '/api/patients', { name: 'Test Audit Names', phone: '+382 67 123 456' })).body;
      await call('GET', `/api/patients/${p.patient_id}`);
      const first = (await call('GET', '/api/audit?limit=3')).body;
      assert.equal(first.length, 3);
      const next = (await call('GET', `/api/audit?limit=3&before=${first[2].audit_id}`)).body;
      assert.equal(next.length, 3);
      const seen = new Set(first.map(e => e.audit_id));
      assert.ok(next.every(e => !seen.has(e.audit_id)), 'the next page repeats no entry');
      assert.ok(Date.parse(next[0].event_time) <= Date.parse(first[2].event_time));
      const all = (await call('GET', '/api/audit?limit=6')).body.map(e => e.audit_id);
      assert.deepEqual([...first, ...next].map(e => e.audit_id), all, 'two pages equal one page of six');
      const viewed = (await call('GET', '/api/audit?action=VIEW_PATIENT')).body.find(e => e.details?.patientId === p.patient_id);
      assert.equal(viewed.refs[p.patient_id], `Test Audit Names (${p.uhid})`);
      assert.equal((await call('GET', '/api/audit?before=abc&limit=2')).body.length, 2, 'a bad cursor is ignored');
    });
    await t.test('visit-today reports where today\'s visit stands', async () => {
      const p = (await call('POST', '/api/patients', { name: 'Test Visit Bar' })).body.patient_id;
      const from = new Date(Date.now() - 12 * 3600e3).toISOString(), to = new Date(Date.now() + 12 * 3600e3).toISOString();
      const q = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      let v = (await call('GET', `/api/patients/${p}/visit-today?${q}`)).body;
      assert.equal(v.appointment, null, 'no visit yet');
      const at = new Date(Date.now() + 3600e3).toISOString();
      const appt = (await call('POST', `/api/patients/${p}/appointments`, { appointmentAt: at, durationMinutes: 30, type: 'NEW EXAM', confirmClash: true })).body;
      v = (await call('GET', `/api/patients/${p}/visit-today?${q}`)).body;
      assert.equal(v.appointment.appointment_id, appt.appointment_id);
      assert.equal(v.appointment.status, 'SCHEDULED');
      assert.deepEqual(v.exam, { initial: 0, any: 0, everInitial: false });
      assert.deepEqual(v.prescriptions, { total: 0, with_meds: 0, dispensed: 0 });
      assert.deepEqual(v.invoices, { total: 0, paid: 0 });
      assert.equal(v.discharges, 0);
      assert.equal((await call('PUT', `/api/appointments/${appt.appointment_id}`, { status: 'CHECKED_IN' })).status, 200);
      assert.equal((await call('GET', `/api/patients/${p}/visit-today?${q}`)).body.appointment.status, 'CHECKED_IN');
      assert.equal((await call('GET', `/api/patients/${p}/visit-today?from=x&to=y`)).status, 400);
    });
    await t.test('discharge with open items needs a reason and can complete the visit', async () => {
      const p = (await call('POST', '/api/patients', { name: 'Test Discharge Check' })).body.patient_id;
      const check = (await call('GET', `/api/patients/${p}/discharge-check`)).body;
      assert.deepEqual(check.open, ['exam', 'prescription', 'invoiced']);
      assert.equal(check.visit, null);
      const at = new Date(Date.now() + 3600e3).toISOString();
      const appt = (await call('POST', `/api/patients/${p}/appointments`, { appointmentAt: at, durationMinutes: 30, type: 'CONSULTATION', confirmClash: true })).body.appointment_id;
      assert.equal((await call('PUT', `/api/appointments/${appt}`, { status: 'IN_CONSULTATION' })).status, 200);
      const invoice = (await call('POST', `/api/patients/${p}/billing`, { items: [{ description: 'Consultation', quantity: 1, unitPrice: 50 }] })).body;
      const again = (await call('GET', `/api/patients/${p}/discharge-check`)).body;
      assert.deepEqual(again.open, ['exam', 'prescription', 'paid']);
      assert.equal(again.visit.appointment_id, appt);
      const refused = await call('POST', `/api/patients/${p}/discharge`, { conditionAtDischarge: 'Improved', completeVisit: true });
      assert.equal(refused.status, 409);
      assert.match(refused.body.error, /not paid/);
      const signed = await call('POST', `/api/patients/${p}/discharge`, { conditionAtDischarge: 'Improved', skipReason: 'Invoice sent to the insurer', completeVisit: true });
      assert.equal(signed.status, 201, JSON.stringify(signed.body));
      assert.equal(signed.body.visitCompleted, true);
      assert.equal((await pool.query('SELECT status FROM appointments WHERE appointment_id=$1', [appt])).rows[0].status, 'COMPLETED');
      const entry = (await call('GET', '/api/audit')).body.find(e => e.action === 'CREATE_DISCHARGE' && e.details?.skipReason === 'Invoice sent to the insurer');
      assert.deepEqual(entry.details.openItems, ['exam', 'prescription', 'paid']);
      assert.ok(invoice.id);
    });
    await t.test('an intake form for an existing patient with no date of birth or phone fills them in', async () => {
      const sig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      const p = (await call('POST', '/api/patients', { name: 'Test Blank Details' })).body;
      const r = await call('POST', '/api/intake-forms', { patientId: p.patient_id, answers: { name: 'Test Blank Details', dob: '1980-05-04', phone: '+382 67 404 171', email: 'test.blank@example.com' }, signature: sig });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      const after = (await call('GET', `/api/patients/${p.patient_id}`)).body;
      assert.equal(after.dob.slice(0, 10), '1980-05-04');
      assert.equal(after.phone, '+382 67 404 171');
      assert.equal(after.email, 'test.blank@example.com');
    });
    await t.test('the backup log drives Last backup and the overdue policy', async () => {
      const before = (await call('GET', '/api/system/health')).body.backups;
      assert.equal(before.source, 'log');
      assert.equal(before.maxAgeDays, 7);
      const day = 864e5;
      assert.equal((await call('POST', '/api/system/backups', { kind: 'RENDER_BACKUP', takenAt: new Date(Date.now() + day).toISOString(), storedWhere: 'x' })).status, 400);
      assert.equal((await call('POST', '/api/system/backups', { kind: 'MANUAL_EXPORT', takenAt: new Date().toISOString() })).status, 400);
      assert.equal((await call('POST', '/api/system/backups', { kind: 'DOWNLOAD', takenAt: new Date().toISOString(), storedWhere: 'x' })).status, 400);
      const old = await call('POST', '/api/system/backups', { kind: 'RENDER_BACKUP', takenAt: new Date(Date.now() - 10 * day).toISOString(), storedWhere: 'TEST Render', verified: true });
      assert.equal(old.status, 201, JSON.stringify(old.body));
      let h = (await call('GET', '/api/system/health')).body.backups;
      assert.equal(h.kind, 'RENDER_BACKUP');
      assert.ok((Date.now() - new Date(h.latest).getTime()) / 36e5 > h.maxAgeHours, 'ten days is overdue at 7');
      let row = (await call('GET', '/api/settings/overview')).body.find(x => x.id === 'backups');
      assert.match(row.warning, /10 days old/);
      // A restore drill is recorded but is not a backup.
      assert.equal((await call('POST', '/api/system/backups', { kind: 'RESTORE_DRILL', takenAt: new Date().toISOString(), storedWhere: 'TEST laptop', verified: true })).status, 201);
      h = (await call('GET', '/api/system/health')).body.backups;
      assert.equal(h.kind, 'RENDER_BACKUP');
      assert.ok(h.lastDrill);
      assert.equal((await call('PUT', '/api/system/backup-policy', { maxAgeDays: 0 })).status, 400);
      assert.equal((await call('PUT', '/api/system/backup-policy', { maxAgeDays: 14 })).body.maxAgeDays, 14);
      row = (await call('GET', '/api/settings/overview')).body.find(x => x.id === 'backups');
      assert.equal(row.warning, null);
      assert.deepEqual((await call('GET', '/api/system/backups')).body.entries.map(e => e.kind), ['RESTORE_DRILL', 'RENDER_BACKUP']);
      const rt = (await call('POST', '/api/auth/login', { username: 'plan.reception', password: 'Plan-Test-Password-1!' })).body.token;
      assert.equal((await fetch(base + '/api/system/backups', { headers: { Authorization: `Bearer ${rt}` } })).status, 403);
      await call('PUT', '/api/system/backup-policy', { maxAgeDays: 7 });
    });
    await t.test('backup download is for Super Administrators with a long passphrase', async () => {
      const post = (token, body) => fetch(base + '/api/system/backup', { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
      assert.equal((await post(null, { passphrase: 'TEST passphrase 2026' })).status, 401);
      const rt = (await call('POST', '/api/auth/login', { username: 'plan.reception', password: 'Plan-Test-Password-1!' })).body.token;
      assert.equal((await post(rt, { passphrase: 'TEST passphrase 2026' })).status, 403);
      const short = await call('POST', '/api/system/backup', { passphrase: 'short' });
      assert.equal(short.status, 400);
      assert.match(short.body.error, /12 characters/);
      assert.equal((await call('POST', '/api/system/backup', {})).status, 400);
    });
    await t.test('speech therapy and neuro-rehabilitation sessions keep their own fields', async () => {
      const route = `/api/patients/${a}/treatment-sessions`;
      const speech = await call('POST', route, { treatmentName: 'Speech therapy', procedureNotes: 'Articulation drills', sessionType: 'SPEECH_THERAPY',
        details: { speechArea: 'Speech / articulation', performance: ' /s/ in words 80% ', painBefore: 5, asanas: 'not speech' } });
      assert.equal(speech.status, 201, JSON.stringify(speech.body));
      assert.equal(speech.body.session_type, 'SPEECH_THERAPY');
      assert.deepEqual(speech.body.details, { speechArea: 'Speech / articulation', performance: '/s/ in words 80%' });
      const neuro = await call('POST', route, { treatmentName: 'Neuro-rehabilitation', procedureNotes: 'Gait training', sessionType: 'NEURO_REHAB',
        details: { condition: 'Hemiparesis after stroke', assistance: 'Moderate assistance', balanceGait: 'Walks 10 m with quad stick' } });
      assert.equal(neuro.status, 201, JSON.stringify(neuro.body));
      assert.equal(neuro.body.details.assistance, 'Moderate assistance');
      // Values outside the lists are refused.
      assert.equal((await call('POST', route, { treatmentName: 'X', procedureNotes: 'x', sessionType: 'NEURO_REHAB', details: { assistance: 'A little' } })).status, 400);
      assert.equal((await call('POST', route, { treatmentName: 'X', procedureNotes: 'x', sessionType: 'SPEECH_THERAPY', details: { speechArea: 'Singing' } })).status, 400);
      assert.equal((await call('POST', route, { treatmentName: 'X', procedureNotes: 'x', sessionType: 'MUSIC' })).status, 400);
      // Reports: sessions by type per therapist, and the neuro-rehab assistance level first → last.
      const made = await call('POST', '/api/users', { username: 'neuro.therapist', displayName: 'neuro.therapist', password: 'Neuro-Test-Password-1!', roles: ['PHYSIOTHERAPIST'] });
      assert.equal(made.status, 201);
      const me = made.body.user_id ?? (await call('GET', '/api/users')).body.find(u => u.username === 'neuro.therapist').user_id;
      const here = (await call('GET', '/api/locations')).body.find(l => l.is_default).location_id;
      assert.equal((await call('PUT', `/api/users/${me}/locations`, { locationIds: [here] })).status, 200);
      const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      for (const [n, assistance] of [[3, 'Maximal assistance'], [1, 'Minimal assistance']]) {
        const r = await call('POST', route, { treatmentName: 'Gait training', procedureNotes: 'x', sessionType: 'NEURO_REHAB', therapistId: me, sessionDate: day(n), startTime: '10:00', endTime: '11:00', details: { assistance } });
        assert.equal(r.status, 201, JSON.stringify(r.body));
      }
      assert.equal((await call('POST', route, { treatmentName: 'Speech', procedureNotes: 'x', sessionType: 'SPEECH_THERAPY', therapistId: me, sessionDate: day(1), startTime: '12:00', endTime: '12:45' })).status, 201);
      const rep = (await call('GET', `/api/reports/kpis?from=${day(7)}&to=${day(0)}`)).body;
      const mine = rep.therapists.find(x => x.user_id === me);
      assert.equal(mine.neuro, 2);
      assert.equal(mine.speech, 1);
      assert.deepEqual(rep.neuroRehab, { patients: 1, improved: 1, same: 0, worse: 0 });
      // T-14: each KPI says what it was worked out from; an administrator (no clinical role) who writes a prescription
      // is not counted as a clinician.
      assert.ok(rep.kpis.length && rep.kpis.every(k => typeof k.basis === 'string' && k.basis && 'smallSample' in k), JSON.stringify(rep.kpis));
      const adminOnly = await call('POST', '/api/users', { username: 'kpi.admin', displayName: 'Test KPI Admin', password: 'Kpi-Admin-Password-1!', roles: ['SUPER_ADMIN'] });
      assert.equal(adminOnly.status, 201, JSON.stringify(adminOnly.body));
      const adminId = adminOnly.body.user_id ?? (await call('GET', '/api/users')).body.find(u => u.username === 'kpi.admin').user_id;
      assert.equal((await call('PUT', `/api/users/${adminId}/locations`, { locationIds: [here] })).status, 200);
      const adminTok = (await call('POST', '/api/auth/login', { username: 'kpi.admin', password: 'Kpi-Admin-Password-1!' })).body.token;
      const wrote = await fetch(base + `/api/patients/${a}/prescriptions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
        body: JSON.stringify({ medicines: [{ name: 'Test KPI tablet', dose: '1 tablet', frequency: 'Once daily' }] }) });
      assert.equal(wrote.status, 201, await wrote.text());
      const after = (await call('GET', `/api/reports/kpis?from=${day(7)}&to=${day(0)}`)).body;
      assert.ok(!after.clinicians.some(c => c.user_id === adminId), 'an administrator is not a clinician');
      // Leave a single Super Administrator again: the permission smoke suite checks the last one cannot be demoted.
      await pool.query('DELETE FROM user_roles WHERE user_id=$1', [adminId]);
      await pool.query('UPDATE users SET active=false WHERE user_id=$1', [adminId]).catch(() => {});
    });
    await t.test('prescribed treatments: sessions counted from frequency and days, booked from the prescription', async () => {
      const rx = await call('POST', `/api/patients/${a}/prescriptions`, { treatments: [
        { name: 'Rx Abhyanga', frequency: 'Twice daily', duration: '3 days' },
        { name: 'Rx Nasya', frequency: 'As required', duration: '7 days' }] });
      assert.equal(rx.status, 201);
      const lines = async () => (await call('GET', `/api/patients/${a}/prescribed-treatments`)).body;
      let mine = (await lines()).filter(l => l.prescription_id === rx.body.prescription_id);
      const abhy = mine.find(l => l.treatment_name === 'Rx Abhyanga'), nasya = mine.find(l => l.treatment_name === 'Rx Nasya');
      assert.equal(abhy.prescribed, 6);
      assert.equal(abhy.remaining, 6);
      assert.equal(nasya.prescribed, null);
      const book = (id, body) => call('POST', `/api/prescription-treatments/${id}/book`, body);
      const start = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      // Twice daily needs two times, in order.
      assert.equal((await book(abhy.row_id, { startDate: start, times: ['09:00'], durationMinutes: 60 })).status, 400);
      assert.equal((await book(abhy.row_id, { startDate: start, times: ['14:00', '09:00'], durationMinutes: 60 })).status, 400);
      assert.equal((await book(abhy.row_id, { startDate: start, times: ['09:00', '14:00'], durationMinutes: 60, sessions: 7 })).status, 409);
      const first = await book(abhy.row_id, { startDate: start, times: ['09:00', '14:00'], durationMinutes: 60, sessions: 4 });
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.equal(first.body.booked, 4);
      const rows = (await pool.query("SELECT to_char(session_date,'YYYY-MM-DD') d, to_char(start_time,'HH24:MI') t, treatment_name, status FROM treatment_sessions WHERE prescription_treatment_id=$1 ORDER BY 1,2", [abhy.row_id])).rows;
      assert.deepEqual(rows.map(r => r.t), ['09:00', '14:00', '09:00', '14:00']);
      assert.equal(new Set(rows.map(r => r.d)).size, 2);
      assert.ok(rows.every(r => r.status === 'PLANNED' && r.treatment_name === 'Rx Abhyanga'));
      mine = (await lines()).find(l => l.row_id === abhy.row_id);
      assert.equal(mine.planned, 4);
      assert.equal(mine.remaining, 2);
      // The Dashboard's "Treatments to schedule" lists the line while sessions are still to book.
      const due = (await call('GET', '/api/treatments/to-schedule')).body.treatments;
      assert.equal(due.find(l => l.row_id === abhy.row_id).remaining, 2);
      assert.ok(due.some(l => l.row_id === nasya.row_id));
      // The rest by default; then nothing is left.
      assert.equal((await book(abhy.row_id, { startDate: start, times: ['10:00', '16:00'], durationMinutes: 45 })).body.booked, 2);
      assert.equal((await book(abhy.row_id, { startDate: start, times: ['10:00', '16:00'], durationMinutes: 45 })).status, 400);
      assert.ok(!(await call('GET', '/api/treatments/to-schedule')).body.treatments.some(l => l.row_id === abhy.row_id));
      // "As required": the number of sessions must be given.
      assert.equal((await book(nasya.row_id, { startDate: start, times: ['11:00'], durationMinutes: 30 })).status, 400);
      assert.equal((await book(nasya.row_id, { startDate: start, times: ['11:00'], durationMinutes: 30, sessions: 2 })).body.booked, 2);
      const actions = (await pool.query("SELECT count(*)::int n FROM audit_log WHERE action='BOOK_PRESCRIBED_SESSIONS'")).rows[0].n;
      assert.equal(actions, 3);
    });
    await t.test('prescribed programme: the doctor prescribes it, staff enrol from the prescription once', async () => {
      const prog = await call('POST', '/api/programmes', { name: 'Rx 3-day programme', days: 3, items: [{ treatmentName: 'Rx Swedana', dayFrom: 1, dayTo: 3, startTime: '08:00', durationMinutes: 30 }] });
      assert.equal(prog.status, 201, JSON.stringify(prog.body));
      const pid = prog.body.programme_id;
      const start = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
      // A programme alone is a prescription; a bad programme or date is refused.
      assert.equal((await call('POST', `/api/patients/${a}/prescriptions`, {})).status, 400);
      assert.equal((await call('POST', `/api/patients/${a}/prescriptions`, { programme: { programmeId: pid, startDate: '01-02-2027' } })).status, 400);
      assert.equal((await call('POST', `/api/patients/${a}/prescriptions`, { programme: { programmeId: '00000000-0000-0000-0000-000000000000' } })).status, 404);
      const rx = await call('POST', `/api/patients/${a}/prescriptions`, { programme: { programmeId: pid, startDate: start, notes: 'after the scan' } });
      assert.equal(rx.status, 201, JSON.stringify(rx.body));
      const saved = () => call('GET', `/api/patients/${a}`).then(r => r.body.prescriptions.find(p => p.prescription_id === rx.body.prescription_id));
      let p = await saved();
      assert.equal(p.programme_name, 'Rx 3-day programme');
      assert.equal(p.programme_days, 3);
      assert.equal(p.programme_start, start);
      assert.equal(p.programme_notes, 'after the scan');
      assert.equal(p.programme_enrolment_id, null);
      const toSchedule = async () => (await call('GET', '/api/treatments/to-schedule')).body;
      assert.ok((await toSchedule()).programmes.some(x => x.prescription_id === rx.body.prescription_id));
      // Enrolling from it books the sessions and links the two; a second enrolment is refused.
      const en = await call('POST', `/api/patients/${a}/programmes`, { programmeId: pid, startDate: start, prescriptionId: rx.body.prescription_id });
      assert.equal(en.status, 201, JSON.stringify(en.body));
      assert.equal(en.body.booked, 3);
      assert.equal((await call('POST', `/api/patients/${a}/programmes`, { programmeId: pid, startDate: start, prescriptionId: rx.body.prescription_id })).status, 409);
      p = await saved();
      assert.ok(p.programme_enrolment_id);
      assert.ok(!(await toSchedule()).programmes.some(x => x.prescription_id === rx.body.prescription_id));
      const list = (await call('GET', `/api/patients/${a}/programmes`)).body;
      assert.equal(list.find(e => e.enrolment_id === p.programme_enrolment_id).prescription_id, rx.body.prescription_id);
      // Another patient's prescription cannot be used.
      assert.equal((await call('POST', `/api/patients/${b}/programmes`, { programmeId: pid, startDate: start, prescriptionId: rx.body.prescription_id })).status, 404);
      // The same patient in the same programme on overlapping dates is refused; after it ends, or for another patient, it is fine.
      const day = n => new Date(Date.parse(start) + n * 864e5).toISOString().slice(0, 10);
      const twin = await call('POST', `/api/patients/${a}/programmes`, { programmeId: pid, startDate: day(1) });
      assert.equal(twin.status, 409, JSON.stringify(twin.body));
      assert.match(twin.body.error, /already enrolled in Rx 3-day programme from \d\d\.\d\d\.\d{4} to \d\d\.\d\d\.\d{4}/);
      const later = await call('POST', `/api/patients/${a}/programmes`, { programmeId: pid, startDate: day(3) });
      assert.equal(later.status, 201, JSON.stringify(later.body));
      assert.equal((await call('POST', `/api/patients/${b}/programmes`, { programmeId: pid, startDate: start })).status, 201);
      // A cancelled enrolment does not block enrolling again on those dates.
      assert.equal((await call('PATCH', `/api/patient-programmes/${later.body.enrolment.enrolment_id}`, { status: 'CANCELLED' })).status, 200);
      assert.equal((await call('POST', `/api/patients/${a}/programmes`, { programmeId: pid, startDate: day(4) })).status, 201);
      // A room clash says whose session holds the room: this patient's own or another patient's (without a name).
      const room = (await call('POST', '/api/rooms', { name: 'IT Retreat room ' + Date.now() })).body.room_id;
      const roomProg = (name, therapy) => call('POST', '/api/programmes', { name, days: 1, items: [{ treatmentName: therapy, dayFrom: 1, dayTo: 1, startTime: '15:00', durationMinutes: 60, roomId: room }] }).then(r => r.body.programme_id);
      const first = await call('POST', `/api/patients/${a}/programmes`, { programmeId: await roomProg('Rx room programme A', 'Rx Abhyanga'), startDate: day(20) });
      assert.equal(first.body.conflicts.length, 0, JSON.stringify(first.body));
      const withRoom = { body: { programme_id: await roomProg('Rx room programme B', 'Rx Shirodhara') } };
      const mine = await call('POST', `/api/patients/${a}/programmes`, { programmeId: withRoom.body.programme_id, startDate: day(20) });
      assert.match(mine.body.conflicts[0].problem, /already booked 15:00–16:00 by this patient's other session \(Rx Abhyanga\)/);
      const theirs = await call('POST', `/api/patients/${b}/programmes`, { programmeId: withRoom.body.programme_id, startDate: day(20) });
      assert.match(theirs.body.conflicts[0].problem, /already booked 15:00–16:00 by another patient \(Rx Abhyanga\)/);
      // The planned room was taken, so another free room at the location was used: booked with a room, nothing to fix.
      assert.match(theirs.body.conflicts[0].problem, /^.+ used instead: /);
      assert.equal(theirs.body.conflicts[0].moved, true);
      assert.equal(theirs.body.conflicts[0].gap, false);
      const got = (await pool.query('SELECT room_id FROM treatment_sessions WHERE enrolment_id=$1', [theirs.body.enrolment.enrolment_id])).rows[0];
      assert.ok(got.room_id && got.room_id !== room);
      // No free room left (the planned room's department has no other room): the enrolment is refused, nothing booked.
      const dept = (await call('POST', '/api/departments', { name: 'IT Solo dept ' + Date.now() })).body.department_id;
      const solo = (await call('POST', '/api/rooms', { name: 'IT Solo room ' + Date.now(), departmentId: dept })).body.room_id;
      const soloProg = (await call('POST', '/api/programmes', { name: 'Rx solo programme', days: 2, items: [{ treatmentName: 'Rx Nasyam', dayFrom: 1, dayTo: 2, startTime: '09:00', durationMinutes: 30, roomId: solo }] })).body.programme_id;
      assert.equal((await call('POST', `/api/patients/${a}/programmes`, { programmeId: soloProg, startDate: day(30) })).status, 201);
      const refused = await call('POST', `/api/patients/${b}/programmes`, { programmeId: soloProg, startDate: day(30) });
      assert.equal(refused.status, 409, JSON.stringify(refused.body));
      assert.match(refused.body.error, /^Already booked on \d\d\.\d\d\.\d{4}: .+ is already booked 09:00–09:30 by another patient \(Rx Nasyam\) \(and 1 more session\)\. Nothing was booked/);
      assert.ok(!(await call('GET', `/api/patients/${b}/programmes`)).body.some(e => e.programme_id === soloProg));
      // A dry run answers the same way and keeps nothing; another start time moves the day's plan and fits.
      const dry = await call('POST', `/api/patients/${b}/programmes/check`, { programmeId: soloProg, startDate: day(30) });
      assert.equal(dry.status, 409);
      assert.match(dry.body.error, /^Already booked on .+ Choose another start date, time, therapist or room/);
      const dryLater = await call('POST', `/api/patients/${b}/programmes/check`, { programmeId: soloProg, startDate: day(30), startTime: '11:00' });
      // The check validates like an enrolment (no programme: refused).
      assert.equal(typeof (await call('POST', `/api/patients/${b}/programmes/check`, {})).body.error, 'string');
      assert.equal(dryLater.status, 200, JSON.stringify(dryLater.body));
      assert.equal(dryLater.body.dryRun, true);
      assert.equal(dryLater.body.booked, 2);
      assert.ok(!(await call('GET', `/api/patients/${b}/programmes`)).body.some(e => e.programme_id === soloProg));
      assert.equal((await call('POST', `/api/patients/${b}/programmes`, { programmeId: soloProg, startDate: day(30), startTime: '23:50' })).status, 400);
      const atEleven = await call('POST', `/api/patients/${b}/programmes`, { programmeId: soloProg, startDate: day(30), startTime: '11:00' });
      assert.equal(atEleven.status, 201, JSON.stringify(atEleven.body));
      const times = (await pool.query("SELECT to_char(start_time,'HH24:MI') AS s, to_char(end_time,'HH24:MI') AS e FROM treatment_sessions WHERE enrolment_id=$1", [atEleven.body.enrolment.enrolment_id])).rows;
      assert.deepEqual(times.map(x => `${x.s}-${x.e}`), ['11:00-11:30', '11:00-11:30']);
    });
    await t.test('medicine master: one active entry per name, formulation and strength; import from stock', async () => {
      assert.equal((await call('POST', '/api/medicines', { form: 'POWDER' })).status, 400);
      assert.equal((await call('POST', '/api/medicines', { name: 'Med X', form: 'SYRUP' })).status, 400);
      const m = await call('POST', '/api/medicines', { name: 'Med Triphala', form: 'POWDER', strength: '5 g', unit: 'g', ingredients: 'Haritaki, Bibhitaki, Amalaki', category: 'Churna' });
      assert.equal(m.status, 201, JSON.stringify(m.body));
      assert.equal(m.body.ingredients, 'Haritaki, Bibhitaki, Amalaki');
      // Same name, formulation and strength (any case) is refused; another formulation is a separate medicine.
      assert.equal((await call('POST', '/api/medicines', { name: 'med triphala', form: 'POWDER', strength: '5 G' })).status, 409);
      assert.equal((await call('POST', '/api/medicines', { name: 'Med Triphala', form: 'TABLET', strength: '500 mg' })).status, 201);
      const up = await call('PATCH', `/api/medicines/${m.body.medicine_id}`, { name: 'Med Triphala', form: 'POWDER', strength: '5 g', unit: 'g', ingredients: 'Haritaki (Terminalia chebula)' });
      assert.equal(up.body.ingredients, 'Haritaki (Terminalia chebula)');
      // Archived: hidden from the list, and the same medicine can be added again.
      assert.equal((await call('PATCH', `/api/medicines/${m.body.medicine_id}`, { active: false })).body.active, false);
      assert.ok(!(await call('GET', '/api/medicines')).body.some(x => x.medicine_id === m.body.medicine_id));
      assert.ok((await call('GET', '/api/medicines?all=1')).body.some(x => x.medicine_id === m.body.medicine_id));
      assert.equal((await call('POST', '/api/medicines', { name: 'Med Triphala', form: 'POWDER', strength: '5 g' })).status, 201);
      // Import adds a stock medicine once and links its batches.
      const st = await call('POST', '/api/pharmacy/stock', { medicineName: 'Med Imported Vati', form: 'Tablet', quantity: 10, unit: 'tab' });
      assert.equal(st.status, 201, JSON.stringify(st.body));
      const imp = await call('POST', '/api/medicines/import', {});
      assert.equal(imp.status, 200);
      assert.ok(imp.body.added >= 1);
      assert.equal((await call('POST', '/api/medicines/import', {})).body.added, 0);
      const vati = (await call('GET', '/api/medicines')).body.find(x => x.name === 'Med Imported Vati');
      assert.equal(vati.form, 'TABLET');
      assert.equal(vati.unit, 'tab');
      assert.equal(vati.stock_batches, 1);
      const linked = (await pool.query('SELECT medicine_id FROM pharmacy_stock WHERE medicine_name=$1', ['Med Imported Vati'])).rows[0].medicine_id;
      assert.equal(linked, vati.medicine_id);
      // A stock batch chosen from the list is linked to it and shows its ingredients; an unknown medicine is refused.
      assert.equal((await call('POST', '/api/pharmacy/stock', { medicineName: 'X', medicineId: '00000000-0000-0000-0000-000000000000', quantity: 1 })).status, 400);
      const tri = (await call('GET', '/api/medicines')).body.find(x => x.name === 'Med Triphala' && x.form === 'TABLET');
      await call('PATCH', `/api/medicines/${tri.medicine_id}`, { name: 'Med Triphala', form: 'TABLET', strength: '500 mg', ingredients: 'Triphala extract' });
      const batch = await call('POST', '/api/pharmacy/stock', { medicineId: tri.medicine_id, medicineName: 'Med Triphala', form: 'Herbal tablets', quantity: 50 });
      assert.equal(batch.status, 201, JSON.stringify(batch.body));
      assert.equal(batch.body.medicine_id, tri.medicine_id);
      const listed = (await call('GET', '/api/pharmacy/stock')).body.find(x => x.stock_id === batch.body.stock_id);
      assert.equal(listed.medicine_ingredients, 'Triphala extract');
      // Editing the batch without choosing again keeps the link.
      assert.equal((await call('PUT', `/api/pharmacy/stock/${batch.body.stock_id}`, { medicineName: 'Med Triphala', quantity: 50 })).body.medicine_id, tri.medicine_id);
      // A batch already linked to the list is not imported again, even when its own details differ.
      assert.equal((await call('POST', '/api/medicines/import', {})).body.added, 0);
      const actions = (await pool.query("SELECT action FROM audit_log WHERE table_name='medicine_master'")).rows.map(r => r.action);
      for (const act of ['CREATE_MEDICINE', 'UPDATE_MEDICINE', 'ARCHIVE_MEDICINE', 'IMPORT_MEDICINES']) assert.ok(actions.includes(act), act);
    });
    await t.test('U-11: voiding needs a reason and no money taken; removals keep a reason and can be undone', async () => {
      const lastAudit = async action => (await pool.query('SELECT details FROM audit_log WHERE action=$1 ORDER BY audit_id DESC LIMIT 1', [action])).rows[0]?.details;
      const inv = (await call('POST', `/api/patients/${a}/billing`, { items: [{ description: 'Void test', quantity: 1, unitPrice: 20 }] })).body;
      assert.equal((await call('PUT', `/api/billing/${inv.id}`, { status: 'VOID' })).status, 400);
      assert.equal((await call('PUT', `/api/billing/${inv.id}`, { status: 'VOID', reason: 'no' })).status, 400);
      const voided = await call('PUT', `/api/billing/${inv.id}`, { status: 'VOID', reason: 'Entered twice by mistake' });
      assert.equal(voided.status, 200);
      assert.equal((await lastAudit('UPDATE_INVOICE_STATUS')).reason, 'Entered twice by mistake');
      const paidInv = (await call('POST', `/api/patients/${a}/billing`, { items: [{ description: 'Paid void test', quantity: 1, unitPrice: 30 }] })).body;
      assert.equal((await call('POST', `/api/billing/${paidInv.id}/payments`, { amount: 10, method: 'CASH' })).status, 201);
      const blocked = await call('PUT', `/api/billing/${paidInv.id}`, { status: 'VOID', reason: 'Patient changed mind' });
      assert.equal(blocked.status, 409);
      assert.match(blocked.body.error, /Refund the payment first/);

      const stock = (await call('POST', '/api/pharmacy/stock', { medicineName: 'Undo medicine', quantity: 5 })).body;
      assert.equal((await call('DELETE', `/api/pharmacy/stock/${stock.stock_id}`, { reason: 'Wrong batch' })).status, 200);
      assert.equal((await lastAudit('DELETE_STOCK')).reason, 'Wrong batch');
      assert.equal((await call('POST', `/api/pharmacy/stock/${stock.stock_id}/restore`)).status, 200);
      assert.equal((await pool.query('SELECT active FROM pharmacy_stock WHERE stock_id=$1', [stock.stock_id])).rows[0].active, true);
      assert.equal((await call('POST', `/api/pharmacy/stock/${stock.stock_id}/restore`)).status, 404);

      const tr = (await call('POST', '/api/treatment-master', { name: 'Undo therapy', rate: 10, practitioner: 'Therapist', precautions: 'Check the skin first' })).body;
      // An edit that leaves out the safety note and practitioner keeps them; an empty value clears them.
      const kept = (await call('PUT', `/api/treatment-master/${tr.treatment_id}`, { name: 'Undo therapy', rate: 12 })).body;
      assert.deepEqual([kept.precautions, kept.practitioner, Number(kept.rate)], ['Check the skin first', 'Therapist', 12]);
      const changed = (await call('PUT', `/api/treatment-master/${tr.treatment_id}`, { name: 'Undo therapy', rate: 12, precautions: '' })).body;
      assert.deepEqual([changed.precautions, changed.practitioner], [null, 'Therapist']);
      assert.equal((await call('DELETE', `/api/treatment-master/${tr.treatment_id}`)).status, 200);
      assert.equal((await call('POST', `/api/treatment-master/${tr.treatment_id}/restore`)).status, 200);
      assert.equal((await pool.query('SELECT active FROM treatment_master WHERE treatment_id=$1', [tr.treatment_id])).rows[0].active, true);

      const prog = (await call('POST', '/api/programmes', { name: 'Undo programme', days: 1, items: [{ treatmentName: 'Undo therapy', dayFrom: 1, dayTo: 1, startTime: '08:00', durationMinutes: 30 }] })).body;
      assert.equal((await call('PUT', `/api/programmes/${prog.programme_id}`, { active: false })).status, 200);
      assert.equal((await call('PUT', `/api/programmes/${prog.programme_id}`, { active: true })).status, 200);
      assert.equal((await pool.query('SELECT active FROM programmes WHERE programme_id=$1', [prog.programme_id])).rows[0].active, true);

      const p1 = (await call('POST', '/api/herbal-products', { code: 'UNDO-1', name: 'Undo powder', productType: 'POWDER' })).body;
      assert.equal((await call('DELETE', `/api/herbal-products/${p1.id}`)).status, 200);
      assert.equal((await call('POST', `/api/herbal-products/${p1.id}/restore`)).status, 200);
      assert.equal((await call('DELETE', `/api/herbal-products/${p1.id}`)).status, 200);
      assert.equal((await call('POST', '/api/herbal-products', { code: 'UNDO-1', name: 'Undo powder', productType: 'POWDER' })).status, 201);
      assert.equal((await call('POST', `/api/herbal-products/${p1.id}/restore`)).status, 409);
    });
    await t.test('investigation results: date and content required, report from the same patient, reviewed by a doctor once', async () => {
      const inv = (await call('POST', `/api/patients/${a}/investigations`, { testName: 'Lipid profile' })).body;
      const route = `/api/investigations/${inv.id}`;
      assert.equal((await call('POST', route + '/review', {})).status, 409);
      assert.equal((await call('POST', route + '/result', { summary: 'x' })).status, 400);
      assert.equal((await call('POST', route + '/result', { resultDate: '2026-01-05' })).status, 400);
      assert.equal((await call('POST', route + '/result', { resultDate: '2999-01-01', summary: 'x' })).status, 400);
      const form = new FormData(); form.append('file', new Blob(['lipid report'], { type: 'text/plain' }), 'lipids.txt');
      const upload = await fetch(base + `/api/patients/${a}/documents`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      assert.equal(upload.status, 201);
      const own = (await pool.query("SELECT id FROM documents WHERE patient_id=$1 AND file_name='lipids.txt'", [a])).rows[0].id;
      const other = (await pool.query('SELECT id FROM documents WHERE patient_id=$1 LIMIT 1', [b])).rows[0].id;
      assert.equal((await call('POST', route + '/result', { resultDate: '2026-01-05', summary: 'x', documentId: other })).status, 400);
      const saved = await call('POST', route + '/result', { resultDate: '2026-01-05', summary: 'LDL 4.2 mmol/L', abnormal: true, documentId: own });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.status, 'RESULTED');
      assert.equal(saved.body.abnormal_flag, true);
      assert.equal((await call('POST', route + '/result', { resultDate: '2026-01-05', summary: 'LDL 4.1 mmol/L', abnormal: true, documentId: own })).status, 200);
      // A nurse may enter results but not review them.
      const nurse = await call('POST', '/api/users', { username: 'inv.nurse', displayName: 'inv.nurse', password: 'Investigation-Test-Password-1!', roles: ['NURSE'] });
      assert.equal(nurse.status, 201);
      const nurseToken = (await call('POST', '/api/auth/login', { username: 'inv.nurse', password: 'Investigation-Test-Password-1!' })).body.token;
      const asNurse = await fetch(base + route + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${nurseToken}` }, body: '{}' });
      assert.equal(asNurse.status, 403);
      assert.equal((await call('POST', route + '/review', { note: 'Diet advice; repeat in 3 months' })).status, 200);
      assert.equal((await call('POST', route + '/review', {})).status, 409);
      assert.equal((await call('POST', route + '/result', { resultDate: '2026-01-05', summary: 'changed' })).status, 409);
      const row = (await call('GET', `/api/patients/${a}/investigations`)).body.find(x => x.id === inv.id);
      assert.equal(row.status, 'REVIEWED');
      assert.equal(row.result_summary, 'LDL 4.1 mmol/L');
      assert.equal(row.review_note, 'Diet advice; repeat in 3 months');
      assert.equal(row.document_file_name, 'lipids.txt');
      assert.ok(row.reviewed_by_name && row.result_by_name);
      // The dashboard list: open requests and results only, results to review first; reviewed and cancelled ones are gone.
      const second = (await call('POST', `/api/patients/${a}/investigations`, { testName: 'TSH' })).body;
      const third = (await call('POST', `/api/patients/${a}/investigations`, { testName: 'HbA1c' })).body;
      assert.equal((await call('POST', `/api/investigations/${third.id}/result`, { resultDate: '2026-01-06', summary: '6.1%' })).status, 200);
      const pending = await call('GET', '/api/investigations/pending');
      assert.equal(pending.status, 200);
      const ids = pending.body.map(x => x.id);
      assert.ok(!ids.includes(inv.id));
      assert.ok(ids.indexOf(third.id) < ids.indexOf(second.id));
      assert.equal(pending.body.find(x => x.id === third.id).status, 'RESULTED');
      assert.equal(pending.body.find(x => x.id === second.id).mine, true);
      assert.ok(pending.body.every(x => ['REQUESTED', 'RESULTED'].includes(x.status)));
      const actions = (await pool.query("SELECT action FROM audit_log WHERE action IN ('RECORD_INVESTIGATION_RESULT','CORRECT_INVESTIGATION_RESULT','REVIEW_INVESTIGATION')")).rows.map(r => r.action).sort();
      assert.deepEqual(actions, ['CORRECT_INVESTIGATION_RESULT', 'RECORD_INVESTIGATION_RESULT', 'RECORD_INVESTIGATION_RESULT', 'REVIEW_INVESTIGATION']);
    });
    await t.test('all 15 roles pass the end-to-end permission smoke suite', async () => {
      const smoke = spawn(process.execPath, ['role-smoke.mjs'], { cwd: import.meta.dirname,
        env: { ...process.env, BASE_URL: base, SMOKE_ADMIN_USER: 'regression', SMOKE_ADMIN_PASSWORD: 'Regression-Only-Password!' },
        stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      smoke.stdout.on('data', b => { output += b; });
      smoke.stderr.on('data', b => { output += b; });
      const [code] = await once(smoke, 'exit');
      assert.equal(code, 0, output);
      t.diagnostic(output.trim().split('\n').at(-1));
    });
  } finally {
    if (child && child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
    if (pool) await pool.end();
    await database.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
