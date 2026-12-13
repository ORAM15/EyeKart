-- Provider-owned IDs, scoped to the sandbox and the dedicated OAuth account.
CREATE TABLE IF NOT EXISTS google_resources (
  service text NOT NULL,
  resource_key text NOT NULL,
  provider_id text NOT NULL,
  url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (service, resource_key),
  UNIQUE (service, provider_id)
);
-- A network crash after a non-idempotent create must leave a durable marker.
CREATE TABLE IF NOT EXISTS google_creation_intents (
  service text NOT NULL,
  resource_key text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (service, resource_key)
);
CREATE TABLE IF NOT EXISTS google_feedback (
  form_id text NOT NULL,
  response_id text NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  submitted_at timestamptz NOT NULL,
  PRIMARY KEY (form_id, response_id)
);
CREATE INDEX IF NOT EXISTS google_feedback_age ON google_feedback(submitted_at);
ALTER TABLE google_feedback ADD COLUMN IF NOT EXISTS mirror_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS google_feedback_mirror ON google_feedback(mirror_id);
