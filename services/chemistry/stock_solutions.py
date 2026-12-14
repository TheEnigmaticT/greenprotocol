"""Conservative recognition of explicitly supported stock labels.

This is not a general solution parser. Only the demonstrated 5 M sodium
hydroxide stock is supported. No solvent, purity, density or hazard inference.
Concentration text is preserved; unit case matters (M is not mM or molality).
"""
import re


_CONCENTRATION = r"5\s*M"
_SOLUTE = r"(?i:sodium\s+hydroxide)"
_NAME = re.compile(rf"(?P<concentration>{_CONCENTRATION})\s+{_SOLUTE}")
_AMOUNT = re.compile(
    rf"(?P<amount>\d+(?:\.\d+)?\s*(?:mL|ml|µL|μL|uL|L))\s+(?i:of)\s+(?P<concentration>{_CONCENTRATION})"
)


def recognize_stock_solution(name: str, quantity: str) -> tuple[str, str, str] | None:
    """Return exact supported solute, supplied concentration, and amount text."""
    label = _NAME.fullmatch(name.strip())
    if label:
        return 'Sodium hydroxide', label['concentration'], quantity
    if re.fullmatch(_SOLUTE, name.strip()):
        amount = _AMOUNT.fullmatch(quantity.strip())
        if amount:
            return 'Sodium hydroxide', amount['concentration'], amount['amount']
    return None
