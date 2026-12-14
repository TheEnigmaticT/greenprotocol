import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EnrichedChemical, Recommendation } from '@/lib/types'
import type { BenchmarkProvider, JsonCompletionRequest } from '@/lib/benchmark/provider'

const mocks = vi.hoisted(() => ({ create: vi.fn(), convert: vi.fn(), score: vi.fn(), search: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: mocks.create } } }))
vi.mock('@/lib/chemistry-service', () => ({ batchConvert: mocks.convert, scoreProtocol: mocks.score, isServiceAvailable: vi.fn(async () => true) }))
vi.mock('@/lib/literature-evidence', () => ({ searchLiteratureEvidence: mocks.search, citationFromEvidenceMatch: vi.fn() }))
vi.mock('@/lib/trace', () => ({ logLLMTrace: vi.fn(), logDedupTrace: vi.fn() }))
import PrincipleSection from '@/components/PrincipleSection'
import { analyzeProtocol } from '@/lib/pipeline'
import { buildHazardWarnings } from '@/lib/hazard-warnings'
import { buildEvidenceBackedCandidates } from '@/lib/recommendation-candidates'
import { runBenchmarkStages } from '@/lib/benchmark/stage-runner'

const parsed = { protocolTitle: 'Acid handling', chemistrySubdomain: 'organic synthesis', steps: [{ stepNumber: 1, description: 'Add hydrochloric acid.', chemicals: [{ name: 'hydrochloric acid', role: 'reagent', quantity: '1 mL', quantityMl: 1, quantityKg: null }], conditions: { temperature: null, duration: null, atmosphere: null } }] }
const chemical: EnrichedChemical = { name: 'hydrochloric acid', role: 'reagent', quantity: '1 mL', quantityMl: 1, quantityKg: null, stepNumber: 1, occurrenceId: 'acid-1', smiles: 'Cl', reference_status: 'available', data_source: 'pubchem', green_alternatives: [], citations: [], ghs_hazards: [{ code: 'H314', description: 'Causes severe skin burns and eye damage', source: 'PubChem' }] }
const warning = () => buildHazardWarnings({ enrichedChemicals: [chemical], recommendations: [] })[0]
const response = (input: unknown) => ({ content: [{ id: 'tool', type: 'tool_use', name: 'return_result', input }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'tool_use' })

beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('GCAI_QWEN_PARITY', '0') })
afterEach(() => vi.unstubAllEnvs())

