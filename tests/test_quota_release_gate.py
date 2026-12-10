"""Real PostgreSQL gate regressions; no production access or HTTP E2E claims."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SQL = ROOT / 'scripts/sql/verify-production-quota.sql'
BIN = Path(os.environ.get('PG_BIN', '/opt/homebrew/opt/postgresql@17/bin'))
if not BIN.exists():
    BIN = Path(shutil.which('psql') or '/missing').parent


class QuotaGateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='quota-gate-', dir=os.environ.get('TMPDIR'))
        cls.root = Path(cls.temp.name)
        cls.env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
        cls.env.update(LC_ALL='C', LANG='C')
        cls.command('initdb', '-D', str(cls.root / 'db'), '-A', 'trust', '-U', 'quota_test', '--no-locale')
        cls.command('pg_ctl', '-D', str(cls.root / 'db'), '-l', str(cls.root / 'log'), '-o', f"-c listen_addresses='' -k {cls.root}", '-w', 'start')

    @classmethod
    def command(cls, name, *args):
        return subprocess.run([str(BIN / name), *args], env=cls.env, capture_output=True, text=True, check=True)

    @classmethod
    def tearDownClass(cls):
        cls.command('pg_ctl', '-D', str(cls.root / 'db'), '-m', 'fast', '-w', 'stop')
        cls.temp.cleanup()

    def query(self, sql):
        return subprocess.run([str(BIN / 'psql'), '-X', '-h', str(self.root), '-U', 'quota_test', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], input=sql, env=self.env, capture_output=True, text=True)

    def setUp(self):
        # Minimal contract fixture, with the real committed admission RPC implementation.
        setup = """
DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS auth CASCADE;
CREATE SCHEMA public; CREATE SCHEMA auth; CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
DO $$ BEGIN CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public TO service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text);
CREATE TABLE public.gpc_analysis_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id), status text, run_source text);
CREATE TABLE public.gpc_registered_analysis_quota_ledger(id uuid DEFAULT gen_random_uuid(), user_scope_hash text, admission_key text UNIQUE, analysis_run_id uuid REFERENCES public.gpc_analysis_runs(id), state text);
ALTER TABLE public.gpc_registered_analysis_quota_ledger ENABLE ROW LEVEL SECURITY;
"""
        setup += (ROOT / 'supabase/migrations/20261001080000_fix_scisure_digest_qualified_path.sql').read_text()
        result = self.query(setup)
        self.assertEqual(result.returncode, 0, result.stderr)

    def gate(self):
        return self.query(SQL.read_text() if SQL.exists() else '')

    def test_valid_limited_admission_rolls_back_all_fixture_rows(self):
        result = self.gate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('quota_release_gate_passed', result.stdout)
        self.assertEqual(self.query('SELECT (SELECT count(*) FROM auth.users)+(SELECT count(*) FROM public.gpc_analysis_runs)+(SELECT count(*) FROM public.gpc_registered_analysis_quota_ledger)').stdout.strip(), '0')

    def test_missing_rpc_blocks_release(self):
        self.query('DROP FUNCTION public.gpc_reserve_registered_analysis_run(uuid,integer,text)')
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('missing quota reservation RPC', result.stderr)

    def test_missing_ledger_blocks_release(self):
        self.query('DROP TABLE public.gpc_registered_analysis_quota_ledger CASCADE')
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('missing quota ledger', result.stderr)

    def test_reservation_error_blocks_even_when_schema_exists(self):
        self.assertEqual(self.query("CREATE OR REPLACE FUNCTION public.gpc_reserve_registered_analysis_run(p_user_id uuid,p_limit integer,p_run_source text DEFAULT 'human') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RAISE EXCEPTION 'injected limited admission failure'; END $$").returncode, 0)
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('injected limited admission failure', result.stderr)

    def test_service_role_execute_is_required(self):
        self.query('REVOKE EXECUTE ON FUNCTION public.gpc_reserve_registered_analysis_run(uuid,integer,text) FROM service_role')
        self.assertNotEqual(self.gate().returncode, 0)

    def test_unlimited_style_rpc_that_ignores_limit_is_rejected(self):
        self.assertEqual(self.query("CREATE OR REPLACE FUNCTION public.gpc_reserve_registered_analysis_run(p_user_id uuid,p_limit integer,p_run_source text DEFAULT 'human') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE r uuid; BEGIN INSERT INTO gpc_analysis_runs(user_id,status,run_source) VALUES($1,'running',$3) RETURNING id INTO r; INSERT INTO gpc_registered_analysis_quota_ledger(user_scope_hash,admission_key,analysis_run_id,state) VALUES(encode(extensions.digest('user:'||$1::text,'sha256'),'hex'),'run:'||r::text,r,'running'); RETURN r; END $$").returncode, 0)
        result = self.gate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('limited admission did not enforce quota', result.stderr)


if __name__ == '__main__':
    unittest.main()
