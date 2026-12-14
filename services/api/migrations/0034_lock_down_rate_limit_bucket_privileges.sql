-- The rate-limit bucket contains hashed caller identifiers and is only
-- accessed by the trusted API database connection. Do not expose it to PUBLIC.
-- This follow-up migration also hardens databases where migration 0033 has
-- already been applied.
REVOKE ALL PRIVILEGES ON TABLE api_rate_limit_buckets FROM PUBLIC;
