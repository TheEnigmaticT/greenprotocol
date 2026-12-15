"""Verified nonclassification is not a missing PubChem result or process safety."""
import pytest
from scoring.models import ChemicalInput
from scoring.p3_less_hazardous import score_p3
from scoring.p10_degradation import score_p10
from scoring.p12_accident_prevention import score_p12

SCORERS = [score_p3, score_p10, score_p12]


def water(**changes):
    fields = dict(name="RODI water", quantity_g=10, reference_name="RODI water",
                  reference_smiles="O", reference_status="available",
                  reference_provenance="cache", reference_hcodes=[])
    return ChemicalInput.model_validate(fields | changes)


@pytest.mark.parametrize("scorer", SCORERS)
def test_resolved_water_has_cited_nonclassification_not_invented_codes(scorer):
    c = water()
    result = scorer([c], {c.name: []})
    assert result.score == 0
    evidence = result.details["hazard_evidence"][0]
    assert evidence["status"] == "verified_nonclassification"
    assert evidence["identity_provenance"] == "cache"
    assert evidence["hcodes"] == []
    assert evidence["sources"][0]["url"].startswith("https://")
    assert "not" in evidence["limitations"].lower()
    assert "curated_water_sds" in result.data_sources


@pytest.mark.parametrize("scorer", SCORERS)
@pytest.mark.parametrize("changes", [
    {"reference_status": None}, {"reference_status": "candidate"},
    {"reference_status": "solution"}, {"reference_status": "unavailable"},
    {"reference_smiles": None}, {"reference_smiles": "O.CCO"},
    {"reference_smiles": "[2H]O[2H]"}, {"reference_provenance": None},
    {"name": "aqueous solution"}, {"name": "salt water"},
    {"reference_name": "water mixture"}, {"reference_name": None},
    {"reference_hcodes": ["H314"]},
])
def test_no_nonclassification_without_exact_resolved_pure_identity(scorer, changes):
    c = water(**changes)
    assert scorer([c], {c.name: []}).score == -1


@pytest.mark.parametrize("scorer", SCORERS)
def test_unknown_empty_codes_still_block_whole_score(scorer):
    c = water()
    unknown = ChemicalInput(name="unknown", quantity_g=1, reference_status="available")
    result = scorer([c, unknown], {c.name: [], "unknown": []})
    assert result.score == -1
    assert {m["chemical"] for m in result.details["missing_inputs"]} == {"unknown"}
    assert result.details["hazard_evidence"][0]["status"] == "verified_nonclassification"


@pytest.mark.parametrize("scorer", SCORERS)
def test_verified_water_does_not_supply_missing_mass(scorer):
    c = water(quantity_g=None)
    result = scorer([c], {c.name: []})
    assert result.score == -1
    assert result.details["missing_inputs"][0]["input"] == "quantity_g"


@pytest.mark.parametrize("scorer", SCORERS)
def test_water_citation_does_not_erase_reported_hazards(scorer):
    c = water()
    result = scorer([c], {c.name: ["H225", "H314", "H410"]})
    assert result.score > 0
    assert not result.details.get("hazard_evidence")


@pytest.mark.parametrize("scorer", SCORERS)
def test_repeated_name_mixture_does_not_inherit_water_exemption(scorer):
    pure = water()
    mixture = water(reference_status="solution", reference_smiles="O.CCO")
    assert scorer([pure, mixture], {pure.name: []}).score == -1


@pytest.mark.parametrize("scorer", SCORERS)
def test_method_scoped_citations_and_limitations(scorer):
    # Characterization of the source boundary: aquatic evidence is required
    # for P10, not an extrapolation from OSHA nonclassification.
    result = scorer([water()], {})
    evidence = result.details["hazard_evidence"][0]
    source = evidence["sources"][0]
    if result.principle_number == 10:
        assert source["publisher"] == "Takara Bio"
        assert "aquatic" in source["quote"]
        assert "chronic Not classified" in source["additional_quote"]
    else:
        assert source["publisher"] == "Sigma-Aldrich"
        assert source["revision_date"] == "2025-09-13"
    assert "not proof of safety, biodegradability" in evidence["limitations"]


@pytest.mark.parametrize("scorer", SCORERS)
def test_cited_water_does_not_hide_other_classified_hazard(scorer):
    # Characterization: both substances contribute their declared masses;
    # curated zero is not permission to drop the hazardous substance.
    hazardous = ChemicalInput(name="classified substance", quantity_g=10,
                              reference_status="available")
    codes = {hazardous.name: ["H225", "H314", "H410"]}
    solo = scorer([hazardous], codes)
    combined = scorer([water(), hazardous], codes)
    assert combined.score > 0
    assert combined.score == pytest.approx(solo.score / 2, abs=0.01)
    assert combined.details["total_mass_g"] == 20
