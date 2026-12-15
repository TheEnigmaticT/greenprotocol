"""P7: Use of Renewable Feedstocks

Deterministic scoring based on the fraction of renewable
(bio-based) chemicals by mass. Chemicals derived from
petroleum score poorly; bio-derived chemicals score well.

Score: 0 (all renewable) to 10 (all petroleum-derived)
"""

import math

from scoring.input_honesty import (
    MASS_PROVENANCE,
    mass_bounds,
    missing_mass_inputs,
    unavailable_score,
)
from scoring.models import ChemicalInput, PrincipleScore, ScoreProvenance
from scoring.roles import is_product_role
from identity import preferred_identity_name

# Curated set of known renewable / bio-based chemicals
# Sources: EPA Safer Chemical Ingredients List, various bio-based reviews
RENEWABLE_CHEMICALS: set[str] = {
    # Bio-based solvents
    "water", "h2o",
    "ethanol", "etoh", "bioethanol",
    "methanol", "meoh",  # can be bio-based (wood methanol)
    "isopropanol", "ipa", "2-propanol",
    "1-butanol", "buoh", "n-butanol",
    "acetic acid", "acoh", "vinegar",
    "lactic acid",
    "glycerol",
    "ethyl lactate",
    "dihydrolevoglucosenone", "cyrene",
    "2-methyltetrahydrofuran", "2-methf",  # from furfural (biomass)
    "limonene", "d-limonene",
    "p-cymene",  # from limonene
    "gamma-valerolactone", "gvl",
    "ethyl acetate", "etoac",  # can be bio-derived
    "isopropyl acetate",
    "dimethyl carbonate",
    "propylene carbonate",
}

# Bio-based reagents and materials
RENEWABLE_CHEMICALS.update({
    "cellulose", "starch", "chitosan", "chitin",
    "sucrose", "glucose", "fructose", "xylose",
    "amino acid", "peptide", "protein",
    "fatty acid", "oleic acid", "palmitic acid",
    "soybean oil", "palm oil", "coconut oil",
    "castor oil", "linseed oil",
    "terpene", "pinene", "camphor",
    "citric acid", "tartaric acid", "malic acid",
    "furan", "furfural", "hmf", "5-hydroxymethylfurfural",
    "levulinic acid", "itaconic acid", "succinic acid",
    "sorbitol", "mannitol", "xylitol",
    "polylactic acid", "pla",
})


def is_renewable(name: str) -> bool:
    """Check if a chemical is in the renewable feedstocks table."""
    return name.lower().strip() in RENEWABLE_CHEMICALS


# Scalar and interval calculations must use the same identity boundary.
_UNRESOLVED_REFERENCE_STATUSES = frozenset({
    "candidate", "substance", "indefinite", "unavailable", "queued",
    "terminal_not_found", "solution",
})


def renewable_percent_bounds(chemicals: list[ChemicalInput]) -> dict:
    """Tight bounds under the existing table classification, not origin evidence.

    R/(R+N) increases with renewable mass and decreases with other mass; using
    matching endpoints for numerator and denominator avoids an invalid interval
    division. Unknown masses/identities cannot establish a whole-input metric.
    """
    classified = []
    for chemical in chemicals:
        bound = mass_bounds(chemical)
        if bound is None or chemical.reference_status in _UNRESOLVED_REFERENCE_STATUSES:
            return {}
        renewable = is_renewable(preferred_identity_name(chemical.reference_name or chemical.name))
        classified.append((bound, renewable))
    if not classified:
        return {}
    # Scale each extremum independently: scaling every bound by the largest
    # upper bound could underflow all terms of the lower-bound denominator.
    extrema = []
    for renewable_endpoint, other_endpoint in ((0, 1), (1, 0)):
        renewable_masses = [bound[renewable_endpoint] for bound, renewable in classified if renewable]
        other_masses = [bound[other_endpoint] for bound, renewable in classified if not renewable]
        scale = max(renewable_masses + other_masses)
        r = math.fsum(mass / scale for mass in renewable_masses)
        n = math.fsum(mass / scale for mass in other_masses)
        extrema.append(100 * (r / (r + n)))
    return {"renewable_percent": {
        "min": extrema[0],
        "max": extrema[1],
        "unit": "%",
        "basis": "renewable_db classification; independent declared mass intervals",
    }}


