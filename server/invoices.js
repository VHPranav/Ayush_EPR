// Invoices in the Montenegrin layout ("Faktura"), issued by the EPR as a numbered pre-invoice ("Predračun",
// PR n/year) because the EPR is not registered for fiscalization (EFI). The clinic enters it in its fiscal
// software and records the fiscal invoice number and IKOF / JIKR codes back here.
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { finiteNumber, hasText, nonNegative } from './validation.js';

/** Seller details as on the clinic's own invoices; editable under Billing > Invoice settings. */
export const DEFAULT_INVOICE_SETTINGS = {
  seller: {
    name: 'DRUŠTVO SA OGRANIČENOM ODGOVORNOŠĆU "AYUSH AYURVEDA AND YOGA THERAPHY CENTER" PODGORICA',
    address: 'NIKŠIĆKI PUT 109',
    city: '81000 PODGORICA',
    pib: '03767558',
    pdv: '',
    phone: '+382 67 024 746',
    email: 'ayush@t-com.me',
    bankAccount: '510-0000000211762-07',
    bankName: 'CRNOGORSKA KOMERCIJALNA BANKA',
    swift: '',
  },
  place: 'PODGORICA',
  dueDays: 30,
  defaultUnit: 'kom',
  defaultVat: null, // null = PDV exempt ("Oslobođeno"), as on the clinic's current invoices
  note: '',
};
export const VAT_RATES = [0, 7, 15, 21];

/** What each herbal type is priced by on an invoice: per litre, per gram or per piece. */
export const HERBAL_PRICE_UNITS = { ELIXIR: 'l', POWDER: 'gr', CAPSULE: 'kom', TABLET: 'kom', OIL_CAPSULE: 'kom', OIL: 'l' };
/** The clinic's prices per type (its own, given on 29 Dec 2026) until they are changed; null = no price for the type. */
const DEFAULT_HERBAL_PRICES = { ELIXIR: 25, POWDER: 0.65, CAPSULE: 0.4, TABLET: 0.4, OIL_CAPSULE: null, OIL: 126 };
/** Herbal products with a price of their own whatever their type, by name: per jar, litre, kilogram, gram or piece. */
export const HERBAL_ITEM_UNITS = ['jar', 'l', 'kg', 'gr', 'kom'];
const DEFAULT_HERBAL_ITEMS = [
  { name: 'Malt-CE', form: 'OTHER', unit: 'jar', rate: 30 },
  { name: 'NEW malt', form: 'OTHER', unit: 'jar', rate: 30 },
  { name: 'Malt India', form: 'OTHER', unit: 'jar', rate: 45 },
  { name: 'DA India', form: 'ELIXIR', unit: 'l', rate: 75 },
  { name: 'Shirisham syrup', form: 'ELIXIR', unit: 'l', rate: 25 },
  { name: 'Bella oil', form: 'OIL', unit: 'l', rate: 126 },
  { name: 'Triphala ghee', form: 'OTHER', unit: 'kg', rate: 378 },
];

const SELLER_KEYS = Object.keys(DEFAULT_INVOICE_SETTINGS.seller);
const BUYER_KEYS = ['name', 'address', 'city', 'country', 'pib', 'pdv'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max, label) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail(400, `${label}: invalid value`);
  const s = v.trim();
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};
const date = (v, label) => {
  if (!v) return null;
  if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(new Date(v + 'T00:00:00Z').getTime())) fail(400, `${label}: choose a valid date`);
  return v;
};
const vatRate = (v, label) => {
  if (v === undefined || v === null || v === '' || v === 'EXEMPT') return null;
  const n = Number(v);
  if (!VAT_RATES.includes(n)) fail(400, `${label}: PDV must be exempt, 0, 7, 15 or 21 %`);
  return n;
};

