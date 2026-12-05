-- Per-location money settings: a treatment can have its own price at a location (otherwise the standard rate applies),
-- and each location can number its invoices in its own series (e.g. "PR-LDN 1/2027"). The main location keeps the
-- existing "PR n/year" series. A location's own seller details are kept in app_settings under 'invoice:<location id>'.
CREATE TABLE IF NOT EXISTS treatment_location_prices (
  treatment_id uuid NOT NULL REFERENCES treatment_master(treatment_id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES locations(location_id) ON DELETE CASCADE,
  rate numeric(12,2) NOT NULL CHECK (rate >= 0),
  updated_by uuid REFERENCES users(user_id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (treatment_id, location_id)
);

ALTER TABLE locations ADD COLUMN IF NOT EXISTS invoice_prefix text CHECK (invoice_prefix ~ '^[A-Z0-9-]{1,12}$');

CREATE TABLE IF NOT EXISTS invoice_series_sequence (
  prefix text NOT NULL,
  year integer NOT NULL,
  last_number integer NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, year)
);
