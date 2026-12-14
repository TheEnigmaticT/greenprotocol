"""Narrow, source-checked water nonclassification for GHS proxy methods only.

Never infer nonclassification from an empty lookup. No runtime network calls.
The curated record is substance evidence, not a supplier/lot verification.
"""
from scoring.input_honesty import missing_hcodes_inputs as _missing_hcodes_inputs
from scoring.input_honesty import unavailable_score as _unavailable_score
from scoring.models import ChemicalInput

_WATER_NAMES = frozenset({"water", "rodi water", "deionized water", "distilled water", "purified water"})
_LIMITATIONS = (
    "GHS classification proxy only; not proof of safety, biodegradability, "
    "persistence, purity, or safe reaction conditions. Does not cover mixtures, "
    "contamination, heating, pressure, or water-reactive partners."
)


def verified_water(chemical: ChemicalInput, hcodes_map: dict[str, list[str]]) -> bool:
    """Require resolved single-substance structure AND explicit water labels."""
    return (
        chemical.reference_status == "available"
        and chemical.reference_smiles == "O"
        and chemical.name.strip().casefold() in _WATER_NAMES
        and (chemical.reference_name or "").strip().casefold() in _WATER_NAMES
        and bool(chemical.reference_provenance and chemical.reference_provenance.strip())
        and not chemical.reference_hcodes
        and not hcodes_map.get(chemical.name)
    )


def missing_hcodes_inputs(chemicals, hcodes_map):
    """Keep the shared honesty gate unchanged outside verified water."""
    return _missing_hcodes_inputs(
        [c for c in chemicals if not verified_water(c, hcodes_map)], hcodes_map
    )


def evidence_details(chemicals, hcodes_map, principle_number):
    """Attach occurrence identity and the source relevant to this proxy method."""
    if principle_number not in {3, 10, 12}:
        return {}
    if principle_number == 10:
        source = {
            "url": "https://www.takarabio.com/documents/SDS/SD6899/SD6899-JGHS-EN.pdf",
            "publisher": "Takara Bio", "product": "SD6899 H2O",
            "revision_date": "2025-10-29", "section": "2, 3, 12",
            "quote": "Hazardous to the aquatic environment - acute Not classified",
            "additional_quote": "Hazardous to the aquatic environment - chronic Not classified",
            "scope": "JIS Z 7253:2019; aquatic GHS proxy, not degradation evidence",
        }
    else:
        source = {
            "url": "https://sigmaaldrich.com/US/en/sds/sigma/w4502",
            "publisher": "Sigma-Aldrich", "product": "W4502 Water",
            "revision_date": "2025-09-13", "version": "6.20",
            "section": "1, 2, 3, 9, 10",
            "quote": "Not a hazardous substance or mixture.",
            "scope": "OSHA 29 CFR 1910.1200; product as supplied",
        }
    records = [
        {
            "chemical": c.name, "step_number": c.step_number,
            "reference_name": c.reference_name, "reference_smiles": c.reference_smiles,
            "identity_provenance": c.reference_provenance,
            "status": "verified_nonclassification", "cas": "7732-18-5", "hcodes": [],
            "method": {3: "GHS health hazard proxy", 10: "GHS aquatic hazard proxy",
                       12: "GHS physical hazard proxy"}[principle_number],
            "sources": [dict(source, checked_at="2026-12-14")],
            "limitations": _LIMITATIONS,
        }
        for c in chemicals if verified_water(c, hcodes_map)
    ]
    return {"hazard_evidence": records} if records else {}


def evidence_sources(chemicals, hcodes_map):
    return ["pubchem_ghs"] + (["curated_water_sds"] if any(
        verified_water(c, hcodes_map) for c in chemicals
    ) else [])


def unavailable_score(**kwargs):
    """Preserve curated evidence even when other inputs prevent a score."""
    chemicals = kwargs.get("evaluated_chemicals") or []
    hcodes_map = kwargs.get("hcodes_map") or {}
    kwargs["details"] = {
        **(kwargs.get("details") or {}),
        **evidence_details(chemicals, hcodes_map, kwargs["principle_number"]),
    }
    kwargs["data_sources"] = evidence_sources(chemicals, hcodes_map)
    return _unavailable_score(**kwargs)
