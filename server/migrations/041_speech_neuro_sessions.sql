-- Speech therapy and neuro-rehabilitation become session kinds of their own, each with its own fields in details
-- (e.g. the area worked on and accuracy for speech therapy, the assistance level and gait for neuro-rehabilitation).
ALTER TABLE treatment_sessions DROP CONSTRAINT IF EXISTS treatment_sessions_session_type_check;
ALTER TABLE treatment_sessions ADD CONSTRAINT treatment_sessions_session_type_check
  CHECK (session_type IS NULL OR session_type IN ('PANCHAKARMA', 'YOGA', 'PHYSIOTHERAPY', 'SPEECH_THERAPY', 'NEURO_REHAB', 'OTHER'));
