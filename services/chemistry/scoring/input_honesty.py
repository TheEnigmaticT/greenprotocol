"""Validation and unavailable-score construction for deterministic scorers.

Packet A: missing-data honesty. Scorers that need a finite positive quantity
must not silently substitute a representative amount, and GHS hazard data
must be present (lookup returned) for every chemical before a hazard score
can be reported.

These helpers are deliberately small and side-effect free. Scorers use them
to:
  * list which evaluated inputs are missing
  * build an explicit ``PrincipleScore(score=-1, confidence=UNAVAILABLE)``
    that carries the missing-input description instead of a numeric proxy
"""

from __future__ import annotations

import math
import re

from parser import quantity_context
from scoring.models import ChemicalInput, PrincipleScore, ScoreProvenance


def mass_bounds(chemical: ChemicalInput) -> tuple[float, float] | None:
    """Declared positive mass interval, or an exact mass as a degenerate interval.

    Only parser-supported mass ranges qualify: no density, molar conversion,
    midpoint, or fill-to assumption is introduced. Source ranges take priority
    over any separately supplied scalar quantity_g.
    """
    context = quantity_context(chemical.raw_quantity or "")
    if context.get("kind") == "range":
        low, high = context["base_min_value"], context["base_max_value"]
        if context["base_unit"] == "g" and 0 < low <= high and math.isfinite(high):
            return low, high
        return None
    mass = finite_positive_mass(chemical)
    return (mass, mass) if mass is not None else None


MASS_PROVENANCE = (
    "unavailable: mass-weighted calculation requires finite positive quantity_g "
    "for every evaluated chemical"
)
GHS_PROVENANCE = "unavailable: GHS hazard data is required for every evaluated chemical"


def finite_positive_mass(chemical: ChemicalInput) -> float | None:
    """Return a declared usable mass; never substitute a representative amount."""
    if quantity_context(chemical.raw_quantity or "").get("kind") == "range":
        return None
    mass_g = chemical.quantity_g
    if mass_g is None or not math.isfinite(mass_g) or mass_g <= 0:
        return None
    return mass_g


def missing_mass_inputs(chemicals: list[ChemicalInput]) -> list[dict[str, str]]:
    """Describe every evaluated chemical lacking a usable declared mass."""
    return [
        {
            "chemical": chemical.name,
            "input": "quantity_g",
            "reason": "single_mass_needed" if mass_bounds(chemical) is not None else "missing_or_nonpositive",
        }
        for chemical in chemicals
        if finite_positive_mass(chemical) is None
    ]


def missing_hcodes_inputs(
    chemicals: list[ChemicalInput], hcodes_map: dict[str, list[str]]
) -> list[dict[str, str]]:
    """An empty/absent list is not proof of a hazard-free substance.

    A separate verified hazard-free evidence contract would be needed to score
    an empty list. Unresolved references cannot contribute a safe-looking zero.
    """
    return [
        {
            "chemical": chemical.name,
            "input": "hcodes",
            "reason": "unavailable",
        }
        for chemical in chemicals
        if not hcodes_map.get(chemical.name)
        or chemical.reference_status in {"indefinite", "unavailable", "terminal_not_found", "queued", "substance", "candidate"}
    ]


def partial_findings(
    chemicals: list[ChemicalInput],
    hcodes_map: dict[str, list[str]] | None = None,
) -> list[str]:
    """Observations only, from the scorer's exact evaluated occurrences.

    No subset score, waste estimate, safety inference, or identity lookup is
    performed. Occurrence evidence takes precedence over a legacy name map;
    an ambiguous name map cannot establish which form supplied the evidence.
    """
    findings: list[str] = []
    bounds = [bound for c in chemicals if (bound := mass_bounds(c)) is not None]
    has_ranges = any(quantity_context(c.raw_quantity or "").get("kind") == "range"
                     and mass_bounds(c) is not None for c in chemicals)
    try:
        low = math.fsum(bound[0] for bound in bounds)
        high = math.fsum(bound[1] for bound in bounds)
    except OverflowError:
        low = high = math.inf
    if bounds and math.isfinite(high):
        if has_ranges:
            findings.append(
                f"Bounded mass subtotal: {str(low).removesuffix('.0')}–{str(high).removesuffix('.0')} g across "
                f"{len(bounds)}/{len(chemicals)} evaluated occurrences."
            )
            unknown = len(chemicals) - len(bounds)
            findings.append(
                f"Unknown mass remainder: {unknown}/{len(chemicals)} evaluated occurrences; "
                "this subtotal does not bound the total mass."
                if unknown else
                "All evaluated masses are bounded; a single mass is needed for scalar scoring."
            )
        else:
            findings.append(
                f"Known mass subtotal: {low:g} g across "
                f"{len(bounds)}/{len(chemicals)} evaluated occurrences."
            )
    if hcodes_map is None:
        return findings
    for chemical in chemicals:
        if chemical.reference_status == "solution":
            # Neat-compound codes do not establish a formulation's hazards.
            continue
        if chemical.reference_hcodes is not None:
            codes = chemical.reference_hcodes
        else:
            same_name = [c for c in chemicals if c.name == chemical.name]
            contexts = {
                (c.reference_name, c.reference_smiles, c.reference_status,
                 tuple(c.reference_hcodes) if c.reference_hcodes is not None else None)
                for c in same_name
            }
            if len(contexts) > 1:
                continue
            codes = hcodes_map.get(chemical.name, [])
        # Share the existing evidence-status boundary without changing score
        # eligibility or the caller's missing_inputs/provenance precedence.
        if missing_hcodes_inputs([chemical], {chemical.name: codes}):
            continue
        supported = sorted({code for code in codes if re.fullmatch(r"H[234]\d{2}[a-zA-Z]*", code)})
        if supported:
            statement = f"GHS evidence for {chemical.name}: {', '.join(supported)}."
            if statement not in findings:
                findings.append(statement)
    return findings


def unavailable_score(
    *,
    principle_number: int,
    principle_name: str,
    missing_inputs: list[dict[str, str]],
    provenance: str,
    data_sources: list[str],
    details: dict | None = None,
    evaluated_chemicals: list[ChemicalInput] | None = None,
    hcodes_map: dict[str, list[str]] | None = None,
) -> PrincipleScore:
    """Create an explicit unavailable principle score without a numeric proxy."""
    evidence = partial_findings(evaluated_chemicals, hcodes_map) if evaluated_chemicals else []
    return PrincipleScore(
        principle_number=principle_number,
        principle_name=principle_name,
        score=-1.0,
        normalized=-1.0,
        details={
            **(details or {}),
            **({"partial_findings": evidence} if evidence else {}),
            "missing_inputs": missing_inputs,
            "provenance": provenance,
        },
        confidence=ScoreProvenance.UNAVAILABLE,
        data_sources=data_sources,
    )
