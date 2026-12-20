# Account verification and password recovery

**Status: partially implemented; provider delivery and authorization enforcement remain blocked. Do not represent an account as email- or phone-verified until the full flow is tested.** The current authentication service creates a session immediately after registration. It does not prove mailbox/phone ownership and does not provide password reset. This document is a security specification and release gate, not evidence that these flows are live.

## Required behavior

### Registration and verification
- Create accounts in an explicitly unverified state; do not use a supplied email address or phone number as proof of identity.
- Generate cryptographically random, single-use verification secrets. Store only a keyed hash or cryptographic hash of each secret, never the raw secret.
- Bind each challenge to user, channel, destination, purpose, creation time and expiry. Enforce one-time use atomically in PostgreSQL.
- Use short expiry (email: 30 minutes; SMS OTP: 5 minutes), attempt limits, resend cooldowns and per-account/per-destination/IP throttles. Never reveal whether an account exists.
- Verify the destination before allowing it to be used for account recovery, payout changes or trusted-contact functions.
- Require re-verification when a user changes email or phone. Keep the old verified destination until the new one is confirmed, then notify the old destination.
- Do not let an unverified driver go online, accept offers or complete onboarding approval.

### Password recovery
- Return the same public response for known and unknown identifiers.
- Generate at least 32 bytes of CSPRNG entropy; store only a hash; single-use, short-lived (15 minutes), purpose-bound and user-bound.
- Do not send passwords or bearer sessions by email/SMS. Never log reset links, OTPs or raw tokens.
- Rate-limit issue and verify attempts, invalidate superseded tokens, and prevent token reuse/races with a conditional database update.
- On successful reset, update the scrypt password hash and revoke **all** active sessions in the same transaction. Notify the account's verified destination.
- Require current-password or step-up verification for changing security-sensitive account details.
- Provide an audited support-assisted recovery path; staff must not be able to view or set a user's password.

## Implementation acceptance tests
- Expired, malformed, wrong-purpose, wrong-user, superseded and already-used tokens fail.
- Two concurrent attempts to consume one token produce exactly one success.
- Responses do not disclose whether an email/phone/account exists.
- Throttling covers issue, resend, verify and reset operations.
- Password reset revokes all sessions, including the session that requested it.
- Email/phone change cannot replace a verified destination without confirmation.
- Driver and owner authorization gates remain enforced after verification changes.
- Delivery provider timeout/failure leaves a retryable, auditable state and does not mark a destination verified.

## Provider and release gate
The delivery adapter must be provider-neutral and fail closed when no provider is configured. Do not ship a pretend-success SMS/email adapter. Configure sender identity, credentials, callback/webhook authentication, delivery status handling and production rate limits through the deployment secret manager; never commit credentials. Test delivery, bounce/failure, replay and abuse in staging before enabling public registration or recovery.

## Current Chaufr status
- Existing password hashing, opaque hashed bearer tokens, session expiry/revocation and login throttling remain useful controls.
- Registration still issues a session without verifying the supplied destination.
- Migration 0040 and `account-security-service.mjs` now implement HMAC-digested, single-use challenges, purpose-specific expiry, generic recovery responses, and password reset with transactional session revocation.
- HTTP request/confirm endpoints are present. They remain fail-closed with HTTP 503 until `ACCOUNT_SECURITY_TOKEN_SECRET` and a real delivery adapter are supplied. No provider credentials or live delivery configuration are present in this repository context.
- Verification is not yet enforced as a prerequisite for login, driver activation, payout changes or other sensitive operations; that authorization gate must be implemented and tested before launch.
