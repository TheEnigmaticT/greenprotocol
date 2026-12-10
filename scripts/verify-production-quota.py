#!/usr/bin/env python3
"""Production-only quota compatibility/admission gate; transactional, not HTTP E2E.

Uses only an explicitly supplied Management API credential. No CLI link, local
keychain fallback, migrations, Environment approval bypass or credential output.
"""
import json
import os
from pathlib import Path
import sys
import urllib.error
import urllib.request

PROJECT_REF = 'jjxvlofcnyiqrtvwccsq'


def verify(project_ref: str, token: str) -> None:
    if project_ref != PROJECT_REF:
        raise RuntimeError('Explicit intended production project assertion failed')
    if not token.strip():
        raise RuntimeError('SUPABASE_ACCESS_TOKEN is required for the production schema gate')
    query = (Path(__file__).parent / 'sql/verify-production-quota.sql').read_text()
    request = urllib.request.Request(
        f'https://api.supabase.com/v1/projects/{PROJECT_REF}/database/query',
        data=json.dumps({'query': query}).encode(),
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            receipt = json.loads(response.read())
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'Production quota gate rejected by database/API (HTTP {error.code}); deployment blocked') from None
    if receipt != [{'result': 'quota_release_gate_passed'}]:
        raise RuntimeError('Production quota gate did not return the exact rollback-completed receipt')


if __name__ == '__main__':
    try:
        verify(os.environ.get('SUPABASE_PROJECT_REF', ''), os.environ.get('SUPABASE_ACCESS_TOKEN', ''))
    except Exception as error:
        # Never emit response bodies, request headers or credentials.
        print(f'Production quota gate failed: {type(error).__name__}: {error}', file=sys.stderr)
        raise SystemExit(1)
    print(f'PASS production={PROJECT_REF}: schema + limited registered admission, rolled back (not HTTP E2E)')
