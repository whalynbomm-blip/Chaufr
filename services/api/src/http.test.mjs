import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "./http.mjs";

const config = {
  version: "http-test-1", currency: "ZAR", baseFare: 10, perKmRate: 5,
  perMinuteRate: 1, operatingCostPerKm: 2, platformCommissionRate: 0.1,
  minimumFare: 20, fuelPricePerLitre: 25, vehicleCategories: ["standard"],
  vehicleFuelConsumptionLitresPer100Km: { standard: 8 },
};

async function withServer(run, options = {}) {
  const server = createAppServer({ fareConfig: config, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("health endpoint reports service status", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "degraded");
  });
});

test("health endpoint reports database-connected status when configured", async () => {
  const database = {
    query: async () => ({ rows: [], rowCount: 1 }),
    connect: async () => ({ query: async () => ({ rows: [], rowCount: 1 }), release() {} }),
  };
  await withServer(async (base) => {
    const response = await fetch(`${base}/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, "ok");
    assert.equal(body.dependencies.database, "connected");
  }, { database });
});

test("fare quote ignores client attempts to override fuel assumptions", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/fare-quotes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        distanceKm: 10, durationMinutes: 20, vehicleCategory: "standard",
        fuelPricePerLitre: 0, fuelConsumptionLitresPer100Km: 0,
        platformCommissionRate: 0,
      }),
    });
    assert.equal(response.status, 200);
    const quote = await response.json();
    assert.equal(quote.breakdown.fuelCost, 20);
    assert.equal(quote.passengerTotal, 132);
    assert.equal(quote.fareRuleVersion, "http-test-1");
  });
});

test("fare quote rejects invalid route measurements", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/fare-quotes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ distanceKm: -2, durationMinutes: 10, vehicleCategory: "standard" }),
    });
    assert.equal(response.status, 400);
  });
});

test("fare quote endpoint rate limits unauthenticated requests", async () => {
  await withServer(async (base) => {
    const payload = { distanceKm: 2, durationMinutes: 5, vehicleCategory: "standard" };
    for (let i = 0; i < 30; i += 1) {
      const response = await fetch(base + "/v1/fare-quotes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 200, `request ${i + 1} should be allowed`);
    }
    const limited = await fetch(base + "/v1/fare-quotes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /too many route requests/i);
  });
});

test("trusted proxy rate limits route requests per forwarded client IP", async () => {
  await withServer(async (base) => {
    const payload = { distanceKm: 2, durationMinutes: 5, vehicleCategory: "standard" };
    const quote = async (ip) => fetch(base + "/v1/fare-quotes", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(payload),
    });
    for (let i = 0; i < 30; i += 1) {
      assert.equal((await quote("203.0.113.10")).status, 200, "first client request should be allowed");
      assert.equal((await quote("203.0.113.11")).status, 200, "second client request should be allowed");
    }
    assert.equal((await quote("203.0.113.10")).status, 429, "first client should reach its own limit");
    assert.equal((await quote("203.0.113.11")).status, 429, "second client should reach its own limit");
  }, { trustProxy: true });
});

test("unknown routes return 404", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/not-a-route`);
    assert.equal(response.status, 404);
  });
});

