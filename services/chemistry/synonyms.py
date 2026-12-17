"""Common chemical abbreviations and synonyms used in lab protocols."""

import re

# Maps common abbreviations to PubChem-resolvable names
CHEMICAL_SYNONYMS: dict[str, str] = {
    # Solvents
    "dmf": "N,N-Dimethylformamide",
    "dcm": "Dichloromethane",
    "thf": "Tetrahydrofuran",
    "meoh": "Methanol",
    "etoh": "Ethanol",
    "ether": "Diethyl ether",
    "et2o": "Diethyl ether",
    "dmso": "Dimethyl sulfoxide",
    "dioxane": "1,4-Dioxane",
    "acetone": "Acetone",
    "acn": "Acetonitrile",
    "mecn": "Acetonitrile",
    "toluene": "Toluene",
    "hexane": "Hexane",
    "hexanes": "Hexane",
    "pentane": "Pentane",
    "etoac": "Ethyl acetate",
    "ethyl acetate": "Ethyl acetate",
    "nmp": "N-Methyl-2-pyrrolidone",
    "dma": "N,N-Dimethylacetamide",
    "ipoh": "Isopropanol",
    "ipa": "Isopropanol",
    "2-propanol": "Isopropanol",
    "isopropanol": "Isopropanol",
    "buoh": "1-Butanol",
    "chloroform": "Chloroform",
    "chcl3": "Chloroform",
    "carbon tetrachloride": "Carbon tetrachloride",
    "ccl4": "Carbon tetrachloride",
    "water": "Water",
    "h2o": "Water",
    "h₂o": "Water",
    "ultrapure water": "Water",
    "ultra-pure water": "Water",
    "ultra pure water": "Water",
    "water (ultrapure)": "Water",
    "water, ultrapure": "Water",
    "double-distilled water": "Water",
    "deionised water": "Water",
    "milli-q": "Water",
    "milli q water": "Water",
    "dh2o": "Water",
    "type 1 water": "Water",
    "distilled water": "Water",
    "double distilled water": "Water",
    "ddh2o": "Water",
    "purified water": "Water",
    "milliq water": "Water",
    "type i water": "Water",
    "type ii water": "Water",
    "type iii water": "Water",
    "deionized water": "Water",
    "di water": "Water",
    "rodi water": "Water",
    "ro/di water": "Water",
    "milli-q water": "Water",
    "cyrene": "Dihydrolevoglucosenone",
    "nbp": "N-Butylpyrrolidinone",

    # Acids & bases
    "hcl": "Hydrochloric acid",
    "h2so4": "Sulfuric acid",
    "hno3": "Nitric acid",
    "acoh": "Acetic acid",
    "acetic acid": "Acetic acid",
    "tfa": "Trifluoroacetic acid",
    "naoh": "Sodium hydroxide",
    "koh": "Potassium hydroxide",
    "triethylamine": "Triethylamine",
    "tea": "Triethylamine",
    "et3n": "Triethylamine",
    "dipea": "N,N-Diisopropylethylamine",
    "diea": "N,N-Diisopropylethylamine",
    "hunig's base": "N,N-Diisopropylethylamine",

    # Coupling & peptide chemistry
    "hbtu": "HBTU",
    "hatu": "HATU",
    "edc": "EDC",
    "dcc": "N,N'-Dicyclohexylcarbodiimide",
    "hobt": "Hydroxybenzotriazole",
    "fmoc": "Fmoc chloride",
    "boc": "Di-tert-butyl dicarbonate",
    "boc2o": "Di-tert-butyl dicarbonate",
    "piperidine": "Piperidine",

    # Common reagents
    "nabh4": "Sodium borohydride",
    "lialh4": "Lithium aluminium hydride",
    "pd/c": "Palladium on carbon",
    "pd(pph3)4": "Tetrakis(triphenylphosphine)palladium(0)",
    "cuso4": "Copper(II) sulfate",
    "sodium ascorbate": "Sodium ascorbate",
    "sodium azide": "Sodium azide",
    "nan3": "Sodium azide",
    "k2co3": "Potassium carbonate",
    "na2so4": "Sodium sulfate",
    "mgso4": "Magnesium sulfate",
    "nacl": "Sodium chloride",
    "nh4cl": "Ammonium chloride",
    # Exact tetrahydrate synonym only, CAS 12054-85-2; do not generalize to
    # unqualified ammonium molybdate or other hydrates. Public corroboration:
    # https://sigmaaldrich.com/US/en/substance/ammoniummolybdatetetrahydrate12358612054852
    # https://pubs.acs.org/doi/10.1021/acsreagents.4028.20250203
    "ammonium molybdate tetrahydrate": "Ammonium heptamolybdate tetrahydrate",

    # Salicylic acid demo
    "salicylic acid": "Salicylic acid",
    "acetic anhydride": "Acetic anhydride",
    "phosphoric acid": "Phosphoric acid",
    "h3po4": "Phosphoric acid",
}


# Grade removal is deliberately bounded to these solvent identities, not all
# reagents or arbitrary material names. No purity, isotope or additive stripping.
_GRADE_SOLVENTS = frozenset({
    "Water", "Acetonitrile", "Methanol", "Ethanol", "Acetone",
    "N,N-Dimethylformamide", "Dichloromethane", "Tetrahydrofuran",
    "Diethyl ether", "Dimethyl sulfoxide", "1,4-Dioxane", "Toluene",
    "Hexane", "Pentane", "Ethyl acetate", "N-Methyl-2-pyrrolidone",
    "N,N-Dimethylacetamide", "Isopropanol", "1-Butanol", "Chloroform",
    "Carbon tetrachloride",
})
_SOLVENT_LABELS = {value.casefold(): value for value in _GRADE_SOLVENTS}
_SOLVENT_LABELS.update({
    key: value for key, value in CHEMICAL_SYNONYMS.items() if value in _GRADE_SOLVENTS
})
_GRADE = r"(?:hplc|lc[-/]ms|acs|analytical|reagent|spectroscopic)(?:\s+|-)grade"
_GRADE_LABELS = tuple(re.compile(pattern, re.IGNORECASE) for pattern in (
    rf"{_GRADE}\s+(?P<solvent>.+)",
    rf"(?P<solvent>.+?)(?:,\s*|\s+){_GRADE}",
    rf"(?P<solvent>.+?)\s+\({_GRADE}\)",
))


def resolve_synonym(name: str) -> str:
    """Resolve exact aliases and anchored grades of explicitly known solvents.

    The caller retains the original label for display/provenance. Unknown or
    modified labels are returned unchanged, never reduced by substring search.
    """
    key = name.casefold().strip()
    if key in CHEMICAL_SYNONYMS:
        return CHEMICAL_SYNONYMS[key]
    for pattern in _GRADE_LABELS:
        match = pattern.fullmatch(key)
        if match:
            canonical = _SOLVENT_LABELS.get(match["solvent"].strip())
            if canonical:
                return canonical
    return name
