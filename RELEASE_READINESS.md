# Chaufr Release Readiness Checklist

Branch: `feature/payments-payouts-verification`
Current build gate: CI green on commit `28aa2805cbba6907c79a75d5743ba2583fefe4df`.

This checklist separates code/CI work from environment setup and real-world acceptance. A green build does not mean the service is deployed or ready for public rides.

## Automated checks

- [x] Passenger and driver Android debug builds
- [x] Fare engine tests
- [x] CodeQL security analysis
- [x] Document-review serialization regression test
- [x] Latest bank-proof verification regression test
- [x] Vehicle document expiry validation and online eligibility tests
- [x] Duplicate refund/webhook/payout safety coverage
- [x] Scheduled dispatch recovery and cancellation safeguards

## Owner / operator tasks — no production activity has been performed

- [ ] Review and apply pending database migrations in order (verify the migration ledger first; migrations 0027–0029 are present in the branch)
- [ ] Deploy API to a staging environment and set a staging-only API URL for Android builds
- [ ] Configure staging database, encryption key, and environment secrets securely
- [ ] Configure Firebase/FCM and SMS provider credentials; test delivery and opt-out/permission behavior
- [ ] Configure Google Maps/Routing key and required restrictions
- [ ] Configure document storage/encryption and retention policy
- [ ] Configure owner dashboard access and test owner authorization
- [ ] Confirm lawful POPIA privacy notice, consent, retention and incident-response procedures

## Real-device acceptance (passenger + driver phones)

- [ ] Install both debug APKs; verify icon, first launch, registration and login
- [ ] Passenger booking, fare display, request, cancellation and trip history
- [ ] Driver registration; vehicle and licence/roadworthy uploads; selfie review
- [ ] Owner approves and rejects documents; verify driver availability gating
- [ ] Driver online/offline, offer receive/accept/decline, pickup, start and completion
- [ ] GPS updates, map route, background tracking and passenger ETA accuracy
- [ ] Scheduled and recurring rides, reminders and dispatch recovery
- [ ] SOS, trusted contacts, contact verification, trip sharing, report/block
- [ ] Support ticket creation, owner reply and passenger/driver follow-up
- [ ] Rewards, ratings and correct commercial-rule calculations
- [ ] Network loss, app force-close, battery restrictions, permissions and recovery

## Payments — explicitly deferred and disabled

- [ ] Test Paystack in sandbox only after staging acceptance
- [ ] Validate checkout/webhook idempotency and refund reconciliation
- [ ] Validate payouts with provider test accounts and reconciliation
- [ ] Obtain explicit owner approval before production credentials or live payment enablement

## Launch blockers / known limits

- Account recovery and phone/email ownership verification need a production-ready delivery and verification workflow.
- ETA/live routing needs real-device and staging validation; current ETA must not be marketed as traffic-perfect.
- No physical-device testing, production deployment, live payment, or external emergency-service integration is claimed complete.
- Manual document review is not authoritative licensing/identity verification.
- Complete legal, privacy, security, backup/restore, monitoring and operational support review before public launch.

## Release decision

Do not merge this draft PR, deploy production, or activate payment flows until the owner has reviewed the above gates and explicitly approved the release stage.
