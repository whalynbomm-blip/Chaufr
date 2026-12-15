# Chaufr release-readiness checklist

## Current audit snapshot — 14 December 2026

This section is authoritative for the current feature branch. Older dated snapshots below are retained as history and may describe earlier code.

- Current branch: `feature/mobile-backend-account-fare-fixes`; latest reviewed commit: `2417305bb6ccca4bae745d5a76067551e96d952d`.
- PR #2 remains open, draft and unmerged.
- API unit tests and Docker image build passed on the latest commit: [run 49394167262](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49394167262).
- Fare-engine/PostgreSQL tests passed on the latest commit: [run 49394167289](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49394167289).
- Android build and CodeQL workflows have not yet produced confirmed completed results for this exact commit; pending or missing checks are not passes.
- Payment checkout creation is serialized with a PostgreSQL advisory lock. Existing pending intents are reused only while their checkout is unexpired. An expired or ambiguous pending intent blocks another checkout until reconciliation, reducing duplicate-charge risk. Regression tests cover concurrent requests, ambiguous provider initialization and expired pending intents.
- Migrations `0033`–`0036` are committed and documented. Migration `0036` applies RLS across the active schema and revokes PUBLIC/client-role access to tables, sequences and functions, including default privileges. Their application to live staging and resulting RLS/role grants have not been verified.
- Android address search/reverse geocoding uses the Chaufr API proxy rather than calling public Nominatim directly. The API's public Nominatim upstream still has no static certificate pin; decide on a managed provider or documented risk acceptance before production.
- New migration `0036` adds active-schema RLS and table/sequence/function privilege lockdown, with PostgreSQL integration assertions. CI for the latest commit is pending; this code change is not yet verified by a completed CI run.
- No staging deployment, live database migration, payment activation, PR merge or production release was performed during this audit.
- Remaining release gates include live staging health/migration/RLS checks, payment reconciliation operations, physical-device acceptance, account recovery and email/phone ownership verification, Firebase/Twilio delivery, signed APK setup, backup/restore evidence, privacy/legal review and full end-to-end testing.


Status: staging work in progress. This checklist is not a production approval.

## Current verification snapshot — 14 December 2026

Pull request #2 head: `8a89b4d5ced90e11edfb1e0dd99be7e491b5d8c4`. PR remains open, draft and unmerged.

- API unit tests and Docker build: PR [run 49371961993](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371961993) and push [run 49371953572](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371953572) — both jobs passed on this exact head.
- Fare-engine/PostgreSQL tests: PR [run 49371961679](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371961679) — passed.
- Passenger and driver Android debug APK build: PR [run 49371961856](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371961856) — passed.
- CodeQL: PR [run 49371961978](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371961978) and push [run 49371953353](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49371953353) — JavaScript analysis passed on the push run; Java/Kotlin analysis and PR CodeQL jobs were still running at this snapshot. Do not treat CodeQL as a completed pass until all jobs and uploads finish.
- The scheduled-reminder timestamp precision fix is included in this head and covered by API tests.

The public Nominatim certificate-pinning review item remains open. Do not add a hard-coded pin without a maintainable certificate-rotation strategy.

## Fresh code change — 14 December 2026

