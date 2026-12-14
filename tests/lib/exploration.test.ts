import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AnalysisResult } from '@/lib/types'
import ExplorationCards, { opportunities } from '@/components/ExplorationCards'

const step = (stepNumber: number, description: string, quantity = '25 mL') => ({
  stepNumber, description, conditions: { temperature: '70°C', atmosphere: null, duration: null }, chemicals: [{ name: 'RODI water', quantity, role: 'solvent', quantityKg: null, quantityMl: null }],
})
const sample = {
  recommendations: [], steps: [step(1, 'Add water to mark', '4 L'), step(2, 'Rinse flask with RODI water.'), step(3, 'Wash with water.', '10 mL x 2')],
  wasteAnalysis: { processBurden: { purificationCount: 2 }, directWaste: { totalWasteKg: null } },
  deterministicScores: { scores: [{ principle_number: 6, score: 5, details: { temperatures: [
    { step: 1, raw: '70°C', parsed_c: 70, deviation: 50 },
  ] } }] },
} as unknown as AnalysisResult
it('renders discussion only even without substitutions', () => {
  const before = JSON.stringify(sample)
  const cards = opportunities(sample)
  expect(cards.map(c => c.topic)).toEqual(['Waste', 'Water', 'Energy'])
  expect(cards.map(c => c.principle)).toEqual([1, 1, 6])
  const html = renderToStaticMarkup(createElement(ExplorationCards, { analysis: sample, analysisId: 'id' }))
  expect(html).toContain('Opportunities to explore')
  expect(html).toContain('25 mL')
  expect(html).toContain('10 mL x 2')
  expect(html).toContain('70°C')
  expect(html.match(/<button/g)).toHaveLength(3)
  expect(html).not.toMatch(/4 L|Apply|Accept|kWh|kg of waste/)
  expect(JSON.stringify(sample)).toBe(before)
})
it('omits unsupported evidence and unavailable waste, even with legacy totals', () => {
  expect(opportunities({} as AnalysisResult)).toEqual([])
  expect(opportunities({ ...sample, steps: [step(1, 'Do not rinse with water'), step(2, 'Return saved rinse water')],
    deterministicScores: undefined, wasteAnalysis: {directWaste:{totalWasteKg:5}} as AnalysisResult['wasteAnalysis'] })).toEqual([])
})
it('does not infer repeated water consumption from product, mixed or reserved water', () => {
  for (const description of ['Add water after washing', 'Rinse with saved water', 'Wash with ethanol then add water', 'Rinse with water and return to batch']) {
    expect(opportunities({steps:[step(1, description),step(2,'Wash with water')]} as unknown as AnalysisResult)).toEqual([])
  }
})
it('preserves OCR temperature notation and asks about a single purification without assuming waste', () => {
  const analysis = JSON.parse(JSON.stringify(sample).replaceAll('70°C', '65–75’ C'))
  analysis.wasteAnalysis.processBurden.purificationCount = 1
  expect(opportunities(analysis).map(c => c.topic)).toEqual(['Waste', 'Water', 'Energy'])
  expect(opportunities(analysis)[2].observation).toContain('65–75’ C')
})
it('suppresses stale temperature readings', () => {
  expect(opportunities({...sample, steps: []}).map(c => c.topic)).toEqual(['Waste'])
})
