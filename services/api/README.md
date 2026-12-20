# Chaufr API — development guide

## Run locally

Requires Node.js 20 or newer and PostgreSQL 14 or newer for database-backed operation.

```sh
cd services/api
npm install
npm test
npm start
```

The API listens on port 3000 by default. Set database and secret values in the host environment before starting the server. `.env.example` documents development settings; Node does not automatically load that file. Open `/owner` on the API origin to use the private owner console.

## PostgreSQL setup

Create a database and a dedicated application user, then set `DATABASE_URL` in the API environment. When that variable is present, startup connects to PostgreSQL and applies pending SQL migrations in filename order before opening the HTTP port. Migrations are tracked in `schema_migrations` and protected by a PostgreSQL advisory lock.

Set `DB_SSL=true` for managed PostgreSQL services that require TLS. Certificate verification remains enabled. Do not disable certificate checks or commit database credentials. Without `DATABASE_URL`, the API runs in its existing demo/development mode without persistence.

The migration runner applies the checked-in schema migrations. Authentication, driver onboarding, activation gating and trip request/acceptance routes use PostgreSQL records.

## Endpoints

### Health check
```sh
curl http://localhost:3000/health
```

### OpenStreetMap route preview

The passenger and driver apps use MapLibre with OpenStreetMap-based services. Address search and reverse geocoding are proxied through the Chaufr API; Android clients do not call public Nominatim directly. The API calculates road distance, duration and route geometry through OSRM using OpenStreetMap road data. Route quotes are signed by the Chaufr server and booking still verifies the signed measurements before calculating the fare.

For zero-budget development, the API defaults to the public OSRM demo endpoint. It is shared infrastructure with fair-use limits and no uptime guarantee. Set `OSRM_BASE_URL` to an OSRM instance you operate or are authorised to use for production. No Google Maps key, billing account or Google Places dependency is required.

The route preview endpoint remains limited to 30 requests per source IP per minute. OSRM does not provide live traffic-aware routing; route duration is a road-network estimate. If the routing service is unavailable, the API returns a clear temporary-unavailable response instead of silently presenting a straight-line distance as a road route.

### Fare estimate
```sh
curl -X POST http://localhost:3000/v1/fare-quotes \
  -H 'content-type: application/json' \
  -d '{"distanceKm":8.5,"durationMinutes":22,"vehicleCategory":"standard"}'
```

Supported categories: `standard`, `comfort`, `xl`.

The request accepts route distance, estimated duration and vehicle category. Fare rates, fuel price, vehicle fuel consumption, operating cost, commission and minimum fare are read from server configuration. Client-supplied fare settings are ignored.

## Authentication endpoints

When PostgreSQL is configured, the API exposes:

- `POST /v1/auth/register` — creates a passenger or driver account and returns a bearer token.
- `POST /v1/auth/login` — accepts an email address or E.164 phone number and password.
- `GET /v1/auth/me` — returns the authenticated account; requires `Authorization: Bearer <token>`.
- `GET /v1/auth/sessions` — lists the account's unexpired sessions and marks the current session.
- `DELETE /v1/auth/sessions/:sessionId` — revokes another session belonging to the authenticated account; the current session cannot be revoked through this route.
- `DELETE /v1/auth/sessions` — revokes all other active sessions while keeping the current session signed in.
- `POST /v1/auth/logout` — revokes the supplied bearer session.

Passwords must be 12–128 characters. Registration requires a display name and either an email address or international-format phone number. Public registration is restricted to passenger and driver roles; owner and operations accounts cannot be self-created. Driver accounts receive a pending driver profile. Access tokens are random opaque values; only their SHA-256 hashes are stored. Sessions expire after 30 days and can be inspected and revoked by the account owner. When PostgreSQL is configured, registration/login, route previews, trusted-contact SMS, Paystack webhooks and public geocoding use shared PostgreSQL-backed rate-limit buckets across API instances. Isolated development/test servers use a bounded in-process fallback. Migrations 0033–0034 create and restrict the shared rate-limit table; staging must verify both migrations and live role grants.

These endpoints are connected to the passenger and driver Android account cards. Production identity hardening still requires email/phone ownership verification, password reset/recovery, stronger distributed rate limiting and secure owner account recovery. The first owner can be provisioned through the guarded one-time script documented in `OWNER_BOOTSTRAP.md`; public registration never grants owner privileges. The mobile apps require the deployed API URL before account and trip features can operate.

