// Generates the reference documents in docs/ from the code and the database, so they cannot drift:
//   docs/PERMISSIONS.md     role -> permission matrix (permissions.js)
//   docs/API.md             every API route with its permission (route declarations in server/*.js)
//   docs/DATA_DICTIONARY.md every table and column (needs DATABASE_URL pointing at an up-to-date, NON-LIVE database)
// Run: npm --prefix server run docs:generate   (DATABASE_URL=… for the data dictionary)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ROLES, PERMISSIONS, permissionsFor } from './permissions.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.join(here, '..', 'docs');
fs.mkdirSync(docs, { recursive: true });
const today = new Date().toISOString().slice(0, 10);
const header = (title, source) => `# ${title}\n\n_Generated ${today} from ${source} by \`server/gen-docs.mjs\`. Do not edit by hand: change the source and regenerate._\n\n`;

// ---- Permission matrix ------------------------------------------------------------------------------------------------
{
  const perms = Object.keys(PERMISSIONS);
  const byRole = Object.fromEntries(ALL_ROLES.map(r => [r, new Set(permissionsFor([r]))]));
  let md = header('Permission matrix', '`server/permissions.js`');
  md += 'Super Administrator has every permission. A user with several roles has the union of their permissions. The API enforces these on every request; the web app hides what a user may not use.\n\n';
  md += `| Permission | ${ALL_ROLES.map(r => r.replace(/_/g, ' ')).join(' | ')} |\n|---|${ALL_ROLES.map(() => ':-:').join('|')}|\n`;
  for (const p of perms) md += `| \`${p}\` | ${ALL_ROLES.map(r => (byRole[r].has(p) ? '●' : '')).join(' | ')} |\n`;
  md += '\n## By role\n\n';
  for (const r of ALL_ROLES) md += `- **${r.replace(/_/g, ' ')}**: ${[...byRole[r]].map(p => `\`${p}\``).join(', ') || '—'}\n`;
  fs.writeFileSync(path.join(docs, 'PERMISSIONS.md'), md);
  console.log(`docs/PERMISSIONS.md: ${perms.length} permissions x ${ALL_ROLES.length} roles`);
}

// ---- API reference ----------------------------------------------------------------------------------------------------
{
  const files = fs.readdirSync(here).filter(f => f.endsWith('.js') && !f.includes('.test.'));
  const routes = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(here, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const m = line.match(/^\s*(app|api)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/);
      if (!m) return;
      const decl = lines.slice(i, i + 3).join(' ');
      const perm = decl.match(/requirePerm\(\s*['"]([^'"]+)['"]/)?.[1];
      const authed = /\bauth\b/.test(decl.split(/async|transactional/)[0]);
      // The comment block right above the route, if any.
      const notes = [];
      for (let j = i - 1; j >= 0 && /^\s*\/\//.test(lines[j]); j--) notes.unshift(lines[j].replace(/^\s*\/\/\s?/, '').replace(/^-+.*?-+$/, '').trim());
      const p = m[1] === 'api' ? `/api/integration/v1${m[3]}` : m[3];
      routes.push({ method: m[2].toUpperCase(), path: p, access: m[1] === 'api' ? 'connector key (Waflo)' : perm ? `\`${perm}\`` : authed ? 'signed in' : 'public', file, note: notes.filter(Boolean).join(' ') });
    });
  }
  const group = r => r.path.startsWith('/api/integration/v1') ? 'Waflo connector API' : (r.path.split('/')[2] || 'other');
  routes.sort((a, b) => group(a).localeCompare(group(b)) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  let md = header('API reference', 'the route declarations in `server/*.js`');
  md += [
    'All endpoints are under `/api` and take and return JSON. Sign in with `POST /api/auth/login` and send the returned token as `Authorization: Bearer <token>`.',
    'The session carries the chosen clinic location; location-specific lists (appointments, stock, invoices…) are filtered to it.',
    'Errors are `{ "error": "message" }` with a 4xx/5xx status. Every response has an `X-Request-Id` header; server errors are logged with it (System health).',
    '"Access" is the permission needed (see PERMISSIONS.md); "signed in" means any staff session. Patient data reads and every change are written to the audit log.',
    '',
  ].join('\n\n');
  let current = '';
  for (const r of routes) {
    if (group(r) !== current) { current = group(r); md += `\n## ${current}\n\n| Method | Path | Access | Notes |\n|---|---|---|---|\n`; }
    md += `| ${r.method} | \`${r.path}\` | ${r.access} | ${r.note.replace(/\|/g, '\\|').slice(0, 300)} |\n`;
  }
  fs.writeFileSync(path.join(docs, 'API.md'), md);
  console.log(`docs/API.md: ${routes.length} routes`);
}

