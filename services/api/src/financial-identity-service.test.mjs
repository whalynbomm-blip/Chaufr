import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createPaystackService, createDriverVerificationService } from "./financial-identity-service.mjs";


test("ambiguous Paystack initialization cannot create a second pending checkout", async () => {
  let intent = null;
  let providerCalls = 0;
  let inserts = 0;
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          const query = String(sql);
          if (query.includes("pg_advisory_lock") || query.includes("pg_advisory_unlock")) return { rows: [], rowCount: 1 };
          if (query.includes("SELECT id, quoted_total")) return { rows: [{ id: "trip-1", quoted_total: "50.00", passenger_payable: "50.00", status: "requested", payment_status: "unpaid" }], rowCount: 1 };
          if (query.includes("SELECT email FROM users")) return { rows: [{ email: "passenger@example.test" }], rowCount: 1 };
          if (query.includes("SELECT id,provider_reference,checkout_url")) return intent ? { rows: [{ ...intent }], rowCount: 1 } : { rows: [], rowCount: 0 };
          if (query.includes("INSERT INTO payment_intents")) {
            inserts += 1;
            intent = { id: "intent-1", provider_reference: params[5], checkout_url: null, checkout_access_code: null, expires_at: "2099-01-01T00:00:00.000Z" };
            return { rows: [{ id: intent.id }], rowCount: 1 };
          }
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, {
    enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => { providerCalls += 1; throw new Error("Provider response timed out"); },
  });
  const passenger = { id: "passenger-1", role: "passenger" };
  const checkout = { purpose: "passenger_trip", tripId: "11111111-1111-4111-8111-111111111111" };
  await assert.rejects(() => service.createCheckout(passenger, checkout), /timed out/);
  await assert.rejects(
    () => service.createCheckout(passenger, checkout),
    (error) => error.status === 409 && /previous payment is unresolved or expired/i.test(error.message),
  );
  assert.equal(providerCalls, 1);
  assert.equal(inserts, 1);
  assert.ok(intent.provider_reference);
});

test("concurrent checkout requests reuse one Paystack intent across API clients", async () => {
  let lockHeld = false;
  const waiters = [];
  let intent = null;
  let providerCalls = 0;
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          const query = String(sql);
          if (query.includes("pg_advisory_lock")) {
            if (!lockHeld) lockHeld = true;
            else await new Promise((resolve) => waiters.push(resolve));
            return { rows: [{ pg_advisory_lock: null }], rowCount: 1 };
          }
          if (query.includes("pg_advisory_unlock")) {
            if (waiters.length) waiters.shift()();
            else lockHeld = false;
            return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
          }
          if (query.includes("SELECT id, quoted_total")) {
            return { rows: [{ id: "trip-1", quoted_total: "50.00", passenger_payable: "50.00", status: "requested", payment_status: "unpaid" }], rowCount: 1 };
          }
          if (query.includes("SELECT email FROM users")) return { rows: [{ email: "passenger@example.test" }], rowCount: 1 };
          if (query.includes("SELECT id,provider_reference,checkout_url")) {
            return intent ? { rows: [{ ...intent }], rowCount: 1 } : { rows: [], rowCount: 0 };
          }
          if (query.includes("INSERT INTO payment_intents")) {
            intent = { id: "intent-1", provider_reference: params[5], checkout_url: null, checkout_access_code: null, expires_at: "2099-01-01T00:00:00.000Z" };
            return { rows: [{ id: intent.id }], rowCount: 1 };
          }
          if (query.includes("UPDATE payment_intents SET checkout_url")) {
            intent.checkout_url = params[1];
            intent.checkout_access_code = params[2];
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, {
    enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => {
      providerCalls += 1;
      return { ok: true, json: async () => ({ status: true, data: { authorization_url: "https://checkout.example.test/one", access_code: "access-1" } }) };
    },
  });
  const passenger = { id: "passenger-1", role: "passenger" };
  const tripId = "11111111-1111-4111-8111-111111111111";
  const [first, second] = await Promise.all([
    service.createCheckout(passenger, { purpose: "passenger_trip", tripId }),
    service.createCheckout(passenger, { purpose: "passenger_trip", tripId }),
  ]);
  assert.equal(providerCalls, 1);
  assert.equal(first.intentId, second.intentId);
  assert.equal(first.reference, second.reference);
  assert.equal(first.checkoutUrl, second.checkoutUrl);
});

