import { finiteNumber } from './validation.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const normalized = value => String(value ?? '').trim().toLowerCase();
/** One spelling per formulation: the prescription's key (POWDER) and the stock's label (Herbal powder) are the same. */
export const formKey = value => normalized(value).replace(/^herbal\s+/, '').replace(/s$/, '').replace(/[\s-]+/g, '_');

/** The unit a dose is written in ("30 ml" → ml); a formula without a batch is handed over in it. */
const doseUnit = dose => (/^\s*[\d.,/½]+\s*(.*)$/.exec(dose ?? '')?.[1] ?? '').trim().slice(0, 30) || null;

export async function dispensePrescription(client, prescriptionId, items, userId, locationId = null) {
  const rx = (await client.query(`SELECT prescription_id,patient_id,prescription_no,status,review_status FROM prescriptions
    WHERE prescription_id=$1 FOR UPDATE`, [prescriptionId])).rows[0];
  if (!rx || rx.status !== 'ISSUED') fail(409, 'This prescription was already dispensed or does not exist');
  const medicines = (await client.query('SELECT * FROM prescription_medicines WHERE prescription_id=$1', [prescriptionId])).rows;
  if (!Array.isArray(items) || items.length > 500) fail(400, 'Provide a list of medicine batches and quantities');
  if (medicines.length && !items.length) fail(400, 'Choose a stock batch and quantity for every prescribed medicine');
  const byId = new Map(medicines.map(m => [m.row_id, m]));
  const seen = new Set(), covered = new Set();
  for (const item of items) {
    if (!item || (item.mixed !== true && !UUID.test(item.stockId)) || !byId.has(item.prescriptionMedicineId))
      fail(400, 'Each batch must refer to a medicine on this prescription');
    if (!finiteNumber(item.quantity) || Number(item.quantity) <= 0 || Number(item.quantity) > 999999999.999)
      fail(400, 'Dispensed quantities must be positive numbers');
    const scaled = Number(item.quantity) * 1000;
    if (Math.abs(scaled - Math.round(scaled)) > 0.0001) fail(400, 'Use no more than three decimal places for quantities');
    const key = `${item.prescriptionMedicineId}:${item.mixed === true ? 'mixed' : item.stockId}`;
    if (seen.has(key)) fail(400, 'Combine duplicate batch entries for the same medicine');
    seen.add(key);
    covered.add(item.prescriptionMedicineId);
  }
  if (covered.size !== medicines.length) fail(400, 'Choose a stock batch and quantity for every prescribed medicine');
  // The pharmacist validates the prescription (allergies, doses, interactions) before anything leaves the shelf.
  if (rx.review_status !== 'VALIDATED') fail(409, rx.review_status === 'QUERIED'
    ? 'This prescription is queried with the prescriber; validate it before dispensing'
    : 'Review and validate this prescription before dispensing');
  // A formula mixed for this patient has no batch. Only for a name the pharmacy does not stock: a stocked medicine is
  // always handed out from its batch, so that stock, batch and expiry stay right.
  const mixed = items.filter(i => i.mixed === true), fromStock = items.filter(i => i.mixed !== true);
  if (mixed.length) {
    const names = mixed.map(i => normalized(byId.get(i.prescriptionMedicineId).medicine_name));
    const stocked = (await client.query(`SELECT medicine_name FROM pharmacy_stock WHERE active AND lower(trim(medicine_name))=ANY($1::text[])
      AND ($2::uuid IS NULL OR location_id=$2) LIMIT 1`, [names, locationId])).rows[0];
    if (stocked) fail(409, `${stocked.medicine_name} is in the pharmacy stock: choose its batch`);
  }
  const stockIds = [...new Set(fromStock.map(i => i.stockId))].sort();
  // Lock shared batches in a stable order, preventing concurrent dispensing from overselling stock.
  const stock = new Map((await client.query(`SELECT *, (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE) AS expired
    FROM pharmacy_stock WHERE stock_id=ANY($1::uuid[]) ORDER BY stock_id FOR UPDATE`, [stockIds])).rows.map(s => [s.stock_id, s]));
  const totals = new Map();
  for (const item of fromStock) {
    const batch = stock.get(item.stockId), medicine = byId.get(item.prescriptionMedicineId);
    if (!batch || !batch.active) fail(409, 'A selected stock batch is no longer available');
    if (locationId && batch.location_id !== locationId) fail(409, 'A selected stock batch is held at another location');
    if (batch.expired) fail(409, 'Expired stock cannot be dispensed');
    if (normalized(batch.medicine_name) !== normalized(medicine.medicine_name) ||
        (medicine.form && formKey(batch.form) !== formKey(medicine.form)))
      fail(400, 'The selected stock batch does not match the prescribed medicine and form');
    totals.set(item.stockId, (totals.get(item.stockId) || 0) + Math.round(Number(item.quantity) * 1000));
  }
  for (const [id, scaled] of totals) {
    const quantity = scaled / 1000;
    const result = await client.query(`UPDATE pharmacy_stock SET quantity=quantity-$1,updated_at=now()
      WHERE stock_id=$2 AND quantity >= $1 RETURNING stock_id`, [quantity, id]);
    if (!result.rowCount) fail(409, 'Insufficient stock in a selected batch; refresh the stock list');
  }
  for (const item of items) await client.query(`INSERT INTO dispensing_items
    (prescription_id,prescription_medicine_id,stock_id,quantity,dispensed_by,unit,location_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [prescriptionId, item.prescriptionMedicineId, item.mixed === true ? null : item.stockId, item.quantity, userId,
      item.mixed === true ? doseUnit(byId.get(item.prescriptionMedicineId).dose) : null, item.mixed === true ? locationId : null]);
  await client.query("UPDATE prescriptions SET status='DISPENSED' WHERE prescription_id=$1", [prescriptionId]);
  return { ...rx, status: 'DISPENSED' };
}
