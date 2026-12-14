-- Provider-owned IDs, scoped to one database, mode and dedicated OAuth account.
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
