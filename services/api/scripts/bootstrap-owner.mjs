import { Pool } from "pg";
import { hashPassword } from "../src/auth-crypto.mjs";
import { databaseTlsEnabled } from "../src/database.mjs";

const email = String(process.env.OWNER_BOOTSTRAP_EMAIL ?? "").trim().toLowerCase();
const displayName = String(process.env.OWNER_BOOTSTRAP_DISPLAY_NAME ?? "").trim();
const password = process.env.OWNER_BOOTSTRAP_PASSWORD ?? "";
const enabled = process.env.ALLOW_OWNER_BOOTSTRAP === "true";
const databaseUrl = String(process.env.DATABASE_URL ?? "").trim();

if (!enabled) throw new Error("Set ALLOW_OWNER_BOOTSTRAP=true for this one-time command.");
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("OWNER_BOOTSTRAP_EMAIL must be a valid email.");
if (displayName.length < 2 || displayName.length > 80) throw new Error("OWNER_BOOTSTRAP_DISPLAY_NAME must be 2–80 characters.");
if (password.length < 12 || password.length > 128) throw new Error("OWNER_BOOTSTRAP_PASSWORD must be 12–128 characters.");

const passwordHash = await hashPassword(password);
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: databaseTlsEnabled() ? { rejectUnauthorized: true } : false,
  max: 1,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 15_000,
});
const lockId = 73824119;
try {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [lockId]);
    await client.query("BEGIN");
    const existing = await client.query("SELECT id FROM users WHERE role='owner' LIMIT 1");
    if (existing.rowCount) throw new Error("An owner account already exists. Bootstrap refused; use owner account recovery instead.");
    const inserted = await client.query(
      "INSERT INTO users (email, password_hash, role, status, display_name) VALUES ($1,$2,'owner','active',$3) RETURNING id,email,role,status,display_name",
      [email, passwordHash, displayName],
    );
    await client.query("COMMIT");
    const user = inserted.rows[0];
    console.log("Owner account created:", JSON.stringify({ id: user.id, email: user.email, role: user.role, status: user.status, displayName: user.display_name }));
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    try { await client.query("SELECT pg_advisory_unlock($1)", [lockId]); } finally { client.release(); }
  }
} finally {
  await pool.end();
}
