# Chaufr database migrations

The API never applies SQL migrations at startup. It verifies that the public `schema_migrations` ledger exists and that every checked-in migration is recorded; startup fails closed if migrations are pending. Run migrations separately with `npm run migrate` from `services/api` after completing the required preflight. The command requires `CHAUFR_MIGRATION_PREFLIGHT_APPROVED=true`; migration `0037` additionally requires `CHAUFR_ACK_GLOBAL_DEFAULT_ACL_CHANGE=true` after its global impact has been reviewed. Migrations are tracked in `schema_migrations` and protected by a PostgreSQL advisory lock. Do not edit an already-applied migration; add a new numbered migration instead.

## Feature map

- `0001` — core users, driver profiles, vehicles, trips and trip events.
- `0002` — driver online presence and dispatch offers.
- `0003` — revocable authenticated sessions.
- `0004`–`0007` — daily driver activation records, fare locking, commission recognition and approved fare-band changes.
- `0008`–`0009` — passenger reward-ticket balances, auditable ticket ledger, reward redemption reservations and driver reward-commission requests.
- `0010` — sequential smart dispatch.
- `0011` — Firebase push-device registration.
- `0012` — provider-neutral payment ledger.
- `0013` — driver profit and preference settings.
- `0014` — Safety Shield reports, blocks and moderation.
- `0015`–`0017` — one-off and recurring scheduling, live trip sharing, safety tracking and hardening.
- `0018`–`0021` — encrypted identity/document workflows, payout processing and retry-safe payout records. Payment gateway activation is intentionally deferred until the core product is complete.
- `0022` — passenger/driver trip ratings.
- `0023` — customer-support tickets and owner replies.
- `0024` — one-time scheduled-pickup reminder tracking.
- `0025` — trusted-contact phone verification.
- `0026` — manual driver approval and document expiry dates.
- `0027` — driver selfie evidence type for owner-side face comparison.
- `0028` — database-enforced limit of one active trip per driver.
- `0029` — idempotently confirms the vehicle-document expiry-date column used by compliance checks.
- `0030` — enables Row Level Security on every table in the exposed `public` schema. It intentionally creates no direct client policies because mobile apps must access data only through the authenticated Chaufr API.
- `0031` — revokes all direct table privileges from Supabase `anon` and `authenticated` roles and removes those privileges from future tables created by `postgres`. The API continues using its private server-side PostgreSQL connection.
- `0032` — adds leased scheduled-reminder delivery claims and attempt tracking so failed push-provider calls can be retried instead of being marked sent prematurely.
- `0033` — adds shared PostgreSQL-backed API rate-limit buckets so rate limits are consistent across multiple API instances.
- `0034` — enables RLS and revokes PUBLIC, `anon` and `authenticated` access to the private rate-limit bucket table.
- `0035` — reasserts RLS and revokes PUBLIC, `anon` and `authenticated` access to the private API rate-limit bucket table.
- `0036` — enables RLS on all tables in the active migration schema and revokes PUBLIC, `anon` and `authenticated` privileges on its tables, sequences and functions. Its default-privilege rules are scoped to objects created by the role executing the migration, so future objects created by that same role inherit the revocations.
- `0037` — removes global default table, sequence and function privileges for `PUBLIC`, `anon` and `authenticated` from objects created by the migration role. PostgreSQL schema-scoped default revokes cannot cancel global default grants; this keeps future objects API-only even when global grants were previously configured.
- `0038` — normalizes any saved owner pricing configuration to zero ordinary-trip percentage commission, preserving the approved R30 daily-fee-only model. Reward-ride commission remains separately fixed at 5%.
- `0039` — revokes schema-level `CREATE` from `PUBLIC`, `anon` and `authenticated` in the active migration schema while preserving schema `USAGE` for API tooling.

## Running a reviewed migration

