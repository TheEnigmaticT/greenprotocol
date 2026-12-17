import { describe, expect, it } from 'vitest'
import { cleanChemicalName, normalizeParsedMaterials } from '@/lib/material-names'
import { prepareChemicalInputs } from '@/lib/chemical-inputs'
import type { AnalysisStep, ParsedChemical } from '@/lib/types'
import type { ConvertResult } from '@/lib/chemistry-service'

// Regressions A, C and D from the 2026-12-15 bug-finder candidate evidence.
function chemical(name: string, role = 'reagent', quantity = ''): ParsedChemical {
  return { name, role, quantity, quantityMl: null, quantityKg: null }
}
function step(description: string, chemicals: ParsedChemical[]): AnalysisStep {
  return { stepNumber: 1, description, chemicals, conditions: { temperature: null, duration: null, atmosphere: null } }
}
function prepare(name: string, description: string, quantity = '10 mL', overrides: Partial<ConvertResult> = {}) {
  const steps = normalizeParsedMaterials([step(description, [chemical(name, 'reagent', quantity)])])
  const conversion: ConvertResult = {
    chemical_name: steps[0].chemicals[0].name, input_quantity: quantity,
    quantity_g: 21.3, quantity_kg: 0.0213, quantity_mol: 0.5325,
    molecular_weight: 40, smiles: '[Na+].[OH-]', molecular_formula: 'NaOH', density_g_per_ml: 2.13,
    ghs_hazards: [], green_alternatives: [], citations: [], data_source: 'pubchem', cached: false, warnings: [], error: null,
    ...overrides,
  }
  return prepareChemicalInputs(steps, { results: [conversion] })
}

describe('A: alias-expanded solution volumes', () => {
  it.each([
    ['aqueous NaOH', 'Add 10 mL aqueous NaOH to the flask.'],
    ['NaOH solution', 'Add 10 mL NaOH solution.'],
    ['NaOH', 'Add 10 mL solution of NaOH.'],
    ['NaOH', 'Add 10 mL NaOH in water.'],
    ['aqueous HCl', 'Add 10 mL aqueous HCl.'],
    ['aqueous sodium hydroxide', 'Add 10 mL aqueous sodium hydroxide.'],
  ])('withholds neat amounts for %s in %s', (name, description) => {
    const result = prepare(name, description)
    expect(result.scoreChemicals[0]).toMatchObject({ quantity_kg: null, quantity_g: null, quantity_mol: null, reference_status: 'solution' })
    expect(result.enrichedChemicals[0].quantityKg).toBeNull()
    expect(result.unresolvedChemicals.has(cleanChemicalName(name))).toBe(true)
    expect(result.indefiniteChemicals.size).toBe(0)
  })
  it('preserves measured solute mass', () => {
    expect(prepare('NaOH', 'Add 10 g NaOH to make aqueous NaOH.', '10 g').scoreChemicals[0].quantity_kg).toBe(0.0213)
  })
  it('preserves a neat liquid volume', () => {
    expect(prepare('EtOH', 'Add 10 mL EtOH.').scoreChemicals[0].quantity_kg).toBe(0.0213)
  })
  it('does not match an alias inside another name', () => {
    expect(prepare('NaOH', 'Add 10 mL aqueous NaOHate.').scoreChemicals[0].reference_status).toBe('available')
  })
  it('retains explicit stock-solution classification', () => {
    expect(prepare('NaOH', 'Add 10 mL aqueous NaOH.', '10 mL', { reference_status: 'solution', data_source: 'solution' }).scoreChemicals[0]).toMatchObject({ quantity_kg: null, quantity_mol: null, reference_status: 'solution' })
  })
})

describe('C: decorated dry ice', () => {
  it.each(['dry ice', 'cold dry ice', 'dry ice (cold)', 'cold dry ice (cold)', 'dry ice mixture'])('preserves %s as dry ice', name => {
    expect(cleanChemicalName(name)).toBe('dry ice')
    expect(normalizeParsedMaterials([step('Cool the vessel.', [chemical(name)])])[0].chemicals[0].name).toBe('dry ice')
  })
  it('still removes dry from ordinary reagent names', () => {
    expect(cleanChemicalName('dry ethanol')).toBe('ethanol')
  })
})

describe('D: named products are not generic containers', () => {
  it.each([
    ['hydrogen peroxide solution', 'hydrogen peroxide'],
    ['ethanol solution', 'ethanol'],
    ['benzaldehyde mixture', 'benzaldehyde'],
    ['benzaldehyde precipitate', 'benzaldehyde precipitate'],
    ['sodium chloride solution', 'sodium chloride'],
    ['diazonium salt solution', 'diazonium salt'],
  ])('keeps %s', (name, expected) => {
    expect(normalizeParsedMaterials([step('Isolate the product.', [chemical(name, 'product', '1 g')])])[0].chemicals).toEqual([chemical(expected, 'product', '1 g')])
  })
  it.each(['solution', 'reaction mixture', 'product solution', 'crude product mixture', 'the resulting precipitate', 'filtrate'])('still removes the generic product label %s', name => {
    expect(normalizeParsedMaterials([step('Isolate the product.', [chemical(name, 'product')])])[0].chemicals).toEqual([])
  })
  it('does not remove generic descriptions for non-product roles', () => {
    expect(normalizeParsedMaterials([step('Add material.', [chemical('reaction mixture')])])[0].chemicals).toHaveLength(1)
  })
})
