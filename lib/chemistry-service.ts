/**
 * Client for the chemistry microservice (services/chemistry/).
 * Handles unit conversions and deterministic scoring.
 */
import type { ScoreProvenance } from '@/lib/types'
import { getChemistryServiceConfig } from '@/lib/chemistry-service-config'
const TIMEOUT_MS = 90_000

interface ConvertResult {
  chemical_name: string
  input_quantity?: string
  quantity_context?: import('@/lib/types').QuantityContext
  reference_status?: string
  reference_queued?: boolean
  cas?: string | null
  solute_name?: string
  concentration?: string
  substance_ids?: number[]
  /** Supplier screening context only; never scoring evidence. */
  material_evidence?: string[]
  smiles: string | null
  molecular_formula: string | null
  molecular_weight: number | null
  density_g_per_ml: number | null
  quantity_g: number | null
  quantity_kg: number | null
  quantity_mol: number | null
  ghs_hazards: Array<{ code: string; description: string; source: string }>
  green_alternatives: Array<{ chemical: string; source: string; content: string }>
  citations: Array<{ source_id: string; source_name: string; citation: string; url?: string; doi?: string }>
  data_source: string
  cached: boolean
  warnings: string[]
  error: string | null
}

interface BatchResult {
  results: ConvertResult[]
}

interface ScoreResult {
  scores: Array<{
    principle_number: number
    principle_name: string
    score: number
    max_score: number
    normalized: number
    details: Record<string, unknown>
    chemicals_flagged: string[]
    data_sources: string[]
    confidence: ScoreProvenance
    compatibility_warnings?: string[]
  }>
  total_score: number
  max_possible: number
  grade: string
  coverage?: { assessed: number; total: number; unavailable: number; partial: boolean }
  smiles_extraction: Record<string, unknown>
  yield_extraction: Record<string, unknown>
  // v0.6: structured waste analysis from chemistry service
  waste_analysis?: Record<string, unknown>
}

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal })
    return resp
  } finally {
    clearTimeout(timeout)
  }
}

function serviceHeaders(token: string, extra?: HeadersInit): HeadersInit {
  const headers = new Headers(extra)
  headers.set('X-Chemistry-Service-Token', token)
  return headers
}

/**
 * Check if the chemistry service is reachable.
 */
export async function isServiceAvailable(): Promise<boolean> {
  try {
    const { url, token } = getChemistryServiceConfig()
    const resp = await fetchWithTimeout(`${url}/health`, {
      method: 'GET',
      headers: serviceHeaders(token),
    })
    return resp.ok
  } catch {
    return false
  }
}

/**
 * Batch convert all chemicals to standardized units (g, kg, mol).
 */
export async function batchConvert(
  chemicals: Array<{ name: string; quantity: string }>
): Promise<BatchResult | null> {
  try {
    const { url, token } = getChemistryServiceConfig()
    const resp = await fetchWithTimeout(`${url}/batch`, {
      method: 'POST',
      headers: serviceHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ chemicals: chemicals.map(c => ({
        chemical_name: c.name,
        quantity: c.quantity,
      })) }),
    })
    if (!resp.ok) return null
    return await resp.json()
  } catch (err) {
    console.error('[chemistry-service] batch convert failed:', err)
    return null
  }
}

/**
 * Score a protocol against all 12 Green Chemistry Principles.
 */
export async function scoreProtocol(params: {
  chemicals: Array<{
    name: string
    role: string
    process_use?: string
    reference_hcodes?: string[] | null
    quantity?: string
    smiles?: string | null
    reference_status?: string
    raw_quantity?: string | null
    reference_name?: string | null
    reference_smiles?: string | null
    reference_provenance?: string | null
    quantity_g?: number | null
    quantity_kg?: number | null
    quantity_mol?: number | null
    molecular_weight?: number | null
    step_number?: number
  }>
  steps: Array<Record<string, unknown>>
  protocol_text: string
  reaction_smiles?: string
}): Promise<ScoreResult | null> {
  try {
    const { url, token } = getChemistryServiceConfig()
    const resp = await fetchWithTimeout(`${url}/score`, {
      method: 'POST',
      headers: serviceHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    })
    if (!resp.ok) return null
    return await resp.json()
  } catch (err) {
    console.error('[chemistry-service] score failed:', err)
    return null
  }
}

export type { ConvertResult, BatchResult, ScoreResult }
