-- Treatment sessions record what kind of session it was (Panchakarma, Yoga, Physiotherapy or Other) and the
-- fields specific to that kind (e.g. asanas for yoga, pain before/after and exercises for physiotherapy) in
-- details. Existing sessions keep no type and are shown as "Other"; nothing already recorded changes.
ALTER TABLE treatment_sessions ADD COLUMN IF NOT EXISTS session_type text;
ALTER TABLE treatment_sessions ADD COLUMN IF NOT EXISTS details jsonb;
DO $$ BEGIN
  ALTER TABLE treatment_sessions ADD CONSTRAINT treatment_sessions_session_type_check
    CHECK (session_type IS NULL OR session_type IN ('PANCHAKARMA', 'YOGA', 'PHYSIOTHERAPY', 'OTHER'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE treatment_sessions DROP CONSTRAINT IF EXISTS treatment_sessions_details_object;
ALTER TABLE treatment_sessions ADD CONSTRAINT treatment_sessions_details_object
  CHECK (details IS NULL OR jsonb_typeof(details) = 'object');
