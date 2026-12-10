-- Fixed-operation verifier. No caller SQL, user IDs, limits, or mutable inputs.
-- Its synthetic account/run/receipt exist only inside a rolled-back subtransaction.
CREATE OR REPLACE FUNCTION public.gpc_verify_registered_quota_release()
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $verify$
DECLARE
  rpc regprocedure := to_regprocedure('public.gpc_reserve_registered_analysis_run(uuid,integer,text)');
  ledger regclass := to_regclass('public.gpc_registered_analysis_quota_ledger');
  fixture uuid := gen_random_uuid();
  run_id uuid;
  denied boolean := false;
  checked boolean := false;
BEGIN
  IF rpc IS NULL THEN RAISE EXCEPTION 'missing quota reservation RPC'; END IF;
  IF ledger IS NULL THEN RAISE EXCEPTION 'missing quota ledger'; END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=rpc)
    OR (SELECT proargnames FROM pg_proc WHERE oid=rpc) IS DISTINCT FROM ARRAY['p_user_id','p_limit','p_run_source']::text[]
    OR NOT has_function_privilege('service_role',rpc,'EXECUTE')
    OR has_function_privilege('anon',rpc,'EXECUTE')
    OR has_function_privilege('authenticated',rpc,'EXECUTE') THEN
    RAISE EXCEPTION 'quota RPC must be service-only SECURITY DEFINER';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=ledger) THEN
    RAISE EXCEPTION 'quota ledger RLS is disabled';
  END IF;
  -- Serialize only this bounded probe; never lock a customer's quota scope.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('gcai:quota-release-verifier',0)) THEN
    RAISE EXCEPTION 'quota verifier busy';
  END IF;
  BEGIN
    INSERT INTO auth.users(id,email) VALUES(fixture,'quota-verifier-'||fixture::text||'@example.invalid');
    run_id := public.gpc_reserve_registered_analysis_run(fixture,1,'human');
    IF run_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.gpc_analysis_runs WHERE id=run_id AND user_id=fixture AND status='running' AND run_source='human'
    ) OR NOT EXISTS (
      SELECT 1 FROM public.gpc_registered_analysis_quota_ledger
      WHERE analysis_run_id=run_id AND state='running'
        AND user_scope_hash=encode(extensions.digest('user:'||fixture::text,'sha256'),'hex')
    ) THEN RAISE EXCEPTION 'limited admission failed to create run and quota ledger'; END IF;
    BEGIN
      PERFORM public.gpc_reserve_registered_analysis_run(fixture,1,'human');
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'analysis quota exhausted' THEN RAISE; END IF;
      denied := true;
    END;
    IF NOT denied THEN RAISE EXCEPTION 'limited admission did not enforce quota'; END IF;
    IF (SELECT count(*) FROM public.gpc_analysis_runs WHERE user_id=fixture) <> 1 THEN
      RAISE EXCEPTION 'rejected admission created another run';
    END IF;
    checked := true;
    RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='rollback verified synthetic admission';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    IF NOT checked THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=fixture)
     OR EXISTS(SELECT 1 FROM public.gpc_analysis_runs WHERE user_id=fixture)
     OR EXISTS(SELECT 1 FROM public.gpc_registered_analysis_quota_ledger WHERE analysis_run_id=run_id) THEN
    RAISE EXCEPTION 'verifier fixture rollback incomplete';
  END IF;
  RETURN 'quota_release_gate_passed';
END $verify$;
REVOKE ALL ON FUNCTION public.gpc_verify_registered_quota_release() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gpc_verify_registered_quota_release() TO service_role;
NOTIFY pgrst,'reload schema';
