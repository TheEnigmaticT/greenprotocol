import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AnalysisResult, AnalysisStep } from '@/lib/types'
import { recoverAncillaryRinses } from '@/lib/ancillary-rinses'
import ExplorationCards, { opportunities } from '@/components/ExplorationCards'

// Synthetic examples only; private release fixtures are exercised outside the repo.
const sentence = 'All glassware must be triple rinsed with RODI water before handoff.'
const source = `Safety and disposal\n${sentence} Collect all rinsate for hazardous waste disposal. Do not pour it down the sink.`
const step = (description: string): AnalysisStep => ({ stepNumber: 1, description, chemicals: [], conditions: { temperature: null, duration: null, atmosphere: null } })

it('recovers an omitted explicit cleanup rinse with exact source provenance only', () => {
  const steps = [step('Prepare solution.')]
  const before = JSON.stringify(steps)
  const observations = recoverAncillaryRinses(source, steps)
  expect(observations).toEqual([{
    kind: 'water-rinse', repetition: 3, source: { quote: sentence, start: source.indexOf(sentence), end: source.indexOf(sentence) + sentence.length },
  }])
  expect(JSON.stringify(steps)).toBe(before)
  expect(recoverAncillaryRinses(`${source}\n${sentence}`, steps)).toHaveLength(1)
})

it('does not duplicate an already extracted rinse or mutate extracted source', () => {
  for (const description of [sentence, 'Triple rinse all equipment with RO/DI water.', 'Rinse glassware three times with RODI water.']) {
    const steps = [step(description)]
    expect(recoverAncillaryRinses(source, steps)).toEqual([])
  }
})

it('fails closed on negated, conditional, hypothetical and non-cleanup mentions', () => {
  for (const text of [
    'Do not triple rinse glassware with RODI water.',
    'All glassware must not be triple rinsed with RODI water.',
    'If contaminated, all glassware must be triple rinsed with RODI water.',
    'All glassware may be triple rinsed with RODI water if needed.',
    'Unless clean, triple rinse equipment with RODI water.',
    'Consider triple rinsing glassware with RODI water.',
    'Triple rinse equipment with RODI water only when necessary.',
    'Triple rinse product with RODI water.',
    'Add 3000 mL of RODI water.',
  ]) expect(recoverAncillaryRinses(text, [])).toEqual([])
})

it.each([
  'Should glassware be triple rinsed with RODI water?',
  'Triple rinsing glassware with RODI water is prohibited.',
  'Triple rinse glassware with RODI water?',
  'Avoid triple rinsing equipment with RODI water.',
  'The manual discusses triple rinsing equipment with RODI water.',
])('does not treat a non-instruction as a required rinse: %s', text => {
  expect(recoverAncillaryRinses(text, [])).toEqual([])
})

it.each([
  'Triple rinse all equipment with RO/DI water.',
  'Rinse the flask three times with RODI water.',
  'The flask must be triple rinsed with RODI water.',
  'All glassware must be rinsed three times with RODI water.',
])('keeps affirmative equipment-target instructions with exact provenance: %s', text => {
  const source = `Cleanup\r\n  ${text}`
  expect(recoverAncillaryRinses(source, [])).toEqual([{
    kind: 'water-rinse', repetition: 3,
    source: { quote: text, start: source.indexOf(text), end: source.indexOf(text) + text.length },
  }])
})

it.each([
  'Triple rinse the product in the flask with RODI water.',
  'Rinse the product in the flask three times with RODI water.',
  'The product in the flask must be triple rinsed with RODI water.',
])('does not mistake an equipment location for the rinse target: %s', text => {
  expect(recoverAncillaryRinses(text, [])).toEqual([])
})

it.each([
  'Do not:\nTriple rinse glassware with RODI water.',
  'Never:\r\nTriple rinse glassware with RODI water.',
  'If contaminated:\nTriple rinse glassware with RODI water.',
  'Triple rinse glassware with RODI water\nonly if contaminated.',
])('preserves negation or conditions across line breaks: %s', text => {
  expect(recoverAncillaryRinses(text, [])).toEqual([])
})

it('keeps independent affirmative cleanup evidence after a completed prohibition', () => {
  const text = `Do not rinse the product.\n${sentence}`
  expect(recoverAncillaryRinses(text, [])).toEqual([{
    kind: 'water-rinse', repetition: 3,
    source: { quote: sentence, start: text.indexOf(sentence), end: text.indexOf(sentence) + sentence.length },
  }])
})

it('offers only a discussion question, never volume, savings or a recommendation', () => {
  const analysis = { steps: [], recommendations: [], ancillaryObservations: recoverAncillaryRinses(source, []) } as unknown as AnalysisResult
  const before = JSON.stringify(analysis)
  const cards = opportunities(analysis)
  expect(cards.map(c => c.topic)).toEqual(['Water'])
  expect(cards[0].observation).toContain(sentence)
  expect(cards[0].observation).toContain('volume not specified')
  const html = renderToStaticMarkup(createElement(ExplorationCards, { analysis }))
  expect(html).toContain('discussion only')
  expect(html).not.toMatch(/Accept|Apply|saved|\d+\s*(?:mL|litres| L)/)
  expect(JSON.stringify(analysis)).toBe(before)
})
