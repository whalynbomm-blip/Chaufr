# Chaufr release readiness

Last reviewed: 3 December 2026  
Working branch: `feature/mobile-backend-account-fare-fixes`  
Integration PR: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2)  
Latest verified commit: `8e62337dd7fbe59bfcfb92764d1341923a548171`

This document distinguishes repository implementation, automated verification, account configuration and physical-device acceptance. A green CI run is not proof that a complete ride has been tested.

## Latest automated verification

All four GitHub Actions workflows completed successfully on commit `8e62337dd7fbe59bfcfb92764d1341923a548171`:

- [x] API tests and Docker image — run [47061085704](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47060359733).
- [x] Fare-engine tests — run [47061085765](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47060359734).
- [x] Passenger and driver Android debug builds — run [47061085707](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47060359736).
- [x] CodeQL Java/Kotlin and JavaScript analysis — run [47061085640](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47060359741).

Latest debug APK artifact: [chaufr-android-debug-apks](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47061085707) (artifact ID `15696233513`, expires 3 March 2027). These are debug review builds, not production-signed releases.

CodeQL Java/Kotlin and JavaScript jobs completed successfully. The latest SARIF artifacts are retained as artifacts `15697478039` and `15697248911`. Two Android missing-certificate-pinning recommendations remain on the public Nominatim address/route lookup calls; the related PR review threads are outdated but unresolved. The calls use HTTPS with Android's standard CA and hostname validation and do not use trust-all TLS. Hardcoded pins are intentionally not used for public endpoints with rotating certificates. Keep these findings documented and re-review them before release; a successful CodeQL workflow does not mean zero alerts.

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
- [x] Render staging API was previously verified with `/health` reporting healthy status and Supabase database connectivity.
- [ ] Recheck current Render health and database connectivity before device acceptance; no current live health probe is asserted by this document.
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

MapLibre is the mobile map renderer; OpenStreetMap provides map data; Nominatim is used for address lookup; OSRM supplies road-route estimates. Public community endpoints have fair-use policies and are not guaranteed unlimited production infrastructure. Before scaling, choose a compliant hosted service or self-host tiles, geocoding and routing. OSRM duration is not live-traffic data. ETA must not be represented as traffic-perfect.

SOS records events and can alert configured contacts; it does not dispatch emergency services. Manual document review is not authoritative identity or licence verification.

## Payments — deliberately deferred

- [x] Payment processing remains disabled by default.
- [ ] After core acceptance, perform Paystack sandbox checkout, signed webhook, idempotency, refund, transfer and reconciliation tests.
- [ ] Obtain explicit owner approval before production credentials or live payment enablement.

Approved commercial rules must remain unchanged: R30 daily driver activation, 12% standard commission, 5% reward-ride commission, 50% reward-ride driver payout rule, one ticket per completed trip and nine tickets for an eligible short reward ride. Do not change fare bands or dispatch matching rules without owner approval.

## Release decision

PR #2 remains draft and unmerged. Do not merge, deploy production, enable live payments or claim launch readiness until the owner has reviewed the remaining acceptance gates and explicitly approved the relevant release stage.
