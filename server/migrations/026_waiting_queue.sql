-- Reception waiting queue. An appointment now moves SCHEDULED → CHECKED_IN (shown as "Waiting") → IN_CONSULTATION →
-- COMPLETED, and the time of each step is kept so reception can see how long a patient has waited.
ALTER TABLE appointments ADD COLUMN checked_in_at timestamptz;
ALTER TABLE appointments ADD COLUMN consultation_started_at timestamptz;
ALTER TABLE appointments ADD COLUMN completed_at timestamptz;

-- The times are stamped by the database whichever screen (or the online booking sync) changes the status.
CREATE FUNCTION stamp_appointment_queue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'CHECKED_IN' THEN
    -- Sent back from the consultation room: keep the original arrival time.
    NEW.checked_in_at := CASE WHEN TG_OP = 'UPDATE' AND OLD.status = 'IN_CONSULTATION' THEN COALESCE(OLD.checked_in_at, now()) ELSE now() END;
    NEW.consultation_started_at := NULL;
  ELSIF NEW.status = 'IN_CONSULTATION' THEN
    NEW.checked_in_at := COALESCE(NEW.checked_in_at, now());
    NEW.consultation_started_at := now();
  ELSIF NEW.status = 'COMPLETED' THEN
    NEW.completed_at := now();
  ELSIF NEW.status = 'SCHEDULED' THEN
    NEW.checked_in_at := NULL; NEW.consultation_started_at := NULL; NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_appointment_queue BEFORE INSERT OR UPDATE OF status ON appointments
  FOR EACH ROW EXECUTE FUNCTION stamp_appointment_queue();

-- Waflo knows no "in consultation" state: it is reported as checked_in, and moving from waiting to the consultation
-- room sends no second event. Otherwise unchanged from migration 013 (any other status still maps as before).
CREATE OR REPLACE FUNCTION integration_appointment_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.external_source IS DISTINCT FROM 'waflo' THEN RETURN NEW; END IF;
 IF NEW.provider_user IS NULL THEN
 IF TG_OP='UPDATE' AND OLD.provider_user IS NOT NULL THEN
 INSERT INTO audit_log(action,table_name,record_id) VALUES('INTEGRATION_DOCTOR_UNASSIGNED','appointments',NEW.appointment_id);
 END IF;
 NEW.integration_status := NULL;
 ELSIF TG_OP='INSERT' OR OLD.provider_user IS NULL THEN NEW.integration_status := 'booked';
 ELSIF (OLD.provider_user,OLD.appointment_at,OLD.duration_minutes,OLD.status) IS DISTINCT FROM
 (NEW.provider_user,NEW.appointment_at,NEW.duration_minutes,NEW.status) THEN
 NEW.integration_status := CASE NEW.status WHEN 'SCHEDULED' THEN 'rescheduled' WHEN 'COMPLETED' THEN 'completed'
 WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'IN_CONSULTATION' THEN 'checked_in' WHEN 'NO_SHOW' THEN 'no_show' ELSE 'cancelled' END;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION queue_appointment_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE patient_phone text; state text;
BEGIN
 IF NEW.provider_user IS NULL THEN RETURN NEW; END IF;
 IF NEW.external_source='waflo' THEN
  IF TG_OP='INSERT' OR
   (OLD.integration_status,OLD.provider_user,OLD.appointment_at,OLD.duration_minutes) IS DISTINCT FROM
   (NEW.integration_status,NEW.provider_user,NEW.appointment_at,NEW.duration_minutes) THEN
   PERFORM integration_event('appointment_status_changed',jsonb_build_object('appointment',jsonb_build_object(
   'id',NEW.appointment_id,'status',NEW.integration_status,'slot',jsonb_build_object('doctor_id',NEW.provider_user,
   'start_at',NEW.appointment_at,'end_at',NEW.appointment_at+make_interval(mins=>NEW.duration_minutes)))));
  END IF;
 ELSIF TG_OP='INSERT' OR
  (CASE WHEN OLD.status='IN_CONSULTATION' THEN 'CHECKED_IN' ELSE OLD.status END,OLD.provider_user,OLD.appointment_at,OLD.duration_minutes) IS DISTINCT FROM
  (CASE WHEN NEW.status='IN_CONSULTATION' THEN 'CHECKED_IN' ELSE NEW.status END,NEW.provider_user,NEW.appointment_at,NEW.duration_minutes) THEN
  SELECT phone_normalized INTO patient_phone FROM patients WHERE patient_id=NEW.patient_id;
  IF patient_phone IS NOT NULL THEN
   state := CASE NEW.status WHEN 'SCHEDULED' THEN CASE WHEN TG_OP='INSERT' THEN 'booked' ELSE 'rescheduled' END
    WHEN 'COMPLETED' THEN 'completed' WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'IN_CONSULTATION' THEN 'checked_in'
    WHEN 'NO_SHOW' THEN 'no_show' ELSE 'cancelled' END;
   PERFORM integration_event('appointment_synced',jsonb_build_object(
    'appointment',jsonb_build_object('id',NEW.appointment_id,'status',state,'slot',jsonb_build_object('doctor_id',NEW.provider_user,
    'start_at',NEW.appointment_at,'end_at',NEW.appointment_at+make_interval(mins=>NEW.duration_minutes))),
    'patient',jsonb_build_object('id',NEW.patient_id,'phone',patient_phone)));
  END IF;
 END IF;
 RETURN NEW;
END $$;
