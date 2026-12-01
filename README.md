# Chaufr

Chaufr is an independent South African ride-hailing platform developed as a GitHub monorepo.

## Products

- **Passenger Android app** — account access, pickup/destination selection, upfront fares, Saver/Standard/Priority matching preferences, immediate and scheduled bookings, trip status/history, rewards, cancellation controls, trusted-contact management and support.
- **Driver Android app** — onboarding, vehicle and document submissions, online/offline availability, assigned ride offers ranked by estimated net return, pickup-inclusive cost estimates when dispatch route data is available, scheduled pickup indicators, earnings, trusted-contact management and support.
- **Owner web console** — protected operations, driver and vehicle verification, safety moderation, fare configuration, refund review, payout processing and financial oversight.
- **Shared API** — PostgreSQL-backed authentication, routing/fare calculation, dispatch, driver earnings, scheduled reminders, ratings, support tickets, identity-document review, notifications and Safety Shield. Payment adapters are present but intentionally disabled until the final gateway stage.

## Approved commercial rules

- Daily driver platform activation fee: **R30**, paid before the driver can go online or view offers.
- Standard trip platform commission: **12%**.
- Reward rides: **5% platform commission**; the driver may request the agreed **50% reward-ride earnings payout** through the in-app workflow.
- Reward tickets: one ticket per completed trip; nine tickets unlock an eligible short ride.
- Fare bands and service-tier matching rules are documented in `services/api/FARE-ENGINE.md` and the product requirements. Passenger and driver apps do not negotiate fares.

## Safety and convenience

The codebase includes trusted-contact management, SOS event recording, 12-hour live trip-sharing links, GPS-based route-deviation/unusual-stop alerts, report/block workflows, one-off scheduled rides, recurring weekday bookings, passenger pickup reminders, scheduled pickup indicators for drivers and Saver/Standard/Priority matching preferences. Driver dispatch uses OpenStreetMap OSRM road distance and ETA; it does not claim live traffic data. These features require production configuration and field testing; SOS is not an emergency-response service.

## Zero-cost mobile mapping standard

Both Android apps use **MapLibre** for in-app maps and **OpenStreetMap** data. The passenger journey map supports map-tap pickup/destination selection and South Africa address lookup through OpenStreetMap Nominatim; the driver home screen shows the last known device location. No Google Maps SDK, Google Places SDK or Google Maps API key is required. The mobile map is separate from the Chaufr fare/booking API: existing fare rules and backend quote/booking integration remain unchanged. Public OpenStreetMap community endpoints are suitable for development and low-volume testing only and have fair-use policies; production launch requires an approved tile, geocoding and routing hosting plan (self-hosting is the zero-licence-fee option, but still requires server resources). Map failure or loss of connectivity must be shown to the user rather than silently disabling journey selection.

## Mobile navigation and maps

The implementation specification is in [`docs/mobile-navigation-and-live-trip-map.md`](docs/mobile-navigation-and-live-trip-map.md). Passenger booking and driver offers have dedicated screens. MapLibre live-trip map views refresh markers from the latest trip snapshot; passenger route selection fits the camera to the selected pickup/destination and route. Progress is derived from GPS matched to route geometry, not elapsed-time simulation. Physical-device verification against the deployed staging API is still required.

## Current verification

The feature branch `feature/mobile-backend-account-fare-fixes` contains the current passenger and driver workflows, Safety Shield, scheduled ride management, trusted contacts, ratings, support tickets, driver earnings and encrypted driver verification-document workflow. The latest driver-profitability refinement carries the selected dispatch pickup distance into the assigned-offer response so the net estimate includes both pickup and passenger-trip operating costs when a dispatch route measurement is available. Older offers without route metadata are explicitly shown as trip-leg-only estimates. Payment adapter code remains in the branch but the Android payment UI and server-side payment gateway are disabled by default (`chaufrPaymentsEnabled=false` and `CHAUFR_PAYMENTS_ENABLED=false`); adding Paystack credentials alone cannot activate checkout, refunds, bank-recipient changes or payouts; signed inbound webhooks remain available for reconciliation of any previously initiated transactions. Gateway activation is reserved for the final stage and requires owner approval.

GitHub Actions builds the API and runs PostgreSQL-backed integration tests on the feature branch. The Android workflow produces passenger and driver debug APKs as a downloadable artifact. Each source change triggers the configured GitHub Actions workflows; use only artifacts from the latest successful run for the current commit. Debug APKs are review builds only, not signed release builds.

These are debug APKs for review, not production-signed release builds. The current feature work is in draft PR #1 and should not be merged until final review and deployment configuration are complete.

## Production launch gates

The code is not yet a live ride-hailing service. Render staging infrastructure is described in `render.yaml`; creating it still requires the owner to connect the Render account. Before public launch:

1. Deploy the API and managed PostgreSQL database; apply all migrations through `0030`.
2. Configure private server secrets, an approved OpenStreetMap tile/geocoding/routing service and Firebase.
3. Complete POPIA, legal, security, data-retention, backup and incident-response reviews.
4. Provision owner access securely, test both apps on physical devices, verify maps/location/push and validate all fare calculations.
5. Configure Paystack only after core-product acceptance; complete sandbox checkout, refund, transfer and reconciliation tests.
6. Confirm Paystack has approved Chaufr's registered business and live transfer capability.
7. Create signed release builds only after production API configuration, signing-key setup and final acceptance testing.

See `docs/deployment.md`, `docs/owner-deployment-and-acceptance.md`, `docs/POPIA-and-e-hailing-readiness.md`, `docs/payments-identity.md`, `docs/staging-acceptance-scenarios.md`, `docs/incident-response-runbook.md`, `docs/privacy-retention-checklist.md`, `docs/initial-backend-security-review.md` and `services/api/README.md` for operational setup. Core launch tracking is in `docs/core-completion-checklist.md`. Never commit API keys, signing keys, bank details or real identity documents.

## Optional emergency SMS configuration

Verified trusted contacts can receive emergency SMS when the API deployment has Twilio configured. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and a random `SMS_VERIFICATION_SECRET` of at least 32 characters as server-side secrets. Never put these credentials in either Android app. Phone verification codes expire after 10 minutes and allow at most five attempts; their hashes are HMAC-protected with the verification secret. Without the provider settings, SMS is skipped while SOS events and push notifications continue.

### Production push notifications

Set `FIREBASE_SERVICE_ACCOUNT_JSON` as a server-side secret containing the Firebase service-account JSON for the same Firebase project used by the passenger and driver Android builds. The `/health` response reports whether Firebase push and Twilio emergency SMS are configured; it never returns credentials. FCM delivery now reports sent, failed and invalid-token counts and deactivates unregistered device tokens.
