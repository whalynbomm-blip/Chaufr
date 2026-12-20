import { createHmac, randomBytes } from "node:crypto";
import { hashPassword } from "./auth-crypto.mjs";
import { AuthError } from "./auth-service.mjs";

const TTL_MS = { verify_email: 30 * 60_000, verify_phone: 5 * 60_000, password_reset: 15 * 60_000 };
const normalize = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";

export function createAccountSecurityService(pool, {
  secret = process.env.ACCOUNT_SECURITY_TOKEN_SECRET,
  deliver = null,
} = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required");
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) throw new Error("ACCOUNT_SECURITY_TOKEN_SECRET must contain at least 32 bytes");
  const digest = (value) => createHmac("sha256", secret).update(value).digest("hex");

  const issue = async (userId, purpose, destination) => {
    const rawToken = randomBytes(32).toString("base64url");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL",[userId,purpose]);
      await client.query(
        "INSERT INTO account_security_challenges(user_id,purpose,destination_hash,token_hash,expires_at) VALUES($1,$2,$3,$4,$5)",
        [userId,purpose,digest(normalize(destination)),digest(rawToken),new Date(Date.now()+TTL_MS[purpose])],
      );
      await client.query("COMMIT");
      return rawToken;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally { client.release(); }
  };

  const sendChallenge = async (destination, purpose, token) => {
    if (typeof deliver !== "function") throw new AuthError("Account message delivery is not configured",503);
    try {
      // Delivery adapters must use HTTPS and must not persist message bodies or
      // verification links in application logs.
      await deliver({ destination, purpose, token, expiresInSeconds: TTL_MS[purpose] / 1000 });
    } catch (error) {
      // A failed send must not leave a live token that the recipient never got.
      await pool.query(
        "UPDATE account_security_challenges SET consumed_at=now() WHERE token_hash=$1 AND consumed_at IS NULL",
        [digest(token)],
      );
      throw error;
    }
  };

  return {
    async requestVerification(identifier, purpose) {
      if (!["verify_email","verify_phone"].includes(purpose)) throw new AuthError("Invalid verification purpose");
      if (typeof deliver !== "function") throw new AuthError("Account message delivery is not configured",503);
      const normalized = normalize(identifier);
      const column = purpose === "verify_email" ? "email" : "phone_e164";
      const result = await pool.query(
        `SELECT id,${column} AS destination FROM users WHERE ${column}=$1 AND status<>'closed' LIMIT 1`,
        [normalized],
      );
      // Generic response prevents account enumeration.
      if (result.rowCount) {
        const user = result.rows[0];
        const token = await issue(user.id,purpose,user.destination);
        await sendChallenge(user.destination,purpose,token);
      }
      return { message: "If the account and destination are eligible, a verification message will be sent." };
    },

    async requestPasswordReset(identifier) {
      if (typeof deliver !== "function") throw new AuthError("Account message delivery is not configured",503);
      const normalized = normalize(identifier);
      const result = await pool.query(
        "SELECT id,email,phone_e164,email_verified_at,phone_verified_at FROM users WHERE (email=$1 OR phone_e164=$1) AND status<>'closed' LIMIT 1",
        [normalized],
      );
      if (result.rowCount) {
        const user = result.rows[0];
        const destination = user.email_verified_at ? user.email : user.phone_verified_at ? user.phone_e164 : null;
        if (destination) {
          const token = await issue(user.id,"password_reset",destination);
          await sendChallenge(destination,"password_reset",token);
        }
      }
      return { message: "If the account has a verified recovery destination, a reset message will be sent." };
    },

    async consume(rawToken, purpose) {
      // Password-reset tokens must only be accepted by resetPassword(), which
      // changes the credential and revokes sessions atomically.
      if (!["verify_email","verify_phone"].includes(purpose) || typeof rawToken !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(rawToken)) {
        throw new AuthError("Invalid or expired security code",400);
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const selected = await client.query(
          "SELECT c.id,c.user_id,c.destination_hash,u.email,u.phone_e164 FROM account_security_challenges c JOIN users u ON u.id=c.user_id WHERE c.token_hash=$1 AND c.purpose=$2 AND c.consumed_at IS NULL AND c.expires_at>now() AND c.attempts<10 FOR UPDATE OF c",
          [digest(rawToken),purpose],
        );
        if (!selected.rowCount) {
          // Count a token presented for the wrong purpose too; repeated guesses
          // against a known challenge permanently consume it after ten attempts.
          await client.query(
            "UPDATE account_security_challenges SET attempts=attempts+1, consumed_at=CASE WHEN attempts+1>=10 THEN now() ELSE consumed_at END " +
            "WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() AND attempts<10",
            [digest(rawToken)],
          );
          await client.query("COMMIT");
          throw new AuthError("Invalid or expired security code",400);
        }
        const challenge = selected.rows[0];
        const currentDestination = purpose === "verify_email" ? challenge.email : challenge.phone_e164;
        if (!currentDestination || digest(normalize(currentDestination)) !== challenge.destination_hash) {
          await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1",[challenge.id]);
          await client.query("COMMIT");
          throw new AuthError("Invalid or expired security code",400);
        }
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL",[challenge.id]);
        if (purpose === "verify_email") await client.query("UPDATE users SET email_verified_at=now(),updated_at=now() WHERE id=$1",[challenge.user_id]);
        if (purpose === "verify_phone") await client.query("UPDATE users SET phone_verified_at=now(),updated_at=now() WHERE id=$1",[challenge.user_id]);
        await client.query("COMMIT");
        return { ok:true };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },

    async resetPassword(rawToken,password) {
      if (typeof password !== "string" || password.length<12 || password.length>128) throw new AuthError("Password must be between 12 and 128 characters",400);
      if (typeof rawToken !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(rawToken)) throw new AuthError("Invalid or expired security code",400);
      const passwordHash = await hashPassword(password);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const selected = await client.query(
          "SELECT c.id,c.user_id,c.destination_hash,u.email,u.phone_e164,u.email_verified_at,u.phone_verified_at FROM account_security_challenges c JOIN users u ON u.id=c.user_id WHERE c.token_hash=$1 AND c.purpose='password_reset' AND c.consumed_at IS NULL AND c.expires_at>now() AND c.attempts<10 FOR UPDATE OF c",
          [digest(rawToken)],
        );
        if (!selected.rowCount) {
          await client.query(
            "UPDATE account_security_challenges SET attempts=attempts+1, consumed_at=CASE WHEN attempts+1>=10 THEN now() ELSE consumed_at END " +
            "WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() AND attempts<10",
            [digest(rawToken)],
          );
          await client.query("COMMIT");
          throw new AuthError("Invalid or expired security code",400);
        }
        const challenge = selected.rows[0];
        const userId = challenge.user_id;
        const currentDestination = challenge.email_verified_at ? challenge.email : challenge.phone_verified_at ? challenge.phone_e164 : null;
        if (!currentDestination || digest(normalize(currentDestination)) !== challenge.destination_hash) {
          await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1",[challenge.id]);
          await client.query("COMMIT");
          throw new AuthError("Invalid or expired security code",400);
        }
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE id=$1",[challenge.id]);
        await client.query("UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2",[passwordHash,userId]);
        await client.query("UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",[userId]);
        await client.query("UPDATE account_security_challenges SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL",[userId]);
        await client.query("COMMIT");
        return { ok:true };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },
  };
}
