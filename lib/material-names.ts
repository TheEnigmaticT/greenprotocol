import type { AnalysisStep, ParsedChemical } from '@/lib/types'

/**
 * Parser labels pick up procedure adjectives and lab shorthand.
 * Clean those before identity lookup so "conc. HCl" and "cold distilled water"
 * are the chemicals they are. This is not a reaction-specific rewrite.
 */

const LEADING_MODIFIER =
  /^(?:(?:ice-cold|ice cold|cold|hot|warm|distilled|deionized|deionised|concentrated|conc\.?|aqueous|aq\.?|glacial|anhydrous|saturated|sat\.?|fresh|minimal volume of)\s+)+/i

const TRAILING_FORM = /\s+(?:aqueous\s+)?(?:solutions?|mixtures?|soln\.?)\s*$/i

const ALIASES: Record<string, string> = {
  hcl: 'hydrochloric acid',
  h2so4: 'sulfuric acid',
  hno3: 'nitric acid',
  hno2: 'nitrous acid',
  naoh: 'sodium hydroxide',
  koh: 'potassium hydroxide',
  nano2: 'sodium nitrite',
  etoh: 'ethanol',
  meoh: 'methanol',
  dcm: 'dichloromethane',
  etoac: 'ethyl acetate',
  acoh: 'acetic acid',
}

/** Source descriptions retain shorthand after parsed names have been expanded. */
export function chemicalNameSpellings(name: string): string[] {
  const canonical = cleanChemicalName(name).toLowerCase()
  return [name.trim(), ...Object.keys(ALIASES).filter(alias => ALIASES[alias] === canonical)]
}

function fold(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/₂/g, '2')
    .replace(/₃/g, '3')
    .replace(/₄/g, '4')
}

export function cleanChemicalName(raw: string): string {
  let name = fold(raw)
  if (/^dry ice$/i.test(name)) return 'dry ice'
  let previous = ''
  while (name && name !== previous) {
    previous = name
    name = name.replace(LEADING_MODIFIER, '').trim()
    name = name.replace(TRAILING_FORM, '').trim()
  }
  name = name.replace(/\s*\((?:aq|conc\.?|concentrated|glacial|cold|hot|warm|anhydrous)\)\s*$/i, '').trim()
  name = name.replace(/\s+glacial\s*$/i, '').trim()
  if (/^dry ice$/i.test(name)) return 'dry ice'
  if (/^dry\s+/i.test(name)) {
    name = name.replace(/^dry\s+/i, '').trim()
  }
  // Parser sometimes glues catalyst trade names together.
  if (/^jacobsencatalyst$/i.test(name.replace(/\s+/g, ''))) {
    return 'Jacobsen catalyst'
  }
  const key = name.toLowerCase().replace(/\./g, '').replace(/\s+/g, '')
  return ALIASES[key] ?? name
}

export function isTestMaterial(name: string): boolean {
  return /(?:starch[- ]iodide|litmus|indicator|test)\s+paper|\btest strip\b/i.test(name)
}

/** A class name, not one compound. Brine-style: keep it and say we cannot identify it. */
export function isUnidentifiedClass(name: string): boolean {
  const key = name.toLowerCase()
  if (!/\bdiazonium\b/.test(key)) return false
  return !/\b(chloride|bromide|iodide|tetrafluoroborate|tosylate|benzene|phenyl|aryl|arene)\b/.test(key)
}

export function isGenericProductPhrase(name: string, role: string): boolean {
  if (isUnidentifiedClass(name)) return false
  if (role.trim().toLowerCase() !== 'product') return false
  // Delete only wholly generic labels, not named compounds with a physical form.
  return /^(?:(?:the|a|an|crude|final|resulting|reaction|product|aqueous|organic)\s+)*(?:solution|mixture|slurry|filtrate|precipitate)(?:\s+of\s+(?:the\s+)?(?:crude\s+)?product)?$/i.test(name.trim())
}

function splitMixture(chemical: ParsedChemical): ParsedChemical[] {
  const name = chemical.name
  // RO/DI denotes one water grade, not two mixture components. Keep the source label.
  if (/^RO\s*\/\s*DI(?:\s+water)?$/i.test(name)) return [chemical]
  if (/[0-9:]/.test(name)) return [chemical]
  // Keep stereo labels intact: L-(+)-tartaric acid is not a mixture.
  if (/\([+\-±]\)/.test(name)) return [chemical]
  // Split only on slash or a spaced plus, never on the + inside (+).
  // A slash inside LC/MS grade is not a mixture delimiter. Keep other slashes.
  const parts = name.split(/(?!(?<=\bLC)\/MS(?:\s+|-)grade\b)\/|\s+\+\s+/i).map(part => part.trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 3) return [chemical]
  if (parts.some(part => part.length < 2 || part.length > 40)) return [chemical]
  return parts.map((part, index) => ({
    ...chemical,
    name: cleanChemicalName(part),
    quantity: index === 0 ? chemical.quantity : '',
    role: index === 0 ? chemical.role : 'reagent',
  }))
}

