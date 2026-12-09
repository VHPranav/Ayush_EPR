-- Clinic locations (Ayush Montenegro, Ayush London, Vivum centres…). Patient records are shared by every location;
-- rooms, schedules, appointments, programmes and invoices belong to one location. Each staff member works at one or
-- more locations and picks one when signing in (Super Administrators may use every location).
CREATE TABLE IF NOT EXISTS locations (
  location_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{2,8}$'),
  address text,
  country text,
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS locations_code ON locations (code);
CREATE UNIQUE INDEX IF NOT EXISTS locations_one_default ON locations (is_default) WHERE is_default;

-- The clinic as it is today.
INSERT INTO locations (name, code, country, is_default) VALUES ('Ayush Montenegro', 'ME', 'Montenegro', true);

/** Location used when a record does not say (existing data, the Waflo integration, older code paths). */
CREATE OR REPLACE FUNCTION default_location_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT location_id FROM locations WHERE is_default LIMIT 1 $$;

CREATE TABLE IF NOT EXISTS user_locations (
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES locations(location_id),
  PRIMARY KEY (user_id, location_id)
);
INSERT INTO user_locations (user_id, location_id) SELECT user_id, default_location_id() FROM users;

-- The location a signed-in session works in.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES locations(location_id);

-- Records that belong to a location. Everything existing is Montenegro.
ALTER TABLE treatment_rooms    ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
ALTER TABLE treatment_sessions ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
ALTER TABLE appointments       ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
ALTER TABLE billing_accounts   ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
ALTER TABLE programmes         ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
ALTER TABLE patient_programmes ADD COLUMN IF NOT EXISTS location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id);
-- The location where a patient was first registered (for reports; the record itself is shared). Adding the column
-- fills existing patients with the default, without an UPDATE (which would fire the Waflo lead trigger).
ALTER TABLE patients           ADD COLUMN IF NOT EXISTS location_id uuid DEFAULT default_location_id() REFERENCES locations(location_id);

-- Room names only need to be unique within a location.
DROP INDEX IF EXISTS treatment_rooms_name;
CREATE UNIQUE INDEX IF NOT EXISTS treatment_rooms_name ON treatment_rooms (location_id, lower(name)) WHERE active;

CREATE INDEX IF NOT EXISTS idx_appointments_location ON appointments (location_id, appointment_at);
CREATE INDEX IF NOT EXISTS idx_treatment_sessions_location ON treatment_sessions (location_id, session_date);
CREATE INDEX IF NOT EXISTS idx_billing_accounts_location ON billing_accounts (location_id, account_date);
