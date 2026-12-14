import { describe, expect, it } from 'vitest'
import {
  PARSE_SYSTEM_PROMPT,
  CANDIDATE_PARSE_SYSTEM_PROMPT,
} from '@/lib/prompts/parse'

describe('parse prompt input-authority rules', () => {
  it.each([PARSE_SYSTEM_PROMPT, CANDIDATE_PARSE_SYSTEM_PROMPT])('preserves rinse mentions and excludes apparatus in each extraction prompt', prompt => {
    expect(prompt).toMatch(/RODI/)
    expect(prompt).toMatch(/RO\/DI/)
    expect(prompt).toMatch(/original name/i)
    expect(prompt).toMatch(/rinse.*workup/i)
    expect(prompt).toMatch(/exclude.*filter.*equipment/i)
    expect(prompt).toMatch(/filtration aids.*Celite/i)
  })

  it.each([PARSE_SYSTEM_PROMPT, CANDIDATE_PARSE_SYSTEM_PROMPT])('forbids fabricated source evidence in each extraction prompt', prompt => {
    expect(prompt).toMatch(/do not invent.*source (?:evidence|quotes)/i)
    expect(prompt).toMatch(/verbatim.*source text/i)
    expect(prompt).toMatch(/not.*step description.*source evidence/i)
  })

  it.each([PARSE_SYSTEM_PROMPT, CANDIDATE_PARSE_SYSTEM_PROMPT])('distinguishes returned water from new inputs without losing source descriptions', prompt => {
    expect(prompt).toMatch(/0\.2μm Filter Corning/)
    expect(prompt).toMatch(/1 nm.*2 nm/)
    expect(prompt).toMatch(/explicitly removed or reserved.*returned/i)
    expect(prompt).toMatch(/not.*new (?:material )?input/i)
    expect(prompt).toMatch(/retain.*fresh.*additional.*wash/i)
    expect(prompt).toMatch(/ambiguous.*keep/i)
    expect(prompt).toMatch(/preserve.*original source step descriptions/i)
  })

  it('keeps candidate-only input-authority rules out of the shared parse prompt', () => {
    // Shared extraction safeguards apply to both transports; candidate-only
    // formulation and conversion rules remain layered on separately.
    expect(PARSE_SYSTEM_PROMPT).not.toMatch(/INPUT-AUTHORITY/i)
    expect(PARSE_SYSTEM_PROMPT).toMatch(/Return ONLY valid JSON/)
  })

  it('instructs the candidate parser to keep separate occurrences and not aggregate', () => {
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/separate (?:formulations|occurrences)/i)
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/do not aggregate amounts|not.*aggregate/i)
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/never sum separate variants|not.*sum.*separate/i)
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/not (?:silently )?(?:choose|pick).*first amount/i)
  })

  it('instructs the candidate parser to keep source quantities verbatim and not infer mass', () => {
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/quantity.*verbatim/i)
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/do not infer .* mass|not infer product mass/i)
  })

  it('instructs the candidate parser to flag pore sizes / mesh as non-quantity descriptors', () => {
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/pore size|particle size|mesh/i)
  })

  it('instructs the candidate parser to distinguish function role from process use (additive)', () => {
    // The prompt must mention both role (function) and process use as additive
    // annotations, not as a silent reinterpretation of workup → wash.
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/process\s*use/i)
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/workup/i)
  })

  it('instructs the candidate parser to prefer keeping ambiguous occurrences and let validation flag them', () => {
    expect(CANDIDATE_PARSE_SYSTEM_PROMPT).toMatch(/human review|flag|validation/i)
  })
})
