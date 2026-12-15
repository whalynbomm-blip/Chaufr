import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerService, validatePricingConfig } from "./owner-service.mjs";
import { developmentFareConfig } from "./http.mjs";

test("owner pricing service rejects driver and passenger roles", async () => {
  const pool = {
    query: async () => { throw new Error("Database must not be queried for a rejected role"); },
    connect: async () => { throw new Error("Database must not be connected for a rejected role"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  await assert.rejects(() => service.getPricing({ id: "driver-1", role: "driver" }), (error) => error.status === 403);
  await assert.rejects(() => service.getOverview({ id: "passenger-1", role: "passenger" }), (error) => error.status === 403);
});

test("Chaufr ordinary trips default to no percentage commission", () => {
  assert.equal(developmentFareConfig().platformCommissionRate, 0);
});

test("owner default pricing no longer contains the removed R85 duration band", () => {
  const defaults = developmentFareConfig();
  const next = validatePricingConfig({}, defaults);
  assert.equal(next.durationFareBands.some((band) => band.maxMinutes === 22 || band.startingFare === 85), false);
  assert.deepEqual(next.durationFareBands.map((band) => band.maxMinutes), [7, 15, 29, 39, 49, 59, 1440]);
});

test("owner pricing validation rejects overlapping or out-of-order duration bands", () => {
  const defaults = developmentFareConfig();
  assert.throws(() => validatePricingConfig({
    durationFareBands: [
      { maxMinutes: 15, startingFare: 50, approved: true },
      { maxMinutes: 15, startingFare: 60, approved: true },
      { maxMinutes: 1440, startingFare: 250, approved: true },
    ],
  }, defaults), /strictly increasing/);
});

test("owner pricing validation bounds commission and activation fee", () => {
  const defaults = developmentFareConfig();
  assert.throws(() => validatePricingConfig({ platformCommissionRate: 0.01 }, defaults), /Commission rate/);
  assert.throws(() => validatePricingConfig({ platformCommissionRate: 0.75 }, defaults), /Commission rate/);
  assert.throws(() => validatePricingConfig({ dailyActivationFee: 1001 }, defaults), /Daily activation fee/);
});


test("owner reward payout queue is restricted to owner accounts", async () => {
  const pool = {
    query: async () => { throw new Error("Database must not be queried for a rejected role"); },
    connect: async () => { throw new Error("Database must not be connected for a rejected role"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  await assert.rejects(() => service.listRewardCommissionRequests({ id: "driver-1", role: "driver" }), (error) => error.status === 403);
  await assert.rejects(() => service.reviewRewardCommissionRequest({ id: "passenger-1", role: "passenger" }, "00000000-0000-4000-8000-000000000001", "approved"), (error) => error.status === 403);
});

test("owner reward payout review only allows requested-to-approved/rejected and approved-to-paid", async () => {
  const calls = [];
  let currentStatus = "requested";
  const client = {
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT id, driver_user_id, amount, status")) {
        return { rows: [{ id: "00000000-0000-4000-8000-000000000001", driver_user_id: "driver-1", amount: "47.50", status: currentStatus }] };
      }
      if (sql.includes("UPDATE reward_driver_commission_requests")) {
        currentStatus = params[0];
        return { rows: [{ id: params[1], trip_id: "trip-1", driver_user_id: "driver-1", amount: "47.50", status: currentStatus, requested_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:01:00Z" }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { query: async () => ({ rows: [] }), connect: async () => client };
  const service = createOwnerService(pool, developmentFareConfig());
  const owner = { id: "owner-1", role: "owner" };
  const approved = await service.reviewRewardCommissionRequest(owner, "00000000-0000-4000-8000-000000000001", "approved");
  assert.equal(approved.request.status, "approved");
  assert.equal(approved.request.amount, 47.5);
  await assert.rejects(
    () => service.reviewRewardCommissionRequest(owner, "00000000-0000-4000-8000-000000000001", "rejected"),
    (error) => error.status === 409,
  );
  await assert.rejects(
    () => service.reviewRewardCommissionRequest(owner, "00000000-0000-4000-8000-000000000001", "paid"),
    (error) => error.status === 400,
  );
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO audit_events")).length, 1);
});


test("owner financial ledger is private to owner accounts", async () => {
  const pool = {
    query: async () => { throw new Error("Database must not be queried for a rejected role"); },
    connect: async () => { throw new Error("Database must not be connected for a rejected role"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  await assert.rejects(() => service.listFinancialLedger({ id: "driver-1", role: "driver" }), (error) => error.status === 403);
});

test("owner financial ledger converts integer cents to ZAR amounts", async () => {
  const pool = {
    query: async (sql) => {
      assert.match(sql, /FROM financial_ledger/);
      return { rows: [{ id: 1, amount_minor: "12550", currency: "ZAR", account_role: "passenger" }] };
    },
    connect: async () => { throw new Error("Ledger reads must not open transactions"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  const result = await service.listFinancialLedger({ id: "owner-1", role: "owner" });
  assert.equal(result.entries[0].amount, 125.5);
});


test("owner safety report queue is restricted to owner accounts", async () => {
  const pool = {
    query: async () => { throw new Error("Database must not be queried for a rejected role"); },
    connect: async () => { throw new Error("Database must not be connected for a rejected role"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  await assert.rejects(() => service.listSafetyReports({ id: "driver-1", role: "driver" }), (error) => error.status === 403);
  await assert.rejects(() => service.reviewSafetyReport({ id: "passenger-1", role: "passenger" }, "00000000-0000-4000-8000-000000000001", "resolved"), (error) => error.status === 403);
});

test("owner safety report review enforces workflow and audits each transition", async () => {
  const calls = [];
  let currentStatus = "open";
  const client = {
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT id, status FROM safety_reports")) {
        return { rows: [{ id: "00000000-0000-4000-8000-000000000001", status: currentStatus }] };
      }
      if (sql.includes("UPDATE safety_reports")) {
        currentStatus = params[0];
        return { rows: [{ id: params[1], status: currentStatus, reason_code: "unsafe_driving" }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const service = createOwnerService({ query: async () => ({ rows: [] }), connect: async () => client }, developmentFareConfig());
  const owner = { id: "owner-1", role: "owner" };
  const reviewing = await service.reviewSafetyReport(owner, "00000000-0000-4000-8000-000000000001", "reviewing");
  assert.equal(reviewing.report.status, "reviewing");
  await assert.rejects(
    () => service.reviewSafetyReport(owner, "00000000-0000-4000-8000-000000000001", "reviewing"),
    (error) => error.status === 409,
  );
  const resolved = await service.reviewSafetyReport(owner, "00000000-0000-4000-8000-000000000001", "resolved");
  assert.equal(resolved.report.status, "resolved");
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO audit_events")).length, 2);
});


test("owner processing payout reconciliation queue is private and converts cents to ZAR", async () => {
  const pool = {
    query: async (sql) => {
      assert.match(sql, /FROM driver_payouts/);
      assert.match(sql, /status = 'processing'/);
      return { rows: [{
        id: "payout-1",
        driver_user_id: "driver-1",
        driver_name: "Test Driver",
        source_type: "driver_earnings",
        amount_minor: "12550",
        currency: "ZAR",
        status: "processing",
        provider_reference: "chaufr-payout-test",
      }] };
    },
    connect: async () => { throw new Error("Payout reconciliation reads must not open transactions"); },
  };
  const service = createOwnerService(pool, developmentFareConfig());
  await assert.rejects(
    () => service.listProcessingPayouts({ id: "driver-1", role: "driver" }),
    (error) => error.status === 403,
  );
  const result = await service.listProcessingPayouts({ id: "owner-1", role: "owner" });
  assert.equal(result.payouts.length, 1);
  assert.equal(result.payouts[0].amount, 125.5);
  assert.equal(result.payouts[0].status, "processing");
});


test("owner cannot verify a driver until both licence and selfie evidence are approved", async () => {
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT user_id FROM driver_profiles")) {
        return { rows: [{ user_id: "driver-1" }], rowCount: 1 };
      }
      if (String(sql).includes("SELECT (SELECT status FROM driver_verification_documents")) {
        return { rows: [{ licence_status: "approved", selfie_status: "pending" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  const service = createOwnerService({ query: async () => ({ rows: [] }), connect: async () => client }, developmentFareConfig());
  await assert.rejects(
    () => service.setDriverVerification({ id: "owner-1", role: "owner" }, "driver-1", "verified"),
    (error) => error.status === 409 && /licence and matching driver selfie/.test(error.message),
  );
  assert.ok(statements.some((entry) => entry.sql === "BEGIN"));
  assert.ok(statements.some((entry) => entry.sql === "ROLLBACK"));
  const profileLock = statements.findIndex(entry => entry.sql.includes("SELECT user_id FROM driver_profiles") && entry.sql.includes("FOR UPDATE"));
  const evidenceCheck = statements.findIndex(entry => entry.sql.includes("SELECT (SELECT status FROM driver_verification_documents"));
  assert.ok(profileLock > 0 && evidenceCheck > profileLock, "verification must lock the profile before checking latest evidence");
  assert.equal(statements.some((entry) => entry.sql.includes("UPDATE driver_profiles")), false);
  assert.equal(statements.some((entry) => entry.sql.includes("INSERT INTO audit_events")), false);
});
