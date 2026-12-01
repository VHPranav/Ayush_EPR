-- Prevent producers from inserting between the backfill and trigger installation.
LOCK TABLE integration_outbox IN ACCESS EXCLUSIVE MODE;
CREATE SEQUENCE integration_outbox_seq MAXVALUE 9007199254740991;
ALTER TABLE integration_outbox ADD COLUMN seq bigint UNIQUE,
  ADD COLUMN published_at timestamptz;
ALTER SEQUENCE integration_outbox_seq OWNED BY integration_outbox.seq;

WITH ordered AS (
  SELECT event_id, row_number() OVER (ORDER BY created_at, event_id) AS seq
  FROM integration_outbox
)
UPDATE integration_outbox AS outbox SET seq = ordered.seq, published_at = outbox.created_at
FROM ordered WHERE outbox.event_id = ordered.event_id;

CREATE INDEX integration_outbox_publication ON integration_outbox(published_at, seq);

SELECT setval('integration_outbox_seq', COALESCE(max(seq), 1), count(*) > 0)
FROM integration_outbox;

-- Serialize sequence allocation until the producer's transaction commits or
-- rolls back. Deferring allocation keeps this lock out of the ordinary write path.
CREATE FUNCTION assign_integration_event_seq() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(728411040);
  UPDATE integration_outbox
  SET seq = nextval('integration_outbox_seq'), published_at = clock_timestamp()
  WHERE event_id = NEW.event_id;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER assign_integration_event_seq
AFTER INSERT ON integration_outbox
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION assign_integration_event_seq();
