import { createHmac, randomBytes } from "node:crypto";
import { hashPassword } from "./auth-crypto.mjs";
import { AuthError } from "./auth-service.mjs";

const PURPOSES = new Set(["verify_email", "verify_phone", "password_reset"]);
const TTL_MS = { verify_email: 30 * 60_000, verify_phone: 5 * 60_000, password_reset: 15 * 60_000 };
const normalize = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";

export function createAccountSecurityService(pool, { secret = process.env.ACCOUNT_SECURITY_TOKEN_SECRET } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required");
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) {
    throw new Error("ACCOUNT_SECURITY_TOKEN_SECRET must contain at least 32 bytes");
  }
  const digest = (value) => createHmac("sha256", secret).update(value).digest("hex");

  return {
    async issue(userId, purpose, destination) {
      if (!PURPOSES.has(purpose) || typeof userId !== "string" || !userId) throw new AuthError("Invalid security challenge");
      const normalizedDestination = normalize(destination);
      if (!normalizedDestination || normalizedDestination.length > 254) throw new AuthError("Invalid verification destination");
      const rawToken = randomBytes(32).toString("base64url");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "UPDATE account_security_challenges SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL",
          [userId,purpose],
        );
        await client.query(
          "INSERT INTO account_security_challenges(user_id,purpose,destination_hash,token_hash,expires_at) VALUES($1,$2,$3,$4,$5)",
          [userId,purpose,digest(normalizedDestination),digest(rawToken),new Date(Date.now()+TTL_MS[purpose])],
        );
        await client.query("COMMIT");
        return { token: rawToken, expiresInSeconds: TTL_MS[purpose] / 1000 };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },

    async consume(rawToken, purpose) {
      if (!PURPOSES.has(purpose) || typeof rawToken !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(rawToken)) {
        throw new AuthError("Invalid or expired security code", 400);
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const selected = await client.query(
          "SELECT id,user_id FROM account_security_challenges WHERE token_hash=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>now() AND attempts<10 FOR UPDATE",
          [digest(rawToken),purpose],
        );
        if (!selected.rowCount) throw new AuthError("Invalid or expired security code", 400);
        const challenge = selected.rows[0];
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL",[challenge.id]);
        if (purpose === "verify_email") {
          await client.query("UPDATE users SET email_verified_at=now(),updated_at=now() WHERE id=$1",[challenge.user_id]);
        } else if (purpose === "verify_phone") {
          await client.query("UPDATE users SET phone_verified_at=now(),updated_at=now() WHERE id=$1",[challenge.user_id]);
        }
        await client.query("COMMIT");
        return { userId: challenge.user_id, purpose };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },

    async resetPassword(rawToken, password) {
      if (typeof password !== "string" || password.length < 12 || password.length > 128) {
        throw new AuthError("Password must be between 12 and 128 characters", 400);
      }
      if (typeof rawToken !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(rawToken)) {
        throw new AuthError("Invalid or expired security code", 400);
      }
      const passwordHash = await hashPassword(password);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const selected = await client.query(
          "SELECT id,user_id FROM account_security_challenges WHERE token_hash=$1 AND purpose='password_reset' AND consumed_at IS NULL AND expires_at>now() AND attempts<10 FOR UPDATE",
          [digest(rawToken)],
        );
        if (!selected.rowCount) throw new AuthError("Invalid or expired security code", 400);
        const { id, user_id: userId } = selected.rows[0];
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1",[id]);
        await client.query("UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2",[passwordHash,userId]);
        await client.query("UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",[userId]);
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL",[userId]);
        await client.query("COMMIT");
        return { ok: true };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },
  };
}
