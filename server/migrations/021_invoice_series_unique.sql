-- Invoice numbers are unique within their series (PR, PR-LDN …), so each location's series can start at 1.
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS seq_prefix text NOT NULL DEFAULT 'PR';
DROP INDEX IF EXISTS idx_billing_seq;
CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_series_seq ON billing_accounts(seq_prefix, seq_year, seq_no) WHERE seq_no IS NOT NULL;
