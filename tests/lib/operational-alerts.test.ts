import { describe, expect, it, vi } from 'vitest'
import {
  GREEN_CHEM_BOTS_CHANNEL,
  formatAnalysisAlert,
  formatSignupAlert,
  formatSentinelErrorDigest,
  postOperationalAlert,
} from '@/lib/operational-alerts'

describe('formatAnalysisAlert', () => {
  it('includes the required completed-analysis metadata without protocol text', () => {
    const message = formatAnalysisAlert({
      status: 'completed',
      analysisName: 'Suzuki coupling optimization',
      analysisId: 'analysis-123',
      analysisRunId: 'run-123',
      userEmail: 'chemist@example.com',
      protocolInputTokens: 87,
      processingMilliseconds: 12_345,
      generatedOutputTokens: 456,
      errorMessages: [],
    })

    expect(message).toContain('*Analysis complete*')
    expect(message).toContain('Suzuki coupling optimization')
    expect(message).toContain('analysis-123')
    expect(message).toContain('chemist@example.com')
    expect(message).toContain('87')
    expect(message).toContain('12.3s')
    expect(message).toContain('456')
    expect(message).toContain('None')
    expect(message).not.toContain('protocol text')
  })

  it('reports incomplete chemistry coverage separately from errors using counts only', () => {
    const message = formatAnalysisAlert({
      status: 'completed', analysisName: null, analysisId: 'analysis-1', analysisRunId: 'run-1',
      userEmail: null, protocolInputTokens: null, processingMilliseconds: 1000,
      generatedOutputTokens: 10, errorMessages: [],
      chemistryCoverage: {
        status: 'incomplete', unresolvedCount: 2, indefiniteCount: 1,
        assessedPrinciples: 8, totalPrinciples: 12, unavailablePrinciples: 3,
      },
    })
    expect(message).toContain('*Analysis complete*')
    expect(message).toContain('• Chemistry coverage: incomplete')
    expect(message).toContain('• Unresolved materials: 2')
    expect(message).toContain('• Indefinite materials: 1')
    expect(message).toContain('• Assessed principles: 8/12')
    expect(message).toContain('• Unavailable principles: 3')
    expect(message).toContain('• Errors:\nNone')
  })

  it('makes failed runs explicit and retains error messages', () => {
    const message = formatAnalysisAlert({
      status: 'failed',
      analysisName: null,
      analysisId: null,
      analysisRunId: 'run-456',
      userEmail: 'chemist@example.com',
      protocolInputTokens: null,
      processingMilliseconds: 1_000,
      generatedOutputTokens: 0,
      errorMessages: ['Model timed out'],
    })

    expect(message).toContain('*Analysis failed*')
    expect(message).toContain('Model timed out')
    expect(message).toContain('Unavailable')
  })
})

describe('signup and sentinel alert formatting', () => {
  it('includes the requested signup identity, timestamp, and location metadata', () => {
    const message = formatSignupAlert({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      timestamp: '2026-09-04T12:00:00.000Z',
      ipLocation: 'Boston, Massachusetts, US',
    })

    expect(message).toContain('*New user signup*')
    expect(message).toContain('Ada Lovelace')
    expect(message).toContain('ada@example.com')
    expect(message).toContain('2026-09-04T12:00:00.000Z')
    expect(message).toContain('Boston, Massachusetts, US')
  })

  it('groups sentinel errors in one daily alert without exposing protocol content', () => {
    const message = formatSentinelErrorDigest('2026-09-04', [
      { runId: 'run-1', errorMessage: 'Model timed out' },
      { runId: 'run-2', errorMessage: 'Chemistry service returned 503' },
    ])

    expect(message).toContain('*Daily Sentinel errors*')
    expect(message).toContain('2026-09-04')
    expect(message).toContain('run-1')
    expect(message).toContain('Model timed out')
    expect(message).toContain('run-2')
    expect(message).not.toContain('protocol text')
  })
})

describe('postOperationalAlert', () => {
  it('posts a root message to the fixed greenchem-bots channel', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, channel: GREEN_CHEM_BOTS_CHANNEL, ts: '1.2' }),
    })

    const result = await postOperationalAlert('Alert text', 'xoxb-test', fetchFn)

    expect(result).toEqual({ ok: true, channel: GREEN_CHEM_BOTS_CHANNEL, ts: '1.2' })
    expect(fetchFn).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({
      channel: GREEN_CHEM_BOTS_CHANNEL,
      text: 'Alert text',
      unfurl_links: false,
      unfurl_media: false,
    })
  })

  it('uses the configured incoming webhook for a root post before the Botty token fallback', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'ok',
    })

    const result = await postOperationalAlert(
      'Alert text',
      undefined,
      fetchFn,
      'https://hooks.slack.com/services/test',
    )

    expect(result).toEqual({ ok: true })
    expect(fetchFn).toHaveBeenCalledWith(
      'https://hooks.slack.com/services/test',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({
      text: 'Alert text',
      unfurl_links: false,
      unfurl_media: false,
    })
  })
})
