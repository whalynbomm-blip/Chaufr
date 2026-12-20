

## Verification update — 4 December 2026

This section supersedes the older workflow-status snapshots above for branch head `b2283de1e6c7704144725c6d233861e45ab965c1` on `feature/mobile-backend-account-fare-fixes`.

All four required pull-request workflows have now completed successfully on that exact commit:
- [x] Passenger and driver Android debug APK build — [run 47177994436](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994436); artifact `chaufr-android-debug-apks`, ID `15762500954`, size 52,123,593 bytes, SHA-256 `a09cbdd64f679429c8c7ed9fd24223589cd694435593a518910c54ef5f1a9f8b`, expires 3 March 2027.
- [x] CodeQL JavaScript and Java/Kotlin analysis — [run 47177994589](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994589); both analysis jobs succeeded.
- [x] Fare-engine and PostgreSQL integration tests plus API container build — [run 47177994374](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994374); all steps succeeded.
- [x] API unit tests and Render-path Docker image build — [run 47177994299](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994299); both jobs succeeded.

The Android artifact is a debug review build, not a production-signed release. Successful CodeQL workflow execution does not mean there are zero code-scanning alerts. PR #2 still has one current, unresolved Android missing-certificate-pinning review thread at `OpenStreetMapRoutePicker.kt:225` (alert #8). The endpoint is public Nominatim; the existing implementation uses standard HTTPS certificate-authority and hostname validation. Hard-coded certificate pins are intentionally not being added because public endpoint certificate rotation could break address search. This remains a documented security/release review item and must be consciously accepted or addressed before release; it is not being silently marked resolved.

The current PR #2 head remains draft and unmerged. These automated checks do not replace physical-device acceptance, Render staging health verification, Firebase/Twilio credential setup, backup/restore tests, legal review or production release approval.


## Scheduled dispatch recovery fix — 4 December 2026

A code-review defect was found in `services/api/src/mobility-service.mjs`: if a scheduled ride's trip transaction committed successfully but the subsequent driver-offer dispatch failed, the catch handler incorrectly marked the scheduled ride as `failed`. That removed it from the retry worker's `dispatched` queue even though its trip already existed.

Fixed on the feature branch:
- Track whether the trip transaction has committed.
- If driver-offer creation fails after commit, preserve the scheduled ride as `dispatched` and report `retryPending`; the existing retry worker can safely attempt the offer again.
- Only roll back and mark the scheduled ride failed when the trip transaction itself did not commit.
- Added a regression test simulating a dispatch database failure immediately after the trip commit and asserting the committed ride is retained for retry.

Commits: `72fcecd42ea60b995d772b818f7b0d6cffe28603` (fix), `d4ebc88234b9e36eb05fbbb919860ac05fe319d4` (regression test).

Validation status: automated workflows for these new commits have not yet been confirmed. Do not treat this fix as CI-verified until the API test workflow passes.


## Follow-up verification and review — 4 December 2026

- API tests and Render-compatible Docker image build passed on commit `48ff621371097b111a661075b9dc3c69a4955cb8` (GitHub Actions run `47310014460`).
- CodeQL JavaScript analysis passed; Java/Kotlin analysis was still building the Android apps at the time of this check (run `47310014466`). Final security result remains pending.
- Current PR #2 review-thread snapshot shows the previous certificate-pinning finding on the passenger Nominatim HTTPS calls remains unresolved on the latest head. The older random-number and earlier pinning threads are resolved/outdated. Do not add hard-coded certificate pins to public Nominatim/OSM endpoints without a maintainable rotation strategy; retain normal HTTPS certificate and hostname validation and explicitly review this exception before release.
- Payment review: the Paystack checkout service checks passenger ownership of a trip before creating a checkout, derives the payable amount from the stored trip, and requires provider-side amount, currency, reference and metadata to match the stored intent before settlement. Payment operations remain disabled by default and require explicit launch approval.
- Reminder-delivery review: scheduled reminders are marked sent before push delivery is attempted, while the mobility notification wrapper suppresses push exceptions and does not expose delivery status. This can lose a reminder when Firebase delivery fails or no device is registered. No code change was made because a reliable retry requires a persisted claim/lease or notification-outbox design and clear handling for passengers without registered push devices; this should be addressed before relying on push reminders operationally.
- Map review: passenger MapLibre uses the public OpenFreeMap Liberty style and Nominatim for address lookup, with OSRM routing on the API. The current map style callback handles successful style loading but does not visibly surface a style-load failure in the UI. This is a candidate fix for the previously reported blank-map experience; validate the MapLibre SDK failure callback API and mirror the handling in the driver app before changing it.
- No Render deployment, production migration, PR merge, live payment activation, or commercial-rule change was performed.


