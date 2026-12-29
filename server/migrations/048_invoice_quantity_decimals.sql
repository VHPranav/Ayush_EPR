-- Herbal elixir is invoiced per litre, so a small amount needs three decimals (105 ml = 0.105 l).
ALTER TABLE billing_items ALTER COLUMN quantity TYPE numeric(12,3);
