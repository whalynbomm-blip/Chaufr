import test from "node:test";
import assert from "node:assert/strict";
import { createMobilityService } from "./mobility-service.mjs";

const tripId = "123e4567-e89b-12d3-a456-426614174000";
const passengerId = "123e4567-e89b-12d3-a456-426614174001";
const driverId = "123e4567-e89b-12d3-a456-426614174002";
const contactUserId = "123e4567-e89b-12d3-a456-426614174003";

test("SOS records an event and alerts the other trip participant and linked trusted contacts", async () => {
  const calls = [];
  const notifications = [];
  const pool = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).startsWith("SELECT id,passenger_user_id")) {
        return { rowCount: 1, rows: [{ id: tripId, passenger_user_id: passengerId, driver_user_id: driverId, status: "in_progress" }] };
      }
      if (String(sql).startsWith("SELECT contact_name,phone_e164")) {
        return { rows: [{ contact_name: "Emergency Contact", phone_e164: "+27821234567" }] };
      }
      if (String(sql).startsWith("INSERT INTO trip_safety_events")) {
        return { rows: [{ id: 77, created_at: "2026-11-27T10:00:00Z" }] };
      }
      if (String(sql).startsWith("SELECT id FROM users WHERE phone_e164")) {
        return { rowCount: 1, rows: [{ id: contactUserId }] };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  const service = createMobilityService(pool, null, {
    async sendToUser(userId, payload) { notifications.push({ userId, payload }); },
  });
  const result = await service.triggerSos({ id: passengerId, role: "passenger" }, tripId, { note: "Need help" });
  assert.equal(result.eventId, 77);
  assert.equal(result.contacts.length, 1);
  assert.equal(notifications.length, 2);
  assert.deepEqual(notifications.map((item) => item.userId).sort(), [contactUserId, driverId].sort());
  assert.ok(calls.some((call) => call.sql.includes("'sos'")));
});

test("trip sharing creates a high-entropy link and stores only its hash", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).startsWith("SELECT id,status FROM trips")) return { rowCount: 1, rows: [{ id: tripId, status: "in_progress" }] };
      if (String(sql).startsWith("INSERT INTO trip_share_tokens")) return { rows: [{ expires_at: "2026-11-27T22:00:00Z" }] };
      return { rows: [], rowCount: 1 };
    },
  };
  const service = createMobilityService(pool);
  const result = await service.createTripShare({ id: driverId, role: "driver" }, tripId);
  assert.ok(result.shareToken.length >= 40);
  assert.equal(result.expiresAt, "2026-11-27T22:00:00Z");
  const tokenInsert = calls.find((call) => call.sql.startsWith("INSERT INTO trip_share_tokens"));
  assert.ok(tokenInsert);
  assert.notEqual(tokenInsert.params[2], result.shareToken);
  assert.equal(tokenInsert.params[0], tripId);
});

test("SOS and trip sharing reject trips that are not active", async () => {
  const pool = {
    async query(sql) {
      if (String(sql).startsWith("SELECT id,passenger_user_id")) {
        return { rowCount: 1, rows: [{ id: tripId, passenger_user_id: passengerId, driver_user_id: driverId, status: "completed" }] };
      }
      if (String(sql).startsWith("SELECT id,status FROM trips")) return { rowCount: 1, rows: [{ id: tripId, status: "completed" }] };
      return { rows: [] };
    },
  };
  const service = createMobilityService(pool);
  await assert.rejects(
    service.triggerSos({ id: passengerId, role: "passenger" }, tripId),
    /active trip/i,
  );
  await assert.rejects(
    service.createTripShare({ id: driverId, role: "driver" }, tripId),
    /active trips/i,
  );
});

