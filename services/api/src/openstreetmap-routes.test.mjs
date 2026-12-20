import test from "node:test";
import assert from "node:assert/strict";
import { createOpenStreetMapRoutesService } from "./openstreetmap-routes.mjs";

test("OSRM converts OpenStreetMap road-route measurements", async () => {
  let request;
  const service = createOpenStreetMapRoutesService({
    baseUrl: "https://osrm.test",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({
        code: "Ok",
        routes: [{ distance: 12450, duration: 1320, geometry: "encoded-route" }],
      }) };
    },
  });
  const route = await service.computeRoute(
    { latitude: -33.9, longitude: 18.4 },
    { latitude: -33.95, longitude: 18.5 },
  );
  assert.equal(route.distanceKm, 12.45);
  assert.equal(route.durationMinutes, 22);
  assert.equal(route.encodedPolyline, "encoded-route");
  assert.equal(route.trafficAware, false);
  assert.equal(route.routeProvider, "openstreetmap_osrm");
  assert.match(request.url, /^https:\/\/osrm\.test\/route\/v1\/driving\/18\.4,-33\.9;18\.5,-33\.95/);
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(request.options.signal.aborted, false);
});

test("OSRM rejects invalid coordinates before calling provider", async () => {
  let called = false;
  const service = createOpenStreetMapRoutesService({ fetchImpl: async () => { called = true; } });
  await assert.rejects(
    service.computeRoute({ latitude: 120, longitude: 18 }, { latitude: -33, longitude: 19 }),
    { status: 400 },
  );
  assert.equal(called, false);
});

test("OSRM rejects identical pickup and destination", async () => {
  const service = createOpenStreetMapRoutesService({ fetchImpl: async () => { throw new Error("must not call"); } });
  await assert.rejects(
    service.computeRoute({ latitude: -33, longitude: 18 }, { latitude: -33, longitude: 18 }),
    { status: 400 },
  );
});

test("OSRM provider failures return a safe user-facing error", async () => {
  const service = createOpenStreetMapRoutesService({
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  await assert.rejects(
    service.computeRoute({ latitude: -33, longitude: 18 }, { latitude: -34, longitude: 19 }),
    { status: 502, message: "OpenStreetMap routing is temporarily unavailable. Please try again shortly." },
  );
});

test("signed route quotes preserve OSRM measurements and verify", async () => {
  const service = createOpenStreetMapRoutesService({
    signingSecret: "test-signing-secret",
    fetchImpl: async () => ({ ok: true, json: async () => ({
      code: "Ok",
      routes: [{ distance: 5000, duration: 600, geometry: "abc" }],
    }) }),
  });
  const origin = { latitude: -33.9, longitude: 18.4 };
  const destination = { latitude: -33.91, longitude: 18.42 };
  const route = await service.computeRoute(origin, destination);
  const fare = { passengerTotal: 75, currency: "ZAR" };
  const token = service.signRouteQuote(origin, destination, route, { vehicleCategory: "standard", fare });
  const verified = service.verifyRouteQuote(token, origin, destination, "standard");
  assert.equal(verified.route.distanceKm, 5);
  assert.equal(verified.route.durationMinutes, 10);
  assert.equal(verified.route.encodedPolyline, "abc");
  assert.equal(verified.route.trafficAware, false);
  assert.equal(verified.fare.passengerTotal, 75);
  assert.throws(() => service.verifyRouteQuote(token + "tampered", origin, destination, "standard"), { status: 400 });
  assert.throws(() => service.verifyRouteQuote(token, origin, { latitude: -33.92, longitude: 18.43 }, "standard"), { status: 400 });
});

test("OSRM table ranks nearby drivers by road ETA", async () => {
  let request;
  const service = createOpenStreetMapRoutesService({
    baseUrl: "https://osrm.test",
    fetchImpl: async (url) => {
      request = url;
      return { ok: true, json: async () => ({
        code: "Ok",
        durations: [[480, 300]],
        distances: [[2200, 1500]],
      }) };
    },
  });
  const matrix = await service.computeRouteMatrix(
    { latitude: -33.9, longitude: 18.4 },
    [{ latitude: -33.91, longitude: 18.41 }, { latitude: -33.92, longitude: 18.42 }],
  );
  assert.match(request, /^https:\/\/osrm\.test\/table\/v1\/driving\//);
  assert.deepEqual(matrix.map((item) => item.durationSeconds), [480, 300]);
  assert.deepEqual(matrix.map((item) => item.distanceMeters), [2200, 1500]);
  assert.equal(matrix.every((item) => item.hasRoute), true);
});
