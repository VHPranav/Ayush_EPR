-- Deposits (advance payments) and second-person approval of money paid back.
--  * A deposit is money a patient pays in advance at a location (DEP n/year). It is later used to pay invoices
--    (a payment with method DEPOSIT) or, if not used, returned to the patient (DR n/year).
--  * Refunds on an invoice and returns of a deposit are first requested; another person (Finance or Manager) approves
--    them before the money is paid back. The requester can never approve their own request.
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_method_check;
ALTER TABLE receipts ADD CONSTRAINT receipts_method_check CHECK (method IN ('CASH', 'CARD', 'BANK', 'OTHER', 'DEPOSIT'));

CREATE TABLE IF NOT EXISTS deposit_year_sequence (
  year integer PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS deposit_entries (
  entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_number text UNIQUE,
  patient_id uuid NOT NULL REFERENCES patients(patient_id),
  location_id uuid NOT NULL REFERENCES locations(location_id),
  -- DEPOSIT = money in; APPLIED = used to pay an invoice; RETURNED = paid back to the patient.
  kind text NOT NULL CHECK (kind IN ('DEPOSIT', 'APPLIED', 'RETURNED')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text CHECK (method IN ('CASH', 'CARD', 'BANK', 'OTHER')),
  reference text CHECK (char_length(reference) <= 200),
  note text CHECK (char_length(note) <= 500),
  account_id uuid REFERENCES billing_accounts(id),
  receipt_id uuid REFERENCES receipts(receipt_id),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'APPLIED') = (account_id IS NOT NULL AND receipt_id IS NOT NULL)),
  CHECK (kind = 'APPLIED' OR (method IS NOT NULL AND entry_number IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_deposit_entries_patient ON deposit_entries (patient_id, location_id);
CREATE INDEX IF NOT EXISTS idx_deposit_entries_day ON deposit_entries (location_id, created_at);

CREATE TABLE IF NOT EXISTS refund_requests (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('INVOICE_REFUND', 'DEPOSIT_RETURN')),
  account_id uuid REFERENCES billing_accounts(id),
  patient_id uuid NOT NULL REFERENCES patients(patient_id),
  location_id uuid NOT NULL REFERENCES locations(location_id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('CASH', 'CARD', 'BANK', 'OTHER')),
  reference text CHECK (char_length(reference) <= 200),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED')),
  requested_by uuid NOT NULL REFERENCES users(user_id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(user_id),
  decided_at timestamptz,
  decision_note text CHECK (char_length(decision_note) <= 500),
  receipt_id uuid REFERENCES receipts(receipt_id),
  deposit_entry_id uuid REFERENCES deposit_entries(entry_id),
  CHECK ((kind = 'INVOICE_REFUND') = (account_id IS NOT NULL)),
  -- Second person: whoever approves or rejects is not the one who asked.
  CHECK (status IN ('REQUESTED', 'CANCELLED') OR decided_by <> requested_by)
);
CREATE INDEX IF NOT EXISTS idx_refund_requests_open ON refund_requests (location_id, status, requested_at);
CREATE INDEX IF NOT EXISTS idx_refund_requests_account ON refund_requests (account_id);

-- Deposit ledger rows are never changed or removed (a patient merge may move them to the kept record).
CREATE OR REPLACE FUNCTION prevent_deposit_entry_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('ayush.patient_merge', true) = 'on'
     AND (to_jsonb(NEW) - 'patient_id') = (to_jsonb(OLD) - 'patient_id') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Deposit entries are append-only';
END $$;
DROP TRIGGER IF EXISTS deposit_entries_immutable ON deposit_entries;
CREATE TRIGGER deposit_entries_immutable BEFORE UPDATE OR DELETE ON deposit_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_deposit_entry_mutation();

DROP TRIGGER IF EXISTS reject_merged_patient ON deposit_entries;
CREATE TRIGGER reject_merged_patient BEFORE INSERT OR UPDATE OF patient_id ON deposit_entries
  FOR EACH ROW EXECUTE FUNCTION reject_merged_patient();
DROP TRIGGER IF EXISTS reject_merged_patient ON refund_requests;
CREATE TRIGGER reject_merged_patient BEFORE INSERT OR UPDATE OF patient_id ON refund_requests
  FOR EACH ROW EXECUTE FUNCTION reject_merged_patient();

-- Money that actually came in or went out at a location: invoice payments (not those paid from a deposit), refunds,
-- deposits received and deposits returned. Daily receipts and the financial summary count cash from this.
CREATE OR REPLACE VIEW cash_movements AS
  SELECT location_id, received_at AS at, CASE kind WHEN 'PAYMENT' THEN 'IN' ELSE 'OUT' END AS direction,
         CASE kind WHEN 'PAYMENT' THEN 'PAYMENT' ELSE 'REFUND' END AS source, amount, method
    FROM receipts WHERE method <> 'DEPOSIT'
  UNION ALL
  SELECT location_id, created_at, CASE kind WHEN 'DEPOSIT' THEN 'IN' ELSE 'OUT' END,
         CASE kind WHEN 'DEPOSIT' THEN 'DEPOSIT' ELSE 'DEPOSIT_RETURN' END, amount, method
    FROM deposit_entries WHERE kind IN ('DEPOSIT', 'RETURNED');
