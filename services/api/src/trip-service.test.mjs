import test from "node:test";
import assert from "node:assert/strict";
import { createTripService } from "./trip-service.mjs";

test("driver earnings are scoped to the authenticated driver and returned as numeric totals", async () => {
  const calls = [];
  const pool = {
    connect: async () => { throw new Error("connect should not be used"); },
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes("COUNT(*)::int AS lifetime_trips")) {
        return { rows: [{ lifetime_trips: 12, lifetime_earnings: "1840.50", today_trips: 2, today_earnings: "310.00" }] };
      }
      if (sql.includes("pickup_label")) {
        return { rows: [{
          id: "123e4567-e89b-12d3-a456-426614174000",
          pickup_label: "Pinelands",
          destination_label: "Cape Town CBD",
          driver_earnings: "155.00",
          quoted_total: "175.00",
          completed_at: "2026-11-27T00:00:00.000Z",
          reward_redemption: "false",
          payment_status: "paid",
        }] };
      }
      throw new Error("Unexpected query");
    },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  const result = await service.getDriverEarnings({ id: "driver-1", role: "driver" });

  assert.equal(result.todayTrips, 2);
  assert.equal(result.todayEarnings, 310);
  assert.equal(result.lifetimeTrips, 12);
  assert.equal(result.lifetimeEarnings, 1840.5);
  assert.equal(result.recentTrips.length, 1);
  assert.equal(result.recentTrips[0].driverEarnings, 155);
  assert.equal(result.recentTrips[0].rewardRide, false);
  assert.ok(calls.every((call) => call.params[0] === "driver-1"));
});

test("driver earnings endpoint service rejects non-driver accounts", async () => {
  const pool = { connect: async () => {}, query: async () => { throw new Error("database should not be queried"); } };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  await assert.rejects(
    service.getDriverEarnings({ id: "passenger-1", role: "passenger" }),
    /driver account required/i,
  );
});

test("development-only activation bypass is explicitly labelled and avoids payment setup", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousBypass = process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  process.env.NODE_ENV = "development";
  process.env.CHAUFR_TEST_BYPASS_ACTIVATION = "true";
  try {
    const pool = {
      connect: async () => { throw new Error("connect should not be used"); },
      query: async () => { throw new Error("development bypass should not query payment records"); },
    };
    const service = createTripService(pool, { dailyActivationFee: 30 });
    const status = await service.getActivationStatus({ id: "driver-1", role: "driver" });
    assert.equal(status.isPaid, true);
    assert.equal(status.testBypass, true);
    assert.equal(status.status, "test_bypass");
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousBypass === undefined) delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
    else process.env.CHAUFR_TEST_BYPASS_ACTIVATION = previousBypass;
  }
});

test("activation bypass is ignored in production even when the flag is present", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousBypass = process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  process.env.NODE_ENV = "production";
  process.env.CHAUFR_TEST_BYPASS_ACTIVATION = "true";
  try {
    const pool = {
      connect: async () => {},
      query: async () => ({ rows: [] }),
    };
    const service = createTripService(pool, { dailyActivationFee: 30 });
    const status = await service.getActivationStatus({ id: "driver-1", role: "driver" });
    assert.equal(status.isPaid, false);
    assert.equal(status.testBypass, false);
    assert.equal(status.status, "unpaid");
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousBypass === undefined) delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
    else process.env.CHAUFR_TEST_BYPASS_ACTIVATION = previousBypass;
  }
});

