ALTER TABLE doctor_leave ADD COLUMN reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200);