## Current branch verification — 4 December 2026 (09:52 UTC)

The latest application/code head `0de1f502f54d6311ca2cdd1135f702939a53c7e0` has completed the following GitHub Actions checks successfully on PR #2:

- [x] API unit tests and Render-compatible Docker build — [run 47310299432](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47310299432); both jobs passed.
- [x] Fare-engine tests — [run 47310299420](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47310299420); passed.
- [x] Passenger and driver Android debug APK builds — [run 47310299391](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47310299391); build and artifact upload passed. Artifact `chaufr-android-debug-apks`, ID `15828406917`, size 52,123,591 bytes, SHA-256 `8f7eb9e43805aeb11d3cc1318c12eff97e179c338d24782dbe7a849177ee51c5`, expires 4 March 2027.
- [x] CodeQL JavaScript and Java/Kotlin analysis — [run 47310299476](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47310299476); both language jobs, SARIF archive steps and GitHub Security uploads passed.

These results supersede the older pending/cancelled workflow notes above for code head `0de1f502f54d6311ca2cdd1135f702939a53c7e0`. CodeQL workflow success means analysis completed and uploaded; it does not mean there are zero alerts. The public Nominatim certificate-pinning recommendation remains a documented review item. The Android artifacts are unsigned debug review builds, not production-signed release APKs.

PR #2 remains draft, open and unmerged. The successful builds do not verify the actual Render service is healthy, that staging secrets/provider credentials are configured, or that the apps work on a physical device. Device acceptance, Render/Supabase live connectivity checks, Firebase/Twilio delivery tests, backup/restore, secure document storage, account recovery, POPIA/legal review and South African e-hailing readiness remain outstanding. Payment activation, production deployment and merging remain gated on explicit owner approval.

## Current verification and outstanding decisions — 11 December 2026

Branch head at the time of this update: `df0b7b1fec59af1847f0f4ca829288aaa13d92ab`.

### Scheduled reminder delivery retry

- Added migration `0032_scheduled_reminder_delivery_retry.sql` with a reminder claim timestamp and attempt counter.
- Reminder workers claim due rows with `FOR UPDATE SKIP LOCKED`, only mark a reminder sent after the push service reports at least one successful delivery, and release the claim after a failed or skipped delivery so a later worker tick can retry.
- Added regression coverage for provider exceptions, successful delivery, and users with no registered push device.
- Delivery is at-least-once: if a provider accepts a notification but its response is lost, a later retry may produce a duplicate. This is preferable to silently losing a reminder, but an idempotent notification-outbox/provider design would be needed to guarantee stronger delivery semantics.
- Migration 0032 has been committed to the feature branch; it has not been confirmed as applied to the live staging database. Apply it through the normal migration process during an approved staging deployment.

### CI for current branch head

- [x] API tests and Docker image — [run 48852922722](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48852922722).
- [x] Fare-engine tests — [run 48852922958](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48852922958).
- [x] CodeQL JavaScript analysis — [run 48852922781](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48852922781) (Java/Kotlin analysis was still running at the time of this update).
- [ ] Android passenger/driver build — [run 48852922669](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48852922669) (still running at the time of this update).
- CodeQL completion does not imply zero security alerts. The documented public Nominatim certificate-pinning review item remains open.

### Reward-ride commission calculation corrected

The reward-ride commission request now uses 50% of the trip's `platform_commission`, matching the approved rule that the driver receives half of platform earnings from reward rides. It no longer calculates the share from `driver_earnings`. A regression test verifies a platform commission of R12 produces a driver request of R6. This change affects only the reward-ride commission request calculation. Ordinary trips have no percentage commission; the R30 daily activation fee is the standard platform charge.

### Release gates unchanged

