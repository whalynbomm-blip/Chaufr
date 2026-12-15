# Initial backend security review

**Scope:** Source-level review of the current feature branch authentication, session and HTTP rate-limit implementation. This is a preliminary review, not a penetration test or launch approval.

## Positive controls observed
- Password hashes use Node scrypt with random salt and timing-safe comparison.
- Bearer tokens are high entropy opaque tokens; only token hashes are stored.
- Session expiry and revocation are checked during authentication.
- Owner accounts cannot be created through public registration.
- Suspended and closed accounts are rejected during login and session authentication.
- Registration/login route throttles and route-preview throttles exist.
- Rate-limit storage is now bounded to avoid unbounded memory growth from unique client keys.

## Findings and remaining work

### 1. Shared rate-limit database migration requires staging verification (high operational gate)
The API now uses atomic PostgreSQL-backed rate-limit buckets for authentication, route previews, public geocoding and trusted-contact SMS when a database is configured. Bucket identifiers are one-way SHA-256 digests. Migration 0033 creates the table; migration 0034 explicitly revokes PUBLIC privileges. The application uses a private server-side database connection. This code does not prove that the migrations have been applied to the deployed staging database or that Supabase role grants are correct.
**Action:** verify the staging migration ledger and confirm Supabase anon/authenticated roles have no table privileges. Validate the trusted proxy's forwarded-client-IP behavior in the deployed environment.

### 2. Account ownership verification and recovery are not implemented (high launch dependency)
Registration currently creates an account and returns a session without proving control of the supplied email or phone. Password recovery/reset is not present in the reviewed authentication service.
**Action:** add verified-email/phone workflows, secure password-reset tokens, one-time-use/expiry, delivery provider integration, recovery abuse controls, and test that reset revokes all active sessions.

### 3. Session lifetime and credential recovery need production review (medium)
Sessions now have a 7-day absolute expiry. The API supports listing active sessions, revoking another session, revoking all other sessions and logout. Credential recovery is not implemented, so there is no password-reset path that revokes every active session.
**Action:** define a shorter/renewable production session policy with owner approval, implement credential recovery, and revoke all sessions after a successful password reset or confirmed compromise.

### 4. Production owner provisioning remains an operational gate
Public registration rejects owner role, which is correct. Production owner access must be provisioned securely through an audited process, and the recovery method must be tested.
**Action:** document/protect bootstrap procedure, avoid permanent bootstrap credentials, require least privilege and strong owner authentication.

### 5. Rate-limit saturation behavior is fail-closed for new keys
When the limiter is at its maximum capacity and all entries are still active, unseen keys are rejected until capacity is available. This is a deliberate memory-safety trade-off; load tests should check that legitimate users are not broadly blocked under high-cardinality traffic.
**Action:** load-test and tune limits/capacity; monitor 429 responses.

## Before launch
- Complete independent security review and threat model.
- Test role boundaries and IDOR/object ownership for all passenger, driver, owner and safety endpoints.
- Configure shared rate limiting and trusted-proxy behavior.
- Complete account verification and password recovery.
- Verify secrets management, logging redaction, backups, restore and incident-response controls.


## Follow-up hardening — 14 December 2026
- Added migration 0034 to explicitly revoke PUBLIC privileges on the shared rate-limit bucket table; migration 0034 is covered by the PostgreSQL migration integration test.
- Account verification and password recovery remain unimplemented because delivery-provider configuration and end-to-end token workflows are not yet present. Do not treat account ownership as verified.
- Staging migration ledger, Supabase role grants, provider delivery, backup/restore and physical-device acceptance remain operational verification gates.