test("expired pending checkout blocks a new Paystack intent until reconciliation", async () => {
  let inserts = 0;
  const pool = {
    async connect() {
      return {
        async query(sql) {
          const query = String(sql);
          if (query.includes("pg_advisory_lock") || query.includes("pg_advisory_unlock")) return { rows: [], rowCount: 1 };
          if (query.includes("SELECT id, quoted_total")) return { rows: [{ id: "trip-1", quoted_total: "50.00", passenger_payable: "50.00", status: "requested", payment_status: "unpaid" }], rowCount: 1 };
          if (query.includes("SELECT email FROM users")) return { rows: [{ email: "passenger@example.test" }], rowCount: 1 };
          if (query.includes("SELECT id,provider_reference,checkout_url")) return { rows: [{
            id: "expired-intent", provider_reference: "chf_expired", checkout_url: "https://checkout.example.test/expired",
            checkout_access_code: "expired-access", expires_at: "2020-01-01T00:00:00.000Z",
          }], rowCount: 1 };
          if (query.includes("INSERT INTO payment_intents")) { inserts += 1; return { rows: [{ id: "unexpected-new-intent" }], rowCount: 1 }; }
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, { enabled: true, secretKey: "test_secret",
    fetchImpl: async () => { throw new Error("Provider must not be called"); },
  });
  await assert.rejects(
    () => service.createCheckout({ id: "passenger-1", role: "passenger" }, {
      purpose: "passenger_trip", tripId: "11111111-1111-4111-8111-111111111111",
    }),
    (error) => error.status === 409 && /unresolved or expired/i.test(error.message),
  );
  assert.equal(inserts, 0);
});

test("concurrent refund requests are serialized by locking the trip row", async () => {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("SELECT p.id AS intent_id")) {
        assert.match(query, /FOR UPDATE OF t/);
        return { rowCount: 1, rows: [{ intent_id: "intent-1", amount_minor: 12500 }] };
      }
      if (query.includes("SELECT id,status FROM payment_refunds")) {
        return { rowCount: 1, rows: [{ id: "refund-existing", status: "processing" }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() { calls.push({ query: "RELEASE" }); },
  };
  const pool = { connect: async () => client };
  const service = createPaystackService(pool, { secretKey: "test_secret", enabled: true });
  const result = await service.createRefundRequest(
    { id: "passenger-1", role: "passenger" },
    "11111111-1111-4111-8111-111111111111",
  );
  assert.deepEqual(result, { refundRequested: true, refundId: "refund-existing", status: "processing" });
  assert.equal(calls.some((call) => call.query.startsWith("INSERT INTO payment_refunds")), false);
  assert.ok(calls.some((call) => call.query === "COMMIT"));
  assert.ok(calls.some((call) => call.query === "RELEASE"));
});

test("signed Paystack webhooks remain available for reconciliation while new payments are disabled", async () => {
  let queried = false;
  const secretKey = "configured_but_not_activated";
  const service = createPaystackService({ query: async () => { queried = true; return { rows: [], rowCount: 0 }; } }, {
    secretKey,
    enabled: false,
  });
  const raw = Buffer.from(JSON.stringify({ event: "ping", data: { id: 321, reference: "chf_disabled" } }));
  const signature = createHmac("sha512", secretKey).update(raw).digest("hex");
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.received, true);
  assert.equal(queried, true);
});

test("disabled payment operations fail before creating intents, refunds or payouts", async () => {
  let databaseTouched = false;
  const pool = {
    query: async () => { databaseTouched = true; return { rows: [], rowCount: 0 }; },
    connect: async () => { databaseTouched = true; throw new Error("Database must not be touched"); },
  };
  const service = createPaystackService(pool, { secretKey: "test_secret", enabled: false });
  const owner = { id: "owner-1", role: "owner" };
  const driver = { id: "driver-1", role: "driver" };
  const passenger = { id: "passenger-1", role: "passenger" };
  const operations = [
    () => service.createCheckout(passenger, { purpose: "passenger_trip", tripId: "11111111-1111-4111-8111-111111111111" }),
    () => service.requestRefund(owner, "22222222-2222-4222-8222-222222222222"),
    () => service.setPayoutAccount(driver, { accountNumber: "12345678", accountHolderName: "Test Driver", bankCode: "123456", bankName: "Test Bank" }),
    () => service.payDriverEarnings(owner, "33333333-3333-4333-8333-333333333333"),
    () => service.payRewardCommission(owner, "44444444-4444-4444-8444-444444444444"),
  ];
  for (const operation of operations) {
    await assert.rejects(operation, (error) => error.status === 503 && /payments are disabled/i.test(error.message));
  }
  assert.equal(databaseTouched, false);
});

test("Paystack enable flag is normalized consistently for uppercase true values", async () => {
  const previous = process.env.CHAUFR_PAYMENTS_ENABLED;
  process.env.CHAUFR_PAYMENTS_ENABLED = "TRUE";
  try {
    const service = createPaystackService({ query: async () => { throw new Error("Database should not be called"); } }, {
      secretKey: "test_secret",
    });
    await assert.rejects(
      () => service.createCheckout({ id: "test-user", role: "owner" }, { purpose: "driver_activation" }),
      (error) => error.status === 403 && /Passenger or driver account required/.test(error.message),
    );
  } finally {
    if (previous === undefined) delete process.env.CHAUFR_PAYMENTS_ENABLED;
    else process.env.CHAUFR_PAYMENTS_ENABLED = previous;
  }
});

test("Paystack webhook rejects an invalid signature before touching the database", async () => {
  let queried = false;
  const service = createPaystackService({ query: async () => { queried = true; } }, { enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => { throw new Error("Provider must not be called"); },
  });
  await assert.rejects(
    () => service.handleWebhook(Buffer.from(JSON.stringify({ event: "unknown", data: { id: "1" } })), "bad"),
    (error) => error.status === 401,
  );
  assert.equal(queried, false);
});

test("Paystack webhook accepts an authentic event and stores it idempotently", async () => {
  const calls = [];
  const pool = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [], rowCount: 0 }; } };
  const service = createPaystackService(pool, { enabled: true, secretKey: "test_secret" });
  const raw = Buffer.from(JSON.stringify({ event: "ping", data: { id: 123, reference: "chf_test" } }));
  const signature = createHmac("sha512", "test_secret").update(raw).digest("hex");
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.received, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /payment_provider_events/);
});

