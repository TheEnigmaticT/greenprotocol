import React from 'react'
import type { PrincipleScore } from '@/lib/types'
import { describeUnavailableScore } from '@/lib/errors/score-unavailable'

export default function PartialFindings({ score }: { score: PrincipleScore }) {
  if (score.applicability === 'not_applicable' || (score.score >= 0 && score.confidence !== 'unavailable')) return null
  const { partial_findings: findings, missing_inputs: gaps } = score.details ?? {}
  const supported = Array.isArray(findings) ? findings.filter(item => typeof item === 'string' && item.trim()) : []
  const metric = score.details?.metric_bounds as { renewable_percent?: { min: number; max: number; unit: string } } | undefined
  const range = metric?.renewable_percent
  if (score.principle_number === 7 && range?.unit === '%' && Number.isFinite(range.min) && Number.isFinite(range.max)
      && range.min >= 0 && range.min <= range.max && range.max <= 100) {
    const low = Math.floor(range.min * 100) / 100
    const high = Math.ceil(range.max * 100) / 100
    const estimate = low === high ? String(low) : `${low}–${high}`
    supported.push(`Estimated renewable share by mass: ${estimate}% based on the reference table, not verified sourcing.`)
  }
  const missing = new Set<string>()
  for (const gap of Array.isArray(gaps) ? gaps : []) {
    if (typeof gap?.chemical !== 'string' || !gap.chemical.trim()) continue
    if (gap.input === 'quantity_g') missing.add(gap.reason === 'single_mass_needed'
      ? `Single mass needed for scoring: ${gap.chemical} (range supplied)`
      : `Mass: ${gap.chemical}`)
    if (gap.input === 'product_mass_g') missing.add(`Measured product mass: ${gap.chemical}`)
    if (gap.input === 'desired_product_scope') missing.add(`Identify the desired product among outputs including ${gap.chemical}`)
    if (gap.input === 'hcodes') missing.add(`Hazard evidence: ${gap.chemical}`)
  }
  return (
    <div className="mt-1 space-y-1 break-words text-xs text-stone-700">
      {supported.length > 0 && <strong>Partial findings · not scored</strong>}
      {supported.map((text, index) => <p key={index}>{text}</p>)}
      {missing.size > 0
        ? <p><strong>Missing inputs:</strong> {[...missing].join('; ')}</p>
        : <p>{describeUnavailableScore(score.details)}</p>}
    </div>
  )
}
