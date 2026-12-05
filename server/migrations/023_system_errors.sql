-- Error log for monitoring: unexpected API failures (HTTP 500, unhandled rejections) and errors reported by staff
-- browsers. Holds no request bodies; messages are trimmed. Rows older than 90 days are pruned by the API.
CREATE TABLE IF NOT EXISTS system_errors (
  error_id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('API', 'WEB')),
  method text,
  path text CHECK (char_length(path) <= 300),
  message text NOT NULL CHECK (char_length(message) <= 1000),
  detail text CHECK (char_length(detail) <= 4000),
  request_id text,
  user_id uuid REFERENCES users(user_id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_system_errors_time ON system_errors (occurred_at DESC);
