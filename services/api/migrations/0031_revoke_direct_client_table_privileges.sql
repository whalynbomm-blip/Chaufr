-- Chaufr uses its authenticated API and private PostgreSQL connection exclusively.
-- Supabase client roles must not receive direct table privileges. RLS alone does
-- not block TRUNCATE, TRIGGER, or REFERENCES privileges.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
