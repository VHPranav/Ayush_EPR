-- 1) Times a treatment room or a therapist cannot be booked (maintenance, cleaning, leave, training…).
--    No times = the whole day.
CREATE TABLE IF NOT EXISTS resource_blocks (
  block_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid REFERENCES treatment_rooms(room_id),
  user_id uuid REFERENCES users(user_id),
  block_date date NOT NULL,
  start_time time,
  end_time time,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((room_id IS NULL) <> (user_id IS NULL)),
  CHECK ((start_time IS NULL AND end_time IS NULL) OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time))
);
CREATE INDEX IF NOT EXISTS idx_resource_blocks_day ON resource_blocks (block_date);

-- 2) Retreats and multi-day programmes: a template (which therapies on which days), and a patient's enrolment in one.
CREATE TABLE IF NOT EXISTS programmes (
  programme_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  days integer NOT NULL CHECK (days BETWEEN 1 AND 90),
  price numeric(12,2),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS programme_items (
  item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id uuid NOT NULL REFERENCES programmes(programme_id) ON DELETE CASCADE,
  treatment_name text NOT NULL,
  day_from integer NOT NULL CHECK (day_from >= 1),
  day_to integer NOT NULL CHECK (day_to >= day_from),
  start_time time NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 600),
  room_id uuid REFERENCES treatment_rooms(room_id),
  sort_order integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS patient_programmes (
  enrolment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
  programme_id uuid REFERENCES programmes(programme_id),
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  price numeric(12,2),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED')),
  notes text,
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_patient_programmes_patient ON patient_programmes (patient_id);

-- A session can belong to a programme, and name its therapy without a prescription line.
ALTER TABLE treatment_sessions
  ADD COLUMN IF NOT EXISTS enrolment_id uuid REFERENCES patient_programmes(enrolment_id),
  ADD COLUMN IF NOT EXISTS treatment_name text;
CREATE INDEX IF NOT EXISTS idx_treatment_sessions_enrolment ON treatment_sessions (enrolment_id);