test("duplicate successful Paystack charge event is claimed once before ledger processing", async () => {
  const intentId = "11111111-1111-4111-8111-111111111111";
  const raw = Buffer.from(JSON.stringify({
    event: "charge.success",
    data: { id: 987654, reference: "chf_duplicate_test" },
  }));
  const signature = createHmac("sha512", "test_secret").update(raw).digest("hex");
  const clientCalls = [];
  const client = {
    query: async (sql, params) => {
      clientCalls.push({ sql, params });
      if (sql.includes("INSERT INTO payment_provider_events")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    release: () => {},
  };
  const pool = {
    query: async (sql) => {
      assert.match(sql, /FROM payment_intents WHERE id=\$1/);
      return { rows: [{
        id: intentId, amount_minor: 3000, user_id: "22222222-2222-4222-8222-222222222222",
        purpose: "driver_activation", trip_id: null, activation_id: "33333333-3333-4333-8333-333333333333",
        status: "paid", provider_reference: "chf_duplicate_test",
      }], rowCount: 1 };
    },
    connect: async () => client,
  };
  const service = createPaystackService(pool, { enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        status: true,
        data: {
          status: "success", currency: "ZAR", amount: 3000,
          reference: "chf_duplicate_test", metadata: { chaufrIntentId: intentId, purpose: "driver_activation", userId: "22222222-2222-4222-8222-222222222222", tripId: null },
        },
      }),
    }),
  });
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.duplicate, true);
  assert.equal(clientCalls.filter((call) => call.sql.includes("INSERT INTO payment_provider_events")).length, 1);
  assert.equal(clientCalls.some((call) => call.sql.includes("UPDATE payment_intents SET status='paid'")), false);
});

test("Paystack success event rejects metadata mismatched to stored intent owner", async () => {
  const intentId = "11111111-1111-4111-8111-111111111111";
  const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { id: 987655, reference: "chf_owner_mismatch" } }));
  const signature = createHmac("sha512", "test_secret").update(raw).digest("hex");
  let connectCalled = false;
  const pool = {
    query: async () => ({ rows: [{
      id: intentId, amount_minor: 3000, user_id: "22222222-2222-4222-8222-222222222222",
      purpose: "driver_activation", trip_id: null, activation_id: "33333333-3333-4333-8333-333333333333",
      status: "pending", provider_reference: "chf_owner_mismatch",
    }], rowCount: 1 }),
    connect: async () => { connectCalled = true; throw new Error("Should reject before opening transaction"); },
  };
  const service = createPaystackService(pool, { enabled: true, secretKey: "test_secret",
    fetchImpl: async () => ({ ok: true, json: async () => ({ status: true, data: {
      status: "success", currency: "ZAR", amount: 3000, reference: "chf_owner_mismatch",
      metadata: { chaufrIntentId: intentId, purpose: "driver_activation", userId: "99999999-9999-4999-8999-999999999999", tripId: null },
    } }) }),
  });
  await assert.rejects(() => service.handleWebhook(raw, signature), (error) => error.status === 409);
  assert.equal(connectCalled, false);
});

