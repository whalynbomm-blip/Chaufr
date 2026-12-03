# Chaufr Release Readiness Checklist

Branch: `feature/mobile-backend-account-fare-fixes`
Pull request: [#2 — Add dedicated passenger booking and driver offer screens](https://github.com/whalynbomm-blip/Chaufr/pull/2)
Current state: feature branch only; PR remains unmerged.

This checklist separates repository work from account setup and physical-device acceptance. A green build does not mean the service is deployed or ready for public rides.

## Repository implementation

- [x] Dedicated passenger Booking destination with MapLibre/OpenStreetMap pickup and destination selection, server fare preview and booking confirmation.
- [x] Dedicated driver Offers destination with assigned offer details and ACCEPT / PASS actions.
- [x] Driver My Trips now includes authenticated completed-trip history with reward status and recorded driver earnings.
- [x] Offer-specific MapLibre route preview using the pickup, destination and encoded route stored with that trip; unavailable route data is labelled rather than guessed.
- [x] Shared MapLibre/OpenStreetMap mapping standard in both Android apps; no Google Maps SDK or Google Maps API key required.
- [x] OSRM/OpenStreetMap road-route estimates with a clearly labelled straight-line fallback.
- [x] Preserve fare bands, vehicle category multipliers, Saver/Standard/Priority dispatch, R30 daily activation, 12% standard commission and reward-ride rules.
- [x] Keep payment processing disabled by default.
- [x] Use `crypto.randomInt` for six-digit trusted-contact verification codes instead of modulo-reducing random bytes.
- [x] Add a regression test for route data returned to assigned driver offers.
- [x] Run CodeQL on this feature branch.

## Automated checks

The latest validated API and fare-engine workflows passed after migration 0031 was made portable to local CI. Android debug builds and CodeQL were previously green on commit `242fdea0710876da037d8a066638c40f4d9cf564`; a newer run for commit `78ab6a7cef9c1b5e64e5ae718d9abbf26f3439a3` was still in progress at last inspection. CodeQL's prior SARIF review recorded two Android findings related to missing certificate pinning on public Nominatim endpoints; the passenger lookup now explicitly uses HTTPS. Pinning is not applied to public OpenStreetMap endpoints because their certificates rotate. The latest CodeQL run (47059937746, commit `7cc6cd8a39fef6596fb579d9d2a5c8f5d23c40c3`) completed successfully: JavaScript SARIF has zero findings; Java/Kotlin SARIF retains the same two Nominatim certificate-pinning recommendations. They were reviewed as residual hardening recommendations: the app uses platform `HttpsURLConnection` and standard Android CA/hostname validation, with no trust-all TLS; pinning public Nominatim certificates is intentionally avoided because certificate rotation can break address search. Keep these alerts visible for future review. APKs remain debug review builds, not production-signed.

- [x] Previous passenger and driver Android debug builds
- [x] Passenger and driver Android debug builds passed on commit `c9c65e85d77e0edea95befb11b378aa445b56ced` (run 46991962996)
- [x] API unit tests and Docker image build passed on commit `c9c65e85d77e0edea95befb11b378aa445b56ced` (run 46991962779)
- [x] Fare-engine tests passed on commit `c9c65e85d77e0edea95befb11b378aa445b56ced` (run 46991962820)
- [x] JavaScript CodeQL completed with zero findings (run 46991962709; SARIF artifact 15665432834)
- [x] Java/Kotlin CodeQL completed; two missing-certificate-pinning alerts on public Nominatim calls were reviewed (run 46991962709; SARIF artifact 15664658783)
- [x] Both Android manifests disable app data backup
- [x] Passenger address lookup explicitly uses HTTPS connections
- [x] Re-run API/Docker and fare-engine checks after portable migration 0031 (commit `78ab6a7cef9c1b5e64e5ae718d9abbf26f3439a3`; both passed)
- [x] Android passenger and driver debug builds passed on commit `7cc6cd8a39fef6596fb579d9d2a5c8f5d23c40c3` (run 47059937464; debug APK artifact 15696652014)
- [x] API unit tests, Render-compatible Docker build and PostgreSQL/fare integration tests passed on the same commit (runs 47059937551 and 47059937638)
- [x] CodeQL JavaScript and Java/Kotlin jobs completed on the same commit (run 47059937746); JavaScript has zero findings and two reviewed Android Nominatim pinning recommendations remain.
- [x] Previous fare-engine and PostgreSQL integration tests
- [x] Previous CodeQL analysis completed
- [x] Latest Android builds after offer-map and HTTPS hardening (run 46315117055; commit 4c644c8e8676c341ced7a9f86f38d2a7b03225f2)
- [x] Latest fare-engine/API test workflow after offer-route regression test (run 46315119531)
- [x] Latest CodeQL workflow completed successfully for Java/Kotlin and JavaScript (run 46315119549); review outstanding repository alerts separately before public release

Latest completed APK artifact before the current map/HTTPS hardening: [Download Chaufr passenger and driver debug APKs](https://github.com/whalynbomm-blip/Chaufr/actions/runs/46991962996/artifacts/15665830488). The artifact expires 2 March 2027 and contains debug builds only. Wait for the latest commit's Android workflow before using it as the newest build.

## Owner / operator tasks — no production activity has been performed

- [x] Deploy the API to the Render staging service; `/health` returned `status: ok`.
- [x] Confirm the staging API can connect to the Supabase PostgreSQL database (`database: connected`).
- [ ] [x] Applied migrations through 0031 to the connected Supabase staging database; confirmed zero remaining table grants to `anon`, `authenticated` or `PUBLIC` in `public`.
- [ ] Configure server encryption, session, SMS and other required secrets in the hosting provider; never put secrets in Git or chat.
- [x] Configure Android builds to default to the live staging HTTPS API URL when `CHAUFR_API_BASE_URL` is not set; the secret can override it for other environments.
- [ ] Configure Firebase/FCM and SMS provider credentials; test delivery and permission/opt-out behavior.
- [ ] Configure secure document storage, encryption and retention policy.
- [ ] Configure owner dashboard access and test owner authorization.
- [ ] Confirm lawful POPIA privacy notice, consent, retention and incident-response procedures.
- [ ] Confirm OpenStreetMap/OpenFreeMap, Nominatim and OSRM service policies and capacity. Public endpoints are suitable for development only within their usage policies; plan a reliable/self-hosted service before scaling.

## Real-device acceptance (passenger + driver phones)

- [ ] Install both debug APKs; verify app names/icons, first launch, registration and login. Latest debug artifact: [GitHub Actions artifact 15696652014](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47059937464).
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
- ETA/live routing needs staging and real-device validation; OSRM route duration is not traffic-aware and estimates must not be marketed as traffic-perfect. Driver live-map coordinates are now validated to prevent invalid/missing values appearing at (0,0); GPS route progress projects onto route segments and is suppressed when GPS is more than 1.5 km from the planned route.
- Public OSM ecosystem endpoints have usage policies and are not a guaranteed unlimited production backend.
- Manual document review is not authoritative licensing/identity verification.
- SOS records and alerts contacts through configured channels; the app does not dispatch emergency services.
- Complete legal, privacy, security, backup/restore, monitoring and operational support review before public launch.

## Release decision

Do not merge this draft PR, deploy production, or activate payment flows until the owner has reviewed the remaining gates and explicitly approved the release stage.


## Latest repository follow-up — 3 December 2026
- Owner support inbox is now contained within the authenticated dashboard area rather than being rendered outside the dashboard section.
- Both Android Gradle projects now support environment-backed release signing; workflow `.github/workflows/android-signed-release.yml` builds signed passenger and driver release APKs on manual dispatch or a `v*` tag, with payments forced off. The workflow requires a private keystore and four GitHub Actions secrets: `CHAUFR_ANDROID_KEYSTORE_BASE64`, `CHAUFR_ANDROID_KEYSTORE_PASSWORD`, `CHAUFR_ANDROID_KEY_ALIAS`, and `CHAUFR_ANDROID_KEY_PASSWORD`. Never commit the keystore or passwords.
- PR #2 remains a draft and unmerged. No production payment enablement or live payout was performed.


## Latest implementation additions
- Owner support inbox is contained within the authenticated dashboard section.
- Driver My Trips now renders up to 20 recent completed trips using the authenticated driver earnings response.
- Android release signing is configured through environment variables; the manual/tag-triggered signed-release workflow is present. It cannot produce signed APKs until the owner supplies a private keystore and configures the four protected GitHub Actions secrets listed above.
