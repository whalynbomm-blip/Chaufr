-- Enable row-level security on every table in the migration's active schema.
-- In production this is normally public; using current_schema() also keeps
-- isolated migration-test schemas safe and representative.
-- Chaufr clients access data only through the authenticated backend API.

DO $$
DECLARE
  target_schema TEXT := current_schema();
  table_record RECORD;
BEGIN
  FOR table_record IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = target_schema
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',
      target_schema,
      table_record.tablename
    );
  END LOOP;
END
$$;
