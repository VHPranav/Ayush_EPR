// Payments, refunds, daily receipts and financial summaries. An invoice is paid by one or more payments (cash, card,
// bank transfer…); Finance can pay money back as a refund. Everything is kept per location.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';

export const METHODS = ['CASH', 'CARD', 'BANK', 'OTHER'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const round2 = n => Math.round(n * 100) / 100;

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

  // POST /api/billing/:id/refunds { amount, method, reason }: money paid back (Finance only), at most what was paid.
  app.post('/api/billing/:id/refunds', auth, requirePerm('billing.refund'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const m = await accountMoney(c, req.params.id);
    if (!m) return res.status(404).json({ error: 'Invoice not found' });
    const amount = readAmount(b.amount);
    if (!amount) return res.status(400).json({ error: 'Give the amount to refund' });
    if (!METHODS.includes(b.method)) return res.status(400).json({ error: 'Choose how the money is paid back' });
    const reason = text(b.reason, 500);
    if (!reason) return res.status(400).json({ error: 'Give the reason for the refund' });
    const refundable = round2(m.paid - m.refunded);
    if (amount > refundable + 0.004) return res.status(400).json({ error: refundable > 0 ? `At most ${refundable.toFixed(2)} can be refunded` : 'Nothing has been paid on this invoice' });
    const r = await recordReceipt(c, req, m.account, { kind: 'REFUND', amount, method: b.method, reference: text(b.reference, 200), reason });
    await audit(req, 'RECORD_REFUND', 'receipts', r.receipt_id, m.account.patient_id, { invoice: m.account.invoice_number, amount, method: b.method, reason });
    res.status(201).json({ receipt: r, balance: round2(m.balance + amount) });
  }));

  // GET /api/finance/daily?date=YYYY-MM-DD: the day's payments and refunds at this location, with totals per method.
  app.get('/api/finance/daily', auth, requirePerm('billing.read'), async (req, res) => {
    const date = String(req.query.date || '');
    if (!DATE.test(date)) return res.status(400).json({ error: 'Give a date as YYYY-MM-DD' });
    const { rows } = await pool.query(
      `SELECT r.receipt_id, r.receipt_number, r.kind, r.amount, r.method, r.reference, r.reason, r.received_at, ba.invoice_number, p.name AS patient_name, p.uhid, u.display_name AS created_by_name
         FROM receipts r JOIN billing_accounts ba ON ba.id=r.account_id JOIN patients p ON p.patient_id=r.patient_id LEFT JOIN users u ON u.user_id=r.created_by
        WHERE r.location_id=$1 AND r.received_at >= $2::date AND r.received_at < $2::date + 1 ORDER BY r.received_at`, [req.auth.location_id, date]);
    const byMethod = Object.fromEntries(METHODS.map(m => [m, { payments: 0, refunds: 0 }]));
    let payments = 0, refunds = 0;
    for (const r of rows) {
      const a = Number(r.amount);
      if (r.kind === 'PAYMENT') { payments += a; byMethod[r.method].payments += a; } else { refunds += a; byMethod[r.method].refunds += a; }
    }
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_DAILY_RECEIPTS', tableName: 'receipts', req, details: { date } });
    res.json({ date, receipts: rows, totals: { payments: round2(payments), refunds: round2(refunds), net: round2(payments - refunds), byMethod } });
  });

  // GET /api/finance/summary?from=&to=: invoiced, received, refunded and owed at this location, by category and month.
  app.get('/api/finance/summary', auth, requirePerm('reports.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    const loc = req.auth.location_id;
    const [inv, rec, owed, cats, months, methods] = await Promise.all([
      pool.query(`SELECT count(*)::int AS invoices, COALESCE(sum(total),0)::float AS invoiced, COALESCE(sum(discount),0)::float AS discounts, COALESCE(sum(tax),0)::float AS tax
                    FROM billing_accounts WHERE location_id=$1 AND status<>'VOID' AND account_date BETWEEN $2 AND $3`, [loc, from, to]),
      pool.query(`SELECT COALESCE(sum(amount) FILTER (WHERE kind='PAYMENT'),0)::float AS received, COALESCE(sum(amount) FILTER (WHERE kind='REFUND'),0)::float AS refunded,
                         count(*) FILTER (WHERE kind='REFUND')::int AS refund_count
                    FROM receipts WHERE location_id=$1 AND received_at >= $2::date AND received_at < $3::date + 1`, [loc, from, to]),
      // What is still owed today on invoices that are not void (whatever their date).
      pool.query(`SELECT count(*)::int AS invoices, COALESCE(sum(ba.total - COALESCE(x.paid,0) + COALESCE(x.refunded,0)),0)::float AS owed
                    FROM billing_accounts ba LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE kind='PAYMENT') AS paid, sum(amount) FILTER (WHERE kind='REFUND') AS refunded FROM receipts WHERE account_id=ba.id) x ON true
                   WHERE ba.location_id=$1 AND ba.status='OPEN'`, [loc]),
      pool.query(`SELECT COALESCE(NULLIF(bi.category,''),'Other') AS category, COALESCE(sum(bi.amount + COALESCE(bi.vat_amount,0)),0)::float AS amount, COALESCE(sum(bi.quantity),0)::float AS quantity
                    FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id
                   WHERE ba.location_id=$1 AND ba.status<>'VOID' AND ba.account_date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 2 DESC`, [loc, from, to]),
      pool.query(`SELECT to_char(m,'YYYY-MM') AS month,
                         (SELECT COALESCE(sum(total),0)::float FROM billing_accounts WHERE location_id=$1 AND status<>'VOID' AND date_trunc('month',account_date)=m) AS invoiced,
                         (SELECT COALESCE(sum(CASE WHEN kind='PAYMENT' THEN amount ELSE -amount END),0)::float FROM receipts WHERE location_id=$1 AND date_trunc('month',received_at)=m) AS received
                    FROM generate_series(date_trunc('month',$2::date), date_trunc('month',$3::date), interval '1 month') m ORDER BY m`, [loc, from, to]),
      pool.query(`SELECT method, COALESCE(sum(CASE WHEN kind='PAYMENT' THEN amount ELSE -amount END),0)::float AS net
                    FROM receipts WHERE location_id=$1 AND received_at >= $2::date AND received_at < $3::date + 1 GROUP BY method ORDER BY 2 DESC`, [loc, from, to]),
    ]);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_FINANCIAL_SUMMARY', tableName: 'receipts', req, details: { from, to } });
    res.json({ from, to, ...inv.rows[0], ...rec.rows[0], net: round2(rec.rows[0].received - rec.rows[0].refunded), owed: owed.rows[0], categories: cats.rows, months: months.rows, methods: methods.rows });
  });
}
