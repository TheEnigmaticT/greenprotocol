"""Synthetic offline fixtures; no customer protocols or provider calls."""
import asyncio
import json

import pytest

from scoring import p8_reduce_derivatives as p8
from scoring.models import ScoreProvenance


@pytest.mark.parametrize("description,material", [
    ("Mix indicator solution, filter and bottle.", "indicator mixture"),
    ("Heat polymer in aqueous base until dissolved, then dilute and bottle.", "polymer"),
    ("Depolymerize polymer in water and filter the solution.", "polymer"),
    ("Mix the solution.", "unknown"),
    ("Reduce the volume by evaporation.", "water"),
    ("Protect from light during storage.", "indicator"),
])
@pytest.mark.parametrize("classification", ["concession_workup", "concession_other"])
def test_all_physical_concessions_do_not_establish_worst_synthetic_ideality(monkeypatch, description, material, classification):
    calls = []

    async def classify(*args, **kwargs):
        calls.append(True)
        return json.dumps([{"step": 1, "classification": classification, "reason": "Physical operation"}])

    monkeypatch.setattr(p8, "call_llm", classify)
    result = asyncio.run(p8.score_p8(
        [{"stepNumber": 1, "description": description,
          "chemicals": [{"name": material, "role": "reagent"}]}], description))
    assert calls == [True]
    assert result.score == result.normalized == -1
    assert result.confidence == ScoreProvenance.UNAVAILABLE
    assert result.applicability == "applicable"  # Ambiguity is not a proven exemption.
    assert result.details["reason_code"] == "no_demonstrated_synthesis"
    assert result.details["llm_called"] is True
    assert result.details["step_classifications"]


@pytest.mark.parametrize("classification", [
    "construction", "strategic_redox", "concession_protection",
    "concession_fgi", "concession_redox",
])
def test_demonstrated_synthetic_step_retains_numeric_score(monkeypatch, classification):
    async def classify(*args, **kwargs):
        return json.dumps([{"step": 1, "classification": classification, "reason": "Synthetic transformation"}])

    monkeypatch.setattr(p8, "call_llm", classify)
    result = asyncio.run(p8.score_p8(
        [{"stepNumber": 1, "description": "Transform the substrate."}],
        "Transform the substrate and isolate the product."))
    assert result.score == (0 if classification in p8.IDEAL_TYPES else 10)
    assert result.confidence == ScoreProvenance.MODEL_INFERRED
    assert result.applicability == "applicable"


def test_explicit_reaction_with_only_workup_classification_is_not_exempted(monkeypatch):
    async def classify(*args, **kwargs):
        return json.dumps([{"step": 1, "classification": "concession_workup", "reason": "Isolation"}])

    monkeypatch.setattr(p8, "call_llm", classify)
    result = asyncio.run(p8.score_p8(
        [{"stepNumber": 1, "description": "Oxidize the alcohol to a ketone and isolate the product."}],
        "Oxidize the alcohol to a ketone and isolate the product."))
    assert result.score == 10
    assert result.confidence == ScoreProvenance.MODEL_INFERRED