## Driver onboarding and availability

Authenticated driver accounts can submit a vehicle and licence number through `POST /v1/driver/vehicles`. Vehicle registration and licence identifiers are encrypted with AES-256-GCM before they are stored. This endpoint requires `VEHICLE_DATA_ENCRYPTION_KEY`, a private base64-encoded 32-byte key; generate one with `openssl rand -base64 32` and provide it through the deployment secret manager. Never commit the production key.

Drivers can view their non-sensitive profile through `GET /v1/driver/profile` and update availability through `PUT /v1/driver/presence`. Going online is blocked until the driver profile is verified and at least one vehicle is approved. Owner-only driver verification and vehicle approval are available in the private owner console. Encrypted identity, driver-licence, vehicle and bank-confirmation document uploads are implemented with manual owner review. This is not automated Home Affairs or licence-authority verification; document authenticity checks and external verification integrations remain outstanding. The driver Android app includes vehicle/licence submission, document upload and payout-bank onboarding screens.

## Fare schedule and trip acceptance

The central fare engine supports the owner's initial duration bands, traffic adjustments, vehicle multipliers and route-cost floor. Ordinary trips have no percentage commission; the R30 daily activation fee is the standard platform charge. Reward rides use their separate 5% platform commission and 50% driver-request payout rule. See `FARE-ENGINE.md` for the complete schedule and calculations. Client fare and traffic overrides are ignored.

Authenticated passengers can create a trip request with `POST /v1/trips`. The server calculates and stores the fare snapshot and a five-minute request expiry. Authenticated drivers can query `GET /v1/driver/trips/available` and accept through `POST /v1/driver/trips/:tripId/accept`. Acceptance is transactional, records the assigned driver/vehicle and locks the stored fare. Later fare-rule changes do not recalculate an accepted trip.

Drivers can view completed-trip totals and recent history through authenticated `GET /v1/driver/earnings`. It returns today's and lifetime trip counts/earnings plus the latest 20 completed trips. Earnings shown in the test build are indicative until the payment gateway and settlement workflows are enabled.

## Daily driver activation

A driver must have a successful R30 ZAR activation payment recorded for the current South African operating date before going online or accessing trip requests. The activation is unique per driver and date, and a paid activation is marked non-refundable. Driver-facing responses expose only that driver's activation status and trip earnings, not company revenue totals.

`GET /v1/driver/activation` returns the driver's activation status. The internal `POST /v1/payments/checkout` creates a hosted Paystack checkout for the daily fee when the payment adapter is configured. The driver is activated only after the signed Paystack webhook and server-side transaction verification succeed. No client-controlled payment confirmation endpoint exists. Android payment UI is disabled by default (`chaufrPaymentsEnabled=false`); staging builds may enable it using the dedicated GitHub Actions repository variable after the API staging host and Paystack test secrets are configured. For local end-to-end testing only, set `NODE_ENV=development` and `CHAUFR_TEST_BYPASS_ACTIVATION=true`; this bypass is rejected outside development and must never be enabled in production.

## Current limitations