PR #2 remains draft, open and unmerged. No production deployment, live staging migration, payment activation, or commercial-rule change was made. Physical-device acceptance, live staging verification, Firebase/Twilio setup and delivery tests, backup/restore checks, signed release credentials, and South African legal/compliance review remain outstanding.

### Driver trip continuity after daily activation rollover — 11 December 2026

- Review found that `getCurrentDriverTrip` required a paid activation for the current South African operating date. If a driver accepted a trip before midnight and the trip remained active after midnight, the driver could be blocked from retrieving the active trip and completing it.
- Removed the current-day activation check from the active-trip retrieval endpoint. It remains restricted to the authenticated driver's own active trip.
- Daily activation remains mandatory to go online and to list/access new trip offers; this change does not waive the R30 daily fee or driver verification.
- Added a regression test for an accepted trip crossing the operating-day boundary.
- Changes are committed on the feature branch; CI verification is pending.

## Current handoff status — 12 December 2026

This update supersedes older pending/cancelled workflow snapshots above.

- Application code head `f37376cc4650c888bd9bd908036d537ef8bd3258` passed Android debug builds, API/Docker tests, fare-engine tests and CodeQL JavaScript + Java/Kotlin analysis.
- Debug APK artifact `chaufr-android-debug-apks` (ID `16560017081`) is available from [Android workflow run 48854510874](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510874); it expires 11 March 2027. SHA-256: `745dc2cf19a2f8be6bc96a1c68e40f65d3038ef39aa6f8282f95c9d120893070`.
- Documentation-only follow-up commit `b3868358e31952a395d061ecad13638b1b1e87e8` passed API tests and Docker build in [run 48900698133](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900698133). CodeQL JavaScript/Java-Kotlin analysis [run 48900698154](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900698154) was still in progress at the time of this update.
- Migration 0032 is present in source control but has not been verified as applied to staging. No staging migration or deployment was performed.
- One current unresolved CodeQL review thread flags missing certificate pinning for public Nominatim address lookup. The client uses normal HTTPS trust validation; hard-coded pins remain intentionally avoided pending a maintainable endpoint/certificate rotation strategy.
- Authentication review confirms account email/phone ownership verification and password recovery are not yet implemented. These remain launch dependencies, not features to claim complete.
- PR #2 remains open, draft and unmerged. No production deployment or live payment activation was performed.

Next owner acceptance work: install both debug APKs on devices, verify staging `/health` and migration ledger, configure Firebase/SMS and protected Android signing secrets, then complete the staging test script. Production still requires independent security, POPIA/legal, backup/restore, operational and South African e-hailing readiness reviews.


## Latest branch verification — 12 December 2026

Branch head: `5cdbf49adbfd5e141596cdfb1c45c4c5f6bf1eae`.

Fresh GitHub Actions results for this exact head:
- [x] API tests and Docker image — [run 48900943327](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900943327), completed successfully.
- [x] Fare engine tests — [run 48900943197](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900943197), completed successfully.
- [x] Passenger and driver Android debug builds — [run 48900943259](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900943259), completed successfully. Artifact `chaufr-android-debug-apks`, ID `16584406303`, 52,125,401 bytes, expires 11 March 2027; SHA-256 `ad4fe222bff227aefe66d187e14ce108edb8ff22d11def63f25dc9d12089316`.
- [ ] CodeQL — [run 48900943303](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900943303): JavaScript analysis and GitHub Security upload succeeded; Java/Kotlin analysis is still running. Do not mark the overall CodeQL workflow complete until that job finishes.

The current review-thread snapshot has one unresolved, non-outdated CodeQL Android missing-certificate-pinning finding at `OpenStreetMapRoutePicker.kt` (public Nominatim address lookup). The client uses standard HTTPS CA and hostname validation. Do not add static pins to this public endpoint without a maintainable certificate-rotation plan; keep the issue explicitly open for release review. Older duplicate findings and the biased-randomness finding are resolved/outdated.

The new debug artifact is for physical testing only and is not a signed production release. PR #2 remains open, draft and unmerged. No deployment, staging migration, production release or payment activation was performed. Existing owner acceptance gates remain: device testing, staging health and migration-ledger verification, Firebase/Twilio setup and delivery tests, signed-release secrets, account recovery and email/phone verification, backup/restore, independent security review, POPIA/legal and South African e-hailing readiness.


