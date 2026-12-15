"""Offline regressions for bug-finder candidates F (P7) and G (P10/P12)."""
import pytest

from scoring.models import ChemicalInput, ScoreProvenance
from scoring.p7_renewable_feedstocks import renewable_percent_bounds, score_p7
from scoring.p10_degradation import score_p10
from scoring.p12_accident_prevention import score_p12


UNRESOLVED_STATUSES = (
    "candidate", "substance", "indefinite", "unavailable", "queued",
    "terminal_not_found", "solution",
)


def chemical(name="ethanol", **kwargs):
    return ChemicalInput(name=name, role=kwargs.pop("role", "reagent"),
                         quantity_g=kwargs.pop("quantity_g", 10.0), **kwargs)


@pytest.mark.parametrize("status", UNRESOLVED_STATUSES)
@pytest.mark.parametrize("name", ["ethanol", "unresolved polymer"])
def test_p7_scalar_rejects_same_unresolved_identities_as_bounds(status, name):
    unresolved = chemical(name, reference_status=status, reference_name="ethanol")
    population = [chemical("toluene", reference_status="available"), unresolved]
    assert renewable_percent_bounds(population) == {}
    result = score_p7(population)
    assert result.confidence == ScoreProvenance.UNAVAILABLE
    assert result.score == result.normalized == -1
    assert result.details["missing_inputs"] == [
        {"chemical": name, "input": "reference_status", "reason": status},
    ]
    assert "renewable_fraction" not in result.details
    assert "metric_bounds" not in result.details
    assert "unavailable" in result.details["_summary"].lower()


@pytest.mark.parametrize("status", [None, "available"])
def test_p7_resolved_and_legacy_inputs_still_score(status):
    result = score_p7([chemical(reference_status=status),
                       chemical("toluene", reference_status=status)])
    assert result.confidence == ScoreProvenance.CALCULATED
    assert result.score == 5.0
    assert result.details["renewable_fraction"] == 0.5


def test_p7_unresolved_product_is_not_an_evaluated_input():
    result = score_p7([chemical(reference_status="available"),
                       chemical("output", role="product", reference_status="candidate")])
    assert result.confidence == ScoreProvenance.CALCULATED
    assert result.score == 0
    assert result.details["total_mass_g"] == 10


@pytest.mark.parametrize("scorer", [score_p10, score_p12])
def test_empty_hazard_population_is_unavailable_not_verified_zero(scorer):
    result = scorer([], {"outside population": ["H225", "H410"]})
    assert result.confidence == ScoreProvenance.UNAVAILABLE
    assert result.score == result.normalized == -1
    assert result.applicability == "applicable"
    assert "no chemicals" in result.details["_summary"].lower()


@pytest.mark.parametrize("scorer", [score_p10, score_p12])
def test_nonempty_evidenced_population_can_still_have_real_zero(scorer):
    result = scorer([chemical(reference_status="available")], {"ethanol": ["H302"]})
    assert result.confidence == ScoreProvenance.CALCULATED
    assert result.score == result.normalized == 0
