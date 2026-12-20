import { Pool } from "pg";
import { applyMigrations, getPendingMigrations } from "../src/database.mjs";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required to run migrations.");
if (process.env.CHAUFR_MIGRATION_PREFLIGHT_APPROVED !== "true") {
  throw new Error(
    "Migration execution is blocked. Complete docs/STAGING_DATABASE_MIGRATION_PREFLIGHT.md and the migration 0028 duplicate-trip check, then set CHAUFR_MIGRATION_PREFLIGHT_APPROVED=true for this one-off command.",
  );
}

const pool = new Pool({
  connectionString,
  ssl: process.env.NODE_ENV === "production" || process.env.DB_SSL === "true"
    ? { rejectUnauthorized: true }
    : false,
  max: 1,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 30_000,
});

try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const pending = await getPendingMigrations(pool);
  if (pending.includes("0037_revoke_global_client_default_privileges.sql")
      && process.env.CHAUFR_ACK_GLOBAL_DEFAULT_ACL_CHANGE !== "true") {
    throw new Error(
      "Migration 0037 changes global default privileges across schemas. Review every affected schema and set CHAUFR_ACK_GLOBAL_DEFAULT_ACL_CHANGE=true only after explicit approval.",
    );
  }
  if (!pending.length) {
    console.log("Chaufr database is already up to date; no migrations applied.");
  } else {
    console.log("Applying reviewed Chaufr migrations:", pending.join(", "));
    await applyMigrations(pool);
    console.log("Chaufr migrations completed.");
  }
} finally {
  await pool.end();
}
