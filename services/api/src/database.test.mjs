import test from "node:test";
import assert from "node:assert/strict";
import { applyMigrations, assertMigrationLedger, databaseTlsEnabled, getPendingMigrations } from "./database.mjs";

test("database connections require TLS in production and allow explicit staging TLS", () => {
  assert.equal(databaseTlsEnabled({ NODE_ENV: "production", DB_SSL: "false" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "production" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "test", DB_SSL: "true" }), true);
  assert.equal(databaseTlsEnabled({ NODE_ENV: "test" }), false);
});

test("pending migration discovery fails closed when the ledger references a missing migration file", async () => {
  const pool = {
    query: async () => ({
      rows: [{ filename: "9999_removed_migration.sql" }],
    }),
  };
  await assert.rejects(
    () => getPendingMigrations(pool),
    /missing from this release.*never delete or rename an applied migration/i,
  );
});

test("pending migration discovery excludes entries already recorded in the ledger", async () => {
  const pool = {
    query: async () => ({
      rows: [
        { filename: "0001_initial_schema.sql" },
        { filename: "0003_auth_sessions.sql" },
      ],
    }),
  };
  const pending = await getPendingMigrations(pool);
  assert.ok(!pending.includes("0001_initial_schema.sql"));
  assert.ok(!pending.includes("0003_auth_sessions.sql"));
  assert.ok(pending.includes("0039_revoke_client_schema_create_privileges.sql"));
  assert.deepEqual(pending, [...pending].sort());
});

const databaseUrl = process.env.DATABASE_URL;

