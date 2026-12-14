"""Synthetic offline coverage for non-scalar quantity context and repeats."""
import pytest

import parser as quantity_parser


def context(raw):
    helper = getattr(quantity_parser, "quantity_context", None)
    assert callable(helper), "quantity_context must expose non-scalar semantics"
    return helper(raw)


@pytest.mark.parametrize("separator", ["–", "-", "—"])
def test_ranges_preserve_both_endpoints_without_scalar(separator):
    raw = f"1.240 {separator} 1.245 grams"
    assert context(raw) == {
        "kind": "range", "min_value": 1.240, "max_value": 1.245,
        "unit": "g", "base_min_value": 1.240, "base_max_value": 1.245,
        "base_unit": "g", "raw": raw,
    }
    assert quantity_parser.parse_quantity(raw) is None


def test_range_base_units_do_not_replace_source_endpoints():
    assert context("1240-1245 mg") == {
        "kind": "range", "min_value": 1240.0, "max_value": 1245.0,
        "unit": "mg", "base_min_value": 1.24, "base_max_value": 1.245,
        "base_unit": "g", "raw": "1240-1245 mg",
    }


@pytest.mark.parametrize("raw", ["25mL x 10", "25 mL × 10", "10 x 25mL", "wash 10 x 25 mL"])
def test_repetition_in_either_order_has_explicit_total(raw):
    parsed = quantity_parser.parse_quantity(raw)
    assert parsed is not None
    assert (parsed.value, parsed.unit, parsed.base_value, parsed.base_unit, parsed.repetition) == (250, "mL", 250, "mL", 10)
    assert context(raw) == {
        "kind": "repeated", "value": 250.0, "unit": "mL",
        "base_value": 250.0, "base_unit": "mL", "repetition": 10,
        "per_application_value": 25.0, "raw": raw,
    }


def test_fill_to_target_is_not_added_volume_or_mass():
    raw = "to 3000mL mark"
    assert context(raw) == {
        "kind": "fill_to", "target_value": 3000.0, "unit": "mL",
        "base_target_value": 3000.0, "base_unit": "mL", "raw": raw,
    }
    assert quantity_parser.parse_quantity(raw) is None


def test_stock_is_not_a_scalar_solute_volume_for_density_conversion():
    raw = "2.5mL of 5M"
    assert context(raw) == {
        "kind": "stock", "volume_value": 2.5, "volume_unit": "mL",
        "concentration_value": 5.0, "concentration_unit": "M", "raw": raw,
    }
    assert quantity_parser.parse_quantity(raw) is None


@pytest.mark.parametrize("raw", ["5 g", "25 mL", "0.207 g, 1.75 mmol", "5 g (sample)", "", "a few drops", "1-2 cm", "to 3 g mark", "2.5mL of 5m", "1-2g then heat", "25mL x 2.5", "25mL x 0", "2-1 g"])
def test_ordinary_or_unsupported_inputs_have_no_special_context(raw):
    assert context(raw) == {}


@pytest.mark.parametrize("raw", ["25mL x 2.5", "25mL x 0", "25mL x 10 then heat"])
def test_unsupported_reverse_repeats_are_not_scalar(raw):
    assert quantity_parser.parse_quantity(raw) is None
