-- Client API roles may use the application schema but must not create objects in it.
-- This is separate from table/sequence/function ACL revocation because CREATE is
-- a schema-level privilege and is not covered by REVOKE ALL ON ALL TABLES.
DO $$
DECLARE
  target_schema TEXT := current_schema();
  client_role TEXT;
BEGIN
  EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC', target_schema);
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM %I', target_schema, client_role);
    END IF;
  END LOOP;
END
$$;