test("driver verification documents cannot be uploaded by a passenger", async () => {
  const service = createDriverVerificationService({ query: async () => { throw new Error("Database must not be touched"); } }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  await assert.rejects(
    () => service.upload({ id: "p1", role: "passenger" }, {}),
    (error) => error.status === 403,
  );
});

test("failed Paystack charge webhook claims its event and updates payment records atomically", async () => {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql); calls.push({ query, params });
      if (query.includes("INSERT INTO payment_provider_events")) return { rowCount: 1, rows: [{ id: "event-1" }] };
      if (query.includes("UPDATE payment_intents")) return { rowCount: 1, rows: [{
        id: "intent-1", purpose: "passenger_trip", trip_id: "trip-1",
      }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client, query: async () => { throw new Error("pool query must not be used"); } };
  const service = createPaystackService(pool, { enabled: true, secretKey: "test_secret" });
  const raw = Buffer.from(JSON.stringify({ event: "charge.failed", data: { id: 123, reference: "chf_failed" } }));
  const signature = createHmac("sha512", "test_secret").update(raw).digest("hex");
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.received, true);
  assert.ok(calls.some((call) => call.query.includes("INSERT INTO payment_provider_events") && call.params[0] === "charge.failed:123"));
  assert.ok(calls.some((call) => call.query.includes("UPDATE payment_intents")));
  assert.ok(calls.some((call) => call.query.includes("UPDATE trips")));
  assert.ok(calls.some((call) => call.query === "COMMIT"));
  assert.equal(calls.some((call) => call.query === "ROLLBACK"), false);
});

test("verified Paystack success recovers an intent previously marked failed", async () => {
  const intentId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  const activationId = "33333333-3333-4333-8333-333333333333";
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("INSERT INTO payment_provider_events")) return { rowCount: 1, rows: [{ id: "event-success" }] };
      if (query.includes("SELECT * FROM payment_intents")) return { rowCount: 1, rows: [{
        id: intentId, amount_minor: 3000, user_id: userId, purpose: "driver_activation",
        trip_id: null, activation_id: activationId, status: "failed", provider_reference: "chf_late_success",
      }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = {
    async query(sql) {
      assert.ok(String(sql).includes("FROM payment_intents WHERE id=$1"));
      return { rowCount: 1, rows: [{
        id: intentId, amount_minor: 3000, user_id: userId, purpose: "driver_activation",
        trip_id: null, activation_id: activationId, status: "failed", provider_reference: "chf_late_success",
      }] };
    },
    async connect() { return client; },
  };
  const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { id: 987656, reference: "chf_late_success" } }));
  const signature = createHmac("sha512", "test_secret").update(raw).digest("hex");
  const service = createPaystackService(pool, { enabled: true, secretKey: "test_secret",
    fetchImpl: async () => ({ ok: true, json: async () => ({ status: true, data: {
      status: "success", currency: "ZAR", amount: 3000, reference: "chf_late_success",
      metadata: { chaufrIntentId: intentId, purpose: "driver_activation", userId, tripId: null },
    } }) }),
  });
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.received, true);
  assert.ok(calls.some(({ query }) => query.includes("UPDATE payment_intents SET status='paid'")));
  assert.ok(calls.some(({ query }) => query.includes("UPDATE driver_daily_activations SET status='paid'")));
  assert.ok(calls.some(({ query }) => query.includes("INSERT INTO financial_ledger") && query.includes("driver_activation_revenue")));
  assert.ok(calls.some(({ query }) => query === "COMMIT"));
});
 
test("Paystack timestamped webhook signature uses the dedicated webhook secret", async () => {
  const pool = { query: async () => ({ rows: [], rowCount: 0 }) };
  const service = createPaystackService(pool, { enabled: true, secretKey: "api_secret", webhookSecret: "whsec_test" });
  const raw = Buffer.from(JSON.stringify({ event: "ping", data: { id: 456, reference: "chf_new" } }));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac("sha512", "whsec_test").update(timestamp + ".").update(raw).digest("hex");
  const result = await service.handleWebhook(raw, `t=${timestamp},v1=whk_test:${digest}`);
  assert.equal(result.received, true);
});