## Latest verification — 12 December 2026 (01:55 SAST)

Branch head: `321902fad4a7c7b42f0bdb13c08760ca022a8fc3`.

All four pull-request workflows have now completed successfully on this exact head:
- [x] API tests and Docker image — [run 48901288544](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901288544).
- [x] Fare engine tests — [run 48901288480](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901288480).
- [x] Passenger and driver Android debug builds — [run 48901288483](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901288483).
- [x] CodeQL JavaScript and Java/Kotlin analysis — [run 48901288534](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901288534); both language jobs completed successfully and uploaded analysis results.

The latest Android debug artifact is ID `16584406303` from run `48900943259` (SHA-256 `ad4fe222bff227aefe66d187e14ce108edb8ff22d11def63f25dc9d12089316`, expires 11 March 2027). It predates this documentation commit but contains the same application code; it is unsigned and intended for device testing only.

The current PR review still has one unresolved, non-outdated CodeQL recommendation for missing certificate pinning on public Nominatim address lookup in `OpenStreetMapRoutePicker.kt`. The implementation enforces HTTPS, exact hostname and port, rejects redirects, applies bounded timeouts, checks response status and validates returned coordinates. Android's standard CA and hostname validation remain enabled. Static certificate pins are deliberately not added to a public endpoint without a maintainable certificate-rotation strategy. Keep this item open for explicit security review; successful CodeQL workflow completion does not mean zero alerts.

PR #2 remains draft, open, unmerged and currently reported mergeable. No deployment, staging migration, production release or live payment activation was performed. Migration 0032 remains unverified as applied to staging. Device acceptance, live staging health/migration-ledger verification, Firebase/Twilio configuration and delivery tests, signed-release secrets, account recovery and email/phone verification, backup/restore, independent security review, POPIA/legal and South African e-hailing readiness remain outstanding.



## Latest verification — 13 December 2026

Current PR #2 head: `8089cd5e6979806335dde7becb2370d2fb7e0241`.

All four pull-request workflows have completed successfully on this exact head:
- [x] API tests and Docker image — [run 48901824976](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901824976).
- [x] Fare-engine tests — [run 48901824941](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901824941).
- [x] Passenger and driver Android debug builds — [run 48901824997](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901824997).
- [x] CodeQL JavaScript and Java/Kotlin analysis — [run 48901825062](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48901825062); both language analysis jobs and GitHub Security uploads succeeded.

The matching Android debug artifact is `chaufr-android-debug-apks`, ID `16582998425`, 52,125,405 bytes, expires 11 March 2027. SHA-256: `9396bb0c4e8129990392631e7ae46673ab0c966430310d6b21f56827ab09fe1d`. It is an unsigned debug build for physical-device acceptance, not a production release.

The current PR review snapshot still has one unresolved, non-outdated CodeQL recommendation for missing certificate pinning on public Nominatim address lookup in `OpenStreetMapRoutePicker.kt:235`. The client enforces HTTPS, exact host and port, rejects redirects, uses bounded timeouts, checks response status and validates reverse-geocode coordinates; Android's standard CA and hostname validation remain enabled. Static pins remain intentionally avoided for this public endpoint without a maintainable certificate-rotation strategy. This item requires explicit security review before release; successful CodeQL execution does not mean zero alerts.

PR #2 remains open, draft and unmerged (currently reported mergeable). No deployment, staging migration, production release or payment activation was performed. Migration 0032 remains unverified as applied to staging. Owner acceptance gates remain: physical-device tests, live staging health and migration-ledger verification, Firebase/Twilio configuration and delivery tests, signed-release secrets, account recovery and email/phone verification, backup/restore, independent security review, POPIA/legal and South African e-hailing readiness.


## Latest verification — 14 December 2026

Current PR #2 branch head: `5942769a97a816404832b3f2799b4e7ff22c3d62`.

All four required pull-request workflows completed successfully on this exact head:
- [x] API unit tests — [run 49373597952](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49373597952), passed.
- [x] Render-path Docker image build — [run 49373597952](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49373597952), passed.
- [x] Fare-engine and PostgreSQL integration tests — [run 49373597737](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49373597737), passed.
- [x] Passenger and driver Android debug APK builds and artifact upload — [run 49373597871](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49373597871), passed.
- [x] CodeQL JavaScript and Java/Kotlin analysis, SARIF archive and GitHub Security uploads — [run 49373597895](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49373597895), both language jobs passed.

