# Chaufr Passenger Android app

## Passenger journeys and rewards

Passengers earn one reward ticket after each completed trip. Nine available tickets can be redeemed for a free passenger fare on a route lasting 5–20 minutes. Redemption is checked and reserved by the API. Unaccepted reward bookings release reserved tickets after the request expires. The Rewards section displays the ticket balance and recent ledger entries.

The app includes dedicated Home, Booking, My Trips, Rewards, Safety and More destinations. Booking supports pickup/destination selection, server-calculated fare preview and breakdown, vehicle category, Saver/Standard/Priority selection, reward eligibility and booking confirmation. My Trips includes active-trip status, scheduled and recurring rides, trip history and cancellation where permitted.

The active-trip map uses only the route and driver-location values returned by the authenticated API. A driver marker is shown only when a recent authorized location update exists. If route, GPS, network or map tiles are unavailable, the app must show the relevant unavailable/stale state rather than inventing a position or ETA.

## MapLibre and OpenStreetMap

The passenger app uses **MapLibre Native** to render map tiles from the OpenStreetMap ecosystem. Pickup and destination search uses OpenStreetMap Nominatim; road-route distance, duration and encoded geometry are supplied by the Chaufr API through OSRM.

- No Google Maps SDK, Google Places SDK, Google Maps API key or Google billing account is required.
- The route quote is signed by the server. Trip submission sends the short-lived quote so the server verifies the selected coordinates and route measurements before creating the trip.
- Public Nominatim and OSRM endpoints have fair-use limits and no uptime guarantee. They are for development and low-volume testing; production requires an approved service plan or self-hosted infrastructure.
- If the map or address service is unavailable, the app should clearly explain the issue and retain the pickup/destination details where possible.

Build both Android apps from the repository root:

```bash
gradle :apps:passenger-android:assembleDebug :apps:driver-android:assembleDebug
```

For GitHub Actions APK builds, configure the repository Actions secret `CHAUFR_API_BASE_URL` with the public HTTPS URL of the deployed Chaufr API. Firebase Android configuration values may be supplied through the existing Firebase build secrets. Do not put server credentials or private keys in the app or repository.

## Integration and release boundary

The passenger app is connected to the shared booking, fare quote, trip status, history, scheduling, rewards and safety API contracts. Live use still requires a deployed staging API/PostgreSQL database, configured provider credentials where needed, and real-device acceptance of location permissions, background tracking, map loading and passenger/driver trip flows.

Payment processing remains disabled. Debug APKs are review builds, not production-signed releases.
