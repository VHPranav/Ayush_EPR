CREATE TABLE integration_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 billing_currency text NOT NULL DEFAULT 'EUR', currency_locked boolean NOT NULL DEFAULT false,
 default_country_code text NOT NULL DEFAULT '91' CHECK(default_country_code ~ '^[1-9][0-9]{0,2}$'),
 timezone text NOT NULL DEFAULT 'Asia/Kolkata', webhook_url text, encrypted_secret bytea, enabled boolean NOT NULL DEFAULT false
);
INSERT INTO integration_settings(currency_locked) SELECT EXISTS(SELECT 1 FROM billing_accounts);
CREATE FUNCTION lock_invoice_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE integration_settings SET currency_locked=true WHERE NOT currency_locked;
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_currency_lock BEFORE INSERT ON billing_accounts FOR EACH ROW EXECUTE FUNCTION lock_invoice_currency();
CREATE FUNCTION guard_invoice_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.currency_locked AND (NOT NEW.currency_locked OR NEW.billing_currency <> OLD.billing_currency) THEN
   RAISE EXCEPTION 'currency_locked' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_currency BEFORE UPDATE ON integration_settings FOR EACH ROW EXECUTE FUNCTION guard_invoice_currency();

CREATE TABLE integration_keys (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key_hash bytea UNIQUE NOT NULL, prefix text NOT NULL, scopes text[] NOT NULL,
 created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz, revoked_at timestamptz
);
CREATE TABLE integration_idempotency (
 key_id uuid REFERENCES integration_keys, token text, fingerprint text NOT NULL, status integer, response jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(key_id,token)
);
CREATE TABLE integration_outbox (
 event_id uuid PRIMARY KEY, event_key text UNIQUE, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz DEFAULT now(), delivered_at timestamptz, last_code text
);
CREATE INDEX integration_events_time ON integration_outbox(created_at,event_id);
CREATE FUNCTION integration_event(kind text, fields jsonb, dedupe text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE id uuid := gen_random_uuid();
BEGIN
 INSERT INTO integration_outbox(event_id,event_key,payload) VALUES(id,dedupe,fields || jsonb_build_object('type',kind,'event_id',id))
 ON CONFLICT(event_key) DO NOTHING;
END $$;
ALTER TABLE patients ADD COLUMN phone_normalized text, ADD COLUMN external_source text, ADD COLUMN external_id text;
CREATE INDEX patients_phone_exact ON patients(phone_normalized);
CREATE FUNCTION integration_phone(raw text, country text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE digits text;
BEGIN
 IF raw IS NULL OR trim(raw) !~ '^\+?[0-9 ().-]+$' THEN RETURN NULL; END IF;
 digits := regexp_replace(raw,'[^0-9]','','g');
 IF digits LIKE '00%' THEN digits := substr(digits,3);
 ELSIF length(digits)=10 AND trim(raw) NOT LIKE '+%' THEN digits := country || digits;
 ELSIF length(digits)<10 AND trim(raw) NOT LIKE '+%' THEN RETURN NULL;
 END IF;
 RETURN CASE WHEN digits ~ '^[1-9][0-9]{7,14}$' THEN digits END;
END $$;
UPDATE patients SET phone_normalized=integration_phone(phone,(SELECT default_country_code FROM integration_settings));
CREATE FUNCTION patient_integration_phone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.phone_normalized := integration_phone(NEW.phone,(SELECT default_country_code FROM integration_settings));
 RETURN NEW;
END $$;
CREATE TRIGGER normalize_patient BEFORE INSERT OR UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION patient_integration_phone();
CREATE FUNCTION queue_patient_lead() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.phone_normalized IS NOT NULL THEN
 PERFORM integration_event('lead_created',jsonb_strip_nulls(jsonb_build_object('patient_id',NEW.patient_id,'name',NEW.name,
 'phone',NEW.phone_normalized,'email',NULLIF(NEW.email,''),'source','epr')),'lead:' || NEW.patient_id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER patient_lead AFTER INSERT OR UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION queue_patient_lead();

ALTER TABLE appointments ADD COLUMN external_source text, ADD COLUMN external_id text, ADD COLUMN mode text, ADD COLUMN integration_status text;
CREATE TABLE doctor_availability (
 doctor_id uuid PRIMARY KEY REFERENCES users, speciality text NOT NULL DEFAULT '', slot_minutes integer NOT NULL DEFAULT 30 CHECK(slot_minutes BETWEEN 5 AND 480),
 fee_minor bigint NOT NULL DEFAULT 0 CHECK(fee_minor>=0), notice_minutes integer NOT NULL DEFAULT 0 CHECK(notice_minutes>=0),
 horizon_days integer NOT NULL DEFAULT 60 CHECK(horizon_days BETWEEN 1 AND 366)
);
CREATE TABLE doctor_hours (doctor_id uuid REFERENCES doctor_availability, weekday integer CHECK(weekday BETWEEN 0 AND 6),
 starts time NOT NULL, ends time NOT NULL CHECK(ends>starts), is_break boolean NOT NULL DEFAULT false, PRIMARY KEY(doctor_id,weekday,starts,is_break));
CREATE TABLE doctor_leave (doctor_id uuid REFERENCES doctor_availability, starts timestamptz NOT NULL, ends timestamptz NOT NULL CHECK(ends>starts), PRIMARY KEY(doctor_id,starts));
ALTER TABLE billing_accounts ADD COLUMN appointment_id uuid UNIQUE REFERENCES appointments;
CREATE TABLE payments (payment_id text PRIMARY KEY, appointment_id uuid NOT NULL REFERENCES appointments, invoice_id uuid NOT NULL REFERENCES billing_accounts,
 amount_minor bigint NOT NULL CHECK(amount_minor>0), currency text NOT NULL, reference text, paid_at timestamptz NOT NULL);
CREATE TRIGGER payment_currency_lock BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION lock_invoice_currency();
CREATE TABLE enquiries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, phone_normalized text UNIQUE NOT NULL, source text NOT NULL,
 status text NOT NULL CHECK(status IN ('new','won','lost')));
CREATE FUNCTION integration_appointment_state() RETURNS trigger LANGUAGE plpgsql AS $$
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
 WHEN 'CHECKED_IN' THEN 'checked_in' ELSE 'cancelled' END;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER integration_appointment_state BEFORE INSERT OR UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION integration_appointment_state();
CREATE FUNCTION queue_appointment_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.external_source='waflo' AND NEW.provider_user IS NOT NULL AND (TG_OP='INSERT' OR
 (OLD.integration_status,OLD.provider_user,OLD.appointment_at,OLD.duration_minutes) IS DISTINCT FROM
 (NEW.integration_status,NEW.provider_user,NEW.appointment_at,NEW.duration_minutes)) THEN
 PERFORM integration_event('appointment_status_changed',jsonb_build_object('appointment',jsonb_build_object(
 'id',NEW.appointment_id,'status',NEW.integration_status,'slot',jsonb_build_object('doctor_id',NEW.provider_user,
 'start_at',NEW.appointment_at,'end_at',NEW.appointment_at+make_interval(mins=>NEW.duration_minutes)))));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER queue_appointment_change AFTER INSERT OR UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION queue_appointment_change();
