import type { ScoringInputManifest } from '@/lib/scoring-input-manifest'

export interface ChemicalData {
  cas: string
  name: string
  synonyms: string[]
  molecularWeight: number
  densityKgPerL: number
  co2ePerKg: number
  waterPerKg: number
  energyPerKg: number
  ghsHazards: string[]
  isSuspectedCarcinogen: boolean
  isHazardousWaste: boolean
  chem21Class: 'recommended' | 'problematic' | 'hazardous' | 'highly_hazardous'
  greenAlternatives: GreenAlternative[]
  dataSource: string
}

export interface GreenAlternative {
  chemical: string
  context: string
  yieldImpact: string
  source: string
}

export interface AnalysisStep {
  stepNumber: number
  description: string
  chemicals: ParsedChemical[]
  conditions: {
    temperature: string | null
    duration: string | null
    atmosphere: string | null
  }
}

export interface ParsedChemical {
  name: string
  role: string
  /** Chemical function is independent of the operation where it is used. */
  processUse?: 'reaction' | 'extraction' | 'wash' | 'quench' | 'drying' | 'other'
  quantity: string
  quantityMl: number | null
  quantityKg: number | null
}

export interface Evidence {
  why_flagged: {
    source: string
    content: string
  }[]
  why_replacement: {
    chemical: string
    source: string
    content: string
  }[]
  citations: Citation[]
  // v0.6: optional SDS-backed context (scoring uses GHS/PubChem, not SDS)
  sdsReferences?: SdsReference[]
  sdsNotes?: SdsNote[]
}

export interface Citation {
  source_id: string
  source_name: string
  citation: string
  url?: string
  doi?: string
}

export interface Recommendation {
  id?: string
  stepNumber: number
  principleNumbers: number[]
  principleNames: string[]
  severity: 'high' | 'medium' | 'low'
  original: {
    chemical: string
    issue: string
  }
  alternative: {
    chemical: string
    rationale: string
    yieldImpact: string
    caveats: string
    evidenceBasis: string
  }
  evidence?: Evidence
  /** Eligibility is decided before wording; legacy recommendations omit this. */
  evidenceAssessment?: RecommendationEvidenceAssessment
  evidenceCandidateId?: string
  confidenceLevel: 'high' | 'medium' | 'low'
  isAccepted?: boolean
  // v0.6: waste + citability
  primaryBenefit?: string
  secondaryBenefits?: string[]
  wasteDelta?: Record<string, unknown>
  citationMetadata?: RecommendationCitationMetadata
  evidenceTier?: 'sourced' | 'inferred'
  /** Cited ACS GCIPR solvent or reagent-guide layer. Never application-eligible by itself. */
  acsGcipr?: AcsGciprCitationLayer
  /**
   * swap: Accept / Reject / Ask. The procedure can change only if evidence allows it.
   * warning: Close / Ask. A hazard with no substitute. Never changes the procedure.
   */
  cardKind?: 'swap' | 'warning'
}

/** Source-only cleanup evidence. Never inventory, scoring input, or an intervention. */
export interface AncillaryObservation {
  kind: 'water-rinse'
  repetition: 3
  source: { quote: string; start: number; end: number }
}

export interface AnalysisResult {
  ancillaryObservations?: AncillaryObservation[]
  protocolTitle: string
  chemistrySubdomain: string
  steps: AnalysisStep[]
  recommendations: Recommendation[]
  revisedProtocol: string
  overallAssessment: {
    greenPrinciplesViolated: number[]
    mostImpactfulChange: string
    experimentalValidationNeeded: boolean
    disclaimer: string
    processComplexity?: {
      score: number
      metrics: {
        transfer_count: number
        vessel_count: number
        prep_count: number
        purification_count: number
        step_count: number
      }
      level: string
    }
  }
  // v2: deterministic scoring (optional for backward compat)
  deterministicScores?: DeterministicScores
  enrichedChemicals?: EnrichedChemical[]
  chemistryDataStatus?: ChemistryDataStatus
  /** Source-grounding exclusions; predicted products are not declared inventory. */
  inputWarnings?: string[]
  // v0.6: waste analysis + citability
  analysisMetadata?: AnalysisMetadata
  /** Historical scoring inputs and output; explicit replay, never silent cache reuse. */
  scoringInputManifest?: ScoringInputManifest
  wasteAnalysis?: WasteAnalysis
  // v0.7: two-pass re-evaluation stats
  reevaluationStats?: {
    confirmed: number
    downgraded: number
    suppressed: number
    failed: number
  }
}