test("passenger trip history includes the persisted payment status", async () => {
  let queryText = "";
  const pool = {
    connect: async () => {},
    query: async (sql, params) => {
      queryText = sql;
      assert.equal(params[0], "passenger-1");
      return { rows: [{
        id: "123e4567-e89b-12d3-a456-426614174000",
        status: "completed",
        payment_status: "unpaid",
        pickup_label: "Pinelands",
        destination_label: "Cape Town CBD",
        quoted_total: "100.00",
        passenger_payable: "100.00",
        distance_km: "8.5",
        duration_minutes: "22",
        requested_at: "2026-11-27T00:00:00.000Z",
        accepted_at: null,
        started_at: null,
        completed_at: "2026-11-27T00:30:00.000Z",
      }] };
    },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  const history = await service.getPassengerTripHistory({ id: "passenger-1", role: "passenger" });
  assert.match(queryText, /payment_status/);
  assert.equal(history[0].paymentStatus, "unpaid");
  assert.equal(history[0].status, "completed");
});


test("passenger trip status returns a cached OpenStreetMap road-route ETA from the latest driver GPS position", async () => {
  let routeCalls = 0;
  const pool = {
    connect: async () => { throw new Error("connect should not be used"); },
    query: async () => ({
      rows: [{
        id: "123e4567-e89b-12d3-a456-426614174000",
        status: "in_progress",
        pickup_label: "Pinelands",
        destination_label: "Cape Town CBD",
        quoted_total: "100.00",
        passenger_payable: "100.00",
        distance_km: "8.5",
        duration_minutes: "22",
        requested_at: new Date().toISOString(),
        accepted_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        completed_at: null,
        encoded_polyline: "encoded",
        pickup_location: { latitude: -33.93, longitude: 18.51 },
        destination_location: { latitude: -33.92, longitude: 18.42 },
        driver_user_id: "driver-1",
        driver_name: "Test Driver",
        driver_rating: "4.9",
        vehicle_make: "Ford",
        vehicle_model: "Figo",
        vehicle_category: "standard",
        driver_latitude: -33.925,
        driver_longitude: 18.48,
        location_accuracy_m: "8",
        last_seen_at: new Date().toISOString(),
      }],
    }),
  };
  const routesService = {
    computeRoute: async (origin, destination) => {
      routeCalls += 1;
      assert.equal(origin.latitude, -33.925);
      assert.equal(destination.latitude, -33.92);
      return { durationMinutes: 11, distanceKm: 4.2 };
    },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 }, routesService);
  const passenger = { id: "passenger-1", role: "passenger" };
  const first = await service.getPassengerTripStatus(passenger, "123e4567-e89b-12d3-a456-426614174000");
  const second = await service.getPassengerTripStatus(passenger, "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(first.liveRouteEtaMinutes, 11);
  assert.equal(first.liveRouteRemainingKm, 4.2);
  assert.equal(second.liveRouteEtaMinutes, 11);
  assert.equal(routeCalls, 1, "mobile refreshes should reuse the one-minute route cache");
});


test("driver arrival and its audit event commit atomically before notifying the passenger", async () => {
  const events = [];
  const notifications = [];
  const client = {
    async query(sql, params = []) {
      events.push({ sql: String(sql), params });
      if (String(sql) === "BEGIN" || String(sql) === "COMMIT" || String(sql) === "ROLLBACK") return { rowCount: 0, rows: [] };
      if (String(sql).startsWith("UPDATE trips SET status = 'driver_arriving'")) {
        return { rowCount: 1, rows: [{ id: "123e4567-e89b-12d3-a456-426614174000", passenger_user_id: "passenger-1", pickup_label: "Pinelands" }] };
      }
      if (String(sql).includes("driver_arrived_at_pickup")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected query: " + sql);
    },
    release() {},
  };
  const pool = { connect: async () => client, query: async () => { throw new Error("pool query should not be used"); } };
  const service = createTripService(pool, { dailyActivationFee: 30 }, null, {
    async sendToUser(userId, payload) { notifications.push({ userId, payload }); },
  });
  const result = await service.markDriverArrived({ id: "driver-1", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(result.status, "driver_arriving");
  assert.equal(notifications[0].userId, "passenger-1");
  assert.ok(events.some((event) => event.sql === "BEGIN"));
  assert.ok(events.some((event) => event.sql === "COMMIT"));
  assert.ok(events.findIndex((event) => event.sql.includes("driver_arrived_at_pickup")) < events.findIndex((event) => event.sql === "COMMIT"));
});

test("driver can cancel an accepted reward trip before start and reward tickets are released", async () => {
  const calls = [];
  const notifications = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql) === "BEGIN" || String(sql) === "COMMIT" || String(sql) === "ROLLBACK") return { rowCount: 0, rows: [] };
      if (String(sql).startsWith("SELECT id, passenger_user_id, status")) {
        return { rowCount: 1, rows: [{ id: "123e4567-e89b-12d3-a456-426614174000", passenger_user_id: "passenger-1", status: "accepted", reward_redemption: "true" }] };
      }
      if (String(sql).startsWith("UPDATE passenger_reward_redemptions")) return { rowCount: 1, rows: [{ tickets_reserved: 9 }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client, query: async () => ({ rows: [] }) };
  const service = createTripService(pool, { dailyActivationFee: 30 }, null, {
    async sendToUser(userId, payload) { notifications.push({ userId, payload }); },
  });
  const result = await service.cancelAcceptedTrip({ id: "driver-1", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(result.status, "cancelled");
  assert.ok(calls.some((call) => call.sql.includes("passenger_reward_accounts")));
  assert.ok(calls.some((call) => call.sql.includes("'driver_cancelled'")));
  assert.equal(notifications[0].userId, "passenger-1");
});

test("driver cannot use pre-start cancellation after a trip has started", async () => {
  const client = {
    async query(sql) {
      if (String(sql) === "BEGIN" || String(sql) === "ROLLBACK") return { rowCount: 0, rows: [] };
      if (String(sql).startsWith("SELECT id, passenger_user_id, status")) {
        return { rowCount: 1, rows: [{ id: "123e4567-e89b-12d3-a456-426614174000", passenger_user_id: "passenger-1", status: "in_progress", reward_redemption: "false" }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const service = createTripService({ connect: async () => client, query: async () => ({ rows: [] }) }, { dailyActivationFee: 30 });
  await assert.rejects(
    service.cancelAcceptedTrip({ id: "driver-1", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000"),
    /only before the trip has started/i,
  );
});

test("accepting a second active trip returns a conflict instead of an internal error", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousBypass = process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  process.env.NODE_ENV = "production";
  delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  const client = {
    async query(sql) {
      const query = String(sql);
      if (["BEGIN", "ROLLBACK", "COMMIT"].includes(query)) return { rowCount: 0, rows: [] };
      if (query.includes("FROM driver_daily_activations")) return { rowCount: 1, rows: [{ id: "activation-1" }] };
      if (query.includes("FROM driver_profiles dp")) return { rowCount: 1, rows: [{ verification_status: "verified", is_online: true }] };
      if (query.includes("FROM trips WHERE id = $1 FOR UPDATE")) return { rowCount: 1, rows: [{
        id: "123e4567-e89b-12d3-a456-426614174000", status: "requested",
        pickup_label: "Pinelands", destination_label: "CBD", quoted_total: "100",
        driver_earnings: "88", quote_expires_at: new Date(Date.now() + 60_000),
        vehicle_category: "standard",
      }] };
      if (query.includes("FROM trip_offers")) return { rowCount: 1, rows: [{ id: "offer-1" }] };
      if (query.includes("FROM vehicles")) return { rowCount: 1, rows: [{ id: "vehicle-1" }] };
      if (query.includes("UPDATE trips SET status = 'accepted'")) {
        const error = new Error("duplicate key value violates unique constraint");
        error.code = "23505";
        error.constraint = "one_active_trip_per_driver";
        throw error;
      }
      throw new Error("Unexpected query: " + query);
    },
    release() {},
  };
  try {
    const service = createTripService({ connect: async () => client, query: async () => ({ rowCount: 0, rows: [] }) }, { dailyActivationFee: 30 });
    await assert.rejects(
      service.acceptTrip({ id: "driver-1", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000"),
      (error) => error.status === 409 && /already have an active trip/i.test(error.message),
    );
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousBypass === undefined) delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
    else process.env.CHAUFR_TEST_BYPASS_ACTIVATION = previousBypass;
  }
});

test("successful trip acceptance uses the passenger ID from the locked trip row", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousBypass = process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  process.env.NODE_ENV = "production";
  delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  const statements = [];
  const notifications = [];
  const acceptedTrip = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    quoted_total: "100.00",
    driver_earnings: "88.00",
    pickup_label: "Pinelands",
    destination_label: "Cape Town CBD",
    accepted_at: new Date().toISOString(),
    fare_locked_at: new Date().toISOString(),
  };
  const client = {
    async query(sql) {
      const query = String(sql);
      statements.push(query);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) return { rowCount: 0, rows: [] };
      if (query.includes("FROM driver_daily_activations")) return { rowCount: 1, rows: [{ id: "activation-1" }] };
      if (query.includes("FROM driver_profiles dp")) return { rowCount: 1, rows: [{ verification_status: "verified", is_online: true }] };
      if (query.includes("FROM trips WHERE id = $1 FOR UPDATE")) return { rowCount: 1, rows: [{
        id: acceptedTrip.id,
        passenger_user_id: "passenger-locked-row",
        status: "requested",
        pickup_label: "Pinelands",
        destination_label: "Cape Town CBD",
        quoted_total: "100.00",
        driver_earnings: "88.00",
        quote_expires_at: new Date(Date.now() + 60_000),
        vehicle_category: "standard",
      }] };
      if (query.includes("FROM trip_offers")) return { rowCount: 1, rows: [{ id: "offer-1" }] };
      if (query.includes("FROM vehicles")) return { rowCount: 1, rows: [{ id: "vehicle-1" }] };
      if (query.includes("UPDATE trips SET status = 'accepted'")) return { rowCount: 1, rows: [acceptedTrip] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async () => { throw new Error("acceptance must not perform a second passenger lookup"); },
  };
  try {
    const service = createTripService(pool, { dailyActivationFee: 30 }, null, {
      async sendToUser(userId, payload) { notifications.push({ userId, payload }); },
    });
    const result = await service.acceptTrip(
      { id: "driver-1", role: "driver" },
      acceptedTrip.id,
    );
    assert.equal(result.status, "accepted");
    assert.ok(statements.some((sql) => sql.includes("SELECT id, passenger_user_id")));
    assert.equal(notifications[0].userId, "passenger-locked-row");
    assert.equal(notifications[0].payload.data.tripId, acceptedTrip.id);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousBypass === undefined) delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
    else process.env.CHAUFR_TEST_BYPASS_ACTIVATION = previousBypass;
  }
});

test("passenger cancellation withdraws pending driver offers and notifies offered drivers", async () => {
  const calls = [];
  const notifications = [];
  const tripId = "123e4567-e89b-12d3-a456-426614174000";
  const client = {
    async query(sql, params = []) {
      const query = String(sql);
      calls.push({ query, params });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) return { rowCount: 0, rows: [] };
      if (query.includes("SELECT id, status FROM trips")) {
        return { rowCount: 1, rows: [{ id: tripId, status: "requested" }] };
      }
      if (query.includes("SELECT DISTINCT driver_user_id FROM trip_offers")) {
        return { rowCount: 2, rows: [{ driver_user_id: "driver-1" }, { driver_user_id: "driver-2" }] };
      }
      if (query.includes("UPDATE passenger_reward_redemptions")) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client, query: async () => ({ rowCount: 0, rows: [] }) };
  const service = createTripService(pool, { dailyActivationFee: 30 }, null, {
    async sendToUser(userId, payload) { notifications.push({ userId, payload }); },
  });
  const result = await service.cancelPassengerTrip({ id: "passenger-1", role: "passenger" }, tripId);
  assert.equal(result.status, "cancelled");
  const withdrawal = calls.find((call) => call.query.includes("UPDATE trip_offers SET status = 'withdrawn'"));
  assert.ok(withdrawal, "pending offers must be withdrawn in the cancellation transaction");
  assert.deepEqual(withdrawal.params, [tripId]);
  assert.deepEqual(notifications.map((item) => item.userId), ["driver-1", "driver-2"]);
});


test("assigned driver can start an accepted trip and the state change is recorded", async () => {
  const statements = [];
  const trip = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    pickup_label: "Pinelands",
    destination_label: "Cape Town CBD",
    quoted_total: "100.00",
    driver_earnings: "88.00",
    started_at: "2026-11-29T08:00:00.000Z",
  };
  const client = {
    async query(sql, params = []) {
      const statement = String(sql);
      statements.push({ statement, params });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) return { rowCount: 0, rows: [] };
      if (statement.includes("UPDATE trips SET status = 'in_progress'")) {
        assert.equal(params[1], "driver-1");
        return { rowCount: 1, rows: [trip] };
      }
      if (statement.includes("INSERT INTO trip_events")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected query: " + statement);
    },
    release() {},
  };
  const service = createTripService({ connect: async () => client, query: async () => ({ rows: [] }) }, { dailyActivationFee: 30 });
  const result = await service.startTrip({ id: "driver-1", role: "driver" }, trip.id);
  assert.equal(result.status, "in_progress");
  assert.equal(result.passengerFare, 100);
  assert.equal(result.expectedDriverEarnings, 88);
  assert.ok(statements.some((call) => call.statement === "COMMIT"));
  assert.ok(statements.some((call) => call.statement.includes("'started'")));
});

test("trip completion records reward ticket once within the guarded completion transaction", async () => {
  const statements = [];
  const trip = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    quoted_total: "100.00",
    driver_earnings: "88.00",
    completed_at: "2026-11-29T08:30:00.000Z",
    commission_earned_at: "2026-11-29T08:30:00.000Z",
  };
  const client = {
    async query(sql, params = []) {
      const statement = String(sql);
      statements.push({ statement, params });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) return { rowCount: 0, rows: [] };
      if (statement.includes("UPDATE trips SET status = 'completed'")) return { rowCount: 1, rows: [trip] };
      if (statement.includes("SELECT passenger_user_id FROM trips")) return { rowCount: 1, rows: [{ passenger_user_id: "passenger-1" }] };
      if (statement.includes("INSERT INTO trip_events") ||
          statement.includes("INSERT INTO financial_ledger") ||
          statement.includes("INSERT INTO passenger_reward_accounts") ||
          statement.includes("INSERT INTO passenger_reward_ledger") ||
          statement.includes("UPDATE passenger_reward_redemptions")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected query: " + statement);
    },
    release() {},
  };
  const service = createTripService({ connect: async () => client, query: async () => ({ rows: [] }) }, { dailyActivationFee: 30 });
  const result = await service.completeTrip({ id: "driver-1", role: "driver" }, trip.id);
  assert.equal(result.status, "completed");
  assert.equal(result.driverEarnings, 88);
  assert.equal(result.commissionRecorded, true);
  assert.ok(statements.some((call) => call.statement.includes("payment_status='paid'")));
  assert.ok(statements.some((call) => call.statement.includes("tickets_balance = passenger_reward_accounts.tickets_balance + 1")));
  assert.ok(statements.some((call) => call.statement.includes("ON CONFLICT (trip_id, entry_type) DO NOTHING")));
  assert.ok(statements.some((call) => call.statement === "COMMIT"));
});

test("a driver cannot start a trip assigned to another driver", async () => {
  const client = {
    async query(sql) {
      const statement = String(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) return { rowCount: 0, rows: [] };
      if (statement.includes("UPDATE trips SET status = 'in_progress'")) return { rowCount: 0, rows: [] };
      throw new Error("Unexpected query: " + statement);
    },
    release() {},
  };
  const service = createTripService({ connect: async () => client, query: async () => ({ rows: [] }) }, { dailyActivationFee: 30 });
  await assert.rejects(
    service.startTrip({ id: "wrong-driver", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000"),
    (error) => error.status === 409 && /assigned driver/i.test(error.message),
  );
});


test("assigned driver offers include only the stored verified route geometry for the offer", async () => {
  const offerRoute = {
    encodedPolyline: "encoded-road-route",
    pickup: { latitude: -33.93, longitude: 18.50 },
    destination: { latitude: -33.92, longitude: 18.42 },
  };
  const pool = {
    connect: async () => { throw new Error("connect should not be used"); },
    query: async (sql) => {
      if (sql.includes("FROM driver_daily_activations")) {
        return { rows: [{ id: "activation-1", operating_date: "2026-11-29" }] };
      }
      if (sql.includes("SELECT verification_status FROM driver_profiles")) {
        return { rows: [{ verification_status: "verified" }] };
      }
      if (sql.includes("SELECT is_online FROM driver_presence")) {
        return { rows: [{ is_online: true }] };
      }
      if (sql.includes("SELECT DISTINCT t.id")) return { rows: [] };
      if (sql.includes("FROM trips t JOIN trip_offers")) {
        return { rows: [{
          id: "123e4567-e89b-12d3-a456-426614174000",
          pickup_label: "Pinelands",
          destination_label: "Cape Town CBD",
          distance_km: "8.5",
          duration_minutes: "22",
          quoted_total: "100.00",
          driver_earnings: "88.00",
          quote_expires_at: "2026-11-29T23:59:00.000Z",
          requested_at: "2026-11-29T22:00:00.000Z",
          scheduled_for: null,
          encoded_polyline: offerRoute.encodedPolyline,
          pickup_location: offerRoute.pickup,
          destination_location: offerRoute.destination,
          vehicle_category: "standard",
          pickup_distance_km: "2.4",
          pickup_distance_source: "openstreetmap_road_route",
          pickup_straight_line_distance_km: "1.8",
          pickup_eta_minutes: 4,
        }] };
      }
      if (sql.includes("FROM driver_advantage_settings")) {
        return { rows: [{ minimum_net_per_trip: "0", maximum_pickup_distance_km: "15", fuel_price_per_litre: "0", operating_cost_per_km: "0" }] };
      }
      if (sql.includes("FROM vehicles")) return { rows: [{ fuel_consumption_l_per_100km: "8" }] };
      if (sql.includes("FROM fare_rules")) return { rows: [{ fuel_price_per_litre: "0", operating_cost_per_km: "0" }] };
      throw new Error("Unexpected query: " + sql);
    },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  const result = await service.listAvailableTrips({ id: "123e4567-e89b-12d3-a456-426614174001", role: "driver" });

  assert.equal(result.trips.length, 1);
  assert.equal(result.trips[0].pickupDistanceKm, 2.4);
  assert.equal(result.trips[0].pickupDistanceSource, "openstreetmap_road_route");
  assert.equal(result.trips[0].pickupStraightLineDistanceKm, 1.8);
  assert.equal(result.trips[0].pickupEtaMinutes, 4);
  assert.deepEqual(result.trips[0].route, {
    encodedPolyline: offerRoute.encodedPolyline,
    pickup: offerRoute.pickup,
    destination: offerRoute.destination,
  });
});


test("a driver cannot accept a trip without their own active unexpired offer", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousBypass = process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  process.env.NODE_ENV = "production";
  delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
  const statements = [];
  const client = {
    async query(sql) {
      const query = String(sql);
      statements.push(query);
      if (["BEGIN", "ROLLBACK", "COMMIT"].includes(query)) return { rowCount: 0, rows: [] };
      if (query.includes("FROM driver_daily_activations")) return { rowCount: 1, rows: [{ id: "activation-1" }] };
      if (query.includes("FROM driver_profiles dp")) return { rowCount: 1, rows: [{ verification_status: "verified", is_online: true }] };
      if (query.includes("FROM trips WHERE id = $1 FOR UPDATE")) return { rowCount: 1, rows: [{
        id: "123e4567-e89b-12d3-a456-426614174000",
        passenger_user_id: "passenger-1",
        status: "requested",
        quote_expires_at: new Date(Date.now() + 60_000),
        vehicle_category: "standard",
      }] };
      if (query.includes("FROM trip_offers")) return { rowCount: 0, rows: [] };
      throw new Error("Acceptance must stop before vehicle lookup without an active offer");
    },
    release() {},
  };
  try {
    const service = createTripService({ connect: async () => client, query: async () => ({ rows: [] }) }, { dailyActivationFee: 30 });
    await assert.rejects(
      service.acceptTrip({ id: "driver-1", role: "driver" }, "123e4567-e89b-12d3-a456-426614174000"),
      (error) => error.status === 409 && /no longer available/i.test(error.message),
    );
    assert.ok(!statements.some((query) => query.includes("FROM vehicles")));
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousBypass === undefined) delete process.env.CHAUFR_TEST_BYPASS_ACTIVATION;
    else process.env.CHAUFR_TEST_BYPASS_ACTIVATION = previousBypass;
  }
});


test("passenger trip status does not expose driver GPS after a trip has ended", async () => {
  let routeCalls = 0;
  const pool = {
    connect: async () => { throw new Error("connect should not be used"); },
    query: async () => ({
      rows: [{
        id: "123e4567-e89b-12d3-a456-426614174000",
        status: "completed",
        pickup_label: "Pinelands",
        destination_label: "Cape Town CBD",
        quoted_total: "100.00",
        passenger_payable: "100.00",
        distance_km: "8.5",
        duration_minutes: "22",
        requested_at: new Date().toISOString(),
        accepted_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        encoded_polyline: "encoded",
        pickup_location: { latitude: -33.93, longitude: 18.51 },
        destination_location: { latitude: -33.92, longitude: 18.42 },
        driver_user_id: "driver-1",
        driver_name: "Test Driver",
        driver_rating: "4.9",
        vehicle_make: "Ford",
        vehicle_model: "Figo",
        vehicle_category: "standard",
        driver_latitude: -33.925,
        driver_longitude: 18.48,
        location_accuracy_m: "8",
        last_seen_at: new Date().toISOString(),
      }],
    }),
  };
  const routesService = {
    async computeRoute() {
      routeCalls += 1;
      throw new Error("route estimate must not run after trip completion");
    },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 }, routesService);
  const result = await service.getPassengerTripStatus(
    { id: "passenger-1", role: "passenger" },
    "123e4567-e89b-12d3-a456-426614174000",
  );
  assert.equal(result.status, "completed");
  assert.equal(result.driver.userId, "driver-1");
  assert.equal(result.driver.location, null);
  assert.equal(routeCalls, 0);
});


test("a post-commit passenger notification lookup failure does not fail a started trip", async () => {
  const statements = [];
  const trip = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    pickup_label: "Pinelands",
    destination_label: "Cape Town CBD",
    quoted_total: "100.00",
    driver_earnings: "88.00",
    started_at: "2026-11-29T08:00:00.000Z",
  };
  const client = {
    async query(sql, params = []) {
      const statement = String(sql);
      statements.push(statement);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) return { rowCount: 0, rows: [] };
      if (statement.includes("UPDATE trips SET status = 'in_progress'")) return { rowCount: 1, rows: [trip] };
      if (statement.includes("INSERT INTO trip_events")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected transaction query: " + statement);
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async () => { throw new Error("notification lookup unavailable"); },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 }, null, {
    async sendToUser() {},
  });
  const result = await service.startTrip({ id: "driver-1", role: "driver" }, trip.id);
  assert.equal(result.status, "in_progress");
  assert.ok(statements.includes("COMMIT"));
  assert.equal(statements.includes("ROLLBACK"), false);
});

test("reward driver commission request pays 50 percent of platform commission, not driver earnings", async () => {
  const calls = [];
  const tripId = "123e4567-e89b-12d3-a456-426614174000";
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes("FROM trips WHERE id = $1 AND driver_user_id = $2")) {
        return { rowCount: 1, rows: [{
          id: tripId,
          platform_commission: "12.00",
          status: "completed",
          reward_redemption: "true",
        }] };
      }
      if (statement.includes("INSERT INTO reward_driver_commission_requests")) {
        return { rowCount: 1, rows: [{
          id: "request-1",
          amount: params[2],
          status: "requested",
          requested_at: "2026-12-11T12:00:00.000Z",
        }] };
      }
      throw new Error("Unexpected query: " + statement);
    },
    connect: async () => { throw new Error("Transaction not expected"); },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  const result = await service.requestRewardDriverCommission(
    { id: "driver-1", role: "driver" },
    tripId,
  );
  assert.equal(result.amount, 6);
  assert.ok(calls[0].statement.includes("platform_commission"));
  assert.equal(calls[1].params[2], 6);
});

test("driver can still retrieve an already accepted trip after daily activation expires", async () => {
  const statements = [];
  const trip = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    passenger_user_id: "passenger-1",
    status: "accepted",
    pickup_label: "Pinelands",
    destination_label: "Cape Town CBD",
    distance_km: "8.5",
    duration_minutes: 22,
    quoted_total: "100.00",
    driver_earnings: "88.00",
    accepted_at: "2026-12-10T23:55:00.000Z",
    started_at: null,
    reward_redemption: "false",
    encoded_polyline: null,
    pickup_location: null,
    destination_location: null,
    driver_latitude: null,
    driver_longitude: null,
    last_seen_at: null,
    scheduled_for: null,
  };
  const pool = {
    async query(sql) {
      const statement = String(sql);
      statements.push(statement);
      if (statement.includes("FROM trips t LEFT JOIN scheduled_rides")) {
        return { rowCount: 1, rows: [trip] };
      }
      throw new Error("Unexpected query: " + statement);
    },
    connect: async () => { throw new Error("Transaction not expected"); },
  };
  const service = createTripService(pool, { dailyActivationFee: 30 });
  const result = await service.getCurrentDriverTrip({ id: "driver-1", role: "driver" });
  assert.equal(result.trip.tripId, trip.id);
  assert.equal(result.trip.status, "accepted");
  assert.equal(statements.length, 1);
  assert.equal(statements.some((sql) => sql.includes("driver_daily_activations")), false);
});
