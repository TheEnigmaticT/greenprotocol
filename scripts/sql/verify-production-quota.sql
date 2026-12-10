-- Destination schema + normal LIMITED registered admission. Not live HTTP E2E.
-- No migration, no committed fixture data: errors abort; success rolls back.
BEGIN;
SET LOCAL statement_timeout = '20s';
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE
  rpc regprocedure := to_regprocedure('public.gpc_reserve_registered_analysis_run(uuid,integer,text)');
  ledger regclass := to_regclass('public.gpc_registered_analysis_quota_ledger');
  fixture uuid := gen_random_uuid();
  run_id uuid;
  denied boolean := false;
BEGIN
  IF rpc IS NULL THEN RAISE EXCEPTION 'missing quota reservation RPC'; END IF;
  IF ledger IS NULL THEN RAISE EXCEPTION 'missing quota ledger'; END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=rpc)
    OR NOT has_function_privilege('service_role',rpc,'EXECUTE')
    OR has_function_privilege('anon',rpc,'EXECUTE')
    OR has_function_privilege('authenticated',rpc,'EXECUTE') THEN
    RAISE EXCEPTION 'quota RPC must be service-only SECURITY DEFINER';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=ledger) THEN
    RAISE EXCEPTION 'quota ledger RLS is disabled';
  END IF;
  INSERT INTO auth.users(id,email) VALUES(fixture, 'quota-release-' || fixture::text || '@example.invalid');
  -- Exercise the same authority, finite entitlement and human source as /api/analyze.
  PERFORM set_config('role','service_role',true);
  SELECT public.gpc_reserve_registered_analysis_run(fixture,1,'human') INTO run_id;
  PERFORM set_config('role',session_user,true);
  IF run_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.gpc_analysis_runs WHERE id=run_id AND user_id=fixture AND status='running' AND run_source='human'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.gpc_registered_analysis_quota_ledger
    WHERE analysis_run_id=run_id AND state='running'
      AND user_scope_hash=encode(extensions.digest('user:' || fixture::text,'sha256'),'hex')
  ) THEN RAISE EXCEPTION 'limited admission failed to create run and quota ledger'; END IF;
  BEGIN
    PERFORM set_config('role','service_role',true);
    PERFORM public.gpc_reserve_registered_analysis_run(fixture,1,'human');
  EXCEPTION WHEN raise_exception THEN
    -- Do not accept arbitrary reservation failures as quota enforcement.
    IF SQLERRM <> 'analysis quota exhausted' THEN RAISE; END IF;
    denied := true;
  END;
  PERFORM set_config('role',session_user,true);
  IF NOT denied THEN RAISE EXCEPTION 'limited admission did not enforce quota'; END IF;
  IF (SELECT count(*) FROM public.gpc_analysis_runs WHERE user_id=fixture) <> 1 THEN
    RAISE EXCEPTION 'rejected admission created another run';
  END IF;
END $$;
ROLLBACK;
SELECT 'quota_release_gate_passed' AS result;
