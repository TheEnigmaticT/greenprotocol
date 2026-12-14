"""Offline range evidence: intervals are never representative scalar masses."""
import pytest

from scoring.input_honesty import partial_findings, missing_mass_inputs
from scoring.models import ChemicalInput, ScoreProvenance
from scoring.p7_renewable_feedstocks import score_p7


def chem(name, raw=None, mass=None, **kwargs):
    return ChemicalInput(name=name, raw_quantity=raw, quantity_g=mass, role=kwargs.pop("role", "reagent"), **kwargs)


def test_bounded_subtotal_includes_exact_and_range_occurrences():
    chemicals = [chem("ethanol", "1240–1245 mg"), chem("toluene", mass=2)]
    assert partial_findings(chemicals) == [
        "Bounded mass subtotal: 3.24–3.245 g across 2/2 evaluated occurrences.",
        "All evaluated masses are bounded; a single mass is needed for scalar scoring.",
    ]
    assert missing_mass_inputs(chemicals) == [
        {"chemical": "ethanol", "input": "quantity_g", "reason": "single_mass_needed"}
    ]


def test_narrow_interval_is_not_rounded_to_a_point():
    assert '4001.24–4001.245 g' in partial_findings([chem('salt', '1.240–1.245 g'), chem('water', mass=4000)])[0]


def test_bounded_subtotal_distinguishes_unknown_remainder():
    assert partial_findings([chem("ethanol", "1–2 g"), chem("unknown")]) == [
        "Bounded mass subtotal: 1–2 g across 1/2 evaluated occurrences.",
        "Unknown mass remainder: 1/2 evaluated occurrences; this subtotal does not bound the total mass.",
    ]


def test_p7_computes_tight_weighted_percent_bounds_not_score():
    result = score_p7([chem("ethanol", "1–2 g"), chem("toluene", "3–6 g"),
                       chem("output", "1–100 kg", role="product")])
    assert result.score == result.normalized == -1
    assert result.confidence == ScoreProvenance.UNAVAILABLE
    assert result.details["metric_bounds"]["renewable_percent"] == {
        "min": pytest.approx(100 / 7), "max": 40.0, "unit": "%",
        "basis": "renewable_db classification; independent declared mass intervals",
    }
    assert "renewable_fraction" not in result.details
    assert "renewable_mass_g" not in result.details


@pytest.mark.parametrize("name,expected", [("ethanol", 100.0), ("toluene", 0.0)])
def test_p7_single_class_has_exact_metric_but_no_scalar_score(name, expected):
    result = score_p7([chem(name, "1–2 g")])
    assert result.score == -1
    bounds = result.details["metric_bounds"]["renewable_percent"]
    assert bounds["min"] == bounds["max"] == expected


@pytest.mark.parametrize("raw", [None, "1–2 mL", "1–2 mmol", "to 3000mL mark", "2.5mL of 5M", "2–1 g", "0–2 g"])
def test_unknown_or_unsupported_mass_prevents_whole_metric_bounds(raw):
    result = score_p7([chem("ethanol", "1–2 g"), chem("toluene", raw)])
    assert result.score == -1
    assert "metric_bounds" not in result.details


def test_range_raw_quantity_cannot_be_overridden_with_midpoint_scalar():
    result = score_p7([chem("ethanol", "1–3 g", mass=2), chem("toluene", mass=2)])
    assert result.score == -1
    bounds = result.details["metric_bounds"]["renewable_percent"]
    assert bounds["min"] == pytest.approx(100 / 3)
    assert bounds["max"] == pytest.approx(60)


def test_nonfinite_range_does_not_emit_bounds():
    raw = "1–" + "9" * 400 + " g"
    result = score_p7([chem("ethanol", raw)])
    assert result.score == -1
    assert "metric_bounds" not in result.details
    assert not result.details.get("partial_findings")


def test_extreme_finite_interval_preserves_single_class_metric():
    raw = "0." + "0" * 299 + "1–" + "9" * 300 + " g"
    result = score_p7([chem("ethanol", raw)])
    assert result.score == -1
    bounds = result.details["metric_bounds"]["renewable_percent"]
    assert bounds["min"] == bounds["max"] == 100


def test_unresolved_identity_does_not_establish_renewability_bounds():
    result = score_p7([chem("ethanol", "1–2 g", reference_status="candidate")])
    assert result.score == -1
    assert "metric_bounds" not in result.details
