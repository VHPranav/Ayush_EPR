-- A patient booked from the calendar with only an age has an estimated date of birth (1 January of the birth year).
-- The flag marks it so screens can say "estimated"; a real date (staff correction or the intake form) clears it.
ALTER TABLE patients ADD COLUMN IF NOT EXISTS dob_estimated boolean NOT NULL DEFAULT false;
