-- Doctor review of a running programme: how the patient is doing, how they tolerate the therapies, and the decision —
-- continue as planned, modify the remaining sessions (stop a therapy, replace it with another, add one), or stop the
-- programme early. Reviews are append-only; what each one changed is kept with it.
ALTER TABLE patient_programmes DROP CONSTRAINT IF EXISTS patient_programmes_status_check;
ALTER TABLE patient_programmes ADD CONSTRAINT patient_programmes_status_check
  CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED', 'STOPPED'));

CREATE TABLE IF NOT EXISTS programme_reviews (
  review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrolment_id uuid NOT NULL REFERENCES patient_programmes(enrolment_id),
  patient_id uuid NOT NULL REFERENCES patients(patient_id),
  day_number integer NOT NULL CHECK (day_number >= 1),
  tolerance text NOT NULL CHECK (tolerance IN ('GOOD', 'FAIR', 'POOR')),
  progress text NOT NULL CHECK (char_length(progress) BETWEEN 3 AND 4000),
  decision text NOT NULL CHECK (decision IN ('CONTINUE', 'MODIFY', 'STOP')),
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by uuid NOT NULL REFERENCES users(user_id),
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_programme_reviews_enrolment ON programme_reviews (enrolment_id, reviewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_programme_reviews_patient ON programme_reviews (patient_id);

CREATE OR REPLACE FUNCTION prevent_programme_review_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A patient merge may move the review to the kept record (patient_id only).
  IF TG_OP = 'UPDATE' AND current_setting('ayush.patient_merge', true) = 'on'
     AND (to_jsonb(NEW) - 'patient_id') = (to_jsonb(OLD) - 'patient_id') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Programme reviews are append-only; record a new review instead';
END $$;
DROP TRIGGER IF EXISTS programme_reviews_immutable ON programme_reviews;
CREATE TRIGGER programme_reviews_immutable BEFORE UPDATE OR DELETE ON programme_reviews
  FOR EACH ROW EXECUTE FUNCTION prevent_programme_review_mutation();

-- Nothing new may be added to a patient record that was merged into another (see 025).
DROP TRIGGER IF EXISTS reject_merged_patient ON programme_reviews;
CREATE TRIGGER reject_merged_patient BEFORE INSERT OR UPDATE OF patient_id ON programme_reviews
  FOR EACH ROW EXECUTE FUNCTION reject_merged_patient();