export interface ImpactDelta {
  co2eSavedKg: number
  hazardousWasteEliminatedKg: number
  carcinogensEliminated: string[]
  waterSavedL: number
  energySavedKwh: number
}

export interface Equivalency {
  icon: string
  value: string
  description: string
}

export interface GpcProfile {
  id: string
  user_id: string
  username: string
  display_name: string | null
  created_at: string
}

export interface AnalysisSummary {
  id: string
  protocol_text: string
  analysis_result: {
    protocolTitle: string
    chemistrySubdomain: string
    recommendations: Recommendation[]
  }
  impact_delta: ImpactDelta | null
  created_at: string
}

// SSE progress events streamed during analysis
export type ProgressEvent =
  | { type: 'phase'; phase: 1 | 2 | 3 | 4 | 5; message: string }
  | { type: 'principle'; number: number; name: string; status: 'evaluating' | 'complete' | 'failed'; recommendations?: number }
  | { type: 'score'; principle: number; name: string; score: number; confidence: string }
  | { type: 'result'; data: { id?: string; analysis: AnalysisResult; impactDelta: ImpactDelta; equivalencies: Equivalency[] } }
  | { type: 'error'; error: string; code?: string }

// ─── Deterministic Scoring Types ─────────────────────────────────

/**
 * Canonical provenance taxonomy for all scores and metrics.
 * See docs/SCORING_PROVENANCE_TAXONOMY.md for definitions.
 */
export type ScoreProvenance =
  | 'declared'        // From protocol text
  | 'calculated'      // Deterministic formulas from chemical databases
  | 'benchmark'       // Industry-average estimates (ACS GCI benchmarks)
  | 'model-inferred'  // AI assessment (requires expert review)
  | 'unavailable'     // Missing data, cannot score

export interface PrincipleScore {
  principle_number: number
  principle_name: string
  score: number          // 0-10, or -1 if unavailable/not applicable
  max_score: number
  normalized: number     // 0-1, or -1
  details: Record<string, unknown>
  chemicals_flagged: string[]
  data_sources: string[]
  confidence: ScoreProvenance
  compatibility_warnings?: string[]
  /** Legacy records without this field are applicable. Not evidence provenance. */
  applicability?: 'applicable' | 'not_applicable'
}

export interface DeterministicScores {
  scores: PrincipleScore[]
  total_score: number
  max_possible: number
  grade: string
  coverage?: { assessed: number; total: number; unavailable: number; not_applicable?: number; partial: boolean }
  smiles_extraction: Record<string, unknown>
  yield_extraction: Record<string, unknown>
}

export interface QuantityContext {
  kind: 'range' | 'fill_to' | 'stock' | 'repeated'
  raw: string
  min_value?: number
  max_value?: number
  unit?: string
  repetition?: number
  value?: number
}

export interface EnrichedChemical extends ParsedChemical {
  quantity_context?: QuantityContext
  cas?: string | null
  solute_name?: string
  concentration?: string
  substance_ids?: number[]
  /** Supplier screening context only, not scored. */
  material_evidence?: string[]
  occurrenceId?: string
  stepNumber?: number
  reference_status?: string
  molecular_weight?: number
  density_g_per_ml?: number
  smiles?: string
  molecular_formula?: string
  ghs_hazards?: { code: string; description: string; source: string }[]
  green_alternatives?: { chemical: string; source: string; content: string }[]
  citations?: Citation[]
  data_source?: string
}

