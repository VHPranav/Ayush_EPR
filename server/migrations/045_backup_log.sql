-- Backup log: every backup the clinic knows of, so System health can show the age of the last one where no backup
-- folder is visible to the server (Render). Downloads from System health are added automatically; Render backups
-- that were checked, manual exports and restore drills are recorded by an administrator.
CREATE TABLE IF NOT EXISTS backup_log (
  log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('DOWNLOAD', 'RENDER_BACKUP', 'MANUAL_EXPORT', 'SERVER_BACKUP', 'RESTORE_DRILL')),
  taken_at timestamptz NOT NULL,
  recorded_by uuid REFERENCES users(user_id),
  file_name text,
  bytes bigint CHECK (bytes IS NULL OR bytes >= 0),
  stored_where text,
  verified boolean,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS backup_log_taken_idx ON backup_log (taken_at DESC);
