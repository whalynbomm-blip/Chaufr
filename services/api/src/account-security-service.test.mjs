import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { applyMigrations } from "./database.mjs";
import { createAuthService } from "./auth-service.mjs";
import { createAccountSecurityService } from "./account-security-service.mjs";

const databaseUrl = process.env.DATABASE_URL;

test("account recovery uses delivered one-time tokens and revokes every session", {
  skip: !databaseUrl && "DATABASE_URL is not set; PostgreSQL account security integration test skipped",
}, async () => {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = "chaufr_account_security_" + process.pid + "_" + Date.now();
  await admin.query('CREATE SCHEMA "' + schema + '"');
  const pool = new Pool({ connectionString: databaseUrl, options: "-c search_path=" + schema + ",public" });
  try {
    await applyMigrations(pool);
    const auth = createAuthService(pool);
    const account = await auth.register({
      displayName: "Recovery Test",
      email: "recovery-" + process.pid + "@example.com",
      password: "initial-password-123",
    });
    await pool.query("UPDATE users SET email_verified_at=now() WHERE id=$1",[account.user.id]);
    const deliveries = [];
    const security = createAccountSecurityService(pool, {
      secret: "test-account-security-secret-at-least-32-bytes",
      deliver: async (message) => deliveries.push(message),
    });
    const request = await security.requestPasswordReset(account.user.email);
    assert.match(request.message,/If the account/);
    assert.equal(deliveries.length,1);
    assert.equal(deliveries[0].purpose,"password_reset");
    assert.equal("token" in request,false);
    await assert.rejects(
      () => security.consume(deliveries[0].token,"password_reset"),
      /Invalid or expired/,
    );
    await security.resetPassword(deliveries[0].token,"replacement-password-456");
    assert.equal(await auth.authenticate(account.accessToken),null);
    const loggedIn = await auth.login({identifier:account.user.email,password:"replacement-password-456"});
    assert.equal(loggedIn.user.id,account.user.id);
    await assert.rejects(
      () => security.resetPassword(deliveries[0].token,"another-password-789"),
      /Invalid or expired/,
    );

    const failedDeliverySecurity = createAccountSecurityService(pool, {
      secret: "test-account-security-secret-at-least-32-bytes",
      deliver: async () => { throw new Error("provider unavailable"); },
    });
    await assert.rejects(
      () => failedDeliverySecurity.requestVerification(account.user.email,"verify_email"),
      /provider unavailable/,
    );
    const failedChallenge = await pool.query(
      "SELECT consumed_at FROM account_security_challenges WHERE user_id=$1 AND purpose='verify_email' ORDER BY created_at DESC LIMIT 1",
      [account.user.id],
    );
    assert.ok(failedChallenge.rows[0]?.consumed_at, "a token must be invalidated when delivery fails");

    const attemptSecurity = createAccountSecurityService(pool, {
      secret: "test-account-security-secret-at-least-32-bytes",
      deliver: async (message) => deliveries.push(message),
    });
    await attemptSecurity.requestVerification(account.user.email, "verify_email");
    const verificationToken = deliveries.at(-1).token;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await assert.rejects(
        () => attemptSecurity.consume(verificationToken, "verify_phone"),
        /Invalid or expired/,
      );
    }
    const exhausted = await pool.query(
      "SELECT attempts,consumed_at FROM account_security_challenges WHERE user_id=$1 AND purpose='verify_email' ORDER BY created_at DESC LIMIT 1",
      [account.user.id],
    );
    assert.equal(exhausted.rows[0].attempts, 10);
    assert.ok(exhausted.rows[0].consumed_at, "ten wrong-purpose attempts must consume the challenge");
  } finally {
    await pool.end();
    await admin.query('DROP SCHEMA "' + schema + '" CASCADE');
    await admin.end();
  }
});