Matching Android debug artifact: `chaufr-android-debug-apks`, ID `16801635867`, 52,126,573 bytes, expires 14 March 2027. SHA-256: `7df63a0e917ab1b49d5638ca6cf97c2b5dbf4770754cc2d19dd56426afdc3645`. This is an unsigned debug artifact for physical-device testing, not a production-signed release.

The current PR review still contains one unresolved, non-outdated CodeQL Android missing-certificate-pinning thread for public Nominatim address lookup in `OpenStreetMapRoutePicker.kt:257` (alert #8). The client retains HTTPS, exact host/port restrictions, redirect rejection, bounded timeouts and standard Android CA/hostname validation. Static pins are intentionally not added to the community-operated public endpoint without a managed certificate-rotation plan. Keep this as an explicit security acceptance item; successful CodeQL completion does not mean zero alerts.

PR #2 remains open, draft and unmerged. No deployment, staging migration, production release or payment activation was performed. Migration 0032 remains unverified as applied to staging. Outstanding owner acceptance includes physical-device testing, staging health and migration-ledger verification, Firebase/Twilio configuration and delivery tests, protected signing secrets, account recovery and email/phone verification, backup/restore, independent security review, POPIA/legal and South African e-hailing readiness.


## Physical-device acceptance checklist — 14 December 2026

Added [ANDROID_DEVICE_TEST_CHECKLIST.md](ANDROID_DEVICE_TEST_CHECKLIST.md) for the passenger and driver debug APKs on a physical Android device. It covers artifact integrity, installation, passenger booking, driver eligibility/offers, trip lifecycle, GPS/maps, earnings/rewards/history, failure/security checks and remaining release gates. The checklist is a test plan only: no physical-device test is marked passed until a tester performs it and records evidence.

Checklist commit: `03dd00215a3d5661babdea8c821ba8f750407028`. No deployment, migration, PR merge or live payment activation was performed.


## Latest build verification — 14 December 2026 (SAST)

Current PR #2 head: `ec02a2533f26ba7bc889b382cdf9b1dfa145b7fc`.

- [x] API tests and Docker image — [run 49375444314](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375444314), passed.
- [x] Fare engine and PostgreSQL integration tests — [run 49375444696](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375444696), passed.
- [x] Passenger and driver Android debug APK build and upload — [run 49375444876](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375444876), passed. Artifact `chaufr-android-debug-apks`, ID `16801467741`, 52,126,567 bytes, SHA-256 `31d3c9e9a4c6328227a0b61216ea5215480e71ba26a4e08b4b44633a46b12765`, expires 14 March 2027.
- [x] CodeQL JavaScript analysis and GitHub Security upload — [run 49375438231](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375438231), passed.
- [ ] CodeQL Java/Kotlin — same run, still in progress at this check; Android build stage is running, analysis and SARIF upload have not yet completed.

The pull-request CodeQL run [49375444202](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375444202) was cancelled while a separate push-triggered CodeQL run was active. Do not treat the complete CodeQL workflow as passed until Java/Kotlin analysis on the push run finishes. The unresolved public Nominatim certificate-pinning review item remains open; a successful scan is not proof of zero findings.

The new APK artifact is an unsigned debug build for physical-device testing only. The manual checklist remains uncompleted until the passenger and driver apps are installed and tested on a physical Android device. PR #2 remains draft, open and unmerged. No Render deployment, database migration, production release or live payment activation was performed.

## CI and deployment safety configuration — 14 December 2026 (SAST)

Current PR #2 head: `fc79199f60d2ce87e8e8dee7fcfed2170da6c1a8`.

- [x] Android build workflow concurrency changed to `cancel-in-progress: false`, so a newer push does not cancel an active APK build and discard its artifact. Workflow permissions are explicitly read-only for repository contents.
- [x] Render Blueprint changed to `autoDeploy: false`. A Git push alone must not trigger a staging deployment; an owner must initiate deployment from Render.
- [x] API tests and Docker — [run 49376896043](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376896043), passed.
- [x] Fare engine/PostgreSQL — [run 49376895897](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895897), passed.
- [ ] Android debug APK build — [run 49376895501](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895501), running at this check. Previous build [run 49376401253](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376401253) passed and uploaded artifact ID `16802471803` (SHA-256 `4ef7aff30420d43304721ae3408d987139a86a16048ebde33d7f088f9409a2f4`, expires 14 March 2027); that artifact was built from the preceding application-code commit and is for debug testing only.
- [ ] CodeQL — [run 49376895917](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49376895917), queued at this check.

No staging deployment, database migration, PR merge, signed release or live payment activation was performed. The Nominatim certificate-pinning review item remains open and requires explicit security acceptance or migration to a controlled geocoding service with managed certificate rotation. Physical device acceptance remains outstanding.

## Latest verification — 14 December 2026 (Paystack configuration hardening)

Current PR #2 head: `0c8cef3fd534703b9f86202514b8d80169028328`.

- [x] Corrected Paystack webhook signing-secret validation: removed the incorrect provider-specific `whsec_` prefix requirement and now require a non-empty signing secret of at least 32 bytes. Added production-configuration regression coverage. This does not enable payments.
- [x] API unit tests and Render-path Docker image — [run 49378186472](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378186472), both jobs passed.
- [ ] Passenger and driver Android debug build — [run 49378195289](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378195289), in progress at this check.
- [ ] CodeQL — [run 49378186140](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378186140), queued at this check.
- [ ] Fare-engine/PostgreSQL workflow has not yet been reported for this exact head; the preceding head's run passed.

The current review still contains the unresolved Android certificate-pinning review item for public Nominatim address lookup. It is intentionally not marked resolved. The Android build artifact remains a debug build until a successful artifact upload is verified. PR #2 remains open, draft and unmerged. No staging deployment, database migration, production release or live payment activation was performed.

## Latest map and payment hardening — 14 December 2026

Application code head: `b606c1bd4d7fedeca14342a9be8b74de2b432fee`.

- Passenger live-trip map now reports MapLibre map-load failures instead of leaving a blank map with no explanation; its listener is removed with the view lifecycle.
- Passenger live-trip pickup and destination coordinates are now validated before constructing map points. Missing or out-of-range coordinates are omitted rather than silently becoming the default Gulf of Guinea coordinate (0,0).
- Paystack webhook-secret validation was corrected in the preceding commit `5c469451c60a5de6321a04834ae0b5205a9713bb`; its production-config regression tests passed in API CI.
- [x] API unit tests and Render-path Docker build — [run 49378750346](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378750346), passed on this code head.
- [ ] Fare-engine/PostgreSQL integration — [run 49378750161](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378750161), in progress at this check.
- [ ] Passenger/driver Android debug build — [run 49378749946](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378749946), in progress at this check.
- [ ] CodeQL — [run 49378749882](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49378749882), queued at this check.

The passenger map changes require a successful Android build and physical-device validation before acceptance. The unresolved public Nominatim certificate-pinning review item remains open. PR #2 remains draft, open and unmerged. No deployment, staging migration, live payment activation or production release was performed.

## Latest passenger map follow-up — 14 December 2026

Current application code head: `9a76f7862fe5c134c4d22aac7ba9672b087b38a6`.

- Passenger live-trip progress now projects fresh GPS onto route segments, matching the driver app's smoother calculation. GPS more than 1.5 km from the supplied route is treated as unavailable instead of showing misleading progress.
- The first Android build exposed a Kotlin state-scope compile error in the new map failure message. That error was corrected by keeping the message in the MapLibre view composable where its state is owned. Do not use the earlier failed build as release evidence.
- [x] API tests and Docker — [run 49379129538](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379129538), passed on the current code head.
- [ ] Fare engine/PostgreSQL — [run 49379144382](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379144382), running at this check.
- [ ] Android passenger/driver build — [run 49379130273](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379130273), queued at this check.
- [ ] CodeQL — [run 49379144530](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379144530), queued at this check.

The updated Android code is not accepted until the current build completes successfully and the APK artifact is uploaded. The public Nominatim certificate-pinning review remains unresolved. PR #2 remains open, draft and unmerged; no staging deployment, migration, production release or live payment activation was performed.
