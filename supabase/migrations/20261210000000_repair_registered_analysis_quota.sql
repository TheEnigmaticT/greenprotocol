-- Repair the web admission dependency released without the SciSure schema.
-- Never backfill an existing ledger: integration receipts may be job-only.
-- Future SciSure promotion must reconcile its CREATE TABLE/backfill with this
-- schema; do not mark unapplied integration migrations as applied.
DO $repair$
BEGIN
IF to_regclass('public.gpc_registered_analysis_quota_ledger') IS NOT NULL THEN
  IF to_regprocedure('public.gpc_reserve_registered_analysis_run(uuid,integer,text)') IS NULL THEN
    RAISE EXCEPTION 'existing quota ledger has no admission RPC; manual reconciliation required';
  END IF;
  RETURN;
END IF;
IF to_regclass('public.gpc_scisure_jobs') IS NOT NULL THEN
  RAISE EXCEPTION 'integration schema without quota ledger; manual reconciliation required';
END IF;
-- Fence both sides of the backfill. Refuse work within twice the route's
-- 300-second maxDuration rather than charging an analysis and its not-yet-linked
-- run twice. Older abandoned running rows remain charged, never reset.
LOCK TABLE public.gpc_analyses, public.gpc_analysis_runs IN SHARE ROW EXCLUSIVE MODE;
IF EXISTS(SELECT 1 FROM public.gpc_analysis_runs WHERE status='running'
          AND created_at > now()-interval '10 minutes') THEN
  RAISE EXCEPTION 'running analyses exist; drain or reconcile before quota repair';
END IF;
CREATE TABLE IF NOT EXISTS public.gpc_registered_analysis_quota_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_scope_hash TEXT NOT NULL CHECK (user_scope_hash ~ '^[a-f0-9]{64}$'),
  admission_key TEXT NOT NULL UNIQUE CHECK (admission_key ~ '^[A-Za-z0-9._:-]{1,200}$'),
  analysis_id UUID REFERENCES public.gpc_analyses(id) ON DELETE SET NULL,
  analysis_run_id UUID REFERENCES public.gpc_analysis_runs(id) ON DELETE SET NULL,
  -- No SciSure jobs table exists in production. Reserved for later reconciliation;
  -- no web admission accepts or writes a job identifier.
  job_id UUID,
  state TEXT NOT NULL CHECK (state IN ('reserved','running','completed','failed','uncertain')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gpc_registered_analysis_quota_ledger_scope_state_idx
  ON public.gpc_registered_analysis_quota_ledger(user_scope_hash,state);
ALTER TABLE public.gpc_registered_analysis_quota_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gpc_registered_analysis_quota_ledger FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.gpc_registered_analysis_quota_ledger TO service_role;

-- Preserve all prior usage, including pre-audit saved analyses. Exclude runs
-- already linked to a saved analysis to avoid charging them twice. Existing
-- ledgers (e.g. staging) retain their original receipts without duplicate usage.
INSERT INTO public.gpc_registered_analysis_quota_ledger(user_scope_hash,admission_key,analysis_id,state)
SELECT encode(extensions.digest('user:'||a.user_id::text,'sha256'),'hex'),
       'legacy-analysis:'||a.id::text,a.id,'completed'
FROM public.gpc_analyses a
WHERE NOT EXISTS (SELECT 1 FROM public.gpc_registered_analysis_quota_ledger l
  WHERE l.analysis_id=a.id OR l.analysis_run_id IN
    (SELECT r.id FROM public.gpc_analysis_runs r WHERE r.analysis_id=a.id))
ON CONFLICT(admission_key) DO NOTHING;
INSERT INTO public.gpc_registered_analysis_quota_ledger(user_scope_hash,admission_key,analysis_run_id,state)
SELECT encode(extensions.digest('user:'||r.user_id::text,'sha256'),'hex'),
       'legacy-run:'||r.id::text,r.id,
       CASE r.status WHEN 'completed' THEN 'completed' WHEN 'failed' THEN 'failed' ELSE 'running' END
FROM public.gpc_analysis_runs r
WHERE r.analysis_id IS NULL AND NOT EXISTS
  (SELECT 1 FROM public.gpc_registered_analysis_quota_ledger l WHERE l.analysis_run_id=r.id)
ON CONFLICT(admission_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.gpc_sync_registered_quota_run_state()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE public.gpc_registered_analysis_quota_ledger
  SET state=CASE NEW.status WHEN 'completed' THEN 'completed' WHEN 'failed' THEN 'failed' ELSE 'running' END,
      updated_at=now()
  WHERE analysis_run_id=NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gpc_registered_quota_run_state ON public.gpc_analysis_runs;
CREATE TRIGGER gpc_registered_quota_run_state AFTER UPDATE OF status ON public.gpc_analysis_runs
  FOR EACH ROW EXECUTE FUNCTION public.gpc_sync_registered_quota_run_state();
REVOKE ALL ON FUNCTION public.gpc_sync_registered_quota_run_state() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.gpc_reserve_registered_analysis_run(
  p_user_id UUID,p_limit INTEGER,p_run_source TEXT DEFAULT 'human'
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_scope TEXT := 'user:'||p_user_id::text;
        v_scope_hash TEXT := encode(extensions.digest('user:'||p_user_id::text,'sha256'),'hex');
        v_used INTEGER; v_run UUID;
BEGIN
  IF p_user_id IS NULL OR p_limit IS NULL OR p_limit<1 OR p_limit>100000
     OR p_run_source IS NULL OR p_run_source NOT IN ('human','sentinel') THEN
    RAISE EXCEPTION 'invalid analysis reservation';
  END IF;
  PERFORM 1 FROM auth.users WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'user unavailable'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_scope,0));
  SELECT count(*) INTO v_used FROM public.gpc_registered_analysis_quota_ledger
    WHERE user_scope_hash=v_scope_hash AND state IN ('reserved','running','completed','uncertain');
  IF v_used>=p_limit THEN RAISE EXCEPTION 'analysis quota exhausted'; END IF;
  INSERT INTO public.gpc_analysis_runs(user_id,status,run_source)
    VALUES(p_user_id,'running',p_run_source) RETURNING id INTO v_run;
  INSERT INTO public.gpc_registered_analysis_quota_ledger(user_scope_hash,admission_key,analysis_run_id,state)
    VALUES(v_scope_hash,'run:'||v_run::text,v_run,'running');
  RETURN v_run;
END $$;
REVOKE ALL ON FUNCTION public.gpc_reserve_registered_analysis_run(UUID,INTEGER,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gpc_reserve_registered_analysis_run(UUID,INTEGER,TEXT) TO service_role;
END $repair$;
NOTIFY pgrst,'reload schema';
