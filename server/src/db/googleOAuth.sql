-- A single business grant per database, separate from customer Google identities.
CREATE TABLE IF NOT EXISTS google_business_consent (
  state_hash text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge bytea NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS google_business_grant (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  sealed_grant bytea NOT NULL,
  authorized_at timestamptz NOT NULL DEFAULT now(),
  revoke_pending boolean NOT NULL DEFAULT FALSE
);
