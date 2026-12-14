# Chaufr database schema and operations

The PostgreSQL schema is defined in `migrations/0001_initial_schema.sql` and maintained by numbered SQL migrations. When `DATABASE_URL` is set, API startup connects to PostgreSQL, acquires a migration advisory lock, applies any unapplied migrations in numeric filename order, and records them in `schema_migrations`.

## Important implementation rules

- Apply schema changes through versioned migrations; never edit a migration already applied to a shared environment.
- Migration `0030_enable_rls_public_tables.sql` enables Row Level Security on every table in the exposed `public` schema. No broad client policies are created.
- Chaufr mobile clients must call the authenticated Chaufr API over HTTPS. They must not connect directly to application tables through the Supabase Data API.
- Keep `DATABASE_URL`, Supabase secret/service-role keys and all encryption keys exclusively in the server-side secret manager. Never bundle them in Android builds or expose them to the browser.
- The API's PostgreSQL role is privileged and bypasses RLS; its connection string must remain server-side and tightly restricted. RLS is defense in depth against direct client-role access, not a replacement for API authentication and per-record authorization.
- Passwords are hashed using scrypt; bearer tokens are random and only their SHA-256 hashes are stored.
- Encrypt driver vehicle/licence identifiers and verification documents before writing them to the database.
- Enforce user role and record ownership in API service methods and routes.
- Do not expose raw identity data, password hashes, bank-account ciphertext or private audit details to client apps.
- Trips retain a fare snapshot and signed route quote used for the fixed fare.
- Trip state changes and driver acceptance use transaction/locking safeguards; accepted transitions are recorded.
- Payment-provider webhook processing is idempotent and payment state is changed only after server-side provider verification.

## Authentication and owner provisioning

Public registration supports passenger and driver roles only. Login, sessions, logout and revocation are connected to the API. Owner/operations roles cannot be publicly registered.

The first owner account can be created through the one-time guarded bootstrap script. See `services/api/OWNER_BOOTSTRAP.md`. It requires explicit environment enablement and refuses to create a second owner. Owner email/phone verification, MFA, password recovery and a secure recovery procedure remain production requirements.

## Driver availability and dispatch

The driver presence table stores online state and last location. The API checks daily activation, manual driver approval, approved vehicle, required documents and location before allowing a driver online. Dispatch offers are sequential with expiry and redispatch on decline/timeout. These flows require staging and physical-device testing.

## Staging and production boundaries

Historical staging notes recorded that the schema had been applied to the owner's Supabase project and RLS enabled. A prior Render deployment was reported healthy with the database connected, but the current audit has not re-verified the live service, migration ledger, or effective RLS/role grants. Migrations 0033–0034 are now in source control; their application to staging is not confirmed. Recheck `/health`, `schema_migrations`, table RLS flags, and grants for `PUBLIC`, `anon`, and `authenticated` before relying on staging controls. Before production, provision managed PostgreSQL, TLS, backup/restore, access controls, encryption-key management, data retention/deletion, POPIA review and operational monitoring. Use synthetic data in free-tier staging only.