1. Complete the read-only staging preflight and migration `0028` duplicate-active-trip check.
2. Confirm a restorable backup and record the migration role, schema, ACLs, extensions and pricing state.
3. From `services/api`, run the one-off migration command with `CHAUFR_MIGRATION_PREFLIGHT_APPROVED=true` and the correct private `DATABASE_URL`/TLS settings. The command refuses to run without this explicit acknowledgement.
4. If `0037` is pending, separately set `CHAUFR_ACK_GLOBAL_DEFAULT_ACL_CHANGE=true` only after its global default-ACL impact has been reviewed and approved.
5. Verify the resulting migration ledger, RLS, grants and application flows. Restart the API only after migrations are current.

The migration command is intentionally separate from the API process. Do not add automatic migration execution back to container startup.

## Staging migration safety gate

**Do not apply migrations `0036`–`0039` to live Supabase solely because CI passed.** The CI migration tests use a disposable PostgreSQL instance and do not reproduce the full Supabase role, schema and extension environment.

In particular, migration `0037` changes global default privileges for the role executing migrations across schemas, not only the Chaufr application schema. Before applying any of these migrations, complete the read-only role/schema/ACL/extension/pricing preflight, confirm a restorable backup, and review the go/no-go conditions in [the staging database migration preflight](../../docs/STAGING_DATABASE_MIGRATION_PREFLIGHT.md). If the migration role is shared with Supabase-managed objects or another application, stop and use a dedicated application migration owner or an explicitly reviewed ACL plan.

The migrations are committed and covered by PostgreSQL CI; **they have not been applied to the live staging database**. Record the migration ledger and verify RLS, object grants, default ACLs and application behavior after an approved staging run.

## Migration 0028 deployment check

Migration 0028 intentionally stops without changing trip records if any driver already has more than one trip in `accepted`, `driver_arriving` or `in_progress` status. Before applying it to an existing database, run:

```sql
SELECT driver_user_id, COUNT(*) AS active_trip_count, ARRAY_AGG(id ORDER BY requested_at) AS trip_ids
FROM trips
WHERE driver_user_id IS NOT NULL
  AND status IN ('accepted', 'driver_arriving', 'in_progress')
GROUP BY driver_user_id
HAVING COUNT(*) > 1;
```

Resolve any returned trips through an authorised operational review; do not automatically cancel or reassign rides to make the migration pass. The unique index then prevents a driver from acquiring another active trip concurrently.

## Important operating rules

- Driver presence and trip offers are authenticated API operations; a driver must be verified and meet activation requirements before going online or accessing offers.
- `CHAUFR_TEST_BYPASS_ACTIVATION=true` is accepted only when `NODE_ENV=development`. It exists solely for local/pre-payment end-to-end testing. Never set it in production.
- Scheduled rides are materialized and dispatched by the API worker. Passengers can cancel future one-off rides and recurring rules; recurring cancellation also cancels not-yet-dispatched occurrences.
- Reward-ticket redemption is supported for immediate eligible rides. Future scheduled bookings use the standard fare until reward reservation/cancellation handling is added.
- Safety and notification heuristics require production configuration and real-world testing. SOS is not an emergency-response service.
- Never store real credentials, bank account numbers, or identity documents in Git.
- Never expose the PostgreSQL connection string or a Supabase secret/service-role key in either mobile app. The apps call the Chaufr API over HTTPS.
- Keep the Data API inaccessible to client roles unless a reviewed use case and ownership-specific RLS policies are deliberately added. RLS is defense in depth; it does not replace API authorization.


## Migration 0040 account security challenges

Migration 0040 adds email/phone verification timestamps and a private challenge table for one-time account verification and password recovery. The API stores HMAC digests of 256-bit random tokens, expires challenges by purpose, consumes them transactionally, and revokes all active sessions in the same transaction as a successful password reset. The migration is not applied to live staging. The delivery adapter is intentionally not configured by default; verification and recovery endpoints return 503 until a real, tested delivery provider and `ACCOUNT_SECURITY_TOKEN_SECRET` are configured. Do not enable account recovery with a logging or test-only delivery adapter in production.
