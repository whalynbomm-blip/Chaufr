# Chaufr release readiness

Last reviewed: 3 December 2026  
Working branch: `feature/mobile-backend-account-fare-fixes`  
Integration PR: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2)  
Latest fully CI-verified branch head: `aef6d68ee5eb19a0d550f46d77bcaadd8eeabaf8`. Newer commits are under verification; latest code head `9b85d9fbab97724d95307d15f3df721967bd9b60`; PR #2 remains draft.

This document distinguishes repository implementation, automated verification, account configuration and physical-device acceptance. A green CI run is not proof that a complete ride has been tested.

## Latest automated verification

All four PR workflows completed successfully on current branch head `aef6d68ee5eb19a0d550f46d77bcaadd8eeabaf8`:
- [x] API unit tests and Docker image — [run 47168522731](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47168522731).
- [x] Fare-engine tests — [run 47168522880](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47168522880).
- [x] Passenger and driver Android debug builds — [run 47168522746](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47168522746); artifact `15755944551` (expires 3 March 2027); SHA-256 `8807ef0cfb18db003d5c2ba8240091ec6d1a5cfbd04c5d654e3d8ade5656f715`.
- [x] CodeQL Java/Kotlin and JavaScript — [run 47168522991](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47168522991); both analysis jobs succeeded.

These are debug review builds, not production-signed releases. CodeQL workflow success does not prove zero alerts; the two Android missing-certificate-pinning review threads on public Nominatim calls remain documented for release review. Standard HTTPS CA and hostname validation are retained; hardcoded pins are avoided for the public endpoint because certificate rotation could break lookup.

## Verification of newer branch commits

The following newer commits contain additional backend lifecycle fixes and a passenger UI correction. They are not yet fully CI-verified:
- `caaeadeecf8bc7d2084ac0171e92399fd6e7dd64`: driver-arrival status and audit event committed atomically.
- `b3f5a0a19ff9ea01243247af403536f3dbef34e3`: a post-commit passenger-notification lookup failure no longer makes a successfully started trip return an API error.
- `ccd54b7187903774c9322fb9e7d5bd4e49c41e9f`: passenger fare explanation corrected to identify OpenStreetMap road-route estimates, not Google Maps or live-traffic routing.

Latest observed checks: API tests and Docker [run 47171661067](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47171661067) queued for code head `7102f7f`; fare-engine tests [run 47171188957](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47171188957) passed; Android debug build retry [run 47171189029](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47171189029) was still running at last check on Android source head `07cd7ca`; CodeQL [run 47171661152](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47171661152) pending. The latest code-only API commit `7102f7f` adds an owner-verification regression test: a driver cannot be verified until both licence and selfie evidence are approved. Recheck workflows after documentation changes; do not infer green status from the older fully verified head.

## Newer mobile reliability changes

- `0eacd208ca9d41e1d1e2e065edabec8fbae63f04`: passenger Nominatim results now reject out-of-range coordinates and use a non-empty fallback label.
- `9b85d9fbab97724d95307d15f3df721967bd9b60`: driver location updates now reject missing timestamps, fixes older than 60 seconds, future-dated fixes beyond 30 seconds, and invalid coordinates before refreshing presence.
- API unit tests and Render-compatible Docker image build passed on run [47177056233](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177056233).
- Passenger and driver Android debug builds passed on run [47176848292](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47176848292); the `chaufr-android-debug-apks` artifact is available from that run (artifact ID `15760344403`, expires 3 March 2027; SHA-256 `3f93ea2fda18b84af17ee30b8d936922c83d0250513dc64f8df2ee80bf50b8b2`).
- CodeQL JavaScript and Java/Kotlin analysis both passed on run [47177056242](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177056242). This confirms workflow success, not zero alerts; the current Nominatim certificate-pinning review item remains documented below.

## Repository implementation

- [x] Dedicated passenger Booking screen with MapLibre/OpenStreetMap pickup and destination selection, server fare preview and confirmation.
- [x] Dedicated driver Offers screen with offer details, accept/pass actions and offer-specific route preview.
- [x] Shared MapLibre/OpenStreetMap mapping standard; no Google Maps SDK or API key.
- [x] Driver My Trips displays recent completed trips from the authenticated earnings response.
- [x] Owner support inbox is inside the authenticated dashboard area.
- [x] Passenger trip history, rewards, scheduled rides and cancellation flows are implemented.
- [x] Driver online/offline, offers, trip lifecycle and earnings flows are implemented.
- [x] Safety Shield includes SOS event recording, trusted contacts, expiring trip-sharing links, route-deviation/unusual-stop heuristics and report/block workflows.
- [x] Driver identity/licence/vehicle document upload and manual owner-review workflows are implemented.
- [x] Android environment-backed release signing and manual/tag-triggered signed-release workflow are present. The workflow keeps payments disabled.