- Production hosting, managed PostgreSQL provisioning, production secrets and public API URL still need to be configured.
- OpenStreetMap OSRM road distance and ETA estimation is integrated server-side. Production deployments should configure an OSRM service and `FARE_QUOTE_SIGNING_SECRET`.
- Driver dispatch offers eligible drivers sequentially with an offer timeout and redispatch after decline/expiry. Driver location is updated by an Android foreground location service; passenger trip status polls for fresh driver coordinates. Real-device testing is still required.
- FCM device registration and notification delivery are implemented, but require matching Firebase Android configuration values in CI and `FIREBASE_SERVICE_ACCOUNT_JSON` on the API host.
- Paystack South Africa hosted checkout, signed webhooks, refunds and transfers are implemented in the adapter and remain disabled by default. Sandbox testing is planned after staging deployment. Never place `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` or payout encryption keys in GitHub code, Android builds, or chat; use the host's secret environment settings.
- Safety Shield trip-linked reporting/blocking, SOS event recording, trusted-contact storage, 12-hour live trip-sharing links and GPS-based route-deviation/unusual-stop alerts are implemented. FCM alerts reach the other participant and trusted contacts who have Chaufr accounts. SMS/voice delivery, contact ownership verification, emergency-service integration and field validation remain outstanding; SOS is not an emergency response service.
- Scheduled one-off rides and weekday recurring commute rules are stored and materialized into dispatchable ride requests by the API's minute worker. Recurring bookings are generated on a rolling 30-day horizon, in Africa/Johannesburg time, with a maximum 180-day rule duration. Reward-ticket redemption is intentionally disabled for future bookings until ticket reservation/refund handling is added.
- Saver, Standard and Priority choices are available in passenger booking. They change FairMatch weights only; they do not alter approved fare bands, platform commission or driver earnings.
- Passenger cancellation and support workflows are implemented. Encrypted driver identity-document uploads and manual owner review are implemented. Refund and payout flows are implemented in the provider adapter but have not been sandbox-verified; payout reconciliation, transfer OTP/approval handling and production payment controls remain launch tasks. POPIA review and document-retention controls are required before real identity documents are collected.
- Driver identity verification supports encrypted ID/passport and driver-licence document uploads with owner review. Automated document authenticity checks, passenger/driver ratings and customer support workflows remain outstanding. POPIA/legal review and retention controls are required before collecting real identity documents.
- Android debug builds need the deployed `chaufrApiBaseUrl`; passenger map selection uses OpenStreetMap address lookup and needs no Google API key.
- Values in `.env.example` are development placeholders, not approved commercial fares.

See `../../docs/deployment.md` and `../../docs/payments-identity.md` before deploying.


## Scheduled rides and recurring commutes

Authenticated passengers can use:

- `POST /v1/passenger/scheduled-rides` — book a pickup at least 30 minutes and up to 90 days ahead. The route quote is verified at booking and the fare snapshot is retained.
- `POST /v1/passenger/recurring-rides` — create a weekday rule (Monday=1 through Sunday=7), local pickup time and date range up to 180 days.
- `GET /v1/passenger/scheduled-rides` — list one-off bookings and recurring rules.
- `DELETE /v1/passenger/scheduled-rides/:id` and `DELETE /v1/passenger/recurring-rides/:id` — cancel future bookings/rules.

The API host materializes recurring occurrences over a rolling 30-day horizon and checks due bookings every minute. Passengers receive a one-time push reminder around 30 minutes before pickup when FCM is configured. At pickup time the worker creates a normal trip and invokes the existing FairMatch dispatch flow; drivers see the scheduled pickup time on the offer and current-trip cards. A scheduled trip still depends on an eligible, online, activated driver being available. Recurring fares use the verified route/fare snapshot captured when the rule is created. Reward-ticket redemption is not enabled for scheduled or recurring rides until reservation, cancellation and refund semantics are implemented.

Saver, Standard and Priority are matching preferences, not different fare products: Saver gives more weight to driver net and pickup burden, Standard uses normal FairMatch weights, and Priority gives more weight to passenger wait time. All three preserve the current fare schedule and commission rules.

## Safety Shield additions

- `POST /v1/passenger/trusted-contacts` and `POST /v1/driver/trusted-contacts` — save a trusted contact using an E.164 phone number. Matching GET/DELETE endpoints list and remove contacts.
- `POST /v1/safety/trips/:tripId/sos` — records an SOS event, alerts the other trip participant through FCM where available, and sends an FCM alert to trusted contacts who have a Chaufr account.
- `POST /v1/safety/trips/:tripId/share` — creates a random, hashed, 12-hour sharing token. The public `GET /v1/shared-trips/:token` endpoint returns a limited trip status and recent driver location.
- Driver GPS updates during an active trip are checked against the saved route. More than 800 metres from the route can trigger a route-deviation alert. Three or more recent samples showing less than 40 metres of movement across at least three minutes can trigger an unusual-stop alert, with a ten-minute alert cooldown.

SMS/voice messages to contacts, contact ownership verification, an emergency dispatch centre, and real-world accuracy/safety validation are not connected. Trusted contacts without Chaufr accounts do not receive FCM notifications. Users in immediate danger must contact local emergency services. Location alerts are heuristic and may produce false positives or miss events; they must not be relied on as the sole safety measure.

## Owner operations and reward-ride payouts

