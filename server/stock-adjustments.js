// Stock adjustments and the pharmacist's review of a prescription before it is dispensed.
// - Adjustments: write-offs (expired, damaged, lost, returned to the supplier) and corrections, each with a reason code,
//   kept in the append-only stock_adjustments ledger with the quantity before and after.
// - Review: the pharmacist validates a prescription (or queries it with the prescriber) before it can be dispensed.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { finiteNumber } from './validation.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Reasons that take stock out, put it back, or can go either way. BATCH_EDIT is written by an edit of the batch. */
export const OUT_REASONS = ['EXPIRED', 'DAMAGED', 'LOST', 'RETURNED_TO_SUPPLIER'];
export const IN_REASONS = ['FOUND', 'PATIENT_RETURN'];
export const EITHER_REASONS = ['COUNT_CORRECTION', 'OTHER'];
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Writes one ledger row for a change in a batch's quantity. Call inside the transaction that changed it. */
export async function recordAdjustment(c, { stockId, locationId, before, after, reason, note, userId }) {
  const change = Math.round((Number(after) - Number(before)) * 1000) / 1000;
  if (!change) return null;
  const { rows } = await c.query(
    `INSERT INTO stock_adjustments(stock_id,location_id,change,quantity_before,quantity_after,reason,note,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [stockId, locationId, change, before, after, reason, note ?? null, userId]);
  return rows[0];
}

export function registerStockAdjustments({ app, pool, auth, audit }) {
  const log = (req, c, action, tableName, recordId, details) =>
    audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action, tableName, recordId, req, details });

  // POST /api/pharmacy/stock/:id/adjust { change, reason, note }: change is signed (−5 writes off five units).
  app.post('/api/pharmacy/stock/:id/adjust', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!UUID.test(req.params.id)) fail(404, 'Stock item not found');
    if (!finiteNumber(b.change) || Number(b.change) === 0 || Math.abs(Number(b.change)) > 999999999) fail(400, 'Give the quantity to add or remove');
    const scaled = Number(b.change) * 1000;
    if (Math.abs(scaled - Math.round(scaled)) > 0.0001) fail(400, 'Use no more than three decimal places for quantities');
    const change = Math.round(scaled) / 1000;
    const reason = String(b.reason ?? '');
    if (![...OUT_REASONS, ...IN_REASONS, ...EITHER_REASONS].includes(reason)) fail(400, 'Choose a reason for the adjustment');
    if (OUT_REASONS.includes(reason) && change > 0) fail(400, 'This reason can only remove stock');
    if (IN_REASONS.includes(reason) && change < 0) fail(400, 'This reason can only add stock');
    const note = text(b.note, 500);
    if ((reason === 'OTHER' || reason === 'COUNT_CORRECTION') && !note) fail(400, 'Add a note explaining the adjustment');
    const s = (await c.query('SELECT * FROM pharmacy_stock WHERE stock_id=$1 AND active AND location_id=$2 FOR UPDATE', [req.params.id, req.auth.location_id])).rows[0];
    if (!s) fail(404, 'Stock item not found');
    const before = Number(s.quantity), after = Math.round((before + change) * 1000) / 1000;
    if (after < 0) fail(409, `Only ${before} in this batch; cannot remove ${-change}`);
    const { rows } = await c.query('UPDATE pharmacy_stock SET quantity=$1,updated_at=now() WHERE stock_id=$2 RETURNING *', [after, s.stock_id]);
    const adj = await recordAdjustment(c, { stockId: s.stock_id, locationId: s.location_id, before, after, reason, note, userId: req.auth.user_id });
    await log(req, c, 'ADJUST_STOCK', 'pharmacy_stock', s.stock_id, { medicine: s.medicine_name, batch: s.batch_no, change, reason, before, after });
    res.status(201).json({ stock: rows[0], adjustment: adj });
  }));

  // GET /api/pharmacy/adjustments?from=&to=&stockId=: this location's adjustments, newest first.
  app.get('/api/pharmacy/adjustments', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const { from, to, stockId } = req.query;
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
    if (stockId && !UUID.test(stockId)) return res.json([]);
    const { rows } = await pool.query(
      `SELECT a.*, s.medicine_name, s.form, s.strength, s.batch_no, s.unit, u.display_name AS created_by_name
         FROM stock_adjustments a JOIN pharmacy_stock s ON s.stock_id=a.stock_id LEFT JOIN users u ON u.user_id=a.created_by
        WHERE a.location_id=$1 AND ($2::date IS NULL OR a.created_at >= $2::date) AND ($3::date IS NULL OR a.created_at < $3::date + 1)
          AND ($4::uuid IS NULL OR a.stock_id=$4)
        ORDER BY a.created_at DESC LIMIT 500`,
      [req.auth.location_id, from || null, to || null, stockId || null]);
    res.json(rows);
  });

  // GET /api/pharmacy/dispensed?from&to&q&batch: every medicine line dispensed at this location (from stock or mixed), newest first.
  // q matches the patient (name or number), the medicine or the prescription number; batch finds every patient who
  // received a batch (recall). Up to 2000 lines.
  app.get('/api/pharmacy/dispensed', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const { from, to } = req.query;
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const batch = typeof req.query.batch === 'string' ? req.query.batch.trim().slice(0, 100) : '';
    const { rows } = await pool.query(
      `SELECT d.id, d.created_at AS dispensed_at, d.quantity, p.prescription_id, p.prescription_no, pt.patient_id, pt.name AS patient_name, pt.uhid,
              s.stock_id, COALESCE(s.medicine_name,pm.medicine_name) AS medicine_name, COALESCE(s.form,pm.form) AS form, s.strength, COALESCE(s.unit,d.unit) AS unit, s.batch_no, to_char(s.expiry_date,'YYYY-MM-DD') AS expiry_date,
              pm.medicine_name AS prescribed_name, u.display_name AS dispensed_by_name
         FROM dispensing_items d JOIN prescriptions p ON p.prescription_id=d.prescription_id JOIN patients pt ON pt.patient_id=p.patient_id
         JOIN prescription_medicines pm ON pm.row_id=d.prescription_medicine_id LEFT JOIN pharmacy_stock s ON s.stock_id=d.stock_id
         LEFT JOIN users u ON u.user_id=d.dispensed_by
        WHERE COALESCE(s.location_id,d.location_id)=$1 AND ($2::date IS NULL OR d.created_at >= $2::date) AND ($3::date IS NULL OR d.created_at < $3::date + 1)
          AND ($4 = '' OR pt.name ILIKE '%'||$4||'%' OR pt.uhid ILIKE '%'||$4||'%' OR s.medicine_name ILIKE '%'||$4||'%'
               OR pm.medicine_name ILIKE '%'||$4||'%' OR p.prescription_no ILIKE '%'||$4||'%')
          AND ($5 = '' OR lower(s.batch_no) = lower($5))
        ORDER BY d.created_at DESC, pm.sort_order LIMIT 2000`,
      [req.auth.location_id, from || null, to || null, q, batch]);
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_DISPENSING_LOG', tableName: 'dispensing_items', req,
      details: { lines: rows.length, ...(batch ? { batch } : {}), ...(q ? { search: q } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) } });
    res.json(rows);
  });

  // POST /api/prescriptions/:id/review { decision: VALIDATED | QUERIED, note }: the pharmacist's check before dispensing.
  // A query needs a note for the prescriber. Validating again after a query clears it.
  // Nobody validates their own prescription without saying why (selfReason): the clinic has two staff, so it is allowed
  // with a reason, which is kept as the review note and in the audit log.
  app.post('/api/prescriptions/:id/review', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const decision = req.body?.decision;
    if (!['VALIDATED', 'QUERIED'].includes(decision)) fail(400, 'Choose validate or query');
    const note = text(req.body?.note, 1000);
    if (decision === 'QUERIED' && !note) fail(400, 'Write what the prescriber needs to check');
    if (!UUID.test(req.params.id)) fail(404, 'Prescription not found');
    const own = (await c.query('SELECT prescriber_user FROM prescriptions WHERE prescription_id=$1', [req.params.id])).rows[0];
    if (!own) fail(404, 'Prescription not found');
    const self = decision === 'VALIDATED' && own.prescriber_user === req.auth.user_id;
    const selfReason = self ? text(req.body?.selfReason, 500) : null;
    if (self && (!selfReason || selfReason.length < 5)) fail(409, 'You wrote this prescription. Another person should validate it, or give the reason you are validating it yourself.');
    const reviewNote = self ? `Validated by the prescriber: ${selfReason}${note ? ` — ${note}` : ''}` : note;
    const { rows } = await c.query(
      `UPDATE prescriptions SET review_status=$1, review_note=$2, reviewed_by=$3, reviewed_at=now()
        WHERE prescription_id=$4 AND status='ISSUED' RETURNING prescription_id, patient_id, prescription_no, review_status, review_note, reviewed_at`,
      [decision, reviewNote, req.auth.user_id, req.params.id]);
    if (!rows[0]) fail(409, 'This prescription was already dispensed, cancelled or does not exist');
    await log(req, c, decision === 'VALIDATED' ? 'VALIDATE_PRESCRIPTION' : 'QUERY_PRESCRIPTION', 'prescriptions', rows[0].prescription_id,
      { patientId: rows[0].patient_id, prescriptionNo: rows[0].prescription_no, ...(note ? { note } : {}), ...(self ? { selfValidated: true, reason: selfReason } : {}) });
    res.json({ ...rows[0], reviewed_by_name: req.auth.display_name ?? null });
  }));
}
