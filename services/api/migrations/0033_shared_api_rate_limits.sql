-- Shared atomic rate-limit buckets prevent brute-force limits from resetting
-- when requests are spread across multiple API instances or deployments.
CREATE TABLE IF NOT EXISTS api_rate_limit_buckets (
  bucket_key char(64) PRIMARY KEY,
  request_count integer NOT NULL CHECK (request_count >= 0),
  reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS api_rate_limit_buckets_reset_at_idx
  ON api_rate_limit_buckets (reset_at);

-- No application role needs direct table access; API accesses it through the
-- server-side database connection and parameterized statements.