export interface ChemistryDataStatus {
  pending: boolean
  // False when the chemistry service was unreachable or /score failed, so no
  // reference-grounded deterministic scores were produced and the analysis is
  // LLM-assisted only. The UI must not imply reference data was available.
  deterministicScoringAvailable: boolean
  unresolvedChemicals: string[]
  indefiniteChemicals?: string[]
  /**
   * Why each material could not be scored, with its step and role. Absent on
   * analyses saved before this field existed; those fall back to the name lists.
   */
  unresolvedDetails?: UnresolvedMaterialDetail[]
  message: string
}

export type UnresolvedMaterialReason =
  | 'solution'          // known solute; formulation properties not established
  | 'substance'         // validated material identity, not a single compound
  | 'candidate'         // unconfirmed material identity
  | 'not_recognized'    // reference lookup found no chemical with this name
  | 'reference_missing' // lookup finished but no usable reference record was returned
  | 'provider_error'    // lookup failed or is queued for retry; usually temporary
  | 'indefinite'        // mixture or undefined composition; cannot be one chemical

export interface UnresolvedMaterialDetail {
  cas?: string | null
  solute_name?: string
  concentration?: string
  substance_ids?: number[]
  material_evidence?: string[]
  name: string
  reason: UnresolvedMaterialReason
  stepNumber?: number
  role?: string
}

// ─── v0.6: Waste Analysis & Citability Types ─────────────────────

export interface AnalysisMetadata {
  generatedAt: string
  gcaiVersion: string
  methodologyVersion: string
}

export interface WasteSummary {
  wasteImpactScore: number    // 0-10; -1 when unavailable
  grade: string               // A-F or INCOMPLETE
  primaryDriver: string       // one-sentence explanation
  bestNextAction?: string
  confidence: ScoreProvenance
}

export interface HazardBucket {
  category: string            // toxic, cmr, flammable, corrosive, environmental
  totalKg: number | null
  chemicalsCount: number
  chemicals: string[]
  massCoverage?: 'complete' | 'partial' | 'unavailable'
}

export interface WasteAnalysis {
  summary: WasteSummary
  availability?: {
    actualWasteMass: 'available' | 'unavailable'
    liquidDisposition: 'available' | 'unavailable'
    wasteImpactScoreSentinel: -1
    nullKgMeansUnavailable: true
    missingInputs: { chemical: string; input: string; reason: string }[]
    reason: string
    massCoverage: 'complete' | 'partial' | 'unavailable'
    hazardCoverage: 'complete' | 'partial' | 'unavailable'
  }
  observedInputInventory?: {
    knownInputMassKg: number
    knownMassChemicalCount: number
    chemicalsWithUnknownMassCount: number
    massCoverage: 'complete' | 'partial' | 'unavailable'
  }
  directWaste: {
    totalWasteKg: number | null
    solventWasteKg: number | null
    nonSolventWasteKg: number | null
  }
  hazardSegments: HazardBucket[]
  liquidBurden: {
    totalLiquidHandledKg: number | null
    totalLiquidDiscardedKg: number | null
  }
  processBurden: {
    transferCount: number
    vesselCount: number
    purificationCount: number
    washStepCount: number
    workflowComplexity: number
  }
  upstream: {
    lcaAvailable: boolean
    notes: string
  }
  evidenceSources: string[]
  regulatoryContext?: RegulatoryContext
}

// US RCRA regulatory-context evidence layer. Compliance context, NOT a scoring
// input and not legal advice. See services/chemistry/scoring/rcra.py.
export interface RcraSignal {
  code: string                 // e.g. "U044", "D022", "D001"
  type:
    | 'listed_acute'
    | 'listed_toxic'
    | 'characteristic_toxicity'
    | 'characteristic_ignitability'
    | 'characteristic_corrosivity'
    | 'characteristic_reactivity'
  label: string
  basis: string
  regulatoryLevel?: string | null   // TCLP level, e.g. "6.0 mg/L"
}

export interface RegulatoryChemical {
  chemical: string
  cas?: string | null
  signals: RcraSignal[]
}

