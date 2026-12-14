import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { prepareChemicalInputs } from '@/lib/chemical-inputs'
import ChemistryDataNotice from '@/components/ChemistryDataNotice'
import type { AnalysisStep } from '@/lib/types'
import type { ConvertResult } from '@/lib/chemistry-service'

function prepare(status: string, source: string, quantity = '5 g') {
  const steps: AnalysisStep[] = [{ stepNumber: 1, description: 'Add material.', conditions: { temperature: null, duration: null, atmosphere: null }, chemicals: [{ name: 'supplier material', role: 'reagent', quantity, quantityKg: null, quantityMl: null }] }]
  const conversion = { chemical_name: 'supplier material', input_quantity: quantity, reference_status: status, data_source: source, smiles: 'CC', molecular_formula: 'C2H6', molecular_weight: 30, quantity_kg: .005, quantity_g: 5, quantity_mol: 1, density_g_per_ml: 1, ghs_hazards: [], green_alternatives: [], citations: [], cached: false, warnings: [], error: null, cas: '9000-00-0', substance_ids: [123], material_evidence: ['Supplier SDS https://example.com/sds', 'javascript:alert(1)'] } as ConvertResult
  return prepareChemicalInputs(steps, { results: [conversion] })
}

describe('substance-only reference records', () => {
  it.each([['substance', 'pubchem_substance'], ['candidate', 'substance_candidate']])('keeps %s partial, measured mass and supplier evidence without a compound MW or safe empty hazard list', (status, source) => {
    const result = prepare(status, source)
    expect(result.scoreChemicals[0]).toMatchObject({ reference_status: status, quantity_g: 5, quantity_kg: .005, quantity_mol: null, molecular_weight: null, smiles: null, reference_hcodes: null })
    expect(result.unresolvedChemicals.has('supplier material')).toBe(true)
    expect(result.unresolvedDetails[0].reason).toBe(status)
    expect(result.enrichedChemicals[0]).toMatchObject({ cas: '9000-00-0', substance_ids: [123], material_evidence: ['Supplier SDS https://example.com/sds', 'javascript:alert(1)'] })
    expect(result.enrichedChemicals[0].molecular_weight).toBeUndefined()
    expect(result.scoreChemicals[0]).not.toHaveProperty('material_evidence')
  })
  it('does not use estimated volume-to-mass conversion for a substance', () => {
    expect(prepare('substance', 'pubchem_substance', '5 mL').scoreChemicals[0].quantity_kg).toBeNull()
  })
  it('does not promote an unconfirmed candidate source to a matched substance', () => {
    expect(prepare('substance', 'substance_candidate').scoreChemicals[0].reference_status).toBe('candidate')
  })
  it.each([['substance', 'pubchem_substance', 'Matched substance identity'], ['candidate', 'substance_candidate', 'Unconfirmed substance candidate']])('shows %s identity distinction, supplier links and no safety assurance', (status, source, label) => {
    const result = prepare(status, source)
    const html = renderToStaticMarkup(createElement(ChemistryDataNotice, { status: { pending: true, deterministicScoringAvailable: true, unresolvedChemicals: [...result.unresolvedChemicals], unresolvedDetails: result.unresolvedDetails, message: '' } }))
    expect(html).toContain(label)
    expect(html).toContain('no single compound molecular weight')
    expect(html).toContain('not evidence of safety')
    expect(html).toContain('Supplier screening notes (not scored)')
    expect(html).toContain('href="https://example.com/sds"')
    expect(html).toContain('href="https://pubchem.ncbi.nlm.nih.gov/substance/123"')
    expect(html).toContain('CAS: 9000-00-0')
    expect(html).not.toContain('href="javascript:')
  })
})
