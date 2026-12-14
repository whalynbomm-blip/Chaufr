-- The rate-limit bucket contains hashed caller identifiers and is only
-- accessed by the trusted API database connection. Do not expose it to
-- PUBLIC or Supabase client roles. This follow-up migration also hardens
-- databases where migration 0033 has already been applied.
REVOKE ALL PRIVILEGES ON TABLE api_rate_limit_buckets FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE api_rate_limit_buckets FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE api_rate_limit_buckets FROM authenticated';
  END IF;
END
$$;
