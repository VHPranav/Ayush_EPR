-- Purchase orders: what the clinic ordered from a supplier (numbered "PO n/year"), before it arrives. A delivery is then
-- received against the order (one or several deliveries), and the order shows what is still outstanding.
CREATE TABLE IF NOT EXISTS purchase_order_year_sequence (
  year integer PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  po_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(supplier_id),
  location_id uuid NOT NULL REFERENCES locations(location_id),
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_date date,
  status text NOT NULL DEFAULT 'ORDERED' CHECK (status IN ('ORDERED', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED')),
  total numeric(12,2) NOT NULL DEFAULT 0,
  notes text CHECK (char_length(notes) <= 1000),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Closing (the rest will not come) or cancelling records who, when and why.
  ended_by uuid REFERENCES users(user_id),
  ended_at timestamptz,
  end_reason text CHECK (char_length(end_reason) <= 500)
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_location ON purchase_orders (location_id, status, order_date DESC);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  po_item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id uuid NOT NULL REFERENCES purchase_orders(po_id) ON DELETE CASCADE,
  medicine_name text NOT NULL CHECK (char_length(medicine_name) BETWEEN 1 AND 200),
  form text CHECK (char_length(form) <= 80),
  strength text CHECK (char_length(strength) <= 80),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit text CHECK (char_length(unit) <= 30),
  unit_cost numeric(12,4) CHECK (unit_cost >= 0),
  received_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0 AND received_quantity <= quantity),
  sort_order integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po ON purchase_order_items (po_id);

-- A delivery (purchase) may be received against an order, line by line.
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS po_id uuid REFERENCES purchase_orders(po_id);
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS po_item_id uuid REFERENCES purchase_order_items(po_item_id);
CREATE INDEX IF NOT EXISTS idx_purchases_po ON purchases (po_id);
