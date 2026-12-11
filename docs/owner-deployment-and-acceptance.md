# Chaufr owner handoff — deployment and physical acceptance

## Hosting decision

**Budget: R0/month.** The staging architecture is Render Free for the Node.js API plus Supabase Free for PostgreSQL. GitHub remains the source of truth and CI platform. The root `render.yaml` provisions only the Render API and expects a private external `DATABASE_URL`; it does not create a Render database.

Follow [zero-budget-staging.md](zero-budget-staging.md). The owner must create the free Supabase and Render projects and enter the Supabase Session pooler connection URI into Render's private environment settings. Chaufr's startup migrations use PostgreSQL session advisory locks, so use the Session pooler rather than transaction pooling.

Free hosting is strictly for synthetic test data. Render Free may sleep when idle. Supabase Free has limited storage/compute, may pause after inactivity and does not include automatic backups. Neither is production-grade or covered by an uptime guarantee. Never store real passenger/driver personal information, identity documents, bank details or commercial records there.

## Staging environment settings

- Repository: `whalynbomm-blip/Chaufr`
- Branch: `feature/mobile-backend-account-fare-fixes`
- API Dockerfile: `services/api/Dockerfile`
- Docker context: `services/api`
- Health check: `/health`
- Database: Supabase Free PostgreSQL via Session pooler
- `DB_SSL=true`
- `CHAUFR_PAYMENTS_ENABLED=false`
- Encryption and signing keys: generated independently by Render
- Maps: MapLibre/OpenStreetMap; public OSRM demo endpoint is low-volume development only

No Google Maps or Google Routes key is required by the current MapLibre implementation.

## Code acceptance already automated

- API unit and PostgreSQL integration test suite runs in GitHub Actions.
- CI builds the API Docker image.
- Android workflow builds passenger and driver debug APKs and uploads a combined artifact.
- PostgreSQL migrations apply in filename order at API startup under an advisory lock. Migration 0031 revokes direct table privileges from Supabase client roles; the private API database connection remains the application access path. Migration 0032 is committed in the repository but its application to staging is not verified; do not assume it has run.
- Migration 0028 stops if a driver has multiple active trips; resolve any such records through an authorised review rather than automatic cancellation or reassignment.

## Manual staging test script — owner must execute

- [ ] Register separate synthetic passenger, driver and owner test accounts; owner role must be provisioned privately, never via public registration.
- [ ] Upload synthetic licence and selfie; verify owner-only preview, manual comparison, approval/rejection reason, audit trail and driver online gate.
- [ ] Test owner support reply round-trip using separate test accounts.
- [ ] Test one-off scheduled booking, recurring weekday rule, materialisation, worker restart, cancellation and duplicate prevention.
- [ ] Test map route quote, live GPS update, passenger driver marker, location staleness, route refresh and ETA on two physical Android phones.
- [ ] Test Firebase push to passenger and driver devices with notification permission granted and denied, once Firebase is configured.
- [ ] Test Safety Shield, trusted-contact verification, trip sharing expiry and report/block flows; do not represent SOS as emergency dispatch.
- [ ] Keep Paystack and all payment flows disabled during zero-budget staging.
- [ ] Verify database migration status and retain only synthetic test data; do not assume free-tier backups exist.
- [ ] Run security review, rate-limit/abuse testing and independent penetration test before production.

## Android physical work

- Install the latest passenger and driver APKs on separate supported Android phones.
- Verify location, notification and foreground-service permissions, battery optimisation behaviour, map tiles/routes and push token registration.
- Complete the test script above and record screenshots/logs with personal data redacted.
- APKs from CI are debug builds for testing only. Current successful debug artifact: [Android build run 48854510874](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510874), artifact ID `16560017081`, expires 11 March 2027. A signed release build requires the owner's protected signing secrets.

## Items that cannot be completed by repository changes alone

The owner must verify the existing Render and Supabase staging configuration, confirm the HTTPS API URL used by Android CI, configure protected Android signing secrets, and physically test both apps. No credentials are requested in chat. Production later requires paid reliable hosting, database backups/restore, monitoring, legal and POPIA review, production secrets, provider approvals and complete acceptance testing.
