# Chaufr staging deployment runbook

This runbook is for the staging API only. Use synthetic test accounts and test data; do not enable live payments or store real passenger/driver data.

## Render service settings

For the Render web service `chaufr-api-staging`, use:

- Runtime: Docker
- Root Directory: `services/api`
- Dockerfile Path: `./Dockerfile` (relative to Root Directory)
- Docker Context Directory: `.` (relative to Root Directory)
- Health Check Path: `/health`
- Branch: `feature/mobile-backend-account-fare-fixes`

If the existing service has stale paths, update these settings manually in Render's Settings > Build & Deploy, save, and redeploy.

## Required environment variables

Add the following in Render's Environment page. Never put secret values in GitHub or share them in chat.

| Key | Value guidance |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | Render assigned port, typically `10000`; service code also defaults to 3000 |
| `CHAUFR_PAYMENTS_ENABLED` | `false` |
| `FARE_CURRENCY` | `ZAR` |
| `DB_SSL` | `true` |
| `DATABASE_URL` | Supabase PostgreSQL connection URI, preferably Session Pooler for Render IPv4 |
| `VEHICLE_DATA_ENCRYPTION_KEY` | Base64 encoding of a random 32-byte key; generate locally with `openssl rand -base64 32` |
| `DOCUMENT_ENCRYPTION_KEY` | A different Base64 32-byte key, generated separately |
| `FARE_QUOTE_SIGNING_SECRET` | Long, random secret value |

Optional integrations (configure only when ready):

- Firebase push: set `FIREBASE_SERVICE_ACCOUNT_JSON` to the service-account JSON in Render's secret environment. Android Firebase client values are separate GitHub Actions secrets: `FIREBASE_API_KEY`, `FIREBASE_APP_ID`, `FIREBASE_PROJECT_ID`, and `FIREBASE_SENDER_ID`.
- Twilio SMS: configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and `SMS_VERIFICATION_SECRET` together. The verification secret must be at least 32 bytes. The API rejects partial Twilio configuration.
- Android builds: set protected GitHub Actions secret `CHAUFR_API_BASE_URL` to the actual Render HTTPS URL after confirming the service hostname. The workflow fallback uses the hostname implied by the Render service name.

Keep payment provider keys absent and payments disabled during staging setup.

## Deployment verification

After deployment, open `https://<your-render-service-host>/health`.

- HTTP 200 with `status: "ok"` and database `connected`: API and DB connection are healthy.
- `status: "degraded"` with database `not_configured`: container is running but DATABASE_URL is absent.
- A 5xx or failed deploy: inspect Render deploy logs; do not paste secrets into support/chat.

The `/health` handler runs `SELECT 1` when the database is configured, so it checks DB connectivity as well as API process status.

## Current status / safety gates

- Historical staging notes recorded migrations 0001–0031 as applied, but that ledger has not been rechecked in this audit. Migrations 0032–0034, including shared rate limits and the rate-limit table RLS/privilege hardening, are not confirmed applied. Verify the live migration ledger and role grants before relying on these controls.
- Render service deployment, current `/health` status and real device-to-API ride flow are not verified in the current GitHub-only work. Confirm the actual Render hostname and database-connected health response before device acceptance.
- Paystack remains disabled. No live charges or payouts are approved.
- Before production, perform owner provisioning, account verification/recovery, security review, backup/restore rehearsal, POPIA review, monitoring, and full passenger/driver acceptance testing.
