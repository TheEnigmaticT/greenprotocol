"""PubChem PUG-REST API client for chemical property lookups."""
from __future__ import annotations

import httpx
import re
import asyncio
from contextvars import ContextVar
from urllib.parse import quote


_last_lookup_failure: ContextVar[dict | None] = ContextVar("last_lookup_failure", default=None)


def get_last_lookup_failure() -> dict | None:
    return _last_lookup_failure.get()

from local_chem_data import lookup_local_properties

PUBCHEM_BASE = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"
TIMEOUT = 15.0
PUBCHEM_HEADERS = {
    "Accept": "application/json",
    "User-Agent": (
        "GreenProtoCol/0.1 "
        "(greenchemistry.ai; contact: support@greenchemistry.ai)"
    ),
}

# Organic liquid packing fraction: vdW molar volume / actual liquid molar volume.
# Tuned to ~5% error across common lab solvents; polar molecules may read 5-10% low.
_PACKING_FACTOR = 0.55


def estimate_density_rdkit(smiles: str, mw: float) -> float | None:
    """Estimate density (g/mL) from SMILES using RDKit vdW volume + packing correction.

    Returns None if RDKit cannot embed the molecule.
    """
    try:
        import os
        from rdkit import Chem, RDLogger
        from rdkit.Chem import AllChem

        RDLogger.DisableLog("rdApp.*")
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            return None
        mol_h = Chem.AddHs(mol)
        if AllChem.EmbedMolecule(mol_h, randomSeed=42) != 0:
            return None
        AllChem.MMFFOptimizeMolecule(mol_h)
        vol_angstrom3 = AllChem.ComputeMolVolume(mol_h)
        # Convert: 1 Å³/molecule × Avogadro × 1e-24 cm³/Å³ = 0.6022 cm³/mol
        vdw_density = mw / (vol_angstrom3 * 0.6022)
        return round(vdw_density * _PACKING_FACTOR, 4)
    except Exception:
        return None


async def fetch_pubchem_json(url: str, label: str) -> dict | None:
    from reference_recovery import classify_pubchem_status, full_jitter_backoff

    async with httpx.AsyncClient(timeout=TIMEOUT, headers=PUBCHEM_HEADERS) as client:
        for attempt in range(3):
            try:
                resp = await client.get(url)
            except (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError):
                _last_lookup_failure.set({"status": "retryable", "error_code": "network"})
                if attempt < 2:
                    await asyncio.sleep(full_jitter_backoff(attempt))
                    continue
                return None
            outcome, code = classify_pubchem_status(resp.status_code)
            if outcome == "resolved":
                _last_lookup_failure.set(None)
                return resp.json()
            _last_lookup_failure.set({"status": outcome, "error_code": code, "http_status": resp.status_code})
            if outcome == "retryable" and attempt < 2:
                await asyncio.sleep(full_jitter_backoff(attempt))
                continue
            print(f"[pubchem] lookup failed for {label}: HTTP {resp.status_code}")
            return None
    return None


async def _substance_ids(term: str) -> set[int] | None:
    url = f"{PUBCHEM_BASE}/substance/name/{quote(term.strip(), safe='')}/sids/JSON"
    data = await fetch_pubchem_json(url, 'substance')
    if data is None:
        return set() if (get_last_lookup_failure() or {}).get('status') == 'terminal_not_found' else None
    ids = data['IdentifierList']['SID']
    if not isinstance(ids, list) or not ids or not all(type(i) is int and i > 0 for i in ids):
        raise ValueError('Invalid PubChem SID response')
    return set(ids)


