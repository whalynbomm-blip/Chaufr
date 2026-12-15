# Chaufr core completion checklist

Status reviewed 14 December 2026 on `feature/mobile-backend-account-fare-fixes`, audited code head `666da0ade574f207c51aa16de754f34c36397db8`; subsequent commits through `8e6745ba79238cff1178c5718bbca491db6c2fcd` update documentation only. API tests/Docker and fare-engine/PostgreSQL checks passed on the preceding code head; Android build and CodeQL results for the latest code head must be checked in GitHub Actions before calling them passed. Code marked complete means implemented in the repository; it does not mean physical-device or production acceptance has passed.

Payment gateway activation is deliberately reserved for the final stage. Android builds default to `chaufrPaymentsEnabled=false`; server payments remain disabled unless separately and explicitly configured.

## 1. Passenger app
- [x] Immediate booking and server-calculated fare request.
- [x] Active trip status and driver-location refresh.
- [x] Passenger trip cancellation and trip history.
- [x] Rewards balance and ticket history.
- [x] One-off and recurring scheduled ride creation, listing and cancellation.
- [x] Trusted-contact add/list/remove management.
- [x] Completed-trip rating and support ticket creation.
- [ ] Physical-device acceptance: MapLibre/OpenStreetMap tiles, pickup/destination selection, address search, route geometry, GPS updates, booking, cancellation, rewards and receipts.

## 2. Driver app
- [x] Online/offline presence and foreground location service.
- [x] Incoming trip offers, accept/pass, start and complete trip.
- [x] Driver profit and preference settings.
- [x] Authenticated server-backed earnings and recent completed-trip history.
- [x] Scheduled pickup time on offers/current trips.
- [x] Trusted-contact management, trip rating and support ticket creation.
- [ ] Physical-device acceptance: background GPS, notifications, assigned-offer map, pickup, trip lifecycle and recovery after app/network interruption.

## 3. Safety Shield
- [x] SOS event recording and in-app participant/trusted-account alerts.
- [x] Trusted-contact management and expiring live trip-sharing links.
- [x] Route-deviation and unusual-stop heuristics.
- [x] Report/block and owner moderation workflows.
- [x] South African emergency dialer shortcuts (112, 10111 and 10177).
- [ ] Configure FCM and verify delivery on devices.
- [ ] Configure optional SMS and verify delivery/opt-out behavior.
- [ ] Verify contact ownership and real-device SOS/trip-sharing flows.
- Note: SOS does not dispatch emergency services.

## 4. Scheduled rides
- [x] One-off and recurring weekday ride APIs.
- [x] Passenger scheduled/recurring booking list and cancellation.
- [x] Recurring occurrence materialization and worker.
- [x] Passenger pickup reminder event and driver-visible scheduled pickup time.
- [ ] Verify timezone, timing, worker restart/recovery and notification delivery in staging/devices.

## 5. Driver verification
- [x] Encrypted identity/licence/vehicle document upload workflow.
- [x] Owner review queue with approve/reject controls and reasons.
- [x] SA driver's licence and selfie requirements for manual review; PrDP is not an initial application gate.
- [x] Driver online access gated by required profile/vehicle/document checks.
- [ ] Secure document-storage, access, consent and retention review.
- [ ] Manual review is not an authoritative Home Affairs/licence-authority authenticity check.

## 6. Owner dashboard
- [x] Driver and vehicle verification workflows.
- [x] Safety report moderation.
- [x] Support inbox and owner replies inside authenticated dashboard area.
- [x] Fare and operational controls.
- [ ] Provision owner access securely; verify role boundaries, audit events and full support/approval workflows in staging.