## Supabase and API staging

- [x] Supabase migration 0031 applied to the connected staging database.
- [x] RLS enabled on all 37 public tables.
- [x] Direct table privileges for `anon`, `authenticated` and `PUBLIC` revoked; migration 0031 also revokes default privileges for future tables created by `postgres`.
- [x] Staging database security review previously confirmed no warning/critical Supabase security findings after the privilege hardening.
- [ ] Confirm the Render staging service exists, deploys from the configured branch and reports `/health` with database connected. No live health probe or deployment is verified in the current GitHub-only work.
- [ ] Configure server-side secrets, monitoring, secure document storage, backup and restore.
- [ ] Configure Firebase/FCM and verify delivery.
- [ ] Configure optional SMS provider and verify delivery/opt-out behavior.
- [ ] Complete account recovery and phone/email ownership verification.

## Physical-device acceptance — not yet complete

- [ ] Install current passenger and driver debug APKs on physical devices.
- [ ] Verify registration/login, permissions, app relaunch and network-loss recovery.
- [ ] Verify MapLibre tiles, pickup/destination selection, geocoding, route geometry and GPS freshness.
- [ ] Verify driver background GPS, notification delivery and assigned offer route.
- [ ] Complete a full booking → dispatch → offer acceptance → pickup → trip start → completion test.
- [ ] Test cancellations, failed dispatch, stale GPS and interrupted network/app sessions.
- [ ] Reconcile actual test-trip fares, driver earnings, commissions and rewards against approved rules.
- [ ] Test scheduled/recurring rides, timezones, reminders and worker recovery.
- [ ] Test SOS, trusted contacts, trip sharing, report/block and owner moderation.
- [ ] Test document submission, owner approval/rejection and access controls.
- [ ] Test support ticket creation, owner response and passenger/driver follow-up.

## Owner-provided configuration still required

- [ ] Generate a private Android signing keystore and keep a secure backup.
- [ ] Configure protected GitHub Actions secrets: `CHAUFR_ANDROID_KEYSTORE_BASE64`, `CHAUFR_ANDROID_KEYSTORE_PASSWORD`, `CHAUFR_ANDROID_KEY_ALIAS`, `CHAUFR_ANDROID_KEY_PASSWORD`.
- [ ] Configure Firebase service-account credentials and Android Firebase project configuration.
- [ ] Configure SMS credentials if SMS alerts are required.
- [ ] Complete secure owner-account provisioning and verify access.
- [ ] Complete POPIA/legal review, privacy notice, consent, retention periods, data-subject request process and incident contacts.

Never paste private credentials or signing material into chat, source files or commits.

## Mapping and operational limitations

MapLibre is the mobile map renderer; OpenStreetMap provides map data; Nominatim is used for address lookup; OSRM supplies road-route estimates. Public community endpoints have fair-use policies and are not guaranteed unlimited production infrastructure. Before scaling, choose a compliant hosted service or self-host tiles, geocoding and routing. OSRM duration is not live-traffic data. The current route estimate must not be described as live-traffic-aware or traffic-perfect.

SOS records events and can alert configured contacts; it does not dispatch emergency services. Manual document review is not authoritative identity or licence verification.

## Payments — deliberately deferred

- [x] Payment processing remains disabled by default.
- [ ] After core acceptance, perform Paystack sandbox checkout, signed webhook, idempotency, refund, transfer and reconciliation tests.
- [ ] Obtain explicit owner approval before production credentials or live payment enablement.

Approved commercial rules must remain unchanged: R30 daily driver activation, 12% standard commission, 5% reward-ride commission, 50% reward-ride driver payout rule, one ticket per completed trip and nine tickets for an eligible short reward ride. Do not change fare bands or dispatch matching rules without owner approval.

## Release decision

PR #2 remains draft and unmerged. Do not merge, deploy production, enable live payments or claim launch readiness until the owner has reviewed the remaining acceptance gates and explicitly approved the relevant release stage.
