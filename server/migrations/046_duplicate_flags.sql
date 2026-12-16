-- Possible duplicate patients found after registration (for example a patient who registered themselves on the intake
-- tablet while already having a record). Reception sees them on the Dashboard and the patient's page and either merges
-- the records (Patient merge) or marks the flag "not a duplicate". A flag is never deleted.
CREATE TABLE IF NOT EXISTS duplicate_flags (
  flag_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  UUID NOT NULL REFERENCES patients(patient_id),
  matches     JSONB NOT NULL,            -- [{ patient_id, uhid, name, reasons: [...] }] at the time of the check
  source      TEXT NOT NULL,             -- where the record was made, e.g. 'intake form'
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES users(user_id),
  resolution  TEXT CHECK (resolution IN ('MERGED', 'NOT_DUPLICATE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS duplicate_flags_open_idx ON duplicate_flags (patient_id) WHERE resolved_at IS NULL;
