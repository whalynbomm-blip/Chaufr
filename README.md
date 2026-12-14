# Chaufr

Chaufr is an independent South African ride-hailing platform developed as a GitHub monorepo.

## Products

- **Passenger Android app** — account access, pickup/destination selection, upfront fares, Saver/Standard/Priority preferences, immediate and scheduled bookings, trip status/history, rewards, cancellation, trusted contacts and support.
- **Driver Android app** — onboarding, vehicle and document submissions, online/offline availability, assigned ride offers, trip lifecycle, earnings and support.
- **Owner web console** — protected operations, driver and vehicle verification, safety moderation, fare configuration, support and financial oversight.
- **Shared API** — PostgreSQL-backed authentication, fare calculation, dispatch, driver earnings, scheduled rides, ratings, support, document review and notifications. Payment adapters remain disabled by default.

## Approved commercial rules

- Daily driver platform activation fee: **R30**, paid before a driver can go online or view offers.
- Standard trip platform commission: **12%**.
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
- Latest documentation commit: `7ac064e855b80c922c4652456cc21d8c729ccfa4`. The application build and CI configuration verified immediately before the documentation-only update is `fc79199f60d2ce87e8e8dee7fcfed2170da6c1a8`.
- [API tests and Docker](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376896043) passed; [fare-engine/PostgreSQL integration tests](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895897) passed.
- [Passenger and driver Android debug APK build](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895501) passed and uploaded artifact `chaufr-android-debug-apks`, ID `16801473400`, SHA-256 `b5d95c36d1535c19aeb883df88c9de2e61ce9b07078db31a0baf7c2d19a348ab`. This artifact is a debug build from commit `fc79199`, not a signed production release. It expires 14 March 2027.
- CodeQL run [49376895917](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895917) was queued at the last check. Do not treat security analysis as passed until all language jobs finish and SARIF is uploaded.
- The public Nominatim Android certificate-pinning finding remains intentionally open. The client restricts the request to the exact HTTPS host, disables redirects, uses Android CA-chain and hostname validation, bounds timeouts and validates responses. Static pins are not being added to a community-operated endpoint without managed certificate rotation; use a controlled geocoding endpoint or obtain explicit security-risk acceptance before release.
- Android CI now keeps active builds running instead of cancelling them on newer commits. The workflow uses read-only repository-content permissions.
- The Render Blueprint now has `autoDeploy: false`; a Git push alone should not trigger a staging deployment. No deployment or migration was performed by these changes.
- Staging database state and current Render health have not been re-verified in this GitHub-only work session. Push notifications and emergency SMS still require private provider configuration.
- Physical-device acceptance, account recovery/ownership verification, signed Android release setup, backup/restore evidence, privacy/legal review and final end-to-end testing remain outstanding.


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
