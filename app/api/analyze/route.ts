import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { findChemical } from '@/lib/chemicals'
import { calculateEquivalencies } from '@/lib/equivalencies'
import { AnalysisResult, ImpactDelta, ProgressEvent } from '@/lib/types'
import { analyzeProtocol, NotChemistryError } from '@/lib/pipeline'
import { getAnalysisMetadata } from '@/lib/version'
import { buildCanonicalScoringSnapshot, protocolFingerprint } from '@/lib/scoring-snapshot'
import { notifyAnalysis, type AnalysisAlert } from '@/lib/operational-alerts'
import { isCandidateEngineSelected } from '@/lib/model-runtime'
import { hasUnlimitedAnalyses } from '@/lib/analysis-entitlements'
import Anthropic from '@anthropic-ai/sdk'
import { AnalysisError, classifyAnalysisFailure } from '@/lib/errors/classify'
import { humanErrorPayload } from '@/lib/errors/humanize'
import { MAX_PROTOCOL_CHARS, MIN_PROTOCOL_CHARS } from '@/lib/protocol-limits'

export const maxDuration = 300

const DEFAULT_RUN_LIMIT = parseInt(process.env.ANALYSIS_RUN_LIMIT || '10', 10)
const RUN_LIMIT = Number.isSafeInteger(DEFAULT_RUN_LIMIT) && DEFAULT_RUN_LIMIT > 0 ? DEFAULT_RUN_LIMIT : 10

function isSentinelRequest(request: Request): boolean {
  const key = process.env.SENTINEL_ANALYSIS_KEY
  return Boolean(key) && request.headers.get('x-gcai-sentinel-key') === key
}

async function countProtocolTokens(protocolText: string): Promise<number | null> {
  if (isCandidateEngineSelected()) return null

  try {
    const result = await new Anthropic().messages.countTokens({
      model: 'claude-sonnet-4-5-20250929',
      messages: [{ role: 'user', content: protocolText }],
    })
    return result.input_tokens
  } catch (error) {
    console.error('[analyze] protocol token count failed:', error)
    return null
  }
}

