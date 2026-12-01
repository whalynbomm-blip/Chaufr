# Chaufr release-readiness checklist

Status: staging work in progress. This checklist is not a production approval.

## Implemented in repository
- Passenger and Driver Android apps, API routes and owner web dashboard.
- Fare rules, trip workflow, rewards, scheduled rides, safety reports and support endpoints.
- Payment checkout/verification/webhook integration (Paystack code present; payment flag off by default).
- Paystack configuration validates mode/key pairing and blocks live enablement without explicit approval.
- CI runs API tests, fare tests, Android builds, Docker image build and CodeQL.

## Must complete before staging testing
- Create Render API staging service and configure secrets through Render only.
- Provision staging PostgreSQL, run migrations, verify backups and database health.
- Add staging API base URL as GitHub Actions secret and produce APKs with the staging URL.
- Add test-mode Paystack API secret and webhook signing secret to Render; keep payments disabled until endpoint health and webhook verification are checked.
- Configure Test Mode webhook URL `https://<render-host>/v1/webhooks/paystack`.
- Test checkout, webhook ping, successful/failed payment, duplicate webhook, refund workflow and driver activation with test credentials.
- Configure Firebase push and SMS provider for staging, then test verification and notifications.
- Verify account verification/ownership flow (email/phone verification is not yet confirmed as complete).
- Bootstrap first owner account through the one-time guarded script; follow `services/api/OWNER_BOOTSTRAP.md`.
- Confirm driver document review, owner access provisioning and secure document storage.

## Must complete before production
- Owner approval, business/payment-provider review and live-mode approval.
- POPIA privacy notice, consent, retention/deletion and incident response.
- Independent security review; confirm owner account provisioning and recovery, email/phone ownership verification, abuse/rate limiting and access controls.
- Physical Android device testing on supported OS versions and permission/battery/background behavior.
- Confirm SOS limitations and emergency support procedures; Chaufr SOS is not a replacement for emergency services.
- Verify payout destination ownership and all transfer/refund controls, reconciliation, idempotency and dispute handling.
- Production backups, monitoring, alerting, incident procedures and support operations.
- Review third-party map/geocoding/routing provider policies and quotas.

## Deployment boundaries
- Current PR is draft and unmerged; do not merge without explicit owner approval.
- No Render deployment or live Paystack connection is claimed.
- Live payments, refunds and driver payouts stay disabled until their separate approval and testing gates pass.
