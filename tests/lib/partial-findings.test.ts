import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import PrincipleSection from '@/components/PrincipleSection'
import ScoreCard from '@/components/ScoreCard'
import type { DeterministicScores, PrincipleScore } from '@/lib/types'

const finding = 'Known mass: 2 g across 1 of 2 inputs.'
const partial: PrincipleScore = {
  principle_number: 1, principle_name: 'Prevention', score: -1, normalized: -1, max_score: 10,
  confidence: 'unavailable', chemicals_flagged: [], data_sources: [],
  details: { partial_findings: [finding, null], missing_inputs: [{ chemical: 'Example salt', input: 'quantity_g' }] },
}
function render(row: PrincipleScore) {
  const scores: DeterministicScores = { scores: [row], total_score: 0, max_possible: 10, grade: 'INCOMPLETE', smiles_extraction: {}, yield_extraction: {} }
  return renderToStaticMarkup(createElement(ScoreCard, { scores }))
}
it('shows supported observations beside missing inputs without counting a score', () => {
  const html = render(partial)
  expect(html).toContain(finding)
  expect(html).toContain('Example salt')
  expect(html).toContain('0 of 1 principles assessed')
  expect(html).toContain('Partial findings')
})
it('shows GHS gaps separately in the evidence view', () => {
  const score = { ...partial, principle_number: 3, details: { partial_findings: ['One input has GHS evidence.'], missing_inputs: [{ chemical: 'Blend', input: 'hcodes' }] } }
  const html = renderToStaticMarkup(createElement(PrincipleSection, { principleNumber: 3, principleName: 'Hazards', score, recommendations: [] }))
  expect(html.split('One input has GHS evidence.')).toHaveLength(2)
  expect(html).toContain('Blend')
})
it('explains why an ambiguous preparation is unscored', () => {
  expect(render({ ...partial, principle_number: 8, details: { reason_code: 'no_demonstrated_synthesis' } })).toContain('synthetic route')
})
it('distinguishes a reported interval from an absent mass', () => {
  const html = render({ ...partial, details: { missing_inputs: [{ chemical: 'Salt', input: 'quantity_g', reason: 'single_mass_needed' }] } })
  expect(html).toContain('Single mass needed for scoring: Salt (range supplied)')
})
it('shows renewable bounds only for valid P7 intervals', () => {
  const bounds = (min: number, max: number) => render({ ...partial, principle_number: 7, details: { metric_bounds: { renewable_percent: { min, max, unit: '%' } } } })
  expect(bounds(20, 40)).toContain('Estimated renewable share by mass: 20–40%')
  expect(bounds(40, 20)).not.toContain('Estimated renewable')
})
it('names missing product mass and identifies the water screening source', () => {
  expect(render({ ...partial, details: { missing_inputs: [{ chemical: 'Output', input: 'product_mass_g' }] } })).toContain('Measured product mass: Output')
  const score = { ...partial, principle_number: 3, data_sources: ['curated_water_sds'] }
  const html = renderToStaticMarkup(createElement(PrincipleSection, { principleNumber: 3, principleName: 'Hazards', score, recommendations: [] }))
  expect(html).toContain('Water SDS screening')
})
it('never leaks stale partial findings into numeric or inapplicable rows', () => {
  expect(render({ ...partial, confidence: 'calculated', score: 3 })).not.toContain(finding)
  expect(render({ ...partial, confidence: 'declared', applicability: 'not_applicable' })).not.toContain(finding)
  expect(render({ ...partial, details: {} })).not.toContain('Partial findings')
})