// ---- Data dictionary --------------------------------------------------------------------------------------------------
const TABLES = {
  allergies: 'Patient allergies and intolerances (shown as warnings).', app_settings: 'Clinic-wide settings stored as JSON by key (invoice details, review weeks, prescription text, clinical document templates…).',
  appointment_changes: 'History of every change to an appointment (time, doctor, length, status), with who and why.', appointments: 'Booked visits per patient, location and doctor; series_id groups bookings made with repeat.',
  departments: 'Clinic-wide departments (Consultation, Panchakarma, Yoga…). Staff, treatment rooms and treatments can belong to one.',
  user_departments: 'Which departments each staff member belongs to.',
  treatment_location_unavailable: 'Services (treatment master entries) that a location does not offer; every other service is offered everywhere.',
  calendar_blocks: 'Staff time on the calendar that is not a patient visit (meeting, lunch) for one doctor/therapist or the whole clinic; it blocks bookings and online slots.',
  assessment_scales: 'Scored scales used to track progress (pain, sleep, WHO-5…), with ranges.', audit_log: 'Append-only log of who read or changed what, when and from where.',
  billing_accounts: 'Invoices: number/series, status, totals, location.', billing_items: 'Lines of an invoice.', care_plans: 'Care plans and goals.',
  chart_changes: 'Correction history of patient demographics, allergies and problems.', clinical_notes: 'Older free-text notes (kept for history).',
  clinical_records: 'Signed clinical records: assessments, notes, vitals, with versions.', clinical_drafts: 'Unsigned drafts of the structured clinical forms, saved automatically; one per patient, form and author; removed when the record is signed.', discharge_summaries: 'Discharge summaries.',
  dispensing_items: 'Batches and quantities handed over per prescription line (stock ledger).', doctor_availability: 'Online-booking settings per doctor (speciality, fee).',
  doctor_hours: 'Weekly working hours per doctor.', doctor_leave: 'Leave and absences of doctors.', documents: 'Uploaded patient files (metadata; files are in document storage).',
  encounters: 'Visits (OPD/IPD) that clinical entries attach to.', enquiries: 'Enquiries and leads before registration.', exam_results: 'Results of examination templates.',
  exam_templates: 'Configurable examination forms.', herbal_products: 'Herbal product catalogue.', integration_idempotency: 'Waflo API idempotency keys.',
  integration_keys: 'Waflo connector keys (hashed).', integration_outbox: 'Events waiting for / delivered to Waflo.', integration_settings: 'Waflo integration settings and clinic currency.',
  investigations: 'Lab and imaging orders and results.', invoice_series_sequence: 'Invoice number counter per series and year.', invoice_year_sequence: 'Invoice number counter per year (main series).',
  letters: 'Letters written for patients.', locations: 'Clinic locations (Montenegro, London…), invoice series prefix.', medication_administration: 'Medicines given to in-patients.',
  medication_reconciliation: 'Medicines the patient already takes.', medicine_master: 'Medicine catalogue.', outcomes: 'Outcome measures and scale scores, with timepoints.',
  patient_alerts: 'Red flags and alerts on a patient, until resolved.', patient_contacts: 'Next of kin and other contacts.', patient_number_sequence: 'Patient number counter.',
  patient_privacy: 'Patient contact and data-sharing preferences (GDPR).', patient_problems: 'Problem list / diagnoses.', patient_programmes: 'Programmes and retreats sold to a patient.',
  portal_links: 'Private expiring links for the patient portal (only a hash of the token is stored).',
  patient_merges: 'Requests to merge a duplicate patient record into another, with reason, second-person approval and what moved.',
  programme_reviews: 'Doctor reviews of a running programme: day, tolerance, progress, decision (continue, modify, stop) and the session changes it made. Append-only.',
  purchase_orders: 'Orders to suppliers (PO n/year): supplier, dates, status from ordered to received, closed or cancelled with a reason.',
  purchase_order_items: 'Lines of a purchase order: medicine, quantity ordered and quantity received so far.',
  purchase_order_year_sequence: 'Last purchase order number used in each year.',
  deposit_entries: 'Patient deposit money (append-only): deposits taken (DEP n/year), amounts used on invoices, and deposits paid back (DR n/year).',
  refund_requests: 'Refunds and deposit returns waiting for a second person to approve; who asked, who decided and when.',
  deposit_year_sequence: 'Last deposit and deposit-return number used in each year.',
  stock_adjustments: 'Append-only ledger of stock write-offs and corrections (expired, damaged, lost, returned, count corrections, batch edits) with reason, quantity before and after, and who made it.',
  patients: 'Registered patients (demographics). Not updated directly: changes go through corrections.', payments: 'Older payment records.',
  pharmacy_stock: 'Medicine batches in stock per location (expiry, quantity, supplier).', prescription_medicines: 'Medicines on a prescription.',
  prescription_treatments: 'Therapies on a prescription.', prescriptions: 'Prescriptions.', programme_items: 'Contents of a programme.', programmes: 'Retreats and treatment programmes.',
  purchase_items: 'Lines of a stock purchase (receipt from a supplier).', purchase_year_sequence: 'Purchase number counter.', purchases: 'Stock purchases from suppliers.',
  receipt_year_sequence: 'Receipt number counter.', receipts: 'Payments and refunds received against invoices.', referrals: 'Referrals in and out.',
  resource_blocks: 'Room/therapist blocks in the schedule.', review_points: 'Planned progress reviews (2/4/12 weeks…).', roles: 'Staff roles.',
  schema_migrations: 'Applied database migrations and checksums.', sessions: 'Staff sign-in sessions (location, expiry).', suppliers: 'Suppliers of medicines and products.',
  system_errors: 'Error log for monitoring (server failures and browser errors), kept 90 days.', treatment_location_prices: 'Treatment prices that differ at a location.',
  treatment_master: 'Treatments and therapies with standard prices.', treatment_rooms: 'Therapy rooms.', treatment_sessions: 'Therapy sessions given.',
  backup_log: 'Backups taken or checked, and restore drills (System health).', duplicate_flags: 'Possible duplicate patients found after registration (intake tablet), until merged or marked not a duplicate.',
  uhid_year_sequence: 'Older patient-number counter.', user_locations: 'Which locations a user works at.', user_roles: 'Roles of each user.', users: 'Staff accounts.',
};

