import asyncio
from unittest.mock import AsyncMock

import pytest
import converter
import pubchem


@pytest.fixture
def lookup(monkeypatch):
    store = AsyncMock()
    store.get_cache.return_value = None
    monkeypatch.setattr(converter, 'get_reference_store', lambda: store)
    monkeypatch.setattr(converter.cache, 'get', lambda key: None)
    monkeypatch.setattr(converter.cache, 'put', lambda *args: None)
    monkeypatch.setattr(pubchem, 'lookup_local_properties', lambda name: None)
    calls = []

    async def fetch(url, label):
        calls.append(url)
        if '/compound/' in url or 'unknown-xyz' in url:
            pubchem._last_lookup_failure.set({'status': 'terminal_not_found', 'http_status': 404})
            return None
        if 'busy-xyz' in url:
            pubchem._last_lookup_failure.set({'status': 'retryable', 'http_status': 503})
            return None
        pubchem._last_lookup_failure.set(None)
        return {'IdentifierList': {'SID': [3, 5] if '30525-' in url else [1, 3]}}

    monkeypatch.setattr(pubchem, 'fetch_pubchem_json', fetch)
    return calls, store


def test_polymer_is_not_monomer(lookup):
    calls, store = lookup
    result = asyncio.run(converter.convert('Paraformaldehyde', '2 g'))
    assert result.reference_status == 'substance'
    assert result.substance_ids == [3] and result.cas == '30525-89-4'
    assert result.quantity_g == 2 and result.quantity_mol is None
    assert result.molecular_weight is None and not result.ghs_hazards
    assert result.material_evidence and len(calls) == 3
    store.get_cache.return_value = store.upsert_cache.await_args.args[1]
    cached = asyncio.run(converter.convert('paraformaldehyde', '3 g'))
    assert cached.cached and cached.reference_status == 'substance'
    assert cached.quantity_g == 3 and cached.material_evidence and len(calls) == 3


@pytest.mark.parametrize('name,status', [('polymer-xyz', 'candidate'), ('unknown-xyz', 'terminal_not_found'), ('busy-xyz', 'queued')])
def test_other_materials(lookup, name, status):
    calls, store = lookup
    result = asyncio.run(converter.convert(name, '2 g'))
    assert len(calls) == 2 and result.reference_status == status
    assert not result.material_evidence and not result.ghs_hazards
    store.upsert_cache.assert_not_awaited()


def test_lab_labels(lookup):
    assert converter._resolve_cached_alias('RODI water')[0].lower() == 'water'
    for name in ('PBS', '10x Phosphate Buffered Saline pH 6.85'):
        assert asyncio.run(converter.convert(name, '1 mL')).reference_status == 'indefinite'
    assert not lookup[0]
