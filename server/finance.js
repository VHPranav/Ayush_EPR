// Payments, deposits, refunds, daily receipts and financial summaries. An invoice is paid by one or more payments (cash,
// card, bank transfer, or from the patient's deposit). A deposit is money paid in advance (DEP n/year). Money paid back
// (a refund on an invoice, or the return of a deposit) is first requested and then approved by another person with the
// billing.refund permission. Everything is kept per location.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

export const METHODS = ['CASH', 'CARD', 'BANK', 'OTHER'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const round2 = n => Math.round(n * 100) / 100;
// Ageing groups for money still owed, by days since the invoice date.
const AGE_BUCKETS = [{ key: '0-30', label: '0–30 days', max: 30 }, { key: '31-60', label: '31–60 days', max: 60 },
  { key: '61-90', label: '61–90 days', max: 90 }, { key: '90+', label: 'Over 90 days', max: Infinity }];

/** Total, paid, refunded and what is still owed on an invoice (locked for the rest of the transaction). */
export async function accountMoney(c, accountId) {
  const a = (await c.query('SELECT * FROM billing_accounts WHERE id=$1 FOR UPDATE', [accountId])).rows[0];
  if (!a) return null;
  const s = (await c.query(
    `SELECT COALESCE(sum(amount) FILTER (WHERE kind='PAYMENT'),0)::float AS paid, COALESCE(sum(amount) FILTER (WHERE kind='REFUND'),0)::float AS refunded
       FROM receipts WHERE account_id=$1`, [accountId])).rows[0];
  const total = Number(a.total) || 0;
  return { account: a, total, paid: s.paid, refunded: s.refunded, balance: round2(total - s.paid + s.refunded) };
}

/** Records a payment or refund with the next receipt number (R n/year). */
export async function recordReceipt(c, req, account, { kind, amount, method, reference, reason, receivedAt }) {
  const year = new Date().getFullYear();
  const seq = (await c.query(`INSERT INTO receipt_year_sequence(year,last_number) VALUES($1,1)
    ON CONFLICT(year) DO UPDATE SET last_number=receipt_year_sequence.last_number+1 RETURNING last_number`, [year])).rows[0].last_number;
  const r = (await c.query(
    `INSERT INTO receipts(receipt_number,account_id,patient_id,location_id,kind,amount,method,reference,reason,received_at,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::timestamptz,now()),$11) RETURNING *`,
    [`${kind === 'REFUND' ? 'RF' : 'R'} ${seq}/${year}`, account.id, account.patient_id, account.location_id, kind, amount, method, reference || null, reason || null, receivedAt || null, req.auth.user_id])).rows[0];
  return r;
}

/** What a patient has on deposit at a location (locked for the rest of the transaction when `lock`). */
export async function depositBalance(c, patientId, locationId, lock = false) {
  if (lock) await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`deposit:${patientId}:${locationId}`]);
  const r = (await c.query(`SELECT COALESCE(sum(CASE kind WHEN 'DEPOSIT' THEN amount ELSE -amount END),0)::float AS balance
    FROM deposit_entries WHERE patient_id=$1 AND location_id=$2`, [patientId, locationId])).rows[0];
  return round2(r.balance);
}

