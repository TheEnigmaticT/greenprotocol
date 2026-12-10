"""Restricted verifier database acceptance on disposable real PostgreSQL."""
from pathlib import Path
import test_quota_release_gate as base

ROOT=base.ROOT
MIGRATION=ROOT/'supabase/migrations/20261210010000_add_restricted_quota_verifier.sql'

class RestrictedVerifierTests(base.QuotaGateTests):
    def setUp(self):
        super().setUp()
        if MIGRATION.exists():
            result=self.query(MIGRATION.read_text())
            self.assertEqual(result.returncode,0,result.stderr)

    def gate(self):
        return self.query("SET ROLE service_role; SELECT public.gpc_verify_registered_quota_release(); RESET ROLE;")

    def test_browser_roles_cannot_invoke_verifier(self):
        for role in ['anon','authenticated']:
            r=self.query('SET ROLE '+role+'; SELECT public.gpc_verify_registered_quota_release();')
            self.assertNotEqual(r.returncode,0)
        # A denied browser request is not proof the service path works.
        r=self.gate();self.assertEqual(r.returncode,0,r.stderr)

    def test_failure_rolls_back_before_propagating(self):
        r=self.query("CREATE OR REPLACE FUNCTION public.gpc_reserve_registered_analysis_run(p_user_id uuid,p_limit integer,p_run_source text DEFAULT 'human') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RAISE EXCEPTION 'injected limited admission failure'; END $$")
        self.assertEqual(r.returncode,0,r.stderr)
        r=self.gate();self.assertNotEqual(r.returncode,0)
        self.assertIn('injected limited admission failure',r.stderr)
        self.assertEqual(self.query('SELECT (SELECT count(*) FROM auth.users)+(SELECT count(*) FROM public.gpc_analysis_runs)+(SELECT count(*) FROM public.gpc_registered_analysis_quota_ledger)').stdout.strip(),'0')
