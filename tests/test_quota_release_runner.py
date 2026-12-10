"""Credential/target and workflow boundary tests (no network)."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch, MagicMock

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/verify-production-quota.py'


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(SCRIPT.exists(), 'production quota runner is missing')
        spec = importlib.util.spec_from_file_location('quota_gate', SCRIPT)
        assert spec is not None and spec.loader is not None
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def test_wrong_project_is_refused_before_network(self):
        with patch.object(self.module.urllib.request, 'urlopen') as network:
            with self.assertRaisesRegex(RuntimeError, 'intended production project'):
                self.module.verify('qqyzyezwlzvckjtggoes', 'token')
            network.assert_not_called()

    def test_missing_credential_is_refused_before_network(self):
        with patch.object(self.module.urllib.request, 'urlopen') as network:
            with self.assertRaisesRegex(RuntimeError, 'SUPABASE_ACCESS_TOKEN'):
                self.module.verify(self.module.PROJECT_REF, '')
            network.assert_not_called()

    def test_exact_destination_and_rollback_sql_are_sent(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps([{'result': 'quota_release_gate_passed'}]).encode()
        with patch.object(self.module.urllib.request, 'urlopen', return_value=response) as network:
            self.module.verify(self.module.PROJECT_REF, 'test-token')
            request = network.call_args.args[0]
            self.assertEqual(request.full_url, 'https://api.supabase.com/v1/projects/jjxvlofcnyiqrtvwccsq/database/query')
            self.assertEqual(json.loads(request.data)['query'], (ROOT / 'scripts/sql/verify-production-quota.sql').read_text())

    def test_malformed_success_fails_closed(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b'[]'
        with patch.object(self.module.urllib.request, 'urlopen', return_value=response):
            with self.assertRaisesRegex(RuntimeError, 'receipt'):
                self.module.verify(self.module.PROJECT_REF, 'test-token')


class WorkflowTests(unittest.TestCase):
    def test_production_gate_precedes_deploy_inside_approval_job(self):
        text = (ROOT / '.github/workflows/release-production.yml').read_text()
        self.assertIn('environment: production', text)
        self.assertIn('python scripts/verify-production-quota.py', text)
        self.assertLess(text.index('python scripts/verify-production-quota.py'), text.index('run: bash scripts/deploy-chemistry-cloud-run.sh'))
        self.assertIn('secrets.SUPABASE_ACCESS_TOKEN', text)
        self.assertIn('SUPABASE_PROJECT_REF: jjxvlofcnyiqrtvwccsq', text)

    def test_ci_executes_gate_regressions(self):
        text = (ROOT / '.github/workflows/ci.yml').read_text()
        self.assertIn("python -m unittest discover -s tests -p 'test_quota_release*.py' -v", text)


if __name__ == '__main__':
    unittest.main()