/** Invoice settings for a location: its own seller details when it has them, else the clinic-wide ones. */
export async function invoiceSettings(db, locationId = null) {
  const keys = locationId ? ['invoice', `invoice:${locationId}`] : ['invoice'];
  const r = await db.query('SELECT key, value FROM app_settings WHERE key = ANY($1)', [keys]);
  const own = locationId ? r.rows.find(x => x.key === `invoice:${locationId}`)?.value : null;
  const saved = own ?? r.rows.find(x => x.key === 'invoice')?.value ?? {};
  return { ...DEFAULT_INVOICE_SETTINGS, ...saved, seller: { ...DEFAULT_INVOICE_SETTINGS.seller, ...(saved.seller ?? {}) }, ownForLocation: !!own };
}

/** Selling price per herbal type, for formulas mixed for one patient, which have no price of their own in the pharmacy. */
export async function herbalPrices(db) {
  const saved = (await db.query("SELECT value FROM app_settings WHERE key='herbal_prices'")).rows[0]?.value ?? {};
  return { ...DEFAULT_HERBAL_PRICES, ...saved };
}

export async function herbalItems(db) {
  return (await db.query("SELECT value FROM app_settings WHERE key='herbal_items'")).rows[0]?.value ?? DEFAULT_HERBAL_ITEMS;
}

function cleanHerbalItems(given) {
  if (!Array.isArray(given) || given.length > 200) fail(400, 'Provide a list of products with a price');
  const seen = new Set();
  return given.map(i => {
    const name = text(i?.name, 200, 'Product name');
    if (!name) fail(400, 'Each product needs a name');
    if (seen.has(name.toLowerCase())) fail(400, `${name} is in the list twice`);
    seen.add(name.toLowerCase());
    if (!HERBAL_ITEM_UNITS.includes(i.unit)) fail(400, `${name}: choose what the price is for (jar, litre, kilogram, gram or piece)`);
    if (!finiteNumber(i.rate) || Number(i.rate) < 0 || Number(i.rate) > 100000) fail(400, `${name}: the price is a number, 0 or more`);
    return { name, form: HERBAL_PRICE_UNITS[i.form] ? i.form : 'OTHER', unit: i.unit, rate: round2(Number(i.rate)) };
  });
}

/** The invoice line of a product with its own price, or null when the name is not one. A jar cannot be worked out from
 *  a dose, so it is one jar to be checked; an amount that does not fit the price's unit gets no price and a check. */
export function herbalItemLine(items, name, kind, quantity) {
  const item = items.find(i => i.name.toLowerCase() === String(name ?? '').trim().toLowerCase());
  if (!item) return null;
  const { unit, rate } = item, known = quantity > 0;
  if (unit === 'jar') return kind === 'jar' && known ? { unit: 'kom', rate, quantity } : { unit: 'kom', rate, quantity: 1, check: { unit, rate, count: true } };
  if (known && kind === { l: 'ml', kg: 'gr', gr: 'gr', kom: 'piece' }[unit])
    return { unit, rate, quantity: unit === 'l' || unit === 'kg' ? Math.round(quantity) / 1000 : quantity };
  return { rate: null, check: { unit, rate } };
}

/** A prescribed amount (kind: 'ml', 'gr' or 'piece') at the price of its type; null when the type has no price or is
 *  priced by something else (e.g. an elixir dosed in drops). Elixirs and oils are invoiced in litres. */
export function herbalTypeLine(prices, form, kind, quantity) {
  const unit = HERBAL_PRICE_UNITS[form], rate = prices[form];
  if (!unit || rate === null || rate === undefined || !(quantity > 0)) return null;
  if (kind !== { l: 'ml', gr: 'gr', kom: 'piece' }[unit]) return null;
  return { unit, rate, quantity: unit === 'l' ? Math.round(quantity) / 1000 : quantity };
}

/** The invoice series of a location: its own prefix, "PR" at the main location, "PR-<code>" elsewhere. */
export async function invoicePrefix(db, locationId) {
  const l = (await db.query('SELECT is_default, code, invoice_prefix FROM locations WHERE location_id=$1', [locationId])).rows[0];
  if (!l) return 'PR';
  return l.invoice_prefix || (l.is_default ? 'PR' : `PR-${l.code}`);
}

