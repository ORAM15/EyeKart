-- Effective grants, including PUBLIC and inherited or column-only privileges.
WITH roles AS (
  SELECT oid, rolname, rolsuper, rolbypassrls
  FROM pg_roles WHERE rolname IN ('anonymous','authenticated','neon_auth')
), objects AS (
  SELECT oid, relkind FROM pg_class
  WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','f','m','v','S')
), routines AS (
  SELECT p.oid FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
    AND NOT EXISTS (
      SELECT FROM pg_depend WHERE classid='pg_proc'::regclass AND objid=p.oid AND deptype='e'
    )
)
SELECT rolname,
  rolsuper OR rolbypassrls OR has_schema_privilege(r.oid,'public','CREATE')
    OR pg_has_role(r.oid,'neondb_owner','MEMBER') AS unsafe_role,
  (SELECT count(*) FROM objects o WHERE CASE WHEN relkind='S' THEN
    has_sequence_privilege(r.oid,o.oid,'USAGE,SELECT,UPDATE')
    ELSE has_table_privilege(r.oid,o.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(r.oid,o.oid,'SELECT,INSERT,UPDATE,REFERENCES') END) AS accessible_relations,
  (SELECT count(*) FROM routines p WHERE has_function_privilege(r.oid,p.oid,'EXECUTE')) AS executable_routines,
  (SELECT count(*) FROM objects) AS relation_total,
  (SELECT count(*) FROM routines) AS routine_total
FROM roles r ORDER BY rolname
