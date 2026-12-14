import { createHash } from "node:crypto";

/**
 * PostgreSQL-backed fixed-window limiter. The UPSERT is atomic across API
 * instances; only a one-way digest of the caller key is persisted.
 */
export function createDatabaseWindowRateLimiter(pool, { limit, windowMs, namespace = "api" } = {}) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL query pool is required");
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError("limit must be a positive integer");
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError("windowMs must be a positive integer");
  if (typeof namespace !== "string" || !/^[a-z0-9:_-]{1,48}$/i.test(namespace)) throw new TypeError("Invalid rate-limit namespace");
  let calls = 0;

  return {
    async consume(key) {
      if (typeof key !== "string" || !key) throw new TypeError("rate-limit key must be a non-empty string");
      const bucketKey = createHash("sha256").update(namespace).update("\0").update(key).digest("hex");
      const result = await pool.query(
        `INSERT INTO api_rate_limit_buckets (bucket_key, request_count, reset_at)
         VALUES ($1, 1, now() + ($2 * interval '1 millisecond'))
         ON CONFLICT (bucket_key) DO UPDATE SET
           request_count = CASE
             WHEN api_rate_limit_buckets.reset_at <= now() THEN 1
             ELSE api_rate_limit_buckets.request_count + 1
           END,
           reset_at = CASE
             WHEN api_rate_limit_buckets.reset_at <= now()
               THEN now() + ($2 * interval '1 millisecond')
             ELSE api_rate_limit_buckets.reset_at
           END
         RETURNING request_count, GREATEST(0, (EXTRACT(EPOCH FROM (reset_at - now())) * 1000)::bigint) AS retry_after_ms`,
        [bucketKey, windowMs],
      );
      calls += 1;
      // Opportunistic bounded retention cleanup; safe when multiple instances run.
      if (calls % 500 === 0) {
        await pool.query("DELETE FROM api_rate_limit_buckets WHERE reset_at < now() - interval '1 day'");
      }
      const row = result.rows[0];
      return Number(row.request_count) <= limit
        ? { allowed: true, remaining: Math.max(0, limit - Number(row.request_count)), resetAt: null }
        : { allowed: false, retryAfterMs: Number(row.retry_after_ms) };
    },
  };
}
