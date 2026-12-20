# Chaufr staging database migration preflight

Status: required operator checklist; this document does not mean the migrations have been applied.

Migrations `0036`–`0039` are committed and exercised by the disposable PostgreSQL CI test. They have **not** been verified against the live Supabase staging database. Do not run them automatically as part of a production deployment.

## Why this preflight is mandatory

- `0036` and `0039` target PostgreSQL's `current_schema()`. Confirm that this resolves to the intended Chaufr application schema (normally `public`) before execution.
- `0037` changes **global default privileges** for the role executing the migration. This affects future tables, sequences and functions created by that role in every schema where its global defaults apply, not only the Chaufr schema. It can affect Supabase-managed schemas, extensions or other applications that share that role.
- `0038` sets any saved ordinary-trip percentage commission in `platform_pricing_settings` to zero. This is the approved Chaufr rule (R30 daily activation fee; reward rides remain a separate 5% rule), but capture the existing row/configuration before applying it.

## Preflight: read-only inspection

Run these queries using the exact database role and connection string that the migration runner will use. Save the output securely with the change record. Do not share connection strings or credentials.

```sql
-- 1. Confirm the role, active schema and search path.
SELECT current_user, session_user, current_schema(), current_schemas(true),
       current_setting('search_path') AS search_path;

-- 2. Inspect schemas owned by or accessible to the migration role.
SELECT n.nspname AS schema_name,
       pg_get_userbyid(n.nspowner) AS schema_owner,
       has_schema_privilege(current_user, n.oid, 'USAGE') AS can_use,
       has_schema_privilege(current_user, n.oid, 'CREATE') AS can_create
FROM pg_namespace n
WHERE n.nspname NOT LIKE 'pg_%'
ORDER BY n.nspname;

-- 3. Inspect GLOBAL default ACLs for the migration role.
-- A NULL defaclnamespace means the ACL is global, not schema-scoped.
SELECT d.defaclobjtype,
       CASE WHEN d.defaclnamespace = 0 THEN '<GLOBAL>'
            ELSE d.defaclnamespace::regnamespace::text END AS scope,
       d.defaclacl
FROM pg_default_acl d
WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
ORDER BY d.defaclobjtype, scope;

-- 4. Inspect existing pricing values before migration 0038.
SELECT id, version, config->>'platformCommissionRate' AS ordinary_trip_commission,
       updated_at
FROM platform_pricing_settings
ORDER BY updated_at DESC;

-- 5. Inspect extension placement and non-system objects in the target schema.
SELECT e.extname, n.nspname AS extension_schema
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname;

SELECT schemaname, tablename
FROM pg_tables
WHERE schemaname = current_schema()
ORDER BY tablename;
```

## Go/no-go conditions

Do not apply migrations unless all are true:

1. `current_schema()` is the intended Chaufr application schema. If it is not `public`, stop and resolve the migration search path before proceeding.
2. The migration role is identified and its ownership/permissions are understood.
3. The global default ACL output from query 3 has been reviewed for every schema affected by the migration role. If the role is shared with Supabase-managed objects or another application, stop; use a dedicated application migration owner or an explicitly reviewed role/ACL plan rather than applying `0037` blindly.
4. The current `platform_pricing_settings` rows have been backed up and the zero-commission normalization is approved for this environment.
5. A current database backup exists and a restore path has been tested or explicitly accepted for staging.
6. The operator has recorded the pre-migration schema ACLs, table/sequence/function grants and default ACLs so any required recovery can be reconstructed.

## Apply and verify

Apply migrations through the normal Chaufr migration runner in a controlled staging window, using the same role inspected above. Do not paste credentials into GitHub, chat, logs or this document.

After the migration, verify:

- `schema_migrations` records migrations `0036` through `0039`.
- Every table in the intended application schema has RLS enabled.
- `PUBLIC`, `anon` and `authenticated` have no unintended direct table, sequence or function privileges.
- `PUBLIC`, `anon` and `authenticated` cannot `CREATE` in the application schema, while required server-side API access still works.
- Global and schema-scoped default ACLs for the migration role match the reviewed intended state in every affected schema.
- The owner pricing configuration has `platformCommissionRate = 0`; reward-ride commission remains governed separately by the application.
- API health, authentication, passenger booking, driver offers, trip completion, rewards and owner dashboard flows work against staging.

Do not infer live RLS correctness from CI alone. CI uses a disposable PostgreSQL instance and does not reproduce the full Supabase role/schema/extension environment.

## Recovery notes

There is no safe generic rollback for these migrations:

- Restore global and schema-scoped default ACLs from the preflight capture, accounting for objects created after the migration.
- Restore object grants and schema privileges from the captured ACL state if required.
- Restore the saved pricing configuration only if the owner explicitly authorizes reversing the approved zero-commission rule.
- Do not disable RLS or grant client access broadly as an emergency workaround. Keep client apps using the private Chaufr API connection.

Any unexpected schema, extension, privilege or application behavior is a stop condition. Preserve logs and the preflight capture, then resolve the issue before continuing.
