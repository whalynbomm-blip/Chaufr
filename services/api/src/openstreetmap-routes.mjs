import { createHmac, timingSafeEqual } from "node:crypto";

const invalid = (message) => Object.assign(new Error(message), { status: 400 });

function validPoint(point, label) {
  const coordinate = (value) => {
    // Accept numeric JSON values and non-empty numeric strings, but do not
    // coerce null, booleans or blank strings into the valid coordinate zero.
    if (typeof value !== "number" && !(typeof value === "string" && value.trim() !== "")) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const latitude = coordinate(point?.latitude);
  const longitude = coordinate(point?.longitude);
  if (latitude === null || latitude < -90 || latitude > 90 ||
      longitude === null || longitude < -180 || longitude > 180) {
    throw invalid(label + " coordinates are invalid");
  }
  return { latitude, longitude };
}

export function createOpenStreetMapRoutesService({
  baseUrl = process.env.OSRM_BASE_URL || "https://router.project-osrm.org",
  signingSecret = process.env.FARE_QUOTE_SIGNING_SECRET,
  fetchImpl = globalThis.fetch,
} = {}) {
  const root = String(baseUrl).replace(/\/+$/, "");
  const requestJson = async (url, label) => {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { "User-Agent": "Chaufr/1.0 (OpenStreetMap routing)" },
        // Bound calls to the public routing provider so dispatch and fare
        // requests cannot hang indefinitely when the upstream is degraded.
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw Object.assign(new Error("OpenStreetMap routing is temporarily unavailable. Please try again shortly."), { status: 502 });
    }
    if (!response.ok) throw Object.assign(new Error("OpenStreetMap routing is temporarily unavailable. Please try again shortly."), { status: response.status >= 500 ? 502 : 400 });
    let payload;
    try { payload = await response.json(); } catch {
      throw Object.assign(new Error(label + " returned an invalid response"), { status: 502 });
    }
    if (payload.code !== "Ok") throw Object.assign(new Error("No drivable route was found for these locations"), { status: 422 });
    return payload;
  };

  const signRouteQuote = (originInput, destinationInput, route, quote) => {
    if (!signingSecret) throw Object.assign(new Error("Fare quote signing is not configured on the Chaufr server"), { status: 503 });
    const payload = {
      origin: validPoint(originInput, "Pickup"),
      destination: validPoint(destinationInput, "Destination"),
      distanceKm: route.distanceKm,
      durationMinutes: route.durationMinutes,
      encodedPolyline: route.encodedPolyline ?? null,
      trafficAware: false,
      routeProvider: "openstreetmap_osrm",
      vehicleCategory: quote.vehicleCategory,
      fare: quote.fare,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = createHmac("sha256", signingSecret).update(encoded).digest("base64url");
    return encoded + "." + signature;
  };

  const verifyRouteQuote = (token, originInput, destinationInput, vehicleCategory) => {
    if (!signingSecret) throw Object.assign(new Error("Fare quote signing is not configured on the Chaufr server"), { status: 503 });
    if (typeof token !== "string" || token.length > 4096) throw invalid("A valid route quote is required");
    const [encoded, suppliedSignature, extra] = token.split(".");
    if (!encoded || !suppliedSignature || extra) throw invalid("Route quote is invalid");
    const expected = createHmac("sha256", signingSecret).update(encoded).digest();
    let actual;
    try { actual = Buffer.from(suppliedSignature, "base64url"); } catch { throw invalid("Route quote is invalid"); }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalid("Route quote is invalid");
    let payload;
    try { payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); } catch { throw invalid("Route quote is invalid"); }
    const origin = validPoint(originInput, "Pickup");
    const destination = validPoint(destinationInput, "Destination");
    if (payload.expiresAt <= Date.now()) throw Object.assign(new Error("Route quote has expired. Please calculate the fare again."), { status: 409 });
    if (payload.origin.latitude !== origin.latitude || payload.origin.longitude !== origin.longitude ||
        payload.destination.latitude !== destination.latitude || payload.destination.longitude !== destination.longitude ||
        payload.vehicleCategory !== vehicleCategory || !payload.fare || typeof payload.fare.passengerTotal !== "number") {
      throw invalid("Route quote does not match the selected pickup and destination");
    }
    return {
      route: {
        distanceKm: payload.distanceKm,
        durationMinutes: payload.durationMinutes,
        encodedPolyline: payload.encodedPolyline ?? null,
        trafficAware: false,
        routeProvider: payload.routeProvider || "openstreetmap_osrm",
      },
      fare: payload.fare,
    };
  };

  return {
    signRouteQuote,
    verifyRouteQuote,
    async computeRouteMatrix(originInput, destinationsInput) {
      const origin = validPoint(originInput, "Pickup");
      if (!Array.isArray(destinationsInput) || destinationsInput.length === 0) return [];
      const destinations = destinationsInput.slice(0, 10).map((point) => validPoint(point, "Driver"));
      const coordinates = [origin, ...destinations].map((point) => point.longitude + "," + point.latitude).join(";");
      const destinationIndexes = destinations.map((_, index) => index + 1).join(";");
      const url = root + "/table/v1/driving/" + coordinates +
        "?sources=0&destinations=" + destinationIndexes + "&annotations=duration,distance";
      const payload = await requestJson(url, "OpenStreetMap routing");
      const durations = payload.durations?.[0] ?? [];
      const distances = payload.distances?.[0] ?? [];
      return destinations.map((_, index) => {
        const seconds = Number(durations[index]);
        const meters = Number(distances[index]);
        return {
          destinationIndex: index,
          durationSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
          distanceMeters: Number.isFinite(meters) && meters > 0 ? meters : null,
          hasRoute: Number.isFinite(seconds) && seconds > 0 && Number.isFinite(meters) && meters > 0,
        };
      });
    },
    async computeRoute(originInput, destinationInput) {
      const origin = validPoint(originInput, "Pickup");
      const destination = validPoint(destinationInput, "Destination");
      if (origin.latitude === destination.latitude && origin.longitude === destination.longitude) {
        throw invalid("Pickup and destination must be different");
      }
      const coordinates = origin.longitude + "," + origin.latitude + ";" + destination.longitude + "," + destination.latitude;
      const url = root + "/route/v1/driving/" + coordinates + "?overview=full&geometries=polyline&steps=false";
      const payload = await requestJson(url, "OpenStreetMap routing");
      const route = payload.routes?.[0];
      const distanceMeters = Number(route?.distance);
      const durationSeconds = Number(route?.duration);
      if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 ||
          !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        throw Object.assign(new Error("OpenStreetMap routing returned no usable route"), { status: 502 });
      }
      return {
        distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
        durationMinutes: Math.max(1, Math.ceil(durationSeconds / 60)),
        encodedPolyline: route.geometry ?? null,
        trafficAware: false,
        routeProvider: "openstreetmap_osrm",
      };
    },
  };
}
