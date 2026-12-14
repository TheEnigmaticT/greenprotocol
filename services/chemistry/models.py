"""Pydantic models for request/response schemas."""

from pydantic import BaseModel, Field, field_validator


class ConvertRequest(BaseModel):
    chemical_name: str = Field(..., description="Chemical name or common abbreviation")
    quantity: str = Field(..., description="Quantity string, e.g. '5 mL', '2.3 g', '0.1 mol'")

    @field_validator("quantity", mode="before")
    @classmethod
    def normalize_missing_quantity(cls, value: object) -> object:
        """Saved analyses created before extraction can contain JSON null."""
        return "" if value is None else value


class ConvertResponse(BaseModel):
    chemical_name: str = Field(..., description="Resolved canonical name")
    solute_name: str | None = Field(None, description="Recognized stock solute; not a pure-compound reference")
    concentration: str | None = Field(None, description="Explicit stock concentration as supplied")
    cas: str | None = Field(None, description="CAS registry number if available")
    smiles: str | None = Field(None, description="Canonical SMILES")
    molecular_formula: str | None = Field(None)
    molecular_weight: float | None = Field(None, description="g/mol")
    density_g_per_ml: float | None = Field(None)
    quantity_context: dict = Field(default_factory=dict)
    input_quantity: str = Field(..., description="Original input string")
    parsed_value: float | None = Field(None)
    parsed_unit: str | None = Field(None)
    quantity_g: float | None = Field(None)
    quantity_kg: float | None = Field(None)
    quantity_mol: float | None = Field(None)
    data_source: str = Field("unknown", description="pubchem, rdkit, cache, or synonym_table")
    cached: bool = False
    substance_ids: list[int] = Field(default_factory=list)
    material_evidence: list[str] = Field(default_factory=list)
    reference_status: str = Field("available", description="available, solution, substance, candidate, indefinite, queued, terminal_not_found, or unavailable")
    reference_queued: bool = False
    # Kept for compatibility with the original API contract spelling.
    reference_queueed: bool = False
    warnings: list[str] = Field(default_factory=list)
    ghs_hazards: list[dict] = Field(default_factory=list, description="GHS H-codes and descriptions")
    green_alternatives: list[dict] = Field(default_factory=list, description="Citable alternatives with source evidence")
    citations: list[dict] = Field(default_factory=list, description="Structured source citations")
    error: str | None = None


class BatchRequest(BaseModel):
    chemicals: list[ConvertRequest]


class BatchResponse(BaseModel):
    results: list[ConvertResponse]


class HealthResponse(BaseModel):
    status: str = "ok"
    rdkit_available: bool = False
    cache_size: int = 0
