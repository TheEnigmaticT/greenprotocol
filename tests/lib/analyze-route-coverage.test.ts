import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ analyzeProtocol: vi.fn(), createClient: vi.fn(), createAdminClient: vi.fn(), notifyAnalysis: vi.fn(), updateRun: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { countTokens: vi.fn() } } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }))
vi.mock('@/lib/chemicals', () => ({ findChemical: vi.fn() }))
vi.mock('@/lib/equivalencies', () => ({ calculateEquivalencies: vi.fn() }))
vi.mock('@/lib/pipeline', () => ({ analyzeProtocol: mocks.analyzeProtocol, NotChemistryError: class extends Error {} }))
vi.mock('@/lib/version', () => ({ getAnalysisMetadata: vi.fn() }))
vi.mock('@/lib/scoring-snapshot', () => ({ buildCanonicalScoringSnapshot: vi.fn(), protocolFingerprint: vi.fn().mockResolvedValue('fingerprint') }))
vi.mock('@/lib/operational-alerts', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/operational-alerts')>(), notifyAnalysis: mocks.notifyAnalysis }))

import { POST } from '@/app/api/analyze/route'
import { formatAnalysisAlert } from '@/lib/operational-alerts'

const status = { pending: false, deterministicScoringAvailable: true, unresolvedChemicals: [], indefiniteChemicals: [], message: 'PRIVATE chemistry explanation' }
const full = { assessed: 12, total: 12, unavailable: 0, partial: false }

async function run(result: unknown, sentinel = false) {
  mocks.analyzeProtocol.mockResolvedValue(result)
  const response = await POST(new Request('http://localhost/api/analyze', {
    method: 'POST', headers: sentinel ? { 'x-gcai-sentinel-key': 'test-sentinel' } : {},
    body: JSON.stringify({ protocolText: 'PRIVATE customer protocol: stir water for thirty minutes.' }),
  }))
  const stream = await response.text()
  return { response, stream, alert: mocks.notifyAnalysis.mock.calls[0]?.[0] }
}

function result(chemistryDataStatus: unknown = status, coverage: unknown = full) {
  return { protocolTitle: 'Existing title', steps: [], recommendations: [], chemistryDataStatus, deterministicScores: { coverage } }
}

describe('analyze route completion coverage alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('GCAI_ENGINE_CANDIDATE', '1')
    vi.stubEnv('SENTINEL_ANALYSIS_KEY', 'test-sentinel')
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Live calls forbidden') }))
    type QueryChain = { eq: () => QueryChain; then: (resolve: (value: unknown) => void) => void }
    const chain = (value: unknown): QueryChain => ({ eq: vi.fn(() => chain(value)), then: (resolve: (value: unknown) => void) => resolve(value) })
    mocks.updateRun.mockImplementation(() => chain({ error: null }))
    mocks.createAdminClient.mockReturnValue({ rpc: vi.fn().mockResolvedValue({ data: 'run-1', error: null }) })
    mocks.createClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1', email: 'chemist@example.test' } }, error: null }) },
      from: vi.fn((table: string) => {
        if (table === 'gpc_analyses') return { insert: vi.fn(() => ({ select: () => ({ single: vi.fn().mockResolvedValue({ data: { id: 'analysis-1' }, error: null }) }) })) }
        if (table === 'gpc_analysis_runs') return { update: mocks.updateRun }
        if (table === 'gpc_analysis_traces') return { select: () => chain({ data: [{ output_tokens: 7, error_message: null }], error: null }) }
        throw new Error(`Unexpected table ${table}`)
      }),
    })
    mocks.notifyAnalysis.mockResolvedValue(undefined)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('keeps persisted incomplete coverage completed and reports only status and counts outside errors', async () => {
    const { stream, alert } = await run(result({ ...status, pending: true, unresolvedChemicals: ['PRIVATE material A', 'PRIVATE material B'], indefiniteChemicals: ['PRIVATE formulation'], unresolvedDetails: [{ name: 'PRIVATE detail' }] }, { assessed: 8, total: 12, unavailable: 3, partial: true }))
    expect(stream).toContain('"type":"result"')
    expect(mocks.updateRun).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }))
    expect(alert).toMatchObject({ status: 'completed', generatedOutputTokens: 7, errorMessages: [], chemistryCoverage: { status: 'incomplete', unresolvedCount: 2, indefiniteCount: 1, assessedPrinciples: 8, totalPrinciples: 12, unavailablePrinciples: 3 } })
    expect(JSON.stringify(alert)).not.toContain('PRIVATE')
    const message = formatAnalysisAlert(alert)
    expect(message).toContain('• Chemistry coverage: incomplete')
    expect(message).toContain('• Errors:\nNone')
    expect(message).not.toContain('PRIVATE')
  })

  it('includes only the count of nonempty input warnings in the completion alert', async () => {
    const { alert } = await run({ ...result(), inputWarnings: ['PRIVATE unnamed measurement exclusion', 'PRIVATE supplier warning'] })
    expect(alert.inputWarningCount).toBe(2)
    expect(JSON.stringify(alert)).not.toContain('PRIVATE')
    expect(formatAnalysisAlert(alert)).toContain('• Input warnings: 2')
    expect(formatAnalysisAlert(alert)).not.toContain('PRIVATE')
  })

  it('reports complete coverage', async () => {
    const { alert } = await run(result())
    expect(alert.chemistryCoverage).toEqual({ status: 'complete', unresolvedCount: 0, indefiniteCount: 0, assessedPrinciples: 12, totalPrinciples: 12, unavailablePrinciples: 0 })
    expect(alert).not.toHaveProperty('inputWarningCount')
    expect(formatAnalysisAlert(alert)).not.toContain('Input warnings:')
  })

  it.each([
    ['pending', { ...status, pending: true }, full],
    ['scoring unavailable', { ...status, deterministicScoringAvailable: false }, undefined],
    ['unresolved', { ...status, unresolvedChemicals: ['PRIVATE material'] }, full],
    ['indefinite', { ...status, indefiniteChemicals: ['PRIVATE material'] }, full],
    ['partial scores', status, { ...full, partial: true }],
    ['unavailable principles', status, { ...full, unavailable: 1 }],
  ])('reports incomplete coverage for %s without inventing an error', async (_label, chemistryStatus, coverage) => {
    const analysis = result(chemistryStatus)
    analysis.deterministicScores.coverage = coverage
    const { alert } = await run(analysis)
    expect(alert.chemistryCoverage.status).toBe('incomplete')
    expect(alert.errorMessages).toEqual([])
  })

  it('reports unavailable coverage for legacy results with no coverage metadata', async () => {
    const { alert } = await run({ protocolTitle: 'Legacy', steps: [], recommendations: [] })
    expect(alert.chemistryCoverage).toEqual({ status: 'unavailable', unresolvedCount: null, indefiniteCount: null, assessedPrinciples: null, totalPrinciples: null, unavailablePrinciples: null })
    expect(formatAnalysisAlert(alert)).toContain('• Chemistry coverage: unavailable')
  })

  it('keeps real pipeline failures failed with no invented coverage', async () => {
    mocks.analyzeProtocol.mockRejectedValue(new Error('Pipeline failed'))
    const response = await POST(new Request('http://localhost/api/analyze', { method: 'POST', body: JSON.stringify({ protocolText: 'Stir water slowly for thirty minutes.' }) }))
    expect(await response.text()).toContain('"type":"error"')
    expect(mocks.notifyAnalysis).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', errorMessages: ['Pipeline failed'] }))
    expect(mocks.notifyAnalysis.mock.calls[0][0].chemistryCoverage).toBeUndefined()
  })

  it('does not send human completion alerts for Sentinel runs', async () => {
    const { stream } = await run(result(), true)
    expect(stream).toContain('"type":"result"')
    expect(mocks.notifyAnalysis).not.toHaveBeenCalled()
  })
})