test("PostgreSQL migrations create the Chaufr schema and run idempotently", {
  skip: !databaseUrl && "DATABASE_URL is not set; PostgreSQL integration test skipped",
}, async () => {
  const { Pool } = await import("pg");
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `chaufr_test_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });

  try {
    // Seed permissive GLOBAL and schema-specific defaults first. Migration 0036
    // must remove schema grants; migration 0037 must remove global grants, which
    // schema-level REVOKE cannot cancel. The CI database is disposable.
    await pool.query("ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO PUBLIC");
    await pool.query("ALTER DEFAULT PRIVILEGES GRANT ALL ON SEQUENCES TO PUBLIC");
    await pool.query("ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC");
    await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT ALL ON TABLES TO PUBLIC`);
    await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT ALL ON SEQUENCES TO PUBLIC`);
    await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT EXECUTE ON FUNCTIONS TO PUBLIC`);
    for (const role of ["anon", "authenticated"]) {
      const roleExists = await pool.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      if (roleExists.rowCount) {
        await pool.query(`ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO ${role}`);
        await pool.query(`ALTER DEFAULT PRIVILEGES GRANT ALL ON SEQUENCES TO ${role}`);
        await pool.query(`ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO ${role}`);
        await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT ALL ON TABLES TO ${role}`);
        await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT ALL ON SEQUENCES TO ${role}`);
        await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}" GRANT EXECUTE ON FUNCTIONS TO ${role}`);
      }
    }

    const first = await applyMigrations(pool);
    const second = await applyMigrations(pool);
    assert.deepEqual(second, first);
    for (const migration of [
      "0001_initial_schema.sql",
      "0003_auth_sessions.sql",
      "0026_manual_driver_approval.sql",
      "0027_driver_selfie_verification.sql",
      "0030_enable_rls_public_tables.sql",
      "0031_revoke_direct_client_table_privileges.sql",
      "0032_scheduled_reminder_delivery_retry.sql",
      "0033_shared_api_rate_limits.sql",
      "0034_lock_down_rate_limit_bucket_privileges.sql",
      "0035_revoke_client_sequence_and_function_access.sql",
      "0036_harden_active_schema_client_privileges.sql",
      "0037_revoke_global_client_default_privileges.sql",
      "0038_zero_standard_trip_commission.sql",
      "0039_revoke_client_schema_create_privileges.sql",
    ]) {
      assert.ok(first.includes(migration), `expected migration ${migration}`);
    }

    const schemaCreateAcl = await pool.query(
      `SELECT
         EXISTS (
           SELECT 1 FROM pg_namespace n
           CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) acl
           WHERE n.nspname = $1 AND acl.grantee = 0 AND acl.privilege_type = 'CREATE'
         ) AS public_can_create,
         EXISTS (
           SELECT 1 FROM pg_roles r
           WHERE r.rolname = 'anon' AND has_schema_privilege(r.oid, $1, 'CREATE')
         ) AS anon_can_create,
         EXISTS (
           SELECT 1 FROM pg_roles r
           WHERE r.rolname = 'authenticated' AND has_schema_privilege(r.oid, $1, 'CREATE')
         ) AS authenticated_can_create`,
      [schema],
    );
    assert.deepEqual(
      schemaCreateAcl.rows[0],
      { public_can_create: false, anon_can_create: false, authenticated_can_create: false },
      "PUBLIC and Supabase client roles must not create objects in the application schema",
    );

    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = $1",
      [schema],
    );
    const names = new Set(tables.rows.map((row) => row.table_name));
    for (const required of ["users", "trips", "driver_presence", "trip_offers", "auth_sessions", "schema_migrations"]) {
      assert.ok(names.has(required), `expected ${required} table`);
    }

    const rateLimitAcl = await pool.query(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
         WHERE n.nspname = $1 AND c.relname = 'api_rate_limit_buckets'
           AND acl.grantee = 0 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
       ) AS public_has_access`,
      [schema],
    );
    assert.equal(rateLimitAcl.rows[0].public_has_access, false);

    const rateLimitRls = await pool.query(
      "SELECT relrowsecurity AS rls_enabled FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname='api_rate_limit_buckets'",
      [schema],
    );
    assert.equal(rateLimitRls.rows[0]?.rls_enabled, true, "rate-limit buckets must have RLS enabled");

    const coreTableRls = await pool.query(
      "SELECT relrowsecurity AS rls_enabled FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname='users'",
      [schema],
    );
    assert.equal(coreTableRls.rows[0]?.rls_enabled, true, "core user data must have RLS enabled");

    const allTablesRls = await pool.query(
      `SELECT c.relname FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity`,
      [schema],
    );
    assert.deepEqual(allTablesRls.rows, [], "every application table must have RLS enabled");

    const clientSchemaCreatePrivileges = await pool.query(
      `SELECT rolname FROM pg_roles
       WHERE rolname IN ('anon', 'authenticated')
         AND has_schema_privilege(oid, $1, 'CREATE')
       ORDER BY rolname`,
      [schema],
    );
    assert.deepEqual(
      clientSchemaCreatePrivileges.rows,
      [],
      "Supabase client roles must not have effective CREATE privilege on the application schema",
    );

    const clientObjectPrivileges = await pool.query(
      `SELECT r.rolname, c.relname, c.relkind, acl.privilege_type
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.rolname IN ('anon', 'authenticated')
       CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault(
         CASE WHEN c.relkind = 'S' THEN 'S'::\"char\" ELSE 'r'::\"char\" END, c.relowner
       ))) acl
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'S')
         AND acl.grantee = r.oid
       ORDER BY r.rolname, c.relname, acl.privilege_type`,
      [schema],
    );
    assert.deepEqual(
      clientObjectPrivileges.rows,
      [],
      "Supabase anon/authenticated roles must not have direct table or sequence privileges",
    );

    const effectiveClientObjectPrivileges = await pool.query(
      `SELECT r.rolname, c.relname, c.relkind
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.rolname IN ('anon', 'authenticated')
       WHERE n.nspname = $1 AND (
         (c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (
           has_table_privilege(r.oid, c.oid, 'SELECT') OR
           has_table_privilege(r.oid, c.oid, 'INSERT') OR
           has_table_privilege(r.oid, c.oid, 'UPDATE') OR
           has_table_privilege(r.oid, c.oid, 'DELETE') OR
           has_table_privilege(r.oid, c.oid, 'TRUNCATE') OR
           has_table_privilege(r.oid, c.oid, 'REFERENCES') OR
           has_table_privilege(r.oid, c.oid, 'TRIGGER')
         )) OR
         (c.relkind = 'S' AND (
           has_sequence_privilege(r.oid, c.oid, 'USAGE') OR
           has_sequence_privilege(r.oid, c.oid, 'SELECT') OR
           has_sequence_privilege(r.oid, c.oid, 'UPDATE')
         ))
       )
       ORDER BY r.rolname, c.relname`,
      [schema],
    );
    assert.deepEqual(
      effectiveClientObjectPrivileges.rows,
      [],
      "Supabase client roles must have no effective table, view, foreign-table or sequence privileges",
    );

    const clientFunctionPrivileges = await pool.query(
      `SELECT r.rolname, p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.rolname IN ('anon', 'authenticated')
       CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
       WHERE n.nspname = $1 AND acl.grantee = r.oid
         AND acl.privilege_type = 'EXECUTE'
       ORDER BY r.rolname, p.proname`,
      [schema],
    );
    assert.deepEqual(
      clientFunctionPrivileges.rows,
      [],
      "Supabase anon/authenticated roles must not execute application-schema functions",
    );

    const effectiveClientFunctionPrivileges = await pool.query(
      `SELECT r.rolname, p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.rolname IN ('anon', 'authenticated')
       WHERE n.nspname = $1 AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
       ORDER BY r.rolname, p.proname`,
      [schema],
    );
    assert.deepEqual(
      effectiveClientFunctionPrivileges.rows,
      [],
      "Supabase client roles must have no effective application-function execution privileges",
    );

    const publicTableAcl = await pool.query(
      `SELECT c.relname, acl.privilege_type
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND acl.grantee = 0
       ORDER BY c.relname, acl.privilege_type`,
      [schema],
    );
    assert.deepEqual(publicTableAcl.rows, [], "PUBLIC must not have direct access to any application table");

    await pool.query("CREATE TABLE future_acl_probe (id BIGSERIAL PRIMARY KEY)");
    await pool.query("CREATE FUNCTION future_acl_probe_fn() RETURNS integer LANGUAGE SQL AS 'SELECT 1'");
    const futureRelationAcl = await pool.query(
      `SELECT c.relname, acl.grantee, acl.privilege_type
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       CROSS JOIN LATERAL aclexplode(COALESCE(
         c.relacl,
         acldefault(CASE WHEN c.relkind = 'S' THEN 'S'::"char" ELSE 'r'::"char" END, c.relowner)
       )) acl
       WHERE n.nspname = $1 AND c.relname IN ('future_acl_probe', 'future_acl_probe_id_seq')
         AND (acl.grantee = 0 OR acl.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
       ORDER BY c.relname, acl.grantee, acl.privilege_type`,
      [schema],
    );
    assert.deepEqual(futureRelationAcl.rows, [], "future tables and sequences must inherit client/PUBLIC privilege revocations");

    const futureFunctionAcl = await pool.query(
      `SELECT p.proname, acl.grantee, acl.privilege_type
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
       WHERE n.nspname = $1 AND p.proname = 'future_acl_probe_fn'
         AND (acl.grantee = 0 OR acl.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))
       ORDER BY p.proname, acl.grantee, acl.privilege_type`,
      [schema],
    );
    assert.deepEqual(futureFunctionAcl.rows, [], "future functions must inherit client/PUBLIC execute revocations");

    const clientRoleAcl = await pool.query(
      `SELECT r.rolname, EXISTS (
         SELECT 1
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
         WHERE n.nspname = $1 AND c.relname = 'api_rate_limit_buckets'
           AND acl.grantee = r.oid AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')
       ) AS has_access
       FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')`,
      [schema],
    );
    for (const role of clientRoleAcl.rows) {
      assert.equal(role.has_access, false, `${role.rolname} must not access API rate-limit buckets`);
    }

    const sequenceAcl = await pool.query(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('S', c.relowner))) acl
         WHERE n.nspname = $1 AND c.relkind = 'S'
           AND acl.grantee = 0 AND acl.privilege_type IN ('USAGE','SELECT','UPDATE')
       ) AS public_has_access`,
      [schema],
    );
    assert.equal(sequenceAcl.rows[0].public_has_access, false, "PUBLIC must not access public-schema sequences");

    const functionAcl = await pool.query(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
         WHERE n.nspname = $1 AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
       ) AS public_has_access`,
      [schema],
    );
    assert.equal(functionAcl.rows[0].public_has_access, false, "PUBLIC must not execute public-schema functions");

    await pool.query(
      `INSERT INTO platform_pricing_settings (singleton, config, version)
       VALUES (true, '{"platformCommissionRate":0.12}'::jsonb, 1)
       ON CONFLICT (singleton) DO UPDATE SET config = EXCLUDED.config, version = 1`,
    );
    await pool.query("DELETE FROM schema_migrations WHERE filename = $1", ["0038_zero_standard_trip_commission.sql"]);
    const afterPricingMigration = await applyMigrations(pool);
    assert.deepEqual(afterPricingMigration, first);
    const savedPricing = await pool.query(
      "SELECT config->>'platformCommissionRate' AS commission_rate FROM platform_pricing_settings WHERE singleton = true",
    );
    assert.equal(savedPricing.rows[0].commission_rate, "0", "saved owner pricing must not retain an ordinary-trip commission");

    const applied = await pool.query("SELECT filename FROM schema_migrations ORDER BY filename");
    assert.deepEqual(applied.rows.map((row) => row.filename), first);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});

test("migration ledger validation follows the active PostgreSQL search_path", async () => {
  let sql;
  const pool = {
    async query(statement) {
      sql = statement;
      return { rows: [{ migration_ledger: "chaufr_test.schema_migrations" }] };
    },
  };
  assert.equal(await assertMigrationLedger(pool), true);
  assert.match(sql, /to_regclass\('schema_migrations'\)/);
  assert.doesNotMatch(sql, /public\.schema_migrations/);
});

test("migration ledger validation fails closed when the active search_path has no ledger", async () => {
  await assert.rejects(
    () => assertMigrationLedger({ async query() { return { rows: [{ migration_ledger: null }] }; } }),
    /missing from the active search_path/,
  );
});
