-- Whole-invoice discounts and the reason for any discount. The invoice discount is spread over the lines before PDV
-- (billing_items.invoice_discount), so each line's net and PDV stay correct; the reason is internal.
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS discount_reason text;
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS invoice_discount_type text CHECK (invoice_discount_type IN ('PCT','AMOUNT'));
ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS invoice_discount_value numeric(12,2);
ALTER TABLE billing_items ADD COLUMN IF NOT EXISTS invoice_discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (invoice_discount >= 0);
