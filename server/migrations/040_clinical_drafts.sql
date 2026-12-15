-- Unsigned drafts of the structured clinical forms (Doctor, Initial exam, Ayurveda assessment, Treatment plan, Notes),
-- saved automatically while the clinician types so nothing is lost if the tab closes or the connection drops.
-- One draft per patient, form and author; signing the record removes it. Drafts are not part of the signed record.
CREATE TABLE IF NOT EXISTS clinical_drafts (
  draft_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  section text NOT NULL CHECK (section IN ('INTEGRATED_CLINICAL_ASSESSMENT','INITIAL_EXAM','AYURVEDA_ASSESSMENT','TREATMENT_PLAN','NOTE')),
  user_id uuid NOT NULL REFERENCES users(user_id),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, section, user_id)
);
CREATE INDEX IF NOT EXISTS idx_clinical_drafts_user ON clinical_drafts(user_id, updated_at DESC);
