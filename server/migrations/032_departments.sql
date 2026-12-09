-- Departments (e.g. Consultation, Panchakarma, Yoga, Physiotherapy) and what each location offers.
-- Departments are clinic-wide; staff, treatment rooms and treatments (services) can each belong to them.
-- A treatment is offered at every location unless it is marked as not offered at one (treatment_location_unavailable),
-- so existing data keeps working unchanged.
CREATE TABLE IF NOT EXISTS departments (
  department_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  description text,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_name ON departments (lower(name)) WHERE active;

CREATE TABLE IF NOT EXISTS user_departments (
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES departments(department_id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, department_id)
);

ALTER TABLE treatment_rooms  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES departments(department_id);
ALTER TABLE treatment_master ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES departments(department_id);

CREATE TABLE IF NOT EXISTS treatment_location_unavailable (
  treatment_id uuid NOT NULL REFERENCES treatment_master(treatment_id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES locations(location_id) ON DELETE CASCADE,
  set_by uuid REFERENCES users(user_id),
  set_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (treatment_id, location_id)
);
