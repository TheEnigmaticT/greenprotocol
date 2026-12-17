import type { AnalysisStep, EnrichedChemical, UnresolvedMaterialDetail, UnresolvedMaterialReason } from '@/lib/types'
import type { BatchResult, ConvertResult } from '@/lib/chemistry-service'
import { chemicalNameSpellings } from '@/lib/material-names'

const identity = (name: string) => name.trim().toLowerCase()
const positive = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

/** A solution's stated volume is not a measured amount of its neat solute. */
function solutionVolume(name: string, quantity: string, description: string): boolean {
  if (!/\d\s*(?:mL|L|µL|μL|uL)\b/i.test(quantity)) return false
  const spellings = chemicalNameSpellings(name).filter(Boolean)
  if (!spellings.length) return false
  const escaped = `(?:${spellings.map(spelling => spelling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`
  return new RegExp(`(?:aqueous|aq\\.?)\\s+(?:saturated\\s+)?${escaped}(?=$|[^\\p{L}\\p{N}])|${escaped}\\s+(?:solution|in\\s+water)\\b|solution\\s+of\\s+${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(description)
}

/**
 * Why the reference lookup could not give a usable record, or null when it did.
 * Separates a name nobody recognises from a lookup that failed or is queued for
 * retry, because the person has to do different things in each case.
 */
export function classifyUnresolvedReason(conversion: ConvertResult | undefined): UnresolvedMaterialReason | null {
  if (!conversion || conversion.data_source === 'error') return 'provider_error'
  if (conversion.reference_status === 'solution' && conversion.data_source === 'solution') return 'solution'
  if (conversion.reference_status === 'substance' && conversion.data_source === 'pubchem_substance') return 'substance'
  if (conversion.reference_status === 'candidate' || conversion.reference_status === 'substance' || conversion.data_source === 'substance_candidate' || conversion.data_source === 'pubchem_substance') return 'candidate'
  if (conversion.data_source === 'indefinite') return 'indefinite'
  if (conversion.reference_status === 'queued') return 'provider_error'
  if (conversion.reference_status === 'terminal_not_found') return 'not_recognized'
  if (conversion.reference_status === 'unavailable') return 'reference_missing'
  if (conversion.data_source === 'not_found') return 'not_recognized'
  return null
}

/** Join conversions to material occurrences, never to the first matching name. */
export function prepareChemicalInputs(steps: AnalysisStep[], batch: BatchResult | null) {
  const occurrences = steps.flatMap((step, stepIndex) => step.chemicals.map((chemical, chemicalIndex) => ({
    step, chemical, occurrenceId: `${stepIndex}:${chemicalIndex}`,
  })))
  const remaining = new Set((batch?.results ?? []).map((_, index) => index))
  const unresolvedChemicals = new Set<string>()
  const indefiniteChemicals = new Set<string>()
  const unresolvedDetails: UnresolvedMaterialDetail[] = []
  const enrichedChemicals: EnrichedChemical[] = []
  const scoreChemicals = occurrences.map(({ step, chemical, occurrenceId }) => {
    const quantity = chemical.quantity || ''
    const matching = [...remaining].filter(index => {
      const result = batch!.results[index]
      if (identity(result.chemical_name) !== identity(chemical.name)) return false
      if (typeof result.input_quantity === 'string') return result.input_quantity === quantity
      // Compatibility for old unique-name responses; repeated names require the echo.
      return occurrences.filter(o => identity(o.chemical.name) === identity(chemical.name)).length === 1
    })
    let conversion: ConvertResult | undefined
    if (matching.length) {
      conversion = batch!.results[matching[0]]
      remaining.delete(matching[0])
    }
    const lookup = classifyUnresolvedReason(conversion)
    // A recognized solute in a solution is not an undefined-composition material.
    // Keep the conservative fallback when the solute lookup was not usable.
    const reason = lookup !== 'solution' && solutionVolume(chemical.name, quantity, step.description)
      ? lookup === null ? 'solution' : 'indefinite' : lookup
    const stock = reason === 'solution'
    const indefinite = reason === 'indefinite'
    const substanceOnly = reason === 'substance' || reason === 'candidate'
    const unavailable = reason !== null && !indefinite
    if (indefinite) indefiniteChemicals.add(chemical.name)
    else if (unavailable) unresolvedChemicals.add(chemical.name)
    const materialContext = stock ? {
      solute_name: conversion?.solute_name,
      concentration: conversion?.concentration,
    } : substanceOnly ? {
      cas: conversion?.cas,
      substance_ids: conversion?.substance_ids,
      material_evidence: conversion?.material_evidence,
    } : {}
    if (reason) unresolvedDetails.push({ name: chemical.name, reason, stepNumber: step.stepNumber, role: chemical.role, ...materialContext })
    const referenceStatus = stock ? 'solution' : substanceOnly ? reason : indefinite ? 'indefinite' : unavailable ? conversion?.reference_status ?? 'unavailable' : 'available'
    // Material records cannot supply a neat-compound density or molar amount.
    const measuredMass = /^\s*\d+(?:\.\d+)?\s*(?:kg|g|mg|[µμu]g)\s*$/i.test(quantity)
    const kg = quantity && !stock && !indefinite && (!substanceOnly || measuredMass) ? positive(conversion?.quantity_kg) ?? (substanceOnly && positive(conversion?.quantity_g) !== null ? conversion!.quantity_g! / 1000 : null) : null
    const mol = quantity && !stock && !indefinite && !substanceOnly ? positive(conversion?.quantity_mol) : null
    // Model-supplied converted masses are not a fallback for missing conversion.
    chemical.quantityKg = kg
    const smiles = !indefinite && !unavailable ? conversion?.smiles ?? null : null
    const mw = !indefinite && !unavailable ? positive(conversion?.molecular_weight) : null
    enrichedChemicals.push({
      ...chemical, ...materialContext, occurrenceId, stepNumber: step.stepNumber,
      quantity_context: conversion?.quantity_context?.raw === quantity ? conversion.quantity_context : undefined,
      cas: conversion?.cas,
      substance_ids: conversion?.substance_ids,
      material_evidence: conversion?.material_evidence,
      molecular_weight: mw ?? undefined,
      density_g_per_ml: stock || substanceOnly ? undefined : positive(conversion?.density_g_per_ml) ?? undefined,
      smiles: smiles ?? undefined,
      molecular_formula: stock || substanceOnly ? undefined : conversion?.molecular_formula ?? undefined,
      ghs_hazards: stock ? [] : conversion?.ghs_hazards ?? [],
      green_alternatives: stock ? [] : conversion?.green_alternatives ?? [],
      citations: stock ? [] : conversion?.citations ?? [],
      data_source: conversion?.data_source ?? 'error',
      reference_status: referenceStatus,
    })
    return {
      name: chemical.name, role: chemical.role, quantity,
      ...(chemical.processUse ? { process_use: chemical.processUse } : {}),
      reference_hcodes: !indefinite && !unavailable ? conversion?.ghs_hazards?.map(hazard => hazard.code) ?? null : null,
      quantity_g: kg === null ? null : kg * 1000,
      quantity_kg: kg, quantity_mol: mol, molecular_weight: mw,
      step_number: step.stepNumber, smiles, reference_status: referenceStatus,
      raw_quantity: quantity,
      reference_name: conversion?.chemical_name ?? null,
      reference_smiles: smiles,
      reference_provenance: conversion?.data_source ?? null,
    }
  })
  return { enrichedChemicals, scoreChemicals, unresolvedChemicals, indefiniteChemicals, unresolvedDetails }
}