test("ambiguous Paystack transfer errors keep driver payout processing to prevent duplicate retries", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      const query = String(sql); calls.push({ query, params });
      return { rowCount: 1, rows: [] };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          const query = String(sql); calls.push({ query, params });
          if (query.includes("FROM trips t JOIN driver_payout_accounts")) return { rowCount: 1, rows: [{
            id: "44444444-4444-4444-8444-444444444444",
            driver_user_id: "55555555-5555-4555-8555-555555555555",
            driver_earnings: "88.00", reward_redemption: "false", paystack_recipient_code: "RCP_test",
          }] };
          if (query.includes("SELECT id,status FROM driver_payouts")) return { rowCount: 0, rows: [] };
          return { rowCount: 1, rows: [] };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, { enabled: true,
    secretKey: "test_secret",
    fetchImpl: async (_url, options) => { assert.ok(options.signal instanceof AbortSignal); assert.equal(options.signal.aborted, false); throw new Error("network timeout after request"); },
  });
  await assert.rejects(
    service.payDriverEarnings({ id: "66666666-6666-4666-8666-666666666666", role: "owner" },
      "44444444-4444-4444-8444-444444444444"),
    /network timeout/,
  );
  const tripLock = calls.find((call) => call.query.includes("FOR UPDATE OF t"));
  assert.ok(tripLock, "trip row must be locked before claiming a payout");
  const duplicateCheck = calls.find((call) => call.query.includes("SELECT id,status FROM driver_payouts"));
  assert.ok(duplicateCheck, "existing processing/paid payouts must be checked");
  const payoutInsert = calls.find((call) => call.query.includes("INSERT INTO driver_payouts"));
  assert.ok(payoutInsert?.query.includes("'processing')"), "payout must be processing before the provider request starts");
  assert.ok(calls.some((call) => call.query === "COMMIT"), "payout claim must commit before provider request");
  const payoutUpdate = calls.find((call) => call.query.includes("UPDATE driver_payouts SET status='processing'"));
  assert.ok(payoutUpdate, "ambiguous transfer must remain processing");
  assert.equal(calls.some((call) => call.query.includes("SET status=$2") && call.params[1] === "failed"), false);
});