export interface RegulatoryContext {
  framework: string
  disclaimer: string
  coverageComplete: boolean
  chemicalsScreened: number
  chemicalsWithSignals: number
  distinctCodes: string[]
  chemicals: RegulatoryChemical[]
}

export interface SdsReference {
  supplier: string           // e.g. "Sigma-Aldrich", "TCI"
  productNumber?: string
  url?: string
  retrievedAt?: string
}

export interface SdsNote {
  section: string            // e.g. "Handling", "Disposal", "First Aid"
  content: string
  source: string
}

export interface RecommendationCitationMetadata {
  gcaiVersion: string
  analysisId?: string
  generatedAt: string
}

export interface CumulativeImpact {
  totalAnalyses: number
  co2eSavedKg: number
  hazardousWasteEliminatedKg: number
  carcinogensEliminated: string[]
  waterSavedL: number
  energySavedKwh: number
}

export type EvidenceSignalGroup = 'comparison' | 'process' | 'outcome' | 'hazard'

export interface LiteratureEvidenceMatch {
  id: string
  sourceDocumentId: string
  doi?: string
  title: string
  pageStart: number
  pageEnd: number
  quote: string
  evidenceType?: string
  applicability?: string
  limitations?: string
  candidateStatus: string
  similarity: number
}

/** A bounded proposed procedure change, evaluated before recommendation wording. */
export type InterventionKind = 'substitution' | 'condition-reduction' | 'operation-reduction'

/** Hermes solvent-slice dispositions (Trevor acceptance 2026-09-17). */
export type RecommendationDisposition =
  | 'supported_applicable'
  | 'supported_with_constraints'
  | 'analogous_only'
  | 'contradicted_or_inapplicable'
  | 'insufficient_evidence'

export interface AcsGciprSolventFacts {
  catalogId: string
  catalogName: string
  cas: string | null
  smiles: string | null
  matchedOn: 'cas' | 'smiles' | 'name'
  safety: number | null
  health: number | null
  environment: number | null
  defaultRanking: string | null
  adjustedRanking: string | null
  ichClass: string | null
  /** Raw ICH Limit cell. Blank cells are null; the field is in ppm in the source tool. */
  ichLimitPpm: string | null
  avoidance: 'Y' | 'N' | null
  /** Y flags for what the solvent is, not which reaction functional groups it tolerates. */
  solventClasses: string[]
  caveats: { label: string; text: string }[]
}

export interface AcsGciprCitationLayer {
  source: 'solvent_catalog' | 'reagent_guide'
  /** Always false. Neither ACS catalog can revise a protocol. */
  revisesProcedure: false
  functionalGroupMeaning?: 'solvent_identity_not_reaction_compatibility'
  solvent?: AcsGciprSolventFacts
  reagentGuide?: {
    family: 'suzuki' | 'buchwald-hartwig' | 'snar'
    guideUrl: string
    title: string
    claim: string
    dois: string[]
  }
}

export interface RecommendationEvidenceAssessment {
  /** Durable decision outcome for this occurrence-bounded intervention. */
  disposition: RecommendationDisposition
  directness: 'direct' | 'indirect' | 'none'
  supportingReferenceCount: number
  applicability: 'strong' | 'partial' | 'weak' | 'none'
  /**
   * Fail-closed application gate: true only for supported_applicable.
   * CHEM21, ACS GCIPR catalogs, and PubChem hazard guidance alone never set this.
   */
  eligibleForApplication: boolean
  eligibilityReason: string
  /** Procedure constraints that must be validated in the lab when disposition requires it. */
  constraints?: string[]
  limitingFactors?: string[]
}

export interface EvidenceBackedCandidate {
  id: string
  kind: InterventionKind
  target: {
    stepNumber: number
    occurrenceId: string
    sourceChemical?: string
    role?: string
  }
  proposedAlternative?: string
  anchor: 'chem21' | 'literature'
  evidence: LiteratureEvidenceMatch[]
  evidenceAssessment: RecommendationEvidenceAssessment
}