/** Next number in a series for a year; "PR" continues the original yearly sequence. */
export async function nextInvoiceNumber(db, prefix, year) {
  const seq = prefix === 'PR'
    ? (await db.query(`INSERT INTO invoice_year_sequence(year,last_number) VALUES($1,1)
        ON CONFLICT(year) DO UPDATE SET last_number=invoice_year_sequence.last_number+1 RETURNING last_number`, [year])).rows[0].last_number
    : (await db.query(`INSERT INTO invoice_series_sequence(prefix,year,last_number) VALUES($1,$2,1)
        ON CONFLICT(prefix,year) DO UPDATE SET last_number=invoice_series_sequence.last_number+1 RETURNING last_number`, [prefix, year])).rows[0].last_number;
  return { seq, number: `${prefix} ${seq}/${year}` };
}

function cleanSettings(b) {
  if (!b || typeof b !== 'object') fail(400, 'Settings are required');
  const seller = Object.fromEntries(SELLER_KEYS.map(k => [k, text(b.seller?.[k], 300, `Seller ${k}`)]));
  if (!seller.name) fail(400, 'Seller name is required');
  const dueDays = Number(b.dueDays ?? 30);
  if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) fail(400, 'Payment term must be 0 to 365 days');
  return {
    seller,
    place: text(b.place, 100, 'Place') || 'PODGORICA',
    dueDays,
    defaultUnit: text(b.defaultUnit, 20, 'Default unit') || 'kom',
    defaultVat: vatRate(b.defaultVat, 'Default PDV'),
    note: text(b.note, 1000, 'Note'),
  };
}

/** Shares a discount on the whole invoice over the lines in proportion to their net, before PDV; the last takes the cent. */
function spreadDiscount(lines, amount) {
  const base = round2(lines.reduce((t, l) => t + l.net, 0));
  let left = amount;
  const last = lines.map(l => l.net > 0).lastIndexOf(true);
  lines.forEach((l, n) => {
    const share = n === last ? left : round2(base ? amount * l.net / base : 0);
    const take = Math.min(round2(share), l.net);
    left = round2(left - take);
    l.invoiceDiscount = take;
    l.lineDiscount = round2(l.lineDiscount + take);
    l.net = round2(l.net - take);
    l.vat = l.vatRate === null ? 0 : round2(l.net * l.vatRate / 100);
  });
}
/** The discount before PDV that brings the invoice to `target` (PDV included), to the cent where PDV rounding allows. */
function amountForTotal(lines, target) {
  const base = round2(lines.reduce((t, l) => t + l.net, 0)), before = lines.reduce((t, l) => t + l.net + l.vat, 0);
  const first = round2(base - base * target / before);
  const off = a => { const copy = lines.map(l => ({ ...l })); spreadDiscount(copy, a); return Math.abs(round2(copy.reduce((t, l) => t + l.net + l.vat, 0) - target)); };
  return [0, 0.01, -0.01, 0.02, -0.02].map(d => round2(first + d)).filter(a => a >= 0 && a <= base).reduce((best, a) => (off(a) < off(best) ? a : best), Math.min(first, base));
}

