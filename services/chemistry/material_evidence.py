"""Curated supplier evidence for screening, never scoring or identity resolution.

Source verified online: Sigma-Aldrich US SDS, Aldrich 441244, version 6.16,
revision 11/06/2025, sections 1 and 2. This is a static evidence snapshot,
not a live SDS lookup or confirmation of the user's actual supplier product.
"""

_SDS_URL = "https://www.sigmaaldrich.com/US/en/sds/aldrich/441244"
_SOURCE = f"Sigma-Aldrich/Aldrich 441244 US SDS v6.16 (11/06/2025), section 2 ({_SDS_URL})"
_NOTES = (
    f"{_SOURCE}: H350: May cause cancer; H341: Suspected of causing genetic defects.",
    f"{_SOURCE}: H228: Flammable solid; other hazard: combustible dust; "
    "H302 + H332: Harmful if swallowed or if inhaled; H315: Causes skin irritation; "
    "H317: May cause an allergic skin reaction; H318: Causes serious eye damage; "
    "H335: May cause respiratory irritation; H402: Harmful to aquatic life.",
    f"{_SOURCE}: Supplier-specific screening only; actual supplied product not verified. "
    "Do not extrapolate to other products, grades or formulations; check the actual "
    "supplier SDS. These notes assign no score.",
)


def material_evidence(name: str, cas: str) -> list[str]:
    """Return notes only for the exact name/CAS pair; no aliases or fuzzy matching.

    An empty list means no curated evidence here, not absence of hazards.
    """
    if name != "Paraformaldehyde" or cas != "30525-89-4":
        return []
    return list(_NOTES)
