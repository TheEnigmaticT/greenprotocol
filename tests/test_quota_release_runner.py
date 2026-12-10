"""Restricted verifier credential/target and workflow boundaries (no network)."""
from email.message import Message
import importlib.util
import json
from pathlib import Path
import socket
import unittest
import urllib.error
from unittest.mock import patch, MagicMock

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/verify-production-quota.py'
PROJECT = 'jjxvlofcnyiqrtvwccsq'
RECEIPT = dict(project_ref=PROJECT, check='registered_quota_admission', version=1,
               result='quota_release_gate_passed')


class RunnerTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('quota_gate', SCRIPT)
        assert spec is not None and spec.loader is not None
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def response(self, receipt):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps(receipt).encode()
        return response

    def test_wrong_project_is_refused_before_network(self):
        with patch.object(self.module.urllib.request, 'build_opener') as network:
            for project in ('', 'qqyzyezwlzvckjtggoes'):
                with self.assertRaisesRegex(RuntimeError, 'intended production project'):
                    self.module.verify(project, 'token')
            network.assert_not_called()

    def test_missing_credential_is_refused_before_network(self):
        with patch.object(self.module.urllib.request, 'build_opener') as network:
            for token in ('', '   '):
                with self.assertRaisesRegex(RuntimeError, 'QUOTA_VERIFIER_TOKEN'):
                    self.module.verify(PROJECT, token)
            network.assert_not_called()

    def test_fixed_endpoint_empty_body_scoped_token_and_timeout(self):
        with patch.object(self.module.urllib.request, 'build_opener') as factory:
            opener = factory.return_value
            opener.open.return_value = self.response(RECEIPT)
            with patch.dict('os.environ', {'SUPABASE_ACCESS_TOKEN': 'never-send-this'}):
                self.module.verify(PROJECT, 'restricted-test-token')
            request = opener.open.call_args.args[0]
            self.assertEqual(request.full_url, f'https://{PROJECT}.supabase.co/functions/v1/release-quota-verifier')
            self.assertEqual(request.method, 'POST')
            self.assertEqual(request.data, b'{}')
            self.assertEqual(request.get_header('Authorization'), 'Bearer restricted-test-token')
            self.assertEqual(request.get_header('Content-type'), 'application/json')
            self.assertEqual(opener.open.call_args.kwargs, {'timeout': 45})

    def test_only_exact_typed_receipt_is_accepted(self):
        invalid = [[], None, 'quota_release_gate_passed', {'result': RECEIPT['result']},
                   {**RECEIPT, 'extra': True}, {**RECEIPT, 'error': 'denied'},
                   {**RECEIPT, 'project_ref': 'other'}, {**RECEIPT, 'check': 'other'},
                   {**RECEIPT, 'version': True}, {**RECEIPT, 'version': 1.0},
                   {**RECEIPT, 'version': '1'}, {**RECEIPT, 'result': 'failed'}]
        for receipt in invalid:
            with self.subTest(receipt=receipt), patch.object(self.module.urllib.request, 'build_opener') as factory:
                factory.return_value.open.return_value = self.response(receipt)
                with self.assertRaisesRegex(RuntimeError, 'receipt'):
                    self.module.verify(PROJECT, 'test-token')

    def test_transport_and_json_errors_fail_closed_without_echoing_details(self):
        for error in (socket.timeout('secret-detail'), urllib.error.URLError('secret-detail'),
                      urllib.error.HTTPError('url', 403, 'secret-detail', Message(), None)):
            with self.subTest(error=type(error)), patch.object(self.module.urllib.request, 'build_opener') as factory:
                factory.return_value.open.side_effect = error
                with self.assertRaises(RuntimeError) as raised:
                    self.module.verify(PROJECT, 'test-token')
                self.assertNotIn('secret-detail', str(raised.exception))
        with patch.object(self.module.urllib.request, 'build_opener') as factory:
            response = factory.return_value.open.return_value
            response.__enter__.return_value.read.return_value = b'not-json-secret'
            with self.assertRaises(RuntimeError) as raised:
                self.module.verify(PROJECT, 'test-token')
            self.assertNotIn('not-json-secret', str(raised.exception))

    def test_redirects_are_refused(self):
        handler = self.module.NoRedirect()
        self.assertIsNone(handler.redirect_request(None, None, 302, 'redirect', {}, 'https://other.test'))

    def test_entrypoint_uses_only_restricted_credential(self):
        text = SCRIPT.read_text()
        self.assertIn("os.environ.get('QUOTA_VERIFIER_TOKEN', '')", text)
        self.assertNotIn('SUPABASE_ACCESS_TOKEN', text)
        self.assertNotIn('verify-production-quota.sql', text)
        self.assertNotIn('api.supabase.com', text)


class WorkflowTests(unittest.TestCase):
    def test_production_gate_precedes_deploy_inside_approval_job(self):
        text = (ROOT / '.github/workflows/release-production.yml').read_text()
        self.assertIn('environment: production', text)
        self.assertLess(text.index('python scripts/verify-production-quota.py'), text.index('run: bash scripts/deploy-chemistry-cloud-run.sh'))
        self.assertIn('QUOTA_VERIFIER_TOKEN: ${{ secrets.QUOTA_VERIFIER_TOKEN }}', text)
        self.assertNotIn('SUPABASE_ACCESS_TOKEN', text)
        self.assertIn('SUPABASE_PROJECT_REF: jjxvlofcnyiqrtvwccsq', text)
        self.assertIn('secrets.GCP_PRODUCTION_RELEASE_CREDENTIALS', text)

    def test_ci_executes_gate_regressions(self):
        text = (ROOT / '.github/workflows/ci.yml').read_text()
        self.assertIn("python -m unittest discover -s tests -p 'test_quota_release*.py' -v", text)
        self.assertIn('tests/quota-release-web.test.mjs', text)


if __name__ == '__main__':
    unittest.main()
