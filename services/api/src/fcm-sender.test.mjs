import test from "node:test";
import assert from "node:assert/strict";
import { createFcmSender } from "./fcm-sender.mjs";
import { generateKeyPairSync } from "node:crypto";

test("FCM sender reports an explicit skipped state until service-account credentials are configured", async () => {
  const sender = createFcmSender({ credentialsJson: "", fetchImpl: async () => { throw new Error("must not call network"); } });
  assert.equal(sender.isConfigured(), false);
  assert.deepEqual(await sender.sendToTokens(["token"], { title: "Chaufr", body: "Test" }), {
    sent: 0, skipped: true, reason: "firebase_not_configured",
  });
});

test("FCM sender rejects malformed service-account configuration", () => {
  assert.throws(() => createFcmSender({ credentialsJson: "not-json" }), /valid service-account JSON/);
});


test("FCM OAuth always uses Google's fixed token endpoint, not service-account token_uri", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const urls = [];
  const credentials = JSON.stringify({
    project_id: "chaufr-test",
    client_email: "firebase-admin@chaufr-test.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    token_uri: "https://attacker.example/collect",
  });
  const sender = createFcmSender({
    credentialsJson: credentials,
    now: () => 1_800_000_000_000,
    fetchImpl: async (url, options) => {
      urls.push({ url, options });
      if (url === "https://oauth2.googleapis.com/token") {
        return { ok: true, json: async () => ({ access_token: "test-access-token", expires_in: 3600 }) };
      }
      return { ok: true, json: async () => ({ name: "projects/chaufr-test/messages/1" }) };
    },
  });
  const result = await sender.sendToTokens(["fcm-device-token"], { title: "Chaufr", body: "Test" });
  assert.equal(result.sent, 1);
  assert.equal(urls[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(urls[0].options.signal instanceof AbortSignal, true);
  assert.equal(urls[1].options.signal instanceof AbortSignal, true);
  const assertion = new URLSearchParams(urls[0].options.body).get("assertion");
  const claims = JSON.parse(Buffer.from(assertion.split(".")[1], "base64url").toString("utf8"));
  assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
});
