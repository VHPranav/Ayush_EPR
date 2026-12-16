-- The history of one record (Timeline > click an entry) is read from the audit log by record id.
CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_log (record_id);