def score_p7(chemicals: list[ChemicalInput]) -> PrincipleScore:
    """Score Principle 7: Use of Renewable Feedstocks.

    Method: Calculate renewable mass fraction. Solvents and reagents
    both count. Products are excluded.
    """
    if not chemicals:
        return PrincipleScore(
            principle_number=7,
            principle_name="Use of Renewable Feedstocks",
            score=5.0, normalized=0.5,
            details={"note": "No input chemicals identified"},
            confidence="benchmark",
            data_sources=["renewable_db"],
        )

    # Unknown roles are kept — not silently excluded — only confirmed
    # outputs (products / byproducts / targets, the same vocabulary P4
    # evaluates) are dropped from the mass-weighted calculation.
    scoreable = [c for c in chemicals if not is_product_role(c.role)]

    # Packet A honesty: missing declared mass would require fabricating a
    # 10g/chemical filler to compute the renewable mass fraction. Block
    # scoring and surface the missing inputs explicitly.
    missing_mass = missing_mass_inputs(scoreable)
    if missing_mass:
        bounds = renewable_percent_bounds(scoreable)
        return unavailable_score(
            evaluated_chemicals=scoreable,
            principle_number=7,
            principle_name="Use of Renewable Feedstocks",
            missing_inputs=missing_mass,
            provenance=MASS_PROVENANCE,
            data_sources=["renewable_db"],
            details={
                **({"metric_bounds": bounds} if bounds else {}),
                "_summary": (
                    "Renewable feedstock fraction unavailable — one or more "
                    "evaluated chemicals lack a declared finite positive "
                    "quantity_g."
                ),
            },
        )

    missing_identity = [
        {"chemical": chem.name, "input": "reference_status", "reason": chem.reference_status}
        for chem in scoreable
        if chem.reference_status in _UNRESOLVED_REFERENCE_STATUSES
    ]
    if missing_identity:
        return unavailable_score(
            evaluated_chemicals=scoreable,
            principle_number=7,
            principle_name="Use of Renewable Feedstocks",
            missing_inputs=missing_identity,
            provenance="unavailable: renewable classification requires resolved evaluated chemical identities",
            data_sources=["renewable_db"],
            details={"_summary": (
                "Renewable feedstock fraction unavailable — one or more "
                "evaluated chemicals have unresolved reference identities."
            )},
        )

    renewable_mass = 0.0
    total_mass = 0.0
    flagged: list[str] = []
    chem_details: list[dict] = []

    for chem in scoreable:
        mass_g = chem.quantity_g  # type: ignore[assignment]  # verified finite positive
        renewable = is_renewable(preferred_identity_name(chem.reference_name or chem.name))

        total_mass += mass_g
        if renewable:
            renewable_mass += mass_g
        else:
            flagged.append(chem.name)

        chem_details.append({
            "name": chem.name,
            "role": chem.role,
            "is_renewable": renewable,
            "mass_g": round(mass_g, 2),
        })

    petroleum_fraction = 1.0 - (renewable_mass / total_mass) if total_mass > 0 else 1.0
    score = min(10.0, round(petroleum_fraction * 10.0, 2))

    return PrincipleScore(
        principle_number=7,
        principle_name="Use of Renewable Feedstocks",
        score=score,
        normalized=round(score / 10.0, 4),
        details={
            "renewable_mass_g": round(renewable_mass, 2),
            "total_mass_g": round(total_mass, 2),
            "renewable_fraction": round(1.0 - petroleum_fraction, 4),
            "chemicals": chem_details,
        },
        chemicals_flagged=flagged,
        data_sources=["renewable_db"],
        confidence="calculated",
    )
