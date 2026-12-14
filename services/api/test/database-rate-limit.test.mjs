import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseWindowRateLimiter } from "../src/database-rate-limit.mjs";

function createFakePool() {
  const buckets = new Map();
  return {
    buckets,
    async query(sql, values = []) {
      if (sql.startsWith("DELETE FROM api_rate_limit_buckets")) return { rowCount: 0, rows: [] };
      assert.match(sql, /INSERT INTO api_rate_limit_buckets/);
      const [key, windowMs] = values;
      assert.match(key, /^[a-f0-9]{64}$/);
      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 1, resetAt: now + windowMs };
      } else {
        bucket.count += 1;
      }
      buckets.set(key, bucket);
      return { rows: [{ request_count: bucket.count, retry_after_ms: Math.max(0, bucket.resetAt - now) }] };
    },
  };
}

test("database limiter shares a bucket across limiter instances", async () => {
  const pool = createFakePool();
  const first = createDatabaseWindowRateLimiter(pool, { limit: 2, windowMs: 60_000, namespace: "login" });
  const second = createDatabaseWindowRateLimiter(pool, { limit: 2, windowMs: 60_000, namespace: "login" });
  assert.equal((await first.consume("same-account")).allowed, true);
  assert.equal((await second.consume("same-account")).allowed, true);
  const blocked = await first.consume("same-account");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
});

test("database limiter isolates namespaces and caller keys", async () => {
  const pool = createFakePool();
  const login = createDatabaseWindowRateLimiter(pool, { limit: 1, windowMs: 60_000, namespace: "login" });
  const routes = createDatabaseWindowRateLimiter(pool, { limit: 1, windowMs: 60_000, namespace: "routes" });
  assert.equal((await login.consume("same-key")).allowed, true);
  assert.equal((await routes.consume("same-key")).allowed, true);
  assert.equal((await login.consume("other-key")).allowed, true);
});

test("database limiter validates its configuration and key", async () => {
  const pool = createFakePool();
  assert.throws(() => createDatabaseWindowRateLimiter(pool, { limit: 0, windowMs: 1000 }), /limit/);
  const limiter = createDatabaseWindowRateLimiter(pool, { limit: 1, windowMs: 1000 });
  await assert.rejects(() => limiter.consume(""), /key/);
});
