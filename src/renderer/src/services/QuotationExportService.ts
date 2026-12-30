import { vesselNumber } from '../../../shared/vesselNumbers'
import { policyCoverId } from '../../../shared/policyCover'
import { quotedAddress } from '../../../shared/assuredAddress'
import { formatAddressLines, formatEntityAddress } from '../utils/addressText'
import { saveFile } from '../utils/saveFile'
import { latestIdResolver } from '../utils/settingsItems'
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ShadingType,
  BorderStyle,
  AlignmentType,
  VerticalAlign,
  ImageRun,
  PageOrientation,
  TableLayoutType,
  LevelFormat,
  Header,
  Footer,
  PageNumber,
  type ITableCellBorders
} from 'docx'

// A4 page geometry in DXA (twentieths of a point / twips)
const PAGE_W_DXA = 11906 // A4 width
const PAGE_H_DXA = 16838 // A4 height
const MARGIN_LR_DXA = 850 // ~1.5 cm left/right margins (print-friendly)
const MARGIN_TOP_DXA = 900 // ~1.6 cm top margin
const MARGIN_BOT_DXA = 850 // ~1.5 cm bottom margin
const HEADER_DXA = 450 // header distance from page edge
const FOOTER_DXA = 450 // footer distance from page edge
const CONTENT_W = PAGE_W_DXA - 2 * MARGIN_LR_DXA // ~10206 DXA usable width
const TITLE_W = Math.round(CONTENT_W * 0.2)
const BODY_W = CONTENT_W - TITLE_W

// A section row that remembers its title/content so a targeted discount can rebuild it
type RowWithSource = TableRow & {
  __title?: string
  __content?: (Paragraph | Table)[]
  /** Where merged discount wording goes in __content (default: the end) */
  __insertAt?: number
}

// Additional hull condition, or a custom one merged in as a synthetic row
type HullAddlRow = QuotationHullAdditionalCondition & {
  __isCustom?: boolean
  __customTitle?: string
}
import {
  Quotation,
  Vessel,
  QuotationAssured,
  EntityAddress,
  VesselAssured,
  QuotationSubLimit,
  QuotationDeductible,
  QuotationTextDeductible,
  QuotationExcludedCountry,
  QuotationInstalment,
  QuotationNote,
  PIClause,
  PIWarranty,
  PIExclusion,
  PIAdditionalClause,
  PISectionTexts,
  PISanctionsVersion,
  QuotationVessel,
  QuotationCustomWarranty,
  QuotationCustomExclusion,
  QuotationCustomSection,
  QuotationSubjectivity,
  HullClause,
  HullClauseCondition,
  HullAdditionalCondition,
  QuotationAgreedValueItem,
  QuotationAgreedValueOption,
  QuotationHullCondition,
  QuotationHullAdditionalCondition,
  QuotationHullAlternative,
  QuotationPIAlternative,
  WarCondition,
  QuotationWarCondition,
  WarSettings,
  Fleet,
  QuotationCargoClause,
  QuotationCargoCustomClause,
  QuotationAssuredGroup,
  QuotationDiscount
} from '../../../shared/types'
import {
  DEFAULT_SECTION_TEXTS,
  getDefaultSectionOrder,
  addMissingSections
} from '../components/quotationSettingsConstants'
import { parseHtmlToParagraphs, htmlToPlainText } from '../utils/htmlToDocx'
import { stripHtml } from '../utils/htmlToPdfText'
import { DEFAULT_UPCC_TITLE } from '../utils/surveyWarrantyText'
import { warSectionTexts } from '../utils/warTexts'
import { formatDateLong } from '../utils/dateUtils'
import { isPiLike, textsForType } from '../../../shared/quotationTypes'
import { fillTextDeductibles } from '../../../shared/deductibleValues'
import { careOfName } from '../../../shared/careOf'
import {
  hullClausesPerVesselOnly,
  quotationIvPayable,
  round2,
  upccPercentFor,
  upccPercentText,
  ncbPercentFor,
  ncbPercentText,
  warSection2
} from '../../../shared/premium'

/**
 * "(previously X)" shows only when there is a previous amount and it differs from the current one
 * (compared to the cent: amounts can arrive as strings or with float noise)
 */
function showsPrevious(
  prev: number | string | null | undefined,
  current: number | string | null | undefined
): prev is number {
  if (prev == null || prev === '') return false
  const cents = (v: number | string | null | undefined): number =>
    Math.round((Number(v) || 0) * 100)
  return cents(prev) !== cents(current)
}

// ==================== Export Snapshot ====================

interface ExportSnapshot {
  sectionTexts: PISectionTexts
  allClauses: PIClause[]
  allWarranties: PIWarranty[]
  allExclusions: PIExclusion[]
  allAdditionalClauses: PIAdditionalClause[]
  sanctionsVersions: PISanctionsVersion[]
  clauseOverrides: Record<string, string>
  logoPath: string | null
  allHullConditions: HullClauseCondition[]
  allHullAdditionalConditions: HullAdditionalCondition[]
  hullClauses: HullClause[]
  allWarConditions: WarCondition[]
  warSettings: WarSettings | null
}

// ==================== Data Gathering ====================

export interface QuotationData {
  quotation: Quotation
  quotationVessels: QuotationVessel[]
  allVessels: Vessel[]
  flagStates: { id: string; name: string; iso3Code?: string }[]
  assureds: QuotationAssured[]
  /** "Print addresses" on: assured id → its address (several lines), and the broker's */
  assuredAddresses: Record<string, string>
  brokerAddress: string
  assuredGroups: QuotationAssuredGroup[]
  subLimits: QuotationSubLimit[]
  selectedClauseIds: string[]
  clauseVesselScopes: Record<string, string[] | null>
  clauseAltIds: Record<string, (string | null)[]>
  allClauses: PIClause[]
  additionalClauses: {
    id: string
    piAdditionalClauseId?: string
    customText?: string
    order: number
    vesselScope?: string[] | null
    alternativeId?: string | null
  }[]
  allAdditionalClauses: PIAdditionalClause[]
  selectedWarrantyIds: string[]
  warrantyVesselScopes: Record<string, string[] | null>
  warrantyAltIds: Record<string, string | null>
  allWarranties: PIWarranty[]
  customWarranties: QuotationCustomWarranty[]
  deductibles: QuotationDeductible[]
  textDeductibles: QuotationTextDeductible[]
  selectedExclusions: {
    id: string
    piExclusionId?: string
    customText?: string
    vesselScope?: string[] | null
    alternativeId?: string | null
  }[]
  allExclusions: PIExclusion[]
  customExclusions: QuotationCustomExclusion[]
  piAlternatives: QuotationPIAlternative[]
  customSections: QuotationCustomSection[]
  excludedCountries: QuotationExcludedCountry[]
  subjectivities: QuotationSubjectivity[]
  instalments: QuotationInstalment[]
  information: { id: string; text: string; order: number }[]
  notes: QuotationNote[]
  sectionTexts: PISectionTexts
  sanctionsVersions: PISanctionsVersion[]
  clauseOverrides: Record<string, string>
  logoPath: string | null
  vesselIacsMap: Record<string, boolean> // quotation vessel ID → is IACS classed
  // Hull-specific data
  hullAgreedValueItems: QuotationAgreedValueItem[]
  agreedValueOptions: QuotationAgreedValueOption[]
  hullClauses: HullClause[]
  hullConditions: QuotationHullCondition[]
  allHullConditions: HullClauseCondition[]
  hullAdditionalConditions: QuotationHullAdditionalCondition[]
  allHullAdditionalConditions: HullAdditionalCondition[]
  hullAlternatives: QuotationHullAlternative[]
  hullAltVesselPremiums: {
    alternativeId: string
    quotationVesselId: string
    premiumAmount: number | null
  }[]
  /** Fleet P&I / FD&D: premium of each vessel under each alternative */
  piAltVesselPremiums: {
    alternativeId: string
    quotationVesselId: string
    premiumAmount: number | null
  }[]
  discounts: QuotationDiscount[]
  hullCustomConditions: {
    id: string
    text: string
    title?: string
    order: number
    vesselScope?: string[] | null
    alternativeId?: string | null
  }[]
  // Survey warranties
  surveyWarranties: {
    id: string
    text: string
    order: number
    vesselScope?: string[] | null
    alternativeId?: string | null
  }[]
  subjectivityDays: number
  // War-specific data
  warConditions: QuotationWarCondition[]
  allWarConditions: WarCondition[]
  warSettings: WarSettings | null
  fleets: Fleet[]
  // Cargo-specific data
  cargoInstituteClauses: { id: string; name: string; code?: string; description?: string }[]
  cargoConditionClauses: QuotationCargoClause[]
  cargoSpecialClauses: QuotationCargoClause[]
  cargoLawClauses: QuotationCargoClause[]
  cargoConditionCustom: QuotationCargoCustomClause[]
  cargoSpecialCustom: QuotationCargoCustomClause[]
  cargoLawCustom: QuotationCargoCustomClause[]
  // LOL alternatives
  lolOptions: {
    id: string
    label: string | null
    amount: number
    currency: string
    premiumAmount: number | null
    order: number
  }[]
  // Resolved classification names per vessel ID (from junction table)
  vesselClassificationNames: Record<string, string>
  /** Class societies, to print a typed class (name or abbreviation) as its abbreviation */
  classSocieties?: { name: string; abbreviation?: string }[]
  // Per-vessel trading intro overrides
  tradingIntros: { id: string; text: string; vesselScope: string[] | null; order: number }[]
}

/** Everything the quotation prints. `keepSnapshot: false` = only read, nothing is frozen */
export async function gatherData(
  quotation: Quotation,
  { keepSnapshot = true }: { keepSnapshot?: boolean } = {}
): Promise<QuotationData> {
  // Reload quotation from DB to ensure all fields (especially quotationDate) are fresh
  const freshQ = await window.api.getQuotation(quotation.id)
  if (freshQ && !('error' in freshQ && freshQ.error)) {
    quotation = { ...quotation, ...freshQ }
  }

  const [
    quotationVessels,
    allVessels,
    assureds,
    subLimits,
    clauseRows,
    allClauses,
    additionalClauses,
    allAdditionalClauses,
    warrantyRows,
    allWarranties,
    customWarranties,
    deductibles,
    textDeductibles,
    selectedExclusions,
    allExclusions,
    customExclusions,
    customSections,
    excludedCountries,
    subjectivities,
    instalments,
    information,
    notes,
    sectionTexts,
    sanctionsVersions,
    clauseOverridesArr,
    logoPath,
    hullAgreedValueItems,
    hullClausesRaw,
    hullConditionsRaw,
    allHullConditionsRaw,
    hullAdditionalConditionsRaw,
    allHullAdditionalConditionsRaw,
    hullAlternativesRaw,
    hullCustomConditionsRaw,
    warConditionsRaw,
    allWarConditionsRaw,
    warSettingsRaw,
    flagStatesRaw,
    surveyWarrantiesRaw,
    fleetsRaw,
    assuredGroupsRaw,
    tradingIntrosRaw,
    assuredRolesRaw
  ] = await Promise.all([
    window.api.getQuotationVessels(quotation.id),
    window.api.getVessels(),
    window.api.getQuotationAssureds(quotation.id),
    window.api.getQuotationSubLimits(quotation.id),
    window.api.getQuotationClauses(quotation.id),
    window.api.piGetClauses(),
    window.api.getQuotationAdditionalClauses(quotation.id),
    window.api.piGetAdditionalClauses(),
    window.api.getQuotationWarranties(quotation.id),
    window.api.piGetWarranties(),
    window.api.getQuotationCustomWarranties(quotation.id),
    window.api.getQuotationDeductibles(quotation.id),
    window.api.getQuotationTextDeductibles(quotation.id),
    window.api.getQuotationExclusions(quotation.id),
    window.api.piGetExclusions(),
    window.api.getQuotationCustomExclusions(quotation.id),
    window.api.getQuotationCustomSections(quotation.id),
    window.api.getQuotationExcludedCountries(quotation.id),
    window.api.getQuotationSubjectivities(quotation.id),
    window.api.getQuotationInstalments(quotation.id),
    window.api.getQuotationInformation(quotation.id),
    window.api.getQuotationNotes(quotation.id),
    window.api.piGetSectionTexts(),
    window.api.piGetSanctionsVersions(),
    window.api.getQuotationClauseOverrides(quotation.id),
    window.api.piGetQuotationLogoPath(),
    // Hull-specific data
    window.api.hullGetQuotationAgreedValueItems(quotation.id),
    window.api.hullGetClauses(),
    window.api.hullGetQuotationHullConditions(quotation.id),
    window.api.hullGetClauseConditions(),
    window.api.hullGetQuotationHullAdditionalConditions(quotation.id),
    window.api.hullGetAdditionalConditions(),
    window.api.hullGetQuotationAlternatives(quotation.id),
    window.api.hullGetQuotationCustomConditions(quotation.id),
    // War-specific data
    window.api.warGetQuotationWarConditions(quotation.id),
    window.api.warGetConditions(),
    window.api.warGetSettings(),
    window.api.getFlagStates(),
    window.api.quotationSurveyWarrantyGetAll(quotation.id),
    window.api.getFleets(),
    window.api.getQuotationAssuredGroups(quotation.id),
    window.api.tradingGetIntros(quotation.id),
    window.api.getAssuredRoles()
  ])

  // Sort assureds by the configured role order (Registered Owners → Managers → …) so every
  // downstream render path (group + legacy, PDF + DOCX) emits them in role order within each vessel.
  const assuredRoleOrder = new Map(
    (Array.isArray(assuredRolesRaw) ? assuredRolesRaw : []).map((r, idx: number) => [
      r.name?.toLowerCase(),
      r.order ?? idx
    ])
  )
  const assuredsSorted = [...(Array.isArray(assureds) ? assureds : [])].sort(
    (a, b) =>
      (assuredRoleOrder.get(a.role?.toLowerCase()) ?? 999) -
      (assuredRoleOrder.get(b.role?.toLowerCase()) ?? 999)
  )

  // "Print addresses": each assured's address on that vessel (vessel assured link), else the
  // entity's first address; the broker's first address. Live data, like the assureds.
  const assuredAddresses: Record<string, string> = {}
  let brokerAddress = ''
  if (quotation.showAddresses) {
    try {
      const allAddrs = await window.api.getEntityAddresses()
      const addrs = Array.isArray(allAddrs) ? allAddrs : []
      const firstOf = (entityId: string): EntityAddress | undefined =>
        addrs.find((x) => x.entityId === entityId)
      const qvs = Array.isArray(quotationVessels) ? quotationVessels : []
      const vesselAssureds = new Map<string, VesselAssured[]>()
      for (const qv of qvs) {
        if (!qv.vesselId || vesselAssureds.has(qv.vesselId)) continue
        const va = await window.api.getVesselAssureds(qv.vesselId)
        vesselAssureds.set(qv.vesselId, Array.isArray(va) ? va : [])
      }
      for (const a of assuredsSorted) {
        if (!a.entityId) {
          // A typed name: the address typed with it on the quotation
          const typed = formatAddressLines(a.addressText || '')
          if (typed) assuredAddresses[a.id] = typed
          continue
        }
        const qv =
          qvs.find((v) => v.vesselLabel === a.vesselLabel) || (qvs.length === 1 ? qvs[0] : null)
        const links = (qv?.vesselId && vesselAssureds.get(qv.vesselId)) || []
        const text = formatEntityAddress(quotedAddress(a, links, addrs))
        if (text) assuredAddresses[a.id] = text
      }
      if (quotation.customerEntityId)
        brokerAddress = formatEntityAddress(firstOf(quotation.customerEntityId))
    } catch {
      /* addresses are optional: export without them */
    }
  }

  // Extract IDs and vessel scope / alternative maps from new object return format
  const safeClauseRows = Array.isArray(clauseRows) ? clauseRows : []
  const selectedClauseIds = safeClauseRows.map((r) => r.piClauseId)
  const clauseVesselScopes: Record<string, string[] | null> = {}
  const clauseAltIds: Record<string, (string | null)[]> = {}
  for (const r of safeClauseRows) {
    if (r.vesselScope) clauseVesselScopes[r.piClauseId] = r.vesselScope
    if (!clauseAltIds[r.piClauseId]) clauseAltIds[r.piClauseId] = []
    clauseAltIds[r.piClauseId].push(r.alternativeId || null)
  }

  const safeWarrantyRows = Array.isArray(warrantyRows) ? warrantyRows : []
  // Deduplicate warranty IDs preserving order (same warranty may appear for multiple alternatives)
  const selectedWarrantyIds: string[] = []
  const seenWarIds = new Set<string>()
  for (const r of safeWarrantyRows) {
    if (!seenWarIds.has(r.piWarrantyId)) {
      seenWarIds.add(r.piWarrantyId)
      selectedWarrantyIds.push(r.piWarrantyId)
    }
  }
  const warrantyVesselScopes: Record<string, string[] | null> = {}
  const warrantyAltIds: Record<string, string | null> = {}
  for (const r of safeWarrantyRows) {
    if (r.vesselScope) warrantyVesselScopes[r.piWarrantyId] = r.vesselScope
    warrantyAltIds[r.piWarrantyId] = r.alternativeId || null
  }

  // Fetch PI alternatives
  const piAlternativesRaw = isPiLike(quotation.quotationTypeCode)
    ? await window.api.piGetQuotationAlternatives(quotation.id)
    : []

  // Fetch LOL options
  const lolOptionsRaw = isPiLike(quotation.quotationTypeCode)
    ? await window.api.lolGetOptions(quotation.id).catch(() => [])
    : []

  // Fetch agreed value options
  const agreedValueOptionsRaw = await window.api.hullGetAgreedValueOptions(quotation.id)
  const hullAltVesselPremiumsRaw = await window.api.hullGetAltVesselPremiums(quotation.id)
  const piAltVesselPremiumsRaw = isPiLike(quotation.quotationTypeCode)
    ? await window.api.piGetAltVesselPremiums(quotation.id).catch(() => [])
    : []
  const discountsRaw = await window.api.quotationDiscountGetByQuotation(quotation.id)

  // Fetch cargo-specific data
  const isCargo = quotation.quotationTypeCode === 'C'
  const cargoInstituteClauses = isCargo ? await window.api.cargoGetInstituteClauses() : []
  const cargoConditionClauses = isCargo
    ? await window.api.cargoGetQuotationClauses(quotation.id, 'conditions')
    : []
  const cargoSpecialClauses = isCargo
    ? await window.api.cargoGetQuotationClauses(quotation.id, 'special')
    : []
  const cargoLawClauses = isCargo
    ? await window.api.cargoGetQuotationClauses(quotation.id, 'law')
    : []
  const cargoConditionCustom = isCargo
    ? await window.api.cargoGetQuotationCustomClauses(quotation.id, 'conditions')
    : []
  const cargoSpecialCustom = isCargo
    ? await window.api.cargoGetQuotationCustomClauses(quotation.id, 'special')
    : []
  const cargoLawCustom = isCargo
    ? await window.api.cargoGetQuotationCustomClauses(quotation.id, 'law')
    : []

  // Check for existing export snapshot
  let snapshot: ExportSnapshot | null = null
  if (quotation.exportSnapshot) {
    try {
      snapshot = JSON.parse(quotation.exportSnapshot)
    } catch {
      /* ignore */
    }
  }

  // Three-layer merge: defaults -> global settings -> per-quotation overrides
  const mergedTexts: PISectionTexts = snapshot
    ? snapshot.sectionTexts
    : {
        // FD&D quotations use the FD&D wording of the texts that have one
        ...textsForType(
          { ...DEFAULT_SECTION_TEXTS, ...(sectionTexts || {}) },
          quotation.quotationTypeCode
        ),
        ...(quotation.sectionTextsOverride || {})
      }
  if (mergedTexts.warrantiesAdditionalText)
    console.log(
      '[Export] warrantiesAdditionalText:',
      mergedTexts.warrantiesAdditionalText.substring(0, 100)
    )

  // Build clause overrides map: clauseId -> description override
  const clauseOverrides: Record<string, string> = snapshot
    ? snapshot.clauseOverrides
    : clauseOverridesArr &&
        typeof clauseOverridesArr === 'object' &&
        !Array.isArray(clauseOverridesArr)
      ? (clauseOverridesArr as Record<string, string>)
      : {}

  // Resolve settings data from snapshot or live
  const resolvedAllClauses = snapshot ? snapshot.allClauses : allClauses
  const resolvedAllWarranties = snapshot ? snapshot.allWarranties : allWarranties
  const resolvedAllExclusions = snapshot ? snapshot.allExclusions : allExclusions
  const resolvedAllAdditionalClauses = snapshot
    ? snapshot.allAdditionalClauses
    : allAdditionalClauses
  const resolvedSanctionsVersions = snapshot ? snapshot.sanctionsVersions : sanctionsVersions
  const resolvedLogoPath = snapshot ? snapshot.logoPath : logoPath || null
  const resolvedHullClauses = snapshot
    ? snapshot.hullClauses
    : Array.isArray(hullClausesRaw)
      ? hullClausesRaw
      : []
  const resolvedAllHullConditions = snapshot
    ? snapshot.allHullConditions
    : Array.isArray(allHullConditionsRaw)
      ? allHullConditionsRaw
      : []
  const resolvedAllHullAdditionalConditions = snapshot
    ? snapshot.allHullAdditionalConditions
    : Array.isArray(allHullAdditionalConditionsRaw)
      ? allHullAdditionalConditionsRaw
      : []
  const resolvedAllWarConditions = snapshot
    ? snapshot.allWarConditions
    : Array.isArray(allWarConditionsRaw)
      ? allWarConditionsRaw
      : []
  const resolvedWarSettings = snapshot
    ? snapshot.warSettings
    : warSettingsRaw && !('error' in warSettingsRaw && warSettingsRaw.error)
      ? warSettingsRaw
      : null

  // Determine IACS status and resolve classification names per quotation vessel
  const vesselIacsMap: Record<string, boolean> = {}
  const vesselClassificationNames: Record<string, string> = {}
  const safeQVessels = Array.isArray(quotationVessels) ? quotationVessels : []
  const classSocieties = await window.api.getClassificationSocieties()
  const safeCS = Array.isArray(classSocieties) ? classSocieties : []
  const iacsIds = new Set(safeCS.filter((cs) => cs.isIacs).map((cs) => cs.id))
  // Build a set of IACS names/abbreviations for fallback text matching
  const iacsNames = new Set(
    safeCS
      .filter((cs) => cs.isIacs)
      .flatMap((cs) => [cs.name?.toLowerCase(), cs.abbreviation?.toLowerCase()].filter(Boolean))
  )
  // Build a map of classification society ID -> name for resolving UUIDs
  const csNameMap: Record<string, string> = {}
  for (const cs of safeCS) {
    if (cs.id && cs.name) csNameMap[cs.id] = cs.name
  }
  for (const qv of safeQVessels) {
    if (qv.vesselId) {
      try {
        const vcs = await window.api.getVesselClassifications(qv.vesselId)
        const safeVcs = Array.isArray(vcs) ? vcs : []
        const hasIacs = safeVcs.some((vc) => iacsIds.has(vc.classificationSocietyId))
        if (hasIacs) {
          vesselIacsMap[qv.id] = true
        }
        // Resolve classification names from junction table — IACS first
        const sortedVcs = [...safeVcs].sort(
          (a, b) =>
            (iacsIds.has(b.classificationSocietyId) ? 1 : 0) -
            (iacsIds.has(a.classificationSocietyId) ? 1 : 0)
        )
        const classNames = sortedVcs
          .map((vc) => vc.abbreviation || vc.classificationSocietyName)
          .filter(Boolean)
        if (classNames.length > 0) {
          vesselClassificationNames[qv.vesselId] = classNames.join(', ')
          continue // Junction table is authoritative — don't fall through to stale text field
        }
      } catch {
        /* fall back to the vessel's text classification below */
      }
    }
    // Fallback: check the text classification field on the quotation vessel
    const classText = (qv.classification || '').toLowerCase().trim()
    vesselIacsMap[qv.id] = classText ? iacsNames.has(classText) : false
  }

  // Save snapshot on first export (if not already saved)
  if (keepSnapshot && !quotation.exportSnapshot) {
    const newSnapshot: ExportSnapshot = {
      sectionTexts: mergedTexts,
      allClauses: resolvedAllClauses,
      allWarranties: resolvedAllWarranties,
      allExclusions: resolvedAllExclusions,
      allAdditionalClauses: resolvedAllAdditionalClauses,
      sanctionsVersions: resolvedSanctionsVersions,
      clauseOverrides,
      logoPath: resolvedLogoPath,
      allHullConditions: resolvedAllHullConditions,
      allHullAdditionalConditions: resolvedAllHullAdditionalConditions,
      hullClauses: resolvedHullClauses,
      allWarConditions: resolvedAllWarConditions,
      warSettings: resolvedWarSettings
    }
    try {
      await window.api.saveExportSnapshot(quotation.id, JSON.stringify(newSnapshot))
    } catch {
      /* non-critical */
    }
  }

  return {
    quotation,
    quotationVessels,
    allVessels,
    flagStates: Array.isArray(flagStatesRaw) ? flagStatesRaw : [],
    assureds: assuredsSorted,
    assuredAddresses,
    brokerAddress,
    assuredGroups: Array.isArray(assuredGroupsRaw)
      ? (assuredGroupsRaw as QuotationAssuredGroup[]).sort((a, b) => a.order - b.order)
      : [],
    subLimits,
    selectedClauseIds,
    clauseVesselScopes,
    clauseAltIds,
    allClauses: resolvedAllClauses,
    additionalClauses,
    allAdditionalClauses: resolvedAllAdditionalClauses,
    selectedWarrantyIds,
    warrantyVesselScopes,
    warrantyAltIds,
    allWarranties: resolvedAllWarranties,
    piAlternatives: Array.isArray(piAlternativesRaw) ? piAlternativesRaw : [],
    lolOptions: Array.isArray(lolOptionsRaw) ? lolOptionsRaw : [],
    customWarranties,
    deductibles,
    // Values ({percent}, {minimum}...) filled into the wording
    textDeductibles: fillTextDeductibles(textDeductibles, quotation.premiumCurrency),
    selectedExclusions,
    allExclusions: resolvedAllExclusions,
    customExclusions,
    customSections: Array.isArray(customSections) ? customSections : [],
    excludedCountries,
    subjectivities,
    instalments,
    information,
    notes,
    sectionTexts: mergedTexts,
    sanctionsVersions: resolvedSanctionsVersions,
    clauseOverrides,
    logoPath: resolvedLogoPath,
    vesselIacsMap,
    vesselClassificationNames,
    classSocieties: safeCS,
    hullAgreedValueItems: Array.isArray(hullAgreedValueItems) ? hullAgreedValueItems : [],
    agreedValueOptions: Array.isArray(agreedValueOptionsRaw) ? agreedValueOptionsRaw : [],
    hullClauses: resolvedHullClauses,
    hullConditions: Array.isArray(hullConditionsRaw) ? hullConditionsRaw : [],
    allHullConditions: resolvedAllHullConditions,
    hullAdditionalConditions: Array.isArray(hullAdditionalConditionsRaw)
      ? hullAdditionalConditionsRaw
      : [],
    allHullAdditionalConditions: resolvedAllHullAdditionalConditions,
    hullAlternatives: Array.isArray(hullAlternativesRaw) ? hullAlternativesRaw : [],
    hullAltVesselPremiums: Array.isArray(hullAltVesselPremiumsRaw) ? hullAltVesselPremiumsRaw : [],
    piAltVesselPremiums: Array.isArray(piAltVesselPremiumsRaw) ? piAltVesselPremiumsRaw : [],
    discounts: Array.isArray(discountsRaw) ? discountsRaw : [],
    hullCustomConditions: Array.isArray(hullCustomConditionsRaw) ? hullCustomConditionsRaw : [],
    surveyWarranties: (Array.isArray(surveyWarrantiesRaw) ? surveyWarrantiesRaw : [])
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((sw) => {
        let resolved = (sw.text || '')
          .replace(/\{deadline\}/g, sw.deadlineValue || '{deadline}')
          .replace(/\{event\}/g, sw.eventValue || '{event}')
          .replace(/\{surveyor\}/g, sw.surveyorValue || '{surveyor}')
          .replace(/\{dateofsurvey\}/g, sw.dateOfSurveyValue || '{dateofsurvey}')
        // Handle {days}: when 0, replace "within 0 days of inception" → "prior inception"
        if (sw.daysValue != null) {
          const days = String(sw.daysValue)
          resolved = resolved.replace(/\{days\}/g, days)
          if (days === '0') {
            resolved = resolved.replace(/within 0 days of inception/gi, 'prior inception')
          }
        }
        return { ...sw, text: resolved }
      }),
    warConditions: Array.isArray(warConditionsRaw) ? warConditionsRaw : [],
    allWarConditions: resolvedAllWarConditions,
    warSettings: resolvedWarSettings,
    fleets: Array.isArray(fleetsRaw) ? fleetsRaw : [],
    cargoInstituteClauses: Array.isArray(cargoInstituteClauses) ? cargoInstituteClauses : [],
    cargoConditionClauses: Array.isArray(cargoConditionClauses) ? cargoConditionClauses : [],
    cargoSpecialClauses: Array.isArray(cargoSpecialClauses) ? cargoSpecialClauses : [],
    cargoLawClauses: Array.isArray(cargoLawClauses) ? cargoLawClauses : [],
    cargoConditionCustom: Array.isArray(cargoConditionCustom) ? cargoConditionCustom : [],
    cargoSpecialCustom: Array.isArray(cargoSpecialCustom) ? cargoSpecialCustom : [],
    cargoLawCustom: Array.isArray(cargoLawCustom) ? cargoLawCustom : [],
    subjectivityDays: quotation.subjectivityDays ?? 0,
    // Per-vessel trading intros are per-quotation content (like excludedCountries / subjectivities /
    // customWarranties) and are always read live — NOT frozen in the export snapshot. The snapshot only
    // freezes settings/master-list data. Gating this on `snapshot` dropped per-vessel intros on re-export
    // (the snapshot never stored them), collapsing every vessel back to the shared intro.
    tradingIntros: Array.isArray(tradingIntrosRaw) ? tradingIntrosRaw : []
  }
}

