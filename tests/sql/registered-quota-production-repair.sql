-- Run inside BEGIN/ROLLBACK only. Disposable fixture; no existing user's allowance changes.
DO $$
DECLARE u uuid := gen_random_uuid(); r uuid; n integer; rejected boolean := false;
BEGIN
  IF to_regprocedure('public.gpc_reserve_registered_analysis_run(uuid,integer,text)') IS NULL THEN
    RAISE EXCEPTION 'missing registered analysis reservation RPC';
  END IF;
  INSERT INTO auth.users(id,email) VALUES(u,'quota-repair-'||u::text||'@example.invalid');
  FOR n IN 1..10 LOOP
    r := public.gpc_reserve_registered_analysis_run(u,10,'human');
    IF NOT EXISTS(SELECT 1 FROM public.gpc_analysis_runs WHERE id=r AND user_id=u AND status='running') THEN
      RAISE EXCEPTION 'reservation did not create owned running analysis';
    END IF;
  END LOOP;
  BEGIN
    PERFORM public.gpc_reserve_registered_analysis_run(u,10,'human');
  EXCEPTION WHEN others THEN
    IF SQLERRM LIKE '%analysis quota exhausted%' THEN rejected := true; ELSE RAISE; END IF;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'eleventh run bypassed quota'; END IF;
  UPDATE public.gpc_analysis_runs SET status='failed' WHERE id=r;
  r := public.gpc_reserve_registered_analysis_run(u,10,'human');
  UPDATE public.gpc_analysis_runs SET status='completed' WHERE id=r;
  IF (SELECT state FROM public.gpc_registered_analysis_quota_ledger WHERE analysis_run_id=r) IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'completed state was not synchronized';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.gpc_registered_analysis_quota_ledger'::regclass) THEN
    RAISE EXCEPTION 'quota ledger RLS is disabled';
  END IF;
  IF has_function_privilege('anon','public.gpc_reserve_registered_analysis_run(uuid,integer,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.gpc_reserve_registered_analysis_run(uuid,integer,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.gpc_reserve_registered_analysis_run(uuid,integer,text)','EXECUTE') THEN
    RAISE EXCEPTION 'reservation is not service-role-only';
  END IF;
  IF has_table_privilege('anon','public.gpc_registered_analysis_quota_ledger','SELECT')
     OR has_table_privilege('authenticated','public.gpc_registered_analysis_quota_ledger','INSERT') THEN
    RAISE EXCEPTION 'browser role has quota ledger access';
  END IF;
END $$;
SELECT 'registered quota: first run, ten-run limit, rejection, failed-run release, completion sync, RLS and grants passed' AS acceptance;
