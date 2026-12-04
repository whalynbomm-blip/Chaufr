

## Verification update — 4 December 2026

This section supersedes the older workflow-status snapshots above for branch head `b2283de1e6c7704144725c6d233861e45ab965c1` on `feature/mobile-backend-account-fare-fixes`.

All four required pull-request workflows have now completed successfully on that exact commit:
- [x] Passenger and driver Android debug APK build — [run 47177994436](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994436); artifact `chaufr-android-debug-apks`, ID `15762500954`, size 52,123,593 bytes, SHA-256 `a09cbdd64f679429c8c7ed9fd24223589cd694435593a518910c54ef5f1a9f8b`, expires 3 March 2027.
- [x] CodeQL JavaScript and Java/Kotlin analysis — [run 47177994589](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994589); both analysis jobs succeeded.
- [x] Fare-engine and PostgreSQL integration tests plus API container build — [run 47177994374](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994374); all steps succeeded.
- [x] API unit tests and Render-path Docker image build — [run 47177994299](https://github.com/whalynbomm-blip/Chaufr/actions/runs/47177994299); both jobs succeeded.

The Android artifact is a debug review build, not a production-signed release. Successful CodeQL workflow execution does not mean there are zero code-scanning alerts. PR #2 still has one current, unresolved Android missing-certificate-pinning review thread at `OpenStreetMapRoutePicker.kt:225` (alert #8). The endpoint is public Nominatim; the existing implementation uses standard HTTPS certificate-authority and hostname validation. Hard-coded certificate pins are intentionally not being added because public endpoint certificate rotation could break address search. This remains a documented security/release review item and must be consciously accepted or addressed before release; it is not being silently marked resolved.

The current PR #2 head remains draft and unmerged. These automated checks do not replace physical-device acceptance, Render staging health verification, Firebase/Twilio credential setup, backup/restore tests, legal review or production release approval.
