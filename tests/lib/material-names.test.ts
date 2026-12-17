import { describe, expect, it } from 'vitest'
import { cleanChemicalName, normalizeParsedMaterials } from '@/lib/material-names'
import type { AnalysisStep, ParsedChemical } from '@/lib/types'

function chem(name: string, role = 'reagent', quantity = ''): ParsedChemical {
  return { name, role, quantity, quantityMl: null, quantityKg: null }
}

function step(chemicals: ParsedChemical[]): AnalysisStep[] {
  return [{
    stepNumber: 1,
    description: 'test',
    chemicals,
    conditions: { temperature: null, duration: null, atmosphere: null },
  }]
}

import { findChemical } from '@/lib/chemicals'

describe('material names', () => {
  it.each(['LC/MS grade MeOH', 'MeCN (LC/MS grade)', 'water, LC/MS-grade'])('retains %s including its quantity', name => {
    const source = chem(name, 'solvent', '3 mL')
    expect(normalizeParsedMaterials(step([source]))[0].chemicals).toEqual([source])
  })

  it('still splits a mixture containing a grade slash', () => {
    const [result] = normalizeParsedMaterials(step([chem('LC/MS grade MeOH/water')]))
    expect(result.chemicals.map(c => c.name)).toEqual(['LC/MS grade MeOH', 'water'])
  })
  it.each(['10 mg/mL solution', '0.5 M', '3 μg / L', '5 mL', '20% w/v', '10 mmol/L'])('flags unnamed measurements: %s', name => {
    const warnings: string[] = []
    const named = [chem('hemin', 'reagent', '5 mL of a 10 mM solution'), chem('water', 'solvent'), chem('ultrapure water', 'workup'), chem('1,2-dichloroethane')]
    const [result] = normalizeParsedMaterials(step([...named, chem(name)]), warnings)
    expect(result.chemicals).toEqual(named)
    expect(warnings[0]).toContain('Step 1')
    expect(warnings[0]).toContain(name)
  })

  it('recognizes subscript water without treating heavy water as ordinary water', () => {
    expect(findChemical('H₂O')?.cas).toBe('7732-18-5')
    expect(findChemical('ultrapure water')?.cas).toBe('7732-18-5')
    expect(findChemical('heavy water')).toBeUndefined()
  })

  it.each(['RODI', 'RODI water', 'RO/DI water'])('preserves the original rinse name %s as one occurrence', name => {
    const rinse = { ...chem(name, 'workup'), processUse: 'wash' as const }
    expect(normalizeParsedMaterials(step([rinse]))[0].chemicals).toEqual([rinse])
  })

  it('excludes filter equipment rather than treating its construction material as a chemical', () => {
    const equipment = ['0.22 µm PTFE syringe filter', 'nylon membrane filter', 'filter paper', 'Buchner funnel', 'glass frit']
    expect(normalizeParsedMaterials(step(equipment.map(name => chem(name, 'other'))))[0].chemicals).toEqual([])
  })

  it('retains explicitly added filtration aids and chemicals with filter-like names', () => {
    const materials = ['Celite', 'silica gel', 'activated carbon', 'PTFE', 'nylon', 'filter aid', 'membrane protein']
    const chemicals = materials.map(name => chem(name))
    expect(normalizeParsedMaterials(step(chemicals))[0].chemicals).toEqual(chemicals)
  })

  it.each(['0.2μm Filter Corning', '1 nm filter', '2 nm filters'])('excludes pore-sized apparatus %s without rewriting its source description', name => {
    const source = step([chem(name, 'other'), chem('Celite', 'workup', '2 g')])
    source[0].description = `Pass through ${name} using Celite.`
    const result = normalizeParsedMaterials(source)
    expect(result[0].chemicals).toEqual([chem('Celite', 'workup', '2 g')])
    expect(result[0].description).toBe(source[0].description)
    expect(source[0].chemicals).toHaveLength(2)
  })

  it.each(['Celite filter aid', 'silica gel', 'activated carbon', '1 nm silica particles', '2 nm catalyst'])('retains an actual material %s alongside equipment', name => {
    expect(normalizeParsedMaterials(step([chem(name, 'workup', '2 g')]))[0].chemicals).toEqual([chem(name, 'workup', '2 g')])
  })

  function waterSteps(removal: string, addition: string, name = 'water'): AnalysisStep[] {
    return [
      { ...step([chem('water', 'solvent', '100 mL')])[0], description: 'Add 100 mL water.' },
      { ...step([])[0], stepNumber: 2, description: removal },
      { ...step([chem(name, 'solvent', '20 mL'), chem('sodium chloride', 'reagent', '1 g')])[0], stepNumber: 3, description: addition },
    ]
  }

  it.each([
    ['Remove 20 mL water and reserve it.', 'Return the reserved water to the flask.'],
    ['Reserve 20 mL of water.', 'Add the reserved water back to the flask.'],
    ['Remove 20 mL of water and set it aside.', 'Return the removed water.'],
    ['Remove 20 mL water.', 'Return the removed water.'],
  ])('does not count explicitly reserved then returned water as a fresh input', (removal, addition) => {
    const source = waterSteps(removal, addition)
    const before = structuredClone(source)
    const result = normalizeParsedMaterials(source)
    expect(result[2].chemicals).toEqual([chem('sodium chloride', 'reagent', '1 g')])
    expect(result[0].chemicals).toEqual(before[0].chemicals)
    expect(result.map(item => item.description)).toEqual(before.map(item => item.description))
    expect(source).toEqual(before)
  })

  it.each([
    ['Remove 20 mL water and reserve it.', 'Add 20 mL fresh water.'],
    ['Remove 20 mL water and reserve it.', 'Add 20 mL water.'],
    ['Remove 20 mL water and reserve it.', 'Return the reserved water and add 20 mL fresh water.'],
    ['Remove 20 mL water and reserve it.', 'Return the reserved water and add 20 mL additional water.'],
    ['Remove 20 mL water and reserve it.', 'Return the reserved water and rinse with water.'],
    ['Remove 20 mL water and discard it.', 'Return the flask and add water.'],
    ['Reserve the product.', 'Return the reserved water.'],
    ['Do not reserve water.', 'Return the reserved water.'],
    ['Remove 20 mL water and discard it.', 'Return the removed water.'],
  ])('retains genuine or ambiguous water additions: %s / %s', (removal, addition) => {
    const source = waterSteps(removal, addition)
    expect(normalizeParsedMaterials(source)[2].chemicals).toEqual(source[2].chemicals)
  })

  it.each(['water', 'RODI water', 'RODI', 'RO/DI water'])('counts %s saved from a numbered removal only once', name => {
    const source = waterSteps(
      `Remove 700mL of ${name} from the flask`,
      `Bring volume back to mark by adding ${name} saved from step #2`,
      name,
    )
    source[0].chemicals = [chem(name, 'solvent', '1000 mL')]
    source[0].description = `Add 1000 mL ${name}.`
    source[2].chemicals[0].quantity = '700 mL'
    const before = structuredClone(source)
    const result = normalizeParsedMaterials(source)
    expect(result[0].chemicals).toEqual(before[0].chemicals)
    expect(result[2].chemicals).toEqual([chem('sodium chloride', 'reagent', '1 g')])
    expect(result.map(item => item.description)).toEqual(before.map(item => item.description))
    expect(source).toEqual(before)
  })

  it.each([
    'Bring volume back to mark by adding fresh water',
    'Bring volume back to mark by adding water',
    'Bring volume back to mark by adding water saved from step #1',
    'Bring volume back to mark by adding water saved from step #2 and fresh water',
    'Bring volume back to mark by adding water saved from step #2 and rinse with water',
  ])('retains new or ambiguous volume-restoration inputs: %s', addition => {
    const source = waterSteps('Remove 700mL of water from the flask', addition)
    expect(normalizeParsedMaterials(source)[2].chemicals).toEqual(source[2].chemicals)
  })

  it('does not count saved water again when returning to the marked level', () => {
    const source = waterSteps('Remove 50mL of RODI water from the flask and save for later.', 'Bring solution volume to the 250mL mark from step #1 by adding RODI water saved from step #2.', 'RODI water')
    expect(normalizeParsedMaterials(source)[2].chemicals).toEqual([chem('sodium chloride', 'reagent', '1 g')])
  })

  it('retains fresh RODI water after a saved-water return', () => {
    const source = waterSteps('Remove 700mL of RODI water from the flask', 'Bring volume back to mark by adding RODI water saved from step #2', 'RODI water')
    source.push({ ...step([chem('RODI water', 'solvent', '50 mL')])[0], stepNumber: 4, description: 'Add 50 mL fresh RODI water.' })
    const result = normalizeParsedMaterials(source)
    expect(result[2].chemicals).toEqual([chem('sodium chloride', 'reagent', '1 g')])
    expect(result[3].chemicals).toEqual(source[3].chemicals)
  })

  it.each([
    ['RODI water', '50mL'],
    ['water', '700 mL'],
  ])('does not count a %s withdrawal or its later restoration as fresh input', (name, quantity) => {
    const source = waterSteps(
      `Remove ${quantity} of ${name} from the glass E. Flask and save for later.`,
      'Bring solution volume to 4 L mark from step #1 by adding water saved from step #2.',
    )
    source[0].chemicals = [chem(name, 'solvent', '4 L')]
    source[0].description = `Add 4 L ${name}.`
    source[1].chemicals = [chem(name, 'solvent', quantity)]
    source.push({ ...step([chem(name, 'solvent', '10 mL')])[0], stepNumber: 4, description: `Add 10 mL fresh ${name}.` })
    const before = structuredClone(source)
    const result = normalizeParsedMaterials(source)
    expect(result[0].chemicals).toEqual(before[0].chemicals)
    expect(result[1].chemicals).toEqual([])
    expect(result[2].chemicals).toEqual([chem('sodium chloride', 'reagent', '1 g')])
    expect(result[3].chemicals).toEqual(before[3].chemicals)
    expect(result.map(item => item.description)).toEqual(before.map(item => item.description))
    expect(source).toEqual(before)
  })

  it('retains water in withdrawals that also request fresh additions', () => {
    const source = waterSteps(
      'Remove 50mL of RODI water from the glass E. Flask and save for later. Add fresh water.',
      'Bring solution volume to 4 L mark from step #1 by adding water saved from step #2.',
    )
    source[1].chemicals = [chem('RODI water', 'solvent', '50mL')]
    const result = normalizeParsedMaterials(source)
    expect(result[1].chemicals).toEqual(source[1].chemicals)
    expect(result[2].chemicals).toEqual(source[2].chemicals)
  })

  it('strips procedure adjectives and expands lab shorthand', () => {
    expect(cleanChemicalName('cold distilled water')).toBe('water')
    expect(cleanChemicalName('conc. HCl')).toBe('hydrochloric acid')
    expect(cleanChemicalName('HCl solution')).toBe('hydrochloric acid')
    expect(cleanChemicalName('NaNO2 solution')).toBe('sodium nitrite')
    expect(cleanChemicalName('nitrous acid mixture')).toBe('nitrous acid')
    expect(cleanChemicalName('acetic acid (glacial)')).toBe('acetic acid')
    expect(cleanChemicalName('water (cold)')).toBe('water')
    expect(cleanChemicalName('glacial acetic acid')).toBe('acetic acid')
    expect(cleanChemicalName('dry ice')).toBe('dry ice')
    expect(cleanChemicalName('Jacobsencatalyst')).toBe('Jacobsen catalyst')
  })

  it('splits a slash pair, drops a test paper, and drops a generic product phrase', () => {
    const steps = normalizeParsedMaterials(step([
      chem('aniline/HCl', 'substrate', '5 mL'),
      chem('starch-iodide paper', 'other'),
      chem('diazonium salt solution', 'product'),
      chem('4-methoxybiphenyl', 'product'),
    ]))
    const names = steps[0].chemicals.map(item => `${item.role}:${item.name}`)
    expect(names).toEqual([
      'substrate:aniline',
      'reagent:hydrochloric acid',
      'product:diazonium salt',
      'product:4-methoxybiphenyl',
    ])
    expect(steps[0].chemicals[0].quantity).toBe('5 mL')
    expect(steps[0].chemicals[1].quantity).toBe('')
  })

  it('does not split a numbered eluent ratio', () => {
    const steps = normalizeParsedMaterials(step([chem('hexane/ethyl acetate 9:1', 'solvent')]))
    expect(steps[0].chemicals.map(item => item.name)).toEqual(['hexane/ethyl acetate 9:1'])
  })

  it('does not split stereo labels like L-(+)-tartaric acid', () => {
    const steps = normalizeParsedMaterials(step([
      chem('L-(+)-Tartaric acid', 'reagent'),
      chem('aniline + HCl', 'substrate', '5 mL'),
    ]))
    const names = steps[0].chemicals.map(item => item.name)
    expect(names).toEqual(['L-(+)-Tartaric acid', 'aniline', 'hydrochloric acid'])
  })
})