- Public `POST /v1/fare-quotes` now uses the existing bounded route-request limiter, matching route preview protection.
- Added an HTTP regression test: 30 requests are accepted within the configured window and the next request receives HTTP 429.
- Code commits: [d6c53af](https://github.com/whalynbomm-blip/Chaufr/commit/d6c53affb19ca45e29ec1221532c948b0c690b51) and [c839474](https://github.com/whalynbomm-blip/Chaufr/commit/c839474dcb74ea03812c17f4007238c854955f92).
- Documentation refresh: [67e28e4](https://github.com/whalynbomm-blip/Chaufr/commit/67e28e46d59282d0657c14b8a6166d9c0c732068).

## Implemented in repository

- Passenger and Driver Android apps, API routes and owner web dashboard.
- Fare rules, trip lifecycle, rewards, scheduled rides, Safety Shield reports and support endpoints.
- Recurring-ride date inputs reject impossible calendar dates, invalid ranges, ranges over 180 days, malformed weekdays and invalid pickup times before database writes; regression tests cover invalid inputs.
- Paystack checkout/verification/webhook integration; payment activation remains disabled by default.
- Manual owner approval for driver documents; public registration cannot create owner accounts.
- PostgreSQL migrations through 0032 in source control; migration 0032 adds leased retryable scheduled-reminder delivery.
- Migration 0031 contains RLS enablement and direct-client-grant revocation for public tables. Automated migration tests do not prove live staging RLS enforcement.
- CI for API tests, fare tests, Android builds, Docker image and CodeQL.

## Remaining before staging acceptance

- Owner verifies Render and Supabase staging configuration and live API `/health` database connectivity.
- Confirm the deployed database migration ledger. Migration 0032 is committed but its application to staging is not verified; apply only during an explicitly approved staging deployment.
- Verify the staging API URL used by Android builds and keep all test data synthetic.
- Configure Firebase credentials and test passenger/driver push delivery.
- Configure an SMS provider and test verification/emergency notification delivery.
- Securely provision the owner account and verify document access boundaries.
- Implement and test account ownership verification and account recovery; these are not yet implemented in the reviewed authentication service.
- Test scheduled dispatch, reminders, recurring rides and recovery behavior in staging.
- Install and physically test both debug APKs on supported Android devices, including location, background GPS, notifications, map rendering, route refresh and network interruption.
- Verify backup/restore approach; do not assume free-tier automatic backups exist.

## Remaining before production

- Signed passenger and driver release APKs. Owner must generate and store the Android keystore and configure protected GitHub Actions secrets: `CHAUFR_ANDROID_KEYSTORE_BASE64`, `CHAUFR_ANDROID_KEYSTORE_PASSWORD`, `CHAUFR_ANDROID_KEY_ALIAS`, and `CHAUFR_ANDROID_KEY_PASSWORD`.
- Review and disposition the outstanding public Nominatim certificate-pinning finding. Do not add brittle hard-coded pins without a maintainable certificate-rotation strategy.
- Shared/distributed rate limiting, trusted-proxy policy, monitoring, alerting and operational abuse testing. Authentication throttling currently uses bounded in-memory counters per API process; verify trusted-proxy handling and replace process-local counters before horizontal scaling.
- Independent security review, role-boundary/IDOR testing, owner recovery and secure document-storage/retention review.
- POPIA privacy notice, consent, retention/deletion, data-subject request and incident-response approval.
- Reliable production hosting, managed backups and restore drill, support operations, and compliant map/geocoding/routing capacity.
- South African e-hailing/legal and payment-provider readiness review.
- Paystack sandbox checkout, webhook, refund and payout testing; keep live payments disabled until separately approved.
- Full end-to-end acceptance, owner approval and launch decision.

## Deployment boundaries

- PR #2 remains draft, open and unmerged.
- Do not merge, deploy, apply staging migrations, or activate live payments without the owner's explicit approval.
- SOS is not an emergency dispatch service.
- Preserve approved Chaufr commercial rules: R30 daily driver activation, no ordinary-trip percentage commission, 5% reward-ride commission, and 50% of reward-ride platform commission paid to the driver.

## Historical verification notes

Earlier dated snapshots below are retained as historical evidence. They do not supersede the current verification snapshot above.

## Fresh verification — 13 December 2026

Latest application/code head: `cf409e324d2eb764df1c8709f2291abdeb42e51d`.

All four pull-request workflows completed successfully on this exact head:
- API unit tests and Docker build: [run 49067432295](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49067432295) — both jobs passed.
- Fare engine/PostgreSQL integration: [run 49067432285](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49067432285) — passed.
- Passenger and driver Android debug APK build and artifact upload: [run 49067432296](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49067432296) — passed.
- CodeQL JavaScript and Java/Kotlin: [run 49067432297](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49067432297) — both analysis jobs and GitHub Security uploads passed.

The migration test now checks that the migration sequence through 0032 can be applied twice and that expected schema objects and migration-ledger entries exist in its test schema. It is a migration/idempotence smoke test, not proof that production or staging RLS policies are correctly enforced. Migration 0032 is still not verified as applied to the live staging database. The public Nominatim certificate-pinning review item remains unresolved; successful CodeQL workflows do not mean zero alerts.

## Fresh verification — 14 December 2026

Latest application/code head: `fc16a5dd8ffa5c6e86f69b3179301e92061579ba`.

- API unit tests and Docker build passed on this exact head: [run 49359073680](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49359073680) — both jobs passed. This includes recurring-ride validation for impossible calendar dates, invalid date ranges, more-than-180-day ranges, malformed weekdays, and invalid pickup times.
- Fare engine/PostgreSQL integration passed on the preceding test head `055feff06892a5b86e691e0d3154ced420ef7ed7`: [run 49358860643](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49358860643).
- Passenger and driver Android debug build passed on the preceding test head: [run 49358860574](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49358860574).
- CodeQL on the latest head: JavaScript analysis passed; Java/Kotlin analysis was still running at the time of this update: [run 49359073670](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49359073670).

These checks are branch CI, not staging or production acceptance. The public Nominatim certificate-pinning review item remains unresolved; successful CodeQL workflow completion does not mean zero alerts. Staging RLS enforcement and migration 0032 application are not verified.

## Verified on the current application code

- Passenger and driver Android debug APKs built successfully on commit `f37376cc4650c888bd9bd908036d537ef8bd3258`: [GitHub Actions run 48854510874](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510874). Artifact: `chaufr-android-debug-apks`, ID `16560017081`, expires 11 March 2027. SHA-256: `745dc2cf19a2f8be6bc96a1c68e40f65d3038ef39aa6f8282f95c9d120893070`.
- API tests and Docker build passed on that commit: [run 48854510849](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510849).
- Fare-engine tests passed on that commit: [run 48854510839](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510839).
- CodeQL JavaScript and Java/Kotlin passed on that commit: [run 48854510816](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48854510816).
- The subsequent documentation-only head is `b3868358e31952a395d061ecad13638b1b1e87e8`. API tests and Docker passed on it: [run 48900698133](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900698133). CodeQL run [48900698154](https://github.com/whalynbomm-blip/Chaufr/actions/runs/48900698154) was still running at the time of this update.
- These are debug APKs for owner testing, not signed production releases. Successful CodeQL workflow completion does not imply zero alerts. One current unresolved CodeQL review thread concerns certificate pinning on public Nominatim address lookup; do not add brittle hard-coded pins without a maintainable certificate-rotation strategy.

## Implemented in repository

- Passenger and Driver Android apps, API routes and owner web dashboard.
- Fare rules, trip lifecycle, rewards, scheduled rides, Safety Shield reports and support endpoints.
- Recurring-ride date inputs now reject impossible calendar dates (for example, 30 February) before database writes; a regression test covers the invalid-date case.
- Paystack checkout/verification/webhook integration; payment activation remains disabled by default.
- Manual owner approval for driver documents; public registration cannot create owner accounts.
- PostgreSQL migrations through 0032 in source control; migration 0032 adds leased retryable scheduled-reminder delivery.
- Migration 0031 contains the RLS enablement and direct-client-grant revocation changes for the 37 public tables. The current release evidence does not establish that every policy was exercised against the live staging database; staging RLS enforcement remains an explicit verification gate.
- CI for API tests, fare tests, Android builds, Docker image and CodeQL.

## Remaining before staging acceptance

- Owner verifies Render and Supabase staging configuration and `/health` database connectivity.
- Confirm the deployed database migration ledger. Migration 0032 is committed but its application to staging is not verified; apply only during an approved staging deployment.
- Verify staging API URL used by Android builds and keep all test data synthetic.
- Configure Firebase credentials and test passenger/driver push delivery.
- Configure optional SMS provider and test verification/emergency notification behavior.
- Securely provision the owner account and verify document access boundaries.
- Test account ownership verification and account recovery; these are not yet implemented in the reviewed authentication service.
- Test scheduled dispatch, reminders, recurring rides and recovery behavior in staging.
- Install and physically test both debug APKs on supported Android devices, including location, background GPS, notifications, map rendering, route refresh and network interruption.
- Verify backup/restore approach; do not assume free-tier automatic backups exist.

## Remaining before production

- Signed passenger and driver release APKs. Owner must generate and store the Android keystore and configure protected GitHub Actions secrets: `CHAUFR_ANDROID_KEYSTORE_BASE64`, `CHAUFR_ANDROID_KEYSTORE_PASSWORD`, `CHAUFR_ANDROID_KEY_ALIAS`, and `CHAUFR_ANDROID_KEY_PASSWORD`.
- Shared/distributed rate limiting, trusted-proxy policy, monitoring, alerting and operational abuse testing.
- Authentication throttling currently uses bounded in-memory counters per API process. The network-level key uses the socket peer address; behind a reverse proxy this may represent a shared proxy address rather than an individual client. Before production or horizontal scaling, validate trusted-proxy handling and replace process-local counters with a shared limiter so traffic across instances is enforced consistently.

- Independent security review, role-boundary/IDOR testing, owner recovery and secure document-storage/retention review.
- POPIA privacy notice, consent, retention/deletion, data-subject request and incident-response approval.
- Reliable production hosting, managed backups and restore drill, support operations, and compliant map/geocoding/routing capacity.
- South African e-hailing/legal and payment-provider readiness review.
- Full end-to-end acceptance, owner approval and launch decision.

## Deployment boundaries

- PR #2 remains draft, open and unmerged.
- Do not merge, deploy production, apply staging migrations, or activate live payments without the owner's explicit approval.
- Paystack and driver payouts remain disabled until separate sandbox verification and launch approval.
- Preserve approved Chaufr commercial rules: R30 daily driver activation, no ordinary-trip percentage commission, 5% reward-ride commission, and 50% of reward-ride platform commission paid to the driver.
- SOS is not an emergency dispatch service.

## Latest verified build and security status — 14 December 2026

Application code head: `970fcc9d3445ae6592ce1ad207787fb1ceab2223`.

All four pull-request workflows and both push workflows completed successfully on this exact application-code head:
- [x] API tests and Docker image — PR [run 49369691492](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369691492); push [run 49369676887](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369676887).
- [x] Fare-engine/PostgreSQL tests — PR [run 49369691520](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369691520).
- [x] Passenger and driver Android debug APK builds — PR [run 49369691470](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369691470); push [run 49369676541](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369676541).
- [x] CodeQL JavaScript and Java/Kotlin — PR [run 49369691440](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369691440); push [run 49369676487](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49369676487). Both language jobs completed and uploaded analysis results.

The matching PR debug APK artifact is `chaufr-android-debug-apks`, ID `16797983564`, 52,126,577 bytes, expires 14 March 2027; SHA-256 `71561673428666414388f07015c6b2a62b27ab49645832739dc47fc4bef034c9`. It is an unsigned debug artifact for physical-device acceptance, not a signed production release.

The passenger Nominatim lookup still has an unresolved CodeQL review recommendation for certificate pinning. The implementation enforces HTTPS, exact host and port, rejects redirects, applies bounded timeouts, checks HTTP status and validates returned coordinates; Android's normal CA and hostname validation remain enabled. Static certificate pins are intentionally not added to this public endpoint without a maintainable certificate-rotation strategy. Successful CodeQL workflow completion means analysis completed; it does not mean zero security alerts.

The signed-release workflow is present but has not been run. It requires the owner's private Android keystore and four protected GitHub secrets. Do not commit or share signing material. Debug APK CI does not prove signed-release configuration works until the owner configures the secrets and explicitly starts the release workflow.

Migrations 0030–0032 remain source-controlled. No evidence here confirms that 0030/0031 RLS and privilege revocations or migration 0032 have been applied and tested against the live staging database. No Render deployment, staging migration, PR merge, production release or payment activation was performed. Physical-device tests, live staging health and migration-ledger checks, Firebase/Twilio delivery, account recovery and phone/email verification, backup/restore, independent security review, POPIA/legal and South African e-hailing readiness remain outstanding.
