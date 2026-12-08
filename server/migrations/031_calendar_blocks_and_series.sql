-- Calendar: time that is not a patient visit (a meeting, lunch) and repeated bookings.
--  - calendar_blocks: a doctor's or therapist's own time (or, with no one set, the whole clinic's) shown on the calendar.
--    It is not a patient appointment, so it is never sent to the online booking system as a booking; it does stop
--    patients being booked over it (and online slots in it).
--  - series_id groups appointments (and blocks) booked together with "repeat every day", so the rest of a series can be
--    deleted at once.

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS series_id uuid;
CREATE INDEX IF NOT EXISTS appointments_series_idx ON appointments (series_id) WHERE series_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS calendar_blocks (
  block_id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id      uuid NOT NULL DEFAULT default_location_id() REFERENCES locations(location_id),
  kind             text NOT NULL CHECK (kind IN ('MEETING', 'LUNCH')),
  title            text,
  provider_user    uuid REFERENCES users(user_id),
  starts_at        timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  series_id        uuid,
  note             text,
  created_by       uuid REFERENCES users(user_id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES users(user_id),
  updated_at       timestamptz
);
CREATE INDEX IF NOT EXISTS calendar_blocks_when_idx ON calendar_blocks (location_id, starts_at);
CREATE INDEX IF NOT EXISTS calendar_blocks_provider_idx ON calendar_blocks (provider_user, starts_at);
CREATE INDEX IF NOT EXISTS calendar_blocks_series_idx ON calendar_blocks (series_id) WHERE series_id IS NOT NULL;
