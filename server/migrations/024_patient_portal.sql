-- Patient portal: staff give a patient a private link (token) that expires. With it the patient sees a read-only view
-- of their appointments, prescriptions, allergies, invoices and planned reviews, and can change their contact and
-- data-sharing preferences. Only a hash of the token is stored. Links can be revoked at any time.
CREATE TABLE IF NOT EXISTS portal_links (
  link_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  location_id uuid REFERENCES locations(location_id),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(user_id),
  last_used_at timestamptz,
  use_count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_portal_links_patient ON portal_links (patient_id, created_at DESC);

-- Who last changed the preferences: staff in the EPR or the patient in the portal.
ALTER TABLE patient_privacy ADD COLUMN IF NOT EXISTS updated_via text NOT NULL DEFAULT 'STAFF' CHECK (updated_via IN ('STAFF', 'PORTAL'));
