import test from "node:test";
import assert from "node:assert/strict";
import { validateProductionEnvironment } from "./production-config.mjs";

const key = Buffer.alloc(32, 7).toString("base64");
const valid = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://user:pass@db.example:5432/chaufr",
  VEHICLE_DATA_ENCRYPTION_KEY: key,
  DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString("base64"),
  FARE_QUOTE_SIGNING_SECRET: "random-fare-quote-secret-with-32-bytes",
  FARE_CURRENCY: "ZAR",
};
const firebase = JSON.stringify({
  project_id: "chaufr-test",
  client_email: "firebase-admin@chaufr-test.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----",
});

test("production configuration accepts the secure core without optional messaging vendors", () => {
  const result = validateProductionEnvironment(valid);
  assert.equal(result.production, true);
  assert.deepEqual(result.optional, { firebasePush: false, twilioSms: false, paystack: false, paystackMode: null });
});

test("production configuration accepts configured Firebase and Twilio integrations", () => {
  const result = validateProductionEnvironment({
    ...valid,
    FIREBASE_SERVICE_ACCOUNT_JSON: firebase,
    TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32),
    TWILIO_AUTH_TOKEN: "twilio-test-token",
    TWILIO_FROM_NUMBER: "+27110000000",
    SMS_VERIFICATION_SECRET: "a-random-secret-with-at-least-32-bytes",
  });
  assert.deepEqual(result.optional, { firebasePush: true, twilioSms: true, paystack: false, paystackMode: null });
});

test("development and test environments do not require production secrets", () => {
  assert.equal(validateProductionEnvironment({ NODE_ENV: "test" }).production, false);
});

test("production startup fails closed when a core secret is missing", () => {
  const env = { ...valid };
  delete env.DOCUMENT_ENCRYPTION_KEY;
  assert.throws(() => validateProductionEnvironment(env), /DOCUMENT_ENCRYPTION_KEY/);
});

test("production startup rejects nonzero ordinary-trip commission", () => {
  assert.throws(() => validateProductionEnvironment({ ...valid, FARE_COMMISSION_RATE: "0.12" }), /FARE_COMMISSION_RATE must be 0/);
});

test("production startup rejects a weak fare quote signing secret", () => {
  assert.throws(
    () => validateProductionEnvironment({ ...valid, FARE_QUOTE_SIGNING_SECRET: "short" }),
    /FARE_QUOTE_SIGNING_SECRET must contain at least 32 bytes/,
  );
});

test("production startup rejects malformed document encryption keys", () => {
  assert.throws(() => validateProductionEnvironment({ ...valid, DOCUMENT_ENCRYPTION_KEY: "short" }), /DOCUMENT_ENCRYPTION_KEY/);
});

test("production startup rejects weak fare quote signing secrets", () => {
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    FARE_QUOTE_SIGNING_SECRET: "too-short",
  }), /FARE_QUOTE_SIGNING_SECRET must contain at least 32 bytes/);
});

test("production startup rejects malformed Firebase service-account configuration when supplied", () => {
  assert.throws(() => validateProductionEnvironment({ ...valid, FIREBASE_SERVICE_ACCOUNT_JSON: "{}" }), /FIREBASE_SERVICE_ACCOUNT_JSON/);
});

test("partial Twilio configuration is rejected instead of silently disabling SMS", () => {
  assert.throws(() => validateProductionEnvironment({ ...valid, TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32) }), /Twilio SMS configuration is incomplete/);
});

test("production startup rejects a non-E.164 Twilio sender number", () => {
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    TWILIO_ACCOUNT_SID: "AC" + "1".repeat(32),
    TWILIO_AUTH_TOKEN: "twilio-test-token",
    TWILIO_FROM_NUMBER: "0211234567",
    SMS_VERIFICATION_SECRET: "a-random-secret-with-at-least-32-bytes",
  }), /E.164/);
});

test("Paystack test mode can be configured without enabling live payments", () => {
  const result = validateProductionEnvironment({
    ...valid,
    PAYSTACK_MODE: "test",
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
    CHAUFR_PAYMENTS_ENABLED: "false",
  });
  assert.equal(result.optional.paystack, false);
  assert.equal(result.optional.paystackMode, "test");
});

test("Paystack enabled requires a secret key and valid mode", () => {
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /PAYSTACK_SECRET_KEY is required/);
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /PAYSTACK_WEBHOOK_SECRET is required/);
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
    PAYSTACK_WEBHOOK_SECRET: "a-paystack-webhook-signing-secret-with-over-32-bytes",
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /PAYOUT_DATA_ENCRYPTION_KEY is required/);
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
    PAYSTACK_WEBHOOK_SECRET: "a-paystack-webhook-signing-secret-with-over-32-bytes",
    PAYOUT_DATA_ENCRYPTION_KEY: "invalid",
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /PAYOUT_DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key/);
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
    PAYSTACK_WEBHOOK_SECRET: "short-secret",
    PAYOUT_DATA_ENCRYPTION_KEY: key,
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /must contain at least 32 bytes/);
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_MODE: "sandbox",
  }), /PAYSTACK_MODE must be test or live/);
});

test("Paystack secret key mode must match configured mode", () => {
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_MODE: "live",
    PAYSTACK_SECRET_KEY: "sk_test_abcdefgh",
  }), /does not match PAYSTACK_MODE/);
});

test("Live Paystack mode requires explicit owner launch approval", () => {
  assert.throws(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_MODE: "live",
    PAYSTACK_SECRET_KEY: "sk_live_abcdefgh",
    PAYSTACK_WEBHOOK_SECRET: "a-paystack-webhook-signing-secret-with-over-32-bytes",
    PAYOUT_DATA_ENCRYPTION_KEY: key,
    CHAUFR_PAYMENTS_ENABLED: "true",
  }), /explicit owner launch approval/);
  assert.doesNotThrow(() => validateProductionEnvironment({
    ...valid,
    PAYSTACK_MODE: "live",
    PAYSTACK_SECRET_KEY: "sk_live_abcdefgh",
    PAYSTACK_WEBHOOK_SECRET: "a-paystack-webhook-signing-secret-with-over-32-bytes",
    PAYOUT_DATA_ENCRYPTION_KEY: key,
    CHAUFR_PAYMENTS_ENABLED: "true",
    CHAUFR_LIVE_PAYMENTS_APPROVED: "true",
  }));
});
