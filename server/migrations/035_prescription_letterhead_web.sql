-- The clinic's website, https://ayushuk.com/, follows the email on the prescription letterhead. Saved prescription
-- settings that carry the Ayush email but no web address yet (e.g. as set by migration 034) get it added; a letterhead
-- that already names a website is left as staff wrote it.
UPDATE app_settings SET value = jsonb_set(value, '{en,letterhead}', to_jsonb(
  replace(value->'en'->>'letterhead', 'Email: ayushmontenegro@gmail.com', 'Email: ayushmontenegro@gmail.com; Web: https://ayushuk.com/')))
 WHERE key = 'prescription' AND value->'en'->>'letterhead' LIKE '%Email: ayushmontenegro@gmail.com%'
   AND value->'en'->>'letterhead' !~* 'web\s*:';

UPDATE app_settings SET value = jsonb_set(value, '{me,letterhead}', to_jsonb(
  replace(value->'me'->>'letterhead', 'Email: ayushmontenegro@gmail.com', 'Email: ayushmontenegro@gmail.com; Web: https://ayushuk.com/')))
 WHERE key = 'prescription' AND value->'me'->>'letterhead' LIKE '%Email: ayushmontenegro@gmail.com%'
   AND value->'me'->>'letterhead' !~* 'web\s*:';
