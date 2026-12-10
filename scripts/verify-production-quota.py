#!/usr/bin/env python3
"""Production quota gate via a fixed, restricted rollback-check verifier.

No caller SQL, local credential fallback, or Environment approval bypass.
"""
import json
import os
import sys
import urllib.error
import urllib.request

PROJECT_REF = 'jjxvlofcnyiqrtvwccsq'
RECEIPT = {
    'project_ref': PROJECT_REF,
    'check': 'registered_quota_admission',
    'version': 1,
    'result': 'quota_release_gate_passed',
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verify(project_ref: str, token: str) -> None:
    if project_ref != PROJECT_REF:
        raise RuntimeError('Explicit intended production project assertion failed')
    if not token.strip():
        raise RuntimeError('QUOTA_VERIFIER_TOKEN is required for the production quota gate')
    try:
        request = urllib.request.Request(
            f'https://{PROJECT_REF}.supabase.co/functions/v1/release-quota-verifier',
            data=b'{}',
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=45) as response:
            receipt = json.loads(response.read())
    except Exception:
        # Do not echo transport exceptions, response bodies, headers or tokens.
        raise RuntimeError('Production quota verifier request failed; deployment blocked') from None
    if (type(receipt) is not dict or receipt != RECEIPT
            or type(receipt.get('version')) is not int):
        raise RuntimeError('Production quota gate did not return the exact rollback-completed receipt')


if __name__ == '__main__':
    try:
        verify(os.environ.get('SUPABASE_PROJECT_REF', ''), os.environ.get('QUOTA_VERIFIER_TOKEN', ''))
    except Exception as error:
        print(f'Production quota gate failed: {error}', file=sys.stderr)
        raise SystemExit(1)
    print(f'PASS production={PROJECT_REF}: schema + limited registered admission, rolled back (not HTTP E2E)')
