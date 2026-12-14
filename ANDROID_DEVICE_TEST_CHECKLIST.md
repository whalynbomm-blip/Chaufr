# Chaufr Android Physical-Device Acceptance Checklist

Target device: Samsung Galaxy A26 (SM-A266B), Android 16  
Build under test: passenger and driver debug APKs from PR #2, branch `feature/mobile-backend-account-fare-fixes`, application code head `ec02a2533f26ba7bc889b382cdf9b1dfa145b7fc`.  
Artifact: `chaufr-android-debug-apks`, ID `16801467741` (52,126,567 bytes).  
Artifact SHA-256: `31d3c9e9a4c6328227a0b61216ea5215480e71ba26a4e08b4b44633a46b12765`.  
Workflow: [Android app builds run 49375444876](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49375444876). Expires 14 March 2027.

This checklist is a manual acceptance plan. None of the physical-device tests below are considered passed until a tester performs them and records the result. Use test accounts and test data only. Do not use live payments.

## 1. Build integrity and installation

- [ ] Download the APK artifact from the matching GitHub Actions run.
- [ ] Verify the downloaded artifact/checksum against the value above where the download format permits.
- [ ] Install the passenger APK and driver APK separately.
- [ ] Confirm both apps install and launch without crashing.
- [ ] Confirm app version/build identity and that both apps point to the intended staging API, not an unintended production endpoint.
- [ ] Record Android version, device model, app version, install date and tester.
- [ ] Confirm the apps request only the permissions needed for the feature being tested.

**Pass:** Both APKs install and launch; correct environment is confirmed; no unexpected permission or startup failure.

## 2. Passenger account and booking

- [ ] Register or sign in with a dedicated passenger test account.
- [ ] Confirm invalid credentials produce a safe, understandable error.
- [ ] Open Booking and confirm the map renders.
- [ ] Grant location permission and confirm the pickup location can be located; deny permission and confirm manual pickup selection remains usable.
- [ ] Search for pickup and destination addresses; confirm results are relevant and selection fills the correct fields.
- [ ] Select pickup and destination on the map and verify markers are distinguishable.
- [ ] Request a fare preview and confirm vehicle category, ride option, distance/duration and fare breakdown are displayed.
- [ ] Change vehicle category and ride option; confirm the preview updates.
- [ ] Submit a booking once and confirm a single booking is created.
- [ ] Repeatedly tap confirmation / simulate a slow response; confirm duplicate trips are not created.
- [ ] Confirm empty, identical or invalid locations are rejected with a clear message.

**Pass:** Passenger can create one valid booking, see a server-derived fare and recover cleanly from invalid input or slow network.

## 3. Driver availability and offer handling

- [ ] Sign in with a dedicated verified driver test account.
- [ ] Confirm an unapproved/unverified driver cannot go online or receive offers where approval is required.
- [ ] Confirm daily activation gating is enforced before going online or accessing new offers.
- [ ] Grant location permission and confirm GPS status is handled clearly.
- [ ] Go online and confirm availability state changes correctly.
- [ ] Create a passenger test booking and confirm only the eligible/assigned driver sees the offer.
- [ ] Confirm offer pickup/drop-off, route preview, fare and estimated earnings are displayed.
- [ ] Confirm missing route data is labelled as unavailable rather than replaced with invented route details.
- [ ] Accept an offer once and confirm the trip becomes active for the correct driver.
- [ ] Pass/reject an offer and confirm it is no longer actionable by that driver.
- [ ] Attempt repeated accept actions / slow network; confirm only one driver can accept the trip.
- [ ] Confirm driver cannot access another driver's trip or offer by changing identifiers.

**Pass:** Offer visibility and acceptance are correctly scoped to the authenticated driver; no duplicate or cross-account acceptance occurs.

## 4. Live trip lifecycle, maps and GPS

- [ ] Confirm passenger and driver see consistent trip status after acceptance.
- [ ] Confirm pickup route and destination route are displayed correctly.
- [ ] Walk/drive a short controlled test route and observe GPS updates.
- [ ] Confirm stale or missing GPS samples do not falsely advance trip progress.
- [ ] Test temporary location permission removal and restoration.
- [ ] Test loss and restoration of mobile data/Wi-Fi.
- [ ] Confirm loading, offline and route-unavailable states are understandable.
- [ ] Confirm trip status survives app backgrounding and reopening.
- [ ] Complete the trip and confirm both apps show the completed state.
- [ ] Confirm a driver cannot complete a trip that is not assigned to them.

**Pass:** Trip state remains consistent and authorized throughout; GPS/network interruptions do not create false progress or corrupt the trip.

## 5. Earnings, commission, rewards and history

- [ ] Confirm completed trip appears in driver trip history.
- [ ] Confirm fare, standard commission and driver earnings match the server calculation.
- [ ] Confirm reward-trip rules and reward ticket accrual are displayed consistently.
- [ ] Confirm reward ride commission uses the approved reward calculation.
- [ ] Confirm cancelled/failed trips do not incorrectly earn rewards or commissions.
- [ ] Confirm passenger trip history and receipt details match the completed trip.
- [ ] Refresh both apps and confirm records remain consistent.

**Pass:** History, receipts, rewards and earnings match backend records; no client-only calculation changes the authoritative amount.

## 6. Failure and security checks

- [ ] Sign out and confirm protected screens/data are no longer accessible.
- [ ] Test expired/revoked session behavior.
- [ ] Test airplane mode / API unavailable behavior without app crash or false success.
- [ ] Confirm no secret keys, database credentials or private provider tokens appear in app logs or UI.
- [ ] Confirm passenger cannot access owner-only screens or endpoints.
- [ ] Confirm driver cannot access another driver's account, trip, earnings or documents.
- [ ] Confirm no live Paystack transaction is initiated; payment activation remains disabled for this test.
- [ ] Record screenshots/logcat excerpts for failures, removing personal data and tokens before sharing.

**Pass:** Access controls remain enforced and network/security failures fail safely without exposing secrets or claiming an action succeeded.

## 7. Results log

Record one row per test session:

| Date/time (SAST) | Tester | Device / Android | APK/build | Section | Pass/fail | Issue reference / notes |
|---|---|---|---|---|---|---|
| | | | | | | |

For each failure, record exact steps, expected result, actual result, whether it is reproducible, and a redacted screenshot/log. Do not include passwords, OTPs, access tokens, personal identity documents or other secrets.

## 8. Release blockers not proven by APK testing

- [ ] Verify current Render staging `/health` and database connectivity.
- [ ] Verify migration ledger and confirm migration `0032_scheduled_reminder_delivery_retry.sql` is applied only through an approved staging deployment.
- [ ] Configure and test Firebase push and emergency SMS providers.
- [ ] Verify account email/phone ownership verification and password recovery are implemented and tested.
- [ ] Complete backup and restore test, secure document storage, monitoring and owner access review.
- [ ] Review the open public Nominatim certificate-pinning finding and document an explicit security decision.
- [ ] Complete independent security, POPIA/privacy and South African e-hailing legal/compliance reviews.
- [ ] Configure protected Android signing secrets privately before creating a signed release.
- [ ] Obtain explicit approval before deployment, live migration, live payment activation or PR merge.

**Release rule:** A green CI run and successful APK installation do not constitute release approval. All applicable acceptance gates must be evidenced and reviewed first.
