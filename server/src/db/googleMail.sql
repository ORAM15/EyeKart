-- No recipient, subject, body, token or patient information is stored here.
-- A claim survives the worker process. A NULL message ID is an unknown outcome.
CREATE TABLE IF NOT EXISTS google_mail_claims (
  job_id text PRIMARY KEY,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  message_id text UNIQUE
);
CREATE INDEX IF NOT EXISTS google_mail_claims_time ON google_mail_claims(claimed_at);

-- One short statement in autocommit mode. Serialize check + reserve, never HTTP.
CREATE OR REPLACE FUNCTION google_claim_mail(p_job_id text, p_limit integer)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('spexlens:google-mail-rolling-budget'));
  SELECT message_id INTO prev FROM google_mail_claims WHERE job_id=p_job_id;
  IF FOUND THEN
    RETURN CASE WHEN prev IS NULL THEN 'UNKNOWN' ELSE 'ACCEPTED:' || prev END;
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR
    (SELECT count(*) FROM google_mail_claims WHERE claimed_at > clock_timestamp() - interval '24 hours') >= p_limit
  THEN
    RETURN 'QUOTA';
  END IF;
  INSERT INTO google_mail_claims(job_id) VALUES (p_job_id);
  RETURN 'CLAIMED';
END $$;
