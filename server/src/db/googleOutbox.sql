CREATE TABLE IF NOT EXISTS google_services (
 service text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false,
 last_success_at timestamptz, quota jsonb, last_error text
);
INSERT INTO google_services(service) VALUES ('drive'),('sheets'),('docs'),('calendar'),('gmail'),('forms'),('analytics')
ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS google_jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 service text NOT NULL REFERENCES google_services, kind text NOT NULL, entity_id text NOT NULL,
 payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','failed','confirmed','ambiguous','dead')),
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
 INSERT INTO google_jobs(service,kind,entity_id,payload) VALUES(s,k,e,p);
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS google_single_command ON google_jobs(service,kind)
 WHERE kind <> 'sync' AND status <> 'confirmed';
CREATE TABLE IF NOT EXISTS google_reports (
  recorded_at timestamptz PRIMARY KEY DEFAULT clock_timestamp(),
  sessions bigint NOT NULL, purchases bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS google_provision_plans (
 session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
 digest text NOT NULL, expires_at timestamptz NOT NULL
);
