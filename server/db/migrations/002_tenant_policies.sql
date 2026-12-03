-- Authentication bootstraps against users/tenants before tenant context exists.
-- Their access is enforced by API guards; domain tables enforce RLS as defense in depth.
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public'
 AND tablename NOT IN ('users','tenants','schema_migrations') LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.current_tenant_id'', true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.current_tenant_id'', true),'''')::uuid)', t);
 END LOOP;
END $$;
-- Index tenant filters and foreign-key joins, excluding redundant unique-key prefixes.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT table_name,column_name FROM information_schema.columns
 WHERE table_schema='public' AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname='public') AND column_name IN ('tenant_id','student_id','section_id','unit_id','task_id','user_id') LOOP
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (%I)', r.table_name||'_'||r.column_name||'_idx',r.table_name,r.column_name);
 END LOOP;
END $$;
