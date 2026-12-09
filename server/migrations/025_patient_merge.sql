-- Merging duplicate patient records. A merge is requested by one person and approved by a second, senior person.
-- On approval everything linked to the duplicate moves to the kept record. The duplicate row is never deleted: it is
-- archived with merged_into set, so its patient number still resolves to the kept record and the audit trail of both
-- numbers stays intact.
ALTER TABLE patients ADD COLUMN merged_into uuid REFERENCES patients(patient_id);
ALTER TABLE patients ADD COLUMN merged_at timestamptz;
ALTER TABLE patients ADD CONSTRAINT patients_not_merged_into_self CHECK (merged_into IS NULL OR merged_into <> patient_id);
CREATE INDEX patients_merged_into ON patients(merged_into) WHERE merged_into IS NOT NULL;

CREATE TABLE patient_merges (
  merge_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keep_id uuid NOT NULL REFERENCES patients(patient_id),
  duplicate_id uuid NOT NULL REFERENCES patients(patient_id),
  keep_uhid text NOT NULL,
  duplicate_uhid text NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED')),
  requested_by uuid NOT NULL REFERENCES users(user_id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(user_id),
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
  moved jsonb,
  CHECK (keep_id <> duplicate_id),
  -- The approver must be a second person.
  CHECK (decided_by IS NULL OR status = 'CANCELLED' OR decided_by <> requested_by)
);
-- One open request per record on either side.
CREATE UNIQUE INDEX patient_merges_open_duplicate ON patient_merges(duplicate_id) WHERE status = 'REQUESTED';
CREATE INDEX patient_merges_status ON patient_merges(status, requested_at DESC);

-- Saved clinical records and chart corrections stay append-only. The only change allowed is moving them to the kept
-- record during an approved merge (the EPR sets ayush.patient_merge for that transaction), and nothing else may change.
CREATE OR REPLACE FUNCTION prevent_clinical_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('ayush.patient_merge', true) = 'on'
     AND (to_jsonb(NEW) - 'patient_id') = (to_jsonb(OLD) - 'patient_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Clinical history is append-only; create a reasoned amendment';
END $$;

-- Nothing new may be attached to a merged (archived) duplicate, whichever screen or integration tries it.
CREATE FUNCTION reject_merged_patient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM patients WHERE patient_id = NEW.patient_id AND merged_into IS NOT NULL) THEN
    RAISE EXCEPTION 'This patient record was merged into another record' USING ERRCODE = 'AY409';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT DISTINCT k.conrelid::regclass::text FROM pg_constraint k
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY(k.conkey) AND a.attname = 'patient_id'
     WHERE k.contype = 'f' AND k.confrelid = 'patients'::regclass AND k.conrelid <> 'patient_merges'::regclass
  LOOP
    EXECUTE format('CREATE TRIGGER reject_merged_patient BEFORE INSERT OR UPDATE OF patient_id ON %s FOR EACH ROW EXECUTE FUNCTION reject_merged_patient()', t);
  END LOOP;
END $$;

-- A merge must not announce either record to Waflo as a new lead (the duplicate is archived; the kept record may only
-- have received the duplicate's phone number, which Waflo already knows).
CREATE OR REPLACE FUNCTION queue_patient_lead() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.merged_into IS NULL AND NEW.phone_normalized IS NOT NULL AND current_setting('ayush.patient_merge', true) IS DISTINCT FROM 'on' THEN
 PERFORM integration_event('lead_created',jsonb_strip_nulls(jsonb_build_object('patient_id',NEW.patient_id,'name',NEW.name,
 'phone',NEW.phone_normalized,'email',NULLIF(NEW.email,''),'source','epr')),'lead:' || NEW.patient_id);
 END IF;
 RETURN NEW;
END $$;
