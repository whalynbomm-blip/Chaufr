-- Enable row-level security on every table in the exposed public schema.
-- Chaufr mobile clients must call the backend API; they must never connect
-- directly to these tables using a Supabase publishable/anon key.
--
-- The API uses a server-side PostgreSQL connection. Keep DATABASE_URL private.
-- This migration intentionally creates no client policies: access is mediated
-- by the authenticated API service layer, not direct Supabase Data API access.

DO $$
DECLARE
  table_record RECORD;
BEGIN
  FOR table_record IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',
      table_record.tablename
    );
  END LOOP;
END
$$;
