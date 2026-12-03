-- 1) Phone matching: understand national-format numbers (07983 988172, 020 7946 0958) so existing patients are
--    found from WhatsApp numbers (447983988172). Before this, such numbers normalised to NULL (never matched) and a
--    duplicate patient was created.
CREATE OR REPLACE FUNCTION integration_phone(raw text, country text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE digits text; international boolean;
BEGIN
 IF raw IS NULL OR trim(raw) !~ '^\+?[0-9 ().-]+$' THEN RETURN NULL; END IF;
 international := trim(raw) LIKE '+%';
 digits := regexp_replace(raw,'[^0-9]','','g');
 IF NOT international THEN
  IF digits LIKE '00%' THEN digits := substr(digits,3);                                           -- 0044 7983 988172
  ELSIF digits LIKE '0%' AND length(digits) BETWEEN 10 AND 12 THEN digits := country || substr(digits,2);  -- 07983 988172
  ELSIF length(digits)=10 THEN digits := country || digits;                                       -- 9876543210
  ELSIF length(digits)<10 THEN RETURN NULL;
  END IF;
 END IF;
 RETURN CASE WHEN digits ~ '^[1-9][0-9]{7,14}$' THEN digits END;
END $$;

-- Re-match existing patients. The lead trigger is paused so old patients are not all announced as new leads.
ALTER TABLE patients DISABLE TRIGGER patient_lead;
UPDATE patients SET phone_normalized=integration_phone(phone,(SELECT default_country_code FROM integration_settings))
 WHERE phone IS NOT NULL;
ALTER TABLE patients ENABLE TRIGGER patient_lead;

-- 2) A no-show is its own status (it used to be reported as "cancelled").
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
 WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'NO_SHOW' THEN 'no_show' ELSE 'cancelled' END;
 END IF;
 RETURN NEW;
END $$;

-- 3) Appointments entered directly in the EPR (reception, phone, walk-in) are announced too, as a separate
--    "appointment_synced" event that also carries the patient's phone, so the CRM knows about them.
--    Appointments made through the integration keep their existing "appointment_status_changed" event.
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
  (OLD.status,OLD.provider_user,OLD.appointment_at,OLD.duration_minutes) IS DISTINCT FROM
  (NEW.status,NEW.provider_user,NEW.appointment_at,NEW.duration_minutes) THEN
  SELECT phone_normalized INTO patient_phone FROM patients WHERE patient_id=NEW.patient_id;
  IF patient_phone IS NOT NULL THEN
   state := CASE NEW.status WHEN 'SCHEDULED' THEN CASE WHEN TG_OP='INSERT' THEN 'booked' ELSE 'rescheduled' END
    WHEN 'COMPLETED' THEN 'completed' WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'NO_SHOW' THEN 'no_show' ELSE 'cancelled' END;
   PERFORM integration_event('appointment_synced',jsonb_build_object(
    'appointment',jsonb_build_object('id',NEW.appointment_id,'status',state,'slot',jsonb_build_object('doctor_id',NEW.provider_user,
    'start_at',NEW.appointment_at,'end_at',NEW.appointment_at+make_interval(mins=>NEW.duration_minutes))),
    'patient',jsonb_build_object('id',NEW.patient_id,'phone',patient_phone)));
  END IF;
 END IF;
 RETURN NEW;
END $$;
