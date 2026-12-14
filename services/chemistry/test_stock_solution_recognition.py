"""Exact stock recognition must never borrow a pure solute reference."""
import asyncio

import pytest

import converter
from synonyms import resolve_synonym


@pytest.mark.parametrize(('name', 'quantity', 'concentration'), [
    ('5M Sodium Hydroxide', '2.5mL', '5M'),
    ('5 M sodium hydroxide', '2.5 mL', '5 M'),
    ('Sodium Hydroxide', '2.5mL of 5M', '5M'),
    ('Sodium Hydroxide', '2.5 mL of 5 M', '5 M'),
])
def test_stock_conversion_is_reference_free(monkeypatch, name, quantity, concentration):
    def forbidden(*args, **kwargs):
        raise AssertionError('stock must not touch references or caches')
    for attr in ('get', 'put'):
        monkeypatch.setattr(converter.cache, attr, forbidden)
    for attr in ('lookup_chemical', 'get_reference_store', 'get_vetted_evidence', 'lookup_hcodes_with_details'):
        monkeypatch.setattr(converter, attr, forbidden)
    result = asyncio.run(converter.convert(name, quantity))
    assert result.data_source == result.reference_status == 'solution'
    assert result.solute_name == 'Sodium hydroxide'
    assert result.concentration == concentration
    assert result.chemical_name == name
    assert result.input_quantity == quantity
    assert result.cached is False
    assert not result.reference_queued
    for field in ('cas', 'smiles', 'molecular_formula', 'molecular_weight', 'density_g_per_ml',
                  'quantity_g', 'quantity_kg', 'quantity_mol'):
        assert getattr(result, field) is None
    assert result.ghs_hazards == result.green_alternatives == result.citations == []
    assert result.parsed_value == 2.5
    assert result.parsed_unit.lower() == 'ml'
    assert result.warnings


def test_exact_corroborated_tetrahydrate_alias():
    assert resolve_synonym('Ammonium molybdate tetrahydrate') == 'Ammonium heptamolybdate tetrahydrate'


@pytest.mark.parametrize('name', ['Ammonium molybdate', 'Ammonium molybdate dihydrate',
                                  'Ammonium molybdate tetrahydrate mixture', 'Sodium molybdate tetrahydrate'])
def test_molybdate_alias_does_not_guess_other_identities(name):
    assert resolve_synonym(name) == name


@pytest.mark.parametrize(('name', 'quantity'), [
    ('Sodium Hydroxide', '2.5mL'),
    ('5mM Sodium Hydroxide', '2.5mL'),
    ('5m Sodium Hydroxide', '2.5mL'),
    ('15M Sodium Hydroxide', '2.5mL'),
    ('5M Sodium Hydroxide mixture', '2.5mL'),
    ('5M Sodium Hydroxide / methanol', '2.5mL'),
    ('5M Potassium Hydroxide', '2.5mL'),
    ('Sodium Hydroxide', '2.5mL of 5mM'),
    ('Sodium Hydroxide', '2.5mL of 5M and methanol'),
    ('Sodium Hydroxide mixture', '2.5mL of 5M'),
])
def test_stock_recognition_does_not_generalize(name, quantity):
    from stock_solutions import recognize_stock_solution
    assert recognize_stock_solution(name, quantity) is None


def test_pure_solute_stays_a_pure_reference(monkeypatch):
    record = {'molecular_weight': 40.0, 'ghs_hazards': [],
              'ghs_status': 'confirmed', 'green_alternatives': []}
    monkeypatch.setattr(converter.cache, 'get', lambda name: record)
    result = asyncio.run(converter.convert('Sodium Hydroxide', '1g'))
    assert result.data_source == 'cache'
    assert result.molecular_weight == 40.0
    assert result.quantity_g == 1.0
    assert result.solute_name is result.concentration is None


def test_exact_alias_is_used_by_real_conversion_pipeline(monkeypatch):
    looked_up = []
    def reference(name):
        looked_up.append(name)
        if name == 'Ammonium heptamolybdate tetrahydrate':
            return {'molecular_weight': 1235.86, 'ghs_hazards': [],
                    'ghs_status': 'confirmed', 'green_alternatives': []}
        return None
    monkeypatch.setattr(converter.cache, 'get', reference)
    result = asyncio.run(converter.convert('Ammonium molybdate tetrahydrate', '1g'))
    assert looked_up == ['Ammonium heptamolybdate tetrahydrate']
    assert result.data_source == 'cache'
    assert result.molecular_weight == 1235.86
    assert result.quantity_g == 1.0
