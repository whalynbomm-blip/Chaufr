# Chaufr payment gateway setup (Paystack)

## Integration status
- Paystack Checkout initialization and backend verification are already implemented in `services/api/src/financial-identity-service.mjs`.
- Authenticated checkout endpoint: `POST /v1/payments/checkout`.
- Webhook endpoint: `POST /v1/webhooks/paystack`.
- The backend validates the signed webhook, re-verifies a successful charge with Paystack, checks the intent/reference/amount/currency, and records idempotently.
- Passenger trip payments and the R30 daily driver activation payment are supported.
- Payments, refunds and payouts remain disabled by default. This is deliberate until the owner configures keys and explicitly approves enabling them.

## Zero-cost integration testing (no real charges)
1. Create/sign in to a Paystack account and use **Test Mode**. Complete the account setup required to access the developer dashboard.
2. In Paystack Dashboard, go to **Settings → API Keys & Webhooks** and copy the **Test Secret Key**. Never paste it in GitHub, source code, app builds, screenshots, or this chat.
3. In the staging host's environment/secrets settings (Render), set:
   - `PAYSTACK_SECRET_KEY` = test secret key (server-side only)
   - `CHAUFR_PAYMENTS_ENABLED` = `false` initially; change to `true` only after owner-approved sandbox test readiness
   - `PAYSTACK_CALLBACK_URL` = staging passenger checkout-return URL (optional; can be omitted until the app callback screen is implemented)
4. Set the **Test Mode Webhook URL** to `https://<staging-api-host>/v1/webhooks/paystack` in Paystack. Configure the test-mode webhook, not the live-mode one.
5. For Paystack's legacy webhook signature, the backend uses HMAC-SHA512 with the API secret. If Paystack sends its timestamped `t=...,v1=...` signature format, configure `PAYSTACK_WEBHOOK_SECRET` to the webhook signing secret in the Render secret store.
6. Never use live keys for tests. Verify a success, decline/failure, webhook retry/duplicate, wrong amount/currency, cancellation, and late-payment-after-cancellation scenario. Confirm the ledger and owner reconciliation views.

## Required secrets/configuration
- `PAYSTACK_SECRET_KEY`: Test key for staging; live key only after the launch review.
- `PAYSTACK_WEBHOOK_SECRET`: only when the dashboard's timestamped webhook signature scheme is configured/used.
- `CHAUFR_PAYMENTS_ENABLED`: explicit feature flag. Must remain `false` during setup and until the owner explicitly authorizes sandbox payment testing.
- `PAYSTACK_CALLBACK_URL`: optional checkout return URL. The webhook is the authoritative confirmation; callback return is not proof of payment.

## Safety rules
- Secret keys only in host secret/environment settings, never in Android, GitHub, or logs.
- The Android client must never mark a payment successful based on the return URL or user action. Only the verified webhook changes the payment state.
- Checkout amounts are calculated/read by the API from the trip or activation record, not trusted from the client.
- Do not switch to live mode or accept real money until staging, accounting reconciliation, refunds, access controls, privacy/security review and owner approval are complete.
- Payments are disabled by default in code. Adding keys alone must not enable charges.

## Current owner-only setup needed
- Provision the Paystack account and retrieve test credentials.
- Provision the staging API host and HTTPS URL.
- Add test secrets to the staging host's secret store and configure the Paystack test webhook.
- Approve enabling the payment flag for sandbox testing only after the staging URL and test keys are ready.
