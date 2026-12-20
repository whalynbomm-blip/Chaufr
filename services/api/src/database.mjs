import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const migrationsDirectory = fileURLToPath(new URL("../migrations/", import.meta.url));
const MIGRATION_LOCK_ID = 73_628_104;

export async function listMigrations(directory = migrationsDirectory) {
  return (await readdir(directory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
    .sort();
}

export async function getPendingMigrations(pool, directory = migrationsDirectory) {
  const filenames = await listMigrations(directory);
  const result = await pool.query(
    "SELECT filename FROM schema_migrations ORDER BY filename",
  );
  const applied = new Set(result.rows.map((row) => row.filename));
  const unknown = [...applied].filter((filename) => !filenames.includes(filename));
  if (unknown.length) {
    throw new Error(
      `Database migration ledger contains migration(s) missing from this release: ${unknown.join(", ")}. Restore the original migration files; never delete or rename an applied migration.`,
    );
  }
  return filenames.filter((filename) => !applied.has(filename));
}

export async function applyMigrations(pool, directory = migrationsDirectory) {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

    const filenames = await listMigrations(directory);
    for (const filename of filenames) {
      const existing = await client.query(
        "SELECT 1 FROM schema_migrations WHERE filename = $1",
        [filename],
      );
      if (existing.rowCount) continue;

      const sqlPath = pathToFileURL(`${directory.endsWith("/") ? directory : directory + "/"}${filename}`);
      const sql = await readFile(sqlPath, "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [filename],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Database migration ${filename} failed: ${error.message}`, { cause: error });
      }
    }
    return filenames;
  } finally {
    try { await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]); }
    finally { client.release(); }
  }
}

export async function assertMigrationLedger(pool) {
  // Match the unqualified schema_migrations queries used by the migration
  // runner: resolve the ledger through this connection's active search_path.
  const ledger = await pool.query(
    "SELECT to_regclass('schema_migrations') AS migration_ledger",
  );
  if (!ledger.rows[0]?.migration_ledger) {
    throw new Error("Database migration ledger is missing from the active search_path. Run the reviewed migration command before starting Chaufr.");
  }
  return true;
}

export function databaseTlsEnabled(env = process.env) {
  return env.NODE_ENV === "production" || env.DB_SSL === "true";
}

export async function connectDatabase({
  connectionString = process.env.DATABASE_URL,
  ssl = databaseTlsEnabled(),
} = {}) {
  if (!connectionString) throw new TypeError("DATABASE_URL is required");
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });

  try {
    await pool.query("SELECT 1");
    await assertMigrationLedger(pool);
    const pending = await getPendingMigrations(pool);
    if (pending.length) {
      throw new Error(
        `Database has ${pending.length} pending migration(s): ${pending.join(", ")}. Startup never applies migrations. Review the migration preflight and run npm run migrate explicitly.`,
      );
    }
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}