/** Next deposit number: DEP n/year for money in, DR n/year for a deposit returned. */
async function depositNumber(c, prefix) {
  const year = new Date().getFullYear();
  const seq = (await c.query(`INSERT INTO deposit_year_sequence(year,last_number) VALUES($1,1)
    ON CONFLICT(year) DO UPDATE SET last_number=deposit_year_sequence.last_number+1 RETURNING last_number`, [year])).rows[0].last_number;
  return `${prefix} ${seq}/${year}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const readAmount = v => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 1e9 ? round2(n) : null;
};

export function registerFinance({ app, pool, auth, audit }) {
  // GET /api/billing/:id/receipts: payments and refunds of one invoice.
  app.get('/api/billing/:id/receipts', auth, requirePerm('billing.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT r.*, u.display_name AS created_by_name FROM receipts r LEFT JOIN users u ON u.user_id=r.created_by WHERE r.account_id=$1 ORDER BY r.received_at, r.created_at`, [req.params.id]);
    res.json(rows);
  });

  // POST /api/billing/:id/payments { amount, method, reference? }: money received; the invoice is paid once nothing is owed.
  app.post('/api/billing/:id/payments', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const m = await accountMoney(c, req.params.id);
    if (!m) return res.status(404).json({ error: 'Invoice not found' });
    if (m.account.status === 'VOID') return res.status(409).json({ error: 'This invoice was voided' });
    const amount = readAmount(b.amount);
    if (!amount) return res.status(400).json({ error: 'Give the amount received' });
    if (!METHODS.includes(b.method)) return res.status(400).json({ error: 'Choose how it was paid' });
    if (amount > m.balance + 0.004) return res.status(400).json({ error: `Only ${m.balance.toFixed(2)} is still owed on this invoice` });
    const r = await recordReceipt(c, req, m.account, { kind: 'PAYMENT', amount, method: b.method, reference: text(b.reference, 200) });
    const paidUp = round2(m.balance - amount) <= 0;
    if (paidUp && m.account.status !== 'PAID') await c.query("UPDATE billing_accounts SET status='PAID' WHERE id=$1", [m.account.id]);
    await audit(req, 'RECORD_PAYMENT', 'receipts', r.receipt_id, m.account.patient_id, { invoice: m.account.invoice_number, amount, method: b.method });
    res.status(201).json({ receipt: r, status: paidUp ? 'PAID' : m.account.status, balance: round2(m.balance - amount) });
  }));

  // ── Money paid back: request, then a second person approves ──────────────────
  /** Refund requests still waiting on an invoice (their amount is held back from what can still be requested). */
  const pendingOnInvoice = async (c, accountId) => Number((await c.query(
    "SELECT COALESCE(sum(amount),0)::float AS n FROM refund_requests WHERE account_id=$1 AND status='REQUESTED'", [accountId])).rows[0].n);
  const pendingOnDeposit = async (c, patientId, locationId) => Number((await c.query(
    "SELECT COALESCE(sum(amount),0)::float AS n FROM refund_requests WHERE kind='DEPOSIT_RETURN' AND patient_id=$1 AND location_id=$2 AND status='REQUESTED'", [patientId, locationId])).rows[0].n);
  const readRequest = (b, what) => {
    const amount = readAmount(b.amount);
    if (!amount) return { error: `Give the amount to ${what}` };
    if (!METHODS.includes(b.method)) return { error: 'Choose how the money is paid back' };
    const reason = text(b.reason, 500);
    if (!reason || reason.length < 3) return { error: `Give the reason to ${what}` };
    return { amount, method: b.method, reason, reference: text(b.reference, 200) };
  };

  // POST /api/billing/:id/refunds { amount, method, reason }: asks for money to be paid back on an invoice, at most what
  // was paid less refunds already made or waiting. Nothing is paid until another person approves it.
  app.post('/api/billing/:id/refunds', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const m = await accountMoney(c, req.params.id);
    if (!m) return res.status(404).json({ error: 'Invoice not found' });
    if (m.account.location_id !== req.auth.location_id) return res.status(403).json({ error: 'This invoice is at another location' });
    const r = readRequest(req.body || {}, 'refund');
    if (r.error) return res.status(400).json({ error: r.error });
    const refundable = round2(m.paid - m.refunded - await pendingOnInvoice(c, m.account.id));
    if (r.amount > refundable + 0.004) return res.status(400).json({ error: refundable > 0 ? `At most ${refundable.toFixed(2)} can be refunded (including requests still waiting)` : 'Nothing can be refunded on this invoice' });
    const q = (await c.query(`INSERT INTO refund_requests(kind,account_id,patient_id,location_id,amount,method,reference,reason,requested_by)
      VALUES('INVOICE_REFUND',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [m.account.id, m.account.patient_id, m.account.location_id, r.amount, r.method, r.reference, r.reason, req.auth.user_id])).rows[0];
    await audit(req, 'REQUEST_REFUND', 'refund_requests', q.request_id, m.account.patient_id, { invoice: m.account.invoice_number, amount: r.amount, method: r.method, reason: r.reason });
    res.status(201).json({ request: q });
  }));

  // ── Deposits ────────────────────────────────────────────────────────────────
  // GET /api/patients/:id/deposits: balance at this location and every entry (deposits, use on invoices, returns).
  app.get('/api/patients/:id/deposits', auth, requirePerm('billing.read'), async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Patient not found' });
    const [balance, entries, pending] = await Promise.all([
      depositBalance(pool, req.params.id, req.auth.location_id),
      pool.query(`SELECT d.*, ba.invoice_number, r.receipt_number, u.display_name AS created_by_name FROM deposit_entries d
        LEFT JOIN billing_accounts ba ON ba.id=d.account_id LEFT JOIN receipts r ON r.receipt_id=d.receipt_id LEFT JOIN users u ON u.user_id=d.created_by
        WHERE d.patient_id=$1 AND d.location_id=$2 ORDER BY d.created_at DESC`, [req.params.id, req.auth.location_id]),
      pendingOnDeposit(pool, req.params.id, req.auth.location_id),
    ]);
    res.json({ balance, pendingReturns: pending, entries: entries.rows });
  });

  // POST /api/patients/:id/deposits { amount, method, reference?, note? }: money paid in advance.
  app.post('/api/patients/:id/deposits', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!UUID.test(req.params.id) || !(await c.query('SELECT 1 FROM patients WHERE patient_id=$1', [req.params.id])).rowCount) return res.status(404).json({ error: 'Patient not found' });
    const amount = readAmount(b.amount);
    if (!amount) return res.status(400).json({ error: 'Give the amount received' });
    if (!METHODS.includes(b.method)) return res.status(400).json({ error: 'Choose how it was paid' });
    await depositBalance(c, req.params.id, req.auth.location_id, true);
    const d = (await c.query(`INSERT INTO deposit_entries(entry_number,patient_id,location_id,kind,amount,method,reference,note,created_by)
      VALUES($1,$2,$3,'DEPOSIT',$4,$5,$6,$7,$8) RETURNING *`,
      [await depositNumber(c, 'DEP'), req.params.id, req.auth.location_id, amount, b.method, text(b.reference, 200), text(b.note, 500), req.auth.user_id])).rows[0];
    await audit(req, 'RECEIVE_DEPOSIT', 'deposit_entries', d.entry_id, req.params.id, { number: d.entry_number, amount, method: b.method });
    res.status(201).json({ entry: d, balance: await depositBalance(c, req.params.id, req.auth.location_id) });
  }));

  // POST /api/billing/:id/apply-deposit { amount }: pays (part of) an invoice from the patient's deposit at its location.
  app.post('/api/billing/:id/apply-deposit', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const m = await accountMoney(c, req.params.id);
    if (!m) return res.status(404).json({ error: 'Invoice not found' });
    if (m.account.status === 'VOID') return res.status(409).json({ error: 'This invoice was voided' });
    const amount = readAmount(req.body?.amount);
    if (!amount) return res.status(400).json({ error: 'Give the amount to take from the deposit' });
    if (amount > m.balance + 0.004) return res.status(400).json({ error: `Only ${m.balance.toFixed(2)} is still owed on this invoice` });
    const available = round2(await depositBalance(c, m.account.patient_id, m.account.location_id, true) - await pendingOnDeposit(c, m.account.patient_id, m.account.location_id));
    if (amount > available + 0.004) return res.status(400).json({ error: available > 0 ? `Only ${available.toFixed(2)} is available on deposit` : 'The patient has no deposit here' });
    const r = await recordReceipt(c, req, m.account, { kind: 'PAYMENT', amount, method: 'DEPOSIT', reference: null });
    await c.query(`INSERT INTO deposit_entries(patient_id,location_id,kind,amount,account_id,receipt_id,created_by) VALUES($1,$2,'APPLIED',$3,$4,$5,$6)`,
      [m.account.patient_id, m.account.location_id, amount, m.account.id, r.receipt_id, req.auth.user_id]);
    const paidUp = round2(m.balance - amount) <= 0;
    if (paidUp && m.account.status !== 'PAID') await c.query("UPDATE billing_accounts SET status='PAID' WHERE id=$1", [m.account.id]);
    await audit(req, 'APPLY_DEPOSIT', 'receipts', r.receipt_id, m.account.patient_id, { invoice: m.account.invoice_number, amount });
    res.status(201).json({ receipt: r, status: paidUp ? 'PAID' : m.account.status, balance: round2(m.balance - amount) });
  }));

  // POST /api/patients/:id/deposits/return { amount, method, reason }: asks to pay back unused deposit (needs approval).
  app.post('/api/patients/:id/deposits/return', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Patient not found' });
    const r = readRequest(req.body || {}, 'return the deposit');
    if (r.error) return res.status(400).json({ error: r.error });
    const available = round2(await depositBalance(c, req.params.id, req.auth.location_id, true) - await pendingOnDeposit(c, req.params.id, req.auth.location_id));
    if (r.amount > available + 0.004) return res.status(400).json({ error: available > 0 ? `At most ${available.toFixed(2)} of the deposit can be returned (including requests still waiting)` : 'The patient has no deposit to return here' });
    const q = (await c.query(`INSERT INTO refund_requests(kind,patient_id,location_id,amount,method,reference,reason,requested_by)
      VALUES('DEPOSIT_RETURN',$1,$2,$3,$4,$5,$6,$7) RETURNING *`, [req.params.id, req.auth.location_id, r.amount, r.method, r.reference, r.reason, req.auth.user_id])).rows[0];
    await audit(req, 'REQUEST_DEPOSIT_RETURN', 'refund_requests', q.request_id, req.params.id, { amount: r.amount, method: r.method, reason: r.reason });
    res.status(201).json({ request: q });
  }));

  // ── Approving money paid back ───────────────────────────────────────────────
  const REQUEST_SELECT = `SELECT q.*, ba.invoice_number, p.name AS patient_name, p.uhid, ru.display_name AS requested_by_name, du.display_name AS decided_by_name,
      r.receipt_number, d.entry_number AS deposit_entry_number
    FROM refund_requests q JOIN patients p ON p.patient_id=q.patient_id LEFT JOIN billing_accounts ba ON ba.id=q.account_id
    LEFT JOIN users ru ON ru.user_id=q.requested_by LEFT JOIN users du ON du.user_id=q.decided_by
    LEFT JOIN receipts r ON r.receipt_id=q.receipt_id LEFT JOIN deposit_entries d ON d.entry_id=q.deposit_entry_id`;

  // GET /api/refund-requests?status=REQUESTED|ALL&patientId=: this location's requests, waiting ones first.
  app.get('/api/refund-requests', auth, requirePerm('billing.read'), async (req, res) => {
    const all = req.query.status === 'ALL';
    const patientId = UUID.test(String(req.query.patientId ?? '')) ? req.query.patientId : null;
    const { rows } = await pool.query(`${REQUEST_SELECT} WHERE q.location_id=$1 ${all ? '' : "AND q.status='REQUESTED'"} AND ($2::uuid IS NULL OR q.patient_id=$2)
      ORDER BY (q.status='REQUESTED') DESC, q.requested_at DESC LIMIT 300`, [req.auth.location_id, patientId]);
    res.json(rows);
  });

  /** Loads a waiting request at this location for a decision, or answers with the reason it cannot be decided. */
  async function openRequest(c, req, res) {
    const q = UUID.test(req.params.id) ? (await c.query('SELECT * FROM refund_requests WHERE request_id=$1 FOR UPDATE', [req.params.id])).rows[0] : null;
    if (!q || q.location_id !== req.auth.location_id) { res.status(404).json({ error: 'Request not found' }); return null; }
    if (q.status !== 'REQUESTED') { res.status(409).json({ error: `This request was already ${q.status.toLowerCase()}` }); return null; }
    return q;
  }

  // POST /api/refund-requests/:id/approve { note? }: a second person approves; the money is recorded as paid back now.
  app.post('/api/refund-requests/:id/approve', auth, requirePerm('billing.refund'), transactional(pool, async (req, res, c) => {
    const q = await openRequest(c, req, res);
    if (!q) return;
    if (q.requested_by === req.auth.user_id) return res.status(403).json({ error: 'Another person must approve a refund you asked for' });
    const amount = Number(q.amount);
    let receiptId = null, entryId = null, number;
    if (q.kind === 'INVOICE_REFUND') {
      const m = await accountMoney(c, q.account_id);
      const refundable = round2(m.paid - m.refunded);
      if (amount > refundable + 0.004) return res.status(409).json({ error: `Only ${refundable.toFixed(2)} can be refunded on this invoice now` });
      const r = await recordReceipt(c, req, m.account, { kind: 'REFUND', amount, method: q.method, reference: q.reference, reason: q.reason });
      receiptId = r.receipt_id; number = r.receipt_number;
    } else {
      const balance = await depositBalance(c, q.patient_id, q.location_id, true);
      if (amount > balance + 0.004) return res.status(409).json({ error: `Only ${balance.toFixed(2)} is on deposit now` });
      const d = (await c.query(`INSERT INTO deposit_entries(entry_number,patient_id,location_id,kind,amount,method,reference,note,created_by)
        VALUES($1,$2,$3,'RETURNED',$4,$5,$6,$7,$8) RETURNING *`,
        [await depositNumber(c, 'DR'), q.patient_id, q.location_id, amount, q.method, q.reference, q.reason, req.auth.user_id])).rows[0];
      entryId = d.entry_id; number = d.entry_number;
    }
    await c.query(`UPDATE refund_requests SET status='APPROVED', decided_by=$1, decided_at=now(), decision_note=$2, receipt_id=$3, deposit_entry_id=$4 WHERE request_id=$5`,
      [req.auth.user_id, text(req.body?.note, 500), receiptId, entryId, q.request_id]);
    await audit(req, q.kind === 'INVOICE_REFUND' ? 'APPROVE_REFUND' : 'APPROVE_DEPOSIT_RETURN', 'refund_requests', q.request_id, q.patient_id, { amount, method: q.method, number });
    res.json((await c.query(`${REQUEST_SELECT} WHERE q.request_id=$1`, [q.request_id])).rows[0]);
  }));

  // POST /api/refund-requests/:id/reject { note }: a second person refuses, saying why.
  app.post('/api/refund-requests/:id/reject', auth, requirePerm('billing.refund'), transactional(pool, async (req, res, c) => {
    const note = text(req.body?.note, 500);
    if (!note) return res.status(400).json({ error: 'Say why the request is rejected' });
    const q = await openRequest(c, req, res);
    if (!q) return;
    if (q.requested_by === req.auth.user_id) return res.status(403).json({ error: 'Withdraw your own request instead of rejecting it' });
    await c.query("UPDATE refund_requests SET status='REJECTED', decided_by=$1, decided_at=now(), decision_note=$2 WHERE request_id=$3", [req.auth.user_id, note, q.request_id]);
    await audit(req, 'REJECT_REFUND', 'refund_requests', q.request_id, q.patient_id, { amount: Number(q.amount), note });
    res.json((await c.query(`${REQUEST_SELECT} WHERE q.request_id=$1`, [q.request_id])).rows[0]);
  }));

  // POST /api/refund-requests/:id/cancel: the person who asked withdraws the request.
  app.post('/api/refund-requests/:id/cancel', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const q = await openRequest(c, req, res);
    if (!q) return;
    if (q.requested_by !== req.auth.user_id) return res.status(403).json({ error: 'Only the person who asked can withdraw the request' });
    await c.query("UPDATE refund_requests SET status='CANCELLED', decided_at=now() WHERE request_id=$1", [q.request_id]);
    await audit(req, 'CANCEL_REFUND_REQUEST', 'refund_requests', q.request_id, q.patient_id, { amount: Number(q.amount) });
    res.json((await c.query(`${REQUEST_SELECT} WHERE q.request_id=$1`, [q.request_id])).rows[0]);
  }));

  // GET /api/finance/daily?date=YYYY-MM-DD: the day's payments and refunds at this location, with totals per method.
  app.get('/api/finance/daily', auth, requirePerm('billing.read'), async (req, res) => {
    const date = String(req.query.date || '');
    if (!DATE.test(date)) return res.status(400).json({ error: 'Give a date as YYYY-MM-DD' });
    // Invoice payments and refunds, plus deposits received and returned (kind DEPOSIT / DEPOSIT_RETURN). Payments taken
    // from a deposit are listed but are not new money, so they are left out of the cash totals.
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT r.receipt_id, r.receipt_number, r.kind, r.amount, r.method, r.reference, r.reason, r.received_at, ba.invoice_number, p.name AS patient_name, p.uhid, u.display_name AS created_by_name
           FROM receipts r JOIN billing_accounts ba ON ba.id=r.account_id JOIN patients p ON p.patient_id=r.patient_id LEFT JOIN users u ON u.user_id=r.created_by
          WHERE r.location_id=$1 AND r.received_at >= $2::date AND r.received_at < $2::date + 1
         UNION ALL
         SELECT d.entry_id, d.entry_number, CASE d.kind WHEN 'DEPOSIT' THEN 'DEPOSIT' ELSE 'DEPOSIT_RETURN' END, d.amount, d.method, d.reference, d.note, d.created_at, NULL, p.name, p.uhid, u.display_name
           FROM deposit_entries d JOIN patients p ON p.patient_id=d.patient_id LEFT JOIN users u ON u.user_id=d.created_by
          WHERE d.location_id=$1 AND d.kind IN ('DEPOSIT','RETURNED') AND d.created_at >= $2::date AND d.created_at < $2::date + 1
       ) x ORDER BY received_at`, [req.auth.location_id, date]);
    const byMethod = Object.fromEntries(METHODS.map(m => [m, { payments: 0, refunds: 0 }]));
    let payments = 0, refunds = 0, fromDeposits = 0, depositsIn = 0, depositsOut = 0;
    for (const r of rows) {
      const a = Number(r.amount);
      if (r.method === 'DEPOSIT') { fromDeposits += a; continue; }
      if (r.kind === 'DEPOSIT') depositsIn += a;
      if (r.kind === 'DEPOSIT_RETURN') depositsOut += a;
      if (r.kind === 'PAYMENT' || r.kind === 'DEPOSIT') { payments += a; byMethod[r.method].payments += a; } else { refunds += a; byMethod[r.method].refunds += a; }
    }
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_DAILY_RECEIPTS', tableName: 'receipts', req, details: { date } });
    res.json({ date, receipts: rows, totals: { payments: round2(payments), refunds: round2(refunds), net: round2(payments - refunds), byMethod,
      deposits: { received: round2(depositsIn), returned: round2(depositsOut), applied: round2(fromDeposits) } } });
  });

  // GET /api/finance/discounts?from=&to=: invoices with a discount at this location in the period: how much, how (per line,
  // on the whole invoice), why and who gave it. Void invoices are left out.
  app.get('/api/finance/discounts', auth, requirePerm('reports.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    const { rows } = await pool.query(
      `SELECT ba.id, ba.invoice_number, ba.account_date, ba.issued_at, ba.subtotal::float, ba.discount::float, ba.total::float, ba.discount_reason,
              ba.invoice_discount_type, ba.invoice_discount_value::float, p.patient_id, p.name AS patient_name, p.uhid, u.display_name AS created_by_name,
              (SELECT COALESCE(sum(round(bi.quantity*bi.unit_price*bi.discount_pct/100, 2)),0)::float FROM billing_items bi WHERE bi.account_id=ba.id) AS line_discount,
              (SELECT COALESCE(sum(bi.invoice_discount),0)::float FROM billing_items bi WHERE bi.account_id=ba.id) AS whole_discount
         FROM billing_accounts ba JOIN patients p ON p.patient_id=ba.patient_id LEFT JOIN users u ON u.user_id=ba.created_by
        WHERE ba.location_id=$1 AND ba.status<>'VOID' AND ba.discount > 0 AND ba.account_date BETWEEN $2 AND $3
        ORDER BY ba.account_date DESC, ba.invoice_number DESC`, [req.auth.location_id, from, to]);
    res.json(rows);
  });

  // GET /api/finance/summary?from=&to=: invoiced, received, refunded and owed at this location, by category and month.
  app.get('/api/finance/summary', auth, requirePerm('reports.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    const loc = req.auth.location_id;
    const [inv, rec, owed, cats, months, methods, services] = await Promise.all([
      pool.query(`SELECT count(*)::int AS invoices, COALESCE(sum(total),0)::float AS invoiced, COALESCE(sum(discount),0)::float AS discounts, COALESCE(sum(tax),0)::float AS tax
                    FROM billing_accounts WHERE location_id=$1 AND status<>'VOID' AND account_date BETWEEN $2 AND $3`, [loc, from, to]),
      // Money in and out (deposits included; payments taken from a deposit are not new money).
      pool.query(`SELECT COALESCE(sum(amount) FILTER (WHERE direction='IN'),0)::float AS received, COALESCE(sum(amount) FILTER (WHERE direction='OUT'),0)::float AS refunded,
                         count(*) FILTER (WHERE direction='OUT')::int AS refund_count,
                         COALESCE(sum(amount) FILTER (WHERE source='DEPOSIT'),0)::float AS deposits_received, COALESCE(sum(amount) FILTER (WHERE source='DEPOSIT_RETURN'),0)::float AS deposits_returned,
                         (SELECT COALESCE(sum(amount),0)::float FROM receipts WHERE location_id=$1 AND method='DEPOSIT' AND kind='PAYMENT' AND received_at >= $2::date AND received_at < $3::date + 1) AS deposits_applied,
                         (SELECT COALESCE(sum(CASE kind WHEN 'DEPOSIT' THEN amount ELSE -amount END),0)::float FROM deposit_entries WHERE location_id=$1) AS deposits_held
                    FROM cash_movements WHERE location_id=$1 AND at >= $2::date AND at < $3::date + 1`, [loc, from, to]),
      // What is still owed today on invoices that are not void (whatever their date).
      pool.query(`SELECT count(*)::int AS invoices, COALESCE(sum(ba.total - COALESCE(x.paid,0) + COALESCE(x.refunded,0)),0)::float AS owed
                    FROM billing_accounts ba LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE kind='PAYMENT') AS paid, sum(amount) FILTER (WHERE kind='REFUND') AS refunded FROM receipts WHERE account_id=ba.id) x ON true
                   WHERE ba.location_id=$1 AND ba.status='OPEN'`, [loc]),
      pool.query(`SELECT COALESCE(NULLIF(bi.category,''),'Other') AS category, COALESCE(sum(bi.amount + COALESCE(bi.vat_amount,0)),0)::float AS amount, COALESCE(sum(bi.quantity),0)::float AS quantity
                    FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id
                   WHERE ba.location_id=$1 AND ba.status<>'VOID' AND ba.account_date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 2 DESC`, [loc, from, to]),
      pool.query(`SELECT to_char(m,'YYYY-MM') AS month,
                         (SELECT COALESCE(sum(total),0)::float FROM billing_accounts WHERE location_id=$1 AND status<>'VOID' AND date_trunc('month',account_date)=m) AS invoiced,
                         (SELECT COALESCE(sum(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)::float FROM cash_movements WHERE location_id=$1 AND date_trunc('month',at)=m) AS received
                    FROM generate_series(date_trunc('month',$2::date), date_trunc('month',$3::date), interval '1 month') m ORDER BY m`, [loc, from, to]),
      pool.query(`SELECT method, COALESCE(sum(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)::float AS net
                    FROM cash_movements WHERE location_id=$1 AND at >= $2::date AND at < $3::date + 1 GROUP BY method ORDER BY 2 DESC`, [loc, from, to]),
      // Income per service: invoice lines grouped by what was sold (the line's description and category).
      pool.query(`SELECT bi.description AS service, COALESCE(NULLIF(bi.category,''),'Other') AS category, count(DISTINCT ba.id)::int AS invoices,
                         COALESCE(sum(bi.quantity),0)::float AS quantity, COALESCE(sum(bi.amount + COALESCE(bi.vat_amount,0)),0)::float AS amount
                    FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id
                   WHERE ba.location_id=$1 AND ba.status<>'VOID' AND ba.account_date BETWEEN $2 AND $3
                   GROUP BY 1, 2 ORDER BY 5 DESC, 1 LIMIT 200`, [loc, from, to]),
    ]);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_FINANCIAL_SUMMARY', tableName: 'receipts', req, details: { from, to } });
    res.json({ from, to, ...inv.rows[0], ...rec.rows[0], net: round2(rec.rows[0].received - rec.rows[0].refunded), owed: owed.rows[0], categories: cats.rows, services: services.rows, months: months.rows, methods: methods.rows });
  });

  // GET /api/finance/ageing: open invoices at this location that are still owed, grouped by how old they are today
  // (days since the invoice date), oldest first.
  app.get('/api/finance/ageing', auth, requirePerm('reports.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT * FROM (
         SELECT ba.id, ba.invoice_number, ba.account_date, ba.due_date, ba.total::float AS total, p.patient_id, p.name AS patient_name, p.uhid,
                round(ba.total - COALESCE(x.paid,0) + COALESCE(x.refunded,0), 2)::float AS balance,
                (CURRENT_DATE - ba.account_date)::int AS days,
                CASE WHEN ba.due_date < CURRENT_DATE THEN (CURRENT_DATE - ba.due_date)::int ELSE 0 END AS overdue_days
           FROM billing_accounts ba JOIN patients p ON p.patient_id=ba.patient_id
           LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE kind='PAYMENT') AS paid, sum(amount) FILTER (WHERE kind='REFUND') AS refunded
                                FROM receipts WHERE account_id=ba.id) x ON true
          WHERE ba.location_id=$1 AND ba.status='OPEN'
       ) o WHERE balance > 0.004 ORDER BY account_date, invoice_number`, [req.auth.location_id]);
    const buckets = AGE_BUCKETS.map(b => ({ key: b.key, label: b.label, max: b.max, count: 0, amount: 0 }));
    for (const r of rows) {
      const b = buckets.find(x => r.days <= x.max);
      r.bucket = b.key; b.count += 1; b.amount = round2(b.amount + r.balance);
    }
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_AGEING', tableName: 'billing_accounts', req, details: { invoices: rows.length } });
    res.json({
      buckets: buckets.map(({ key, label, count, amount }) => ({ key, label, count, amount })),
      invoices: rows,
      total: round2(rows.reduce((t, r) => t + r.balance, 0)),
      overdue: round2(rows.filter(r => r.overdue_days > 0).reduce((t, r) => t + r.balance, 0)),
    });
  });
}
