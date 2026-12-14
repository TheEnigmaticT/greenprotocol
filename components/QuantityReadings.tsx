import type { EnrichedChemical } from '@/lib/types'

export default function QuantityReadings({ materials }: { materials?: EnrichedChemical[] }) {
  const rows = materials?.flatMap(material => {
    const q = material.quantity_context
    if (!q?.kind || q.raw !== material.quantity) return []
    const explanation = {
      range: 'Reported range, not an exact amount. Calculations requiring a single mass exclude it.',
      fill_to: 'Final volume target, not the amount added.',
      stock: 'Stock volume and concentration, not pure solute mass.',
      repeated: `Total across ${q.repetition} portions: ${q.value} ${q.unit}.`,
    }[q.kind]
    return explanation ? [<li key={material.occurrenceId}>Step {material.stepNumber} · {material.name}: {q.raw} — {explanation}</li>] : []
  })
  if (!rows?.length) return null
  return <details className="my-3 text-sm"><summary>How we read your quantities</summary><ul className="mt-2 list-disc pl-5">{rows}</ul></details>
}