test("trusted contact phone verification sends a one-time code and confirms ownership", async () => {
  const previousSecret=process.env.SMS_VERIFICATION_SECRET;
  process.env.SMS_VERIFICATION_SECRET="test-secret-that-is-at-least-32-characters-long";
  let storedHash=null, storedAttempts=0, smsBody="";
  const pool={async query(sql,params=[]) {
    const statement=String(sql);
    if(statement.startsWith("SELECT id,phone_e164 FROM trusted_contacts")) return {rowCount:1,rows:[{id:"123e4567-e89b-12d3-a456-426614174004",phone_e164:"+27821234567"}]};
    if(statement.startsWith("UPDATE trusted_contacts SET verification_code_hash=")){storedHash=params[2];storedAttempts=0;return {rowCount:1,rows:[]};}
    if(statement.startsWith("UPDATE trusted_contacts SET verification_attempts=CASE")) {
      if(!storedHash || storedAttempts>=5) return {rowCount:0,rows:[]};
      if(storedHash===params[2]) {storedHash=null;storedAttempts=0;return {rowCount:1,rows:[{verified:true,verification_attempts:0}]};}
      storedAttempts+=1;return {rowCount:1,rows:[{verified:false,verification_attempts:storedAttempts}]};
    }
    if(statement.startsWith("SELECT verification_attempts,verification_expires_at")) return {rowCount:1,rows:[{verification_attempts:storedAttempts,verification_expires_at:new Date(Date.now()+600000)}]};
    return {rowCount:1,rows:[]};
  }};
  const service=createMobilityService(pool,null,null,{isConfigured:()=>true,async send(_to,body){smsBody=body;return {sent:true};}});
  const contactId="123e4567-e89b-12d3-a456-426614174004";
  try {
    assert.deepEqual(await service.requestTrustedContactVerification({id:passengerId,role:"passenger"},contactId),{sent:true,expiresInSeconds:600});
    const code=smsBody.split("code is ")[1].slice(0,6);
    assert.ok(storedHash);
    const verified=await service.confirmTrustedContactVerification({id:passengerId,role:"passenger"},contactId,{code});
    assert.equal(verified.verified,true);
  } finally {
    if(previousSecret===undefined) delete process.env.SMS_VERIFICATION_SECRET;
    else process.env.SMS_VERIFICATION_SECRET=previousSecret;
  }
});

test("trusted contact verification atomically blocks guesses after five attempts", async () => {
  const previousSecret=process.env.SMS_VERIFICATION_SECRET;
  process.env.SMS_VERIFICATION_SECRET="test-secret-that-is-at-least-32-characters-long";
  let storedHash=null, storedAttempts=0, smsBody="";
  const pool={async query(sql,params=[]) {
    const statement=String(sql);
    if(statement.startsWith("SELECT id,phone_e164 FROM trusted_contacts")) return {rowCount:1,rows:[{id:"123e4567-e89b-12d3-a456-426614174004",phone_e164:"+27821234567"}]};
    if(statement.startsWith("UPDATE trusted_contacts SET verification_code_hash=")){storedHash=params[2];storedAttempts=0;return {rowCount:1,rows:[]};}
    if(statement.startsWith("UPDATE trusted_contacts SET verification_attempts=CASE")) {
      if(!storedHash || storedAttempts>=5) return {rowCount:0,rows:[]};
      if(storedHash===params[2]) {storedHash=null;storedAttempts=0;return {rowCount:1,rows:[{verified:true,verification_attempts:0}]};}
      storedAttempts+=1;return {rowCount:1,rows:[{verified:false,verification_attempts:storedAttempts}]};
    }
    if(statement.startsWith("SELECT verification_attempts,verification_expires_at")) return {rowCount:1,rows:[{verification_attempts:storedAttempts,verification_expires_at:new Date(Date.now()+600000)}]};
    return {rowCount:1,rows:[]};
  }};
  const service=createMobilityService(pool,null,null,{isConfigured:()=>true,async send(_to,body){smsBody=body;return {sent:true};}});
  const contactId="123e4567-e89b-12d3-a456-426614174004";
  try {
    await service.requestTrustedContactVerification({id:passengerId,role:"passenger"},contactId);
    const code=smsBody.split("code is ")[1].slice(0,6);
    const wrongCode=code==="000000"?"000001":"000000";
    for(let attempt=0;attempt<5;attempt+=1) {
      await assert.rejects(service.confirmTrustedContactVerification({id:passengerId,role:"passenger"},contactId,{code:wrongCode}),/incorrect/i);
    }
    await assert.rejects(service.confirmTrustedContactVerification({id:passengerId,role:"passenger"},contactId,{code}),/too many verification attempts/i);
    assert.equal(storedAttempts,5);
  } finally {
    if(previousSecret===undefined) delete process.env.SMS_VERIFICATION_SECRET;
    else process.env.SMS_VERIFICATION_SECRET=previousSecret;
  }
});

