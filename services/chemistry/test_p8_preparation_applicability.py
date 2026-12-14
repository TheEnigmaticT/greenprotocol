"""Offline, direct-scoring regression tests for preparation-only P8 applicability."""
import asyncio
import json

import pytest

import main
from scoring import p8_reduce_derivatives as p8
from scoring.models import ChemicalInput, PrincipleScore, ScoringRequest, ScoreProvenance


def preparation():
    return [
        {"stepNumber": 1, "description": "Dissolve 5 g sodium chloride in 80 mL water.",
         "chemicals": [{"name": "sodium chloride", "role": "reagent"}, {"name": "water", "role": "solvent"}]},
        {"stepNumber": 2, "description": "Dilute to 100 mL with water.",
         "chemicals": [{"name": "water", "role": "solvent"}]},
    ]


@pytest.fixture
def classifier(monkeypatch):
    calls = []

    async def classify(prompt, system=None):
        calls.append(prompt)
        return json.dumps([
            {"step": 1, "classification": "construction", "reason": "test synthesis"},
            {"step": 2, "classification": "concession_workup", "reason": "test workup"},
        ])

    monkeypatch.setattr(p8, "call_llm", classify)
    return calls


@pytest.mark.parametrize("chemical", ["sodium chloride", "sodium phosphate"])
def test_preparation_is_distinctly_not_applicable_without_classifier(classifier, chemical):
    steps = preparation()
    steps[0]["description"] = steps[0]["description"].replace("sodium chloride", chemical)
    steps[0]["chemicals"][0]["name"] = chemical
    result = asyncio.run(p8.score_p8(steps, "Prepare a buffer solution. " + " ".join(s["description"] for s in steps)))
    assert result.model_dump()["applicability"] == "not_applicable"
    assert result.score == result.normalized == -1
    assert result.confidence == ScoreProvenance.CALCULATED
    assert result.details["reason_code"] == "non_synthetic_preparation"
    assert "error" not in result.details
    assert classifier == []


@pytest.mark.parametrize("change", ["text_only", "missing_chemicals", "unknown_role", "unknown_chemical", "reaction_use", "synthetic_step", "hidden_synthesis"])
def test_ambiguous_or_synthetic_inputs_are_not_exempted(classifier, change):
    steps = preparation()
    text = "Prepare a buffer solution."
    if change == "text_only":
        steps = [{"description": "Mix the solution.", "chemicals": []}]
    elif change == "missing_chemicals":
        steps[0]["chemicals"] = []
    elif change == "unknown_role":
        steps[0]["chemicals"][0]["role"] = "unknown"
    elif change == "unknown_chemical":
        steps[0]["chemicals"][0]["name"] = "benzaldehyde"
    elif change == "reaction_use":
        steps[0]["chemicals"][0]["processUse"] = "reaction"
    elif change == "synthetic_step":
        steps.insert(0, {"stepNumber": 0, "description": "Oxidize ethanol to acetaldehyde.",
                          "chemicals": [{"name": "ethanol", "role": "reagent"}]})
    else:
        text += " Oxidize ethanol to acetaldehyde, then prepare the workup solution."
    result = asyncio.run(p8.score_p8(steps, text))
    assert result.score == 5
    assert result.confidence == ScoreProvenance.MODEL_INFERRED
    assert len(classifier) == 1


def test_missing_input_and_failed_classification_remain_unavailable(monkeypatch):
    async def empty(*args, **kwargs):
        return None
    monkeypatch.setattr(p8, "call_llm", empty)
    for steps, text in [([], "Prepare buffer solution."), (preparation(), ""),
                        ([{"description": "Oxidize ethanol."}], "Oxidize ethanol.")]:
        result = asyncio.run(p8.score_p8(steps, text))
        assert result.confidence == ScoreProvenance.UNAVAILABLE
        assert result.score == -1
        assert result.model_dump()["applicability"] != "not_applicable"


def numeric(number, unavailable=False):
    return PrincipleScore(principle_number=number, principle_name=f"P{number}",
                          score=-1 if unavailable else 2, normalized=-1 if unavailable else .2,
                          confidence="unavailable" if unavailable else "calculated")


@pytest.mark.parametrize("missing", [False, True])
@pytest.mark.parametrize("synthetic", [False, True])
def test_direct_score_rollup_excludes_preparation_without_missing_data_penalty(monkeypatch, classifier, missing, synthetic):
    # Only P8 is real; isolate unrelated inference and lookups, never call providers.
    async def no_yield(*args, **kwargs):
        return {"yield_pct": None, "benchmark": {}}
    monkeypatch.setattr(main, "extract_yield_and_type", no_yield)
    for n in (1, 2, 3, 4, 5, 6, 7, 9, 10, 12):
        monkeypatch.setattr(main, f"score_p{n}", lambda n=n, **k: numeric(n, missing and n == 2))
    async def p11(**kwargs):
        return numeric(11)
    monkeypatch.setattr(main, "score_p11", p11)
    monkeypatch.setattr(main, "_hcodes_from_cache", lambda name: [])
    monkeypatch.setattr(main, "get_cas", lambda name: None)
    monkeypatch.setattr(main, "compute_waste_analysis", lambda **k: {})
    monkeypatch.setattr(main, "compute_regulatory_context", lambda **k: {})
    async def no_smiles(*args, **kwargs):
        return None, {"llm_called": False}
    monkeypatch.setattr(main, "extract_reaction_smiles", no_smiles)
    request = ScoringRequest(chemicals=[ChemicalInput(name="water", role="solvent")],
                             steps=preparation(), protocol_text="Prepare a sodium chloride solution.")
    if synthetic:
        request.steps.insert(0, {"stepNumber": 0, "description": "Oxidize ethanol to acetaldehyde.",
                                  "chemicals": [{"name": "ethanol", "role": "reagent"}]})
        request.protocol_text = "Oxidize ethanol to acetaldehyde, then prepare a sodium chloride workup solution."
    response = asyncio.run(main.score_protocol(request))
    assert response.total_score == (20 if missing else 22) + (5 if synthetic else 0)
    assert response.max_possible == (100 if missing else 110) + (10 if synthetic else 0)
    assert response.coverage is not None
    assert response.coverage.model_dump() == {"assessed": (10 if missing else 11) + int(synthetic), "total": 12,
                                             "unavailable": int(missing), "not_applicable": 0 if synthetic else 1, "partial": missing}
    assert response.grade == ("INCOMPLETE" if missing else "B" if synthetic else "A")
    assert len(classifier) == int(synthetic)
    result = response.scores[7]
    assert result.applicability == ("applicable" if synthetic else "not_applicable")
    if synthetic:
        assert result.score == 5
        assert result.details["concession_other_steps"] == 1
