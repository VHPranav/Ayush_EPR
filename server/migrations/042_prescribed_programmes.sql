-- A doctor can prescribe a programme (retreat) in a prescription; reception or a therapist then enrols the patient,
-- and the enrolment remembers the prescription it came from.
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS programme_id uuid REFERENCES programmes(programme_id);
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS programme_name text;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS programme_days integer;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS programme_start date;
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS programme_notes text;
ALTER TABLE patient_programmes ADD COLUMN IF NOT EXISTS prescription_id uuid REFERENCES prescriptions(prescription_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_patient_programmes_prescription ON patient_programmes (prescription_id);
