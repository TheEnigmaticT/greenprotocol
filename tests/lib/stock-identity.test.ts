import { expect, it } from 'vitest'
import { prepareChemicalInputs } from '@/lib/chemical-inputs'
import { buildEvidenceBackedCandidates } from '@/lib/recommendation-candidates'
import { groupUnknownMaterials, describeMaterial } from '@/lib/chemistry-unknowns'
import type { ConvertResult } from '@/lib/chemistry-service'

it('classifies recognized hemin solution volume without borrowing neat-solute evidence', () => {
  const quantity = '5 mL of a 10 mM solution'
  const steps = [{ stepNumber: 1, description: 'Prepare a hemin solution in water.',
    conditions: { temperature: null, duration: null, atmosphere: null },
    chemicals: [{ name: 'hemin', quantity, role: 'reagent', quantityKg: 99, quantityMl: 5 }] }]
  // Deliberately populated neat-compound values must not become stock properties.
  const conversion = { chemical_name: 'hemin', input_quantity: quantity,
    reference_status: 'available', data_source: 'pubchem',
    smiles: '[Fe]', molecular_formula: 'C34H32ClFeN4O4', molecular_weight: 651.9,
    density_g_per_ml: 2, quantity_g: 10, quantity_kg: .01, quantity_mol: .015,
    ghs_hazards: [{ code: 'H302', description: 'Fixture hazard', source: 'fixture' }],
    green_alternatives: [{ chemical: 'fixture alternative', content: 'fixture', source: 'fixture' }],
    citations: [{ source_id: 'fixture', source_name: 'fixture', citation: 'fixture', url: 'https://example.invalid/hemin' }],
    cached: false, warnings: [], error: null,
  } satisfies ConvertResult
  const out = prepareChemicalInputs(steps, { results: [conversion] })

  expect(out.scoreChemicals[0]).toMatchObject({ reference_status: 'solution',
    quantity_g: null, quantity_kg: null, quantity_mol: null, molecular_weight: null,
    smiles: null, reference_smiles: null, reference_hcodes: null,
    raw_quantity: quantity, reference_provenance: 'pubchem' })
  expect(out.enrichedChemicals[0]).toMatchObject({ reference_status: 'solution', quantityKg: null,
    ghs_hazards: [], green_alternatives: [], citations: [] })
  for (const key of ['smiles', 'molecular_weight', 'molecular_formula', 'density_g_per_ml'] as const) {
    expect(out.enrichedChemicals[0][key]).toBeUndefined()
  }
  expect([...out.unresolvedChemicals]).toEqual(['hemin'])
  expect([...out.indefiniteChemicals]).toEqual([])
  expect(out.unresolvedDetails).toEqual([expect.objectContaining({ name: 'hemin', reason: 'solution', stepNumber: 1, role: 'reagent' })])
  const groups = groupUnknownMaterials({ unresolvedDetails: out.unresolvedDetails,
    unresolvedChemicals: [...out.unresolvedChemicals], indefiniteChemicals: [...out.indefiniteChemicals],
    pending: true, deterministicScoringAvailable: true, message: '' })
  expect(groups.map(group => group.reason)).toEqual(['solution'])
  expect(buildEvidenceBackedCandidates({ steps, enrichedChemicals: out.enrichedChemicals, evidenceByCandidate: new Map() })).toEqual([])
})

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
