-- The medicine master catalogue: one entry per medicine (name, formulation, strength, unit) with its ingredients,
-- optionally linked to its Herbal product sheet. Stock batches and prescriptions point to it.
ALTER TABLE medicine_master ADD COLUMN IF NOT EXISTS ingredients text NOT NULL DEFAULT '';
ALTER TABLE medicine_master ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE medicine_master ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE medicine_master ADD COLUMN IF NOT EXISTS herbal_product_id uuid REFERENCES herbal_products(id);
ALTER TABLE medicine_master ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- One active entry per name + formulation + strength, whatever the case or blanks.
CREATE UNIQUE INDEX IF NOT EXISTS medicine_master_unique_active
  ON medicine_master (lower(name), COALESCE(form, ''), lower(COALESCE(strength, ''))) WHERE active;
-- The original constraint also counted archived entries, so an archived medicine could never be added again.
ALTER TABLE medicine_master DROP CONSTRAINT IF EXISTS medicine_master_name_form_strength_key;