test("scheduled ride worker recovers dispatches left behind by an API restart", async () => {
  const calls=[];
  const pool={async query(sql,params=[]) {
    calls.push(String(sql));
    if(String(sql).startsWith("UPDATE scheduled_rides SET status=CASE")) return {rowCount:1,rows:[{id:"schedule-id",passenger_user_id:passengerId,status:"failed"}]};
    if(String(sql).startsWith("WITH due_reminders")) return {rowCount:0,rows:[]};
    if(String(sql).startsWith("SELECT id,passenger_user_id,scheduled_for")) return {rowCount:0,rows:[]};
    return {rowCount:0,rows:[]};
  }};
  const result=await createMobilityService(pool).processDueScheduledRides();
  assert.equal(result.recoveredDispatches,1);
  assert.ok(calls.some(sql=>sql.includes("updated_at<now()-interval '10 minutes'")));
});

test("scheduled ride worker retries a committed trip that has no active driver offer", async () => {
  const poolCalls = [];
  const clientCalls = [];
  let dispatchConnections = 0;
  const client = {
    async query(sql) {
      const query = String(sql);
      clientCalls.push(query);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) return { rowCount: 0, rows: [] };
      if (query.includes("FROM trips WHERE id = $1 FOR UPDATE")) {
        return { rowCount: 1, rows: [{
          id: tripId, status: "requested", driver_user_id: null,
          passenger_user_id: passengerId, pickup_label: "Pinelands",
          vehicle_category: "standard", service_tier: "standard",
          quoted_total: "100", driver_earnings: "88", platform_commission: "12",
          distance_km: "5", fuel_price: "20", operating_cost: "1",
        }] };
      }
      if (query.includes("SELECT id, driver_user_id, expires_at FROM trip_offers")) return { rowCount: 0, rows: [] };
      if (query.includes("SELECT p.driver_user_id")) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = {
    async query(sql) {
      const query = String(sql);
      poolCalls.push(query);
      if (query.startsWith("UPDATE scheduled_rides SET status=CASE")) return { rowCount: 0, rows: [] };
      if (query.includes("FROM scheduled_rides s JOIN trips t")) return {
        rowCount: 1,
        rows: [{ id: "schedule-retry", passenger_user_id: passengerId, trip_id: tripId, pickup_label: "Pinelands", origin: { latitude: -33.93, longitude: 18.51 } }],
      };
      if (query.startsWith("WITH due_reminders")) return { rowCount: 0, rows: [] };
      if (query.startsWith("SELECT id,passenger_user_id,scheduled_for")) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    async connect() { dispatchConnections += 1; return client; },
  };
  const result = await createMobilityService(pool).processDueScheduledRides();
  assert.equal(dispatchConnections, 1);
  assert.equal(result.retriedDispatches.length, 1);
  assert.equal(result.retriedDispatches[0].scheduleId, "schedule-retry");
  assert.equal(result.retriedDispatches[0].dispatchStatus, "waiting_for_driver");
  assert.ok(poolCalls.some((sql) => sql.includes("NOT EXISTS (SELECT 1 FROM trip_offers")));
  assert.ok(clientCalls.some((sql) => sql.includes("FROM trips WHERE id = $1 FOR UPDATE")));
});


test("scheduled ride remains dispatched for retry when driver-offer creation fails after trip commit", async () => {
  const clientCalls = [];
  let connections = 0;
  const client = {
    async query(sql) {
      const query = String(sql);
      clientCalls.push(query);
      if (query === "BEGIN" || query === "COMMIT" || query === "ROLLBACK") return { rowCount: 0, rows: [] };
      if (query.startsWith("INSERT INTO trips")) return { rowCount: 1, rows: [{ id: tripId }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const poolCalls = [];
  const pool = {
    async query(sql) {
      const query = String(sql);
      poolCalls.push(query);
      if (query.startsWith("UPDATE scheduled_rides SET status=CASE")) return { rowCount: 0, rows: [] };
      if (query.startsWith("INSERT INTO scheduled_rides")) return { rowCount: 0, rows: [] };
      if (query.startsWith("WITH due_reminders")) return { rowCount: 0, rows: [] };
      if (query.startsWith("SELECT s.id,s.passenger_user_id,s.trip_id")) return { rowCount: 0, rows: [] };
      if (query.startsWith("SELECT id,passenger_user_id,scheduled_for")) return {
        rowCount: 1,
        rows: [{
          id: "schedule-commit-failure", passenger_user_id: passengerId,
          scheduled_for: new Date(Date.now() + 60_000), pickup_label: "Pinelands",
          destination_label: "Cape Town CBD",
          origin: { latitude: -33.93, longitude: 18.51 },
          destination: { latitude: -33.92, longitude: 18.42 },
          route_quote_token: JSON.stringify({
            route: { distanceKm: 5, durationMinutes: 15, encodedPolyline: "route", trafficAware: false },
            fare: { passengerTotal: 100, pricingMode: "fixed", fareRuleVersion: "test", currency: "ZAR",
              breakdown: { driverEarnings: 88, platformCommission: 12 } },
          }),
          vehicle_category: "standard", service_tier: "standard", redeem_reward: false,
        }],
      };
      return { rowCount: 0, rows: [] };
    },
    async connect() {
      connections += 1;
      if (connections === 1) return client;
      throw new Error("temporary dispatch database failure");
    },
  };

  const result = await createMobilityService(pool, null).processDueScheduledRides();
  assert.equal(connections, 2);
  assert.equal(result.dispatched.length, 1);
  assert.equal(result.dispatched[0].tripId, tripId);
  assert.equal(result.dispatched[0].retryPending, true);
  assert.ok(clientCalls.includes("COMMIT"));
  assert.ok(!clientCalls.includes("ROLLBACK"));
  assert.ok(!poolCalls.some((sql) => sql.startsWith("UPDATE scheduled_rides SET status='failed'")));
});


test("scheduled reminder delivery failure releases its claim for a later retry", async () => {
  const claimTime = "2026-12-11 10:00:00.123456+00";
  const statements = [];
  const pool = {
    async query(sql, params = []) {
      const query = String(sql);
      statements.push({ query, params });
      if (query.startsWith("WITH due_reminders")) return {
        rowCount: 1,
        rows: [{ id: "reminder-retry", passenger_user_id: passengerId, scheduled_for: new Date("2026-12-11T10:25:00.000Z"), pickup_label: "Pinelands", destination_label: "CBD", reminder_claimed_at: claimTime }],
      };
      if (query.startsWith("UPDATE scheduled_rides SET reminder_claimed_at=NULL")) return { rowCount: 1, rows: [] };
      return { rowCount: 0, rows: [] };
    },
  };
  const result = await createMobilityService(pool, null, {
    async sendToUser() { throw new Error("push provider unavailable"); },
  }).processDueScheduledRides();
  assert.equal(result.remindersAttempted, 1);
  assert.equal(result.remindersSent, 0);
  assert.ok(statements.some(({ query }) => query.startsWith("UPDATE scheduled_rides SET reminder_claimed_at=NULL")));
  assert.ok(!statements.some(({ query }) => query.startsWith("UPDATE scheduled_rides SET reminder_sent_at=now()")));
});

test("scheduled reminders are marked sent only after push delivery succeeds", async () => {
  const claimTime = "2026-12-11 10:00:00.123456+00";
  const statements = [];
  const pool = {
    async query(sql, params = []) {
      const query = String(sql);
      statements.push({ query, params });
      if (query.startsWith("WITH due_reminders")) return {
        rowCount: 1,
        rows: [{ id: "reminder-delivered", passenger_user_id: passengerId, scheduled_for: new Date("2026-12-11T10:25:00.000Z"), pickup_label: "Pinelands", destination_label: "CBD", reminder_claimed_at: claimTime }],
      };
      if (query.startsWith("UPDATE scheduled_rides SET reminder_sent_at=now()")) return { rowCount: 1, rows: [] };
      return { rowCount: 0, rows: [] };
    },
  };
  const result = await createMobilityService(pool, null, {
    async sendToUser() { return { sent: 1, failed: 0 }; },
  }).processDueScheduledRides();
  assert.equal(result.remindersAttempted, 1);
  assert.equal(result.remindersSent, 1);
  const sent = statements.find(({ query }) => query.startsWith("UPDATE scheduled_rides SET reminder_sent_at=now()"));
  assert.ok(sent);
  assert.equal(sent.params[0], "reminder-delivered");
  assert.equal(sent.params[1], claimTime);
});


test("scheduled reminder is not marked sent when Firebase has no configured device", async () => {
  const claimTime = "2026-12-11 10:00:00.123456+00";
  const statements = [];
  const pool = {
    async query(sql) {
      const query = String(sql);
      statements.push(query);
      if (query.startsWith("WITH due_reminders")) return {
        rowCount: 1,
        rows: [{ id: "reminder-no-device", passenger_user_id: passengerId, scheduled_for: new Date("2026-12-11T10:25:00.000Z"), pickup_label: "Pinelands", destination_label: "CBD", reminder_claimed_at: claimTime }],
      };
      return { rowCount: 1, rows: [] };
    },
  };
  const result = await createMobilityService(pool, null, {
    async sendToUser() { return { sent: 0, skipped: true, reason: "no_registered_devices" }; },
  }).processDueScheduledRides();
  assert.equal(result.remindersSent, 0);
  assert.ok(statements.some(sql => sql.startsWith("UPDATE scheduled_rides SET reminder_claimed_at=NULL")));
  assert.ok(!statements.some(sql => sql.startsWith("UPDATE scheduled_rides SET reminder_sent_at=now()")));
});


test("SOS reports SMS as skipped when the provider is not configured", async () => {
  const pool = {
    async query(sql) {
      const query = String(sql);
      if (query.startsWith("SELECT id,passenger_user_id")) return { rowCount: 1, rows: [{ id: tripId, passenger_user_id: passengerId, driver_user_id: driverId, status: "in_progress" }] };
      if (query.startsWith("SELECT contact_name,phone_e164")) return { rowCount: 1, rows: [{ contact_name: "Emergency Contact", phone_e164: "+27821234567" }] };
      if (query.startsWith("INSERT INTO trip_safety_events")) return { rowCount: 1, rows: [{ id: 78, created_at: new Date().toISOString() }] };
      if (query.startsWith("SELECT id FROM users WHERE phone_e164")) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
  };
  const service = createMobilityService(pool, null, null, {
    isConfigured: () => false,
    async send() { throw new Error("must not send when provider is disabled"); },
  });
  const result = await service.triggerSos({ id: passengerId, role: "passenger" }, tripId);
  assert.equal(result.smsConfigured, false);
  assert.equal(result.smsSkipped, 1);
  assert.equal(result.smsSent, 0);
  assert.equal(result.smsFailed, 0);
});

test("SOS continues SMS delivery when trusted-contact account lookup fails", async () => {
  let smsCalls = 0;
  const pool = {
    async query(sql) {
      const query = String(sql);
      if (query.startsWith("SELECT id,passenger_user_id")) return { rowCount: 1, rows: [{ id: tripId, passenger_user_id: passengerId, driver_user_id: driverId, status: "in_progress" }] };
      if (query.startsWith("SELECT contact_name,phone_e164")) return { rowCount: 1, rows: [{ contact_name: "Emergency Contact", phone_e164: "+27821234567" }] };
      if (query.startsWith("INSERT INTO trip_safety_events")) return { rowCount: 1, rows: [{ id: 79, created_at: new Date().toISOString() }] };
      if (query.startsWith("SELECT id FROM users WHERE phone_e164")) throw new Error("temporary account lookup failure");
      return { rowCount: 1, rows: [] };
    },
  };
  const service = createMobilityService(pool, null, {
    async sendToUser() { return { success: true }; },
  }, {
    isConfigured: () => true,
    async send() { smsCalls++; return { sent: true }; },
  });
  const result = await service.triggerSos({ id: passengerId, role: "passenger" }, tripId);
  assert.equal(smsCalls, 1);
  assert.equal(result.smsSent, 1);
  assert.equal(result.pushFailed, 1);
});


test("recurring ride rejects impossible calendar dates before writing to the database", async () => {
  let databaseWrites = 0;
  const pool = { async query() { databaseWrites += 1; return { rowCount: 1, rows: [] }; } };
  const routes = { verifyRouteQuote() { return { route: { distanceKm: 5, durationMinutes: 15, encodedPolyline: "route", trafficAware: false }, fare: { passengerTotal: 100, pricingMode: "fixed", fareRuleVersion: "test", currency: "ZAR", breakdown: { driverEarnings: 88, platformCommission: 12 } } }; } };
  const service = createMobilityService(pool, routes);
  const passenger = { id: passengerId, role: "passenger" };
  const input = { origin: { latitude: -33.93, longitude: 18.51 }, destination: { latitude: -33.92, longitude: 18.42 }, routeQuoteToken: "valid-quote", pickupLabel: "Pinelands", destinationLabel: "Cape Town CBD", vehicleCategory: "standard", weekdays: [1, 3, 5], localTime: "08:30", startsOn: "2027-02-30", endsOn: "2027-03-31" };
  await assert.rejects(service.createRecurringRide(passenger, input), /valid recurring ride date range/i);
  assert.equal(databaseWrites, 0);
});

test("recurring ride rejects invalid date ranges and scheduling inputs before database writes", async () => {
  let databaseWrites = 0;
  const pool = { async query() { databaseWrites += 1; return { rowCount: 1, rows: [] }; } };
  const routes = { verifyRouteQuote() { return { route: { distanceKm: 5, durationMinutes: 15, encodedPolyline: "route", trafficAware: false }, fare: { passengerTotal: 100, pricingMode: "fixed", fareRuleVersion: "test", currency: "ZAR", breakdown: { driverEarnings: 88, platformCommission: 12 } } }; } };
  const service = createMobilityService(pool, routes);
  const passenger = { id: passengerId, role: "passenger" };
  const base = { origin: { latitude: -33.93, longitude: 18.51 }, destination: { latitude: -33.92, longitude: 18.42 }, routeQuoteToken: "valid-quote", pickupLabel: "Pinelands", destinationLabel: "Cape Town CBD", vehicleCategory: "standard", weekdays: [1, 3, 5], localTime: "08:30", startsOn: "2027-01-01", endsOn: "2027-01-31" };
  const invalidInputs = [
    { ...base, startsOn: "2027-02-01", endsOn: "2027-01-31" },
    { ...base, endsOn: "2027-07-10" },
    { ...base, weekdays: [0] },
    { ...base, weekdays: [8] },
    { ...base, weekdays: { monday: true } },
    { ...base, localTime: "24:00" },
    { ...base, localTime: "08:60" },
  ];
  for (const input of invalidInputs) {
    await assert.rejects(service.createRecurringRide(passenger, input));
  }
  assert.equal(databaseWrites, 0);
});


test("scheduled ordinary rides store the commission rate actually used by the fare quote", async () => {
  const tripInsert = [];
  let connections = 0;
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      if (query.startsWith("INSERT INTO trips")) {
        tripInsert.push({ query, params });
        return { rowCount: 1, rows: [{ id: tripId }] };
      }
      if (query.startsWith("UPDATE scheduled_rides SET status='dispatching'")) return { rowCount: 1, rows: [{ id: "scheduled-commission" }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = {
    async query(sql) {
      const query = String(sql);
      if (query.startsWith("SELECT id,passenger_user_id,scheduled_for")) return {
        rowCount: 1,
        rows: [{
          id: "scheduled-commission", passenger_user_id: passengerId,
          scheduled_for: new Date(Date.now() + 60_000), pickup_label: "Pinelands",
          destination_label: "Cape Town CBD",
          origin: { latitude: -33.93, longitude: 18.51 },
          destination: { latitude: -33.92, longitude: 18.42 },
          route_quote_token: JSON.stringify({
            route: { distanceKm: 5, durationMinutes: 15, encodedPolyline: "route", trafficAware: false },
            fare: { passengerTotal: 100, pricingMode: "duration-traffic-v1", fareRuleVersion: "test", currency: "ZAR",
              breakdown: { driverEarnings: 100, platformCommission: 0 } },
          }),
          vehicle_category: "standard", service_tier: "standard", redeem_reward: false,
        }],
      };
      return { rowCount: 0, rows: [] };
    },
    async connect() {
      connections += 1;
      if (connections === 1) return client;
      throw new Error("dispatch intentionally unavailable in this unit test");
    },
  };
  const result = await createMobilityService(pool, null).processDueScheduledRides();
  assert.equal(tripInsert.length, 1);
  assert.equal(tripInsert[0].params[11], 0);
  assert.equal(result.dispatched[0].retryPending, true);
});