test("owner console is served from the API origin", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/owner`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    const page = await response.text();
    assert.match(page, /Chaufr Owner Console/);
    assert.match(page, /Owner sign in/);
    const dashboardStart = page.indexOf('<section id="dashboard" class="hidden">');
    const supportInbox = page.indexOf("Passenger & driver support inbox");
    const dashboardEnd = page.indexOf("</section>", dashboardStart);
    assert.notEqual(dashboardStart, -1, "dashboard must start hidden until owner sign-in");
    assert.notEqual(supportInbox, -1, "owner support inbox must be present");
    assert.ok(supportInbox > dashboardStart && supportInbox < dashboardEnd,
      "owner support inbox must remain inside the hidden, owner-authenticated dashboard");
  });
});


test("route preview returns a server-calculated fare and signed route token", async () => {
  const routesService = {
    computeRoute: async () => ({
      distanceKm: 4.25,
      durationMinutes: 12,
      encodedPolyline: "encoded",
      trafficAware: true,
    }),
    signRouteQuote: (origin, destination, route, quote) => {
      assert.equal(route.distanceKm, 4.25);
      assert.equal(quote.vehicleCategory, "standard");
      assert.equal(quote.fare.passengerTotal, 66.28);
      return "signed-route-token";
    },
    verifyRouteQuote: () => { throw new Error("not used in route preview test"); },
  };
  await withServer(async (base) => {
    const response = await fetch(base + "/v1/routes/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        origin: { latitude: -33.9, longitude: 18.4 },
        destination: { latitude: -33.91, longitude: 18.42 },
        vehicleCategory: "standard",
      }),
    });
    assert.equal(response.status, 200);
    const quote = await response.json();
    assert.equal(quote.distanceKm, 4.25);
    assert.equal(quote.durationMinutes, 12);
    assert.equal(quote.passengerTotal, 66.28);
    assert.equal(quote.quoteToken, "signed-route-token");
  }, { routesService });
});


test("route preview rate limit rejects requests after the configured burst", async () => {
  const routesService = {
    computeRoute: async () => ({
      distanceKm: 2,
      durationMinutes: 5,
      encodedPolyline: "encoded",
      trafficAware: false,
    }),
    signRouteQuote: () => "token",
    verifyRouteQuote: () => false,
  };
  await withServer(async (base) => {
    const payload = {
      origin: { latitude: -33.9, longitude: 18.4 },
      destination: { latitude: -33.91, longitude: 18.42 },
      vehicleCategory: "standard",
    };
    for (let i = 0; i < 30; i += 1) {
      const response = await fetch(base + "/v1/routes/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 200, `request ${i + 1} should be allowed`);
    }
    const limited = await fetch(base + "/v1/routes/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /too many route requests/i);
  }, { routesService });
});


test("geocoding proxy validates input and returns normalized search results", async () => {
  const geocodingFetch = async (url, options) => {
    assert.equal(new URL(url).hostname, "nominatim.openstreetmap.org");
    assert.equal(options.redirect, "error");
    return new Response(JSON.stringify([{ display_name: "Cape Town", lat: "-33.9", lon: "18.4" }]), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  await withServer(async (base) => {
    const response = await fetch(base + "/v1/geocoding/search", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "Cape Town" }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.results[0].label, "Cape Town");
    assert.equal(body.results[0].latitude, -33.9);
  }, { geocodingFetch });
});

test("geocoding proxy limits repeated lookups from one client before consuming the shared provider quota", async () => {
  let upstreamCalls = 0;
  const geocodingFetch = async () => {
    upstreamCalls += 1;
    return new Response(JSON.stringify([{ display_name: "Cape Town", lat: "-33.9", lon: "18.4" }]), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  await withServer(async (base) => {
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await fetch(base + "/v1/geocoding/search", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "Cape Town" }),
      });
    }
    assert.equal(last.status, 429);
    assert.match((await last.json()).error, /too many address lookups/i);
    assert.equal(upstreamCalls, 1, "client floods must not reach the upstream geocoder");
  }, { geocodingFetch });
});

test("geocoding proxy rejects invalid coordinates and oversized search terms", async () => {
  await withServer(async (base) => {
    const reverse = await fetch(base + "/v1/geocoding/reverse", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ latitude: null, longitude: 18.4 }),
    });
    assert.equal(reverse.status, 400);
    const search = await fetch(base + "/v1/geocoding/search", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "x".repeat(201) }),
    });
    assert.equal(search.status, 400);
  });
});


test("Paystack webhook rate limit rejects floods before webhook processing", async () => {
  let processed = 0;
  const paystackService = {
    handleWebhook: async () => { processed += 1; return { received: true }; },
  };
  await withServer(async (base) => {
    for (let i = 0; i < 300; i += 1) {
      const response = await fetch(base + "/v1/webhooks/paystack", { method: "POST", body: "{}" });
      assert.equal(response.status, 200, `webhook request ${i + 1} should be allowed`);
    }
    const limited = await fetch(base + "/v1/webhooks/paystack", { method: "POST", body: "{}" });
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /webhook rate limit/i);
    assert.equal(processed, 300, "limited webhook must not reach signature verification or processing");
  }, { paystackServiceOverride: paystackService });
});
