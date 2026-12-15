# Chaufr

Chaufr is an independent South African ride-hailing platform developed as a GitHub monorepo.

## Products

- **Passenger Android app** — account access, pickup/destination selection, upfront fares, Saver/Standard/Priority preferences, immediate and scheduled bookings, trip status/history, rewards, cancellation, trusted contacts and support.
- **Driver Android app** — onboarding, vehicle and document submissions, online/offline availability, assigned ride offers, trip lifecycle, earnings and support.
- **Owner web console** — protected operations, driver and vehicle verification, safety moderation, fare configuration, support and financial oversight.
- **Shared API** — PostgreSQL-backed authentication, fare calculation, dispatch, driver earnings, scheduled rides, ratings, support, document review and notifications. Payment adapters remain disabled by default.

## Approved commercial rules

- Daily driver platform activation fee: **R30**, paid before a driver can go online or view offers.
- Ordinary trip platform commission: **0%**; the R30 daily driver activation fee is the standard platform charge. Reward rides are separate: 5% platform commission, with 50% of that platform amount payable to the driver through the request workflow.
- Reward rides: **5% platform commission**; the driver may request the agreed **50% reward-ride earnings payout** through the in-app workflow.
- Reward tickets: one per completed trip; nine tickets unlock an eligible short ride.
- Fares are fixed and non-negotiable. Preserve the approved fare bands and Saver/Standard/Priority matching rules.

## Mapping standard

Both Android apps use **MapLibre** with OpenStreetMap data and OSRM road-route estimates. No Google Maps SDK, Google Places SDK or Google Maps API key is required. Public OSM ecosystem services have fair-use policies and are not an unlimited production backend; before scaling, choose a compliant hosted provider or self-host the required tile, geocoding and routing services. OSRM estimates are not live-traffic predictions. Map and network failures must be presented clearly rather than silently disabling journey selection.

## Core product and safety

The repository includes passenger booking/history/rewards, driver offers/trip lifecycle/earnings, one-off and recurring scheduled rides, trusted contacts, SOS event recording, expiring trip-sharing links, route-deviation/unusual-stop heuristics, report/block workflows, ratings, support tickets and owner document-review workflows. These features still require staging and physical-device acceptance. SOS does not dispatch emergency services; manual document review is not an authoritative identity or licence check.

## Current repository state — 14 December 2026 (SAST)

- Active working branch: `feature/mobile-backend-account-fare-fixes`.
- Active integration PR: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2). It remains draft, open and unmerged.
- Latest audited code head: `666da0ade574f207c51aa16de754f34c36397db8`. Subsequent commits through `8e6745ba79238cff1178c5718bbca491db6c2fcd` update documentation only.
  - [API tests and Docker](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49381783226) — passed.
  - [Fare-engine/PostgreSQL tests](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49381782983) — PostgreSQL integration tests passed; image build was still finishing at last check.
  - [Passenger and driver Android debug APK build](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49381783008) — running at last check.
  - [CodeQL JavaScript and Java/Kotlin](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49381782931) — running at last check.
  - Shared PostgreSQL-backed rate limiting covers login, registration, route previews, trusted-contact SMS, payment webhooks and public geocoding. Migrations 0033–0034 are documented and committed; their application and live RLS/privilege behavior still require staging verification.
- Android address search/reverse geocoding now uses the Chaufr API proxy rather than a direct Android call to public Nominatim. The outdated Android certificate-pinning review thread was resolved after confirming that path change. The API restricts upstream requests to Nominatim, rejects redirects, applies timeouts and validates responses. This does not create a static certificate pin for the community-operated upstream; a managed geocoding provider remains a production scaling/security decision.
- The completion checklist was refreshed with current CI evidence: `docs/core-completion-checklist.md`.
- Render staging health and live database/RLS state have not been re-verified in this GitHub-only work. No deployment or database migration was performed.
- Push notifications and emergency SMS still require private provider configuration. Physical-device acceptance, account recovery/phone-email ownership verification, live migration/RLS verification through 0034, signed Android release setup, backup/restore evidence, privacy/legal review and final end-to-end testing remain outstanding.

## Payment policy

Payment processing is deliberately disabled by default in both Android and server configuration. Paystack adapter code does not mean checkout or payouts are live. Keep payments disabled until core acceptance and sandbox checkout, webhook, refund, transfer and reconciliation tests are complete. Live credentials and payment activation require explicit owner approval.

## Remaining acceptance and launch gates

1. Install the latest debug APKs on physical passenger and driver devices; test registration/login, permissions and app recovery.
2. Verify MapLibre tiles, address search, pickup/destination selection, route display, GPS freshness, background tracking and ETA against the staging API.
3. Complete end-to-end booking, dispatch, offer acceptance, pickup, trip start/completion/cancellation, trip history, earnings, commission and rewards tests.
4. Verify owner authorization, document approval/rejection, support handling, safety events, trusted-contact verification and trip sharing.
5. Configure and test Firebase/FCM and optional SMS delivery; configure secure document storage, retention, monitoring, backups and restore drills.
6. Review account recovery and phone/email ownership verification, POPIA consent/privacy/retention, incident response and South African e-hailing legal readiness.
7. Produce signed release APKs only after owner keystore setup and final acceptance. Keep production deployment and live payment activation disabled until explicitly approved.

See `RELEASE_READINESS.md`, `docs/deployment.md`, `docs/owner-deployment-and-acceptance.md`, `docs/POPIA-and-e-hailing-readiness.md`, `docs/staging-acceptance-scenarios.md`, `docs/incident-response-runbook.md`, `docs/privacy-retention-checklist.md`, `docs/initial-backend-security-review.md` and `services/api/README.md` for detailed operating guidance. Never commit API keys, signing keys, bank details or real identity documents.