// ==================== P&I Alternative Helpers ====================

/** Check if any items are scoped to a specific alternative */
function hasAltScoping<T extends { alternativeId?: string | null }>(items: T[]): boolean {
  return items.some((i) => i.alternativeId)
}

// ==================== Helpers ====================

/**
 * Resolve vessel scope to a display suffix like " (VESSEL A, VESSEL B)".
 * Returns empty string when scope is null/undefined (all vessels) or only 1 vessel exists.
 */
export function vesselScopeSuffix(
  vesselScope: string[] | null | undefined,
  quotationVessels: QuotationVessel[]
): string {
  if (!vesselScope || vesselScope.length === 0 || quotationVessels.length < 2) return ''
  if (vesselScope.length === quotationVessels.length) return ''
  const names = vesselScope
    .map((id) => quotationVessels.find((v) => v.id === id))
    .filter(Boolean)
    .map((v) => (v!.name || v!.vesselLabel).toUpperCase())
  return names.length > 0 ? ` (${names.join(', ')})` : ''
}

function fmtPct(val: number | string): string {
  const n = typeof val === 'string' ? parseFloat(val) : val
  return n % 1 === 0 ? String(Math.round(n)) : String(n)
}

/**
 * Build a vessel label for hull conditions export.
 * - ≤3 vessels: "M/V NAME1 AND M/V NAME2"
 * - >3 vessels: "All vessels except M/V X" (unless X is in both shared and override → "All vessels")
 * - Single vessel: "M/V NAME"
 */
function buildHullVesselLabel(
  vesselIds: string[],
  allVessels: Array<{ id: string; name?: string; vesselLabel?: string }>,
  totalVesselCount: number
): string {
  const names = vesselIds
    .map((id) => {
      const v = allVessels.find((x) => x.id === id)
      return `M/V ${(v?.name || v?.vesselLabel || '').toUpperCase()}`
    })
    .filter(Boolean)

  if (names.length === totalVesselCount) return '' // All vessels — no label needed
  if (names.length <= 3) return names.join(' AND ')

  // More than 3: "All vessels except X"
  const exceptIds = allVessels.map((v) => v.id).filter((id) => !vesselIds.includes(id))
  const exceptNames = exceptIds.map((id) => {
    const v = allVessels.find((x) => x.id === id)
    return `M/V ${(v?.name || v?.vesselLabel || '').toUpperCase()}`
  })
  // If the excepted vessel is also in the shared group (in both), just say nothing
  if (exceptIds.every((id) => vesselIds.includes(id))) return ''
  if (exceptNames.length === 0) return ''
  return `All vessels except ${exceptNames.join(', ')}`
}

export function formatCurrency(amount: number | undefined, currency: string | undefined): string {
  if (amount == null || isNaN(amount)) return '-'
  const c = currency || 'USD'
  const isWhole = Number.isInteger(amount)
  return `${c} ${amount.toLocaleString('en-US', { minimumFractionDigits: isWhole ? 0 : 2, maximumFractionDigits: 2 })}`
}

function formatAmountOnly(amount: number | undefined): string {
  if (amount == null) return '-'
  const isWhole = Number.isInteger(amount)
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2
  })
}

/** Replace {currency} and {amount} placeholders in deductible description templates.
 *  Handles combined `{currency} {amount}` to avoid double-currency when {amount} includes currency. */
export function replaceDedPlaceholders(
  text: string,
  currency: string,
  amount: number | undefined | null
): string {
  const amtStr = amount != null ? formatCurrency(amount, currency) : '___'
  // Replace combined {currency} {amount} first to avoid "USD USD 5,000"
  return text
    .replace(/\{currency\}\s*\{amount\}/g, amtStr)
    .replace(/\{currency\}/g, currency)
    .replace(/\{amount\}/g, amtStr)
}

interface VesselInfo {
  imo?: string
  built?: number
  rebuilt?: number | null
  gt?: number
  type?: string
  flag?: string
  flagCode?: string
  classification?: string
  callSign?: string
  name: string
}

function formatBuiltYear(built?: number | null, rebuilt?: number | null): string {
  if (!built) return '-'
  if (rebuilt) return `${built}/${rebuilt}`
  return String(built)
}

function getVesselInfo(
  qv: QuotationVessel,
  allVessels: Vessel[],
  flagStates?: { id: string; name: string; iso3Code?: string; displayName?: string | null }[],
  classificationNames?: Record<string, string>,
  classSocieties?: { name: string; abbreviation?: string }[]
): VesselInfo {
  // A typed flag (name, official name or code) gets its 3-letter code; a typed class (name or
  // abbreviation) its abbreviation, as the vessels of the registry
  const low = (s?: string | null): string => (s || '').trim().toLowerCase()
  const flagCodeOf = (flag?: string): string | undefined => {
    const t = low(flag)
    if (!t || !flagStates) return undefined
    return (
      flagStates.find((f) => low(f.name) === t || low(f.displayName) === t || low(f.iso3Code) === t)
        ?.iso3Code || undefined
    )
  }
  const classAbbrev = (text?: string): string | undefined => {
    const t = low(text)
    if (!t || !classSocieties) return text
    const cs = classSocieties.find((c) => low(c.name) === t || low(c.abbreviation) === t)
    return cs ? cs.abbreviation || cs.name : text
  }
  const reg = qv.vesselId ? allVessels.find((v) => v.id === qv.vesselId) : null
  if (reg) {
    // Resolve flag name and ISO3 code from system vessel's flagStateId
    const flagMatch =
      reg.flagStateId && flagStates ? flagStates.find((f) => f.id === reg.flagStateId) : null
    const flagName = flagMatch?.name || qv.flag
    const flagCode = flagMatch?.iso3Code || flagCodeOf(qv.flag)
    // Use junction table classification names if available, falling back to text field
    const classification =
      classificationNames && qv.vesselId && classificationNames[qv.vesselId]
        ? classificationNames[qv.vesselId]
        : classAbbrev(reg.classificationSociety || qv.classification)
    return {
      name: reg.name,
      // The vessel table's IMO column: "Reg. 12345" for a vessel without an IMO number
      imo: vesselNumber(reg.imoNumber, reg.registryNumber || qv.registryNumber).text,
      built: reg.builtYear,
      rebuilt: reg.rebuiltYear,
      gt: reg.grossTonnage,
      type: reg.vesselType,
      flag: flagName,
      flagCode,
      classification,
      callSign: reg.callSign
    }
  }
  return {
    name: qv.name || 'Unknown',
    imo: vesselNumber(qv.imoNumber, qv.registryNumber).text,
    built: qv.builtYear,
    rebuilt: qv.rebuiltYear,
    gt: qv.grossTonnage,
    type: qv.vesselType,
    flag: qv.flag,
    flagCode: flagCodeOf(qv.flag),
    classification: classAbbrev(qv.classification),
    callSign: qv.callSign
  }
}

/**
 * Resolve IACS-aware warranty text. Returns one or two entries:
 * - If text doesn't contain "vessel classed": returns original unchanged
 * - If all relevant vessels are IACS: returns one entry with "vessel IACS classed"
 * - If none are IACS: returns one entry unchanged
 * - If mixed: returns TWO entries — one "vessel IACS classed" scoped to IACS vessels,
 *   one unchanged scoped to non-IACS vessels
 */
export function resolveIacsWarranty(
  text: string,
  vesselScope: string[] | null | undefined,
  data: QuotationData
): { text: string; vesselScope: string[] | null }[] {
  if (!text || !/vessel\s+classed/i.test(text) || data.quotationVessels.length === 0) {
    return [{ text, vesselScope: vesselScope || null }]
  }
  const relevantVessels =
    vesselScope && vesselScope.length > 0
      ? data.quotationVessels.filter((qv) => vesselScope.includes(qv.id))
      : data.quotationVessels
  if (relevantVessels.length === 0) return [{ text, vesselScope: vesselScope || null }]

  const iacsVessels = relevantVessels.filter((qv) => data.vesselIacsMap[qv.id])
  const nonIacsVessels = relevantVessels.filter((qv) => !data.vesselIacsMap[qv.id])

  // All IACS
  if (nonIacsVessels.length === 0) {
    return [
      {
        text: text.replace(/vessel\s+classed/i, 'vessel IACS classed'),
        vesselScope: vesselScope || null
      }
    ]
  }
  // None IACS
  if (iacsVessels.length === 0) {
    return [{ text, vesselScope: vesselScope || null }]
  }
  // Mixed — split into two lines (only when multi-vessel quotation)
  if (data.quotationVessels.length < 2) return [{ text, vesselScope: vesselScope || null }]
  return [
    {
      text: text.replace(/vessel\s+classed/i, 'vessel IACS classed'),
      vesselScope: iacsVessels.map((v) => v.id)
    },
    { text, vesselScope: nonIacsVessels.map((v) => v.id) }
  ]
}

function vesselName(data: QuotationData): string {
  if (data.quotationVessels.length === 0) return 'Unknown Vessel'
  if (data.quotationVessels.length === 1)
    return getVesselInfo(data.quotationVessels[0], data.allVessels, data.flagStates).name
  // Multiple vessels: use fleet name if all belong to the same fleet
  const fleetIds = new Set(
    data.quotationVessels
      .map((qv) => {
        const rv = qv.vesselId ? data.allVessels.find((v) => v.id === qv.vesselId) : null
        return rv?.fleetId
      })
      .filter(Boolean)
  )
  if (fleetIds.size === 1) {
    const fleet = data.fleets?.find((f) => f.id === [...fleetIds][0])
    if (fleet) return fleet.name
  }
  return data.quotationVessels
    .map((qv) => getVesselInfo(qv, data.allVessels, data.flagStates).name)
    .join(' / ')
}

/** Not approved, but with its real number already (opened again, or a new revision): nothing else
 *  on the paper says it is a draft */
const isUnapprovedNumber = (q: { status: string; referenceNumber: string | null }): boolean =>
  q.status === 'draft' && !!q.referenceNumber && !q.referenceNumber.startsWith('DRAFT-')

/**
 * The quotation number as printed: a revision's number already ends in its suffix
 * (Q/N/H/26/2085-R1) and keeps the original number; only one without it gets /RN added
 * (printing both gave "Q/N/H/26/2085-R1/R1", read as a new number, user 2026-12-09)
 */
export function quotationRefText(ref: string | null | undefined, revision?: number | null): string {
  const r = (ref || '').trim()
  if (!r) return '-'
  if (!revision || /[/-]R\d+$/.test(r)) return r
  return `${r}/R${revision}`
}

function getFileName(data: QuotationData, ext: string): string {
  const year = new Date().getFullYear()
  const typeName = data.quotation.quotationTypeName || 'P&I'
  const broker = data.quotation.customerName || data.quotation.coName || getBrokerName(data) || ''
  const rev = data.quotation.revisionNumber ? ` - R${data.quotation.revisionNumber}` : ''

  // Determine subject: fleet name, vessel name(s), or managers
  let subject = ''
  const vessels = data.quotationVessels
  if (vessels.length === 1) {
    subject = getVesselInfo(vessels[0], data.allVessels, data.flagStates).name
  } else if (vessels.length >= 2) {
    // Check if all vessels belong to the same fleet
    const fleetIds = vessels
      .map((qv) =>
        qv.vesselId ? data.allVessels.find((v) => v.id === qv.vesselId)?.fleetId : undefined
      )
      .filter(Boolean) as string[]
    const uniqueFleetIds = [...new Set(fleetIds)]
    if (uniqueFleetIds.length === 1 && fleetIds.length === vessels.length) {
      const fleet = data.fleets.find((f) => f.id === uniqueFleetIds[0])
      if (fleet) subject = fleet.name
    }
    if (!subject) {
      if (vessels.length === 2) {
        subject = vessels
          .map((qv) => getVesselInfo(qv, data.allVessels, data.flagStates).name)
          .join(' & ')
      } else {
        // 3+ vessels, no fleet — try common manager
        const managers = data.assureds.filter((a) => a.role?.toLowerCase().includes('manager'))
        const uniqueManagers = [...new Set(managers.map((m) => m.name))]
        if (uniqueManagers.length === 1) {
          subject = uniqueManagers[0]
        } else {
          subject = getVesselInfo(vessels[0], data.allVessels, data.flagStates).name + ' and others'
        }
      }
    }
  }

  // Build: Subject - Type Quote Year - Broker
  const parts = [subject, `${typeName} Quote ${year}`]
  if (broker) parts.push(broker)
  const filename = parts.filter(Boolean).join(' - ') + rev
  return filename.replace(/[<>:"/\\|?*]/g, '_') + '.' + ext
}

function getExclusionTexts(data: QuotationData): string[] {
  const texts: string[] = []
  for (const se of data.selectedExclusions) {
    const eScope = vesselScopeSuffix(se.vesselScope, data.quotationVessels)
    if (se.customText) texts.push(se.customText + eScope)
    else if (se.piExclusionId) {
      const found = data.allExclusions.find((e) => e.id === se.piExclusionId)
      if (found) texts.push(found.text + eScope)
    }
  }
  // Append custom exclusions
  for (const ce of data.customExclusions) {
    const ceScope = vesselScopeSuffix(ce.vesselScope, data.quotationVessels)
    texts.push(ce.text + ceScope)
  }
  return texts
}

async function resolveSectionOrder(data: QuotationData): Promise<string[]> {
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const typeDefaultOrder = getDefaultSectionOrder(typeCode)

  let order: string[] | null = null
  if (data.quotation.sectionOrder && data.quotation.sectionOrder.length > 0) {
    order = [...data.quotation.sectionOrder]
  } else {
    const typeDefaults = await window.api.piGetSectionOrderDefaultsByType(typeCode)
    if (Array.isArray(typeDefaults) && typeDefaults.length > 0) {
      order = [...typeDefaults]
    } else {
      const defaults = await window.api.piGetSectionOrderDefaults()
      if (Array.isArray(defaults) && defaults.length > 0) order = [...defaults]
    }
  }
  if (!order) order = [...typeDefaultOrder]

  // Add custom sections not yet in the order
  for (const cs of data.customSections) {
    const key = `custom:${cs.id}`
    if (!order.includes(key)) order.push(key)
  }

  // Insert standalone discount sections right after UPCC / NCB / Premium (whichever comes last).
  // Discounts assigned to an existing section are merged into that section, not ordered here.
  if (data.discounts && data.discounts.length > 0) {
    const discountKeys = data.discounts
      .filter((d) => !d.targetSection)
      .map((d) => `discount:${d.id}`)
    const anchor = Math.max(
      order.lastIndexOf('upcc'),
      order.lastIndexOf('ncb'),
      order.lastIndexOf('premium')
    )
    const fresh = discountKeys.filter((k) => !order.includes(k))
    if (anchor >= 0) order.splice(anchor + 1, 0, ...fresh)
    else order.push(...fresh)
  }

  // Ensure all type-relevant default keys are present (each after its default predecessor)
  order.splice(0, order.length, ...addMissingSections(order, typeDefaultOrder))

  // Remove stale custom keys and sections not relevant to this type
  const validCustomIds = new Set(data.customSections.map((s) => s.id))
  const typeKeys = new Set(typeDefaultOrder)
  return order.filter((k) => {
    if (k.startsWith('custom:')) return validCustomIds.has(k.replace('custom:', ''))
    if (k.startsWith('discount:')) {
      const dd = (data.discounts || []).find((x) => x.id === k.replace('discount:', ''))
      return !!dd && !dd.targetSection
    }
    return typeKeys.has(k)
  })
}

/** Document title wording per quotation type ("... QUOTATION FOR {vessel}") */
function quotationTitlePrefix(code?: string | null): string {
  if (code === 'H') return 'HULL'
  if (code === 'W') return 'WAR / PIRACY'
  if (code === 'F') return 'FREIGHT DEMURRAGE & DEFENCE'
  return 'PROTECTION AND INDEMNITY'
}

function st(data: QuotationData, key: keyof PISectionTexts): string {
  const raw = String(data.sectionTexts[key] || '')
  return raw.replace(/\{quotation_type\}/g, data.quotation.quotationTypeName || 'P&I')
}

function getSanctionsText(data: QuotationData): string {
  // Per-quotation override takes priority
  if (data.quotation.sanctionsTextOverride) return data.quotation.sanctionsTextOverride
  // Look up named version
  const versionKey = data.quotation.sanctionsClauseVersion
  if (!versionKey) return ''
  const version = data.sanctionsVersions.find((v) => v.key === versionKey)
  return version?.text || ''
}

function getBrokerName(data: QuotationData): string | null {
  const broker = data.assureds.find((a) => a.role && a.role.toLowerCase().includes('broker'))
  return broker ? broker.name : null
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function isHtml(text: string): boolean {
  return /<[a-z][\s\S]*>/i.test(text)
}

// Strip leading "Section B Cl.N –" reference prefix from a clause name to avoid duplication
export function stripClauseRef(name: string): string {
  return (name || '').replace(/^Section\s*B\s*Cl\.?\s*\d+\s*[-–—]?\s*/i, '').trim()
}

async function loadLogoAsBuffer(
  logoPath: string
): Promise<{ buffer: ArrayBuffer; width: number; height: number } | null> {
  try {
    const resp = await fetch(`safe-file://${logoPath}`)
    const blob = await resp.blob()
    const buffer = await blob.arrayBuffer()
    // Get dimensions
    const base64 = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result as string)
      reader.readAsDataURL(blob)
    })
    return new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve({ buffer, width: img.naturalWidth, height: img.naturalHeight })
      img.onerror = () => resolve(null)
      img.src = base64
    })
  } catch {
    return null
  }
}

// ==================== Word Export ====================

export async function exportQuotationToWord(quotation: Quotation): Promise<void> {
  const { blob, fileName } = await quotationWord(quotation)
  await saveFile(blob, fileName)
}

/** A quotation as it stands with one of its alternatives */
function withAlternative(data: QuotationData, id: string): QuotationData {
  const own = (altId?: string | null): boolean => !altId || altId === id
  const of = <T extends { alternativeId?: string | null }>(list: T[]): T[] =>
    list.filter((x) => own(x.alternativeId))
  const { quotation: q } = data
  const pi = data.piAlternatives.find((a) => a.id === id)
  const hull = data.hullAlternatives.find((a) => a.id === id)
  const premiums = [...data.piAltVesselPremiums, ...data.hullAltVesselPremiums].filter(
    (p) => p.alternativeId === id && p.premiumAmount != null
  )
  return {
    ...data,
    // Its own figures, as the quotation's
    quotation: {
      ...q,
      premiumAmount: (pi || hull)?.premiumAmount ?? q.premiumAmount,
      limitOfLiabilityAmount: pi?.lolAmount ?? q.limitOfLiabilityAmount,
      limitOfLiabilityCurrency: (pi?.lolAmount && pi.lolCurrency) || q.limitOfLiabilityCurrency,
      agreedValue: hull?.agreedValue ?? q.agreedValue
    },
    quotationVessels: data.quotationVessels.map((v) => ({
      ...v,
      premiumAmount:
        premiums.find((p) => p.quotationVesselId === v.id)?.premiumAmount ?? v.premiumAmount
    })),
    piAlternatives: data.piAlternatives.filter((a) => a.id === id),
    piAltVesselPremiums: of(data.piAltVesselPremiums),
    hullAlternatives: data.hullAlternatives.filter((a) => a.id === id || a.vesselScopeId),
    hullAltVesselPremiums: of(data.hullAltVesselPremiums),
    selectedClauseIds: data.selectedClauseIds.filter(
      (c) => !data.clauseAltIds[c]?.length || data.clauseAltIds[c].some(own)
    ),
    selectedWarrantyIds: data.selectedWarrantyIds.filter((w) => own(data.warrantyAltIds[w])),
    additionalClauses: of(data.additionalClauses),
    customWarranties: of(data.customWarranties),
    deductibles: of(data.deductibles),
    textDeductibles: of(data.textDeductibles),
    selectedExclusions: of(data.selectedExclusions),
    customExclusions: of(data.customExclusions),
    hullConditions: of(data.hullConditions),
    hullAdditionalConditions: of(data.hullAdditionalConditions),
    hullCustomConditions: of(data.hullCustomConditions),
    surveyWarranties: of(data.surveyWarranties)
  }
}

/** The quotation as a Word file, not saved anywhere. `onlyRead`: made to be compared, so its
 *  wordings are not frozen; `alternativeId`: with that alternative alone */