/** Validates the lines and works out each line's discount, PDV and the invoice totals. */
export function priceLines(items, { discount = 0, tax = 0, invoiceDiscount = null } = {}) {
  if (!Array.isArray(items) || !items.length) fail(400, 'Each invoice line needs a description and a positive quantity and non-negative price');
  const lines = items.map((i, n) => {
    if (!hasText(i?.description) || !finiteNumber(i.quantity) || Number(i.quantity) <= 0 || !finiteNumber(i.unitPrice) || Number(i.unitPrice) < 0)
      fail(400, 'Each invoice line needs a description and a positive quantity and non-negative price');
    const pct = i.discountPct === undefined || i.discountPct === null || i.discountPct === '' ? 0 : Number(i.discountPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) fail(400, `Line ${n + 1}: discount must be between 0 and 100 %`);
    const rate = vatRate(i.vatRate, `Line ${n + 1}`);
    const gross = round2(Number(i.quantity) * Number(i.unitPrice));
    const lineDiscount = round2(gross * pct / 100);
    const net = round2(gross - lineDiscount);
    const vat = rate === null ? 0 : round2(net * rate / 100);
    return {
      description: i.description.trim().slice(0, 500), category: typeof i.category === 'string' ? i.category.slice(0, 100) : null,
      unit: text(i.unit, 20, `Line ${n + 1} unit`) || null, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice),
      discountPct: pct, vatRate: rate, gross, lineDiscount, net, vat,
    };
  });
  if (!nonNegative(discount) || !nonNegative(tax)) fail(400, 'Discount and tax cannot be negative');
  // A discount on the whole invoice (a % or an amount) is spread over the lines in proportion to their net, before PDV,
  // so every line's PDV stays right. The last line takes the rounding cent.
  let whole = null, customTotal = null;
  if (invoiceDiscount && invoiceDiscount.type === 'TOTAL') {
    // A final total typed in by staff: what is above it becomes a discount on the whole invoice.
    if (!finiteNumber(invoiceDiscount.value) || Number(invoiceDiscount.value) < 0) fail(400, 'The final total is a number, 0 or more');
    const target = round2(Number(invoiceDiscount.value));
    const before = round2(lines.reduce((t, l) => t + l.net + l.vat, 0));
    if (target > before) fail(400, `The final total cannot be more than ${before.toFixed(2)}. To charge more, change the price of a line`);
    if (target < before) {
      const amount = amountForTotal(lines, target);
      spreadDiscount(lines, amount);
      whole = { type: 'AMOUNT', value: amount, amount };
      customTotal = target;
    }
  } else if (invoiceDiscount && invoiceDiscount.value !== undefined && invoiceDiscount.value !== null && invoiceDiscount.value !== '' && Number(invoiceDiscount.value) !== 0) {
    const type = invoiceDiscount.type === 'AMOUNT' ? 'AMOUNT' : invoiceDiscount.type === 'PCT' ? 'PCT' : fail(400, 'Invoice discount is a % or an amount');
    const value = Number(invoiceDiscount.value);
    if (!Number.isFinite(value) || value < 0) fail(400, 'Invoice discount cannot be negative');
    const base = round2(lines.reduce((t, l) => t + l.net, 0));
    if (type === 'PCT' && value > 100) fail(400, 'Invoice discount must be between 0 and 100 %');
    if (type === 'AMOUNT' && value > base + 0.004) fail(400, `The invoice discount cannot be more than ${base.toFixed(2)} (the lines after their own discounts, before PDV)`);
    const amount = round2(type === 'PCT' ? base * value / 100 : value);
    spreadDiscount(lines, amount);
    whole = { type, value: round2(value), amount };
  }
  for (const l of lines) l.invoiceDiscount ??= 0;
  const subtotal = round2(lines.reduce((s, l) => s + l.gross, 0));
  const totalDiscount = round2(lines.reduce((s, l) => s + l.lineDiscount, 0) + Number(discount || 0));
  const totalTax = round2(lines.reduce((s, l) => s + l.vat, 0) + Number(tax || 0));
  if (Number(discount || 0) > subtotal - (totalDiscount - Number(discount || 0)) + totalTax) fail(400, 'Discount cannot exceed the invoice amount');
  return { lines, subtotal, discount: totalDiscount, tax: totalTax, total: round2(subtotal - totalDiscount + totalTax), whole, customTotal };
}