test("ambiguous Paystack refund submission is claimed once and cannot be retried", async () => {
  const calls = [];
  let claimed = false;
  const pool = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("UPDATE payment_refunds SET status='processing'")) {
        if (claimed) return { rowCount: 0, rows: [] };
        claimed = true;
        return { rowCount: 1, rows: [{
          id: "77777777-7777-4777-8777-777777777777",
          trip_id: "88888888-8888-4888-8888-888888888888",
          amount_minor: 5000,
          reason: "Passenger cancellation",
          payment_intent_id: "99999999-9999-4999-8999-999999999999",
        }] };
      }
      if (query.includes("SELECT provider_reference FROM payment_intents")) {
        return { rowCount: 1, rows: [{ provider_reference: "chf_original_payment" }] };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  const service = createPaystackService(pool, { enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => { throw new Error("network timeout after refund submission"); },
  });
  const owner = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "owner" };
  await assert.rejects(
    service.requestRefund(owner, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
    /network timeout/,
  );
  assert.equal(claimed, true);
  assert.equal(calls.some((call) => call.query.includes("UPDATE payment_refunds SET status='processing'")), true);
  await assert.rejects(
    service.requestRefund(owner, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
    (error) => error.status === 404,
  );
  assert.equal(calls.filter((call) => call.query.includes("UPDATE payment_refunds SET status='processing'")).length, 2);
});


test("late Paystack payout and refund webhooks cannot regress terminal states", async () => {
  const secretKey = "test_secret";
  const calls = [];
  const pool = {
    async query(sql, params = []) { calls.push({ query: String(sql), params }); return { rowCount: 0, rows: [] }; },
    async connect() {
      return {
        async query(sql, params = []) {
          const query = String(sql); calls.push({ query, params });
          if (query.includes("INSERT INTO payment_provider_events")) return { rowCount: 1, rows: [{ id: "event" }] };
          if (query.includes("UPDATE driver_payouts SET status=")) {
            assert.ok(query.includes("status='processing'"));
            assert.ok(query.includes("status='paid' AND $1='reversed'"));
            return { rowCount: 0, rows: [] };
          }
          if (query.includes("UPDATE payment_refunds SET status=")) {
            assert.ok(query.includes("status='processing'"));
            return { rowCount: 0, rows: [] };
          }
          return { rowCount: 0, rows: [] };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, { enabled: true, secretKey });
  const send = async (event, data) => {
    const raw = Buffer.from(JSON.stringify({ event, data }));
    const signature = createHmac("sha512", secretKey).update(raw).digest("hex");
    return service.handleWebhook(raw, signature);
  };
  await send("transfer.failed", { id: 101, reference: "payout-already-paid", transfer_code: "TRF_1" });
  await send("refund.pending", { id: 202, reference: "refund-already-processed" });
  assert.equal(calls.some(call => call.query.includes("INSERT INTO financial_ledger")), false);
  assert.equal(calls.some(call => call.query.includes("UPDATE payment_intents SET status='refunded'")), false);
  assert.equal(calls.some(call => call.query.includes("UPDATE trips SET payment_status='refunded'")), false);
});

test("unknown Paystack refund webhook events are recorded but do not mutate refund state", async () => {
  const calls = [];
  const secretKey = "test_secret";
  const client = {
    async query(sql, params = []) {
      calls.push({ query: String(sql), params });
      if (String(sql).includes("INSERT INTO payment_provider_events")) return { rowCount: 1, rows: [{ id: "event-unknown-refund" }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async (sql, params = []) => { calls.push({ query: String(sql), params }); return { rowCount: 0, rows: [] }; },
  };
  const service = createPaystackService(pool, { enabled: true, secretKey });
  const raw = Buffer.from(JSON.stringify({ event: "refund.pending", data: { id: 303, reference: "refund-pending" } }));
  const signature = createHmac("sha512", secretKey).update(raw).digest("hex");
  const result = await service.handleWebhook(raw, signature);
  assert.equal(result.ignored, true);
  assert.equal(calls.some((call) => call.query.includes("UPDATE payment_refunds")), false);
  assert.ok(calls.some((call) => call.query === "COMMIT"));
});

test("vehicle compliance uploads reject malformed calendar expiry dates before database access", async () => {
  let queried = false;
  const service = createDriverVerificationService({ query: async () => { queried = true; throw new Error("Database must not be touched"); } }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  const driver = { id: "driver-expiry-test", role: "driver" };
  const base64 = Buffer.from("%PDF-1.7 test document").toString("base64");
  await assert.rejects(
    () => service.upload(driver, {
      documentType: "vehicle_roadworthy",
      expiryDate: "2026-02-31",
      mimeType: "application/pdf",
      base64,
      fileName: "roadworthy.pdf",
    }),
    (error) => error.status === 400 && /expiry date/i.test(error.message),
  );
  assert.equal(queried, false);
});


test("vehicle compliance upload locks the profile and persists evidence atomically", async () => {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("SELECT user_id FROM driver_profiles")) {
        return { rowCount: 1, rows: [{ user_id: "driver-expiry-test" }] };
      }
      if (query.includes("INSERT INTO driver_verification_documents")) {
        assert.match(query, /expiry_date/);
        return { rowCount: 1, rows: [{ id: "document-expiry-test", expiry_date: params[8] }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client };
  const service = createDriverVerificationService(pool, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  const base64 = Buffer.from("%PDF-1.7 test document").toString("base64");
  const result = await service.upload({ id: "driver-expiry-test", role: "driver" }, {
    documentType: "vehicle_roadworthy",
    expiryDate: "2027-06-30",
    mimeType: "application/pdf",
    base64,
    fileName: "roadworthy.pdf",
  });
  assert.equal(result.document.expiry_date, "2027-06-30");
  const profileLock = calls.findIndex(call => call.query.includes("SELECT user_id FROM driver_profiles"));
  const insert = calls.findIndex(call => call.query.includes("INSERT INTO driver_verification_documents"));
  const profileInvalidation = calls.findIndex(call => call.query.includes("UPDATE driver_profiles SET verification_status='in_review'"));
  assert.ok(calls[0].query === "BEGIN");
  assert.ok(profileLock > 0 && insert > profileLock && profileInvalidation > insert);
  assert.ok(calls.some(call => call.query === "COMMIT"));
  assert.equal(calls.some(call => call.query === "ROLLBACK"), false);
});

test("failed document state update rolls back the inserted verification evidence", async () => {
  const calls = [];
  const client = {
    async query(sql) {
      const query = String(sql); calls.push(query);
      if (query.includes("SELECT user_id FROM driver_profiles")) return { rowCount: 1, rows: [{ user_id: "driver-rollback" }] };
      if (query.includes("UPDATE driver_profiles SET verification_status='in_review'")) throw new Error("simulated profile update failure");
      return { rowCount: 1, rows: [{ id: "document-rollback" }] };
    },
    release() {},
  };
  const service = createDriverVerificationService({ connect: async () => client }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  const base64 = Buffer.from("%PDF-1.7 test document").toString("base64");
  await assert.rejects(() => service.upload({ id: "driver-rollback", role: "driver" }, {
    documentType: "drivers_licence",
    mimeType: "application/pdf",
    base64,
  }), /simulated profile update failure/);
  assert.ok(calls.some(query => query.includes("INSERT INTO driver_verification_documents")));
  assert.ok(calls.includes("ROLLBACK"));
  assert.equal(calls.includes("COMMIT"), false);
});

test("optional document expiry dates reject impossible calendar dates", async () => {
  const service = createDriverVerificationService({ connect: async () => { throw new Error("Database must not be touched"); } }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  const base64 = Buffer.from("%PDF-1.7 test document").toString("base64");
  await assert.rejects(() => service.upload({ id: "driver-optional-expiry", role: "driver" }, {
    documentType: "drivers_licence",
    expiryDate: "2027-02-30",
    mimeType: "application/pdf",
    base64,
  }), /valid calendar expiry date/);
});

test("owner document review locks the driver profile before applying approval", async () => {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("SELECT driver_user_id,document_type")) {
        return { rowCount: 1, rows: [{ driver_user_id: "driver-1", document_type: "drivers_licence" }] };
      }
      if (query.includes("SELECT user_id FROM driver_profiles")) {
        return { rowCount: 1, rows: [{ user_id: "driver-1" }] };
      }
      if (query.includes("SELECT (SELECT status FROM driver_verification_documents")) {
        return { rowCount: 1, rows: [{ licence_status: "approved", selfie_status: "approved" }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const service = createDriverVerificationService({
    query: async () => ({ rowCount: 1, rows: [] }),
    connect: async () => client,
  }, { encryptionKey: Buffer.alloc(32, 1).toString("base64") });

  const result = await service.review({ id: "owner-1", role: "owner" }, "document-1", "approved");
  assert.equal(result.status, "approved");
  const profileLock = calls.findIndex((call) => call.query.includes("SELECT user_id FROM driver_profiles"));
  const documentUpdate = calls.findIndex((call) => call.query.includes("UPDATE driver_verification_documents SET status"));
  const latestEvidence = calls.findIndex((call) => call.query.includes("SELECT (SELECT status FROM driver_verification_documents"));
  const verificationUpdate = calls.find(call => call.query.includes("SET verification_status='verified'"));
  assert.ok(profileLock > 0);
  assert.ok(documentUpdate > profileLock);
  assert.ok(latestEvidence > documentUpdate);
  assert.ok(verificationUpdate?.query.includes("verification_status<>'suspended'"),
    "approving licence and selfie documents must not clear an owner suspension");
  assert.ok(calls.some((call) => call.query === "COMMIT"));
});


test("reviewing an older bank confirmation cannot verify a newer pending bank proof", async () => {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (query.includes("SELECT driver_user_id,document_type")) {
        return { rowCount: 1, rows: [{ driver_user_id: "driver-2", document_type: "bank_confirmation" }] };
      }
      if (query.includes("SELECT user_id FROM driver_profiles")) {
        return { rowCount: 1, rows: [{ user_id: "driver-2" }] };
      }
      if (query.includes("SELECT id,status FROM driver_verification_documents")) {
        return { rowCount: 1, rows: [{ id: "newer-document", status: "pending" }] };
      }
      if (query.includes("SELECT (SELECT status FROM driver_verification_documents")) {
        return { rowCount: 1, rows: [{ licence_status: "pending", selfie_status: "pending" }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const service = createDriverVerificationService({
    query: async () => ({ rowCount: 1, rows: [] }),
    connect: async () => client,
  }, { encryptionKey: Buffer.alloc(32, 1).toString("base64") });

  await service.review({ id: "owner-1", role: "owner" }, "older-document", "approved");
  assert.equal(calls.some((call) => call.query.includes("UPDATE driver_payout_accounts SET status")), false);
});

test("verification uploads reject unapproved ID, address and criminal-history data types", async () => {
  const service = createDriverVerificationService({
    connect: async () => { throw new Error("Database must not be touched for a disallowed document type"); },
  }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
  });
  for (const documentType of [
    "south_african_id",
    "passport",
    "proof_of_address",
    "saps_criminal_record",
    "pending_investigation_declaration",
  ]) {
    await assert.rejects(() => service.upload({ id: "driver-privacy-test", role: "driver" }, {
      documentType,
      mimeType: "application/pdf",
      base64: Buffer.from("%PDF-1.7 test document").toString("base64"),
    }), /Unsupported document type/);
  }
});

test("bank confirmation uploads stay disabled until the payment gateway is activated", async () => {
  const service = createDriverVerificationService({
    connect: async () => { throw new Error("Database must not be touched while payment uploads are disabled"); },
  }, {
    encryptionKey: Buffer.alloc(32, 1).toString("base64"),
    paymentsEnabled: false,
  });
  await assert.rejects(() => service.upload({ id: "driver-bank-privacy-test", role: "driver" }, {
    documentType: "bank_confirmation",
    mimeType: "application/pdf",
    base64: Buffer.from("%PDF-1.7 bank confirmation").toString("base64"),
  }), /Bank confirmation uploads are disabled/);
});

test("driver activation checkout charges the current owner-configured daily fee", async () => {
  const activationInsert = [];
  let providerAmount = null;
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          const query = String(sql);
          if (query.includes("pg_advisory_lock") || query.includes("pg_advisory_unlock")) return { rows: [], rowCount: 1 };
          if (query.includes("SELECT config->>'dailyActivationFee'")) return { rows: [{ daily_activation_fee: "45" }], rowCount: 1 };
          if (query.includes("INSERT INTO driver_daily_activations")) {
            activationInsert.push({ query, params });
            return { rows: [{ id: "activation-45", amount: params[1], status: "pending" }], rowCount: 1 };
          }
          if (query.includes("SELECT email FROM users")) return { rows: [{ email: "driver@example.test" }], rowCount: 1 };
          if (query.includes("SELECT id,provider_reference,checkout_url")) return { rows: [], rowCount: 0 };
          if (query.includes("INSERT INTO payment_intents")) return { rows: [{ id: "intent-45" }], rowCount: 1 };
          if (query.includes("UPDATE driver_daily_activations SET amount=")) return { rows: [{ amount: params[1] }], rowCount: 1 };
          if (query.includes("UPDATE payment_intents SET checkout_url")) return { rows: [], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, {
    enabled: true,
    secretKey: "test_secret",
    fetchImpl: async (_url, options) => {
      providerAmount = JSON.parse(options.body).amount;
      return { ok: true, json: async () => ({ status: true, data: {
        authorization_url: "https://checkout.example.test/activation",
        access_code: "activation-access",
      } }) };
    },
  });
  const result = await service.createCheckout({ id: "driver-45", role: "driver" }, { purpose: "driver_activation" });
  assert.equal(activationInsert[0].params[1], 45);
  assert.equal(result.amount, 45);
  assert.equal(providerAmount, 4500);
});

test("existing driver activation checkout preserves its original amount after owner fee changes", async () => {
  const statements = [];
  let providerCalls = 0;
  const pool = {
    async connect() {
      return {
        async query(sql) {
          const query = String(sql);
          statements.push(query);
          if (query.includes("pg_advisory_lock") || query.includes("pg_advisory_unlock")) return { rows: [], rowCount: 1 };
          if (query.includes("SELECT config->>'dailyActivationFee'")) return { rows: [{ daily_activation_fee: "45" }], rowCount: 1 };
          if (query.includes("INSERT INTO driver_daily_activations")) return { rows: [{ id: "activation-existing", amount: 45, status: "pending" }], rowCount: 1 };
          if (query.includes("SELECT email FROM users")) return { rows: [{ email: "driver@example.test" }], rowCount: 1 };
          if (query.includes("SELECT id,provider_reference,checkout_url")) return { rows: [{
            id: "intent-original", provider_reference: "chf_original", checkout_url: "https://checkout.example.test/original",
            checkout_access_code: "original-access", expires_at: "2099-01-01T00:00:00.000Z", amount_minor: 3000,
          }], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        },
        release() {},
      };
    },
  };
  const service = createPaystackService(pool, {
    enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => { providerCalls += 1; throw new Error("Existing checkout must be reused"); },
  });
  const result = await service.createCheckout({ id: "driver-existing", role: "driver" }, { purpose: "driver_activation" });
  assert.equal(result.amount, 30);
  assert.equal(result.intentId, "intent-original");
  assert.equal(providerCalls, 0);
  assert.equal(statements.some(sql => sql.startsWith("UPDATE driver_daily_activations SET amount=")), false);
});

test("unverified drivers cannot create or change payout accounts", async () => {
  let providerCalls = 0;
  const pool = {
    async query(sql) {
      assert.match(String(sql), /email_verified_at,phone_verified_at/);
      return { rowCount: 1, rows: [{ email_verified_at: null, phone_verified_at: null }] };
    },
  };
  const service = createPaystackService(pool, {
    enabled: true,
    secretKey: "test_secret",
    fetchImpl: async () => { providerCalls += 1; throw new Error("Provider must not be called"); },
  });
  await assert.rejects(
    () => service.setPayoutAccount(
      { id: "55555555-5555-4555-8555-555555555555", role: "driver" },
      { accountNumber: "12345678", accountHolderName: "Test Driver", bankCode: "123456", bankName: "Test Bank" },
    ),
    (error) => error.status === 403 && /Verify your email address or phone number/.test(error.message),
  );
  assert.equal(providerCalls, 0, "payout recipient must not be created for an unverified account");
});
