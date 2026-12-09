-- Treatment rooms, and which room and therapist a therapy session uses, so the day's therapies can be planned per room
-- without two sessions in the same room (or with the same therapist) at the same time.
CREATE TABLE IF NOT EXISTS treatment_rooms (
  room_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS treatment_rooms_name ON treatment_rooms (lower(name)) WHERE active;

ALTER TABLE treatment_sessions
  ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES treatment_rooms(room_id),
  ADD COLUMN IF NOT EXISTS therapist_id uuid REFERENCES users(user_id);
CREATE INDEX IF NOT EXISTS idx_treatment_sessions_day ON treatment_sessions (session_date, room_id);
