-- The clinic's prescriptions now carry the Ayush Ayurveda and Yoga Therapy Centre letterhead, Dr. Prabodh Raghavan as
-- the doctor and ayushmontenegro@gmail.com as the email. Prescription settings saved earlier (Prescription >
-- Prescription settings) that still show the old Datathreya letterhead, the old doctor or the old email addresses are
-- brought up to date; any other wording staff have changed is kept.
UPDATE app_settings SET value = jsonb_set(value, '{en,letterhead}', to_jsonb(
  E'AYUSH AYURVEDA AND YOGA THERAPY CENTRE D.O.O.\n109, Nikšićki ulica, Gornja Gorica, Podgorica 81000, Montenegro\nMobile: +382 (0)6933 0057; Email: ayushmontenegro@gmail.com'::text))
 WHERE key = 'prescription' AND value->'en'->>'letterhead' ~* '(dath|datatre)';

UPDATE app_settings SET value = jsonb_set(value, '{me,letterhead}', to_jsonb(
  E'AYUSH AYURVEDA AND YOGA THERAPY CENTRE D.O.O.\n109, Nikšićki ulica, Gornja Gorica, Podgorica 81000, Montenegro\nMob: +382 (0)6933 0057; Email: ayushmontenegro@gmail.com'::text))
 WHERE key = 'prescription' AND value->'me'->>'letterhead' ~* '(dath|datatre)';

UPDATE app_settings SET value = jsonb_set(value, '{en,doctor}', to_jsonb(E'Ayurvedic Doctor\nDr. PRABODH RAGHAVAN'::text))
 WHERE key = 'prescription' AND value->'en'->>'doctor' ~* 'ramankut';

UPDATE app_settings SET value = jsonb_set(value, '{me,doctor}', to_jsonb(E'Ajurvedski doktor\nDr PRABODH RAGHAVAN'::text))
 WHERE key = 'prescription' AND value->'me'->>'doctor' ~* 'ramankut';

UPDATE app_settings SET value = jsonb_set(value, '{en,advice}', to_jsonb(
  replace(replace(value->'en'->>'advice', 'dathahealthinstitute@gmail.com', 'ayushmontenegro@gmail.com'), 'cg@dathathreya.com', 'ayushmontenegro@gmail.com')))
 WHERE key = 'prescription' AND value->'en'->>'advice' ~* '(dathahealthinstitute@gmail\.com|cg@dathathreya\.com)';

UPDATE app_settings SET value = jsonb_set(value, '{me,advice}', to_jsonb(
  replace(replace(value->'me'->>'advice', 'dathahealthinstitute@gmail.com', 'ayushmontenegro@gmail.com'), 'cg@dathathreya.com', 'ayushmontenegro@gmail.com')))
 WHERE key = 'prescription' AND value->'me'->>'advice' ~* '(dathahealthinstitute@gmail\.com|cg@dathathreya\.com)';
