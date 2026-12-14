"""Deidentified, offline evidence-contract tests through actual principle scorers."""
import pytest

from scoring.models import ChemicalInput, ScoreProvenance
from scoring.p1_waste_prevention import score_p1
from scoring.p3_less_hazardous import score_p3
from scoring.p5_safer_solvents import score_p5
from scoring.p7_renewable_feedstocks import score_p7
from scoring.p9_catalysis import score_p9
from scoring.p10_degradation import score_p10
from scoring.p12_accident_prevention import score_p12

MASS_SCORERS = [score_p1, score_p5, score_p7, score_p9]
HAZARD_SCORERS = [score_p3, score_p10, score_p12]


def chem(name, mass=None, role="reagent", **kwargs):
    return ChemicalInput(name=name, quantity_g=mass, role=role, **kwargs)


def unavailable(result):
    assert result.score == result.normalized == -1
    assert result.confidence == ScoreProvenance.UNAVAILABLE
    assert result.applicability == "applicable"
    assert result.details["missing_inputs"]
    assert result.details["provenance"].startswith("unavailable:")
    findings = result.details.get("partial_findings", [])
    assert isinstance(findings, list)
    assert all(isinstance(item, str) for item in findings)
    return findings


@pytest.mark.parametrize("scorer", MASS_SCORERS)
def test_partial_mass_is_occurrence_subtotal_not_waste(scorer):
    role = "solvent" if scorer is score_p5 else "reagent"
    result = scorer([chem("ethanol", 2, role), chem("ethanol", None, role),
                     chem("output", 1000, "product")])
    assert unavailable(result) == ["Known mass subtotal: 2 g across 1/2 evaluated occurrences."]
    assert result.details["missing_inputs"] == [
        {"chemical": "ethanol", "input": "quantity_g", "reason": "missing_or_nonpositive"}]


@pytest.mark.parametrize("scorer", MASS_SCORERS)
@pytest.mark.parametrize("mass", [None, 0, -1, float("nan"), float("inf")])
def test_no_supported_mass_means_no_findings(scorer, mass):
    role = "solvent" if scorer is score_p5 else "reagent"
    assert unavailable(scorer([chem("ethanol", mass, role)])) == []


def test_p9_excludes_known_solvent_from_subtotal():
    assert unavailable(score_p9([chem("ethanol", 400, "solvent"), chem("reagent")])) == []


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
def test_partial_hazard_identifies_supported_name_without_safety_inference(scorer):
    result = scorer([chem("identified", 2), chem("unresolved")],
                    {"identified": ["H350", "H225"], "outside": ["H410"]})
    assert unavailable(result) == [
        "Known mass subtotal: 2 g across 1/2 evaluated occurrences.",
        "GHS evidence for identified: H225, H350."]
    assert result.details["_summary"]


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
def test_missing_mass_still_exposes_supported_hazards(scorer):
    assert unavailable(scorer([chem("identified")], {"identified": ["H315"]})) == [
        "GHS evidence for identified: H315."]


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
@pytest.mark.parametrize("status", ["solution", "candidate", "substance", "indefinite", "unavailable", "queued", "terminal_not_found"])
def test_unresolved_or_different_form_never_borrows_neat_hazards(scorer, status):
    result = scorer([chem("shared label", reference_status=status),
                     chem("unknown")], {"shared label": ["H350"]})
    assert unavailable(result) == []


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
def test_explicit_empty_occurrence_evidence_is_not_replaced_by_map(scorer):
    assert unavailable(scorer([chem("identified", reference_hcodes=[])],
                             {"identified": ["H350"]})) == []


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
def test_occurrence_codes_win_over_other_form_map(scorer):
    result = scorer([chem("identified", reference_hcodes=["H315"]), chem("unknown")],
                    {"identified": ["H350"]})
    assert unavailable(result) == ["GHS evidence for identified: H315."]


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
def test_ambiguous_shared_label_cannot_supply_occurrence_evidence(scorer):
    result = scorer([chem("same", reference_name="form A"),
                     chem("same", reference_name="form B"), chem("unknown")],
                    {"same": ["H350"]})
    assert unavailable(result) == []


@pytest.mark.parametrize("scorer", HAZARD_SCORERS)
@pytest.mark.parametrize("codes", [[], ["not a code"]])
def test_empty_or_invalid_hazard_evidence_does_not_claim_safety(scorer, codes):
    assert unavailable(scorer([chem("identified")], {"identified": codes})) == []


@pytest.mark.parametrize("outputs", [[], [chem("output", None, "product")],
                                      [chem("first", 1, "product"), chem("second", 1, "product")]])
def test_p1_product_blockers_keep_existing_details_and_input_observation(outputs):
    result = score_p1([chem("input", 2), *outputs])
    assert unavailable(result) == ["Known mass subtotal: 2 g across 1/1 evaluated occurrences."]
    assert result.details["total_input_g"] == 2
    if len(outputs) < 2:
        assert result.details["product_mass_g"] is None
        assert result.details["_summary"]


def test_p5_missing_classification_keeps_known_mass_observation():
    result = score_p5([chem("unlisted solvent", 2, "solvent")])
    assert unavailable(result) == ["Known mass subtotal: 2 g across 1/1 evaluated occurrences."]
    assert result.details["missing_inputs"][0]["input"] == "chem21_classification"


def test_endpoint_serializes_findings_without_changing_grading(monkeypatch):
    """Characterization: real aggregation/JSON and unchanged non-evidence output."""
    import asyncio
    import main
    from scoring import input_honesty
    from scoring.models import PrincipleScore, ScoringRequest, ScoringResponse

    async def model_unavailable(**kwargs):
        return PrincipleScore(principle_number=8, principle_name="offline model",
                              score=-1, normalized=-1, confidence=ScoreProvenance.UNAVAILABLE)

    monkeypatch.setattr(main, "score_p8", model_unavailable)
    monkeypatch.setattr(main, "score_p11", model_unavailable)
    request = ScoringRequest(chemicals=[
        chem("ethanol", 2, "solvent", reference_status="available", reference_hcodes=["H225"]),
        chem("unresolved", role="solvent", reference_status="unavailable", reference_hcodes=[]),
    ])
    response = asyncio.run(main.score_protocol(request))
    restored = ScoringResponse.model_validate_json(response.model_dump_json())
    assert restored.grade == "INCOMPLETE"
    assert restored.coverage is not None
    assert restored.coverage.partial is True
    by_number = {score.principle_number: score for score in restored.scores}
    for number in (1, 3, 5, 7, 10, 12):
        assert unavailable(by_number[number])
    assert by_number[9].score == 0  # both occurrences excluded as solvents
    assert "partial_findings" not in by_number[9].details
    evidence_output = response.model_dump()
    monkeypatch.setattr(input_honesty, "partial_findings", lambda *_args: [])
    baseline = asyncio.run(main.score_protocol(request)).model_dump()
    for score in evidence_output["scores"]:
        score["details"].pop("partial_findings", None)
    assert evidence_output == baseline