export async function POST(request: Request) {
  // Auth check (must happen before streaming — can't send status codes mid-stream)
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json(humanErrorPayload('unauthorized'), { status: 401 })
  }

  // The quota reservation is made atomically immediately before creating the run.
  // Never use a browser-visible count as an admission decision.

  // Parse request
  let protocolText: string
  try {
    const body = await request.json()
    protocolText = body.protocolText
  } catch {
    return NextResponse.json(humanErrorPayload('invalid_request'), { status: 400 })
  }
  if (typeof protocolText !== 'string') {
    return NextResponse.json(humanErrorPayload('invalid_request'), { status: 400 })
  }
  if (protocolText.trim().length < MIN_PROTOCOL_CHARS) {
    return NextResponse.json(
      humanErrorPayload('protocol_too_short', { minChars: MIN_PROTOCOL_CHARS, actualChars: protocolText.trim().length }),
      { status: 400 },
    )
  }
  if (protocolText.length > MAX_PROTOCOL_CHARS) {
    return NextResponse.json(
      humanErrorPayload('protocol_too_long', { maxChars: MAX_PROTOCOL_CHARS, actualChars: protocolText.length }),
      { status: 400 },
    )
  }

  const protocolFingerprintValue = await protocolFingerprint(protocolText)
  const protocolInputTokens = await countProtocolTokens(protocolText)
  const runSource = isSentinelRequest(request) ? 'sentinel' : 'human'
  const unlimited = hasUnlimitedAnalyses(user.email)
  let analysisRun: { id: string } | null = null
  let analysisRunError: { message?: string } | null = null
  if (unlimited) {
    const response = await supabase.from('gpc_analysis_runs').insert({ user_id: user.id, status: 'running', run_source: runSource, protocol_input_tokens: protocolInputTokens }).select('id').single()
    analysisRun = response.data
    analysisRunError = response.error
  } else {
    const { data, error } = await createAdminClient().rpc('gpc_reserve_registered_analysis_run' as never, {
      p_user_id: user.id,
      p_limit: RUN_LIMIT,
      p_run_source: runSource,
    } as never)
    if (error) {
      console.error('[analyze] analysis capacity reservation failed:', error.message)
      const exhausted = error.message.includes('quota exhausted')
      return NextResponse.json(
        exhausted ? humanErrorPayload('run_limit_reached', { limit: RUN_LIMIT }) : humanErrorPayload('quota_unavailable'),
        { status: exhausted ? 429 : 500 },
      )
    }
    analysisRun = typeof data === 'string' ? { id: data } : null
  }

  if (analysisRunError || !analysisRun?.id) {
    console.error('[analyze] analysis audit run was not created:', analysisRunError?.message)
    return NextResponse.json(humanErrorPayload('quota_unavailable'), { status: 500 })
  }
  // Token accounting is metadata on the same atomically-reserved run.
  if (!unlimited && protocolInputTokens !== null) {
    const { error } = await supabase.from('gpc_analysis_runs').update({ protocol_input_tokens: protocolInputTokens }).eq('id', analysisRun.id).eq('user_id', user.id)
    if (error) console.error('[analyze] protocol token audit update failed:', error.message)
  }

  // Stream SSE events via ReadableStream — controller.enqueue() is synchronous,
  // avoiding the race condition where TransformStream writer.close() can beat
  // un-awaited writer.write() calls.
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController

  const stream = new ReadableStream({
    start(c) { controller = c },
  })

  const t0 = Date.now()
  function elapsed() { return ((Date.now() - t0) / 1000).toFixed(1) }

  // Send SSE heartbeat every 5s to prevent Vercel from killing idle streams
  const heartbeat = setInterval(() => {
    try {
      controller.enqueue(encoder.encode(`: heartbeat ${elapsed()}s\n\n`))
    } catch {
      clearInterval(heartbeat)
    }
  }, 5000)

  function send(event: ProgressEvent) {
    try {
      console.log(`[SSE ${elapsed()}s] sending ${event.type}${event.type === 'principle' ? ` #${event.number} ${event.status}` : ''}`)
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    } catch (err) {
      console.error(`[SSE ${elapsed()}s] enqueue failed:`, err)
    }
  }

  // Run pipeline in background, streaming progress
  const pipeline = (async () => {
    let analysisRunCompleted = false
    let analysisName: string | null = null
    let analysisId: string | null = null
    let chemistryCoverage: AnalysisAlert['chemistryCoverage']
    let inputWarningCount: number | undefined
    const pipelineErrors: string[] = []
    try {
      console.log(`[pipeline ${elapsed()}s] starting analyzeProtocol`)
      const analysisResult = await analyzeProtocol(protocolText, send, {
        userId: user.id,
        analysisRunId: analysisRun.id,
        supabase,
      })
      console.log(`[pipeline ${elapsed()}s] analyzeProtocol complete`)
      analysisName = analysisResult.protocolTitle || null

      // Enrich chemicals with hardcoded data
      for (const step of analysisResult.steps) {
        for (const chem of step.chemicals) {
          const data = findChemical(chem.name)
          if (data) {
            if (chem.quantityMl && !chem.quantityKg) {
              chem.quantityKg = (chem.quantityMl / 1000) * data.densityKgPerL
            }
          }
        }
      }

      // Calculate impact delta
      const impactDelta = calculateImpactDelta(analysisResult)

      // Generate equivalencies
      const equivalencies = calculateEquivalencies(impactDelta)

      // Stamp version metadata
      analysisResult.analysisMetadata = getAnalysisMetadata()

      // Store only complete scores. Incomplete chemistry data remains visible as
      // unavailable and is never promoted into a canonical repeatable snapshot.
      const canonicalSnapshot = await buildCanonicalScoringSnapshot(protocolText, analysisResult)
      if (canonicalSnapshot) {
        const { error: snapshotUpsertError } = await supabase
          .from('gpc_canonical_scoring_snapshots')
          .upsert({
            user_id: user.id,
            protocol_fingerprint: protocolFingerprintValue,
            snapshot: canonicalSnapshot,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id,protocol_fingerprint' })
        if (snapshotUpsertError) {
          console.error('[analyze] canonical scoring snapshot persistence failed:', snapshotUpsertError.message)
        }
      }

      // Save to database
      const { data: insertedRow, error: insertError } = await supabase.from('gpc_analyses').insert({
        user_id: user.id,
        protocol_text: protocolText,
        analysis_result: analysisResult,
        impact_delta: impactDelta,
      }).select('id').single()

      if (insertError || !insertedRow?.id) {
        throw new AnalysisError('persist_failed', insertError?.message || 'Failed to persist analysis')
      }
      analysisId = insertedRow.id

      const { error: analysisRunUpdateError } = await supabase
        .from('gpc_analysis_runs')
        .update({
          analysis_id: insertedRow.id,
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', analysisRun.id)
        .eq('user_id', user.id)

      if (analysisRunUpdateError) {
        throw new AnalysisError('persist_failed', `Failed to complete analysis audit run: ${analysisRunUpdateError.message}`)
      }

      analysisRunCompleted = true

      // Coverage is a completion outcome, not a pipeline error. Only aggregate
      // metadata belongs in alerts; never include material names or explanations.
      const chemistryStatus = analysisResult.chemistryDataStatus
      const scoreCoverage = analysisResult.deterministicScores?.coverage
      const unresolvedCount = chemistryStatus?.unresolvedChemicals.length ?? null
      const indefiniteCount = chemistryStatus ? (chemistryStatus.indefiniteChemicals?.length ?? 0) : null
      const incomplete = chemistryStatus?.pending
        || chemistryStatus?.deterministicScoringAvailable === false
        || (unresolvedCount ?? 0) > 0
        || (indefiniteCount ?? 0) > 0
        || scoreCoverage?.partial
        || (scoreCoverage?.unavailable ?? 0) > 0
      chemistryCoverage = {
        status: incomplete ? 'incomplete' : chemistryStatus && scoreCoverage ? 'complete' : 'unavailable',
        unresolvedCount,
        indefiniteCount,
        assessedPrinciples: scoreCoverage?.assessed ?? null,
        totalPrinciples: scoreCoverage?.total ?? null,
        unavailablePrinciples: scoreCoverage?.unavailable ?? null,
      }
      inputWarningCount = analysisResult.inputWarnings?.length || undefined

      send({
        type: 'result',
        data: {
          id: insertedRow.id,
          analysis: analysisResult,
          impactDelta,
          equivalencies,
        },
      })
    } catch (err: unknown) {
      console.error(`[pipeline ${elapsed()}s] CAUGHT ERROR:`, err)

      // Raw detail stays here (logs, operational alerts); the browser only gets a code and plain-language copy.
      const code = err instanceof NotChemistryError ? 'not_chemistry' : classifyAnalysisFailure(err)
      if (code !== 'provider_rate_limit') {
        pipelineErrors.push(err instanceof Error ? err.message : 'Unknown error')
      }
      send({ type: 'error', ...humanErrorPayload(code) })
    } finally {
      if (!analysisRunCompleted) {
        await supabase
          .from('gpc_analysis_runs')
          .update({
            status: 'failed',
            completed_at: new Date().toISOString(),
          })
          .eq('id', analysisRun.id)
          .eq('user_id', user.id)
      }
      if (runSource === 'human') {
        const { data: traces, error: tracesError } = await supabase
          .from('gpc_analysis_traces')
          .select('output_tokens, error_message')
          .eq('analysis_run_id', analysisRun.id)
        if (tracesError) pipelineErrors.push(`Trace lookup failed: ${tracesError.message}`)
        for (const trace of traces || []) {
          if (trace.error_message) pipelineErrors.push(trace.error_message)
        }
        await notifyAnalysis({
          status: analysisRunCompleted ? 'completed' : 'failed',
          analysisName,
          analysisId,
          analysisRunId: analysisRun.id,
          userEmail: user.email || null,
          protocolInputTokens,
          processingMilliseconds: Date.now() - t0,
          generatedOutputTokens: (traces || []).reduce((total, trace) => total + (trace.output_tokens || 0), 0),
          errorMessages: [...new Set(pipelineErrors)],
          ...(analysisRunCompleted ? { chemistryCoverage, ...(inputWarningCount ? { inputWarningCount } : {}) } : {}),
        })
      }
      clearInterval(heartbeat)
      console.log(`[pipeline ${elapsed()}s] closing stream`)
      try { controller.close() } catch { /* already closed */ }
    }
  })()

  // Don't await — the response streams while the pipeline runs
  void pipeline

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}

function calculateImpactDelta(result: AnalysisResult): ImpactDelta {
  let co2eSavedKg = 0
  let hazardousWasteEliminatedKg = 0
  const carcinogensEliminated: string[] = []
  let waterSavedL = 0
  let energySavedKwh = 0

  for (const rec of result.recommendations) {
    const originalData = findChemical(rec.original.chemical)
    const altData = findChemical(rec.alternative.chemical)

    if (!originalData) continue

    let quantityKg = 0
    const recNameLower = rec.original.chemical.toLowerCase()
    for (const step of result.steps) {
      if (step.stepNumber === rec.stepNumber) {
        for (const chem of step.chemicals) {
          const chemLower = chem.name.toLowerCase()
          const isMatch =
            chemLower === recNameLower ||
            chemLower.includes(recNameLower) ||
            recNameLower.includes(chemLower) ||
            (originalData.synonyms.some(s => chemLower.includes(s.toLowerCase())))
          if (isMatch) {
            if (chem.quantityKg) {
              quantityKg = chem.quantityKg
            } else if (chem.quantityMl) {
              quantityKg = (chem.quantityMl / 1000) * originalData.densityKgPerL
            } else {
              quantityKg = chem.role === 'solvent' ? 0.5 : 0.1
            }
          }
        }
      }
    }

    if (quantityKg === 0) quantityKg = 0.1

    const originalCo2e = quantityKg * originalData.co2ePerKg
    const altCo2e = altData ? quantityKg * altData.co2ePerKg : 0
    co2eSavedKg += originalCo2e - altCo2e

    const originalWater = quantityKg * originalData.waterPerKg
    const altWater = altData ? quantityKg * altData.waterPerKg : 0
    waterSavedL += originalWater - altWater

    const originalEnergy = quantityKg * originalData.energyPerKg
    const altEnergy = altData ? quantityKg * altData.energyPerKg : 0
    energySavedKwh += originalEnergy - altEnergy

    if (originalData.isHazardousWaste) {
      hazardousWasteEliminatedKg += quantityKg
    }

    if (originalData.isSuspectedCarcinogen && !carcinogensEliminated.includes(originalData.name)) {
      carcinogensEliminated.push(originalData.name)
    }
  }

  return {
    co2eSavedKg: Math.max(0, co2eSavedKg),
    hazardousWasteEliminatedKg: Math.max(0, hazardousWasteEliminatedKg),
    carcinogensEliminated,
    waterSavedL: Math.max(0, waterSavedL),
    energySavedKwh: Math.max(0, energySavedKwh),
  }
}