## 7. Backend and database
- [x] Authenticated driver earnings and recent-trip endpoint.
- [x] Passenger history includes persisted payment status.
- [x] Scheduled reminder persistence and dispatch.
- [x] Bounded process-local fallback limiter for isolated development/test servers.
- [x] Shared PostgreSQL-backed rate limiting for login, registration, route previews, trusted-contact SMS, Paystack webhooks and public geocoding across API instances (migration 0033 plus API limiter configuration).
- [x] Migration 0031 contains RLS enablement and direct-client-grant revocation for the 37 public tables.
- [ ] Migration 0032 (`scheduled_reminder_delivery_retry`) is committed but staging application has not been verified; apply only after owner approval and confirm the migration ledger.
- [ ] Re-verify live staging RLS policy behavior and migration ledger; repository migration tests do not prove live database enforcement.
- [ ] Finish account recovery and phone/email ownership verification.
- [ ] Verify migrations 0033–0034 on staging and confirm shared limits across multiple deployed API instances plus RLS/privilege restrictions on the rate-limit table.
- [ ] Add production monitoring and stronger operational abuse controls.
- [ ] Verify migration ledger consistency, backup/restore strategy and a restore drill.
- [ ] Confirm the Render staging service deploys from the configured branch and reports `/health` with database connected. Current Render health has not been verified in this GitHub-only work.

## 8. Notifications
- [x] FCM device registration and trip-notification plumbing.
- [x] Scheduled pickup reminder event.
- [ ] Configure Firebase service account and test push delivery on passenger/driver devices.
- [ ] Configure optional Twilio credentials and test emergency SMS delivery to non-Chaufr contacts.

## 9. Automated verification — latest recorded run for commit f39af6c
- [x] API tests and Docker image: [49379275375](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379275375) passed.
- [x] Fare-engine/PostgreSQL tests: [49379275465](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379275465) passed.
- [x] Passenger and driver Android debug APK builds and artifact upload: [49379275456](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379275456) passed. These are debug/test APKs, not signed production releases.
- [x] CodeQL JavaScript and Java/Kotlin analyses and GitHub Security uploads: [49379275391](https://github.com/whalynbomm-blip/Chaufr/actions/runs/49379275391) passed.
- [x] Removed the direct Android-to-Nominatim address lookup path; address search/reverse geocoding now goes through the Chaufr API. The outdated Android certificate-pinning review thread was resolved. The API still uses the public Nominatim endpoint without a static pin; managed geocoding or explicit security review remains a production decision. CI success does not mean zero security alerts.
- [ ] Complete end-to-end passenger-to-driver staging tests, concurrency/failure-path tests and physical Android acceptance.

## 10. Release preparation
- [x] Environment-backed Android release-signing configuration added.
- [x] Manual/tag-triggered signed-release workflow added; payments are forced off in this workflow.
- [ ] Owner generates and securely stores private keystore and configures the four protected GitHub Actions secrets required by the workflow.
- [ ] Build, install and verify signed passenger and driver release APKs.
- [ ] Complete privacy/legal/security review, monitoring, incident contacts and launch approval.

## 11. Payments — last
- [x] Android checkout/activation UI disabled by default.
- [ ] After core acceptance, configure Paystack sandbox and test checkout, signed webhooks, idempotency, refunds, transfers and reconciliation.
- [ ] Obtain explicit owner approval before production credentials or live payment enablement.
- Never set `CHAUFR_TEST_BYPASS_ACTIVATION=true` outside `NODE_ENV=development`; never enable it in production.

## 12. Operations and privacy
- [x] Staging acceptance matrix, incident-response runbook and privacy/data-retention checklist drafted.
- [x] CodeQL workflow and Dependabot configuration added.
- [ ] Owner/legal review of POPIA notice, consent, retention, data-subject requests and incident response.
- [ ] Verify backups, restore drill, monitoring, alert thresholds and access audit trail.
- [ ] Approve a compliant, scalable OpenStreetMap tile/geocoding/routing hosting plan; public community endpoints are not unlimited production infrastructure.

## Release decision

PR #2 remains a draft and unmerged. Do not merge, deploy production, or activate payment processing until owner review and the acceptance gates above are complete. Preserve approved fares, R30 daily activation as the ordinary-trip platform charge, zero ordinary-trip percentage commission, 5% reward-ride commission, 50% reward-ride payout rule and matching behavior.
