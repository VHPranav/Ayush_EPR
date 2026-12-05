-- Suppliers and purchase records: a purchase (the supplier's delivery / invoice) receives medicines into stock batches.
-- Pharmacy stock now belongs to a clinic location; existing stock is placed at the default location.
CREATE TABLE IF NOT EXISTS suppliers (
  supplier_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 150),
  contact_person text CHECK (char_length(contact_person) <= 120),
  phone text CHECK (char_length(phone) <= 50),
  email text CHECK (char_length(email) <= 200),
  address text CHECK (char_length(address) <= 300),
  tax_number text CHECK (char_length(tax_number) <= 40),
  notes text CHECK (char_length(notes) <= 1000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_name ON suppliers (lower(name));

-- Suppliers already typed on stock batches become supplier records.
INSERT INTO suppliers (name)
SELECT DISTINCT ON (lower(trim(supplier))) trim(supplier) FROM pharmacy_stock
 WHERE supplier IS NOT NULL AND trim(supplier) <> '' AND char_length(trim(supplier)) <= 150
ON CONFLICT DO NOTHING;

ALTER TABLE pharmacy_stock ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES locations(location_id);
UPDATE pharmacy_stock SET location_id = default_location_id() WHERE location_id IS NULL;
ALTER TABLE pharmacy_stock ALTER COLUMN location_id SET DEFAULT default_location_id();
ALTER TABLE pharmacy_stock ALTER COLUMN location_id SET NOT NULL;
ALTER TABLE pharmacy_stock ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES suppliers(supplier_id);
UPDATE pharmacy_stock s SET supplier_id = x.supplier_id FROM suppliers x WHERE s.supplier_id IS NULL AND lower(trim(s.supplier)) = lower(x.name);
CREATE INDEX IF NOT EXISTS idx_stock_location ON pharmacy_stock (location_id, active);

CREATE TABLE IF NOT EXISTS purchase_year_sequence (
  year integer PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS purchases (
  purchase_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number text NOT NULL UNIQUE,
  supplier_id uuid REFERENCES suppliers(supplier_id),
  location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id),
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  supplier_reference text CHECK (char_length(supplier_reference) <= 100),
  total numeric(12,2) NOT NULL DEFAULT 0,
  notes text CHECK (char_length(notes) <= 1000),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases (location_id, purchase_date);
CREATE TABLE IF NOT EXISTS purchase_items (
  item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES purchases(purchase_id) ON DELETE CASCADE,
  stock_id uuid REFERENCES pharmacy_stock(stock_id),
  medicine_name text NOT NULL,
  form text,
  batch_no text,
  expiry_date date,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit text,
  unit_cost numeric(12,4) CHECK (unit_cost >= 0),
  sale_price numeric(12,2) CHECK (sale_price >= 0),
  amount numeric(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items (purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_stock ON purchase_items (stock_id);
