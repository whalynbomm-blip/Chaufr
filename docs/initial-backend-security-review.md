# Initial backend security review

**Scope:** Source-level review of the current feature branch authentication, session and HTTP rate-limit implementation. This is a preliminary review, not a penetration test or launch approval.

## Positive controls observed
- Password hashes use Node scrypt with random salt and timing-safe comparison.
- Bearer tokens are high entropy opaque tokens; only token hashes are stored.
- Session expiry and revocation are checked during authentication.
- Owner accounts cannot be created through public registration.
- Suspended and closed accounts are rejected during login and session authentication.
- Registration/login route throttles and route-preview throttles exist.
- Rate-limit storage is bounded to avoid unbounded memory growth from unique client keys.

## Findings and remaining work

### 1. Supabase database security and migration verification — BLOCKED
Migrations 0036–0039 are committed and tested on disposable PostgreSQL, but are not recorded as applied to live staging. Migration 0037 changes global default privileges for the migration role across schemas.
**Required:** run the read-only preflight with the exact migration role; inspect search_path, schemas, extensions, global/schema default ACLs, object grants and pricing; confirm a restorable backup and successful isolated restore; only then request explicit approval for a controlled staging migration. Do not infer live RLS correctness from CI.

### 2. Email/phone verification and password recovery — PARTIALLY IMPLEMENTED; DELIVERY GATED
Registration still creates a session without proving control of the supplied email or phone. Migration 0040 and the API now contain single-use HMAC-digested challenge handling, verification/reset endpoints, and transactional password reset with session revocation. These routes remain disabled until a real delivery adapter and ACCOUNT_SECURITY_TOKEN_SECRET are configured and staging tests pass.
**Required:** configure and test a real delivery provider, enforce verification before sensitive operations, add verified-destination change flow, and run staging end-to-end tests for expiry, replay, delivery failures and account enumeration. See [Account verification and recovery](ACCOUNT_VERIFICATION_AND_RECOVERY.md). Keep this a launch blocker until staging end-to-end tests pass.

### 3. Production document and backup security — NOT VERIFIED
The source contains encrypted driver-document handling and owner-only access checks, but repository review cannot prove deployed bucket privacy, key custody, backup retention or restore capability.
**Required:** verify deployed storage policies and cross-user access denial, key custody/rotation, document retention/deletion, backup schedule and access, and a successful isolated restore. See [Production backup and document security](PRODUCTION_BACKUP_AND_DOCUMENT_SECURITY.md).

### Additional controls already present
- The API uses atomic PostgreSQL-backed rate-limit buckets when a database is configured. Bucket identifiers are one-way SHA-256 digests.
- Owner provisioning is not exposed through public registration; production bootstrap must remain an audited operational process.
- Session lifetime is seven days with listing, individual revocation, revoke-other-sessions and logout support.

## Launch decision
**Not launch-ready.** The three items above are release blockers, not merely documentation tasks. No live database, storage provider, email/SMS provider or production configuration was changed by this source review. A completed source-level checklist is not proof of deployed security or POPIA compliance.