The private owner console at `/owner` provides platform overview metrics, central fare controls, driver verification and vehicle approval actions. Reward commission requests can be approved/rejected in the existing review workflow. The new Paystack service initiates bank transfers for approved reward payouts and standard completed paid trips; only a signed `transfer.success` webhook marks the transfer as paid.

- `GET /v1/owner/reward-commission-requests` — list payout requests for owner review.
- `PATCH /v1/owner/reward-commission-requests/:requestId` with `{"status":"approved"}` or `{"status":"rejected"}` — review the request. Direct manual `paid` status changes are blocked.
- `POST /v1/owner/reward-commission-requests/:requestId/pay` — initiate the approved 50% reward-ride bank transfer.
- `POST /v1/owner/driver-earnings/:tripId/pay` — initiate payout of standard completed paid-trip earnings.

The 50% reward-ride payout remains a platform liability until Paystack confirms the transfer. Provider settlement reconciliation and transfer OTP/approval handling remain launch tasks.

## Firebase push notifications

The API can deliver Firebase Cloud Messaging (FCM) HTTP v1 notifications to registered Android passenger and driver devices. Configure `FIREBASE_SERVICE_ACCOUNT_JSON` in the API host's secret manager with the full JSON contents of a Firebase service-account key. The service account must belong to the Firebase project used by both Android apps and have permission to send Firebase Cloud Messaging messages. Never commit this JSON, paste it into the Android app, or expose it in logs.

Both Android apps accept these Gradle properties at build time:

- `firebaseApiKey`
- `firebaseAppId`
- `firebaseProjectId`
- `firebaseSenderId`

Use the matching Android app's Firebase project configuration values. Supply them as protected CI secrets or local Gradle properties; do not commit credentials or private keys. If these values are absent, the apps continue to build, but FCM registration is skipped and push delivery is unavailable.

After a user signs in, the app requests an FCM token and registers it through authenticated `POST /v1/push-devices`. Tokens can be disabled through authenticated `DELETE /v1/push-devices`. The API sends driver-offer alerts and passenger acceptance, trip-start and trip-completion updates. Push delivery failures do not roll back trip state changes. Invalid/unregistered tokens are deactivated.

Android 13 and later require notification permission. The passenger app requests it after sign-in; the driver app requests it as part of going online. Device-level notification settings can still suppress alerts. Test on physical devices with Firebase configured before enabling production dispatch.


## Payment ledger foundation

Migration `0012_payment_ledger.sql` adds provider-neutral ZAR payment intents, provider-event idempotency and an append-only financial ledger. Amounts are stored in integer cents. The service supports two inbound purposes: passenger trip payments and the daily driver activation fee. A verified activation payment is linked to the owning driver and marks that day's activation as paid; a verified passenger payment marks the matching passenger trip as paid.

`src/payment-service.mjs` preserves the provider-neutral ledger primitives. `src/financial-identity-service.mjs` adds the Paystack adapter: server-side hosted checkout initialization, raw-body signature verification (timestamped webhook signing secret and legacy signature), transaction verification, idempotent event handling, refunds and bank transfers. No public payment-confirmation route is exposed, and no card data is stored.

The Paystack adapter is implemented but remains inactive until merchant credentials, webhook signing secret, payout capability and production hosting are configured. Do not mark reward-ride commission requests as paid until the signed transfer-success webhook is received.


## Safety Shield

Authenticated passengers and drivers can report or block the other participant on a trip through the Android trip screen. Reports are linked to the trip and include a controlled reason code plus optional notes (maximum 500 characters). Blocks are stored as directional user pairs and dispatch excludes blocked pairs in either direction. The private owner console exposes the moderation queue and an audited workflow: `open → reviewing → resolved` or `dismissed`.

- `POST /v1/safety/report` — report the other participant on one of the caller's trips.
- `POST /v1/safety/block` — block the other participant on one of the caller's trips.
- `GET /v1/owner/safety-reports` — owner-only moderation queue.
- `PATCH /v1/owner/safety-reports/:reportId` — owner-only status transition.

Report/block controls and SOS event recording are available in the app. SOS sends FCM alerts to the other trip participant and trusted contacts who have Chaufr accounts; it does not call emergency services. Trusted-contact management, expiring live-trip sharing and GPS-based route-deviation/unusual-stop alerts are implemented, but need production FCM configuration and real-world field validation. Do not market Chaufr SOS as an emergency response service.
