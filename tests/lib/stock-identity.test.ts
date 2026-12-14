import { expect, it } from 'vitest'
import { prepareChemicalInputs } from '@/lib/chemical-inputs'
import { buildEvidenceBackedCandidates } from '@/lib/recommendation-candidates'
import { groupUnknownMaterials, describeMaterial } from '@/lib/chemistry-unknowns'
import type { ConvertResult } from '@/lib/chemistry-service'

it('distinguishes stock concentrations and excludes pure-property suggestions', () => {
  const chemicals = ['2 mL of 5M', '3 mL of 1M'].map(quantity => ({ name: 'Sodium Hydroxide', quantity, role: 'solvent', quantityKg: null, quantityMl: null }))
  const steps = [{ stepNumber: 1, description: 'Use aqueous Sodium Hydroxide.', chemicals, conditions: { temperature: null, duration: null, atmosphere: null } }]
  const results = chemicals.map(({ name, quantity }) => ({ chemical_name: name, input_quantity: quantity,
    solute_name: name, concentration: quantity.split(' ').pop(), reference_status: 'solution', data_source: 'solution',
    smiles: 'O', quantity_kg: 1, molecular_weight: 40, density_g_per_ml: 2, ghs_hazards: [{ code: 'H314' }],
    green_alternatives: [{ chemical: 'example' }] } as ConvertResult))
  const out = prepareChemicalInputs(steps, { results: results.reverse() })
  expect(out.scoreChemicals[0]).toMatchObject({ reference_status: 'solution', quantity_g: null, molecular_weight: null, reference_hcodes: null })
  expect(out.enrichedChemicals[0]).toMatchObject({ concentration: '5M', solute_name: 'Sodium Hydroxide', ghs_hazards: [], green_alternatives: [] })
  const groups = groupUnknownMaterials({ unresolvedDetails: out.unresolvedDetails, pending: true, deterministicScoringAvailable: true, unresolvedChemicals: [], message: '' })
  expect(groups[0].materials.map(describeMaterial).join(' ')).toMatch(/5M/)
  expect(groups[0].materials.map(describeMaterial).join(' ')).toMatch(/1M/)
  expect(buildEvidenceBackedCandidates({ steps, enrichedChemicals: out.enrichedChemicals, evidenceByCandidate: new Map() })).toEqual([])
})
