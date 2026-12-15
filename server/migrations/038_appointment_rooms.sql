-- A room for an ordinary appointment (consultation, follow-up), optional. The same room cannot hold an appointment and a
-- therapy session, or two appointments, at the same time; the server refuses such a booking.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES treatment_rooms(room_id);
CREATE INDEX IF NOT EXISTS idx_appointments_room ON appointments (room_id, appointment_at) WHERE room_id IS NOT NULL;
