-- PostgreSQL grants PUBLIC EXECUTE on new functions by global default.
-- A schema-scoped default REVOKE cannot cancel a global grant, so remove the
-- global function-execution defaults for objects created by this migration role.
-- Table and sequence defaults remain schema-scoped in migration 0036.
DO $$
DECLARE
  migration_role TEXT := current_user;
BEGIN
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC', migration_role);

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM anon', migration_role);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM authenticated', migration_role);
  END IF;
END
$$;