if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const cols = (await c.query(`SELECT c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default
      FROM information_schema.columns c JOIN information_schema.tables t ON t.table_name=c.table_name AND t.table_schema=c.table_schema
      WHERE c.table_schema='public' AND t.table_type='BASE TABLE' ORDER BY c.table_name, c.ordinal_position`)).rows;
    const fks = (await c.query(`SELECT tc.table_name, kcu.column_name, ccu.table_name AS ref_table, ccu.column_name AS ref_column
      FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.table_schema=tc.table_schema
      JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.table_schema=tc.table_schema
      WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public'`)).rows;
    const pks = new Set((await c.query(`SELECT tc.table_name, kcu.column_name FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.table_schema=tc.table_schema
      WHERE tc.constraint_type='PRIMARY KEY' AND tc.table_schema='public'`)).rows.map(r => `${r.table_name}.${r.column_name}`));
    const fk = new Map(fks.map(r => [`${r.table_name}.${r.column_name}`, `${r.ref_table}.${r.ref_column}`]));
    const tables = [...new Set(cols.map(r => r.table_name))];
    let md = header('Data dictionary', 'the database schema (migrations applied)');
    md += 'Every table in the EPR database. Times are `timestamptz` (stored in UTC, shown in the clinic time zone); dates are calendar dates; money is `numeric(12,2)` in the clinic currency. PK = primary key, → = references.\n\n';
    md += `## Tables\n\n${tables.map(t => `- [\`${t}\`](#${t}): ${TABLES[t] ?? ''}`).join('\n')}\n`;
    for (const t of tables) {
      md += `\n### ${t}\n\n${TABLES[t] ?? ''}\n\n| Column | Type | Null | Default | Key |\n|---|---|---|---|---|\n`;
      for (const r of cols.filter(x => x.table_name === t)) {
        const type = r.data_type === 'USER-DEFINED' || r.data_type === 'ARRAY' ? r.udt_name : r.data_type;
        const key = [pks.has(`${t}.${r.column_name}`) ? 'PK' : '', fk.has(`${t}.${r.column_name}`) ? `→ ${fk.get(`${t}.${r.column_name}`)}` : ''].filter(Boolean).join(' ');
        md += `| ${r.column_name} | ${type} | ${r.is_nullable === 'YES' ? 'yes' : ''} | ${(r.column_default ?? '').replace(/\|/g, '\\|').slice(0, 60)} | ${key} |\n`;
      }
    }
    fs.writeFileSync(path.join(docs, 'DATA_DICTIONARY.md'), md);
    const undocumented = tables.filter(t => !TABLES[t]);
    console.log(`docs/DATA_DICTIONARY.md: ${tables.length} tables${undocumented.length ? ` (add a description in gen-docs.mjs for: ${undocumented.join(', ')})` : ''}`);
  } finally {
    await c.end();
  }
} else {
  console.log('DATA_DICTIONARY.md skipped: set DATABASE_URL to a non-live database with all migrations applied.');
}
