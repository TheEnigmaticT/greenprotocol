import type { AncillaryObservation, AnalysisStep } from '@/lib/types'

const water = /\bRO\s*\/?\s*DI\s+water\b/i
const tripleRinse = /\b(?:triple[ -]+rins(?:e|ed|ing)|rins(?:e|ed|ing)\b[^.!?\n]{0,80}\bthree\s+times)\b/i
const equipment = /\b(?:glassware|equipment|magnets?|flasks?|bottles?|vessels?)\b/i
const uncertain = /\b(?:not|never|no|without|if|unless|when|whenever|optional|optionally|may|might|could|would|consider|recommend|suggest|whether)\b|\bdon['’]t\b/i

function explicitRinse(text: string): boolean {
  return water.test(text) && tripleRinse.test(text) && equipment.test(text) && !uncertain.test(text)
}

/** Recover only explicit equipment cleanup instructions omitted by the parser.
 * Keep source offsets and quotes untouched; never add steps or chemical amounts.
 */
export function recoverAncillaryRinses(source: string, steps: AnalysisStep[]): AncillaryObservation[] {
  // An extracted equivalent already supplies the evidence. Fail closed rather
  // than count the same cleanup twice, including paraphrased extracted steps.
  if (steps.some(step => explicitRinse(step.description))) return []
  const observations: AncillaryObservation[] = []
  const seen = new Set<string>()
  for (const match of source.matchAll(/[^.!?\n]+[.!?]?/g)) {
    const quote = match[0].trim()
    // Co-occurrence is enough to avoid duplicates, not to infer an instruction.
    const directive = /^(?:triple[ -]+rinse|rinse)\b|\bmust\s+be\s+(?:triple[ -]+)?rinsed\b/i
    if (!explicitRinse(quote) || !directive.test(quote)
        || /\?|\b(?:avoid|prohibited|forbidden|banned|disallowed|should|why|please explain)\b/i.test(quote)) continue
    const key = quote.toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(key)) continue
    seen.add(key)
    const start = match.index! + match[0].indexOf(quote)
    observations.push({ kind: 'water-rinse', repetition: 3, source: { quote, start, end: start + quote.length } })
  }
  return observations
}
