-- Standard assessment scales (pain, sleep, stress, wellbeing…), outcome scores tied to a scale and a point in the
-- treatment (baseline, before / after a session, review), and the patient's planned review points (2 / 4 / 12 weeks…).
CREATE TABLE IF NOT EXISTS assessment_scales (
  scale_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  domain text NOT NULL CHECK (char_length(domain) BETWEEN 1 AND 80),
  min_score numeric NOT NULL DEFAULT 0,
  max_score numeric NOT NULL DEFAULT 10,
  -- true: a higher score is better; false: lower is better; null: neither (e.g. weight)
  higher_is_better boolean,
  unit text CHECK (char_length(unit) <= 20),
  patient_reported boolean NOT NULL DEFAULT false,
  description text CHECK (char_length(description) <= 500),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_score > min_score)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_assessment_scales_name ON assessment_scales (lower(name));

INSERT INTO assessment_scales (name, domain, min_score, max_score, higher_is_better, unit, patient_reported, description, sort_order) VALUES
  ('Pain (NRS 0–10)', 'Pain', 0, 10, false, NULL, true, '0 = no pain, 10 = worst pain imaginable', 1),
  ('Sleep quality (0–10)', 'Sleep', 0, 10, true, NULL, true, '0 = very poor, 10 = excellent', 2),
  ('Stress level (0–10)', 'Stress', 0, 10, false, NULL, true, '0 = no stress, 10 = extreme stress', 3),
  ('Energy level (0–10)', 'Energy', 0, 10, true, NULL, true, '0 = exhausted, 10 = full of energy', 4),
  ('Digestion (0–10)', 'Digestion', 0, 10, true, NULL, true, '0 = very poor, 10 = excellent', 5),
  ('WHO-5 Wellbeing Index', 'Wellbeing', 0, 100, true, '%', true, 'Five questions, raw score × 4', 6),
  ('Mobility / range of motion (0–10)', 'Function', 0, 10, true, NULL, false, 'Clinician-rated, 0 = none, 10 = full', 7),
  ('Body weight', 'Body', 20, 300, NULL, 'kg', false, NULL, 8),
  ('Blood pressure (systolic)', 'Body', 60, 260, false, 'mmHg', false, NULL, 9)
ON CONFLICT DO NOTHING;

ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS scale_id uuid REFERENCES assessment_scales(scale_id);
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS timepoint text CHECK (timepoint IN ('BASELINE', 'BEFORE', 'AFTER', 'REVIEW', 'FOLLOW_UP'));
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS patient_reported boolean NOT NULL DEFAULT false;
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES treatment_sessions(id) ON DELETE SET NULL;
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS review_id uuid;
CREATE INDEX IF NOT EXISTS idx_outcomes_patient_scale ON outcomes (patient_id, scale_id, assessment_date);

CREATE TABLE IF NOT EXISTS review_points (
  review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  location_id uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id),
  enrolment_id uuid REFERENCES patient_programmes(enrolment_id) ON DELETE SET NULL,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  weeks integer CHECK (weeks BETWEEN 0 AND 260),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'DUE' CHECK (status IN ('DUE', 'DONE', 'CANCELLED')),
  notes text CHECK (char_length(notes) <= 2000),
  done_at timestamptz,
  done_by uuid REFERENCES users(user_id),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_review_points_patient ON review_points (patient_id, due_date);
CREATE INDEX IF NOT EXISTS idx_review_points_due ON review_points (location_id, status, due_date);
DO $$ BEGIN
  ALTER TABLE outcomes ADD CONSTRAINT outcomes_review_fk FOREIGN KEY (review_id) REFERENCES review_points(review_id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The clinic's default review schedule, in weeks after the start of treatment.
INSERT INTO app_settings (key, value) VALUES ('reviews', '{"weeks":[2,4,12]}') ON CONFLICT (key) DO NOTHING;
