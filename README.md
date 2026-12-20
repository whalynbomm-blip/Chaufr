# Chaufr

Chaufr is an independent South African ride-hailing platform developed as a GitHub monorepo.

## Products

- **Passenger Android app** — account access, pickup/destination selection, upfront fares, Saver/Standard/Priority preferences, immediate and scheduled bookings, trip status/history, rewards, cancellation, trusted contacts and support.
- **Driver Android app** — onboarding, vehicle and document submissions, online/offline availability, assigned ride offers, trip lifecycle, earnings and support.
- **Owner web console** — protected operations, driver and vehicle verification, safety moderation, fare configuration, support and financial oversight.
- **Shared API** — PostgreSQL-backed authentication, fare calculation, dispatch, driver earnings, scheduled rides, ratings, support, document review and notifications. Payment adapters remain disabled by default.

## Approved commercial rules

- Daily driver platform activation fee: **R30**, paid before a driver can go online or view offers.
- Ordinary trip platform commission: **0%**; the R30 daily driver activation fee is the standard platform charge.
- Reward rides are separate: **5% platform commission**, with **50% of that platform commission** payable to the driver through the request workflow.
- Reward tickets: one per completed trip; nine tickets unlock an eligible short ride.
- Fares are fixed and non-negotiable. Preserve the approved fare bands and Saver/Standard/Priority matching rules.

## Mapping standard

Both Android apps use **MapLibre** with OpenStreetMap data and OSRM road-route estimates. No Google Maps SDK, Google Places SDK or Google Maps API key is required. Public OSM ecosystem services have fair-use policies and are not an unlimited production backend; before scaling, choose a compliant hosted provider or self-host the required tile, geocoding and routing services. OSRM estimates are not live-traffic predictions. Map and network failures must be presented clearly rather than silently disabling journey selection.

## Core product and safety

The repository includes passenger booking/history/rewards, driver offers/trip lifecycle/earnings, one-off and recurring scheduled rides, trusted contacts, SOS event recording, expiring trip-sharing links, route-deviation/unusual-stop heuristics, report/block workflows, ratings, support tickets and owner document-review workflows. These features still require staging and physical-device acceptance. SOS does not dispatch emergency services; manual document review is not an authoritative identity or licence check.

## Current repository state — 20 December 2026 (SAST)

- Active working branch: `feature/mobile-backend-account-fare-fixes`.
- Active integration PR: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2). It remains draft, open and unmerged.
- Latest audited application-code head: `3c464ee5684ef2b30c0411844cf539778c81136d`. The subsequent commit `63673a751d39eb5aaf7d5be6a2a9749e3e25edbc` adds staging database migration preflight documentation.
- At application-code head `3c464ee`, all four PR workflows passed: API/PostgreSQL and Docker, fare-engine tests, passenger/driver Android debug builds, and CodeQL JavaScript plus Java/Kotlin. The CodeQL SARIF artifacts inspected for that run contained zero findings. This is not a claim that all security review items or launch risks are closed.
- The documentation-only commit `63673a7` triggered the API/Docker workflow. Both its Docker build and API/PostgreSQL integration-test jobs passed: [workflow run 50582467678](https://github.com/whalynbomm-blip/Chaufr/actions/runs/50582467678). Android, fare-engine and CodeQL were not rerun by that documentation-only push.
- Database migrations `0036`–`0039` are committed and covered by disposable PostgreSQL CI tests. They have **not** been applied to live Supabase. Migration `0037` changes global default privileges for the migration role across schemas; inspect the live role, schemas and extensions before considering application. See [the staging database migration preflight](docs/STAGING_DATABASE_MIGRATION_PREFLIGHT.md).
- Ordinary trips use 0% percentage commission; the R30 daily activation fee is the standard platform charge. Reward rides retain the separate 5% platform commission and 50% driver request rule.
- Render staging health and live database/RLS state have not been re-verified in this GitHub-only work. No deployment or database migration was performed.
- Push notifications and emergency SMS still require private provider configuration. Physical-device acceptance, account recovery/phone-email ownership verification, signed Android release setup, backup/restore evidence, privacy/legal review and final end-to-end testing remain outstanding.

## Payment policy

Payment processing is deliberately disabled by default in both Android and server configuration. Paystack adapter code does not mean checkout or payouts are live. Keep payments disabled until core acceptance and sandbox checkout, webhook, refund, transfer and reconciliation tests are complete. Live credentials and payment activation require explicit owner approval.

## Remaining acceptance and launch gates

1. Inspect the live Supabase migration role, schema/search path, global default ACLs and extension placement; take a backup and review the migration preflight before applying migrations.
2. Verify Render environment values, especially `FARE_COMMISSION_RATE=0`, and recheck staging health/database connectivity before deployment.
3. Install the latest passenger and driver debug APKs on physical devices; test registration/login, permissions and app recovery.
4. Verify MapLibre tiles, address search, pickup/destination selection, route display, GPS freshness, background tracking and ETA against the staging API.
5. Complete end-to-end booking, dispatch, offer acceptance, pickup, trip start/completion/cancellation, trip history, earnings, commission and rewards tests.
6. Verify owner authorization, document approval/rejection, support handling, safety events, trusted-contact verification and trip sharing.
7. Configure and test Firebase/FCM and optional SMS delivery; configure secure document storage, retention, monitoring, backups and restore drills.
8. Review account recovery and phone/email ownership verification, POPIA consent/privacy/retention, incident response and South African e-hailing legal readiness.
9. Produce signed release APKs only after owner keystore setup and final acceptance. Keep production deployment and live payment activation disabled until explicitly approved.

See `RELEASE_READINESS.md`, `docs/deployment.md`, `docs/owner-deployment-and-acceptance.md`, `docs/POPIA-and-e-hailing-readiness.md`, `docs/staging-acceptance-scenarios.md`, `docs/incident-response-runbook.md`, `docs/privacy-retention-checklist.md`, `docs/initial-backend-security-review.md`, `docs/STAGING_DATABASE_MIGRATION_PREFLIGHT.md` and `services/api/README.md` for detailed operating guidance. Never commit API keys, signing keys, bank details or real identity documents.
