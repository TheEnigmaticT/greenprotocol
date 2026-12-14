"""Supplier screening evidence must not become chemical-wide hazard authority."""

import pytest


@pytest.mark.parametrize(
    "name,cas",
    [
        ("formaldehyde", "50-00-0"),
        ("formaldehyde", "30525-89-4"),
        ("Paraformaldehyde", "50-00-0"),
        ("Paraformaldehyde", ""),
        ("", "30525-89-4"),
        ("polyoxymethylene", "30525-89-4"),
        ("Paraformaldehyde 4% solution", "30525-89-4"),
        ("Paraformaldehyde Sigma P6148", "30525-89-4"),
        ("Paraformaldehyde", "30525894"),
        ("Paraformaldehyde", "30525-89-4 extra"),
        ("ethanol", "64-17-5"),
        ("", ""),
    ],
)
def test_other_or_incomplete_identities_have_no_evidence(name, cas):
    from material_evidence import material_evidence

    assert material_evidence(name, cas) == []


def test_results_are_independent_lists():
    from material_evidence import material_evidence

    first = material_evidence("Paraformaldehyde", "30525-89-4")
    expected = first.copy()
    first.clear()
    assert material_evidence("Paraformaldehyde", "30525-89-4") == expected


def test_paraformaldehyde_has_linked_product_specific_screening_notes():
    from material_evidence import material_evidence

    notes = material_evidence("Paraformaldehyde", "30525-89-4")
    assert isinstance(notes, list)
    assert notes
    assert all(isinstance(note, str) for note in notes)
    assert all("Sigma-Aldrich" in note and "441244" in note for note in notes)
    assert all("https://www.sigmaaldrich.com/US/en/sds/aldrich/441244" in note for note in notes)
    text = " ".join(notes)
    assert "H350: May cause cancer" in text
    assert "H341: Suspected of causing genetic defects" in text
    assert "H228: Flammable solid" in text
    assert "combustible dust" in text
    assert "H302 + H332: Harmful if swallowed or if inhaled" in text
    assert "H315: Causes skin irritation" in text
    assert "H317: May cause an allergic skin reaction" in text
    assert "H318: Causes serious eye damage" in text
    assert "H335: May cause respiratory irritation" in text
    assert "H402: Harmful to aquatic life" in text
    assert "6.16" in text and "11/06/2025" in text
    assert "screening only" in text
    assert "not verified" in text
    assert "no score" in text
