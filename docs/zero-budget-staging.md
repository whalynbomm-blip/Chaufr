# Chaufr zero-budget staging setup

## Cost rule

The staging target is **R0/month**. Do not select a paid plan, add a card for a paid upgrade, enable a paid add-on, or configure live payments. This is a temporary development/test environment only. Free-tier availability, quotas and policies can change; check the provider dashboard before creating resources.

## Architecture

- GitHub: source control and CI builds.
- Render Free: Docker-hosted Node.js API. It may sleep when idle and cold-start on the next request.
- Supabase Free: PostgreSQL database. Current free-tier limitations include a small database quota, pausing after inactivity, and no automatic backups. Do not use it for real passenger/driver records, identity documents or commercial operations.
- MapLibre/OpenStreetMap with the public OSRM demo endpoint: low-volume development only; public routing has no uptime or capacity guarantee.
- Payments remain disabled.

## Create the free database first

1. Sign in to Supabase and create a new project on the Free plan. Select a region close to the API region where available.
2. Save the database password securely in a password manager. Never put it in GitHub source code or chat.
3. In Supabase project settings, open Database / Connect and select the **Session pooler** connection string. Do not use transaction pooling: Chaufr's startup migrations use PostgreSQL session advisory locks.
4. Copy the PostgreSQL connection URI privately. Confirm it is a PostgreSQL URI and that the password is URL-encoded if it contains reserved characters.
5. Keep the database empty for this first deployment. API startup applies the repository migrations in order. Migration 0028 can intentionally stop if duplicate active trips exist; on a new empty staging database this preflight should be clear.

## Create the Render API

1. Open https://dashboard.render.com/blueprints.
2. Create a Blueprint from repository `whalynbomm-blip/Chaufr`, branch `feature/mobile-backend-account-fare-fixes`.
3. Render reads the root `render.yaml`. Confirm the service is `chaufr-api-staging` and plan is **Free**. The Blueprint intentionally does not create a Render database.
4. When Render requests the unsynced `DATABASE_URL`, paste the Supabase **Session pooler** URI.
5. Confirm `DB_SSL=true`, `CHAUFR_PAYMENTS_ENABLED=false`, and that Render generated separate encryption/signing secrets. Do not overwrite them with shared values.
6. Deploy and wait for the service health check to pass. Copy the HTTPS service URL privately.

## Verify

- Open `https://YOUR-RENDER-SERVICE/health`.
- Confirm API responds and database reports connected.
- Confirm payments remain disabled.
- Do not interpret a sleeping service or paused database as production availability.
- Set the HTTPS API URL as the protected GitHub Actions secret/property used by Android CI, then rebuild both apps so they target the staging API.

## Free-tier limitations and safety

- Render Free web services sleep after inactivity; the first request can be slow.
- Supabase Free projects may pause after a period of inactivity, have limited storage/compute, and do not provide automatic backups. Resume the project in Supabase if it pauses.
- Free services are best-effort and can change their limits or availability. A successful staging deployment is not a production SLA.
- Never use real identity documents, real passenger/driver personal information, live payment credentials or real bank details in this environment.
- Do not enable Paystack, payouts, paid SMS, paid maps, paid storage or any other paid service.
- Keep synthetic test accounts and test data only. Export any test data you need to retain; do not assume the free database is backed up.
- Before public launch, move to paid, backed-up infrastructure and complete security, privacy/POPIA, legal and physical device acceptance reviews.

## Owner action still required

Repository configuration is prepared, but deployment is not complete until the owner creates the free Supabase and Render projects, enters the database URI in Render's private environment settings, and confirms the service health check. No credentials should be shared in chat.
