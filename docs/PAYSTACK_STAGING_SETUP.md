# Chaufr Paystack staging integration

This repository contains a Paystack checkout integration. Payments are disabled by default; do not enable them before staging tests and owner approval.

## Staging environment variables (Render API only)

- `PAYSTACK_MODE=test`
- `PAYSTACK_SECRET_KEY`: test secret from Paystack dashboard; enter only in Render's secret environment-variable UI.
- `CHAUFR_PAYMENTS_ENABLED=false` initially; enable only after staging setup and validation.
- `PAYSTACK_CALLBACK_URL`: optional HTTPS callback route/page for the hosted checkout return.
- `PAYSTACK_WEBHOOK_SECRET`: the test-mode webhook signing secret from Paystack's dashboard (starts with `whsec_`). Keep the legacy secret-key signature verification enabled during transition; the service supports both header formats.

Never store secret keys in GitHub files, Actions variables, APK configuration, issue comments, or ChatGPT. Public key is not a substitute for server secret. Do not use live keys during staging.

## Paystack dashboard setup

After the staging API has a public HTTPS URL, set the webhook URL in Paystack Test Mode to:

`https://<render-service-host>/v1/webhooks/paystack`

Generate the **Test Mode Webhook Signing Secret** in Paystack Dashboard → Developers/API Configuration → Webhook signing secrets. Save it as `PAYSTACK_WEBHOOK_SECRET` in Render's secret environment settings. Do not paste it in GitHub or chat. The API supports the timestamped `Paystack-Signature` and legacy `X-Paystack-Signature` header while transition is in progress. Keep the API secret key on the server for transaction initialization and verification.

## Flow

1. Passenger or driver app requests authenticated `POST /v1/payments/checkout` from Chaufr API.
2. API calculates amount from stored trip fare or the fixed driver activation charge, then initializes Paystack transaction.
3. App opens returned hosted checkout URL.
4. Paystack calls `POST /v1/webhooks/paystack`; API verifies signature and independently verifies successful transaction with Paystack before changing payment records.
5. Payment events and ledger updates are idempotent; webhook retries are expected.

## Launch safeguards

- Live mode is rejected unless `CHAUFR_LIVE_PAYMENTS_APPROVED=true` is explicitly set.
- Paystack mode and secret-key prefix must match.
- Feature flag remains off by default.
- Test only with Paystack test credentials and test cards.
- Live payments, refunds and driver payouts require separate launch review, staging verification and explicit owner approval.
