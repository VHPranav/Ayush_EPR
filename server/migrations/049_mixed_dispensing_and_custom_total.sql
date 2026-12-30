-- A formula mixed for one patient is not in the pharmacy stock: its dispensing line has no batch, so it keeps its own
-- unit and location.
ALTER TABLE dispensing_items ALTER COLUMN stock_id DROP NOT NULL;
ALTER TABLE dispensing_items ADD COLUMN IF NOT EXISTS unit text;
ALTER TABLE dispensing_items ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES locations(location_id);
-- The final total typed in by staff; the difference is stored as a discount on the whole invoice.
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS custom_total numeric(12,2) CHECK (custom_total >= 0);
