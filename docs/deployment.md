# Chaufr deployment preparation

## Current position

The API is container-ready (`services/api/Dockerfile`) and exposes `GET /health` for a hosting platform health check. The staging API was previously deployed at `https://chaufr.onrender.com`, but its current health, environment and live database state have not been re-verified in this audit. No production secrets or credentials are stored in GitHub. The owner console is served by the API at `/owner` and uses same-origin authenticated API requests.

## Hosting requirements

Selected zero-budget staging provider: Render Free for the API plus Supabase Free for PostgreSQL. The root-level render.yaml provisions only the API; set DATABASE_URL privately in Render to the Supabase Session pooler URI and keep DB_SSL=true. Follow docs/zero-budget-staging.md. Render Free may sleep; Supabase Free has limited storage/compute, may pause after inactivity and has no automatic backups. Synthetic test data only. Do not use free tiers for real users or production. Paid, backed-up infrastructure is required before launch.

Render supports:
- Docker deployments from the GitHub repository;
- Node.js 22 / the included Dockerfile;
- HTTPS public service URL;
- environment variables and secret storage;
- health checks against `/health`;
- an external PostgreSQL database through the private DATABASE_URL environment variable.

## Deployment settings

- Staging database: Supabase Free PostgreSQL using Session pooler (not transaction pooler; migrations require session advisory locks)
- Staging database TLS: DB_SSL=true
- Do not create a Render-managed database for the R0 staging blueprint.


- Repository: `whalynbomm-blip/Chaufr`
- Dockerfile: `services/api/Dockerfile`
- Docker build context: `services/api`
- Health check path: `/health`
- Port: `3000` (the service reads `PORT`)
- Start command: provided by the Dockerfile

## Required environment variables

Set secrets and fare configuration only in the hosting provider's private environment settings. Never commit credentials or production values.

| Variable | Purpose |
|---|---|
| `PORT` | Port supplied by the host (usually injected automatically) |
| `CHAUFR_PAYMENTS_ENABLED` | Must remain `false` or unset during core development; set to `true` only after owner approval and successful payment sandbox acceptance |
| `DATABASE_URL` | Managed PostgreSQL connection string |
| `DB_SSL` | Set `true` when the database provider requires TLS |
| `VEHICLE_DATA_ENCRYPTION_KEY` | Private base64-encoded 32-byte key for encrypted driver vehicle/licence data |
| `FARE_QUOTE_SIGNING_SECRET` | Private random signing key for server-issued route quotes |
| `OSRM_BASE_URL` | OpenStreetMap OSRM routing endpoint; public demo endpoint is development-only |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional until push is enabled; full Firebase service-account JSON used by the API to send FCM notifications |
| `DOCUMENT_ENCRYPTION_KEY` | Separate base64 32-byte key for encrypted identity and vehicle documents |
| `PAYOUT_DATA_ENCRYPTION_KEY` | Separate base64 32-byte key for encrypted driver payout account numbers; required when payments are enabled |
| `FARE_RULE_VERSION` | Identifier for the active fare rules |
| `FARE_CURRENCY` | Currency code; use `ZAR` for South Africa |
| `FARE_BASE`, `FARE_PER_KM`, `FARE_PER_MINUTE` | Fare calculation inputs |
| `FARE_OPERATING_PER_KM` | Operating-cost allowance per kilometre |
| `FARE_COMMISSION_RATE` | Ordinary-trip percentage commission; must be `0` because the R30 daily activation fee is the standard platform charge |
| `DAILY_ACTIVATION_FEE` | Driver daily activation fee in ZAR (default 30) |
| `FARE_MINIMUM` | Minimum passenger fare |
| `FARE_FUEL_PRICE_PER_LITRE` | Configured fuel price per litre |
| `FARE_FUEL_STANDARD_L100KM`, `FARE_FUEL_COMFORT_L100KM`, `FARE_FUEL_XL_L100KM` | Fuel consumption assumptions by vehicle category |

Generate private keys with `openssl rand -base64 32`. The Android Firebase configuration values are separate CI secrets: `FIREBASE_API_KEY`, `FIREBASE_APP_ID`, `FIREBASE_PROJECT_ID`, and `FIREBASE_SENDER_ID`. Android builds also need `chaufrApiBaseUrl` as a protected Gradle property. The current MapLibre/OpenStreetMap implementation does not require a Google Maps key. The API-side `CHAUFR_PAYMENTS_ENABLED` environment variable and Android `chaufrPaymentsEnabled` Gradle property both default to `false`; leave both false throughout core development and enable them only together in the final payment-gateway stage after owner approval. Merely adding Paystack credentials does not activate the API. The current MapLibre/OpenStreetMap implementation does not use Google Maps keys.

