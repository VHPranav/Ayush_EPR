-- Money received and paid back: each payment against an invoice, and each refund, with how it was paid. Daily
-- receipts and the financial summaries are built from these.
CREATE TABLE IF NOT EXISTS receipt_year_sequence (
  year integer PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS receipts (
  receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE,
  account_id uuid NOT NULL REFERENCES billing_accounts(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id),
  kind text NOT NULL CHECK (kind IN ('PAYMENT', 'REFUND')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('CASH', 'CARD', 'BANK', 'OTHER')),
  reference text CHECK (char_length(reference) <= 200),
  reason text CHECK (char_length(reason) <= 500),
  received_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_receipts_day ON receipts (location_id, received_at);
CREATE INDEX IF NOT EXISTS idx_receipts_account ON receipts (account_id);
