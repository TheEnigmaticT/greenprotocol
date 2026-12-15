"""Narrow, positive-evidence guard for aqueous preparation, not reaction workup.

Deliberately abstains on unrecognized materials, operations, or source prose.
This is not a general protocol classifier: a solution/buffer keyword alone is
never evidence of non-synthesis. Expanding the grammar needs counterexamples.
"""
import re


MATERIALS = {
    "water", "deionized water", "distilled water", "sodium chloride",
    "potassium chloride", "sodium phosphate", "potassium phosphate",
    "sodium dihydrogen phosphate", "disodium hydrogen phosphate",
    "potassium dihydrogen phosphate", "dipotassium hydrogen phosphate",
}
_MATERIAL = "(?:" + "|".join(re.escape(n) for n in sorted(MATERIALS, key=len, reverse=True)) + ")"
_AMOUNT = r"(?:\d+(?:\.\d+)?\s*(?:mg|g|ml|l)\s+)?"
_WATER = r"(?:deionized |distilled )?water"
_PHYSICAL_STEP = re.compile(
    rf"(?:dissolve {_AMOUNT}{_MATERIAL} in {_AMOUNT}{_WATER}"
    rf"|dilute to \d+(?:\.\d+)?\s*(?:ml|l) with {_WATER}"
    r"|stir until dissolved|mix thoroughly)", re.IGNORECASE,
)
_SCOPE = re.compile(
    rf"(?:prepare (?:a |an |the )?|preparation of (?:a |an |the )?)"
    rf"(?:(?:{_MATERIAL}) )?(?:buffer(?: solution)?|solution)", re.IGNORECASE,
)


def _normalize(text: str) -> str:
    return " ".join(text.lower().split()).strip(". \n")


def has_demonstrated_synthesis(steps: list[dict], classifications: list[dict]) -> bool:
    """Require positive synthetic evidence before penalizing all-concession routes.

    Physical handling alone cannot establish a synthetic ideality denominator.
    Protection/FGI/redox remain synthetic even when no step is ideal. Explicit
    reaction instructions also retain the existing scoring path; generic
    preparation, dissolution and depolymerization are not proof of synthesis.
    Source hazard prose and parser reagent/process-use labels are not evidence.
    """
    synthetic_types = {
        "construction", "strategic_redox", "concession_protection",
        "concession_fgi", "concession_redox",
    }
    if any(c.get("classification") in synthetic_types for c in classifications):
        return True
    # Only affirmative operation-leading instructions, not source hazard text
    # or a mention of a reaction inside an otherwise physical instruction.
    reaction_instruction = re.compile(
        r"^(?:oxidize|oxidise|synthesize|synthesise|esterify|acylate|"
        r"alkylate|hydrogenate|deprotect|polymerize|polymerise)\b",
        re.IGNORECASE,
    )
    return any(reaction_instruction.match(_normalize(s.get("description", "")))
               for s in steps)


def is_non_synthetic_preparation(steps: list[dict], protocol_text: str) -> bool:
    """Require complete physical steps, known aqueous materials and source scope.

    Unknown roles/process uses, missing inventories, extra source instructions,
    and any unrecognized operation all fall through to normal P8 assessment.
    The source may contain the scope statement, the exact parsed operations,
    or both. Never infer preparation from absence of a product alone.
    """
    if not steps or not protocol_text.strip():
        return False
    source = _normalize(protocol_text)
    for step in steps:
        description = _normalize(step.get("description", ""))
        if not _PHYSICAL_STEP.fullmatch(description):
            return False
        chemicals = step.get("chemicals", [])
        if not chemicals:
            return False
        for chemical in chemicals:
            if _normalize(chemical.get("name", "")) not in MATERIALS:
                return False
            if chemical.get("role") not in {"reagent", "solvent", "solute", "buffer"}:
                return False
            # Explicit reaction/workup use contradicts standalone preparation.
            if chemical.get("processUse") or chemical.get("process_use"):
                return False
        source = source.replace(description, "").strip(". \n")
    # A fully matched sequence of preparation operations also constitutes
    # positive source evidence; no unrelated or unparsed prose is allowed.
    return not source or bool(_SCOPE.fullmatch(source))
