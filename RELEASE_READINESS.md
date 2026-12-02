# Chaufr Release Readiness Checklist

Branch: `feature/mobile-backend-account-fare-fixes`
Pull request: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2)
Current state: feature branch only; PR remains unmerged.

This checklist separates repository work from account setup and physical-device acceptance. A green build does not mean the service is deployed or ready for public rides.

## Repository implementation

- [x] Dedicated passenger Booking destination with MapLibre/OpenStreetMap pickup and destination selection, server fare preview and booking confirmation.
- [x] Dedicated driver Offers destination with assigned offer details and ACCEPT / PASS actions.
- [x] Offer-specific MapLibre route preview using the pickup, destination and encoded route stored with that trip; unavailable route data is labelled rather than guessed.
- [x] Shared MapLibre/OpenStreetMap mapping standard in both Android apps; no Google Maps SDK or Google Maps API key required.
- [x] OSRM/OpenStreetMap road-route estimates with a clearly labelled straight-line fallback.
- [x] Preserve fare bands, vehicle category multipliers, Saver/Standard/Priority dispatch, R30 daily activation, 12% standard commission and reward-ride rules.
- [x] Keep payment processing disabled by default.
- [x] Use `crypto.randomInt` for six-digit trusted-contact verification codes instead of modulo-reducing random bytes.
- [x] Add a regression test for route data returned to assigned driver offers.
- [x] Run CodeQL on this feature branch.

## Automated checks

The latest integration-branch run passed both Android debug builds, API unit tests, Docker image build and fare-engine tests. The latest CodeQL check reports no new alerts introduced by the current change; the Java/Kotlin scan is still running. The APKs are debug review builds, not production-signed.

- [x] Previous passenger and driver Android debug builds
- [x] Latest passenger and driver Android debug builds (run 46989954583; commit `0b47a64f0c3996e1b97919f38270ac70500cb8da`)
- [x] Latest API unit tests and Docker image build (run 46989954567)
- [x] Latest fare-engine tests (run 46989954432)
- [x] Latest CodeQL check reports no new alerts in changed code (Java/Kotlin scan still running at documentation update)
- [x] Previous fare-engine and PostgreSQL integration tests
- [x] Previous CodeQL analysis completed
- [x] Latest Android builds after offer-map and HTTPS hardening (run 46315117055; commit 4c644c8e8676c341ced7a9f86f38d2a7b03225f2)
- [x] Latest fare-engine/API test workflow after offer-route regression test (run 46315119531)
- [x] Latest CodeQL workflow completed successfully for Java/Kotlin and JavaScript (run 46315119549); review outstanding repository alerts separately before public release

APK artifact for review: [Download Chaufr passenger and driver debug APKs](https://github.com/whalynbomm-blip/Chaufr/actions/runs/46989954583/artifacts/15664770778). The artifact expires 2 March 2027 and contains debug builds only.

## Owner / operator tasks — no production activity has been performed

- [x] Deploy the API to the Render staging service; `/health` returned `status: ok`.
- [x] Confirm the staging API can connect to the Supabase PostgreSQL database (`database: connected`).
- [ ] Verify the applied migration ledger against migrations 0001–0030 before further schema changes.
- [ ] Configure server encryption, session, SMS and other required secrets in the hosting provider; never put secrets in Git or chat.
- [x] Configure Android builds to default to the live staging HTTPS API URL when `CHAUFR_API_BASE_URL` is not set; the secret can override it for other environments.
- [ ] Configure Firebase/FCM and SMS provider credentials; test delivery and permission/opt-out behavior.
- [ ] Configure secure document storage, encryption and retention policy.
- [ ] Configure owner dashboard access and test owner authorization.
- [ ] Confirm lawful POPIA privacy notice, consent, retention and incident-response procedures.
- [ ] Confirm OpenStreetMap/OpenFreeMap, Nominatim and OSRM service policies and capacity. Public endpoints are suitable for development only within their usage policies; plan a reliable/self-hosted service before scaling.

## Real-device acceptance (passenger + driver phones)

- [ ] Install both debug APKs; verify app names/icons, first launch, registration and login.
- [ ] Passenger booking, fare display, request, cancellation and trip history.
- [ ] Driver registration; vehicle, licence, roadworthy and selfie uploads.
- [ ] Owner approves and rejects documents; verify driver availability gating.
- [ ] Driver online/offline, assigned offer, offer-specific map, accept/pass, pickup, start and completion.
- [ ] GPS updates, MapLibre map tiles, road-route preview, background tracking and passenger ETA accuracy.
- [ ] Scheduled and recurring rides, reminders and dispatch recovery.
- [ ] SOS, trusted contacts, contact verification, trip sharing, report/block.
- [ ] Support tickets, owner reply and passenger/driver follow-up.
- [ ] Rewards, ratings and commercial-rule calculations.
- [ ] Network loss, app force-close, battery restrictions, permissions and recovery.

## Payments — explicitly deferred and disabled

- [ ] Test payment provider in sandbox only after staging acceptance.
- [ ] Validate checkout/webhook idempotency and refund reconciliation.
- [ ] Validate payouts with provider test accounts and reconciliation.
- [ ] Obtain explicit owner approval before production credentials or live payment enablement.

## Launch blockers / known limits

- Render staging API is live and Supabase database connectivity is confirmed. Health currently reports push notifications and emergency SMS as not configured; verify remaining server secrets and migration ledger before release.
- No physical-device testing or production deployment is claimed complete.
- Account recovery and phone/email ownership verification need a production-ready delivery workflow.
- ETA/live routing needs staging and real-device validation; estimates must not be marketed as traffic-perfect.
- Public OSM ecosystem endpoints have usage policies and are not a guaranteed unlimited production backend.
- Manual document review is not authoritative licensing/identity verification.
- SOS records and alerts contacts through configured channels; the app does not dispatch emergency services.
- Complete legal, privacy, security, backup/restore, monitoring and operational support review before public launch.

## Release decision

Do not merge this draft PR, deploy production, or activate payment flows until the owner has reviewed the remaining gates and explicitly approved the release stage.