export function registerInvoices({ app, pool, auth, audit }) {
  app.get('/api/settings/invoice', auth, requirePerm('billing.read'), async (req, res) => {
    res.json({ ...(await invoiceSettings(pool, req.auth.location_id)), vatRates: VAT_RATES, invoicePrefix: await invoicePrefix(pool, req.auth.location_id) });
  });

  // DELETE /api/settings/invoice/location: this location goes back to the clinic-wide seller details.
  app.delete('/api/settings/invoice/location', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    await c.query('DELETE FROM app_settings WHERE key=$1', [`invoice:${req.auth.location_id}`]);
    await audit(req, 'UPDATE_INVOICE_SETTINGS', 'app_settings', `invoice:${req.auth.location_id}`);
    res.json(await invoiceSettings(c, req.auth.location_id));
  }));

  app.put('/api/settings/invoice', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const value = cleanSettings(req.body);
    // scope 'location': details for the current location only; otherwise the clinic-wide details.
    const key = req.body?.scope === 'location' ? `invoice:${req.auth.location_id}` : 'invoice';
    await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES($1,$2,$3,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [key, JSON.stringify(value), req.auth.user_id]);
    await audit(req, 'UPDATE_INVOICE_SETTINGS', 'app_settings', key);
    res.json(value);
  }));

  // Prices per herbal type (elixir per litre, powder per gram…), used to fill in invoices.
  app.get('/api/settings/herbal-prices', auth, requirePerm('billing.read'), async (_req, res) => {
    res.json({ prices: await herbalPrices(pool), units: HERBAL_PRICE_UNITS, items: await herbalItems(pool) });
  });
  app.put('/api/settings/herbal-prices', auth, requirePerm('users.manage'), transactional(pool, async (req, res, c) => {
    const given = req.body?.prices ?? {};
    if (typeof given !== 'object' || (!req.body?.prices && !req.body?.items)) fail(400, 'Prices are required');
    const itemsBefore = await herbalItems(c), items = req.body?.items === undefined ? itemsBefore : cleanHerbalItems(req.body.items);
    const before = await herbalPrices(c);
    const value = Object.fromEntries(Object.keys(HERBAL_PRICE_UNITS).map(k => {
      const v = given[k] === undefined ? before[k] : given[k];
      if (v === null || v === '') return [k, null];
      if (!finiteNumber(v) || Number(v) < 0 || Number(v) > 100000) fail(400, 'Each price is a number, 0 or more; leave it empty for no price');
      return [k, round2(Number(v))];
    }));
    for (const [key, v] of [['herbal_prices', value], ...(req.body?.items === undefined ? [] : [['herbal_items', items]])])
      await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES($1,$2,$3,now())
        ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [key, JSON.stringify(v), req.auth.user_id]);
    await audit(req, 'UPDATE_HERBAL_PRICES', 'app_settings', 'herbal_prices', null, { before, after: value, ...(req.body?.items === undefined ? {} : { itemsBefore, items }) });
    res.json({ prices: value, units: HERBAL_PRICE_UNITS, items });
  }));

  app.post('/api/patients/:id/billing', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const priced = priceLines(b.items, { discount: b.discount, tax: b.tax, invoiceDiscount: b.invoiceDiscount });
    // Any discount needs a reason (kept on the invoice, not printed).
    const discountReason = text(b.discountReason, 300, 'Discount reason');
    if (priced.discount > 0 && !discountReason) fail(400, 'Give the reason for the discount');
    const patient = (await c.query('SELECT patient_id,name,address FROM patients WHERE patient_id=$1', [req.params.id])).rows[0];
    if (!patient) fail(404, 'Patient not found');
    const settings = await invoiceSettings(c, req.auth.location_id);

    // Bill the patient unless a buyer (e.g. an employer paying for staff consultations) is given.
    const given = b.buyer && typeof b.buyer === 'object' ? Object.fromEntries(BUYER_KEYS.map(k => [k, text(b.buyer[k], 300, `Buyer ${k}`)])) : {};
    const buyer = given.name ? given : { name: patient.name, address: patient.address || '', city: '', country: '', pib: '', pdv: '' };
    const issuedAt = new Date();
    const year = issuedAt.getFullYear();
    const due = date(b.dueDate, 'Due date') ?? new Date(issuedAt.getTime() + settings.dueDays * 864e5).toISOString().slice(0, 10);
    const periodFrom = date(b.periodFrom, 'Service period start'), periodTo = date(b.periodTo, 'Service period end');
    if (periodFrom && periodTo && periodTo < periodFrom) fail(400, 'The service period ends before it starts');

    const prefix = await invoicePrefix(c, req.auth.location_id);
    const { seq, number } = await nextInvoiceNumber(c, prefix, year);
    const a = (await c.query(
      `INSERT INTO billing_accounts(patient_id,payer_type,invoice_number,status,subtotal,discount,tax,total,notes,created_by,
         seq_year,seq_no,issued_at,due_date,period_from,period_to,place,buyer,seller,location_id,seq_prefix,discount_reason,invoice_discount_type,invoice_discount_value,custom_total)
       VALUES($1,$2,$3,'OPEN',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING *`,
      [patient.patient_id, b.payerType || (given.name ? 'COMPANY' : 'SELF-PAY'), number, priced.subtotal, priced.discount, priced.tax, priced.total,
        text(b.notes, 2000, 'Note') || settings.note || null, req.auth.user_id, year, seq, issuedAt, due, periodFrom, periodTo,
        text(b.place, 100, 'Place') || settings.place, JSON.stringify(buyer), JSON.stringify({ ...settings.seller, place: settings.place }), req.auth.location_id, prefix,
        priced.discount > 0 ? discountReason : null, priced.whole?.type ?? null, priced.whole?.value ?? null, priced.customTotal])).rows[0];
    for (const l of priced.lines) {
      await c.query(
        `INSERT INTO billing_items(account_id,description,category,quantity,unit_price,amount,unit,discount_pct,vat_rate,vat_amount,invoice_discount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [a.id, l.description, l.category, l.quantity, l.unitPrice, l.net, l.unit, l.discountPct, l.vatRate, l.vat, l.invoiceDiscount]);
    }
    await audit(req, 'CREATE_INVOICE', 'billing_accounts', a.id, patient.patient_id, { invoice: number, total: a.total,
      ...(priced.discount > 0 ? { discount: priced.discount, discountReason, ...(priced.whole ? { invoiceDiscount: priced.whole } : {}), ...(priced.customTotal !== null ? { customTotal: priced.customTotal } : {}) } : {}) });
    res.status(201).json(a);
  }));

  // The fiscal invoice issued for this pre-invoice in the clinic's fiscal software (number, IKOF, JIKR).
  app.put('/api/billing/:id/fiscal', auth, requirePerm('billing.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    const fiscalNumber = text(b.fiscalNumber, 50, 'Fiscal invoice number');
    const ikof = text(b.ikof, 64, 'IKOF'), jikr = text(b.jikr, 64, 'JIKR');
    if (ikof && !/^[0-9a-f]{32}$/i.test(ikof)) fail(400, 'IKOF is 32 characters (0-9, a-f)');
    if (jikr && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jikr)) fail(400, 'JIKR looks like 9397109d-3479-4ae5-aeb9-0e1ea261959f');
    const r = await c.query(
      'UPDATE billing_accounts SET fiscal_number=$1, fiscal_ikof=$2, fiscal_jikr=$3 WHERE id=$4 RETURNING id,patient_id,invoice_number,fiscal_number,fiscal_ikof,fiscal_jikr',
      [fiscalNumber || null, ikof ? ikof.toLowerCase() : null, jikr ? jikr.toLowerCase() : null, req.params.id]);
    if (!r.rows[0]) fail(404, 'Invoice not found');
    await audit(req, 'RECORD_FISCAL_INVOICE', 'billing_accounts', r.rows[0].id, r.rows[0].patient_id, { invoice: r.rows[0].invoice_number, fiscalNumber });
    res.json(r.rows[0]);
  }));
}
