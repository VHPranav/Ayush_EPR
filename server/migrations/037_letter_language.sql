-- The language a letter was written in (English or Montenegrin), so it prints with labels in the same language.
ALTER TABLE letters ADD COLUMN IF NOT EXISTS language text;
ALTER TABLE letters DROP CONSTRAINT IF EXISTS letters_language_check;
ALTER TABLE letters ADD CONSTRAINT letters_language_check CHECK (language IS NULL OR language IN ('en', 'me'));
