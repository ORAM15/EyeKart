-- Never turn an earlier multi-provider sandbox into a launch database.
DO $$
BEGIN
 IF to_regclass('google_services') IS NOT NULL AND to_regclass('google_environment') IS NULL THEN
   RAISE EXCEPTION 'Use an isolated database for Gmail and Drive';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS google_environment (
 singleton boolean PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 environment text NOT NULL CHECK(environment IN ('sandbox','live'))
);
CREATE TABLE IF NOT EXISTS google_services (
 service text PRIMARY KEY CHECK(service IN ('drive','gmail')), enabled boolean NOT NULL DEFAULT false,
 last_success_at timestamptz, quota jsonb, last_error text
);
INSERT INTO google_services(service) VALUES ('drive'),('gmail')
ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS google_jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 service text NOT NULL REFERENCES google_services, kind text NOT NULL, entity_id text NOT NULL,
 payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','failed','confirmed','skipped','ambiguous','dead')),
 reconcile boolean NOT NULL DEFAULT false, lease uuid, next_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
 last_error text, provider_id text
);
CREATE INDEX IF NOT EXISTS google_ready ON google_jobs(next_at,id) WHERE status IN ('pending','failed','running');
CREATE INDEX IF NOT EXISTS google_sequence ON google_jobs(service,entity_id,id) WHERE status <> 'confirmed';
CREATE TABLE IF NOT EXISTS google_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid, action text NOT NULL, job_id bigint, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION google_enqueue(s text,k text,e text,p jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 -- Source transitions are serialized by their own row locks. Identical snapshots
 -- coalesce. A -> B -> A remains three distinct transitions.
 IF k='sync' AND EXISTS (
   SELECT 1 FROM (SELECT payload FROM google_jobs WHERE service=s AND entity_id=e AND kind=k
    AND payload->>'register'=p->>'register' ORDER BY id DESC LIMIT 1) latest WHERE payload=p
 ) THEN RETURN; END IF;
 INSERT INTO google_jobs(service,kind,entity_id,payload) VALUES(s,k,e,p) ON CONFLICT DO NOTHING;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS google_single_command ON google_jobs(service,kind)
 WHERE kind <> 'sync' AND status <> 'confirmed';
CREATE TABLE IF NOT EXISTS google_provision_plans (
 session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
 digest text NOT NULL, expires_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS google_mail_event_once ON google_jobs(entity_id,(payload->>'event'))
 WHERE service='gmail' AND kind='sync';
CREATE INDEX IF NOT EXISTS google_latest_projection ON google_jobs(service,entity_id,id DESC);
