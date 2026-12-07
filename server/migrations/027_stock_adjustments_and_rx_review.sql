-- Stock adjustments: every change to a batch's quantity that is not a dispense or a purchase (write-off of expired or
-- damaged stock, a count correction, a return to the supplier, an edit of the batch) is kept in an append-only ledger
-- with a reason code, who made it and the quantity before and after.
CREATE TABLE IF NOT EXISTS stock_adjustments (
  adjustment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_id uuid NOT NULL REFERENCES pharmacy_stock(stock_id),
  location_id uuid NOT NULL REFERENCES locations(location_id),
  change numeric(12,3) NOT NULL CHECK (change <> 0),
  quantity_before numeric(12,3) NOT NULL,
  quantity_after numeric(12,3) NOT NULL CHECK (quantity_after >= 0),
  reason text NOT NULL CHECK (reason IN ('EXPIRED','DAMAGED','LOST','RETURNED_TO_SUPPLIER','COUNT_CORRECTION','FOUND','PATIENT_RETURN','BATCH_EDIT','OTHER')),
  note text CHECK (char_length(note) <= 500),
  created_by uuid NOT NULL REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (quantity_after = quantity_before + change)
);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_stock ON stock_adjustments (stock_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_location ON stock_adjustments (location_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_stock_adjustment_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Stock adjustments are append-only; record a new adjustment instead'; END $$;
DROP TRIGGER IF EXISTS stock_adjustments_immutable ON stock_adjustments;
CREATE TRIGGER stock_adjustments_immutable BEFORE UPDATE OR DELETE ON stock_adjustments
  FOR EACH ROW EXECUTE FUNCTION prevent_stock_adjustment_mutation();

-- Pharmacist review: a prescription is checked (patient, allergies, doses, interactions) and validated before it is
-- dispensed. A query sends it back to the prescriber with a note; it stays in the queue until validated.
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS review_status text CHECK (review_status IN ('VALIDATED','QUERIED'));
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(user_id);
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS review_note text CHECK (char_length(review_note) <= 1000);
