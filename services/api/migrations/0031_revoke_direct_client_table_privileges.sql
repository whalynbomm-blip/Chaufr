-- Chaufr uses its authenticated API and private PostgreSQL connection exclusively.
-- Supabase client roles must not receive direct table privileges. RLS alone does
-- not block TRUNCATE, TRIGGER, or REFERENCES privileges.
-- Local CI PostgreSQL does not create Supabase API roles, so guard role-specific
-- revokes and default privileges while keeping the migration portable.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM authenticated';
  END IF;
END
$$;