async def lookup_substance(name: str) -> dict | None:
    """A depositor hit is not a structure, a product match or a hazard determination."""
    from cas_lookup import get_cas
    cas = '30525-89-4' if name.strip().casefold() == 'paraformaldehyde' else get_cas(name)
    try:
        by_name = await _substance_ids(name)
        if by_name is None:
            return None
        by_cas = await _substance_ids(cas) if cas and name.strip() != cas else set()
        if by_cas is None:
            return None
    except (KeyError, TypeError, ValueError, httpx.HTTPError):
        _last_lookup_failure.set({'status': 'retryable', 'error_code': 'invalid_response'})
        return None
    overlap = by_name & by_cas
    if overlap:
        return {'_data_source': 'pubchem_substance', 'substance_ids': sorted(overlap)[:50], 'cas': cas}
    if by_name or by_cas:
        return {'_data_source': 'substance_candidate', 'substance_ids': sorted(by_name or by_cas)[:50]}
    return None


async def lookup_properties(name: str) -> dict | None:
    """Look up MW, formula, SMILES for a chemical by name."""
    encoded_name = quote(name.strip(), safe="")
    url = (
        f"{PUBCHEM_BASE}/compound/name/{encoded_name}"
        f"/property/MolecularWeight,MolecularFormula,"
        f"CanonicalSMILES,IsomericSMILES,SMILES,ConnectivitySMILES/JSON"
    )
    try:
        data = await fetch_pubchem_json(url, repr(name))
        if not data:
            return None
        props = data["PropertyTable"]["Properties"][0]
        canonical_smiles = (
            props.get("CanonicalSMILES")
            or props.get("SMILES")
            or props.get("ConnectivitySMILES")
        )
        isomeric_smiles = props.get("IsomericSMILES") or canonical_smiles
        return {
            "cid": props.get("CID"),
            "molecular_weight": float(props.get("MolecularWeight", 0)),
            "molecular_formula": props.get("MolecularFormula"),
            "canonical_smiles": canonical_smiles,
            "isomeric_smiles": isomeric_smiles,
        }
    except Exception as err:
        print(f"[pubchem] lookup error for {name!r}: {err}")
        return None


async def lookup_density(cid: int) -> float | None:
    """Look up density from PubChem PUG-View for a given CID."""
    url = (
        f"https://pubchem.ncbi.nlm.nih.gov/rest/pug_view"
        f"/data/compound/{cid}/JSON"
        f"?heading=Density"
    )
    try:
        data = await fetch_pubchem_json(url, f"density CID {cid}")
        if not data:
            return None
        # Navigate the nested PUG-View structure
        sections = data.get("Record", {}).get("Section", [])
        for section in sections:
            for sub in section.get("Section", []):
                for subsub in sub.get("Section", []):
                    if subsub.get("TOCHeading") == "Density":
                        for info in subsub.get("Information", []):
                            val = info.get("Value", {})
                            sval = val.get("StringWithMarkup", [{}])[0].get("String", "")
                            # Extract first number from density string
                            match = re.search(r"([\d.]+)", sval)
                            if match:
                                density = float(match.group(1))
                                # Sanity check: most liquid densities 0.5-2.5
                                if 0.3 <= density <= 5.0:
                                    return density
        return None
    except Exception:
        return None


async def lookup_chemical(name: str) -> dict | None:
    """Full lookup: properties + density (PubChem experimental, then RDKit estimate)."""
    _last_lookup_failure.set(None)
    props = await lookup_properties(name)
    if not props:
        local = lookup_local_properties(name)
        if local:
            print(f"[pubchem] using local fallback for {name!r}")
            return {**local, "_data_source": "local_fallback"}
        return None

    density: float | None = None
    density_source: str | None = None

    if props.get("cid"):
        density = await lookup_density(props["cid"])
        if density is not None:
            density_source = "pubchem"

    if density is None:
        smiles = props.get("canonical_smiles")
        mw = props.get("molecular_weight")
        if smiles and mw:
            density = estimate_density_rdkit(smiles, mw)
            if density is not None:
                density_source = "calculated_rdkit"
                print(f"[pubchem] rdkit density fallback for {name!r}: {density:.3f}")

    return {
        **props,
        "density_g_per_ml": density,
        "density_source": density_source,
    }