export async function quotationWord(
  quotation: Quotation,
  { onlyRead = false, alternativeId }: { onlyRead?: boolean; alternativeId?: string | null } = {}
): Promise<{ blob: Blob; fileName: string }> {
  const all = await gatherData(quotation, { keepSnapshot: !onlyRead })
  const data = alternativeId ? withAlternative(all, alternativeId) : all
  const vName = vesselName(data)
  const selectedClauses = data.allClauses.filter((c) => data.selectedClauseIds.includes(c.id))
  void data.selectedWarrantyIds // warranties resolved in renderWarBullets
  const sortedWordCustom = [...data.customWarranties].sort((a, b) => a.order - b.order)
  const ddqCountries = data.excludedCountries.filter((c) => c.listType === 'ddq')
  const exclusionTexts = getExclusionTexts(data)
  const dateStr = formatDateLong(new Date().toISOString().split('T')[0])

  // ---- Renewal change-highlighting: load original quotation data ----
  let origData: QuotationData | null = null
  if (quotation.renewedFromPolicyId) {
    try {
      const policy = await window.api.policyGetById(quotation.renewedFromPolicyId)
      if (policy?.quotationId) {
        const origQuotation = await window.api.getQuotation(policyCoverId(policy))
        if (origQuotation) {
          origData = await gatherData(origQuotation)
        }
      }
    } catch {
      /* no comparison available — export without highlights */
    }
  }

  // A settings item whose wording changed while in use gets a new version (new id, the old row
  // points to it with replacedBy). The renewal then holds the new id and the original the old
  // one, so ids are compared by their latest version. Live lists are read too: the original's
  // lists may be a frozen export snapshot taken before the new version existed.
  let liveLists: { id: string; replacedBy?: string | null }[][] = []
  if (origData) {
    try {
      liveLists = (
        await Promise.all([
          window.api.piGetClauses(),
          window.api.piGetAdditionalClauses(),
          window.api.piGetWarranties(),
          window.api.piGetExclusions(),
          window.api.hullGetClauseConditions(),
          window.api.hullGetAdditionalConditions(),
          window.api.warGetConditions()
        ])
      ).filter(Array.isArray)
    } catch {
      /* compare with the lists already loaded */
    }
  }
  const latestId = latestIdResolver(
    ...liveLists,
    ...[data, origData].flatMap((d) =>
      d
        ? [
            d.allClauses,
            d.allAdditionalClauses,
            d.allWarranties,
            d.allExclusions,
            d.allHullConditions,
            d.allHullAdditionalConditions,
            d.allWarConditions
          ]
        : []
    )
  )
  /** A set of master ids that matches any version of an item (identical to a Set otherwise) */
  const idSet = (ids: (string | null | undefined)[]): { has: (id: string) => boolean } => {
    const s = new Set(ids.map((id) => latestId(id)))
    return { has: (id: string) => s.has(latestId(id)) }
  }

  // Build sets from original data for quick lookups
  const origWarrantyIds = idSet(origData?.selectedWarrantyIds || [])
  const origCustomWarrantyTexts = new Set((origData?.customWarranties || []).map((cw) => cw.text))
  const origClauseIds = idSet(origData?.selectedClauseIds || [])
  const origExclusionPiIds = idSet(
    (origData?.selectedExclusions || []).filter((e) => e.piExclusionId).map((e) => e.piExclusionId!)
  )
  const origCustomExclusionTexts = new Set((origData?.customExclusions || []).map((ce) => ce.text))
  const origDeductiblePiIds = new Set(
    (origData?.deductibles || []).map((d) => d.piDeductibleId).filter(Boolean)
  )
  const origTextDeductibleTexts = new Set((origData?.textDeductibles || []).map((td) => td.text))
  const origSubjectivityPiIds = new Set(
    (origData?.subjectivities || []).map((s) => s.piSubjectivityId).filter(Boolean)
  )
  const origAdditionalClauseIds = idSet(
    (origData?.additionalClauses || [])
      .filter((ac) => ac.piAdditionalClauseId)
      .map((ac) => ac.piAdditionalClauseId!)
  )
  const origSurveyWarrantyTexts = new Set((origData?.surveyWarranties || []).map((sw) => sw.text))
  const origHullConditionIds = idSet(
    (origData?.hullConditions || []).map((hc) => hc.hullConditionId)
  )
  const origHullAdditionalConditionIds = idSet(
    (origData?.hullAdditionalConditions || []).map((ha) => ha.hullAdditionalConditionId)
  )
  const origWarConditionIds = idSet((origData?.warConditions || []).map((wc) => wc.warConditionId))
  const RED = 'FF0000'

  // Paragraph helpers - 11pt Arial black, line spacing 1.0 (with optional color for change highlighting)
  const np = (text: string, color?: string): Paragraph =>
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 80, line: 240, lineRule: 'auto' as const },
      children: [new TextRun({ text, size: 22, font: 'Arial', color: color || '000000' })]
    })

  const bp = (text: string, color?: string): Paragraph =>
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 80, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({ text, size: 22, font: 'Arial', color: color || '000000', bold: true })
      ]
    })
  const bup = (text: string): Paragraph =>
    new Paragraph({
      spacing: { after: 80, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({ text, size: 22, font: 'Arial', color: '000000', bold: true, underline: {} })
      ]
    })

  const bulletP = (text: string, color?: string): Paragraph =>
    new Paragraph({
      numbering: { reference: 'dash-bullet', level: 0 },
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 40, line: 240, lineRule: 'auto' as const },
      children: [new TextRun({ text, size: 22, font: 'Arial', color: color || '000000' })]
    })

  // A typed item with paragraphs (a warranty typed in a text box): the first paragraph is the
  // bullet, the next ones follow under it at the bullet's text indent (one TextRun would run
  // them together, Word ignores the line breaks); a blank line keeps a gap
  const bulletLinesP = (text: string, color?: string): Paragraph[] => {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const out: Paragraph[] = []
    let gap = false
    for (const line of lines) {
      if (!line.trim()) {
        gap = out.length > 0
        continue
      }
      if (out.length === 0) {
        out.push(bulletP(line, color))
      } else {
        out.push(
          new Paragraph({
            indent: { left: 280 },
            alignment: AlignmentType.JUSTIFIED,
            spacing: { before: gap ? 120 : 0, after: 40, line: 240, lineRule: 'auto' as const },
            children: [
              new TextRun({ text: line, size: 22, font: 'Arial', color: color || '000000' })
            ]
          })
        )
      }
      gap = false
    }
    return out.length ? out : [bulletP(text, color)]
  }

  // Strikethrough red bullet for removed items
  const strikeP = (text: string): Paragraph =>
    new Paragraph({
      numbering: { reference: 'dash-bullet', level: 0 },
      spacing: { after: 40, line: 240, lineRule: 'auto' as const },
      children: [new TextRun({ text, size: 22, font: 'Arial', color: RED, strike: true })]
    })

  const emptyParas = new WeakSet<object>()
  const emptyP = (): Paragraph => {
    const p = new Paragraph({
      spacing: { after: 40, line: 240, lineRule: 'auto' as const },
      children: []
    })
    emptyParas.add(p as unknown as object)
    return p
  }
  // Collapse runs of blank paragraphs to a single one and strip leading/trailing blanks
  const collapseEmptyParas = (items: (Paragraph | Table)[]): (Paragraph | Table)[] => {
    const out: (Paragraph | Table)[] = []
    for (const it of items) {
      if (emptyParas.has(it as unknown as object)) {
        const prev = out[out.length - 1]
        if (!prev || emptyParas.has(prev as unknown as object)) continue
      }
      out.push(it)
    }
    while (out.length && emptyParas.has(out[out.length - 1] as unknown as object)) out.pop()
    return out
  }

  const mp = (text: string, color?: string): Paragraph[] => {
    if (!text) return []
    if (isHtml(text))
      return parseHtmlToParagraphs(text, {
        size: 22,
        font: 'Arial',
        color: color || '000000',
        alignment: AlignmentType.JUSTIFIED
      })
    return text.split('\n').map((p) => (p.trim() ? np(p, color) : emptyP()))
  }

  const mpBullet = (text: string, color?: string): Paragraph[] => {
    if (!text) return []
    if (isHtml(text)) {
      if (/<(ul|ol|li)\b/i.test(text)) {
        // The condition mixes an intro paragraph with an embedded list
        // (e.g. "<p>Including ...:</p><ul><li>...</li></ul>"). Bullet the leading
        // intro <p>(s) too so the whole condition reads as a bullet like the others,
        // while leaving the existing list intact.
        const listStart = text.search(/<(ul|ol)\b/i)
        if (listStart > 0) {
          const lead = text.slice(0, listStart)
          const rest = text.slice(listStart)
          if (/<p\b/i.test(lead)) {
            // Intro renders as the SAME native dash-bullet as the plain conditions (text @280,
            // tight spacing); the sub-list + closing nest under it at matching indent.
            const introText = stripHtml(lead).trim()
            const baseOpt = {
              size: 22,
              font: 'Arial',
              color: color || '000000',
              alignment: AlignmentType.JUSTIFIED,
              spacingAfter: 40
            }
            const introParas = introText ? [bulletP(introText, color)] : []
            const restParas = parseHtmlToParagraphs(rest, { ...baseOpt, indentOffset: 280 })
            return [...introParas, ...restParas]
          }
        }
        return parseHtmlToParagraphs(text, {
          size: 22,
          font: 'Arial',
          color: color || '000000',
          alignment: AlignmentType.JUSTIFIED
        })
      }
      const bulletHtml = text.replace(/<p\b/gi, '<li').replace(/<\/p>/gi, '</li>')
      return parseHtmlToParagraphs(`<ul>${bulletHtml}</ul>`, {
        size: 22,
        font: 'Arial',
        color: color || '000000',
        alignment: AlignmentType.JUSTIFIED
      })
    }
    return [bulletP(text, color)]
  }

  // Border helpers for main table
  const thin = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
  const thinBorders = (): ITableCellBorders => ({
    top: thin,
    bottom: thin,
    left: thin,
    right: thin
  })

  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    const row = new TableRow({
      children: [
        new TableCell({
          width: { size: TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: { top: 60, bottom: 60, left: 80, right: 80 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({ text: title, bold: true, size: 22, font: 'Arial', color: '000000' })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: { top: 60, bottom: 100, left: 80, right: 80 },
          children: content.length > 0 ? content : [emptyP()]
        })
      ]
    })
    // Retain title/content so a discount targeting this section can rebuild it with extra content
    ;(row as RowWithSource).__title = title
    ;(row as RowWithSource).__content = content
    return row
  }

  // Build rows into a map keyed by section ID for dynamic ordering
  const rowMap = new Map<string, TableRow>()
  // Discounts whose wording is merged into an existing section instead of a standalone row
  const targetedDiscounts: {
    id: string
    label: string
    targetSection: string
    content: (Paragraph | Table)[]
  }[] = []

  // ---- Insured ----
  {
    const insuredContent: (Paragraph | Table)[] = []
    // "Print addresses": an assured's address goes on a full-width row under it; the same address
    // on the next assured of the list (owners and managers) is printed once, after the last
    const addrOf = (a: QuotationAssured): string =>
      data.quotation.showAddresses ? data.assuredAddresses[a.id] || '' : ''
    const addrRowsAfter = (list: QuotationAssured[], i: number): TableRow[] => {
      const text = addrOf(list[i])
      if (!text || (i + 1 < list.length && addrOf(list[i + 1]) === text)) return []
      return [
        new TableRow({
          children: [
            new TableCell({
              borders: noBorders(),
              columnSpan: 2,
              children: text.split('\n').map(
                (line) =>
                  new Paragraph({
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({ text: line, size: 22, font: 'Arial', color: '000000' })
                    ]
                  })
              )
            })
          ]
        })
      ]
    }
    const withAddr = (list: QuotationAssured[], rows: TableRow[]): TableRow[] =>
      rows.flatMap((r, i) => [r, ...addrRowsAfter(list, i)])
    if (data.assureds.length > 0) {
      if (data.assuredGroups.length > 0) {
        // Render by group — sort groups to match vessel order
        const dSortedGroups = [...data.assuredGroups].sort((a, b) => {
          const aIdx = data.quotationVessels.findIndex((qv) => qv.vesselLabel === a.name)
          const bIdx = data.quotationVessels.findIndex((qv) => qv.vesselLabel === b.name)
          return (aIdx === -1 ? 999 : aIdx) - (bIdx === -1 ? 999 : bIdx)
        })
        const groupRows: TableRow[] = []
        for (const group of dSortedGroups) {
          const groupAssureds = data.assureds.filter((a) => a.groupId === group.id)
          if (groupAssureds.length === 0) continue
          const matchedVessel = data.quotationVessels.find((qv) => qv.vesselLabel === group.name)
          const groupHeader = matchedVessel
            ? (matchedVessel.name || group.name).toUpperCase()
            : group.name.toUpperCase()
          // Group header row (spans 2 columns)
          groupRows.push(
            new TableRow({
              children: [
                new TableCell({
                  borders: noBorders(),
                  columnSpan: 2,
                  children: [
                    new Paragraph({
                      spacing: { before: groupRows.length > 0 ? 120 : 0, after: 0 },
                      children: [
                        new TextRun({
                          text: groupHeader,
                          bold: true,
                          size: 22,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          )
          // Assured rows under this group
          for (const [ai, a] of groupAssureds.entries()) {
            groupRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    borders: noBorders(),
                    width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: a.name, size: 22, font: 'Arial', color: '000000' })
                        ]
                      })
                    ]
                  }),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: a.role ? `"as ${a.role}"` : '',
                            size: 22,
                            font: 'Arial',
                            color: '000000'
                          })
                        ]
                      })
                    ]
                  })
                ]
              })
            )
            groupRows.push(...addrRowsAfter(groupAssureds, ai))
          }
        }
        // Ungrouped assureds (if any)
        const ungrouped = data.assureds.filter((a) => !a.groupId)
        if (ungrouped.length > 0 && data.quotationVessels.length > 1) {
          groupRows.push(
            new TableRow({
              children: [
                new TableCell({
                  borders: noBorders(),
                  columnSpan: 2,
                  children: [
                    new Paragraph({
                      spacing: { before: groupRows.length > 0 ? 120 : 0, after: 0 },
                      children: [
                        new TextRun({
                          text: 'APPLICABLE TO ALL VESSELS',
                          bold: true,
                          size: 22,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          )
        }
        for (const [ai, a] of ungrouped.entries()) {
          groupRows.push(
            new TableRow({
              children: [
                new TableCell({
                  borders: noBorders(),
                  width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      spacing: { before: 0, after: 0 },
                      children: [
                        new TextRun({ text: a.name, size: 22, font: 'Arial', color: '000000' })
                      ]
                    })
                  ]
                }),
                new TableCell({
                  borders: noBorders(),
                  width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: a.role ? `"as ${a.role}"` : '',
                          size: 22,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          )
          groupRows.push(...addrRowsAfter(ungrouped, ai))
        }
        if (groupRows.length > 0) {
          insuredContent.push(
            new Table({
              width: { size: BODY_W, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              rows: groupRows
            })
          )
        }
      } else {
        // Legacy — flat list with optional vessel labels
        const wordHasVesselLabels =
          data.quotationVessels.length > 1 && data.assureds.some((a) => a.vesselLabel)
        if (wordHasVesselLabels) {
          // Group by vessel label, sorted by vessel order
          const vesselLabels = data.quotationVessels
            .map((qv) => qv.vesselLabel)
            .filter((label) => data.assureds.some((a) => a.vesselLabel === label))
          for (const label of vesselLabels) {
            const vessel = data.quotationVessels.find((qv) => qv.vesselLabel === label)
            const vesselName = vessel ? (vessel.name || vessel.vesselLabel).toUpperCase() : label
            insuredContent.push(bp(vesselName))
            const vesselAssureds = data.assureds.filter((a) => a.vesselLabel === label)
            insuredContent.push(
              new Table({
                width: { size: BODY_W, type: WidthType.DXA },
                layout: TableLayoutType.FIXED,
                rows: withAddr(
                  vesselAssureds,
                  vesselAssureds.map(
                    (a) =>
                      new TableRow({
                        children: [
                          new TableCell({
                            borders: noBorders(),
                            width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                            children: [
                              new Paragraph({
                                children: [
                                  new TextRun({
                                    text: a.name,
                                    size: 22,
                                    font: 'Arial',
                                    color: '000000'
                                  })
                                ]
                              })
                            ]
                          }),
                          new TableCell({
                            borders: noBorders(),
                            width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                            children: [
                              new Paragraph({
                                children: [
                                  new TextRun({
                                    text: a.role ? `"as ${a.role}"` : '',
                                    size: 22,
                                    font: 'Arial',
                                    color: '000000'
                                  })
                                ]
                              })
                            ]
                          })
                        ]
                      })
                  )
                )
              })
            )
          }
          // Assureds without a vessel label apply to all vessels — give them their own header
          // so they don't visually attach to the last vessel's block.
          const noLabel = data.assureds.filter((a) => !a.vesselLabel)
          if (noLabel.length > 0) {
            insuredContent.push(bp('ALL VESSELS'))
            insuredContent.push(
              new Table({
                width: { size: BODY_W, type: WidthType.DXA },
                layout: TableLayoutType.FIXED,
                rows: withAddr(
                  noLabel,
                  noLabel.map(
                    (a) =>
                      new TableRow({
                        children: [
                          new TableCell({
                            borders: noBorders(),
                            width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                            children: [
                              new Paragraph({
                                children: [
                                  new TextRun({
                                    text: a.name,
                                    size: 22,
                                    font: 'Arial',
                                    color: '000000'
                                  })
                                ]
                              })
                            ]
                          }),
                          new TableCell({
                            borders: noBorders(),
                            width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                            children: [
                              new Paragraph({
                                children: [
                                  new TextRun({
                                    text: a.role ? `"as ${a.role}"` : '',
                                    size: 22,
                                    font: 'Arial',
                                    color: '000000'
                                  })
                                ]
                              })
                            ]
                          })
                        ]
                      })
                  )
                )
              })
            )
          }
        } else {
          insuredContent.push(
            new Table({
              width: { size: BODY_W, type: WidthType.DXA },
              layout: TableLayoutType.FIXED,
              rows: withAddr(
                data.assureds,
                data.assureds.map(
                  (a) =>
                    new TableRow({
                      children: [
                        new TableCell({
                          borders: noBorders(),
                          width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                          children: [
                            new Paragraph({
                              children: [
                                new TextRun({
                                  text: a.name,
                                  size: 22,
                                  font: 'Arial',
                                  color: '000000'
                                })
                              ]
                            })
                          ]
                        }),
                        new TableCell({
                          borders: noBorders(),
                          width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                          children: [
                            new Paragraph({
                              children: [
                                new TextRun({
                                  text: a.role ? `"as ${a.role}"` : '',
                                  size: 22,
                                  font: 'Arial',
                                  color: '000000'
                                })
                              ]
                            })
                          ]
                        })
                      ]
                    })
                )
              )
            })
          )
        }
      }
    }
    if (insuredContent.length === 0) {
      insuredContent.push(
        new Table({
          width: { size: BODY_W, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: noBorders(),
                  width: { size: Math.round(BODY_W * 0.6), type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({ text: 'TBA', size: 22, font: 'Arial', color: '000000' })
                      ]
                    })
                  ]
                }),
                new TableCell({
                  borders: noBorders(),
                  width: { size: Math.round(BODY_W * 0.4), type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: '"as Registered Owners"',
                          size: 22,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      )
    }
    if (st(data, 'insuredFooter') && data.quotation.quotationTypeCode !== 'C') {
      insuredContent.push(emptyP())
      insuredContent.push(...mp(st(data, 'insuredFooter')))
    }
    // No c/o line for a direct client (coName then holds the client itself)
    const wordCoName = careOfName(data.quotation, getBrokerName(data))
    if (wordCoName) {
      insuredContent.push(emptyP())
      insuredContent.push(np(`c/o ${wordCoName}`))
      if (data.quotation.showAddresses && data.brokerAddress)
        for (const line of data.brokerAddress.split('\n')) insuredContent.push(np(line))
    }
    rowMap.set('insured', makeRow('Insured', insuredContent))
  }

  // ---- Insured Vessel ----
  if (data.quotationVessels.length > 0) {
    const showVesselLabel = data.quotationVessels.length > 1
    // Column widths: Vx narrow, then proportional for content
    const vW = {
      label: Math.round(BODY_W * 0.06), // ~5mm for V1-V9
      name: Math.round(BODY_W * 0.21),
      imo: Math.round(BODY_W * 0.13),
      built: Math.round(BODY_W * 0.09),
      gt: Math.round(BODY_W * 0.1),
      flag: Math.round(BODY_W * 0.11),
      type: Math.round(BODY_W * 0.1)
    }
    const vClassW =
      BODY_W -
      (showVesselLabel ? vW.label : 0) -
      vW.name -
      vW.imo -
      vW.built -
      vW.gt -
      vW.flag -
      vW.type
    const vColWidths = showVesselLabel
      ? [vW.label, vW.name, vW.imo, vW.built, vW.gt, vW.flag, vW.type, vClassW]
      : [vW.name + vW.label, vW.imo, vW.built, vW.gt, vW.flag, vW.type, vClassW]
    const makeVCell = (text: string, header = false, w?: number): TableCell =>
      new TableCell({
        ...(w ? { width: { size: w, type: WidthType.DXA } } : {}),
        children: [
          new Paragraph({
            spacing: { after: 0 },
            children: [
              new TextRun({ text, bold: header, size: 20, font: 'Arial', color: '000000' })
            ]
          })
        ],
        ...(header ? { shading: { type: ShadingType.SOLID, color: 'F0F0F0' } } : {})
      })
    const vesselHeaders = showVesselLabel
      ? ['', 'Name', 'IMO', 'Built', 'GT', 'Flag', 'Type', 'Class']
      : ['Name', 'IMO', 'Built', 'GT', 'Flag', 'Type', 'Class']
    const vesselTable = new Table({
      width: { size: BODY_W, type: WidthType.DXA },
      columnWidths: vColWidths,
      layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({
          tableHeader: true,
          children: vesselHeaders.map((h, i) => makeVCell(h, true, vColWidths[i]))
        }),
        ...data.quotationVessels.map((qv) => {
          const vi = getVesselInfo(
            qv,
            data.allVessels,
            data.flagStates,
            data.vesselClassificationNames,
            data.classSocieties
          )
          const flagDisplay = vi.flagCode || vi.flag || '-'
          const cells = showVesselLabel
            ? [
                qv.vesselLabel,
                vi.name,
                vi.imo || '-',
                formatBuiltYear(vi.built, vi.rebuilt),
                vi.gt ? Number(vi.gt).toLocaleString() : '-',
                flagDisplay,
                vi.type || '-',
                vi.classification || '-'
              ]
            : [
                vi.name,
                vi.imo || '-',
                formatBuiltYear(vi.built, vi.rebuilt),
                vi.gt ? Number(vi.gt).toLocaleString() : '-',
                flagDisplay,
                vi.type || '-',
                vi.classification || '-'
              ]
          return new TableRow({ children: cells.map((v, i) => makeVCell(v, false, vColWidths[i])) })
        })
      ]
    })
    const vesselTitle = data.quotationVessels.length > 1 ? 'Insured Vessels' : 'Insured Vessel'
    const vesselContent: (Paragraph | Table)[] = [vesselTable]
    if (data.quotation.anyOtherVessel) {
      vesselContent.push(emptyP())
      vesselContent.push(np('Any other vessel(s) to be agreed by Insurers in advance.'))
    }
    rowMap.set('vessel', makeRow(vesselTitle, vesselContent))
  }

  // ---- Limit of Liability ----
  {
    const liabContent: (Paragraph | Table)[] = []
    let cur = data.quotation.limitOfLiabilityCurrency || 'USD'
    let baseAmt = data.quotation.limitOfLiabilityAmount
    const lolVA = data.quotation.limitOfLiabilityVesselAmounts
    const multiVessel = data.quotationVessels.length >= 2

    // Per-alternative LOL (P&I with 2+ alternatives) or LOL options
    const dHasLolOptions = data.lolOptions.length > 0
    const dPiAltLolRaw =
      !dHasLolOptions &&
      data.piAlternatives.length > 1 &&
      data.piAlternatives.some((a) => a.lolAmount != null)
    // When every alternative carries the SAME limit, render it as a single LOL (identical to a
    // non-alternative quotation: "USD X all claims…") instead of "values as per below" + a bare amount.
    const dPiAltLolItems = dPiAltLolRaw
      ? data.piAlternatives.filter((a) => a.lolAmount != null)
      : []
    const dPiAltLolAllSame =
      dPiAltLolItems.length > 0 &&
      dPiAltLolItems.every(
        (a) =>
          a.lolAmount === dPiAltLolItems[0].lolAmount &&
          (a.lolCurrency || cur) === (dPiAltLolItems[0].lolCurrency || cur)
      )
    const dPiAltLol = dPiAltLolRaw && !dPiAltLolAllSame
    if (dPiAltLolAllSame) {
      if (baseAmt == null) baseAmt = dPiAltLolItems[0].lolAmount as number
      cur = dPiAltLolItems[0].lolCurrency || cur
    }

    // No main amount but every vessel has the same amount of its own: that is the limit
    if (baseAmt == null && multiVessel && lolVA && !dPiAltLol && !dHasLolOptions) {
      const own = data.quotationVessels.map((qv) => lolVA[qv.id])
      if (own.every((a) => a != null && a === own[0])) baseAmt = own[0] as number
    }

    // Determine if per-vessel amounts differ
    let hasDifferentLol = false
    if (!dPiAltLol && !dHasLolOptions && multiVessel && lolVA && Object.keys(lolVA).length > 0) {
      const amounts = data.quotationVessels.map((qv) => lolVA[qv.id] ?? baseAmt)
      hasDifferentLol = amounts.some((a) => a !== amounts[0])
    }

    // Per-vessel lines at the top when amounts differ
    if (hasDifferentLol) {
      for (const qv of data.quotationVessels) {
        const amt = lolVA![qv.id] ?? baseAmt
        if (amt == null) continue
        const vName = (qv.name || qv.vesselLabel).toUpperCase()
        liabContent.push(np(`${vName}: ${formatCurrency(amt, cur)}`))
      }
      liabContent.push(emptyP())
    }

    // Build the amount string for the template
    let amountDisplay: string
    if (dHasLolOptions || dPiAltLol) {
      // The alternatives' limits are listed above the wording ("Alternative 1: USD X")
      amountDisplay = ''
    } else if (hasDifferentLol) {
      amountDisplay = 'values as per above'
    } else if (multiVessel && baseAmt != null) {
      amountDisplay = `${formatAmountOnly(baseAmt)} (each vessel)`
    } else {
      amountDisplay = baseAmt != null ? formatAmountOnly(baseAmt) : ''
    }

    const resolveSlText = (sl: (typeof data.subLimits)[0]): string =>
      sl.text
        .replace('{amount}', formatAmountOnly(sl.amount))
        .replace('{currency}', sl.currency || 'USD')
    const slPara = (text: string): Paragraph =>
      new Paragraph({
        spacing: { after: 0, line: 240, lineRule: 'auto' as const },
        children: [new TextRun({ text, size: 22, font: 'Arial', color: '000000' })]
      })
    const wordSubLimitParas: Paragraph[] = data.subLimits.map((sl) => slPara(resolveSlText(sl)))
    // Render LOL body text WITHOUT stray blank paragraphs (collapseEmpty for HTML; drop blank lines for
    // plain text). Spacing between logical blocks is controlled explicitly with single emptyP()s below.
    const lolTextParas = (text: string): (Paragraph | Table)[] => {
      if (!text) return []
      if (isHtml(text))
        return parseHtmlToParagraphs(text, {
          size: 22,
          font: 'Arial',
          color: '000000',
          alignment: AlignmentType.JUSTIFIED,
          collapseEmpty: true
        })
      return text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => np(l))
    }
    const injectSubLimits = (rawText: string): (Paragraph | Table)[] => {
      if (!rawText.includes('{sub_limits}')) return lolTextParas(rawText)
      const parts = rawText.split('{sub_limits}')
      const out: (Paragraph | Table)[] = []
      if (parts[0]?.trim()) out.push(...lolTextParas(parts[0].trim()))
      if (wordSubLimitParas.length > 0) out.push(emptyP(), ...wordSubLimitParas)
      if (parts[1]?.trim()) out.push(emptyP(), ...lolTextParas(parts[1].trim()))
      return out
    }
    // LOL amount lines (P&I alternatives or LOL options): a single "USD X" line when every alternative
    // carries the same limit, otherwise one line per alternative. No "all claims in the aggregate" suffix
    // (that wording follows them). Rendered first, then a blank line and the wording.
    const buildLolAmountParas = (): Paragraph[] => {
      let items: { label: string; amount: number; currency: string; premium?: number | null }[] = []
      if (dHasLolOptions) {
        items = data.lolOptions
          .filter((o) => o.amount != null)
          .map((o, i) => ({
            label: o.label || `Alternative ${i + 1}`,
            amount: o.amount as number,
            currency: o.currency || cur,
            premium: o.premiumAmount
          }))
      } else if (dPiAltLol) {
        items = data.piAlternatives
          .filter((a) => a.lolAmount != null)
          .map((a, i) => ({
            label: a.label || `Alternative ${i + 1}`,
            amount: a.lolAmount as number,
            currency: a.lolCurrency || cur,
            premium: a.premiumAmount
          }))
      }
      if (items.length === 0) return []
      const allSame = items.every(
        (x) => x.amount === items[0].amount && x.currency === items[0].currency
      )
      if (allSame) return [np(formatCurrency(items[0].amount, items[0].currency))]
      // The premiums stay in the Premium section; the quotation can also list them here
      const withPremium = !!data.quotation.lolShowPremium
      return items.map((x) =>
        np(
          `${x.label}: ${formatCurrency(x.amount, x.currency)}` +
            (withPremium && x.premium != null
              ? ` - Premium ${formatCurrency(x.premium, data.quotation.premiumCurrency)}`
              : '')
        )
      )
    }
    const dLolAmountParas = buildLolAmountParas()

    const dCurDisplay = dHasLolOptions || dPiAltLol ? '' : cur
    // Section order: LOL amounts → wording ("on all claims…") → sub-limits → "Under no circumstances"
    const pushLolAmounts = (): void => {
      if (dLolAmountParas.length > 0) liabContent.push(...dLolAmountParas, emptyP())
    }
    const renderLolTextWithSubLimits = (text: string): boolean => {
      // An empty {currency} {amount} (limits listed above) leaves a leading space in the paragraph
      const cleanText = text
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/(<p[^>]*>)[ \t]+/gi, '$1')
        .trim()
      const hasPlaceholder = cleanText.includes('{sub_limits}')
      const underNoMatch = !hasPlaceholder
        ? cleanText.match(/(Under\s+no\s+circumstances.*)/is)
        : null
      if (underNoMatch) {
        // Splitting HTML here leaves an unclosed tag on each side (<p> before, </p> after):
        // drop those orphans so they are not printed as text
        const beforeUnderNo = cleanText
          .substring(0, underNoMatch.index!)
          .replace(/(<(p|span|div)(\s[^>]*)?>\s*)+$/i, '')
          .trim()
        let underNoPart = underNoMatch[1].trim()
        if (!/<(p|span|div)[\s>]/i.test(underNoPart))
          underNoPart = underNoPart.replace(/(\s*<\/(p|span|div)>)+$/i, '').trim()
        pushLolAmounts()
        if (beforeUnderNo) liabContent.push(...lolTextParas(beforeUnderNo))
        if (wordSubLimitParas.length > 0) liabContent.push(emptyP(), ...wordSubLimitParas)
        liabContent.push(emptyP(), ...lolTextParas(underNoPart))
        return wordSubLimitParas.length > 0
      }
      pushLolAmounts()
      liabContent.push(...injectSubLimits(cleanText))
      return hasPlaceholder && wordSubLimitParas.length > 0
    }
    let dSubLimitsInserted = false
    if (data.quotation.limitOfLiabilityText) {
      const cleaned = data.quotation.limitOfLiabilityText
        .replace('{amount}', amountDisplay)
        .replace('{currency}', dCurDisplay)
      dSubLimitsInserted = renderLolTextWithSubLimits(cleaned)
    } else if (
      st(data, 'limitOfLiabilityDefaultText') &&
      (baseAmt != null || dHasLolOptions || dPiAltLol)
    ) {
      const lolText = st(data, 'limitOfLiabilityDefaultText')
        .replace('{amount}', amountDisplay)
        .replace('{currency}', dCurDisplay)
      dSubLimitsInserted = renderLolTextWithSubLimits(lolText)
    } else if (baseAmt != null || dHasLolOptions || dPiAltLol) {
      pushLolAmounts()
      liabContent.push(
        np(`${amountDisplay} all claims in the aggregate.`.replace(/  +/g, ' ').trim())
      )
    }

    const lolRawHasPlaceholder = (
      data.quotation.limitOfLiabilityText ||
      st(data, 'limitOfLiabilityDefaultText') ||
      ''
    ).includes('{sub_limits}')
    if (!lolRawHasPlaceholder && !dSubLimitsInserted && wordSubLimitParas.length > 0) {
      liabContent.push(emptyP(), ...wordSubLimitParas)
      liabContent.push(
        emptyP(),
        np('Under no circumstances is the Combined Single Limit detailed above to be exceeded.')
      )
    }
    if (liabContent.length > 0)
      rowMap.set('liability', makeRow('Limit of Liability', collapseEmptyParas(liabContent)))
  }

  // ---- Period ----
  if (data.quotation.periodText) {
    const periodChanged = origData && data.quotation.periodText !== origData.quotation.periodText
    rowMap.set(
      'period',
      makeRow('Period', mp(data.quotation.periodText, periodChanged ? RED : undefined))
    )
  }

  // ---- Conditions ----
  if (selectedClauses.length > 0 || data.additionalClauses.length > 0) {
    const condContent: (Paragraph | Table)[] = []
    if (st(data, 'conditionsIntro')) condContent.push(...mp(st(data, 'conditionsIntro')))

    const clauseRefW = Math.round(BODY_W * 0.32)
    const clauseDescW = BODY_W - clauseRefW

    const makeClauseTable = (clauses: PIClause[], altId?: string | null): Table =>
      new Table({
        width: { size: BODY_W, type: WidthType.DXA },
        columnWidths: [clauseRefW, clauseDescW],
        layout: TableLayoutType.FIXED,
        rows: clauses.map((c) => {
          const desc =
            (altId ? data.clauseOverrides[`${c.id}::${altId}`] : undefined) ||
            data.clauseOverrides[c.id] ||
            c.description
          const clauseDesc = desc ? ` \u2013 ${desc}` : ''
          const displayName = stripClauseRef(c.name || '')
          const cScope = vesselScopeSuffix(data.clauseVesselScopes[c.id], data.quotationVessels)
          // FD&D conditions are custom (no Section B numbering): their name on the left
          const isFddClause = data.quotation.quotationTypeCode === 'F'
          const leftText = isFddClause
            ? c.name || `Cl.${c.clauseNumber}`
            : `Section B Cl.${c.clauseNumber}`
          const rightText =
            (isFddClause ? desc || '' : displayName ? `${displayName}${clauseDesc}` : desc || '') +
            cScope
          const isNewClause = origData && !origClauseIds.has(c.id)
          const clauseColor = isNewClause ? RED : '000000'
          return new TableRow({
            children: [
              new TableCell({
                width: { size: clauseRefW, type: WidthType.DXA },
                borders: noBorders(),
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: leftText,
                        size: 22,
                        font: 'Arial',
                        color: clauseColor
                      })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: clauseDescW, type: WidthType.DXA },
                borders: noBorders(),
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: rightText, size: 22, font: 'Arial', color: clauseColor })
                    ]
                  })
                ]
              })
            ]
          })
        })
      })

    const makeAddlBullets = (addls: typeof data.additionalClauses): Paragraph[] => {
      return addls
        .map((ac) => {
          const def = data.allAdditionalClauses.find((a) => a.id === ac.piAdditionalClauseId)
          const code = def?.code || ''
          const text = ac.customText || def?.text || ''
          const acScope = vesselScopeSuffix(ac.vesselScope, data.quotationVessels)
          if (!text) return null
          const isNewAddl =
            origData &&
            ac.piAdditionalClauseId &&
            !origAdditionalClauseIds.has(ac.piAdditionalClauseId)
          const addlColor = isNewAddl ? RED : '000000'
          return new Paragraph({
            numbering: { reference: 'dash-bullet', level: 0 },
            spacing: { after: 100 },
            children: [
              ...(code
                ? [new TextRun({ text: code + ' ', size: 22, font: 'Arial', color: addlColor })]
                : []),
              new TextRun({ text: text + acScope, size: 22, font: 'Arial', color: addlColor })
            ]
          })
        })
        .filter(Boolean) as Paragraph[]
    }

    const dPiMultiAlt = data.piAlternatives.length > 1

    if (dPiMultiAlt) {
      // Per-alternative clauses — shared clauses appear under each alternative
      const dSharedClauseIds = selectedClauses
        .filter((c) => (data.clauseAltIds[c.id] || []).includes(null))
        .map((c) => c.id)
      for (const alt of data.piAlternatives) {
        const altIdx = data.piAlternatives.indexOf(alt)
        const altClauseIds = selectedClauses
          .filter((c) => (data.clauseAltIds[c.id] || []).includes(alt.id))
          .map((c) => c.id)
        const combinedIds = [...new Set([...altClauseIds, ...dSharedClauseIds])]
        const combinedClauses = combinedIds
          .map((id) => data.allClauses.find((c) => c.id === id))
          .filter(Boolean) as PIClause[]
        if (combinedClauses.length > 0) {
          condContent.push(bup(`Alternative ${altIdx + 1}:`))
          condContent.push(makeClauseTable(combinedClauses, alt.id))
          condContent.push(emptyP())
        }
      }
      // Additional clauses grouped by alternative
      const dScopedAddls = data.additionalClauses.filter((ac) => ac.alternativeId)
      const dSharedAddls = data.additionalClauses.filter((ac) => !ac.alternativeId)
      // Detect addl clauses that appear in ALL alternatives — treat as "both"
      const dAllAltIds = new Set(data.piAlternatives.map((a) => a.id))
      const dAddlInAllAlts = new Set<string>()
      for (const ac of dScopedAddls) {
        if (!ac.piAdditionalClauseId) continue
        const altsForThis = new Set(
          dScopedAddls
            .filter((a) => a.piAdditionalClauseId === ac.piAdditionalClauseId)
            .map((a) => a.alternativeId)
            .filter(Boolean)
        )
        if (dAllAltIds.size > 0 && [...dAllAltIds].every((id) => altsForThis.has(id)))
          dAddlInAllAlts.add(ac.piAdditionalClauseId)
      }
      const dSharedAddlIds = new Set(
        dSharedAddls.filter((ac) => ac.piAdditionalClauseId).map((ac) => ac.piAdditionalClauseId)
      )
      const dTrueScopedAddls = dScopedAddls.filter(
        (ac) =>
          !ac.piAdditionalClauseId ||
          (!dAddlInAllAlts.has(ac.piAdditionalClauseId) &&
            !dSharedAddlIds.has(ac.piAdditionalClauseId))
      )
      const dPromotedBothAddls = dScopedAddls.filter(
        (ac) => ac.piAdditionalClauseId && dAddlInAllAlts.has(ac.piAdditionalClauseId)
      )
      const dSeenPromoted = new Set<string>()
      const dDedupedPromoted = dPromotedBothAddls.filter((ac) => {
        if (dSeenPromoted.has(ac.piAdditionalClauseId!)) return false
        dSeenPromoted.add(ac.piAdditionalClauseId!)
        return true
      })
      if (dTrueScopedAddls.length > 0) {
        for (const alt of data.piAlternatives) {
          const altAddls = dTrueScopedAddls.filter((ac) => ac.alternativeId === alt.id)
          if (altAddls.length > 0) {
            condContent.push(
              bup(`Applicable to Alternative ${data.piAlternatives.indexOf(alt) + 1}:`)
            )
            condContent.push(...makeAddlBullets(altAddls))
            condContent.push(emptyP())
          }
        }
      }
      const dCombinedBothAddls = [...dSharedAddls, ...dDedupedPromoted]
      if (dCombinedBothAddls.length > 0) {
        condContent.push(bup('Applicable to both alternatives:'))
        condContent.push(...makeAddlBullets(dCombinedBothAddls))
      }
    } else {
      if (selectedClauses.length > 0) condContent.push(makeClauseTable(selectedClauses))
      if (data.additionalClauses.length > 0) {
        condContent.push(emptyP())
        condContent.push(...makeAddlBullets(data.additionalClauses))
      }
    }
    rowMap.set('conditions', makeRow('Conditions', condContent))
  }

  // ---- Agreed Value / Interest (Hull only — War uses sumInsured) ----
  if (data.quotation.quotationTypeCode !== 'W') {
    const avItems = data.hullAgreedValueItems
    const dHasHm = data.quotation.agreedValue != null
    const dHasIv = data.quotation.ivEnabled && data.quotation.ivValue != null

    const dIsMultiVessel = data.quotationVessels.length > 1
    const dHasPerVesselValues =
      dIsMultiVessel && data.quotationVessels.some((v) => v.agreedValue != null)
    const dHmCurr = data.quotation.agreedValueCurrency || 'USD'

    // Per-alternative agreed values — only for single-vessel quotes; with multiple vessels the
    // agreed value is a per-vessel property (alternatives affect conditions/premium, not value).
    const dHasPerAltValues =
      !dIsMultiVessel &&
      data.hullAlternatives.length > 1 &&
      data.hullAlternatives.some((a) => a.agreedValue != null)

    // Multi-value options (independent of alternatives)
    const dHasValueOptions = data.agreedValueOptions.length > 0

    if (dHasIv) {
      // Interest section — A) H&M texts, B) IV texts (labels as bullets)
      const dHmItems = avItems.filter((it) => (it.section || 'hm') === 'hm')
      const dIvItems = avItems.filter((it) => it.section === 'iv')
      if (dHmItems.length > 0 || dIvItems.length > 0) {
        const intContent: Paragraph[] = []
        if (dHmItems.length > 0) {
          const hmText = dHmItems
            .map((it) => it.text + vesselScopeSuffix(it.vesselScope, data.quotationVessels))
            .join('\n')
          intContent.push(np('A) ' + hmText))
        }
        if (dIvItems.length > 0) {
          const ivText = dIvItems
            .map((it) => it.text + vesselScopeSuffix(it.vesselScope, data.quotationVessels))
            .join('\n')
          intContent.push(np('B) ' + ivText))
        }
        rowMap.set('interest', makeRow('Interest', intContent))
      }
      // Agreed Insured Value — amounts only for IV
      const avContent: (Paragraph | Table)[] = []
      const avColonW2 = 200
      const avNameW2 = Math.round(BODY_W * 0.4)
      const avAmtW2 = BODY_W - avNameW2 - avColonW2
      const avCell2 = (text: string, bold = false, w?: number): TableCell =>
        new TableCell({
          borders: noBorders(),
          width: w ? { size: w, type: WidthType.DXA } : undefined,
          children: [
            new Paragraph({
              children: [new TextRun({ text, size: 22, font: 'Arial', bold, color: '000000' })]
            })
          ]
        })
      const avRow2 = (name: string, amount: string): TableRow =>
        new TableRow({
          children: [
            avCell2(name, false, avNameW2),
            avCell2(':', false, avColonW2),
            avCell2(amount, false, avAmtW2)
          ]
        })
      if (dHasValueOptions) {
        avContent.push(np('Section A:'))
        const avOptRows: TableRow[] = []
        for (const opt of data.agreedValueOptions) {
          const label = opt.label || `Option ${data.agreedValueOptions.indexOf(opt) + 1}`
          const valText = formatCurrency(opt.amount, opt.currency)
          avOptRows.push(avRow2(label, valText))
        }
        avContent.push(
          new Table({
            rows: avOptRows,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [avNameW2, avColonW2, avAmtW2],
            layout: TableLayoutType.FIXED
          })
        )
      } else if (dHasPerAltValues) {
        avContent.push(np('Section A:'))
        const avAltRows: TableRow[] = []
        for (let ai = 0; ai < data.hullAlternatives.length; ai++) {
          const alt = data.hullAlternatives[ai]
          if (alt.agreedValue != null) {
            const altCurr = alt.agreedValueCurrency || dHmCurr
            const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
            const altLabel = `Alternative ${ai + 1}${clause ? ` (${clause.code})` : ''}`
            avAltRows.push(avRow2(altLabel, formatCurrency(alt.agreedValue, altCurr)))
          }
        }
        avContent.push(
          new Table({
            rows: avAltRows,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [avNameW2, avColonW2, avAmtW2],
            layout: TableLayoutType.FIXED
          })
        )
      } else if (dHasPerVesselValues) {
        const avVessels2 = data.quotationVessels.filter((v) => v.agreedValue != null)
        const allSameAv2 =
          avVessels2.length > 1 &&
          avVessels2.every(
            (v) =>
              v.agreedValue === avVessels2[0].agreedValue &&
              (v.agreedValueCurrency || dHmCurr) === (avVessels2[0].agreedValueCurrency || dHmCurr)
          )
        if (allSameAv2) {
          avContent.push(
            np(
              `Section A: ${formatCurrency(avVessels2[0].agreedValue ?? undefined, avVessels2[0].agreedValueCurrency || dHmCurr)} each vessel`
            )
          )
        } else {
          avContent.push(np('Section A:'))
          const avRows2: TableRow[] = []
          for (const qv of avVessels2) {
            avRows2.push(
              avRow2(
                qv.name || 'Unnamed',
                formatCurrency(qv.agreedValue ?? undefined, qv.agreedValueCurrency || dHmCurr)
              )
            )
          }
          avContent.push(
            new Table({
              rows: avRows2,
              width: { size: BODY_W, type: WidthType.DXA },
              columnWidths: [avNameW2, avColonW2, avAmtW2],
              layout: TableLayoutType.FIXED
            })
          )
        }
      } else if (dHasHm) {
        avContent.push(np(`Section A: ${formatCurrency(data.quotation.agreedValue, dHmCurr)}`))
      }
      if (dHasValueOptions) avContent.push(emptyP()) // spacing between options and Section B
      const dIvCurr = data.quotation.ivCurrency || 'USD'
      const dHasPerVesselIv = dIsMultiVessel && data.quotationVessels.some((v) => v.ivValue != null)
      if (dHasPerVesselIv) {
        const ivVessels2 = data.quotationVessels.filter((v) => v.ivValue != null)
        const allSameIv2 =
          ivVessels2.length > 1 &&
          ivVessels2.every(
            (v) =>
              v.ivValue === ivVessels2[0].ivValue &&
              (v.agreedValueCurrency || dIvCurr) === (ivVessels2[0].agreedValueCurrency || dIvCurr)
          )
        if (allSameIv2) {
          avContent.push(
            np(
              `Section B: ${formatCurrency(ivVessels2[0].ivValue ?? undefined, ivVessels2[0].agreedValueCurrency || dIvCurr)} each vessel`
            )
          )
        } else {
          avContent.push(np('Section B:'))
          const ivRows2: TableRow[] = []
          for (const qv of ivVessels2) {
            ivRows2.push(
              avRow2(
                qv.name || 'Unnamed',
                formatCurrency(qv.ivValue ?? undefined, qv.agreedValueCurrency || dIvCurr)
              )
            )
          }
          avContent.push(
            new Table({
              rows: ivRows2,
              width: { size: BODY_W, type: WidthType.DXA },
              columnWidths: [avNameW2, avColonW2, avAmtW2],
              layout: TableLayoutType.FIXED
            })
          )
        }
      } else {
        avContent.push(
          np(
            `Section B: ${formatCurrency(data.quotation.ivValue, data.quotation.ivCurrency || 'USD')}`
          )
        )
      }
      rowMap.set('agreedValue', makeRow('Agreed Insured Value', avContent))
    } else if (avItems.length > 0 || dHasHm || dHasPerAltValues || dHasValueOptions) {
      // Standard agreed value — value not bold, spacing between value and texts
      // Filter out IV items when IV is disabled
      const dHmItems = avItems.filter((it) => (it.section || 'hm') !== 'iv')
      const avContent: (Paragraph | Table)[] = []
      const avColonW3 = 200
      const avNameW3 = Math.round(BODY_W * 0.4)
      const avAmtW3 = BODY_W - avNameW3 - avColonW3
      const avCell3 = (text: string, bold = false, w?: number): TableCell =>
        new TableCell({
          borders: noBorders(),
          width: w ? { size: w, type: WidthType.DXA } : undefined,
          children: [
            new Paragraph({
              children: [new TextRun({ text, size: 22, font: 'Arial', bold, color: '000000' })]
            })
          ]
        })
      const avRow3 = (name: string, amount: string): TableRow =>
        new TableRow({
          children: [
            avCell3(name, false, avNameW3),
            avCell3(':', false, avColonW3),
            avCell3(amount, false, avAmtW3)
          ]
        })
      if (dHasValueOptions) {
        const avOptRows3: TableRow[] = []
        for (const opt of data.agreedValueOptions) {
          const label = opt.label || `Option ${data.agreedValueOptions.indexOf(opt) + 1}`
          const valText = formatCurrency(opt.amount, opt.currency)
          avOptRows3.push(avRow3(label, valText))
        }
        avContent.push(
          new Table({
            rows: avOptRows3,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [avNameW3, avColonW3, avAmtW3],
            layout: TableLayoutType.FIXED
          })
        )
        avContent.push(emptyP())
      } else if (dHasPerAltValues) {
        const avAltRows3: TableRow[] = []
        for (let ai = 0; ai < data.hullAlternatives.length; ai++) {
          const alt = data.hullAlternatives[ai]
          if (alt.agreedValue != null) {
            const altCurr = alt.agreedValueCurrency || dHmCurr
            const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
            const altLabel = `Alternative ${ai + 1}${clause ? ` (${clause.code})` : ''}`
            avAltRows3.push(avRow3(altLabel, formatCurrency(alt.agreedValue, altCurr)))
          }
        }
        avContent.push(
          new Table({
            rows: avAltRows3,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [avNameW3, avColonW3, avAmtW3],
            layout: TableLayoutType.FIXED
          })
        )
        avContent.push(emptyP())
      } else if (dHasPerVesselValues) {
        const avVesselsStd = data.quotationVessels.filter((v) => v.agreedValue != null)
        const allSameAvStd =
          avVesselsStd.length > 1 &&
          avVesselsStd.every(
            (v) =>
              v.agreedValue === avVesselsStd[0].agreedValue &&
              (v.agreedValueCurrency || dHmCurr) ===
                (avVesselsStd[0].agreedValueCurrency || dHmCurr)
          )
        if (allSameAvStd) {
          avContent.push(
            np(
              `${formatCurrency(avVesselsStd[0].agreedValue ?? undefined, avVesselsStd[0].agreedValueCurrency || dHmCurr)} each vessel`
            )
          )
        } else {
          const avStdRows: TableRow[] = []
          for (const qv of avVesselsStd) {
            avStdRows.push(
              avRow3(
                qv.name || 'Unnamed',
                formatCurrency(qv.agreedValue ?? undefined, qv.agreedValueCurrency || dHmCurr)
              )
            )
          }
          avContent.push(
            new Table({
              rows: avStdRows,
              width: { size: BODY_W, type: WidthType.DXA },
              columnWidths: [avNameW3, avColonW3, avAmtW3],
              layout: TableLayoutType.FIXED
            })
          )
        }
        avContent.push(emptyP())
      } else if (dHasHm) {
        avContent.push(np(formatCurrency(data.quotation.agreedValue, dHmCurr)))
        avContent.push(emptyP())
      }
      for (const it of dHmItems) {
        avContent.push(np(it.text + vesselScopeSuffix(it.vesselScope, data.quotationVessels)))
      }
      rowMap.set('agreedValue', makeRow('Agreed Insured Value', avContent))
    }
  }

  // ---- Hull Conditions ----
  {
    // Each condition once per alternative, even if the saved rows hold copies
    const hcSeen = new Set<string>()
    const hc = data.hullConditions.filter((qc) => {
      const key = `${qc.hullConditionId}::${qc.alternativeId || ''}`
      if (hcSeen.has(key)) return false
      hcSeen.add(key)
      return true
    })
    // Sort additional conditions by per-quotation order_index (falls back to settings order)
    const dAddlSettingsOrder = new Map(
      data.allHullAdditionalConditions.map((c, i) => [c.id, c.order ?? i])
    )
    const dBaseHa = [...data.hullAdditionalConditions].sort((a, b) => {
      if (a.order != null && b.order != null) return a.order - b.order
      return (
        (dAddlSettingsOrder.get(a.hullAdditionalConditionId) ?? 999) -
        (dAddlSettingsOrder.get(b.hullAdditionalConditionId) ?? 999)
      )
    })
    // Merge custom conditions as synthetic "both"-scoped additional bullets, interleaved by
    // the shared order_index namespace (additional + custom share one gap-free sequence).
    const _dCustomSynthetic = data.hullCustomConditions.map((cc): HullAddlRow => ({
      id: cc.id,
      quotationId: data.quotation.id,
      hullAdditionalConditionId: '',
      textOverride: cc.text,
      vesselScope: cc.vesselScope ?? null,
      alternativeId: null,
      amount: null,
      order: cc.order ?? 0,
      __isCustom: true,
      __customTitle: cc.title
    }))
    const ha: HullAddlRow[] = [...dBaseHa, ..._dCustomSynthetic].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0)
    )
    const dAlts = data.hullAlternatives
    if (hc.length > 0 || ha.length > 0) {
      const hcContent: (Paragraph | Table)[] = []
      const condTableW = BODY_W
      const condCol1W = Math.round(condTableW * 0.3)
      const condCol2W = condTableW - condCol1W
      const noBordersObj = (): ITableCellBorders => ({
        top: { style: BorderStyle.NONE, size: 0 },
        bottom: { style: BorderStyle.NONE, size: 0 },
        left: { style: BorderStyle.NONE, size: 0 },
        right: { style: BorderStyle.NONE, size: 0 }
      })
      const dIvClauseId = data.quotation.ivClauseId
      const dSelectedIvClause = dIvClauseId
        ? data.hullClauses.find((c) => c.id === dIvClauseId)
        : null
      const dHasVesselScopedAlts = dAlts.some((a) => a.vesselScopeId)
      const dSharedAlts = dAlts.filter((a) => !a.vesselScopeId)
      const dVesselIdsWithOverrides = new Set(
        dAlts.filter((a) => a.vesselScopeId).map((a) => a.vesselScopeId!)
      )
      const dIsPerVessel = dHasVesselScopedAlts && data.quotationVessels.length >= 2
      // Build effective alt list: vessel-specific + shared expanded for non-override vessels
      let dEffectiveAlts: typeof dAlts
      if (dIsPerVessel) {
        const dVesselSpecific = dAlts.filter((a) => a.vesselScopeId)
        const dNonOverrideVessels = data.quotationVessels.filter(
          (v) => !dVesselIdsWithOverrides.has(v.id)
        )
        const dVirtualAlts: typeof dAlts = []
        for (const v of dNonOverrideVessels) {
          for (const sa of dSharedAlts) {
            dVirtualAlts.push({ ...sa, vesselScopeId: v.id, id: `${sa.id}_virtual_${v.id}` })
          }
        }
        dEffectiveAlts = [...dVesselSpecific, ...dVirtualAlts]
      } else {
        dEffectiveAlts = dAlts
      }
      const dMultiAlt = dEffectiveAlts.length > 1 || dIsPerVessel

      // Resolve amount: check the condition itself, then any sibling with the same conditionId
      const dResolveAmount = (qc: (typeof hc)[0]): number | null | undefined => {
        if (qc.amount != null) return qc.amount
        const sibling = hc.find(
          (c) => c.hullConditionId === qc.hullConditionId && c.id !== qc.id && c.amount != null
        )
        return sibling?.amount
      }

      const makeCondTable = (conds: typeof hc, vesselFilter?: Set<string>): Table => {
        const currency = data.quotation.premiumCurrency || 'USD'
        const filteredVessels = vesselFilter
          ? data.quotationVessels.filter((v) => vesselFilter.has(v.id))
          : data.quotationVessels
        const tableRows: TableRow[] = []
        for (const qc of conds) {
          const def = data.allHullConditions.find((c) => c.id === qc.hullConditionId)
          if (!def) continue
          const isNewHC = origData && !origHullConditionIds.has(qc.hullConditionId)
          const hcColor = isNewHC ? RED : '000000'
          // If vesselAmounts exist and differ, emit one row per vessel
          if (qc.vesselAmounts && def.hasAmount && Object.keys(qc.vesselAmounts).length > 0) {
            for (const vessel of filteredVessels) {
              const va = qc.vesselAmounts[vessel.id]
              if (va == null) continue
              let text = qc.textOverride || def.text
              if (def.amountPlaceholder && text.includes(def.amountPlaceholder)) {
                const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                text = text.replace(new RegExp(escaped, 'g'), formatCurrency(va, currency))
              } else {
                text = text.trimEnd() + ' ' + formatCurrency(va, currency)
              }
              const vName = `(M/V ${(vessel.name || vessel.vesselLabel).toUpperCase()})`
              tableRows.push(
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: condCol1W, type: WidthType.DXA },
                      borders: noBordersObj(),
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: `Cl. ${def.conditionNumber}`,
                              size: 22,
                              font: 'Arial',
                              color: hcColor
                            })
                          ]
                        })
                      ]
                    }),
                    new TableCell({
                      width: { size: condCol2W, type: WidthType.DXA },
                      borders: noBordersObj(),
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: text + ' ' + vName,
                              size: 22,
                              font: 'Arial',
                              color: hcColor
                            })
                          ]
                        })
                      ]
                    })
                  ]
                })
              )
            }
          } else {
            let text = qc.textOverride || def.text
            const amount = dResolveAmount(qc)
            if (def.hasAmount && amount != null) {
              if (def.amountPlaceholder && text.includes(def.amountPlaceholder)) {
                const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                text = text.replace(new RegExp(escaped, 'g'), formatCurrency(amount, currency))
              } else {
                // Placeholder not in text — append the amount
                text = text.trimEnd() + ' ' + formatCurrency(amount, currency)
              }
            }
            const scope = vesselScopeSuffix(qc.vesselScope, data.quotationVessels)
            tableRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: condCol1W, type: WidthType.DXA },
                    borders: noBordersObj(),
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: `Cl. ${def.conditionNumber}`,
                            size: 22,
                            font: 'Arial',
                            color: hcColor
                          })
                        ]
                      })
                    ]
                  }),
                  new TableCell({
                    width: { size: condCol2W, type: WidthType.DXA },
                    borders: noBordersObj(),
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: text + scope,
                            size: 22,
                            font: 'Arial',
                            color: hcColor
                          })
                        ]
                      })
                    ]
                  })
                ]
              })
            )
          }
        }
        return new Table({
          width: { size: condTableW, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: [condCol1W, condCol2W],
          rows: tableRows
        })
      }

      const dGetCondClauseId = (qc: (typeof hc)[0]): string => {
        const def = data.allHullConditions.find((c) => c.id === qc.hullConditionId)
        return def?.hullClauseId || ''
      }

      // Clauses per vessel: the vessels printed under each clause section (the shared clause
      // also lists the vessels with their own clause that are included in it)
      const dSectionVessels = new Map<string, Set<string>>()
      if (dIsPerVessel) {
        if (dSharedAlts.length === 1)
          dSectionVessels.set(
            dSharedAlts[0].id,
            new Set(
              data.quotationVessels
                .filter(
                  (v) =>
                    !dVesselIdsWithOverrides.has(v.id) ||
                    dAlts.some((a) => a.vesselScopeId === v.id && a.includeInShared !== false)
                )
                .map((v) => v.id)
            )
          )
        for (const a of dAlts)
          if (
            a.vesselScopeId &&
            dAlts.filter((x) => x.vesselScopeId === a.vesselScopeId).length === 1
          )
            dSectionVessels.set(a.id, new Set([a.vesselScopeId]))
      }
      // The clause section whose vessels are exactly the condition's vessel chips
      const dSectionForScope = (scope?: string[] | null): string | null => {
        if (!scope || scope.length === 0) return null
        for (const [altId, vs] of dSectionVessels)
          if (vs.size === scope.length && scope.every((id) => vs.has(id))) return altId
        return null
      }

      // Determine where each additional condition belongs
      const dGetAddlBelonging = (
        qa: (typeof ha)[0]
      ):
        | { type: 'alt'; altId: string; byScope?: boolean }
        | { type: 'allAlts' }
        | { type: 'iv' }
        | { type: 'both' }
        | { type: 'none' } => {
        const scopeAlt = dSectionForScope(qa.vesselScope)
        if (scopeAlt) return { type: 'alt', altId: scopeAlt, byScope: true }
        if (qa.__isCustom) return { type: 'both' }
        const def = data.allHullAdditionalConditions.find(
          (c) => c.id === qa.hullAdditionalConditionId
        )
        if (!def) return { type: 'both' }
        const ids = def.hullClauseIds || []
        if (ids.length === 0) return { type: 'both' }
        const matchedAlts = dEffectiveAlts.filter((a) => ids.includes(a.hullClauseId))
        // Clauses per vessel: vessels sharing one clause are expanded per vessel above; a
        // condition linked only to that clause belongs to its section, not to all vessels
        const matchedReal = [...new Set(matchedAlts.map((a) => a.id.split('_virtual_')[0]))]
        if (dIsPerVessel && matchedAlts.length < dEffectiveAlts.length && matchedReal.length === 1)
          return { type: 'alt', altId: matchedReal[0] }
        const matchesIv = dIvClauseId && ids.includes(dIvClauseId)
        if (matchedAlts.length === dEffectiveAlts.length && matchesIv) return { type: 'both' }
        if (matchedAlts.length === dEffectiveAlts.length && !matchesIv) {
          if (dMultiAlt) return { type: 'allAlts' }
          // One alternative with an IV section: linked to the H&M clause only = under Hull and
          // Machinery, not "Applicable to both sections"
          if (data.quotation.ivEnabled && dIvClauseId && dEffectiveAlts.length === 1)
            return { type: 'alt', altId: dEffectiveAlts[0].id }
          return { type: 'both' }
        }
        if (matchedAlts.length === 0 && matchesIv) return { type: 'iv' }
        if (matchedAlts.length === 0 && !matchesIv) return { type: 'none' }
        if (matchedAlts.length === 1) return { type: 'alt', altId: matchedAlts[0].id }
        return { type: 'allAlts' }
      }

      const dRenderAddlForSection = (
        filterFn: (b: ReturnType<typeof dGetAddlBelonging>) => boolean
      ): Paragraph[] => {
        const paras: Paragraph[] = []
        for (const qa of ha) {
          const belonging = dGetAddlBelonging(qa)
          if (!filterFn(belonging)) continue
          const isCustom = qa.__isCustom
          const def = data.allHullAdditionalConditions.find(
            (c) => c.id === qa.hullAdditionalConditionId
          )
          if (!def && !isCustom) continue
          let condText = qa.textOverride || def?.text || ''
          if (def?.hasAmount && def.amountPlaceholder && qa.amount != null) {
            const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            condText = condText.replace(
              new RegExp(escaped, 'g'),
              formatCurrency(qa.amount, data.quotation.premiumCurrency || 'USD')
            )
          }
          condText = condText
            .replace(/\{currency\}/g, data.quotation.premiumCurrency || 'USD')
            .replace(
              /\{amount\}/g,
              qa.amount != null
                ? formatCurrency(qa.amount, data.quotation.premiumCurrency || 'USD')
                : ''
            )
          // Placed in its vessels' clause section: the section already names them
          const scope =
            belonging.type === 'alt' && belonging.byScope
              ? ''
              : vesselScopeSuffix(qa.vesselScope, data.quotationVessels)
          const ttl = isCustom && qa.__customTitle ? `${qa.__customTitle} — ` : ''
          const isNewHullAddl =
            !isCustom &&
            origData &&
            !origHullAdditionalConditionIds.has(qa.hullAdditionalConditionId)
          paras.push(...mpBullet(ttl + condText + scope, isNewHullAddl ? RED : undefined))
        }
        return paras
      }

      // Dedup IV conditions by hullConditionId (prefer alt-specific over null-scoped)
      const dIvCondsRaw = hc.filter((qc) => dIvClauseId && dGetCondClauseId(qc) === dIvClauseId)
      const dIvConds: typeof dIvCondsRaw = []
      const dIvSeenIds = new Set<string>()
      for (const qc of dIvCondsRaw) {
        if (qc.alternativeId) {
          dIvSeenIds.add(qc.hullConditionId)
          dIvConds.push(qc)
        }
      }
      for (const qc of dIvCondsRaw) {
        if (!qc.alternativeId && !dIvSeenIds.has(qc.hullConditionId)) {
          dIvSeenIds.add(qc.hullConditionId)
          dIvConds.push(qc)
        }
      }
      const dHasIvSection = data.quotation.ivEnabled && (dIvConds.length > 0 || dSelectedIvClause)

      // Merge alt-specific + null-scoped conditions, dedup by conditionId (prefer alt-specific)
      // For virtual alts (shared alts rendered for non-override vessels), resolve from the original shared alt
      const dGetAltCondsResolved = (alt: (typeof dAlts)[0]): QuotationHullCondition[] => {
        const realAltId = alt.id.includes('_virtual_') ? alt.id.split('_virtual_')[0] : alt.id
        // Alt-specific conditions: must belong to this alt's clause, exclude IV conditions
        const ownConds = hc.filter(
          (qc) =>
            qc.alternativeId === realAltId &&
            dGetCondClauseId(qc) === alt.hullClauseId &&
            !(dIvClauseId && dGetCondClauseId(qc) === dIvClauseId)
        )
        // Null-scoped conditions: must belong to this alt's clause, exclude IV
        const nullConds = hc.filter(
          (qc) =>
            !qc.alternativeId &&
            dGetCondClauseId(qc) === alt.hullClauseId &&
            !(dIvClauseId && dGetCondClauseId(qc) === dIvClauseId)
        )
        const merged = [...ownConds]
        for (const nc of nullConds) {
          if (!merged.some((c) => c.hullConditionId === nc.hullConditionId)) merged.push(nc)
        }
        merged.sort((a, b) => {
          const da = data.allHullConditions.find((c) => c.id === a.hullConditionId)
          const db = data.allHullConditions.find((c) => c.id === b.hullConditionId)
          return parseFloat(da?.conditionNumber || '0') - parseFloat(db?.conditionNumber || '0')
        })
        return merged
      }

      if (dMultiAlt) {
        if (dIsPerVessel) {
          // Override vessels with includeInShared=true also appear in the shared section
          const dOverrideVesselsInShared = new Set(
            dAlts
              .filter((a) => a.vesselScopeId && a.includeInShared !== false)
              .map((a) => a.vesselScopeId!)
          )
          const dSharedSectionVesselIds = [
            ...data.quotationVessels
              .filter((v) => !dVesselIdsWithOverrides.has(v.id))
              .map((v) => v.id),
            ...data.quotationVessels
              .filter((v) => dOverrideVesselsInShared.has(v.id))
              .map((v) => v.id)
          ]

          // 1. Shared conditions section
          if (dSharedSectionVesselIds.length > 0 && dSharedAlts.length > 0) {
            const dSharedLabel = buildHullVesselLabel(
              dSharedSectionVesselIds,
              data.quotationVessels,
              data.quotationVessels.length
            )
            const dSharedVesselFilter = new Set(dSharedSectionVesselIds)
            if (dSharedLabel) {
              hcContent.push(bup(dSharedLabel))
              hcContent.push(emptyP())
            }
            for (let ai = 0; ai < dSharedAlts.length; ai++) {
              const alt = dSharedAlts[ai]
              const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
              const altConds = dGetAltCondsResolved(alt)
              if (dSharedAlts.length > 1) {
                hcContent.push(bup(`  Alternative ${ai + 1}`))
                hcContent.push(emptyP())
              }
              if (clause) {
                hcContent.push(np(clause.description || clause.name))
                hcContent.push(emptyP())
              }
              if (altConds.length > 0) hcContent.push(makeCondTable(altConds, dSharedVesselFilter))
              const altAddl = dRenderAddlForSection((b) => b.type === 'alt' && b.altId === alt.id)
              if (altAddl.length > 0) {
                hcContent.push(emptyP())
                hcContent.push(...altAddl)
              }
              hcContent.push(emptyP())
            }
          }

          // 2. Per-vessel override sections
          const dVesselSpecificAlts = dAlts.filter((a) => a.vesselScopeId)
          const dOverrideVessels = data.quotationVessels.filter((v) =>
            dVesselIdsWithOverrides.has(v.id)
          )
          for (const vessel of dOverrideVessels) {
            const vAlts = dVesselSpecificAlts.filter((a) => a.vesselScopeId === vessel.id)
            if (vAlts.length === 0) continue
            const vesselTitle = `M/V ${(vessel.name || vessel.vesselLabel).toUpperCase()}`
            const dVesselFilter = new Set([vessel.id])
            hcContent.push(bup(vesselTitle))
            hcContent.push(emptyP())
            for (let ai = 0; ai < vAlts.length; ai++) {
              const alt = vAlts[ai]
              const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
              const altConds = dGetAltCondsResolved(alt)
              if (vAlts.length > 1) {
                hcContent.push(bup(`  Alternative ${ai + 1}`))
                hcContent.push(emptyP())
              }
              if (clause) {
                hcContent.push(np(clause.description || clause.name))
                hcContent.push(emptyP())
              }
              if (altConds.length > 0) hcContent.push(makeCondTable(altConds, dVesselFilter))
              const altAddl = dRenderAddlForSection((b) => b.type === 'alt' && b.altId === alt.id)
              if (altAddl.length > 0) {
                hcContent.push(emptyP())
                hcContent.push(...altAddl)
              }
              hcContent.push(emptyP())
            }
          }
        } else {
          // Standard multi-alt (no per-vessel)
          for (let i = 0; i < dEffectiveAlts.length; i++) {
            const alt = dEffectiveAlts[i]
            const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
            const altConds = dGetAltCondsResolved(alt)
            const dAltTitle = `Alternative ${i + 1}`
            hcContent.push(bup(dAltTitle))
            hcContent.push(emptyP())
            if (clause) {
              hcContent.push(np(clause.description || clause.name))
              hcContent.push(emptyP())
            }
            if (altConds.length > 0) hcContent.push(makeCondTable(altConds))
            const altAddl = dRenderAddlForSection((b) => b.type === 'alt' && b.altId === alt.id)
            if (altAddl.length > 0) {
              hcContent.push(emptyP())
              hcContent.push(...altAddl)
            }
            hcContent.push(emptyP())
          }
        }

        // Applicable to all alternatives/vessels
        const dAllLabel = dIsPerVessel
          ? 'Applicable to all vessels'
          : 'Applicable to all alternatives'
        const allAltsAddl = dRenderAddlForSection((b) => b.type === 'allAlts')
        const dBothAddl = dRenderAddlForSection((b) => b.type === 'both')

        if (dHasIvSection) {
          if (allAltsAddl.length > 0) {
            hcContent.push(bup(dAllLabel))
            hcContent.push(emptyP())
            hcContent.push(...allAltsAddl)
            hcContent.push(emptyP())
          }

          // IV section
          if (dSelectedIvClause) {
            hcContent.push(bup('Increased Value'))
            hcContent.push(emptyP())
            hcContent.push(np(dSelectedIvClause.description || dSelectedIvClause.name))
            hcContent.push(emptyP())
          } else {
            hcContent.push(bup('Increased Value'))
            hcContent.push(emptyP())
          }
          if (dIvConds.length > 0) hcContent.push(makeCondTable(dIvConds))
          const dIvAddl = dRenderAddlForSection((b) => b.type === 'iv')
          if (dIvAddl.length > 0) {
            hcContent.push(emptyP())
            hcContent.push(...dIvAddl)
          }
          hcContent.push(emptyP())

          // Applicable to all sections
          if (dBothAddl.length > 0) {
            hcContent.push(bup('Applicable to all sections'))
            hcContent.push(emptyP())
            hcContent.push(...dBothAddl)
          }
        } else {
          // Merge allAlts + both into one block to avoid duplicate headers
          const combinedAddl = [...allAltsAddl, ...dBothAddl]
          if (combinedAddl.length > 0) {
            hcContent.push(bup(dAllLabel))
            hcContent.push(emptyP())
            hcContent.push(...combinedAddl)
            hcContent.push(emptyP())
          }
        }
      } else if (dHasIvSection) {
        // Single alternative with IV
        const singleAlt = dAlts[0]
        const selectedClause = singleAlt
          ? data.hullClauses.find((c) => c.id === singleAlt.hullClauseId)
          : data.quotation.hullClauseId
            ? data.hullClauses.find((c) => c.id === data.quotation.hullClauseId)
            : null
        const dHmClauseId = singleAlt?.hullClauseId || data.quotation.hullClauseId
        // Dedup H&M conditions by hullConditionId (prefer alt-specific over null-scoped)
        const dHmCondsRaw = hc.filter(
          (qc) =>
            dHmClauseId &&
            dGetCondClauseId(qc) === dHmClauseId &&
            !(dIvClauseId && dGetCondClauseId(qc) === dIvClauseId)
        )
        const dHmConds: typeof dHmCondsRaw = []
        const dHmSeenIds = new Set<string>()
        for (const qc of dHmCondsRaw) {
          if (qc.alternativeId) {
            dHmSeenIds.add(qc.hullConditionId)
            dHmConds.push(qc)
          }
        }
        for (const qc of dHmCondsRaw) {
          if (!qc.alternativeId && !dHmSeenIds.has(qc.hullConditionId)) {
            dHmSeenIds.add(qc.hullConditionId)
            dHmConds.push(qc)
          }
        }
        dHmConds.sort((a, b) => {
          const da = data.allHullConditions.find((c) => c.id === a.hullConditionId)
          const db = data.allHullConditions.find((c) => c.id === b.hullConditionId)
          return parseFloat(da?.conditionNumber || '0') - parseFloat(db?.conditionNumber || '0')
        })

        if (selectedClause) {
          hcContent.push(bup('Hull and Machinery'))
          hcContent.push(emptyP())
          hcContent.push(np(selectedClause.description || selectedClause.name))
          hcContent.push(emptyP())
        } else {
          hcContent.push(bup('Hull and Machinery'))
          hcContent.push(emptyP())
        }
        if (dHmConds.length > 0) hcContent.push(makeCondTable(dHmConds))
        const dHmAddl = dRenderAddlForSection((b) => b.type === 'alt' || b.type === 'allAlts')
        if (dHmAddl.length > 0) {
          hcContent.push(emptyP())
          hcContent.push(...dHmAddl)
        }

        hcContent.push(emptyP())
        if (dSelectedIvClause) {
          hcContent.push(bup('Increased Value'))
          hcContent.push(emptyP())
          hcContent.push(np(dSelectedIvClause.description || dSelectedIvClause.name))
          hcContent.push(emptyP())
        } else {
          hcContent.push(bup('Increased Value'))
          hcContent.push(emptyP())
        }
        if (dIvConds.length > 0) hcContent.push(makeCondTable(dIvConds))
        const dIvAddl = dRenderAddlForSection((b) => b.type === 'iv')
        if (dIvAddl.length > 0) {
          hcContent.push(emptyP())
          hcContent.push(...dIvAddl)
        }

        const dBothAddl = dRenderAddlForSection((b) => b.type === 'both')
        if (dBothAddl.length > 0) {
          hcContent.push(emptyP())
          hcContent.push(bup('Applicable to both sections:'))
          hcContent.push(emptyP())
          hcContent.push(...dBothAddl)
        }
      } else {
        // Single alternative, no IV
        const singleAlt = dAlts[0]
        const selectedClause = singleAlt
          ? data.hullClauses.find((c) => c.id === singleAlt.hullClauseId)
          : data.quotation.hullClauseId
            ? data.hullClauses.find((c) => c.id === data.quotation.hullClauseId)
            : null
        if (selectedClause) {
          hcContent.push(np(selectedClause.description || selectedClause.name))
          hcContent.push(emptyP())
        }
        // Filter conditions to selected clause only, then deduplicate
        const dClauseId = singleAlt?.hullClauseId || data.quotation.hullClauseId
        const dClauseFilteredConds = dClauseId
          ? hc.filter((qc) => {
              const def = data.allHullConditions.find((c) => c.id === qc.hullConditionId)
              return def && def.hullClauseId === dClauseId
            })
          : hc
        const dCondMap = new Map<string, (typeof hc)[0]>()
        for (const qc of dClauseFilteredConds) {
          const existing = dCondMap.get(qc.hullConditionId)
          if (!existing || (qc.alternativeId && !existing.alternativeId)) {
            dCondMap.set(qc.hullConditionId, qc)
          }
        }
        const dDedupedConds = Array.from(dCondMap.values())
        dDedupedConds.sort((a, b) => {
          const da = data.allHullConditions.find((c) => c.id === a.hullConditionId)
          const db = data.allHullConditions.find((c) => c.id === b.hullConditionId)
          return parseFloat(da?.conditionNumber || '0') - parseFloat(db?.conditionNumber || '0')
        })
        if (dDedupedConds.length > 0) hcContent.push(makeCondTable(dDedupedConds))
        // Filter additional conditions by clause linkage
        const clauseId = dClauseId
        const filteredHa = ha.filter((qa) => {
          if (qa.__isCustom) return true
          const def = data.allHullAdditionalConditions.find(
            (c) => c.id === qa.hullAdditionalConditionId
          )
          if (!def) return false
          const linkedIds = def.hullClauseIds || []
          return linkedIds.length === 0 || !clauseId || linkedIds.includes(clauseId)
        })
        if (filteredHa.length > 0) {
          hcContent.push(emptyP())
          for (const qa of filteredHa) {
            const isCustom = qa.__isCustom
            const def = data.allHullAdditionalConditions.find(
              (c) => c.id === qa.hullAdditionalConditionId
            )
            if (!def && !isCustom) continue
            let condText = qa.textOverride || def?.text || ''
            if (def?.hasAmount && def.amountPlaceholder && qa.amount != null) {
              const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              condText = condText.replace(
                new RegExp(escaped, 'g'),
                formatCurrency(qa.amount, data.quotation.premiumCurrency || 'USD')
              )
            }
            condText = condText
              .replace(/\{currency\}/g, data.quotation.premiumCurrency || 'USD')
              .replace(
                /\{amount\}/g,
                qa.amount != null
                  ? formatCurrency(qa.amount, data.quotation.premiumCurrency || 'USD')
                  : ''
              )
            const scope = vesselScopeSuffix(qa.vesselScope, data.quotationVessels)
            const ttl = isCustom && qa.__customTitle ? `${qa.__customTitle} — ` : ''
            const isNewHullAddlInline =
              !isCustom &&
              origData &&
              !origHullAdditionalConditionIds.has(qa.hullAdditionalConditionId)
            hcContent.push(
              ...mpBullet(ttl + condText + scope, isNewHullAddlInline ? RED : undefined)
            )
          }
        }
      }
      // Custom conditions are merged into the additional-conditions flow above (see `ha`)
      rowMap.set('hullConditions', makeRow('Conditions', hcContent))
    }
  }

  // ---- Sum Insured / Interest (War) ----
  const dHasWarValues =
    data.quotation.agreedValue != null ||
    data.quotation.warExcessEnabled ||
    data.quotationVessels.some((v) => v.agreedValue != null && v.agreedValue > 0)
  if (data.quotation.quotationTypeCode === 'W' && dHasWarValues) {
    const dWCur = data.quotation.agreedValueCurrency || 'USD'
    if (data.quotation.warExcessEnabled) {
      const dIsS2Only = Boolean(data.quotation.warSection2Only)

      // Interest section
      // Same wording chain as the editor and the policy: field -> War Settings -> default
      const {
        section1: dS1Text,
        section2: dS2Text,
        combinedLimit: dCombinedTpl
      } = warSectionTexts(data.quotation, data.warSettings)
      if (dIsS2Only) {
        rowMap.set('interest', makeRow('Interest', [np(dS2Text)]))
      } else {
        rowMap.set(
          'interest',
          makeRow('Interest', [
            bup('Section 1'),
            np(dS1Text),
            emptyP(),
            bup('Section 2'),
            np(dS2Text)
          ])
        )
      }

      const dExcessAmt = data.quotation.warExcessAmount || 0
      // Section 2 amount of one vessel (its own figure, else the quotation's)
      const dS2Of = (qv: QuotationVessel | undefined): number =>
        qv?.warExcessAmount ?? data.quotation.warExcessAmount ?? 0
      if (dIsS2Only) {
        // Section 2 only: "USD X in excess of USD Y primary war P&I risks"
        const limContent: (Paragraph | Table)[] = []
        for (const qv of data.quotationVessels) {
          const vi = getVesselInfo(qv, data.allVessels, data.flagStates)
          const primaryAmt = qv.agreedValue ?? data.quotation.agreedValue ?? 0
          if (data.quotationVessels.length > 1) limContent.push(bp(vi.name))
          limContent.push(
            np(
              `${formatCurrency(dS2Of(qv), dWCur)} in excess of ${formatCurrency(primaryAmt, dWCur)} primary war P&I risks.`
            )
          )
        }
        rowMap.set('sumInsured', makeRow('Sum Insured / Limits', limContent))
      } else {
        // Sum Insured / Limits — Section 1
        const limContent: (Paragraph | Table)[] = [bup('Section 1')]
        if (data.quotationVessels.length > 1) {
          // Per-vessel table (name + amount) — only meaningful with multiple vessels
          const nameW = Math.round(BODY_W * 0.55)
          const amtW = BODY_W - nameW
          const s1Rows = data.quotationVessels.map((qv) => {
            const vi = getVesselInfo(qv, data.allVessels, data.flagStates)
            const s1Amt = qv.agreedValue ?? data.quotation.agreedValue ?? 0
            return new TableRow({
              children: [
                new TableCell({
                  borders: noBorders(),
                  width: { size: nameW, type: WidthType.DXA },
                  children: [np(vi.name)]
                }),
                new TableCell({
                  borders: noBorders(),
                  width: { size: amtW, type: WidthType.DXA },
                  children: [np(formatCurrency(s1Amt, dWCur))]
                })
              ]
            })
          })
          limContent.push(
            new Table({
              width: { size: BODY_W, type: WidthType.DXA },
              columnWidths: [nameW, amtW],
              layout: TableLayoutType.FIXED,
              rows: s1Rows
            })
          )
        } else {
          // Single vessel: just the Section 1 amount (vessel name is redundant here)
          const qv0 = data.quotationVessels[0]
          const s1Amt = qv0?.agreedValue ?? data.quotation.agreedValue ?? 0
          limContent.push(np(formatCurrency(s1Amt, dWCur)))
        }
        limContent.push(emptyP(), bup('Section 2'))
        // Each vessel's own Section 2 amount; a per-vessel list when they differ
        const dS2Amounts = data.quotationVessels.map((qv) => dS2Of(qv))
        const dS2Same = dS2Amounts.length <= 1 || dS2Amounts.every((a) => a === dS2Amounts[0])
        const dS2Common = dS2Amounts.length > 0 ? dS2Amounts[0] : dExcessAmt
        if (dS2Same) {
          limContent.push(np(formatCurrency(dS2Common, dWCur)))
          limContent.push(emptyP())
          limContent.push(np(dCombinedTpl.replace(/\{amount\}/g, formatCurrency(dS2Common, dWCur))))
        } else {
          for (const qv of data.quotationVessels) {
            const vi = getVesselInfo(qv, data.allVessels, data.flagStates)
            limContent.push(np(`${vi.name}: ${formatCurrency(dS2Of(qv), dWCur)}`))
          }
          limContent.push(emptyP())
          for (const qv of data.quotationVessels) {
            const vi = getVesselInfo(qv, data.allVessels, data.flagStates)
            limContent.push(
              np(
                `${vi.name}: ${dCombinedTpl.replace(/\{amount\}/g, formatCurrency(dS2Of(qv), dWCur))}`
              )
            )
          }
        }
        rowMap.set('sumInsured', makeRow('Sum Insured / Limits', limContent))
      }
    } else if (data.quotationVessels.length > 1) {
      // Multi-vessel without excess — table of per-vessel amounts
      const nameW = Math.round(BODY_W * 0.55)
      const amtW = BODY_W - nameW
      const siRows = data.quotationVessels.map((qv) => {
        const vi = getVesselInfo(qv, data.allVessels, data.flagStates)
        const amt = qv.agreedValue ?? data.quotation.agreedValue ?? 0
        return new TableRow({
          children: [
            new TableCell({
              borders: noBorders(),
              width: { size: nameW, type: WidthType.DXA },
              children: [np(vi.name)]
            }),
            new TableCell({
              borders: noBorders(),
              width: { size: amtW, type: WidthType.DXA },
              children: [np(formatCurrency(amt, dWCur))]
            })
          ]
        })
      })
      rowMap.set(
        'sumInsured',
        makeRow('Sum Insured', [
          new Table({
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [nameW, amtW],
            layout: TableLayoutType.FIXED,
            rows: siRows
          })
        ])
      )
    } else {
      rowMap.set(
        'sumInsured',
        makeRow('Sum Insured', [bp(formatCurrency(data.quotation.agreedValue, dWCur))])
      )
    }
  }

  // ---- War Conditions ----
  {
    const wc = data.warConditions
    if (wc.length > 0) {
      const resolveWarText = (text: string): string => {
        if (!data.warSettings) return text
        return text
          .replace(/\{jwla_code\}/g, data.warSettings.jwlaCode)
          .replace(/\{jwla_date\}/g, data.warSettings.jwlaDate)
          .replace(/\{tc_text\}/g, data.warSettings.tcText)
      }
      const wcContent: Paragraph[] = []
      for (const qc of wc) {
        const def = data.allWarConditions.find((c) => c.id === qc.warConditionId)
        if (!def) continue
        const text = resolveWarText(qc.textOverride || def.text)
        const scope = vesselScopeSuffix(qc.vesselScope, data.quotationVessels)
        const isNewWarCond = origData && !origWarConditionIds.has(qc.warConditionId)
        wcContent.push(bulletP(text + scope, isNewWarCond ? RED : undefined))
      }
      // T&C line
      if (data.warSettings?.tcText) {
        wcContent.push(emptyP())
        wcContent.push(np(data.warSettings.tcText))
      }
      rowMap.set('warConditions', makeRow('Conditions', wcContent))
    }
  }

  // ---- War Trading Warranty ----
  if (data.quotation.quotationTypeCode === 'W' && data.quotation.tradingWarrantyIntro) {
    rowMap.set('warTrading', makeRow('Trading Warranty', [np(data.quotation.tradingWarrantyIntro)]))
  }

  // ---- Trading Warranty (not for War — War uses warTrading; not for Cargo) ----
  if (data.quotation.quotationTypeCode !== 'W' && data.quotation.quotationTypeCode !== 'C') {
    const wq = data.quotation
    const tradContent: (Paragraph | Table)[] = []
    const wExcCountries = data.excludedCountries.filter((c) => c.listType === 'excluded')
    const wDdqListStr = [...ddqCountries]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => c.name)
      .join(', ')
    // Compare trading intro text with original
    const tradIntroChanged =
      origData && wq.tradingWarrantyIntro !== origData.quotation.tradingWarrantyIntro
    // Compare excluded countries lists
    const origExcCountryNames = new Set(
      (origData?.excludedCountries || [])
        .filter((c) => c.listType === 'excluded')
        .map((c) => c.name)
    )
    void (origData?.excludedCountries || []).filter((c) => c.listType === 'ddq') // DDQ countries not compared individually
    const numP = (text: string, level: number, color?: string): Paragraph =>
      new Paragraph({
        numbering: { reference: 'trading-numbered', level },
        spacing: { before: level === 0 ? 120 : 0, after: 80, line: 240, lineRule: 'auto' as const },
        children: [new TextRun({ text, size: 22, font: 'Arial', color: color || '000000' })]
      })
    // Per-vessel trading intros (or single shared intro). Separate blocks with a LEADING blank line
    // (not trailing) — the following section (e.g. "Excluding …") adds its own leading emptyP, so a
    // trailing one here produced a double gap before it.
    const dPerVesselIntros = data.tradingIntros.filter(
      (ti) => ti.vesselScope && ti.vesselScope.length > 0
    )
    if (dPerVesselIntros.length > 0) {
      let dFirstIntro = true
      for (const ti of dPerVesselIntros) {
        const vesselNames = (ti.vesselScope || [])
          .map((vid) => {
            const v = data.quotationVessels.find((qv) => qv.id === vid)
            return v ? `M/V ${(v.name || v.vesselLabel).toUpperCase()}` : ''
          })
          .filter(Boolean)
        if (!dFirstIntro) tradContent.push(emptyP())
        dFirstIntro = false
        if (vesselNames.length > 0) tradContent.push(bup(vesselNames.join(' and ') + ':'))
        tradContent.push(...mp(ti.text))
      }
      const dOverrideVIds = new Set(dPerVesselIntros.flatMap((ti) => ti.vesselScope || []))
      const dSharedVessels = data.quotationVessels.filter((v) => !dOverrideVIds.has(v.id))
      if (dSharedVessels.length > 0 && wq.tradingWarrantyIntro) {
        if (!dFirstIntro) tradContent.push(emptyP())
        if (data.quotationVessels.length > 1) {
          const names = dSharedVessels
            .map((v) => `M/V ${(v.name || v.vesselLabel).toUpperCase()}`)
            .join(' and ')
          tradContent.push(bup(names + ':'))
        }
        tradContent.push(...mp(wq.tradingWarrantyIntro, tradIntroChanged ? RED : undefined))
      }
    } else if (wq.tradingWarrantyIntro) {
      tradContent.push(...mp(wq.tradingWarrantyIntro, tradIntroChanged ? RED : undefined))
    }
    if (wq.tradingCustomMode && wq.tradingCustomWording) {
      // Custom mode: output custom wording instead of numbered paragraphs
      const customWordingChanged =
        origData && wq.tradingCustomWording !== origData.quotation.tradingCustomWording
      tradContent.push(emptyP())
      tradContent.push(...mp(wq.tradingCustomWording, customWordingChanged ? RED : undefined))
    } else {
      // Standard mode: numbered paragraphs
      if (wq.tradingCustomText) {
        const customTextChanged =
          origData && wq.tradingCustomText !== origData.quotation.tradingCustomText
        tradContent.push(emptyP())
        tradContent.push(...mp(wq.tradingCustomText, customTextChanged ? RED : undefined))
      }
      if (wq.tradingShowExcluded !== false && wExcCountries.length > 0) {
        // Highlight if excluded countries list changed
        const excCountriesChanged =
          origData &&
          (wExcCountries.length !== origExcCountryNames.size ||
            wExcCountries.some((c) => !origExcCountryNames.has(c.name)))
        tradContent.push(emptyP())
        tradContent.push(
          np(
            'Excluding ' + wExcCountries.map((c) => c.name).join(', ') + '.',
            excCountriesChanged ? RED : undefined
          )
        )
      }
      if (wq.tradingShowDdqList && ddqCountries.length > 0) {
        let ddqIntroText = stripHtml(
          st(data, 'ddqCountriesIntro') ||
            'Due Diligence Questionnaire required for trading with the following countries:'
        )
        const hasPh = ddqIntroText.includes('{ddq_countries}')
        if (hasPh) {
          ddqIntroText = ddqIntroText.replace(/\{ddq_countries\}/g, wDdqListStr)
          tradContent.push(emptyP())
          tradContent.push(numP(ddqIntroText, 0))
        } else {
          tradContent.push(emptyP())
          tradContent.push(numP(ddqIntroText, 0))
          tradContent.push(
            new Paragraph({
              spacing: { after: 80, line: 240, lineRule: 'auto' as const },
              indent: { left: 720 },
              children: [
                new TextRun({
                  text: 'Excluding ' + wDdqListStr + '.',
                  size: 22,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          )
        }
      }
      if (wq.tradingShowDdqWarranties) {
        const intro = st(data, 'tradingConditionA')
        if (intro) tradContent.push(numP(stripHtml(intro), 0))
        const condKeys: (keyof PISectionTexts)[] = [
          'tradingConditionB',
          'tradingConditionC',
          'tradingConditionD',
          'tradingConditionE',
          'tradingConditionF',
          'tradingConditionG'
        ]
        for (const key of condKeys) {
          const txt = st(data, key)
          if (txt)
            tradContent.push(
              new Paragraph({
                numbering: { reference: 'trading-numbered', level: 1 },
                spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                children: [
                  new TextRun({ text: stripHtml(txt), size: 22, font: 'Arial', color: '000000' })
                ]
              })
            )
        }
      }
      if (wq.tradingShowIsrael && st(data, 'tradingIsrael')) {
        tradContent.push(numP(stripHtml(st(data, 'tradingIsrael')), 0))
      }
    }
    if (tradContent.length > 0) rowMap.set('trading', makeRow('Trading Warranty', tradContent))
  }

  // ---- Warranties (not for Cargo) ----
  if (data.quotation.quotationTypeCode !== 'C') {
    const warContent: (Paragraph | Table)[] = []
    const dPiMultiAltW = data.piAlternatives.length > 1

    // Export ALL selected warranties regardless of typeScope
    const renderWarBullets = (
      warIds: string[],
      customs: QuotationCustomWarranty[]
    ): Paragraph[] => {
      const paras: Paragraph[] = []
      for (const wid of warIds) {
        const w = data.allWarranties.find((ww) => ww.id === wid)
        if (!w) continue
        const isNewWar = origData && !origWarrantyIds.has(wid)
        const warColor = isNewWar ? RED : undefined
        const wVesselScope = data.warrantyVesselScopes[wid]
        for (const entry of resolveIacsWarranty(w.text, wVesselScope, data)) {
          paras.push(
            bulletP(
              entry.text + vesselScopeSuffix(entry.vesselScope, data.quotationVessels),
              warColor
            )
          )
        }
      }
      for (const cw of customs) {
        const isNewCW = origData && !origCustomWarrantyTexts.has(cw.text)
        const cwColor = isNewCW ? RED : undefined
        for (const entry of resolveIacsWarranty(cw.text, cw.vesselScope, data)) {
          paras.push(
            ...bulletLinesP(
              entry.text + vesselScopeSuffix(entry.vesselScope, data.quotationVessels),
              cwColor
            )
          )
        }
      }
      return paras
    }

    // Render removed warranties (from original but not in current) as strikethrough red
    const renderRemovedWarranties = (): Paragraph[] => {
      if (!origData) return []
      const paras: Paragraph[] = []
      const currentWarIds = idSet(data.selectedWarrantyIds)
      for (const wid of origData.selectedWarrantyIds) {
        if (currentWarIds.has(wid)) continue
        const w = origData.allWarranties.find((ww) => ww.id === wid)
        if (w) paras.push(strikeP(w.text))
      }
      const currentCWTexts = new Set(data.customWarranties.map((cw) => cw.text))
      for (const cw of origData.customWarranties) {
        if (!currentCWTexts.has(cw.text)) paras.push(strikeP(cw.text))
      }
      return paras
    }

    // Render survey warranties as bullet paragraphs (not for War quotations)
    const dIsWar = data.quotation.quotationTypeCode === 'W'
    const renderSurveyWarBullets = (items: typeof data.surveyWarranties): Paragraph[] => {
      if (dIsWar) return []
      return items.flatMap((sw) => {
        const isNewSW = origData && !origSurveyWarrantyTexts.has(sw.text)
        return bulletLinesP(
          sw.text + vesselScopeSuffix(sw.vesselScope, data.quotationVessels),
          isNewSW ? RED : undefined
        )
      })
    }

    if (dPiMultiAltW) {
      const sharedWarIds = data.selectedWarrantyIds.filter((id) => !data.warrantyAltIds[id])
      const sharedCustom = sortedWordCustom.filter((cw) => !cw.alternativeId)
      const sharedSurveyW = data.surveyWarranties.filter((sw) => !sw.alternativeId)
      warContent.push(...renderWarBullets(sharedWarIds, sharedCustom))
      warContent.push(...renderSurveyWarBullets(sharedSurveyW))
      for (let altIdx = 0; altIdx < data.piAlternatives.length; altIdx++) {
        const alt = data.piAlternatives[altIdx]
        const altWarIds = data.selectedWarrantyIds.filter(
          (id) => data.warrantyAltIds[id] === alt.id
        )
        const altCustom = sortedWordCustom.filter((cw) => cw.alternativeId === alt.id)
        const altSurveyW = data.surveyWarranties.filter((sw) => sw.alternativeId === alt.id)
        if (altWarIds.length > 0 || altCustom.length > 0 || altSurveyW.length > 0) {
          warContent.push(emptyP())
          warContent.push(
            bup(`Additional Warranties Applicable to ${alt.label || `Alternative ${altIdx + 1}`}:`)
          )
          warContent.push(...renderWarBullets(altWarIds, altCustom))
          warContent.push(...renderSurveyWarBullets(altSurveyW))
        }
      }
    } else {
      warContent.push(...renderWarBullets(data.selectedWarrantyIds, sortedWordCustom))
      // Survey warranties after regular warranties
      if (data.surveyWarranties.length > 0) {
        warContent.push(...renderSurveyWarBullets(data.surveyWarranties))
      }
    }

    // Render removed warranties (from original but not in current)
    const removedWars = renderRemovedWarranties()
    if (removedWars.length > 0) warContent.push(...removedWars)

    // Only build the Warranties section when there is at least one actual warranty
    // item (selected/custom/survey, or a removed one shown in a renewal diff). The
    // standard additional/breach/note texts must NOT create the section on their own.
    const hasWarrantyItems = warContent.length > 0
    if (hasWarrantyItems) {
      if (st(data, 'warrantiesAdditionalText')) {
        warContent.push(emptyP())
        warContent.push(...mp(st(data, 'warrantiesAdditionalText')))
      }
      if (st(data, 'warrantiesBreach')) {
        warContent.push(emptyP())
        warContent.push(...mp(st(data, 'warrantiesBreach')))
      }
      if (st(data, 'warrantiesNote')) {
        warContent.push(emptyP())
        warContent.push(...mp(st(data, 'warrantiesNote')))
      }
      rowMap.set('warranties', makeRow('Warranties', warContent))
    }
  }

  // ---- Deductibles ----
  if (data.deductibles.length > 0 || data.textDeductibles.length > 0) {
    const dedContent: (Paragraph | Table)[] = []
    const dedAmtW = Math.round(BODY_W * 0.2)
    const dedDescW = BODY_W - dedAmtW

    const makeDedTable = (deds: QuotationDeductible[]): Table => {
      const dedRows: TableRow[] = []
      for (const d of deds) {
        const dScope = vesselScopeSuffix(d.vesselScope, data.quotationVessels)
        const isNewDed = origData && d.piDeductibleId && !origDeductiblePiIds.has(d.piDeductibleId)
        // Also check if amount changed for existing deductibles
        const origDed =
          origData && d.piDeductibleId
            ? origData.deductibles.find((od) => od.piDeductibleId === d.piDeductibleId)
            : null
        const amountChanged = origDed && origDed.amount !== d.amount
        const dedColor = isNewDed || amountChanged ? RED : '000000'
        const mainDesc = replaceDedPlaceholders(d.description, d.currency, d.secondaryAmount)
        // In-scope vessels for this deductible (no scope = all vessels)
        const dInScope = data.quotationVessels.filter(
          (v) => !d.vesselScope || d.vesselScope.length === 0 || d.vesselScope.includes(v.id)
        )
        // Group the in-scope vessels by their effective (primary, secondary) amount. This keeps
        // vessels that use the base amount (no explicit override) in the export, and collapses
        // vessels sharing the same amount into a single row instead of dropping them.
        const dHasPerVessel =
          dInScope.length > 0 &&
          dInScope.some(
            (v) =>
              (d.vesselAmounts && d.vesselAmounts[v.id] != null) ||
              (d.vesselSecondaryAmounts && d.vesselSecondaryAmounts[v.id] != null)
          )
        if (dHasPerVessel) {
          const groups: { amt: number; sec: number | null; vessels: QuotationVessel[] }[] = []
          for (const v of dInScope) {
            const amt = d.vesselAmounts?.[v.id] ?? d.amount
            const sec = d.vesselSecondaryAmounts?.[v.id] ?? d.secondaryAmount ?? null
            let g = groups.find((x) => x.amt === amt && x.sec === sec)
            if (!g) {
              g = { amt, sec, vessels: [] }
              groups.push(g)
            }
            g.vessels.push(v)
          }
          const groupSuffix = (vessels: QuotationVessel[]): string => {
            if (vessels.length === data.quotationVessels.length) return ''
            const names = vessels.map((v) => (v.name || v.vesselLabel).toUpperCase())
            return names.length === 1 ? ` (M/V ${names[0]})` : ` (${names.join(', ')})`
          }
          for (const g of groups) {
            const gColor = isNewDed || (origDed && origDed.amount !== g.amt) ? RED : '000000'
            const suffix = groupSuffix(g.vessels)
            const gMainDesc = replaceDedPlaceholders(d.description, d.currency, g.sec)
            dedRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: dedAmtW, type: WidthType.DXA },
                    borders: noBorders(),
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: formatCurrency(g.amt, d.currency),
                            size: 22,
                            font: 'Arial',
                            color: gColor
                          })
                        ]
                      })
                    ]
                  }),
                  new TableCell({
                    width: { size: dedDescW, type: WidthType.DXA },
                    borders: noBorders(),
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: `${gMainDesc}${suffix}`,
                            size: 22,
                            font: 'Arial',
                            color: gColor
                          })
                        ]
                      })
                    ]
                  })
                ]
              })
            )
            if (d.secondaryDescription) {
              const secDesc = replaceDedPlaceholders(d.secondaryDescription, d.currency, g.sec)
              dedRows.push(
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: dedAmtW, type: WidthType.DXA },
                      borders: noBorders(),
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: g.sec != null ? formatCurrency(g.sec, d.currency) : '',
                              size: 22,
                              font: 'Arial',
                              color: gColor
                            })
                          ]
                        })
                      ]
                    }),
                    new TableCell({
                      width: { size: dedDescW, type: WidthType.DXA },
                      borders: noBorders(),
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: `${secDesc}${suffix}`,
                              size: 22,
                              font: 'Arial',
                              color: gColor
                            })
                          ]
                        })
                      ]
                    })
                  ]
                })
              )
            }
          }
        } else {
          const dedAmtRuns: TextRun[] = [
            new TextRun({
              text: formatCurrency(d.amount, d.currency),
              size: 22,
              font: 'Arial',
              color: dedColor
            })
          ]
          if (showsPrevious(d.previousAmount, d.amount)) {
            dedAmtRuns.push(
              new TextRun({
                text: ` (previously ${formatCurrency(d.previousAmount, d.currency)})`,
                size: 20,
                font: 'Arial',
                color: RED
              })
            )
          }
          dedRows.push(
            new TableRow({
              children: [
                new TableCell({
                  width: { size: dedAmtW, type: WidthType.DXA },
                  borders: noBorders(),
                  children: [new Paragraph({ children: dedAmtRuns })]
                }),
                new TableCell({
                  width: { size: dedDescW, type: WidthType.DXA },
                  borders: noBorders(),
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: mainDesc + dScope,
                          size: 22,
                          font: 'Arial',
                          color: dedColor
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          )
          if (d.secondaryDescription) {
            const secDesc = replaceDedPlaceholders(
              d.secondaryDescription,
              d.currency,
              d.secondaryAmount
            )
            const secAmtRuns: TextRun[] = [
              new TextRun({
                text:
                  d.secondaryAmount != null ? formatCurrency(d.secondaryAmount, d.currency) : '',
                size: 22,
                font: 'Arial',
                color: dedColor
              })
            ]
            if (showsPrevious(d.previousSecondaryAmount, d.secondaryAmount)) {
              secAmtRuns.push(
                new TextRun({
                  text: ` (previously ${formatCurrency(d.previousSecondaryAmount, d.currency)})`,
                  size: 20,
                  font: 'Arial',
                  color: RED
                })
              )
            }
            dedRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: dedAmtW, type: WidthType.DXA },
                    borders: noBorders(),
                    children: [new Paragraph({ children: secAmtRuns })]
                  }),
                  new TableCell({
                    width: { size: dedDescW, type: WidthType.DXA },
                    borders: noBorders(),
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: secDesc, size: 22, font: 'Arial', color: dedColor })
                        ]
                      })
                    ]
                  })
                ]
              })
            )
          }
        }
      }
      return new Table({
        width: { size: BODY_W, type: WidthType.DXA },
        columnWidths: [dedAmtW, dedDescW],
        layout: TableLayoutType.FIXED,
        rows: dedRows
      })
    }

    const dPiMultiAltD = data.piAlternatives.length > 1 && hasAltScoping(data.deductibles)

    const dDedAggText = data.quotation.deductibleAggregateEnabled
      ? data.quotation.deductibleAggregateText || st(data, 'deductiblesAggregate') || ''
      : ''

    if (dPiMultiAltD) {
      const sharedDeds = data.deductibles.filter((d) => !d.alternativeId)
      if (sharedDeds.length > 0) {
        dedContent.push(makeDedTable(sharedDeds))
        dedContent.push(emptyP())
      }
      if (dDedAggText) {
        dedContent.push(...mp(dDedAggText))
        dedContent.push(emptyP())
      }
      for (const alt of data.piAlternatives) {
        const altDeds = data.deductibles.filter((d) => d.alternativeId === alt.id)
        if (altDeds.length > 0) {
          dedContent.push(
            bup(
              `Additional Deductibles applicable to ${alt.label || `Alternative ${data.piAlternatives.indexOf(alt) + 1}`}:`
            )
          )
          dedContent.push(makeDedTable(altDeds))
          dedContent.push(emptyP())
        }
      }
    } else if (data.deductibles.length > 0) {
      dedContent.push(makeDedTable(data.deductibles))
      dedContent.push(emptyP())
      if (dDedAggText) {
        dedContent.push(...mp(dDedAggText))
        dedContent.push(emptyP())
      }
    }

    const dPiMultiAltTD = data.piAlternatives.length > 1 && hasAltScoping(data.textDeductibles)
    if (dPiMultiAltTD) {
      const sharedTds = data.textDeductibles.filter((td) => !td.alternativeId)
      for (const td of sharedTds) {
        const tdColor = origData && !origTextDeductibleTexts.has(td.text) ? RED : undefined
        dedContent.push(emptyP())
        dedContent.push(
          ...mp(td.text + vesselScopeSuffix(td.vesselScope, data.quotationVessels), tdColor)
        )
      }
      for (const alt of data.piAlternatives) {
        const altTds = data.textDeductibles.filter((td) => td.alternativeId === alt.id)
        if (altTds.length > 0) {
          dedContent.push(emptyP())
          dedContent.push(
            bup(
              `Applicable to ${alt.label || `Alternative ${data.piAlternatives.indexOf(alt) + 1}`}:`
            )
          )
          for (const td of altTds) {
            const tdColor = origData && !origTextDeductibleTexts.has(td.text) ? RED : undefined
            dedContent.push(
              ...mp(td.text + vesselScopeSuffix(td.vesselScope, data.quotationVessels), tdColor)
            )
          }
        }
      }
    } else {
      for (const td of data.textDeductibles) {
        const tdColor = origData && !origTextDeductibleTexts.has(td.text) ? RED : undefined
        dedContent.push(
          ...mp(td.text + vesselScopeSuffix(td.vesselScope, data.quotationVessels), tdColor)
        )
      }
    }
    if (st(data, 'deductiblesAdditionalText')) {
      dedContent.push(emptyP())
      dedContent.push(...mp(st(data, 'deductiblesAdditionalText')))
    }
    rowMap.set('deductibles', makeRow('Deductibles', dedContent))
  }

  // ---- Exclusions ----
  if (exclusionTexts.length > 0) {
    const dPiMultiAltEx = data.piAlternatives.length > 1
    if (dPiMultiAltEx) {
      const exclContent: (Paragraph | Table)[] = []
      const allExclItems: { text: string; altId: string | null; exclId: string | null }[] = []
      for (const se of data.selectedExclusions) {
        const eScope = vesselScopeSuffix(se.vesselScope, data.quotationVessels)
        const t = se.customText
          ? se.customText + eScope
          : se.piExclusionId
            ? (data.allExclusions.find((e) => e.id === se.piExclusionId)?.text || '') + eScope
            : ''
        if (t)
          allExclItems.push({
            text: t,
            altId: se.alternativeId || null,
            exclId: se.piExclusionId || null
          })
      }
      for (const ce of data.customExclusions) {
        const ceScope = vesselScopeSuffix(ce.vesselScope, data.quotationVessels)
        allExclItems.push({
          text: ce.text + ceScope,
          altId: ce.alternativeId || null,
          exclId: null
        })
      }
      // Find common exclusions (same piExclusionId in all alternatives)
      const dAltIds = data.piAlternatives.map((a) => a.id)
      const dExclByAlt = new Map<string, Set<string>>()
      for (const item of allExclItems) {
        if (item.exclId && item.altId) {
          if (!dExclByAlt.has(item.exclId)) dExclByAlt.set(item.exclId, new Set())
          dExclByAlt.get(item.exclId)!.add(item.altId)
        }
      }
      const dCommonExclIds = new Set<string>()
      for (const [exclId, alts] of dExclByAlt) {
        if (dAltIds.every((aid) => alts.has(aid))) dCommonExclIds.add(exclId)
      }
      // Shared (null alt) + common exclusions
      const dSharedItems = allExclItems.filter((e) => !e.altId)
      const dSharedExclIds = new Set(dSharedItems.filter((e) => e.exclId).map((e) => e.exclId!))
      const dCommonItems = allExclItems.filter(
        (e) =>
          e.exclId &&
          dCommonExclIds.has(e.exclId) &&
          !dSharedExclIds.has(e.exclId) &&
          e.altId === dAltIds[0]
      )
      const dBaseItems = [...dSharedItems, ...dCommonItems]
      if (dBaseItems.length > 0) {
        exclContent.push(
          ...dBaseItems.map((e) => {
            const isNewExcl =
              origData && e.exclId
                ? !origExclusionPiIds.has(e.exclId)
                : origData && !e.exclId
                  ? !origCustomExclusionTexts.has(e.text)
                  : false
            return bulletP(e.text, isNewExcl ? RED : undefined)
          })
        )
      }
      // Per-alternative additional exclusions
      for (const alt of data.piAlternatives) {
        const altOnly = allExclItems.filter(
          (e) =>
            e.altId === alt.id &&
            (!e.exclId || (!dCommonExclIds.has(e.exclId) && !dSharedExclIds.has(e.exclId)))
        )
        if (altOnly.length > 0) {
          exclContent.push(emptyP())
          exclContent.push(
            bup(
              `Additional exclusions applicable to ${alt.label || `Alternative ${data.piAlternatives.indexOf(alt) + 1}`}:`
            )
          )
          exclContent.push(
            ...altOnly.map((e) => {
              const isNewExcl =
                origData && e.exclId
                  ? !origExclusionPiIds.has(e.exclId)
                  : origData && !e.exclId
                    ? !origCustomExclusionTexts.has(e.text)
                    : false
              return bulletP(e.text, isNewExcl ? RED : undefined)
            })
          )
        }
      }
      // Render removed exclusions from original
      if (origData) {
        const currentExclPiIds = idSet(
          data.selectedExclusions.filter((e) => e.piExclusionId).map((e) => e.piExclusionId!)
        )
        const currentCustomExclTexts = new Set(data.customExclusions.map((ce) => ce.text))
        for (const oe of origData.selectedExclusions) {
          if (oe.piExclusionId && !currentExclPiIds.has(oe.piExclusionId)) {
            const def = origData.allExclusions.find((e) => e.id === oe.piExclusionId)
            if (def) exclContent.push(strikeP(def.text))
          }
        }
        for (const oce of origData.customExclusions) {
          if (!currentCustomExclTexts.has(oce.text)) exclContent.push(strikeP(oce.text))
        }
      }
      rowMap.set('exclusions', makeRow('Exclusions', exclContent))
    } else {
      // Simple exclusion rendering with change highlighting
      const exclParas = exclusionTexts.map((t) => {
        // Check if this text is new (not in original exclusion texts)
        if (!origData) return bulletP(t)
        const origExclTexts = getExclusionTexts(origData)
        return bulletP(t, origExclTexts.includes(t) ? undefined : RED)
      })
      // Add removed exclusion texts
      if (origData) {
        const origExclTexts = getExclusionTexts(origData)
        for (const ot of origExclTexts) {
          if (!exclusionTexts.includes(ot)) exclParas.push(strikeP(ot))
        }
      }
      rowMap.set('exclusions', makeRow('Exclusions', exclParas))
    }
  }

  // ---- Sanctions ----
  {
    const wordSanctionsText = getSanctionsText(data)
    if (wordSanctionsText) {
      const origSanctionsText = origData ? getSanctionsText(origData) : null
      const sanctionsChanged = origData && origSanctionsText !== wordSanctionsText
      rowMap.set(
        'sanctions',
        makeRow(
          'Sanction Limitation and Exclusion Clause',
          mp(wordSanctionsText, sanctionsChanged ? RED : undefined)
        )
      )
    }
  }

  // ---- Subjectivities ----
  if (data.subjectivities.length > 0) {
    const subjContent: (Paragraph | Table)[] = []
    const subjIntroDocx = st(data, 'subjectivitiesIntro')
    if (subjIntroDocx) {
      const sDays = data.subjectivityDays ?? 0
      const sTiming = sDays === 0 ? 'prior inception' : `within ${sDays} days`
      let sIntroFixed = subjIntroDocx
      if (sIntroFixed.includes('{subjectivity_days}')) {
        sIntroFixed = sIntroFixed.replace(/\{subjectivity_days\}/g, sTiming)
      } else {
        sIntroFixed = sIntroFixed
          .replace(/within \d+ days?\s*(of|prior)?\s*inception/i, sTiming)
          .replace(/prior\s+inception/i, sTiming)
      }
      subjContent.push(...mp(sIntroFixed))
    }
    for (const s of data.subjectivities) {
      const isNewSubj =
        origData && s.piSubjectivityId && !origSubjectivityPiIds.has(s.piSubjectivityId)
      const isNewCustomSubj =
        origData && s.isCustom && !(origData.subjectivities || []).some((os) => os.text === s.text)
      const subjColor = isNewSubj || isNewCustomSubj ? RED : undefined
      subjContent.push(
        bulletP(s.text + vesselScopeSuffix(s.vesselScope, data.quotationVessels), subjColor)
      )
    }
    // Render removed subjectivities
    if (origData) {
      const currentSubjPiIds = new Set(
        data.subjectivities.filter((s) => s.piSubjectivityId).map((s) => s.piSubjectivityId!)
      )
      const currentSubjTexts = new Set(data.subjectivities.map((s) => s.text))
      for (const os of origData.subjectivities) {
        if (os.piSubjectivityId && !currentSubjPiIds.has(os.piSubjectivityId)) {
          strikeP(os.text) && subjContent.push(strikeP(os.text))
        } else if (os.isCustom && !currentSubjTexts.has(os.text)) {
          subjContent.push(strikeP(os.text))
        }
      }
    }
    if (st(data, 'subjectivitiesNote')) {
      subjContent.push(emptyP())
      subjContent.push(...mp(st(data, 'subjectivitiesNote')))
    }
    rowMap.set('subjectivities', makeRow('Subjectivities', subjContent))
  }

  // ---- Premium ----
  {
    const premContent: (Paragraph | Table)[] = []
    const wq = data.quotation
    // Conditional discounts (granted later) print their wording but never reduce the premium
    const wDeducted = data.discounts.filter((d) => !d.excludeFromPremium)
    const wHasDiscount = wq.ncbEnabled || wq.upccEnabled || wDeducted.length > 0
    // Only apply a discount when its feature is enabled — a disabled NCB/UPCC can still carry a
    // leftover percent/amount in the DB, which must NOT reduce the payable premium.
    const wNcbType = wq.ncbDiscountType || 'percentage'
    const wNcbPct = wq.ncbEnabled ? wq.ncbDiscountPercent || 0 : 0
    const wNcbFixedAmt = wq.ncbEnabled ? wq.ncbDiscountAmount || 0 : 0
    const wUpccType = wq.upccDiscountType || 'percentage'
    const wUpccPct = wq.upccEnabled ? wq.upccDiscountPercent || 0 : 0
    const wUpccFixedAmt = wq.upccEnabled ? wq.upccDiscountAmount || 0 : 0
    // Apply the generic per-quotation discounts sequentially (after NCB/UPCC)
    const wApplyExtra = (amt: number): number => {
      let r = amt
      for (const d of wDeducted) {
        if (d.discountType === 'amount') r -= d.amount || 0
        else r -= (r * (d.percent || 0)) / 100
      }
      return r
    }
    const wComputePayable = (tech: number, vessel?: QuotationVessel): number => {
      const ncbDed = vessel?.ncbExcluded
        ? 0
        : wNcbType === 'amount'
          ? wNcbFixedAmt
          : (tech * (wq.ncbEnabled ? ncbPercentFor(wq, vessel) : 0)) / 100
      const afterNcb = tech - ncbDed
      // A vessel can have its own UPCC rate
      const upccDed = vessel?.upccExcluded
        ? 0
        : wUpccType === 'amount'
          ? wUpccFixedAmt
          : (afterNcb * (wq.upccEnabled ? upccPercentFor(wq, vessel) : 0)) / 100
      return wApplyExtra(afterNcb - upccDed)
    }
    // Increased Value after NCB, UPCC and discounts (a fixed amount comes off H&M only)
    const wIvPayable = quotationIvPayable(
      wq.ivPremiumAmount || 0,
      wq,
      data.quotationVessels,
      data.discounts
    )
    const wIsMultiVessel = data.quotationVessels.length >= 2
    // Hull quotes with alternatives price per alternative, not per vessel — don't let stale
    // per-vessel premium values divert the export away from the per-alternative rendering.
    // A vessel with only its own clause wording is not an alternative: priced per vessel
    const wHullPerVesselClauses = hullClausesPerVesselOnly(data.hullAlternatives)
    const wHullMultiAlt =
      wq.quotationTypeCode === 'H' &&
      !wHullPerVesselClauses &&
      (data.hullAlternatives.filter((a) => !a.vesselScopeId).length > 1 ||
        data.hullAlternatives.some((a) => a.vesselScopeId))
    const wHasVesselPremiums =
      wIsMultiVessel && !wHullMultiAlt && data.quotationVessels.some((v) => v.premiumAmount)
    // Fleet hull with shared alternatives → per-vessel premium breakdown under each alternative (matrix)
    const wSharedAlts = data.hullAlternatives.filter((a) => !a.vesselScopeId)
    const wHullMatrix =
      wIsMultiVessel &&
      wq.quotationTypeCode === 'H' &&
      wSharedAlts.length > 1 &&
      !data.hullAlternatives.some((a) => a.vesselScopeId) &&
      data.hullAltVesselPremiums.length > 0
    // Fleet P&I / FD&D with alternatives priced per vessel: the same matrix
    const wPiMatrix =
      wIsMultiVessel &&
      isPiLike(wq.quotationTypeCode) &&
      data.piAlternatives.length > 1 &&
      data.piAltVesselPremiums.some((r) => r.premiumAmount != null)
    const wAvpMap = new Map(
      [...data.hullAltVesselPremiums, ...data.piAltVesselPremiums].map((r) => [
        `${r.alternativeId}:${r.quotationVesselId}`,
        r.premiumAmount || 0
      ])
    )
    const wMatrixAlts = wPiMatrix
      ? data.piAlternatives.map((a, i) => ({ id: a.id, label: a.label || `Alternative ${i + 1}` }))
      : wSharedAlts.map((a, i) => ({ id: a.id, label: `Alternative ${i + 1}` }))

    if (wHullMatrix || wPiMatrix) {
      // Table: column header (Vessel | Technical Premium | Payable Premium), then a block per
      // alternative — alternative name (with "per annum"), vessel rows (plain amounts), bold total.
      // Fit inside the body cell's content area (cell has 80 DXA left+right insets) so the
      // right-aligned Payable column isn't clipped at the page margin.
      const mTableW = BODY_W - 200
      const mNameW = wHasDiscount ? Math.round(mTableW * 0.38) : Math.round(mTableW * 0.55)
      const mPremW = wHasDiscount ? Math.round(mTableW * 0.31) : mTableW - mNameW
      const mPayW = mTableW - mNameW - mPremW
      const mCols = wHasDiscount ? [mNameW, mPremW, mPayW] : [mNameW, mPremW]
      const mNone = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
      const mLine = { style: BorderStyle.SINGLE, size: 4, color: '999999' }
      const mBorders = (opts?: { top?: boolean; bottom?: boolean }): ITableCellBorders => ({
        top: opts?.top ? mLine : mNone,
        bottom: opts?.bottom ? mLine : mNone,
        left: mNone,
        right: mNone
      })
      const mCell = (
        text: string,
        w: number,
        opts?: {
          bold?: boolean
          align?: typeof AlignmentType.RIGHT
          top?: boolean
          bottom?: boolean
        }
      ): TableCell =>
        new TableCell({
          borders: mBorders(opts),
          width: { size: w, type: WidthType.DXA },
          children: [
            new Paragraph({
              alignment: opts?.align,
              spacing: { after: 0 },
              children: [
                new TextRun({ text, size: 22, font: 'Arial', bold: opts?.bold, color: '000000' })
              ]
            })
          ]
        })
      const mSpanRow = (text: string): TableRow =>
        new TableRow({
          children: [
            new TableCell({
              borders: mBorders(),
              columnSpan: mCols.length,
              width: { size: mTableW, type: WidthType.DXA },
              children: [
                new Paragraph({
                  spacing: { after: 0 },
                  children: [
                    new TextRun({ text, size: 22, font: 'Arial', bold: true, color: '000000' })
                  ]
                })
              ]
            })
          ]
        })
      const mSpacerRow = (): TableRow =>
        new TableRow({
          children: [
            new TableCell({
              borders: mBorders(),
              columnSpan: mCols.length,
              width: { size: mTableW, type: WidthType.DXA },
              children: [emptyP()]
            })
          ]
        })
      const mRows: TableRow[] = []
      // Column header
      const headerCells = [
        mCell('Vessel', mNameW, { bold: true, bottom: true }),
        mCell(wHasDiscount ? 'Technical Premium' : 'Premium', mPremW, {
          bold: true,
          align: AlignmentType.RIGHT,
          bottom: true
        })
      ]
      if (wHasDiscount)
        headerCells.push(
          mCell('Payable Premium', mPayW, { bold: true, align: AlignmentType.RIGHT, bottom: true })
        )
      mRows.push(new TableRow({ children: headerCells }))
      for (let ai = 0; ai < wMatrixAlts.length; ai++) {
        const alt = wMatrixAlts[ai]
        if (ai > 0) mRows.push(mSpacerRow())
        mRows.push(mSpanRow(`${alt.label} (per annum)`))
        let altTech = 0,
          altPay = 0
        for (const v of data.quotationVessels) {
          const tech = wAvpMap.get(`${alt.id}:${v.id}`) || 0
          altTech += tech
          const pay = wHasDiscount ? wComputePayable(tech, v) : tech
          altPay += pay
          const cells = [
            mCell((v.name || v.vesselLabel).toUpperCase(), mNameW),
            mCell(formatCurrency(tech, wq.premiumCurrency), mPremW, { align: AlignmentType.RIGHT })
          ]
          if (wHasDiscount)
            cells.push(
              mCell(formatCurrency(pay, wq.premiumCurrency), mPayW, { align: AlignmentType.RIGHT })
            )
          mRows.push(new TableRow({ children: cells }))
        }
        const totalCells = [
          mCell('Total', mNameW, { bold: true, top: true }),
          mCell(formatCurrency(altTech, wq.premiumCurrency), mPremW, {
            bold: true,
            align: AlignmentType.RIGHT,
            top: true
          })
        ]
        if (wHasDiscount)
          totalCells.push(
            mCell(formatCurrency(altPay, wq.premiumCurrency), mPayW, {
              bold: true,
              align: AlignmentType.RIGHT,
              top: true
            })
          )
        mRows.push(new TableRow({ children: totalCells }))
      }
      if (wq.ivEnabled && wq.ivPremiumAmount != null) {
        mRows.push(mSpacerRow())
        const ivCells = [
          mCell('Increased Value (per annum)', mNameW, { bold: true }),
          mCell(formatCurrency(wq.ivPremiumAmount, wq.premiumCurrency), mPremW, {
            bold: true,
            align: AlignmentType.RIGHT
          })
        ]
        if (wHasDiscount)
          ivCells.push(
            mCell(formatCurrency(wIvPayable, wq.premiumCurrency), mPayW, {
              bold: true,
              align: AlignmentType.RIGHT
            })
          )
        mRows.push(new TableRow({ children: ivCells }))
      }
      premContent.push(
        new Table({
          rows: mRows,
          width: { size: mTableW, type: WidthType.DXA },
          columnWidths: mCols,
          layout: TableLayoutType.FIXED
        })
      )
      premContent.push(emptyP())
    } else if (wHasVesselPremiums) {
      const vpColonW = 200
      const vpNameW = Math.round(BODY_W * 0.4)
      const vpAmtW = BODY_W - vpNameW - vpColonW
      const vpCell = (text: string, bold = false, w?: number): TableCell =>
        new TableCell({
          borders: noBorders(),
          width: w ? { size: w, type: WidthType.DXA } : undefined,
          children: [
            new Paragraph({
              children: [new TextRun({ text, size: 22, font: 'Arial', bold, color: '000000' })]
            })
          ]
        })
      const vpRow3 = (name: string, amount: string): TableRow =>
        new TableRow({
          children: [
            vpCell(name, true, vpNameW),
            vpCell(':', false, vpColonW),
            vpCell(amount, true, vpAmtW)
          ]
        })

      // Helper: build previous premium annotation in red for per-vessel DOCX
      const vpPrevRun = (v: QuotationVessel): TextRun | null => {
        if (showsPrevious(v.previousPremium, v.premiumAmount)) {
          return new TextRun({
            text: ` (previously ${formatCurrency(v.previousPremium, wq.premiumCurrency)})`,
            size: 22,
            font: 'Arial',
            color: RED
          })
        }
        return null
      }

      if (wHasDiscount) {
        // Per-vessel format: plain vessels get one line, discount vessels get technical + payable
        const wHasVDiscount = (v: QuotationVessel | undefined): boolean =>
          (wq.ncbEnabled && !v?.ncbExcluded) || (wq.upccEnabled && !v?.upccExcluded)
        const allRows: TableRow[] = []
        for (let vi = 0; vi < data.quotationVessels.length; vi++) {
          const v = data.quotationVessels[vi]
          if (vi > 0) {
            allRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    borders: noBorders(),
                    width: { size: vpNameW, type: WidthType.DXA },
                    children: [emptyP()]
                  }),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: BODY_W - vpNameW, type: WidthType.DXA },
                    children: [emptyP()]
                  })
                ]
              })
            )
          }
          const vName = (v.name || v.vesselLabel).toUpperCase()
          if (!wHasVDiscount(v)) {
            // Plain vessel — single line: "VESSEL: amount per annum"
            const prevR = vpPrevRun(v)
            const amtRuns: TextRun[] = [
              new TextRun({
                text: formatCurrency(v.premiumAmount || 0, wq.premiumCurrency),
                size: 22,
                font: 'Arial',
                bold: true,
                color: '000000'
              })
            ]
            if (prevR) amtRuns.push(prevR)
            allRows.push(
              new TableRow({
                children: [
                  vpCell(vName + ':', true, vpNameW),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: BODY_W - vpNameW, type: WidthType.DXA },
                    children: [new Paragraph({ children: amtRuns })]
                  })
                ]
              })
            )
          } else {
            // Discount vessel — vessel name header + technical + payable
            allRows.push(
              new TableRow({
                children: [
                  new TableCell({
                    borders: noBorders(),
                    columnSpan: 2,
                    width: { size: BODY_W, type: WidthType.DXA },
                    children: [bp(vName + ':')]
                  })
                ]
              })
            )
            const prevR = vpPrevRun(v)
            const techRuns: TextRun[] = [
              new TextRun({
                text: formatCurrency(v.premiumAmount || 0, wq.premiumCurrency),
                size: 22,
                font: 'Arial',
                bold: true,
                color: '000000'
              })
            ]
            if (prevR) techRuns.push(prevR)
            allRows.push(
              new TableRow({
                children: [
                  vpCell('Technical Premium:', false, vpNameW),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: BODY_W - vpNameW, type: WidthType.DXA },
                    children: [new Paragraph({ children: techRuns })]
                  })
                ]
              })
            )
            const vPrem = v.premiumAmount || 0
            allRows.push(
              new TableRow({
                children: [
                  vpCell('Payable Premium:', false, vpNameW),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: BODY_W - vpNameW, type: WidthType.DXA },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text:
                              vPrem > 0
                                ? formatCurrency(wComputePayable(vPrem, v), wq.premiumCurrency)
                                : '-',
                            size: 22,
                            font: 'Arial',
                            bold: true,
                            color: '000000'
                          })
                        ]
                      })
                    ]
                  })
                ]
              })
            )
          }
        }
        premContent.push(
          new Table({
            rows: allRows,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [vpNameW, BODY_W - vpNameW],
            layout: TableLayoutType.FIXED
          })
        )
      } else {
        const simpleRows: TableRow[] = []
        for (const v of data.quotationVessels) {
          const prevR = vpPrevRun(v)
          if (prevR) {
            // Custom row with red previous text
            const amtRuns: TextRun[] = [
              new TextRun({
                text: formatCurrency(v.premiumAmount || 0, wq.premiumCurrency),
                size: 22,
                font: 'Arial',
                bold: true,
                color: '000000'
              }),
              prevR
            ]
            simpleRows.push(
              new TableRow({
                children: [
                  vpCell((v.name || v.vesselLabel).toUpperCase(), true, vpNameW),
                  vpCell(':', false, vpColonW),
                  new TableCell({
                    borders: noBorders(),
                    width: { size: vpAmtW, type: WidthType.DXA },
                    children: [new Paragraph({ children: amtRuns })]
                  })
                ]
              })
            )
          } else {
            simpleRows.push(
              vpRow3(
                (v.name || v.vesselLabel).toUpperCase(),
                formatCurrency(v.premiumAmount || 0, wq.premiumCurrency)
              )
            )
          }
        }
        const totalTech = data.quotationVessels.reduce((s, v) => s + (v.premiumAmount || 0), 0)
        simpleRows.push(vpRow3('Total', formatCurrency(totalTech, wq.premiumCurrency)))
        premContent.push(
          new Table({
            rows: simpleRows,
            width: { size: BODY_W, type: WidthType.DXA },
            columnWidths: [vpNameW, vpColonW, vpAmtW],
            layout: TableLayoutType.FIXED
          })
        )
      }
      premContent.push(np('per annum'))
      premContent.push(emptyP())
    } else if (
      wq.premiumAmount != null ||
      wq.warExcessEnabled ||
      (!wHullPerVesselClauses &&
        (data.hullAlternatives.length > 1 || data.hullAlternatives.some((a) => a.vesselScopeId))) ||
      data.piAlternatives.length > 1 ||
      (data.agreedValueOptions.length > 0 &&
        data.agreedValueOptions.some((o) => o.premiumAmount != null)) ||
      (data.lolOptions.length > 0 && data.lolOptions.some((o) => o.premiumAmount != null))
    ) {
      const wMultiAlt =
        !wHullPerVesselClauses &&
        (data.hullAlternatives.length > 1 || data.hullAlternatives.some((a) => a.vesselScopeId))
      const wPerVessel = data.hullAlternatives.some((a) => a.vesselScopeId)
      const wPiMultiAlt = data.piAlternatives.length > 1
      const premLabelW = Math.round(BODY_W * 0.35)
      const premAmtW = BODY_W - premLabelW
      const premCell = (
        text: string,
        bold = false,
        align?: typeof AlignmentType.RIGHT,
        w?: number
      ): TableCell =>
        new TableCell({
          borders: noBorders(),
          width: w ? { size: w, type: WidthType.DXA } : undefined,
          children: [
            new Paragraph({
              alignment: align,
              children: [new TextRun({ text, size: 22, font: 'Arial', bold, color: '000000' })]
            })
          ]
        })
      const premRow = (label: string, amount: string): TableRow =>
        new TableRow({
          children: [
            premCell(label, true, undefined, premLabelW),
            premCell(amount, true, undefined, premAmtW)
          ]
        })
      // An amount row with the previous amount in red after it (when it differs)
      const premRowPrev = (label: string, amount: number, prev?: number | null): TableRow =>
        !showsPrevious(prev, amount)
          ? premRow(label, formatCurrency(amount, wq.premiumCurrency))
          : new TableRow({
              children: [
                premCell(label, true, undefined, premLabelW),
                new TableCell({
                  borders: noBorders(),
                  width: { size: premAmtW, type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: formatCurrency(amount, wq.premiumCurrency),
                          size: 22,
                          font: 'Arial',
                          bold: true,
                          color: '000000'
                        }),
                        new TextRun({
                          text: ` (previously ${formatCurrency(prev, wq.premiumCurrency)})`,
                          size: 22,
                          font: 'Arial',
                          color: RED
                        })
                      ]
                    })
                  ]
                })
              ]
            })
      const premTable = (rows: TableRow[]): Table =>
        new Table({
          width: { size: BODY_W, type: WidthType.DXA },
          columnWidths: [premLabelW, premAmtW],
          layout: TableLayoutType.FIXED,
          rows
        })

      // Build premium line items: { label, tech, prev? }
      type PremLine = { label: string; tech: number; prev?: number; iv?: boolean }
      const lines: PremLine[] = []
      // Pro-rata (user 2026-12-15): the charged premium in bold WITHOUT "per annum", and the
      // annual premium below it, not bold. The previous premium is a yearly figure (its input
      // sits beside the Annual Premium), so it is printed after the annual premium
      const wProRata = !!wq.isProRata
      const annualPremiumP = (): Paragraph | null => {
        if (!wq.annualPremiumAmount) return null
        const runs: TextRun[] = [
          new TextRun({
            text: `Annual premium ${formatCurrency(wq.annualPremiumAmount, wq.premiumCurrency)}`,
            size: 22,
            font: 'Arial',
            color: '000000'
          })
        ]
        if (showsPrevious(wq.previousPremiumAmount, wq.annualPremiumAmount))
          runs.push(
            new TextRun({
              text: ` (previously ${formatCurrency(wq.previousPremiumAmount, wq.premiumCurrency)})`,
              size: 22,
              font: 'Arial',
              color: RED
            })
          )
        return new Paragraph({ children: runs })
      }
      // Limit alternatives: each premium is labelled with its limit, in a "Limit : Premium" table
      let wLolPremTable = false
      // War P&I Excess: per-vessel Section 1 + Section 2 premiums
      const dWarExcessPrem = wq.quotationTypeCode === 'W' && wq.warExcessEnabled
      if (dWarExcessPrem) {
        const dpS1Rate = wq.premiumRate ?? data.warSettings?.defaultRate ?? 0
        const dpS2Rate = wq.warExcessRate ?? data.warSettings?.defaultExcessRate ?? 0
        const dpIsS2Only = Boolean(wq.warSection2Only)
        if (dpIsS2Only) {
          // Section 2 only: use lines array for bold table rendering (like other types)
          for (const v of data.quotationVessels) {
            const s1Amt = v.agreedValue ?? wq.agreedValue ?? 0
            const s2Amt = v.warExcessAmount ?? wq.warExcessAmount ?? 0
            const s2Prem = v.warSection2Premium ?? warSection2(s2Amt, s1Amt, dpS2Rate)
            const label =
              data.quotationVessels.length > 1 ? (v.name || v.vesselLabel).toUpperCase() : ''
            lines.push({ label, tech: s2Prem, prev: v.previousSection2Premium ?? undefined })
          }
        } else {
          for (const v of data.quotationVessels) {
            const vi = getVesselInfo(v, data.allVessels, data.flagStates)
            const s1Amt = v.agreedValue ?? wq.agreedValue ?? 0
            const s2Amt = v.warExcessAmount ?? wq.warExcessAmount ?? 0
            const s1Prem =
              v.warSection1Premium ?? Math.round(((s1Amt * dpS1Rate) / 100) * 100) / 100
            const s2Prem = v.warSection2Premium ?? warSection2(s2Amt, s1Amt, dpS2Rate)
            if (data.quotationVessels.length > 1) premContent.push(bp(vi.name))
            const dPrevS1 = v.previousSection1Premium
            const dPrevS2 = v.previousSection2Premium
            const s1Runs: TextRun[] = [
              new TextRun({
                text: `Section 1: ${formatCurrency(s1Prem, wq.premiumCurrency)} per annum`,
                size: 22,
                font: 'Arial'
              })
            ]
            if (showsPrevious(dPrevS1, s1Prem))
              s1Runs.push(
                new TextRun({
                  text: ` (previously ${formatCurrency(dPrevS1, wq.premiumCurrency)})`,
                  size: 22,
                  font: 'Arial',
                  color: RED
                })
              )
            premContent.push(new Paragraph({ children: s1Runs }))
            const s2Runs: TextRun[] = [
              new TextRun({
                text: `Section 2: ${formatCurrency(s2Prem, wq.premiumCurrency)} per annum`,
                size: 22,
                font: 'Arial'
              })
            ]
            if (showsPrevious(dPrevS2, s2Prem))
              s2Runs.push(
                new TextRun({
                  text: ` (previously ${formatCurrency(dPrevS2, wq.premiumCurrency)})`,
                  size: 22,
                  font: 'Arial',
                  color: RED
                })
              )
            premContent.push(new Paragraph({ children: s2Runs }))
            // With NCB / UPCC / discounts: the payable premium of both sections
            if (wHasDiscount) {
              premContent.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Payable: ${formatCurrency(wComputePayable(s1Prem + s2Prem, v), wq.premiumCurrency)} per annum`,
                      size: 22,
                      font: 'Arial',
                      bold: true
                    })
                  ]
                })
              )
            }
            premContent.push(emptyP())
          }
        }
      } else if (wPiMultiAlt) {
        for (let ai = 0; ai < data.piAlternatives.length; ai++) {
          const alt = data.piAlternatives[ai]
          lines.push({ label: alt.label || `Alternative ${ai + 1}`, tech: alt.premiumAmount || 0 })
        }
      } else if (
        data.lolOptions.length > 0 &&
        data.lolOptions.some((o) => o.premiumAmount != null)
      ) {
        wLolPremTable = true
        for (const opt of data.lolOptions) {
          lines.push({
            label:
              opt.amount != null
                ? formatCurrency(
                    opt.amount,
                    opt.currency || data.quotation.limitOfLiabilityCurrency || 'USD'
                  )
                : opt.label || `Alternative ${data.lolOptions.indexOf(opt) + 1}`,
            tech: opt.premiumAmount || 0
          })
        }
      } else if (wMultiAlt) {
        for (let ai = 0; ai < data.hullAlternatives.length; ai++) {
          const alt = data.hullAlternatives[ai]
          const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
          let wAltLabel = `Alternative ${ai + 1}${clause ? ` (${clause.code})` : ''}`
          if (wPerVessel && alt.vesselScopeId) {
            const vessel = data.quotationVessels.find((v) => v.id === alt.vesselScopeId)
            if (vessel)
              wAltLabel = `${(vessel.name || vessel.vesselLabel).toUpperCase()}${clause ? ` (${clause.code})` : ''}`
          }
          lines.push({ label: wAltLabel, tech: alt.premiumAmount || 0 })
        }
        if (wq.ivEnabled && wq.ivPremiumAmount != null)
          lines.push({
            label: 'IV',
            tech: wq.ivPremiumAmount,
            iv: true,
            prev: wq.previousIvPremiumAmount ?? undefined
          })
      } else if (
        data.agreedValueOptions.length > 0 &&
        data.agreedValueOptions.some((o) => o.premiumAmount != null)
      ) {
        for (const opt of data.agreedValueOptions) {
          if (opt.premiumAmount != null) {
            lines.push({
              label: opt.label || `Option ${data.agreedValueOptions.indexOf(opt) + 1}`,
              tech: opt.premiumAmount
            })
          }
        }
        if (wq.ivEnabled && wq.ivPremiumAmount != null)
          lines.push({
            label: 'IV',
            tech: wq.ivPremiumAmount,
            iv: true,
            prev: wq.previousIvPremiumAmount ?? undefined
          })
      } else if (wq.ivEnabled) {
        lines.push({
          label: 'Section A',
          tech: wq.premiumAmount || 0,
          prev: wq.previousPremiumAmount ?? undefined
        })
        if (wq.ivPremiumAmount != null)
          lines.push({
            label: 'Section B',
            tech: wq.ivPremiumAmount,
            iv: true,
            prev: wq.previousIvPremiumAmount ?? undefined
          })
      } else {
        lines.push({ label: '', tech: wq.premiumAmount || 0 })
      }

      // Section A + Section B add up to one premium: they get a Total row. Alternatives and
      // options do not, they are choices. The payable total is of the two together (what the
      // converter charges) and Section A is the rest, so the printed figures always add up.
      const wSectionsTotal = lines.some((l) => l.label === 'Section B')
      const wSumTech = lines.reduce((s, l) => s + l.tech, 0)
      const wTotalPayable = round2(wComputePayable(wSumTech))
      const wLinePayable = (l: PremLine): number =>
        l.iv
          ? wIvPayable
          : wSectionsTotal
            ? round2(wTotalPayable - wIvPayable)
            : wComputePayable(l.tech)
      // Section 1/2 war premiums are written above (no lines): no empty Technical/Payable table
      const useTable = lines.length > 1 || (wHasDiscount && lines.length > 0)
      if (useTable) {
        if (wHasDiscount) {
          // Two-section table: Technical then Payable
          const rows: TableRow[] = []
          // A heading row only when several premiums follow (one premium: no empty row above it)
          if (lines.length > 1) rows.push(premRow('Technical Premium', ''))
          for (const l of lines) {
            // A line's own previous (H&M / IV), else the quotation's for a single premium
            const linePrev =
              l.prev ?? (lines.length === 1 && !wProRata ? wq.previousPremiumAmount : undefined)
            if (showsPrevious(linePrev, l.tech)) {
              // Custom row with red previous amount
              rows.push(
                new TableRow({
                  children: [
                    premCell(l.label || 'Technical Premium', true, undefined, premLabelW),
                    new TableCell({
                      borders: noBorders(),
                      width: { size: premAmtW, type: WidthType.DXA },
                      children: [
                        new Paragraph({
                          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                          children: [
                            new TextRun({
                              text: formatCurrency(l.tech, wq.premiumCurrency),
                              size: 22,
                              font: 'Arial',
                              bold: true,
                              color: '000000'
                            }),
                            new TextRun({
                              text: ` (previously ${formatCurrency(linePrev, wq.premiumCurrency)})`,
                              size: 22,
                              font: 'Arial',
                              color: RED
                            })
                          ]
                        })
                      ]
                    })
                  ]
                })
              )
            } else {
              rows.push(
                premRow(l.label || 'Technical Premium', formatCurrency(l.tech, wq.premiumCurrency))
              )
            }
          }
          if (wSectionsTotal)
            rows.push(premRow('Total', formatCurrency(wSumTech, wq.premiumCurrency)))
          if (lines.length > 1) rows.push(premRow('Payable Premium', ''))
          for (const l of lines) {
            rows.push(
              premRow(
                l.label || 'Payable Premium',
                formatCurrency(wLinePayable(l), wq.premiumCurrency)
              )
            )
          }
          if (wSectionsTotal)
            rows.push(premRow('Total', formatCurrency(wTotalPayable, wq.premiumCurrency)))
          premContent.push(premTable(rows))
        } else if (wLolPremTable) {
          // Limit alternatives: "Limit : Premium" (as the FD&D / P&I quotes are written)
          const lolW = [2648, 400, 2649]
          const lolRow = (a: string, b: string, c: string): TableRow =>
            new TableRow({
              children: [
                premCell(a, true, undefined, lolW[0]),
                premCell(b, true, undefined, lolW[1]),
                premCell(c, true, undefined, lolW[2])
              ]
            })
          const rows: TableRow[] = [lolRow('Limit', '', 'Premium')]
          for (const l of lines)
            rows.push(lolRow(l.label, ':', formatCurrency(l.tech, wq.premiumCurrency)))
          premContent.push(
            new Table({
              width: { size: lolW[0] + lolW[1] + lolW[2], type: WidthType.DXA },
              columnWidths: lolW,
              layout: TableLayoutType.FIXED,
              rows
            })
          )
        } else {
          // Simple table: the amounts, each with its previous amount when it differs
          const rows: TableRow[] = []
          for (const l of lines) {
            rows.push(premRowPrev(l.label, l.tech, l.prev))
          }
          if (wSectionsTotal)
            rows.push(premRow('Total', formatCurrency(wSumTech, wq.premiumCurrency)))
          premContent.push(premTable(rows))
        }
        if (wProRata) {
          const annual = annualPremiumP()
          if (annual) premContent.push(annual)
        } else if (!wLolPremTable || wHasDiscount) premContent.push(np('per annum'))
        premContent.push(emptyP())
      } else if (lines.length === 1) {
        // Single line (S2-only war or plain single premium) — bold text
        const singleLine = lines[0]
        const singlePremRuns: TextRun[] = [
          new TextRun({
            text: `${formatCurrency(singleLine.tech, wq.premiumCurrency)}${wProRata ? '' : ' per annum'}`,
            size: 22,
            font: 'Arial',
            bold: true,
            color: '000000'
          })
        ]
        const prevAmt = singleLine.prev ?? (wProRata ? undefined : wq.previousPremiumAmount)
        if (showsPrevious(prevAmt, singleLine.tech)) {
          singlePremRuns.push(
            new TextRun({
              text: ` (previously ${formatCurrency(prevAmt, wq.premiumCurrency)})`,
              size: 22,
              font: 'Arial',
              color: RED
            })
          )
        }
        premContent.push(new Paragraph({ children: singlePremRuns }))
        if (wProRata) {
          const annual = annualPremiumP()
          if (annual) premContent.push(annual)
        }
        premContent.push(emptyP())
      } else if (!dWarExcessPrem) {
        // Single premium, no discount — plain bold text (skip if war excess already rendered)
        if (wq.isProRata) {
          // Pro-rata: the charged premium as the bold headline, the annual figure below (not bold)
          const proRataRuns: TextRun[] = [
            new TextRun({
              text: `${formatCurrency(wq.premiumAmount, wq.premiumCurrency)} per annum`,
              size: 22,
              font: 'Arial',
              bold: true,
              color: '000000'
            })
          ]
          if (showsPrevious(wq.previousPremiumAmount, wq.premiumAmount)) {
            proRataRuns.push(
              new TextRun({
                text: ` (previously ${formatCurrency(wq.previousPremiumAmount, wq.premiumCurrency)})`,
                size: 22,
                font: 'Arial',
                color: RED
              })
            )
          }
          premContent.push(new Paragraph({ children: proRataRuns }))
          if (wq.annualPremiumAmount) {
            premContent.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Pro-rata ${formatCurrency(wq.annualPremiumAmount, wq.premiumCurrency)} per annum`,
                    size: 22,
                    font: 'Arial',
                    color: '000000'
                  })
                ]
              })
            )
          }
          premContent.push(emptyP())
        } else {
          const premChanged = origData && origData.quotation.premiumAmount !== wq.premiumAmount
          const singlePremRuns: TextRun[] = [
            new TextRun({
              text: `${formatCurrency(wq.premiumAmount, wq.premiumCurrency)} per annum`,
              size: 22,
              font: 'Arial',
              bold: true,
              color: premChanged ? RED : '000000'
            })
          ]
          if (showsPrevious(wq.previousPremiumAmount, wq.premiumAmount)) {
            singlePremRuns.push(
              new TextRun({
                text: ` (previously ${formatCurrency(wq.previousPremiumAmount, wq.premiumCurrency)})`,
                size: 22,
                font: 'Arial',
                color: RED
              })
            )
          }
          premContent.push(new Paragraph({ children: singlePremRuns }))
          premContent.push(emptyP())
        }
      }
    }
    // Discounts placed in the Premium section go here: below the premium, before the payment texts
    const wPremTextsAt = premContent.length
    const wNumInst = wq.numInstalments || 1
    const wFirstInstDays = data.instalments.length > 0 ? data.instalments[0].daysFromInception : 0
    const wSingleTiming =
      wFirstInstDays === 0 ? 'prior inception' : `within ${wFirstInstDays} days of inception`
    if (wNumInst === 1 && st(data, 'premiumPaymentIntroSingle')) {
      // A saved text "payable on {timing}" would read "payable on at inception": drop the "on"
      const introText = st(data, 'premiumPaymentIntroSingle')
        .replace(/\bon\s+\{timing\}/gi, '{timing}')
        .replace(/\{timing\}/g, wSingleTiming)
      premContent.push(...mp(introText))
      premContent.push(emptyP())
      // Non-refundable sentence right after for single instalment
      if (wq.nonRefundableType) {
        let nrText = ''
        if (wq.nonRefundableType === 'first_instalment') {
          nrText = stripHtml(
            st(data, 'nonRefundableFirstText') ||
              'The first instalment is deemed to be non-refundable.'
          ).trim()
          // The text is often written to follow "1st Instalment prior inception -" ("non-refundable
          // in case of cancellation..."): on its own it needs a subject
          if (/^[a-z]/.test(nrText)) nrText = `The premium is ${nrText}`
        } else if (wq.nonRefundableType === 'percentage' && wq.nonRefundablePercent) {
          nrText = stripHtml(
            (
              st(data, 'nonRefundablePercentText') || '{percent}% of premium is non-refundable.'
            ).replace(/\{percent\}/g, fmtPct(wq.nonRefundablePercent!))
          )
        }
        if (nrText) {
          premContent.push(np(nrText))
          premContent.push(emptyP())
        }
      }
    } else {
      if (st(data, 'premiumPaymentIntro')) {
        const introText = st(data, 'premiumPaymentIntro').replace('{instalments}', String(wNumInst))
        premContent.push(...mp(introText))
        premContent.push(emptyP())
      }
      if (data.instalments.length > 0) {
        for (const inst of data.instalments) {
          const timing =
            inst.daysFromInception === 0
              ? 'prior inception'
              : `within ${inst.daysFromInception} days of inception`
          let instText = `${ordinal(inst.instalmentNumber)} Instalment ${timing}`
          // The first instalment's own non-refundable text goes beside it; a percentage of the
          // premium is about the whole premium: below the instalments (user 2026-12-15)
          if (inst.instalmentNumber === 1 && wq.nonRefundableType === 'first_instalment') {
            const nrText = stripHtml(
              st(data, 'nonRefundableFirstText') ||
                'The first instalment is deemed to be non-refundable.'
            )
            if (nrText) instText += ' \u2014 ' + nrText
          }
          premContent.push(
            new Paragraph({
              spacing: { after: 0, line: 240, lineRule: 'auto' as const },
              children: [new TextRun({ text: instText, size: 22, font: 'Arial', color: '000000' })]
            })
          )
        }
        premContent.push(emptyP())
        if (wq.nonRefundableType === 'percentage' && wq.nonRefundablePercent) {
          const nrText = stripHtml(
            (
              st(data, 'nonRefundablePercentText') || '{percent}% of premium is non-refundable.'
            ).replace(/\{percent\}/g, fmtPct(wq.nonRefundablePercent))
          ).trim()
          if (nrText) {
            premContent.push(np(nrText))
            premContent.push(emptyP())
          }
        }
      }
    }
    if (wq.outstandingPremiumEnabled && wq.outstandingPremiumText) {
      premContent.push(
        new Paragraph({
          spacing: { after: 80, line: 240, lineRule: 'auto' as const },
          children: [
            new TextRun({
              // Older quotations copied the rich-text default ("<p>...</p>")
              text: htmlToPlainText(wq.outstandingPremiumText),
              size: 22,
              font: 'Arial',
              color: '000000',
              bold: wq.outstandingPremiumBold !== false,
              underline: wq.outstandingPremiumUnderline !== false ? {} : undefined
            })
          ]
        })
      )
      premContent.push(emptyP())
    }
    if (wq.fullPremiumLossEnabled && wq.fullPremiumLossText) {
      premContent.push(np(htmlToPlainText(wq.fullPremiumLossText)))
      premContent.push(emptyP())
    }
    if (wq.premiumAdditionalText) {
      premContent.push(...mp(wq.premiumAdditionalText))
      premContent.push(emptyP())
    }
    if (st(data, 'premiumCondition')) {
      premContent.push(...mp(st(data, 'premiumCondition')))
      premContent.push(emptyP())
    }
    if (st(data, 'premiumEarned')) {
      premContent.push(...mp(st(data, 'premiumEarned')))
      premContent.push(emptyP())
    }
    const premRow: RowWithSource = makeRow(
      'Premium Payment Condition Precedent',
      premContent.length > 0 ? premContent : [emptyP()]
    )
    if (premContent.length > 0) premRow.__insertAt = wPremTextsAt
    rowMap.set('premium', premRow)

    // NCB as separate section
    if (wq.ncbEnabled) {
      const ncbContent: (Paragraph | Table)[] = []
      const wTechPrem = wq.premiumAmount || 0
      const wNcbAmt = wNcbType === 'amount' ? wNcbFixedAmt : (wTechPrem * wNcbPct) / 100
      const wNcbAmtStr = formatCurrency(wNcbAmt, wq.premiumCurrency)
      // Vessels with their own rate are named: "10% (5% for SAND WEAVER)"
      const wNcbPctStr = ncbPercentText(wq, data.quotationVessels)
      const wNcbDisplay = wNcbType === 'amount' ? wNcbAmtStr : wNcbPctStr
      if (wq.ncbText) {
        const resolved = wq.ncbText
          .replace(/\{ncb_amount\}/g, wNcbDisplay)
          .replace(/\{ncb_percent\}/g, wNcbPctStr)
        ncbContent.push(...mp(resolved))
      }
      // Vessel applicability for multi-vessel
      if (data.quotationVessels.length >= 2) {
        const ncbVessels = data.quotationVessels.filter((v) => !v.ncbExcluded)
        if (ncbVessels.length < data.quotationVessels.length && ncbVessels.length > 0) {
          const names = ncbVessels
            .map((v) => `M/V ${(v.name || v.vesselLabel).toUpperCase()}`)
            .join(' and ')
          ncbContent.push(np(`Applicable to ${names}`))
        }
      }
      rowMap.set('ncb', makeRow('No Claims Bonus (NCB)', ncbContent))
    }

    // UPCC as separate section
    if (wq.upccEnabled) {
      const upccContent: (Paragraph | Table)[] = []
      const wAfterNcbPrem =
        (wq.premiumAmount || 0) -
        (wNcbType === 'amount' ? wNcbFixedAmt : ((wq.premiumAmount || 0) * wNcbPct) / 100)
      const wUpccAmt = wUpccType === 'amount' ? wUpccFixedAmt : (wAfterNcbPrem * wUpccPct) / 100
      const wUpccAmtStr = formatCurrency(wUpccAmt, wq.premiumCurrency)
      // Vessels with their own rate are named: "17.5% (12.5% for SAND WEAVER)"
      const wUpccPctStr = upccPercentText(wq, data.quotationVessels)
      const wUpccDisplay = wUpccType === 'amount' ? wUpccAmtStr : wUpccPctStr
      if (wq.upccText) {
        const resolved = wq.upccText
          .replace(/\{upcc_amount\}/g, wUpccDisplay)
          .replace(/\{upcc_percent\}/g, wUpccPctStr)
        upccContent.push(...mp(resolved))
      }
      // Vessel applicability for multi-vessel
      if (data.quotationVessels.length >= 2) {
        const upccVessels = data.quotationVessels.filter((v) => !v.upccExcluded)
        if (upccVessels.length < data.quotationVessels.length && upccVessels.length > 0) {
          const names = upccVessels
            .map((v) => `M/V ${(v.name || v.vesselLabel).toUpperCase()}`)
            .join(' and ')
          upccContent.push(np(`Applicable to ${names}`))
        }
      }
      rowMap.set('upcc', makeRow(wq.upccTitle || DEFAULT_UPCC_TITLE, upccContent))
    }

    // Generic discounts — one section each, placed after NCB/UPCC via section order
    if (data.discounts.length > 0) {
      // Running base for {amount}: technical premium after NCB/UPCC, then each prior discount
      let wDiscBase = (() => {
        const tech = (wq.premiumAmount || 0) + (wq.ivEnabled ? wq.ivPremiumAmount || 0 : 0)
        const ncbDed = wNcbType === 'amount' ? wNcbFixedAmt : (tech * wNcbPct) / 100
        const an = tech - ncbDed
        const upccDed = wUpccType === 'amount' ? wUpccFixedAmt : (an * wUpccPct) / 100
        return an - upccDed
      })()
      for (const d of data.discounts) {
        const ded =
          d.discountType === 'amount' ? d.amount || 0 : (wDiscBase * (d.percent || 0)) / 100
        if (!d.excludeFromPremium) wDiscBase -= ded
        const pctStr = `${d.percent || 0}%`
        const amtStr = formatCurrency(ded, wq.premiumCurrency)
        const dContent: (Paragraph | Table)[] = []
        if (d.text) {
          const resolved = d.text
            .replace(/\{amount\}/g, amtStr)
            .replace(/\{percentage\}/g, pctStr)
            .replace(/\{percent\}/g, pctStr)
            .replace(/\{currency\}/g, wq.premiumCurrency || 'USD')
          dContent.push(...mp(resolved))
        }
        if (dContent.length === 0) dContent.push(emptyP())
        if (d.targetSection) {
          targetedDiscounts.push({
            id: d.id,
            label: d.label || 'Discount',
            targetSection: d.targetSection,
            content: dContent
          })
        } else {
          rowMap.set(`discount:${d.id}`, makeRow(d.label || 'Discount', dContent))
        }
      }
    }
  }

  // ---- Information ----
  {
    const infoContent: (Paragraph | Table)[] = []
    if (data.quotation.validityDays)
      infoContent.push(bulletP(`Quote open for ${data.quotation.validityDays} days`))
    for (const info of data.information) {
      infoContent.push(bulletP(info.text))
    }
    rowMap.set(
      'information',
      makeRow('Information', infoContent.length > 0 ? infoContent : [emptyP()])
    )
  }

  // ---- Cargo-specific sections ----
  if (data.quotation.quotationTypeCode === 'C') {
    // Insured Value
    if (data.quotation.insuredValueAmount != null) {
      const ivContent: (Paragraph | Table)[] = []
      ivContent.push(
        np(
          `${data.quotation.insuredValueCurrency || 'USD'} ${formatAmountOnly(data.quotation.insuredValueAmount)}`
        )
      )
      if (data.quotation.insuredValueText) {
        ivContent.push(emptyP())
        ivContent.push(...mp(data.quotation.insuredValueText))
      }
      rowMap.set('insuredValue', makeRow('Insured Value', ivContent))
    }

    // Voyage
    {
      const voyContent: (Paragraph | Table)[] = []
      if (data.quotation.portOfLoading || data.quotation.portOfDestination) {
        voyContent.push(
          np(
            `From Commencement of Loading at ${data.quotation.portOfLoading || 'TBA'} (Port of Loading) to completion of discharge at ${data.quotation.portOfDestination || 'TBA'} (Port of Destination)`
          )
        )
      }
      if (data.quotation.estimatedDeparture) {
        voyContent.push(emptyP())
        const etLabel = data.quotation.estimatedType || 'ETD'
        voyContent.push(np(`${etLabel}: ${data.quotation.estimatedDeparture}`))
      }
      if (data.quotation.voyageText) {
        voyContent.push(emptyP())
        voyContent.push(...mp(data.quotation.voyageText))
      }
      if (voyContent.length > 0)
        rowMap.set('voyage', makeRow('Voyage / Period (Port to Port Risks Only)', voyContent))
    }

    // Subject Matter
    if (data.quotation.subjectMatter) {
      rowMap.set(
        'subjectMatter',
        makeRow('Subject Matter Insured', mp(data.quotation.subjectMatter))
      )
    }

    // Helper for cargo clause bullet
    const cargoBullet = (text: string): Paragraph =>
      new Paragraph({
        spacing: { after: 40 },
        indent: { left: 200, hanging: 200 },
        children: [
          new TextRun({ text: '- ', size: 22, font: 'Arial', color: '000000' }),
          new TextRun({ text, size: 22, font: 'Arial', color: '000000' })
        ]
      })

    // Conditions
    {
      const condContent: Paragraph[] = []
      // Institute Cargo Clause (main clause) first
      if (data.quotation.cargoClauseId) {
        const icc = data.cargoInstituteClauses.find((c) => c.id === data.quotation.cargoClauseId)
        if (icc) condContent.push(cargoBullet(`${icc.code ? icc.code + ' ' : ''}${icc.name}`))
      }
      // Additional conditions
      for (const c of data.cargoConditionClauses) {
        const text = c.textOverride || (c.code ? `${c.code} ` : '') + (c.title || '')
        condContent.push(cargoBullet(text))
      }
      for (const c of data.cargoConditionCustom) condContent.push(cargoBullet(c.text))
      if (condContent.length > 0) rowMap.set('cargoConditions', makeRow('Conditions', condContent))
    }

    // Special Conditions
    {
      const specContent: Paragraph[] = []
      for (const c of data.cargoSpecialClauses) {
        const text = c.textOverride || (c.code ? `${c.code} ` : '') + (c.title || '')
        specContent.push(cargoBullet(text))
      }
      for (const c of data.cargoSpecialCustom) specContent.push(cargoBullet(c.text))
      if (specContent.length > 0)
        rowMap.set('cargoSpecial', makeRow('Special Conditions', specContent))
    }

    // Law & Jurisdiction
    {
      const lawContent: Paragraph[] = []
      for (const c of data.cargoLawClauses) {
        const text = c.textOverride || c.text || c.title || ''
        lawContent.push(cargoBullet(text))
      }
      for (const c of data.cargoLawCustom) lawContent.push(cargoBullet(c.text))
      if (lawContent.length > 0) rowMap.set('cargoLaw', makeRow('Law and Jurisdiction', lawContent))
    }

    // Rate/Premium for cargo
    if (data.quotation.premiumType === 'rate' && data.quotation.premiumRate != null) {
      const premContent: (Paragraph | Table)[] = []
      premContent.push(np(`${data.quotation.premiumRate}%`))
      if (data.quotation.insuredValueAmount) {
        const calcPremium = (data.quotation.insuredValueAmount * data.quotation.premiumRate) / 100
        premContent.push(
          np(
            `Premium: ${formatCurrency(calcPremium, data.quotation.premiumCurrency || data.quotation.insuredValueCurrency)}`
          )
        )
      }
      rowMap.set('premium', makeRow('Rate / Premium', premContent))
    }
  }

  // ---- Custom sections ----
  for (const cs of data.customSections) {
    const csContent: (Paragraph | Table)[] = []
    if (cs.text) csContent.push(...mp(cs.text))
    if (csContent.length === 0) csContent.push(emptyP())
    rowMap.set(`custom:${cs.id}`, makeRow(cs.title, csContent))
  }

  // Merge discounts that target an existing section into that section's row: right below the
  // premium in the Premium section, at the end of any other section (NCB, UPCC).
  // Falls back to a standalone discount row if the target section isn't present for this quotation.
  for (const td of targetedDiscounts) {
    const existing = rowMap.get(td.targetSection) as RowWithSource | undefined
    if (existing) {
      const base = existing.__content || []
      const title = existing.__title || ''
      const at = existing.__insertAt
      if (at != null) {
        const merged: RowWithSource = makeRow(title, [
          ...base.slice(0, at),
          ...td.content,
          emptyP(),
          ...base.slice(at)
        ])
        // The next discount for this section goes after this one, keeping their order
        merged.__insertAt = at + td.content.length + 1
        rowMap.set(td.targetSection, merged)
      } else {
        rowMap.set(td.targetSection, makeRow(title, [...base, emptyP(), ...td.content]))
      }
    } else {
      rowMap.set(`discount:${td.id}`, makeRow(td.label, td.content))
    }
  }

  // Resolve section order and build final rows array
  const docxSectionOrder = await resolveSectionOrder(data)
  const rows: TableRow[] = []
  for (const key of docxSectionOrder) {
    const row = rowMap.get(key)
    if (row) rows.push(row)
  }
  // Append any rows not in the order (safety net)
  for (const [key, row] of rowMap) {
    if (!docxSectionOrder.includes(key)) rows.push(row)
  }

  // Build main two-column table — FIXED layout forces Word/LibreOffice to honour DXA widths
  const mainTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    columnWidths: [TITLE_W, BODY_W],
    layout: TableLayoutType.FIXED,
    borders: {
      top: thin,
      bottom: thin,
      left: thin,
      right: thin,
      insideHorizontal: thin,
      insideVertical: thin
    },
    rows
  })

  // After-table content
  const afterTable: Paragraph[] = []
  if (st(data, 'informationNote')) {
    afterTable.push(emptyP())
    afterTable.push(...mp(st(data, 'informationNote')))
  }
  const _inTypeKey =
    data.quotation.quotationTypeCode === 'P'
      ? 'importantNoticePI'
      : data.quotation.quotationTypeCode === 'H'
        ? 'importantNoticeHull'
        : data.quotation.quotationTypeCode === 'W'
          ? 'importantNoticeWar'
          : data.quotation.quotationTypeCode === 'F'
            ? 'importantNoticeFDD'
            : ''
  // War has only its own notice: the general one is about the P&I terms (user 2026-12-29)
  const _inText =
    (_inTypeKey && st(data, _inTypeKey as keyof PISectionTexts)) ||
    (data.quotation.quotationTypeCode === 'W' ? '' : st(data, 'importantNotice'))
  if (_inText) {
    afterTable.push(emptyP())
    // The heading is printed always (as on the policy); the per-type texts are the body only
    afterTable.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: 'IMPORTANT NOTICE',
            bold: true,
            size: 22,
            font: 'Arial',
            color: '000000'
          })
        ]
      })
    )
    afterTable.push(
      ...parseHtmlToParagraphs(_inText.replace(/^(<p>)?IMPORTANT NOTICE(<\/p>)?\n*/i, ''), {
        size: 22,
        font: 'Arial',
        color: '000000',
        alignment: AlignmentType.JUSTIFIED
      })
    )
  }
  for (const note of data.notes) {
    afterTable.push(emptyP())
    afterTable.push(bp(note.title))
    if (note.content) afterTable.push(...mp(note.content))
  }

  // Assemble document
  const children: (Paragraph | Table)[] = []

  // Logo
  if (data.logoPath) {
    const logoData = await loadLogoAsBuffer(data.logoPath)
    if (logoData) {
      const maxW = 200
      const maxH = 80
      const scale = Math.min(maxW / logoData.width, maxH / logoData.height)
      const w = Math.round(logoData.width * scale)
      const h = Math.round(logoData.height * scale)
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 100 },
          children: [
            new ImageRun({
              data: logoData.buffer,
              transformation: { width: w, height: h },
              type: 'png'
            })
          ]
        })
      )
    }
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text:
            data.quotation.quotationTypeCode === 'C'
              ? `Marine Cargo Quotation for ${data.quotation.title || vName}`
              : `${quotationTitlePrefix(data.quotation.quotationTypeCode)} QUOTATION FOR ${(data.quotation.title || vName).toUpperCase()}`,
          bold: true,
          size: 26,
          font: 'Arial',
          color: '000000'
        })
      ]
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { after: 60 },
      children: [new TextRun({ text: dateStr, size: 22, font: 'Arial', color: '000000' })]
    }),
    new Paragraph({
      spacing: { after: data.quotation.revisionNumber ? 0 : 200 },
      children: [
        new TextRun({
          text: `Ref: ${quotationRefText(data.quotation.referenceNumber, data.quotation.revisionNumber)}${isUnapprovedNumber(data.quotation) ? ' - DRAFT' : ''}`,
          size: 22,
          font: 'Arial',
          color: '000000'
        })
      ]
    }),
    ...(data.quotation.revisionNumber
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: `Rev.${data.quotation.revisionNumber}`,
                size: 22,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        ]
      : []),
    mainTable,
    ...afterTable
  )

  // Build header & footer from quotation section texts (rich text)
  const headerHtml = st(data, 'docHeader')
  const footerHtml = st(data, 'docFooter')
  const headerSpacing = data.sectionTexts.docHeaderSpacing || undefined
  const footerSpacing = data.sectionTexts.docFooterSpacing || undefined

  // Header: parsed from rich text (supports font sizes, alignment, line spacing, Arabic)
  const headerParas = headerHtml
    ? parseHtmlToParagraphs(headerHtml, {
        size: 18,
        font: 'Arial',
        color: '666666',
        lineSpacing: headerSpacing,
        spacingAfter: 0
      })
    : []
  const defaultHeader = new Header({ children: headerParas.length > 0 ? headerParas : [emptyP()] })

  // Footer: rich text content + page number right-aligned on a separate line
  const footerParas = footerHtml
    ? parseHtmlToParagraphs(footerHtml, {
        size: 16,
        font: 'Arial',
        color: '999999',
        lineSpacing: footerSpacing
      })
    : []
  const pageNumberPara = new Paragraph({
    alignment: AlignmentType.RIGHT,
    spacing: { before: 40, after: 0 },
    children: [
      new TextRun({ text: 'Page ', size: 16, font: 'Arial', color: '999999' }),
      new TextRun({ children: [PageNumber.CURRENT], size: 16, font: 'Arial', color: '999999' }),
      new TextRun({ text: ' of ', size: 16, font: 'Arial', color: '999999' }),
      new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, font: 'Arial', color: '999999' })
    ]
  })
  const defaultFooter = new Footer({ children: [...footerParas, pageNumberPara] })

  const document = new Document({
    numbering: {
      config: [
        {
          reference: 'dash-bullet',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '-',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 280, hanging: 200 } } }
            }
          ]
        },
        {
          reference: 'trading-numbered',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1)',
              alignment: AlignmentType.LEFT,
              style: {
                run: { font: 'Arial', size: 22 },
                paragraph: { indent: { left: 240, hanging: 240 } }
              }
            },
            {
              level: 1,
              format: LevelFormat.LOWER_LETTER,
              text: '%2)',
              alignment: AlignmentType.LEFT,
              style: {
                run: { font: 'Arial', size: 22 },
                paragraph: { indent: { left: 720, hanging: 360 } }
              }
            }
          ]
        }
      ]
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W_DXA, height: PAGE_H_DXA, orientation: PageOrientation.PORTRAIT },
            margin: {
              top: MARGIN_TOP_DXA,
              bottom: MARGIN_BOT_DXA,
              left: MARGIN_LR_DXA,
              right: MARGIN_LR_DXA,
              header: HEADER_DXA,
              footer: FOOTER_DXA
            }
          }
        },
        headers: { default: defaultHeader },
        footers: { default: defaultFooter },
        children
      }
    ]
  })

  return { blob: await Packer.toBlob(document), fileName: getFileName(data, 'docx') }
}

// ==================== Border Helpers ====================

function noBorders(): ITableCellBorders {
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  return { top: none, bottom: none, left: none, right: none }
}
