import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ScoreCard, { isUnavailableScore } from '@/components/ScoreCard'
import PrincipleSection from '@/components/PrincipleSection'
import EvidenceAtlas from '@/components/EvidenceAtlas'
import { validateScore } from '@/lib/validate-provenance'
import type { AnalysisResult, DeterministicScores, PrincipleScore } from '@/lib/types'

const na: PrincipleScore = {
  principle_number: 8, principle_name: 'Reduce Derivatives', score: -1,
  normalized: -1, max_score: 10, applicability: 'not_applicable',
  confidence: 'declared', details: { reasoning: 'Preparation only; no synthetic transformation.' },
  chemicals_flagged: [], data_sources: [],
}
const numeric: PrincipleScore = { ...na, principle_number: 5, applicability: 'applicable', score: 2, normalized: 0.2, confidence: 'calculated', data_sources: ['CHEM21'] }
const scores: DeterministicScores = { scores: [numeric, na], total_score: 2, max_possible: 10, grade: 'A', smiles_extraction: {}, yield_extraction: {} }

describe('P8 applicability is independent of evidence provenance', () => {
  it('does not classify N/A as unavailable', () => {
    expect(isUnavailableScore(na)).toBe(false)
    expect(isUnavailableScore({ ...numeric, confidence: 'unavailable' })).toBe(true)
  })
  it('accepts declared N/A without numeric-score sources', () => {
    expect(validateScore(na)).toEqual([])
    expect(validateScore({ ...na, confidence: 'calculated', data_sources: ['protocol_steps', 'protocol_text'] })).toEqual([])
  })
  it('rejects numeric or missing-evidence N/A contracts', () => {
    expect(validateScore({ ...na, score: 0 })).not.toEqual([])
    expect(validateScore({ ...na, normalized: 0 })).not.toEqual([])
    expect(validateScore({ ...na, confidence: 'unavailable' })).not.toEqual([])
  })
  it('excludes N/A from assessed denominator and missing-data notices', () => {
    const html = renderToStaticMarkup(createElement(ScoreCard, { scores }))
    expect(html).toContain('1 of 1 principles assessed')
    expect(html).toMatch(/not applicable/i)
    expect(html).not.toMatch(/need additional data|Grade is incomplete|required data was missing/i)
  })
  it('renders the N/A explanation without a numeric badge or missing-evidence claim', () => {
    const html = renderToStaticMarkup(createElement(PrincipleSection, { principleNumber: 8, principleName: na.principle_name, score: na, recommendations: [] }))
    expect(html).toMatch(/not applicable/i)
    expect(html).toContain('Preparation only')
    expect(html).not.toMatch(/>-1<|required data was missing/i)
  })
  it('keeps N/A visible in the atlas and uses applicable coverage', () => {
    const analysis = { protocolTitle: 'Prep', steps: [], recommendations: [], deterministicScores: scores } as unknown as AnalysisResult
    const html = renderToStaticMarkup(createElement(EvidenceAtlas, { analysisId: 'test', analysis, embedded: true }))
    expect(html).toMatch(/not applicable/i)
    expect(html).toContain('1/1 assessed')
    expect(html).not.toContain('1 unavailable')
  })
  it('does not style an entirely N/A grade as a numeric grade', () => {
    const html = renderToStaticMarkup(createElement(ScoreCard, { scores: { ...scores, scores: [na], total_score: 0, max_possible: 0, grade: 'NOT_APPLICABLE' } }))
    expect(html).toContain('background:#E7E5E4')
    expect(html).not.toContain('Grade is incomplete')
  })
})
