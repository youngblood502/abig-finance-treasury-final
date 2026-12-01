-- What a database holds, one line for each fact, so that a restored copy can be compared with the one that was backed up. Reads only.
-- ops/backup.sh runs it in the snapshot the dump is taken from; ops/restore-drill.sh runs it on the restored copy. It prints:
--   table|name|rows|checksum        every table: how many rows, and a checksum of their contents that does not depend on their order
--   safeguards|checksum             functions, triggers (and whether they are on), constraints, policies and the application roles' privileges
--   named|kind|id|key|size|sha256   every uploaded file a record names
--   gap|code|company                every active company that does not meet a part of the activation setup, worked out from the tables
--   check|name|count                every check of ops/verify-integrity.sql
-- Brackets in constraints are left out: PostgreSQL writes (a AND b) AND c as a AND b AND c when it reads a dump.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset fieldsep '|'
SET TimeZone = 'UTC'; SET DateStyle = 'ISO, YMD'; SET IntervalStyle = 'postgres'; SET extra_float_digits = 1; SET bytea_output = 'hex'; SET search_path = public, pg_catalog;
SELECT format('SELECT ''table'', %L, count(*), coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) FROM public.%I t', tablename, tablename) FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename \gexec
SELECT 'safeguards', md5(string_agg(x, '|' ORDER BY x COLLATE "C")) FROM (
  SELECT pg_get_functiondef(oid) AS x FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
  UNION ALL SELECT pg_get_triggerdef(oid) || tgenabled::text FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL SELECT conrelid::regclass::text || translate(pg_get_constraintdef(oid), '()', '') FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0
  UNION ALL SELECT tablename || policyname || cmd || array_to_string(roles, ',') || coalesce(qual, '') || coalesce(with_check, '') FROM pg_policies WHERE schemaname = 'public'
  UNION ALL SELECT table_name || grantee || privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('abig_app', 'abig_auth', 'abig_worker')
  UNION ALL SELECT table_name || column_name || grantee || privilege_type FROM information_schema.role_column_grants WHERE table_schema = 'public' AND grantee IN ('abig_app', 'abig_auth', 'abig_worker')
  UNION ALL SELECT relname || relrowsecurity::text || relforcerowsecurity::text FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r') s;
SELECT 'named', 'attachment', id, object_key, size_bytes, btrim(sha256) FROM attachments UNION ALL SELECT 'named', 'logo', id, object_key, size_bytes, btrim(sha256) FROM company_logos
  UNION ALL SELECT 'named', 'letter', id, object_key, size_bytes, sha256 FROM transfer_letters WHERE object_key IS NOT NULL UNION ALL SELECT 'named', 'letterhead', id, object_key, size_bytes, sha256 FROM letter_assets ORDER BY 2, 3;
\ir setup-gaps.sql
-- The checks print name|count: the word "check" is put in front by whoever reads this, after this line.
SELECT 'section', 'checks';
\ir verify-integrity.sql