describe('hazard warnings never claim an improvement', () => {
  it('characterizes catalogue-seeded candidates: no retrieval evidence means insufficient evidence, not no alternatives', () => {
    const solvent = { ...chemical, name: 'Dichloromethane', role: 'solvent', smiles: 'ClCCl', green_alternatives: [{ chemical: 'Ethyl acetate', source: 'CHEM21', content: 'Catalogue alternative' }] }
    const build = (value: EnrichedChemical) => buildEvidenceBackedCandidates({ steps: parsed.steps, enrichedChemicals: [value], evidenceByCandidate: new Map() })
    const [candidate] = build(solvent)
    expect(candidate.proposedAlternative).toBe('Ethyl acetate')
    expect(candidate.evidenceAssessment.disposition).toBe('insufficient_evidence')
    expect(candidate.evidenceAssessment.eligibleForApplication).toBe(false)
    expect(build({ ...solvent, green_alternatives: [] })).toEqual([])
    expect(build({ ...solvent, occurrenceId: undefined })).toEqual([])
    expect(build({ ...solvent, role: 'reagent' })).toEqual([])
  })

  it.each([undefined, 'Lowers toxicity and hazard exposure', 'Custom improvement'])('hides saved warning primaryBenefit %s without altering swap benefits', benefit => {
    const render = (rec: Recommendation) => renderToStaticMarkup(createElement(PrincipleSection, { principleNumber: 3, principleName: 'Less Hazardous Chemical Syntheses', recommendations: [rec] }))
    const html = render({ ...warning(), primaryBenefit: benefit })
    if (benefit) expect(html).not.toContain(benefit)
    expect(html).toContain('hydrochloric acid')
    expect(html).toContain('Hazard warning')
    expect(html).not.toContain(' → ')
    expect(html).not.toContain('Literature-backed')
    expect(html).not.toContain('Each is independently evidence-backed')
    expect(render({ ...warning(), cardKind: 'swap', primaryBenefit: 'Real substitution benefit' })).toContain('Real substitution benefit')
  })

  it('does not treat absent catalogue seeds as proof that no substitute exists', () => {
    expect(buildEvidenceBackedCandidates({ steps: parsed.steps, enrichedChemicals: [chemical], evidenceByCandidate: new Map() })).toEqual([])
    const card = warning()
    expect(card.primaryBenefit).toBeUndefined()
    expect(card.original.issue).toMatch(/available reference data/i)
    expect(card.original.issue).toMatch(/not exhaustive|not an exhaustive|may exist/i)
    expect(card.evidenceAssessment?.eligibleForApplication).toBe(false)
  })

  it('does not derive a benefit for a newly generated analysis warning', async () => {
    mocks.convert.mockResolvedValue({ results: [{ chemical_name: chemical.name, smiles: 'Cl', ghs_hazards: chemical.ghs_hazards, green_alternatives: [], citations: [], data_source: 'pubchem', reference_status: 'available', warnings: [], error: null }] })
    mocks.score.mockResolvedValue({ grade: 'B', total_score: 1, max_possible: 10, scores: [], smiles_extraction: {}, yield_extraction: {} })
    mocks.search.mockResolvedValue([])
    mocks.create.mockImplementation(async ({ system }: { system: string }) => {
      if (system.includes('protocol parser')) return response(parsed)
      throw new Error('No phrasing or assembly is needed for an ineligible warning')
    })
    const result = await analyzeProtocol('Add hydrochloric acid.')
    expect(result.recommendations).toHaveLength(1)
    expect(result.recommendations[0].cardKind).toBe('warning')
    expect(result.recommendations[0].primaryBenefit).toBeUndefined()
    expect(result.revisedProtocol).toBe('Add hydrochloric acid.')
    expect(mocks.search).not.toHaveBeenCalled()
  })

  it.each([undefined, 'Lowers toxicity and hazard exposure'])('removes benchmark warning benefit %s while preserving normal substitution benefits', async benefit => {
    const swap = { ...warning(), cardKind: 'swap' as const, stepNumber: 2, original: { chemical: 'Acetone', issue: 'Solvent hazard' }, alternative: { ...warning().alternative, chemical: 'Water' }, primaryBenefit: 'Real substitution benefit' }
    const provider: BenchmarkProvider = { completeJson: async <T>(request: JsonCompletionRequest) => {
      const data = request.stage === 'parse' ? parsed : request.stage === 'principle-3' ? { principleNumber: 3, recommendations: [{ ...warning(), primaryBenefit: benefit }, swap] } : request.stage.startsWith('principle-') ? { principleNumber: Number(request.stage.split('-')[1]), recommendations: [] } : request.stage.startsWith('reevaluate-') ? { action: 'confirm', revisedConfidence: 'high', revisedRationale: 'Unchanged.', concerns: [], evidenceAssessment: { supportsOriginalIssue: true, supportsAlternative: false, contextMatch: 'none', quantitativeData: false } } : { revisedProtocol: 'Unchanged.', overallAssessment: { greenPrinciplesViolated: [], mostImpactfulChange: 'None.', experimentalValidationNeeded: false, disclaimer: 'Fixture' } }
      return { data: data as T, usage: {}, provider: 'fixture', model: 'fixture', stage: request.stage }
    } }
    const result = await runBenchmarkStages({ protocolText: 'Add hydrochloric acid.', model: 'fixture', provider, frozenLiteratureMatches: [], analysisMetadata: { generatedAt: '2026-01-01T00:00:00.000Z', gcaiVersion: 'test', methodologyVersion: 'test' } })
    expect(result.recommendations.find(rec => rec.cardKind === 'warning')?.primaryBenefit).toBeUndefined()
    expect(result.recommendations.find(rec => rec.cardKind === 'swap')?.primaryBenefit).toBe('Real substitution benefit')
    expect(result.recommendations).toHaveLength(2)
  })
})