// Match apparatus labels, not bare construction materials or added filtration aids.
function isFilterEquipment(name: string): boolean {
  return /\b(?:filters?|filter\s+(?:papers?|membranes?|cartridges?)|b[uü]chner\s+funnels?|glass\s+frits?)(?:\s+Corning)?\s*$/i.test(name.trim())
}

// Deliberately narrow: explicit reservation followed by an unambiguous return.
// No quantity inference, general solvent accounting, or deletion of mixed additions.
const WATER_NAME = String.raw`(?:water|RO(?:\s*\/\s*)?DI(?:\s+water)?)`
const WATER_MATERIAL = new RegExp(`^${WATER_NAME}$`, 'i')
const RESERVED_WATER = new RegExp(String.raw`^(?:reserve|remove)\s+(?:\d+(?:\.\d+)?\s*(?:mL|L|g|kg)\s+(?:of\s+)?)?${WATER_NAME}(?:\s+from\s+(?:the\s+)?(?:glass\s+E\.\s+Flask|flask|vessel))?(?:\s+and\s+(?:reserve\s+it|set\s+it\s+aside|save\s+for\s+later))?[.!]?$`, 'i')
const RETURNED_WATER = new RegExp(String.raw`^(?:return\s+(?:the\s+)?(?:reserved|removed)\s+${WATER_NAME}|add\s+(?:the\s+)?(?:reserved|removed)\s+${WATER_NAME}\s+back)(?:\s+to\s+(?:the\s+)?(?:flask|vessel|mixture))?[.!]?$`, 'i')
const RESTORED_WATER = new RegExp(String.raw`^Bring\s+(?:volume\s+back\s+to\s+mark|solution\s+volume\s+to\s+(?:the\s+)?\d+(?:\.\d+)?\s*(?:mL|L)\s+mark\s+from\s+step\s+#\d+)\s+by\s+adding\s+${WATER_NAME}\s+saved\s+from\s+step\s+#(\d+)[.!]?$`, 'i')

// Match the entire label: numerical locants and named stock solutions are materials.
const MEASUREMENT_ONLY = /^(?:\d+(?:\.\d+)?|\.\d+)\s*(?:[kmunμµ]?(?:g|mol|l)(?:\s*\/\s*[munμµ]?(?:l|g))?|[munμµ]?M|ppm|%(?:\s*[wv]\s*\/\s*[wv])?)(?:\s+(?:aqueous\s+)?(?:solution|soln\.?))?$/iu

export function normalizeParsedMaterials(steps: AnalysisStep[], warnings?: string[]): AnalysisStep[] {
  let reservedWaterStep: number | null = null
  return steps.map(step => {
    const description = step.description.trim()
    const restoredWater = RESTORED_WATER.exec(description)
    const returnedWaterOnly = reservedWaterStep !== null && (
      RETURNED_WATER.test(description)
      || (restoredWater !== null && Number(restoredWater[1]) === reservedWaterStep)
    )
    if (returnedWaterOnly) reservedWaterStep = null
    const reservedWaterOnly = RESERVED_WATER.test(description)
    if (reservedWaterOnly) reservedWaterStep = step.stepNumber
    return {
      ...step,
      chemicals: step.chemicals.flatMap(chemical => {
        if ((reservedWaterOnly || returnedWaterOnly) && WATER_MATERIAL.test(cleanChemicalName(chemical.name))) return []
        if (MEASUREMENT_ONLY.test(chemical.name.trim()) || MEASUREMENT_ONLY.test(cleanChemicalName(chemical.name))) {
          warnings?.push(`Step ${step.stepNumber}: “${chemical.name}” gives a measurement without a material name. Check the source; this entry was excluded from scoring.`)
          return []
        }
        if (isTestMaterial(chemical.name) || isFilterEquipment(chemical.name)) return []
        if (isGenericProductPhrase(chemical.name, chemical.role)) return []
        const cleaned = { ...chemical, name: cleanChemicalName(chemical.name) }
        return splitMixture(cleaned).filter(item =>
          item.name
          && !isTestMaterial(item.name)
          && !isGenericProductPhrase(item.name, item.role),
        )
      }),
    }
  })
}
