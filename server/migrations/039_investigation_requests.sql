-- Investigations become a request first (status REQUESTED), then a result (RESULTED), then reviewed by a doctor
-- (REVIEWED); a request can be cancelled with a reason. Existing rows: with a result summary RESULTED, else REQUESTED.
ALTER TABLE investigations
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS urgency text NOT NULL DEFAULT 'ROUTINE',
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS lab text,
  ADD COLUMN IF NOT EXISTS document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS result_by uuid REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_reason text;
UPDATE investigations SET status = CASE WHEN COALESCE(btrim(result_summary), '') <> '' OR result_date IS NOT NULL THEN 'RESULTED' ELSE 'REQUESTED' END
 WHERE status IS NULL;
ALTER TABLE investigations ALTER COLUMN status SET DEFAULT 'REQUESTED', ALTER COLUMN status SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE investigations ADD CONSTRAINT investigations_status CHECK (status IN ('REQUESTED','RESULTED','REVIEWED','CANCELLED'));
  ALTER TABLE investigations ADD CONSTRAINT investigations_urgency CHECK (urgency IN ('ROUTINE','URGENT'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS idx_investigations_status ON investigations (status, requested_date);
