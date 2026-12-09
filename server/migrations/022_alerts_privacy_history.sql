-- Safety and governance: red-flag alerts on a patient, the patient's privacy and contact preferences (GDPR), a history
-- of every appointment change (reschedule, cancel, no-show), and a log of printed documents (in audit_log).
CREATE TABLE IF NOT EXISTS patient_alerts (
  alert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  severity text NOT NULL DEFAULT 'CRITICAL' CHECK (severity IN ('CRITICAL', 'WARNING')),
  category text NOT NULL DEFAULT 'RED_FLAG' CHECK (category IN ('RED_FLAG', 'CLINICAL', 'SAFEGUARDING', 'ADMIN')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  details text CHECK (char_length(details) <= 2000),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid REFERENCES users(user_id),
  resolved_at timestamptz,
  resolution text CHECK (char_length(resolution) <= 2000)
);
CREATE INDEX IF NOT EXISTS idx_patient_alerts_active ON patient_alerts (patient_id) WHERE active;

-- Kept apart from patients so changing a preference does not touch the patient row (or its integration triggers).
CREATE TABLE IF NOT EXISTS patient_privacy (
  patient_id uuid PRIMARY KEY REFERENCES patients(patient_id) ON DELETE CASCADE,
  contact_email boolean NOT NULL DEFAULT true,
  contact_sms boolean NOT NULL DEFAULT true,
  contact_phone boolean NOT NULL DEFAULT true,
  reminders boolean NOT NULL DEFAULT true,
  marketing boolean NOT NULL DEFAULT false,
  share_with_gp boolean NOT NULL DEFAULT false,
  research boolean NOT NULL DEFAULT false,
  photos boolean NOT NULL DEFAULT false,
  notes text CHECK (char_length(notes) <= 1000),
  updated_by uuid REFERENCES users(user_id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointment_changes (
  change_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
  changed_by uuid REFERENCES users(user_id),
  changed_at timestamptz NOT NULL DEFAULT now(),
  old_at timestamptz, new_at timestamptz,
  old_provider uuid, new_provider uuid,
  old_duration integer, new_duration integer,
  old_status text, new_status text,
  reason text CHECK (char_length(reason) <= 500)
);
CREATE INDEX IF NOT EXISTS idx_appointment_changes ON appointment_changes (appointment_id, changed_at);

-- Every change to an appointment's time, practitioner, length or status is recorded, whoever makes it (staff in the EPR,
-- or the online booking sync). The EPR sets ayush.user_id / ayush.change_reason for the transaction; the sync does not.
CREATE OR REPLACE FUNCTION log_appointment_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.appointment_at IS DISTINCT FROM OLD.appointment_at OR NEW.provider_user IS DISTINCT FROM OLD.provider_user
     OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO appointment_changes(appointment_id,changed_by,old_at,new_at,old_provider,new_provider,old_duration,new_duration,old_status,new_status,reason)
    VALUES (NEW.appointment_id, NULLIF(current_setting('ayush.user_id', true), '')::uuid, OLD.appointment_at, NEW.appointment_at, OLD.provider_user, NEW.provider_user,
            OLD.duration_minutes, NEW.duration_minutes, OLD.status, NEW.status, NULLIF(left(current_setting('ayush.change_reason', true), 500), ''));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_appointment_change ON appointments;
CREATE TRIGGER trg_appointment_change AFTER UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION log_appointment_change();