Do not use sample values as live commercial pricing without approval and validation.

## Deferred payment gateway setup — final stage

Do not configure these values during the core build. They are intentionally reserved for the final payment integration stage after both apps, the backend, the owner console and safety workflows have passed acceptance testing:

- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_WEBHOOK_SECRET`
- `PAYSTACK_CALLBACK_URL`
- `PAYOUT_DATA_ENCRYPTION_KEY`

For local pre-payment end-to-end testing only, the daily activation requirement can be bypassed by setting both `NODE_ENV=development` and `CHAUFR_TEST_BYPASS_ACTIVATION=true`. The API rejects this bypass outside development. Never set it in production. The production rule remains R30 daily activation before a driver can go online or view offers.

## Before public launch

1. For R0 staging, create the free Supabase project and Render Blueprint as described in docs/zero-budget-staging.md. For production, select and authorize paid hosting and database resources.
2. Configure production fare rules and verify the health endpoint.
3. Connect PostgreSQL and reconcile the live `schema_migrations` ledger with all checked-in migrations through `0039`. API startup now fails closed when migrations are pending and never applies them automatically. Run the separate `npm run migrate` command from `services/api` only after completing the migration preflight. Before applying `0028`, run the active-trip duplicate preflight in `services/api/migrations/README.md`; resolve any returned records through an authorised operational review before creating the unique index. Before applying `0036`–`0039`, complete the read-only Supabase role/schema/global-default-ACL/extension preflight in `docs/STAGING_DATABASE_MIGRATION_PREFLIGHT.md`, confirm a restorable backup, and obtain an explicit go decision. The migration command requires `CHAUFR_MIGRATION_PREFLIGHT_APPROVED=true`; migration `0037` additionally requires `CHAUFR_ACK_GLOBAL_DEFAULT_ACL_CHANGE=true` after its global impact has been reviewed. Verify the live `schema_migrations` ledger and RLS/role grants after an approved migration.
4. Provision the owner account securely through a trusted database operator; public registration must never grant owner privileges.
5. Review the owner pricing console at `/owner`, approve all fare bands and verify audit events before allowing public trip requests.
6. Connect a routing provider and calculate routes on trusted server-side infrastructure.
7. Configure monitoring, backups, privacy controls and incident response.
8. Complete security and South African legal/compliance review.

Dispatch, driver foreground location updates, passenger trip tracking and FCM notification plumbing are implemented in the codebase, but require production configuration and real-device verification. Passenger and driver Android screens include core trip, support, trusted-contact and document-verification workflows. The Paystack adapter code is present from earlier development, but payment gateway configuration, checkout activation, refunds and bank payouts are intentionally deferred until the core apps, backend, owner console and safety workflows are complete. Do not configure Paystack secrets during this build phase. The development-only driver activation bypass is permitted only with `NODE_ENV=development` and `CHAUFR_TEST_BYPASS_ACTIVATION=true`; never enable it in production. Trip ratings and support tickets are implemented in the core product. Account recovery and email/phone ownership verification remain outstanding. Shared PostgreSQL-backed rate limiting and the subsequent RLS/privilege hardening are implemented in migrations `0033`–`0039`; they have passed disposable PostgreSQL CI coverage but still require live staging verification. Migrations `0036`–`0039` must pass the Supabase preflight before application. Production safety/contact verification remains outstanding. Payment transfer reconciliation is deferred with the payment gateway. The Android CI workflow currently produces debug APKs only; a signed release build requires a protected signing key and final release configuration.

See [payments, payouts, refunds and identity verification](payments-identity.md) for the Paystack setup, endpoints, secrets and launch gates.


## Production secrets and fail-closed startup

The API validates core production configuration before opening its listening port. When `NODE_ENV=production`, startup fails if any core settings are absent or malformed:

- `DATABASE_URL` — PostgreSQL connection URL.
- `VEHICLE_DATA_ENCRYPTION_KEY` and `DOCUMENT_ENCRYPTION_KEY` — independent base64-encoded 32-byte keys.
- `FARE_QUOTE_SIGNING_SECRET`.
Firebase and Twilio are optional at startup and should remain unconfigured until their integrations are ready. If Firebase is configured, `FIREBASE_SERVICE_ACCOUNT_JSON` must be valid service-account JSON with project ID, client email and private key. If any Twilio variable is configured, all of `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` (E.164) and `SMS_VERIFICATION_SECRET` (at least 32 bytes) are required and validated together.

Generate encryption keys independently with `openssl rand -base64 32`. Put values in the hosting provider's secret manager, not GitHub source files, Docker build arguments, Android resources or chat. Rotate any credential that has ever been committed or exposed. Use separate Firebase projects and credentials for staging and production where possible. Restrict Google server keys to the Routes API and appropriate server/network restrictions.

The production validator is not a substitute for confirming provider-side permissions. After configuring secrets, deploy to a staging environment first, then verify:
1. `GET /health` reports database connectivity and clearly shows whether optional Firebase push and Twilio SMS providers are configured.
2. When Firebase is configured, it can deliver a test push to a registered test device in both app roles.
3. When Twilio is configured, a verified, consenting test contact without a Chaufr account receives an SMS; record the Twilio message SID and final delivery status.
4. Owner-console support reply round-trip works using separate test passenger, driver and owner accounts.
5. Test identity documents can be downloaded, reviewed, approved/rejected and audited. Never upload real identity documents to staging.
6. One-off and recurring scheduled rides materialise and dispatch at their intended local pickup times; test worker restart and duplicate prevention.
7. Database backups can be restored, TLS is enforced, owner access is least-privilege, logs redact secrets and personal data, and rate limits/abuse monitoring are active.

## Driver identity verification — manual, no paid vendor

Chaufr will launch with its own owner-controlled manual driver verification process. No paid third-party identity-verification provider, subscription or per-driver check is part of the launch plan. Drivers upload the required documents through the driver app; the API encrypts them before storage; the owner reviews each document and records approval or rejection with a reason. Drivers remain blocked from going online until the required checklist is approved and their vehicle is approved. For the initial application, a valid South African driver's licence and a clear, recent driver selfie are mandatory; the owner must compare the selfie with the licence photograph and approve both uploads; vehicle approval and any legally required operating permits remain separate launch/compliance gates.

Manual review is not an automated authenticity check and does not guarantee that a document is genuine. Owners must inspect the original documents and follow applicable South African e-hailing rules. Keep access restricted, audit document views and decisions, and complete POPIA/legal review before collecting real identity documents.

## Deployment status

No production host, database, domain, secret manager or live provider credentials are connected by this repository workflow. Deployment and real provider delivery therefore remain blocked until the owner provisions those external resources. Do not enable public rides or collect real identity documents before staging acceptance, POPIA/legal review and a tested backup/restore procedure.


## Exact Render Docker settings (GitHub repository)

The checked-in `render.yaml` and the API container workflow use the repository root as the checkout and `services/api` as the Docker build context. If configuring a Render service manually, use this exact combination:

- Root Directory: leave blank
- Runtime: Docker
- Dockerfile Path: `services/api/Dockerfile`
- Docker Context Directory: `services/api`
- Health Check Path: `/health`
- Branch: `feature/mobile-backend-account-fare-fixes` while testing this branch

The Docker Context Directory is a **folder**, never the Dockerfile path. Do not set it to `services/api/Dockerfile`. The equivalent command used by GitHub Actions is `docker build --file services/api/Dockerfile services/api`. The API listens on the host-provided `PORT`; the Dockerfile's `EXPOSE 3000` is only image metadata.

## Paystack sandbox configuration (host secrets only)

The API's Paystack adapter is already in the repository. It creates a hosted checkout URL from the server-side stored trip amount or R30 driver activation amount; no payment page needs to be pre-created in the Paystack dashboard.

After the API has a healthy HTTPS URL and the staging PostgreSQL database is connected, add these values privately in the hosting provider's environment settings:

- `PAYSTACK_SECRET_KEY`: the Paystack **test** secret key (never the public key).
- `PAYSTACK_WEBHOOK_SECRET`: only if using the timestamped signature format configured for the account; otherwise the South African HMAC signature is checked using `PAYSTACK_SECRET_KEY`.
- `PAYSTACK_CALLBACK_URL`: optional HTTPS return URL in the passenger/driver app flow.
- `PAYOUT_DATA_ENCRYPTION_KEY`: a separately generated base64 32-byte key, required before storing driver bank payout details.

Keep `CHAUFR_PAYMENTS_ENABLED=false` during deployment and core staging. This allows safe deployment without activating new checkouts, refunds or payouts. Do not place any Paystack key in GitHub files, Actions logs, Android resources or chat. Do not use live keys. After the API is deployed, configure the Paystack dashboard webhook to `https://<your-api-host>/v1/webhooks/paystack`. The API verifies the raw-body signature and then verifies successful transactions directly with Paystack before updating Chaufr's ledger.

The hosted checkout flow is not ready for live money movement merely because the adapter exists: sandbox acceptance, webhook delivery, duplicate-event tests, refunds, transfer failure/reversal handling, owner approval and reconciliation must all pass first.
