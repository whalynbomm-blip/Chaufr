import test from "node:test";
import assert from "node:assert/strict";
import { applyMigrations, databaseTlsEnabled } from "./database.mjs";

test("database connections require TLS in production and allow explicit staging TLS", () => {
  assert.equal(databaseTlsEnabled({ NODE_ENV: "production", DB_SSL: "false" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "production" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "test", DB_SSL: "true" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "test" }), false);
});

const databaseUrl = process.env.DATABASE_URL;

test("PostgreSQL migrations create the Chaufr schema and run idempotently", {
  skip: !databaseUrl && "DATABASE_URL is not set; PostgreSQL integration test skipped",
}, async () => {
  const { Pool } = await import("pg");
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `chaufr_test_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });

  try {
    const first = await applyMigrations(pool);
    const second = await applyMigrations(pool);
    assert.deepEqual(second, first);
    for (const migration of [
      "0001_initial_schema.sql",
      "0003_auth_sessions.sql",
      "0026_manual_driver_approval.sql",
      "0027_driver_selfie_verification.sql",
      "0030_enable_rls_public_tables.sql",
      "0031_revoke_direct_client_table_privileges.sql",
      "0032_scheduled_reminder_delivery_retry.sql",
    ]) {
      assert.ok(first.includes(migration), `expected migration ${migration}`);
    }

    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = $1",
      [schema],
    );
    const names = new Set(tables.rows.map((row) => row.table_name));
    for (const required of ["users", "trips", "driver_presence", "trip_offers", "auth_sessions", "schema_migrations"]) {
      assert.ok(names.has(required), `expected ${required} table`);
    }

    const applied = await pool.query("SELECT filename FROM schema_migrations ORDER BY filename");
    assert.deepEqual(applied.rows.map((row) => row.filename), first);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
