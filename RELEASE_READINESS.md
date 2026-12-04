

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
