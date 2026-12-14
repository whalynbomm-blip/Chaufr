-- Chaufr uses its authenticated API and private PostgreSQL connection exclusively.
-- Supabase client roles must not receive direct table privileges. RLS alone does
-- not block TRUNCATE, TRIGGER, or REFERENCES privileges.
-- Apply to the active schema (public in staging/production) so isolated tests
-- exercise the same privilege changes without touching the real public schema.
DO $$
DECLARE
  target_schema TEXT := current_schema();
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA %I FROM anon', target_schema);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL PRIVILEGES ON TABLES FROM anon', target_schema);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA %I FROM authenticated', target_schema);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL PRIVILEGES ON TABLES FROM authenticated', target_schema);
  END IF;
END
$$;
