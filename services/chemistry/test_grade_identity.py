"""Grade labels are source text, not new compounds or permission for fuzzy matching."""
import asyncio
from unittest.mock import AsyncMock

import pytest

import chem21
import converter
import main
from identity import exact_identity_candidates, preferred_identity_name, resolve_cached_identity
from scoring.models import ChemicalInput
from scoring.p3_less_hazardous import score_p3
from scoring.p5_safer_solvents import score_p5
from scoring.p10_degradation import score_p10
from scoring.p12_accident_prevention import score_p12
from synonyms import resolve_synonym

WATER_LABELS = [
    "ultrapure water", "Ultra-pure water", "ultra pure water", "H₂O", "distilled water",
    "double-distilled water", "deionised water", "Milli-Q", "Milli Q water",
    "dH2O", "Type 1 water", "water (ultrapure)", "water, ultrapure",
    "double distilled water", "ddH2O", "purified water", "DI water",
    "RO/DI water", "Milli-Q water", "MilliQ water", "Type I water",
    "Type II water", "Type III water", "water (HPLC grade)",
]
SOLVENT_LABELS = [
    ("HPLC grade acetonitrile", "Acetonitrile"),
    ("acetonitrile HPLC grade", "Acetonitrile"),
    ("acetonitrile, HPLC grade", "Acetonitrile"),
    ("MeCN (LC-MS grade)", "Acetonitrile"),
    ("LC/MS grade MeOH", "Methanol"),
    ("ethanol (analytical grade)", "Ethanol"),
    ("ACS grade acetone", "Acetone"),
    ("DMF, reagent grade", "N,N-Dimethylformamide"),
    ("spectroscopic grade THF", "Tetrahydrofuran"),
    ("HPLC-grade methanol", "Methanol"),
    ("water (LC-MS-grade)", "Water"),
]
UNSAFE_LABELS = [
    "heavy water", "D2O", "D₂O", "deuterated water", "salt water",
    "water mixture", "water/ethanol", "water with 0.1% formic acid",
    "HPLC grade water with acetonitrile", "ultrapure water solution",
    "acetonitrile (HPLC grade, 0.1% TFA)", "95% ethanol (ACS grade)",
    "HPLC grade unknown solvent", "HPLC grade sodium chloride",
    "heavy water (water)", "water (ethanol mixture)",
    "water (D2O)", "water (ethanol)", "water (HPLC grade) with salt",
]


@pytest.mark.parametrize("label,canonical", [(x, "Water") for x in WATER_LABELS] + SOLVENT_LABELS)
def test_grade_resolution_is_shared_and_source_preserving(label, canonical):
    assert resolve_synonym(label) == canonical
    assert preferred_identity_name(label) == canonical
    assert exact_identity_candidates(label)[0] == canonical
    record = {"identity": canonical}
    assert resolve_cached_identity(label, lambda key: record if key == canonical else None) == (canonical, record)


@pytest.mark.parametrize("label", UNSAFE_LABELS)
def test_grade_resolution_never_reduces_modified_or_unknown_materials(label):
    assert resolve_synonym(label) == label
    assert preferred_identity_name(label) == label
    assert "Water" not in exact_identity_candidates(label)
    assert resolve_cached_identity(label, lambda key: {} if key != "Water" else {"cid": 962})[1] is None


def water_input(label):
    return ChemicalInput(name=label, reference_name=label, quantity_g=10,
                         role="solvent", reference_status="available",
                         reference_smiles="O", reference_provenance="cache", reference_hcodes=[])


@pytest.mark.parametrize("label", WATER_LABELS)
@pytest.mark.parametrize("scorer", [score_p3, score_p10, score_p12])
def test_grade_water_retains_verified_hazard_evidence(label, scorer):
    result = scorer([water_input(label)], {})
    assert result.score == 0
    assert result.details["hazard_evidence"][0]["chemical"] == label
    assert result.details["hazard_evidence"][0]["status"] == "verified_nonclassification"


@pytest.mark.parametrize("label", UNSAFE_LABELS)
def test_modified_water_does_not_inherit_nonclassification(label):
    assert score_p3([water_input(label)], {}).score == -1


@pytest.mark.parametrize("label,canonical", [(x, "Water") for x in WATER_LABELS] + SOLVENT_LABELS)
def test_chem21_and_p5_use_the_grade_identity(label, canonical):
    assert chem21.lookup_solvent(label) == chem21.lookup_solvent(canonical)
    result = score_p5([water_input(label)])
    baseline = score_p5([water_input(canonical)])
    assert result.score == baseline.score >= 0
    assert result.details["solvents"][0]["name"] == label


@pytest.mark.parametrize("label", UNSAFE_LABELS)
def test_chem21_does_not_classify_unsafe_label_as_pure_water(label):
    assert chem21.lookup_solvent(label) is None


@pytest.mark.parametrize("cached", [False, True])
@pytest.mark.parametrize("label,canonical,smiles", [
    ("ultrapure water", "Water", "O"), ("H₂O", "Water", "O"),
    ("MeCN (LC-MS grade)", "Acetonitrile", "CC#N"),
])
def test_conversion_lookup_cache_and_hcodes_share_identity(monkeypatch, cached, label, canonical, smiles):
    record = {"cid": 962 if smiles == "O" else 6342, "canonical_smiles": smiles,
              "molecular_weight": 18.015 if smiles == "O" else 41.05,
              "density_g_per_ml": 1, "ghs_hazards": [], "ghs_status": "confirmed",
              "green_alternatives": [], "citations": []}
    records = {canonical.casefold(): record} if cached else {}
    writes = []
    monkeypatch.setattr(converter.cache, "get", lambda key: records.get(key.casefold()))
    def put(key, value):
        writes.append(key)
        records[key.casefold()] = value
    monkeypatch.setattr(converter.cache, "put", put)
    store = AsyncMock()
    store.get_cache.return_value = None
    monkeypatch.setattr(converter, "get_reference_store", lambda: store)
    lookup = AsyncMock(return_value=dict(record))
    monkeypatch.setattr(converter, "lookup_chemical", lookup)
    monkeypatch.setattr(converter, "lookup_hcodes_with_details", AsyncMock(return_value=[]))
    monkeypatch.setattr(converter, "last_ghs_status", lambda: "confirmed")
    result = asyncio.run(converter.convert(label, "10 mL"))
    assert result.chemical_name == label
    assert result.smiles == smiles
    assert result.input_quantity == "10 mL" and result.quantity_g == 10
    assert result.reference_status == "available"
    if cached:
        lookup.assert_not_awaited()
        store.get_cache.assert_not_awaited()
    else:
        lookup.assert_awaited_once_with(canonical)
        store.get_cache.assert_awaited_once_with(canonical)
        store.upsert_cache.assert_awaited_once()
        assert store.upsert_cache.await_args.args[0] == canonical
        assert writes == [canonical]
    # H-codes are indexed by occurrence name but retrieved by the same identity.
    records[canonical.casefold()]["ghs_hazards"] = [{"code": "H225"}]
    assert main._hcodes_from_cache(label) == ["H225"]
