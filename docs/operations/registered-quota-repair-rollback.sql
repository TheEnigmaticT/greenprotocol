-- Emergency rollback only. Restores the pre-repair (broken) admission state.
-- NEVER execute if any new quota receipt exists: preserve customer admissions.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtextextended('gcai:registered-quota-schema-repair',0));
LOCK TABLE public.gpc_registered_analysis_quota_ledger IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.gpc_registered_analysis_quota_ledger
    WHERE admission_key NOT LIKE 'legacy-analysis:%' AND admission_key NOT LIKE 'legacy-run:%') THEN
    RAISE EXCEPTION 'rollback refused: post-repair admissions exist; do not discard customer usage';
  END IF;
  IF to_regclass('public.gpc_scisure_jobs') IS NOT NULL THEN
    RAISE EXCEPTION 'rollback refused: integration schema changed since repair';
  END IF;
END $$;
DROP TRIGGER gpc_registered_quota_run_state ON public.gpc_analysis_runs;
DROP FUNCTION public.gpc_sync_registered_quota_run_state();
DROP FUNCTION public.gpc_reserve_registered_analysis_run(UUID,INTEGER,TEXT);
DROP TABLE public.gpc_registered_analysis_quota_ledger;
DELETE FROM supabase_migrations.schema_migrations WHERE version='20261210000000' AND name='repair_registered_analysis_quota';
NOTIFY pgrst,'reload schema';
COMMIT;
