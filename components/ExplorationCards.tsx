'use client'

import React from 'react'
import type { AnalysisResult } from '@/lib/types'
import { TalkAboutThis } from './TalkAboutThis'

type Opportunity = {
  topic: 'Waste' | 'Water' | 'Energy'
  principle: 1 | 6
  observation: string
  question: string
}

const water = /^(?:(?:distilled|deionized|purified|DI|RO\s*\/?\s*DI)\s+)?water$/i
const rinse = /^(?:rinse|wash)\b[^,;.]*?\bwith\s+(?:\d+(?:\.\d+)?\s*(?:mL|L)\s+(?:of\s+)?)?(?:(?:distilled|deionized|purified|DI|RO\s*\/?\s*DI)\s+)?water[.!]?$/i
const volume = /^(?:\d+\s*[×x]\s*)?\d+(?:\.\d+)?\s*(?:mL|L)(?:\s*[×x]\s*\d+)?$/i

export function opportunities(analysis: AnalysisResult): Opportunity[] {
  const cards: Opportunity[] = []
  const steps = analysis.steps ?? []
  const count = analysis.wasteAnalysis?.processBurden?.purificationCount
  if (count !== undefined && Number.isSafeInteger(count) && count > 0) {
    cards.push({ topic: 'Waste', principle: 1,
      observation: `The process analysis flags ${count} purification ${count === 1 ? 'operation' : 'operations'}. This count does not measure waste.`,
      question: 'Which materials leave purification as waste, and which are recovered or retained?',
    })
  }

  // Report individual readings, never sum them or infer disposal from a wash.
  const washes = new Map<number, string>()
  for (const step of steps) {
    const text = step.description?.trim() ?? ''
    if (!Number.isSafeInteger(step.stepNumber) || step.stepNumber < 1 || !rinse.test(text)
      || /\b(?:not|never|saved|reserved|return|reuse|if|unless|optional|then|and)\b/i.test(text)
      || step.chemicals?.length !== 1) continue
    const chemical = step.chemicals[0]
    if (!water.test(chemical.name?.trim())) continue
    const raw = chemical.quantity?.trim() ?? ''
    const amount = volume.test(raw) && raw.length < 40 ? raw : 'volume unclear'
    washes.set(step.stepNumber, `Step ${step.stepNumber}: ${amount}`)
  }
  const ancillary = analysis.ancillaryObservations?.filter(item => item.kind === 'water-rinse' && item.repetition === 3) ?? []
  if (washes.size > 1 || ancillary.length > 0) {
    const observations = []
    if (washes.size > 1) observations.push(`Water washes or rinses: ${[...washes.values()].slice(0, 4).join('; ')}${washes.size > 4 ? ' (first four shown)' : ''}.`)
    if (ancillary.length > 0) observations.push(`Ancillary cleanup instruction: “${ancillary[0].source.quote}” Rinse volume not specified in this observation; no water total calculated.`)
    cards.push({ topic: 'Water', principle: 1,
      observation: observations.join(' '),
      question: 'How much fresh water do these washes require, and what determines the rinse endpoint?',
    })
  }

  const p6 = analysis.deterministicScores?.scores?.find(s => s.principle_number === 6)
  const readings = p6?.details?.temperatures
  if (p6 && p6.score >= 0 && p6.applicability !== 'not_applicable' && Array.isArray(readings)) {
    for (const t of readings) {
      if (!Number.isSafeInteger(t?.step) || t.step < 1 || !Number.isFinite(t.deviation) || t.deviation < 20
        || typeof t.raw !== 'string' || !/^[−+–\d.\s-]{1,25}[°’]?\s*C$/i.test(t.raw)
        || !steps.some(s => s.stepNumber === t.step && s.conditions?.temperature === t.raw)) continue
      cards.push({ topic: 'Energy', principle: 6,
        observation: `Step ${t.step} lists ${t.raw}. Temperature alone does not measure energy use.`,
        question: 'What requires this temperature, and what equipment and runtime data would help assess energy use?',
      })
      break
    }
  }
  return cards
}

export default function ExplorationCards({ analysis, analysisId }: { analysis: AnalysisResult; analysisId?: string }) {
  const cards = opportunities(analysis)
  if (!cards.length) return null
  return (
    <section className="my-5" aria-label="Opportunities to explore">
      <h2 className="text-lg font-bold">Opportunities to explore</h2>
      <p className="mb-3 text-sm">Questions for discussion only. These don’t change the procedure or its score.</p>
      <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
        {cards.map(({ topic, observation, question, principle }) => (
          <article key={`${analysisId}:${topic}:${observation}`} className="flex flex-col items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-slate-800">
            <h3 className="font-bold text-sky-900">{topic} · P{principle}</h3>
            <p>{observation}</p>
            <p className="mb-auto pb-2 font-medium">{question}</p>
            {analysisId && <TalkAboutThis analysisId={analysisId} scope={{ kind: 'principle', principleNumber: principle }}
              title={`Explore ${topic.toLowerCase()}`} buttonLabel="Talk about this" evidenceState="inferred"
              suggestedDraft={`${observation} ${question} Discuss only; don’t propose edits or assume savings.`} />}
          </article>
        ))}
      </div>
    </section>
  )
}
