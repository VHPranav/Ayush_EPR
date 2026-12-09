// Suppliers, purchase records (a delivery received into stock batches at this location) and the pharmacy report
// (stock value, expiry, purchases, medicines dispensed with their cost and margin, fast and slow movers).
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { isUuid } from './therapy-rooms.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = v => (v === '' || v === null || v === undefined ? null : Number(v));
const round2 = n => Math.round(Number(n || 0) * 100) / 100;

function readSupplier(b) {
  const name = text(b.name, 150);
  if (!name) return { error: 'Supplier name is required' };
  const email = text(b.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Email address is not valid' };
  return { value: [name, text(b.contactPerson, 120), text(b.phone, 50), email, text(b.address, 300), text(b.taxNumber, 40), text(b.notes, 1000)] };
}

/** Checks one delivered line; returns an error message or the cleaned line. */
function readLine(l, i) {
  const n = `Line ${i + 1}`;
  const name = text(l?.medicineName, 200);
  if (!name) return `${n}: medicine name is required`;
  const quantity = num(l.quantity), unitCost = num(l.unitCost), salePrice = num(l.salePrice), reorder = num(l.reorderLevel);
  if (!(quantity > 0) || quantity > 1e9) return `${n}: quantity must be above 0`;
  if ([unitCost, salePrice, reorder].some(v => v !== null && !(Number.isFinite(v) && v >= 0))) return `${n}: prices and reorder level cannot be negative`;
  if (l.expiryDate && !DATE.test(String(l.expiryDate))) return `${n}: expiry date is not valid`;
  if (l.stockId && !isUuid(l.stockId)) return `${n}: unknown stock batch`;
  if (l.poItemId && !isUuid(l.poItemId)) return `${n}: unknown order line`;
  return { poItemId: l.poItemId || null, name, form: text(l.form, 80), strength: text(l.strength, 80), batch: text(l.batchNo, 80), expiry: l.expiryDate || null, quantity, unit: text(l.unit, 30),
    unitCost, salePrice, reorder, stockId: l.stockId || null };
}

export function registerPurchases({ app, pool, auth, audit }) {
  const log = (c, req, action, tableName, recordId, details) => audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action, tableName, recordId, req, details });

  app.get('/api/suppliers', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT s.*, (SELECT count(*)::int FROM purchases p WHERE p.supplier_id=s.supplier_id) AS purchases,
              (SELECT max(purchase_date) FROM purchases p WHERE p.supplier_id=s.supplier_id) AS last_purchase
         FROM suppliers s ${req.query.all === '1' ? '' : 'WHERE s.active'} ORDER BY s.active DESC, lower(s.name)`);
    res.json(rows);
  });

  app.post('/api/suppliers', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const r = readSupplier(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    if ((await c.query('SELECT 1 FROM suppliers WHERE lower(name)=lower($1)', [r.value[0]])).rowCount) return res.status(409).json({ error: 'A supplier with this name already exists' });
    const { rows } = await c.query(`INSERT INTO suppliers(name,contact_person,phone,email,address,tax_number,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, r.value);
    await log(c, req, 'CREATE_SUPPLIER', 'suppliers', rows[0].supplier_id, { name: rows[0].name });
    res.status(201).json(rows[0]);
  }));

  // PUT /api/suppliers/:id: edit, or { active } alone to stop / resume using the supplier.
  app.put('/api/suppliers/:id', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (Object.keys(b).length === 1 && typeof b.active === 'boolean') {
      const { rows } = await c.query('UPDATE suppliers SET active=$1 WHERE supplier_id=$2 RETURNING *', [b.active, req.params.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Supplier not found' });
      await log(c, req, b.active ? 'RESTORE_SUPPLIER' : 'RETIRE_SUPPLIER', 'suppliers', req.params.id);
      return res.json(rows[0]);
    }
    const r = readSupplier(b);
    if (r.error) return res.status(400).json({ error: r.error });
    if ((await c.query('SELECT 1 FROM suppliers WHERE lower(name)=lower($1) AND supplier_id<>$2', [r.value[0], req.params.id])).rowCount) return res.status(409).json({ error: 'A supplier with this name already exists' });
    const { rows } = await c.query(`UPDATE suppliers SET name=$1,contact_person=$2,phone=$3,email=$4,address=$5,tax_number=$6,notes=$7 WHERE supplier_id=$8 RETURNING *`, [...r.value, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Supplier not found' });
    await log(c, req, 'UPDATE_SUPPLIER', 'suppliers', req.params.id, { name: rows[0].name });
    res.json(rows[0]);
  }));

  // GET /api/purchases?from=&to=: purchases received at this location, newest first, with their lines.
  app.get('/api/purchases', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const from = DATE.test(String(req.query.from)) ? req.query.from : '1900-01-01', to = DATE.test(String(req.query.to)) ? req.query.to : '2999-12-31';
    const { rows } = await pool.query(
      `SELECT p.*, s.name AS supplier_name, u.display_name AS created_by_name, (SELECT po_number FROM purchase_orders o WHERE o.po_id=p.po_id) AS po_number,
              COALESCE((SELECT json_agg(i ORDER BY i.medicine_name) FROM purchase_items i WHERE i.purchase_id=p.purchase_id), '[]'::json) AS items
         FROM purchases p LEFT JOIN suppliers s ON s.supplier_id=p.supplier_id LEFT JOIN users u ON u.user_id=p.created_by
        WHERE p.location_id=$1 AND p.purchase_date BETWEEN $2 AND $3 ORDER BY p.purchase_date DESC, p.created_at DESC LIMIT 300`, [req.auth.location_id, from, to]);
    res.json(rows);
  });

  // POST /api/purchases { supplierId, purchaseDate, supplierReference, notes, items: [{ medicineName, batchNo, expiryDate,
  // quantity, unit, unitCost, salePrice, form, strength, reorderLevel, stockId? }] }. Each line is added to the matching
  // batch at this location (same medicine and batch number), or becomes a new batch.
  app.post('/api/purchases', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    let supplier = null;
    if (b.supplierId) {
      supplier = isUuid(b.supplierId) ? (await c.query('SELECT * FROM suppliers WHERE supplier_id=$1', [b.supplierId])).rows[0] : null;
      if (!supplier) return res.status(400).json({ error: 'Supplier not found' });
    }
    if (b.purchaseDate && !DATE.test(String(b.purchaseDate))) return res.status(400).json({ error: 'Purchase date is not valid' });
    if (!Array.isArray(b.items) || !b.items.length) return res.status(400).json({ error: 'Add at least one medicine' });
    if (b.items.length > 200) return res.status(400).json({ error: 'At most 200 lines per purchase' });
    const lines = [];
    for (const [i, l] of b.items.entries()) {
      const r = readLine(l, i);
      if (typeof r === 'string') return res.status(400).json({ error: r });
      lines.push(r);
    }
    const loc = req.auth.location_id;
    // Received against a purchase order: the order's supplier, and each order line can take at most what is outstanding.
    let po = null, poLines = new Map();
    if (b.purchaseOrderId) {
      po = isUuid(b.purchaseOrderId) ? (await c.query('SELECT * FROM purchase_orders WHERE po_id=$1 FOR UPDATE', [b.purchaseOrderId])).rows[0] : null;
      if (!po || po.location_id !== loc) return res.status(400).json({ error: 'Purchase order not found at this location' });
      if (!['ORDERED', 'PARTLY_RECEIVED'].includes(po.status)) return res.status(409).json({ error: `Purchase order ${po.po_number} is ${po.status.toLowerCase().replace('_', ' ')}` });
      if (supplier && supplier.supplier_id !== po.supplier_id) return res.status(400).json({ error: 'The supplier is not the one on the purchase order' });
      if (!supplier) supplier = (await c.query('SELECT * FROM suppliers WHERE supplier_id=$1', [po.supplier_id])).rows[0];
      poLines = new Map((await c.query('SELECT * FROM purchase_order_items WHERE po_id=$1 FOR UPDATE', [po.po_id])).rows.map(r => [r.po_item_id, r]));
      const taking = new Map();
      for (const l of lines) {
        if (!l.poItemId) continue;
        const o = poLines.get(l.poItemId);
        if (!o) return res.status(400).json({ error: `${l.name}: that line is not on purchase order ${po.po_number}` });
        const total = (taking.get(l.poItemId) ?? 0) + l.quantity;
        taking.set(l.poItemId, total);
        const outstanding = Number(o.quantity) - Number(o.received_quantity);
        if (total > outstanding + 1e-9) return res.status(400).json({ error: `${l.name}: only ${outstanding} still to receive on the order; record the extra as a separate line` });
      }
    } else if (lines.some(l => l.poItemId)) return res.status(400).json({ error: 'Choose the purchase order these lines belong to' });
    const year = Number(String(b.purchaseDate || new Date().toISOString()).slice(0, 4));
    const seq = (await c.query(`INSERT INTO purchase_year_sequence(year,last_number) VALUES($1,1)
      ON CONFLICT(year) DO UPDATE SET last_number=purchase_year_sequence.last_number+1 RETURNING last_number`, [year])).rows[0].last_number;
    const total = round2(lines.reduce((n, l) => n + l.quantity * (l.unitCost ?? 0), 0));
    const purchase = (await c.query(
      `INSERT INTO purchases(purchase_number,supplier_id,location_id,purchase_date,supplier_reference,total,notes,created_by,po_id)
       VALUES($1,$2,$3,COALESCE($4::date,CURRENT_DATE),$5,$6,$7,$8,$9) RETURNING *`,
      [`NAB ${seq}/${year}`, supplier?.supplier_id ?? null, loc, b.purchaseDate || null, text(b.supplierReference, 100), total, text(b.notes, 1000), req.auth.user_id, po?.po_id ?? null])).rows[0];
    const received = [];
    for (const l of lines) {
      let batch = null;
      if (l.stockId) {
        batch = (await c.query('SELECT * FROM pharmacy_stock WHERE stock_id=$1 AND active FOR UPDATE', [l.stockId])).rows[0];
        if (!batch || batch.location_id !== loc) return res.status(400).json({ error: `${l.name}: the chosen batch is not in stock at this location` });
        if (batch.medicine_name.toLowerCase() !== l.name.toLowerCase()) return res.status(400).json({ error: `${l.name}: the chosen batch is a different medicine` });
      } else if (l.batch) {
        batch = (await c.query(
          `SELECT * FROM pharmacy_stock WHERE active AND location_id=$1 AND lower(medicine_name)=lower($2) AND lower(COALESCE(batch_no,''))=lower($3)
             AND COALESCE(lower(form),'')=COALESCE(lower($4),'') ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`, [loc, l.name, l.batch, l.form])).rows[0] ?? null;
      }
      if (batch) {
        batch = (await c.query(
          `UPDATE pharmacy_stock SET quantity=quantity+$1, purchase_price=COALESCE($2,purchase_price), sale_price=COALESCE($3,sale_price),
                  expiry_date=COALESCE($4::date,expiry_date), reorder_level=COALESCE($5,reorder_level), supplier_id=COALESCE($6,supplier_id),
                  supplier=COALESCE($7,supplier), unit=COALESCE(unit,$8), updated_at=now() WHERE stock_id=$9 RETURNING *`,
          [l.quantity, l.unitCost, l.salePrice, l.expiry, l.reorder, supplier?.supplier_id ?? null, supplier?.name ?? null, l.unit, batch.stock_id])).rows[0];
      } else {
        batch = (await c.query(
          `INSERT INTO pharmacy_stock(medicine_name,form,strength,batch_no,expiry_date,quantity,unit,reorder_level,supplier,supplier_id,purchase_price,sale_price,location_id)
           VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8,0),$9,$10,$11,$12,$13) RETURNING *`,
          [l.name, l.form, l.strength, l.batch, l.expiry, l.quantity, l.unit, l.reorder, supplier?.name ?? null, supplier?.supplier_id ?? null, l.unitCost, l.salePrice, loc])).rows[0];
      }
      await c.query(
        `INSERT INTO purchase_items(purchase_id,stock_id,medicine_name,form,batch_no,expiry_date,quantity,unit,unit_cost,sale_price,amount,po_item_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [purchase.purchase_id, batch.stock_id, batch.medicine_name, batch.form ?? l.form, batch.batch_no ?? l.batch, l.expiry, l.quantity, l.unit, l.unitCost, l.salePrice, round2(l.quantity * (l.unitCost ?? 0)), l.poItemId]);
      if (l.poItemId) await c.query('UPDATE purchase_order_items SET received_quantity=received_quantity+$1 WHERE po_item_id=$2', [l.quantity, l.poItemId]);
      received.push({ stockId: batch.stock_id, medicine: l.name, batch: l.batch, quantity: l.quantity, inStock: Number(batch.quantity) });
    }
    let poStatus = null;
    if (po) {
      const left = (await c.query('SELECT count(*) FILTER (WHERE received_quantity < quantity)::int AS open FROM purchase_order_items WHERE po_id=$1', [po.po_id])).rows[0].open;
      poStatus = left ? 'PARTLY_RECEIVED' : 'RECEIVED';
      await c.query('UPDATE purchase_orders SET status=$1 WHERE po_id=$2', [poStatus, po.po_id]);
    }
    await log(c, req, 'RECEIVE_PURCHASE', 'purchases', purchase.purchase_id, { number: purchase.purchase_number, supplier: supplier?.name ?? null, lines: lines.length, total, ...(po ? { purchaseOrder: po.po_number, orderStatus: poStatus } : {}) });
    res.status(201).json({ purchase, received, purchaseOrderStatus: poStatus });
  }));

  // ── Purchase orders ─────────────────────────────────────────────────────────
  const PO_SELECT = `SELECT o.*, to_char(o.order_date,'YYYY-MM-DD') AS order_date, to_char(o.expected_date,'YYYY-MM-DD') AS expected_date,
      s.name AS supplier_name, s.email AS supplier_email, s.phone AS supplier_phone, s.address AS supplier_address, s.tax_number AS supplier_tax_number,
      u.display_name AS created_by_name, e.display_name AS ended_by_name,
      COALESCE((SELECT json_agg(i ORDER BY i.sort_order) FROM purchase_order_items i WHERE i.po_id=o.po_id), '[]'::json) AS items,
      COALESCE((SELECT json_agg(json_build_object('purchase_id',p.purchase_id,'purchase_number',p.purchase_number,'purchase_date',p.purchase_date) ORDER BY p.created_at)
                  FROM purchases p WHERE p.po_id=o.po_id), '[]'::json) AS deliveries
    FROM purchase_orders o JOIN suppliers s ON s.supplier_id=o.supplier_id LEFT JOIN users u ON u.user_id=o.created_by LEFT JOIN users e ON e.user_id=o.ended_by`;

  // GET /api/purchase-orders?status=OPEN|ALL: this location's orders, newest first. OPEN = still expecting goods.
  app.get('/api/purchase-orders', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const open = req.query.status !== 'ALL';
    const { rows } = await pool.query(`${PO_SELECT} WHERE o.location_id=$1 ${open ? "AND o.status IN ('ORDERED','PARTLY_RECEIVED')" : ''}
      ORDER BY o.order_date DESC, o.created_at DESC LIMIT 300`, [req.auth.location_id]);
    res.json(rows);
  });

  // POST /api/purchase-orders { supplierId, orderDate?, expectedDate?, notes?, items: [{ medicineName, form, strength, quantity, unit, unitCost }] }
  app.post('/api/purchase-orders', auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const supplier = isUuid(b.supplierId) ? (await c.query('SELECT * FROM suppliers WHERE supplier_id=$1 AND active', [b.supplierId])).rows[0] : null;
    if (!supplier) return res.status(400).json({ error: 'Choose the supplier' });
    for (const [k, label] of [['orderDate', 'Order date'], ['expectedDate', 'Expected date']])
      if (b[k] && !DATE.test(String(b[k]))) return res.status(400).json({ error: `${label} is not valid` });
    if (b.orderDate && b.expectedDate && b.expectedDate < b.orderDate) return res.status(400).json({ error: 'The expected date is before the order date' });
    if (!Array.isArray(b.items) || !b.items.length) return res.status(400).json({ error: 'Add at least one medicine' });
    if (b.items.length > 200) return res.status(400).json({ error: 'At most 200 lines per order' });
    const items = [];
    for (const [i, l] of b.items.entries()) {
      const n = `Line ${i + 1}`, name = text(l?.medicineName, 200), quantity = num(l?.quantity), unitCost = num(l?.unitCost);
      if (!name) return res.status(400).json({ error: `${n}: medicine name is required` });
      if (!(quantity > 0) || quantity > 1e9) return res.status(400).json({ error: `${n}: quantity must be above 0` });
      if (unitCost !== null && !(Number.isFinite(unitCost) && unitCost >= 0)) return res.status(400).json({ error: `${n}: cost cannot be negative` });
      items.push({ name, form: text(l.form, 80), strength: text(l.strength, 80), quantity, unit: text(l.unit, 30), unitCost });
    }
    const year = Number(String(b.orderDate || new Date().toISOString()).slice(0, 4));
    const seq = (await c.query(`INSERT INTO purchase_order_year_sequence(year,last_number) VALUES($1,1)
      ON CONFLICT(year) DO UPDATE SET last_number=purchase_order_year_sequence.last_number+1 RETURNING last_number`, [year])).rows[0].last_number;
    const total = round2(items.reduce((n, l) => n + l.quantity * (l.unitCost ?? 0), 0));
    const po = (await c.query(`INSERT INTO purchase_orders(po_number,supplier_id,location_id,order_date,expected_date,total,notes,created_by)
      VALUES($1,$2,$3,COALESCE($4::date,CURRENT_DATE),$5,$6,$7,$8) RETURNING po_id, po_number`,
      [`PO ${seq}/${year}`, supplier.supplier_id, req.auth.location_id, b.orderDate || null, b.expectedDate || null, total, text(b.notes, 1000), req.auth.user_id])).rows[0];
    for (const [i, l] of items.entries()) await c.query(
      `INSERT INTO purchase_order_items(po_id,medicine_name,form,strength,quantity,unit,unit_cost,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [po.po_id, l.name, l.form, l.strength, l.quantity, l.unit, l.unitCost, i]);
    await log(c, req, 'CREATE_PURCHASE_ORDER', 'purchase_orders', po.po_id, { number: po.po_number, supplier: supplier.name, lines: items.length, total });
    res.status(201).json((await c.query(`${PO_SELECT} WHERE o.po_id=$1`, [po.po_id])).rows[0]);
  }));

  // POST /api/purchase-orders/:id/close { reason }: nothing more will come (partly received). /cancel: nothing was received.
  for (const action of ['close', 'cancel']) {
    app.post(`/api/purchase-orders/:id/${action}`, auth, requirePerm('pharmacy.write'), transactional(pool, async (req, res, c) => {
      const reason = text(req.body?.reason, 500);
      if (!reason) return res.status(400).json({ error: action === 'close' ? 'Say why the rest will not be received' : 'Say why the order is cancelled' });
      const o = isUuid(req.params.id) ? (await c.query('SELECT * FROM purchase_orders WHERE po_id=$1 FOR UPDATE', [req.params.id])).rows[0] : null;
      if (!o || o.location_id !== req.auth.location_id) return res.status(404).json({ error: 'Purchase order not found' });
      if (action === 'cancel' && o.status !== 'ORDERED') return res.status(409).json({ error: o.status === 'PARTLY_RECEIVED' ? 'Part of this order was received: close it instead' : `This order is already ${o.status.toLowerCase().replace('_', ' ')}` });
      if (action === 'close' && o.status !== 'PARTLY_RECEIVED') return res.status(409).json({ error: o.status === 'ORDERED' ? 'Nothing was received yet: cancel the order instead' : `This order is already ${o.status.toLowerCase().replace('_', ' ')}` });
      const status = action === 'close' ? 'CLOSED' : 'CANCELLED';
      await c.query('UPDATE purchase_orders SET status=$1, ended_by=$2, ended_at=now(), end_reason=$3 WHERE po_id=$4', [status, req.auth.user_id, reason, o.po_id]);
      await log(c, req, action === 'close' ? 'CLOSE_PURCHASE_ORDER' : 'CANCEL_PURCHASE_ORDER', 'purchase_orders', o.po_id, { number: o.po_number, reason });
      res.json((await c.query(`${PO_SELECT} WHERE o.po_id=$1`, [o.po_id])).rows[0]);
    }));
  }

  // GET /api/reports/pharmacy?from=&to=: stock value and expiry now, purchases and dispensing in the period.
  app.get('/api/reports/pharmacy', auth, requirePerm('pharmacy.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    const loc = req.auth.location_id, p = [loc, from, to];
    const q = (sql, params = p) => pool.query(sql, params).then(r => r.rows);
    const [stock, purchases, bySupplier, dispensed, top, slow, expiring] = await Promise.all([
      q(`SELECT count(*)::int AS batches, count(DISTINCT lower(medicine_name))::int AS medicines,
                COALESCE(sum(quantity * COALESCE(purchase_price,0)),0)::float AS cost_value, COALESCE(sum(quantity * COALESCE(sale_price,0)),0)::float AS sale_value,
                count(*) FILTER (WHERE quantity <= reorder_level)::int AS low,
                count(*) FILTER (WHERE quantity > 0 AND expiry_date < CURRENT_DATE)::int AS expired,
                count(*) FILTER (WHERE quantity > 0 AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 90)::int AS expiring_90,
                COALESCE(sum(quantity * COALESCE(purchase_price,0)) FILTER (WHERE quantity > 0 AND expiry_date < CURRENT_DATE),0)::float AS expired_value
           FROM pharmacy_stock WHERE active AND location_id=$1`, [loc]),
      q(`SELECT count(*)::int AS purchases, COALESCE(sum(total),0)::float AS total FROM purchases WHERE location_id=$1 AND purchase_date BETWEEN $2 AND $3`),
      q(`SELECT COALESCE(s.name,'No supplier') AS supplier, count(*)::int AS purchases, COALESCE(sum(p.total),0)::float AS total
           FROM purchases p LEFT JOIN suppliers s ON s.supplier_id=p.supplier_id WHERE p.location_id=$1 AND p.purchase_date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 3 DESC`),
      q(`SELECT count(DISTINCT di.prescription_id)::int AS prescriptions, COALESCE(sum(di.quantity),0)::float AS units,
                COALESCE(sum(di.quantity * COALESCE(ps.sale_price,0)),0)::float AS sale_value, COALESCE(sum(di.quantity * COALESCE(ps.purchase_price,0)),0)::float AS cost_value
           FROM dispensing_items di JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id
          WHERE ps.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1`),
      q(`SELECT ps.medicine_name AS name, COALESCE(sum(di.quantity),0)::float AS units, COALESCE(sum(di.quantity * COALESCE(ps.sale_price,0)),0)::float AS sale_value, max(ps.unit) AS unit
           FROM dispensing_items di JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id
          WHERE ps.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1 GROUP BY ps.medicine_name ORDER BY 2 DESC LIMIT 10`),
      // In stock but not dispensed in the period.
      q(`SELECT ps.medicine_name AS name, sum(ps.quantity)::float AS quantity, max(ps.unit) AS unit, COALESCE(sum(ps.quantity * COALESCE(ps.purchase_price,0)),0)::float AS cost_value
           FROM pharmacy_stock ps WHERE ps.active AND ps.location_id=$1 AND ps.quantity > 0
            AND NOT EXISTS (SELECT 1 FROM dispensing_items di JOIN pharmacy_stock s2 ON s2.stock_id=di.stock_id
                             WHERE lower(s2.medicine_name)=lower(ps.medicine_name) AND s2.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1)
          GROUP BY ps.medicine_name ORDER BY 4 DESC LIMIT 10`),
      q(`SELECT stock_id, medicine_name AS name, batch_no, expiry_date, quantity::float AS quantity, unit, (expiry_date < CURRENT_DATE) AS expired
           FROM pharmacy_stock WHERE active AND location_id=$1 AND quantity > 0 AND expiry_date <= CURRENT_DATE + 90 ORDER BY expiry_date LIMIT 20`, [loc]),
    ]);
    const d = dispensed[0];
    await log(pool, req, 'VIEW_PHARMACY_REPORT', 'pharmacy_stock', null, { from, to });
    res.json({
      from, to,
      stock: { ...stock[0], cost_value: round2(stock[0].cost_value), sale_value: round2(stock[0].sale_value), expired_value: round2(stock[0].expired_value) },
      purchases: { ...purchases[0], total: round2(purchases[0].total), bySupplier },
      dispensed: { ...d, sale_value: round2(d.sale_value), cost_value: round2(d.cost_value), margin: round2(d.sale_value - d.cost_value) },
      top, slow, expiring,
    });
  });
}
