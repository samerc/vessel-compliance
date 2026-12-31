import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import ConvertVesselGate from './ConvertVesselGate'
import WarDeclarations from './WarDeclarations'
import CompareAlternatives from './CompareAlternatives'
import { useWarDeclarations } from '../utils/useWarDeclarations'
import { beforeConversion } from '../utils/doubleCover'
import { choiceDialog, confirmDialog } from './DialogHost'
import { declarationFor, type WarDeclaration } from '../../../shared/warDeclaration'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Ship,
  Calendar,
  DollarSign,
  Settings,
  Shield,
  ClipboardCheck,
  AlertTriangle,
  Pencil,
  Loader2,
  LayoutList,
  ListChecks,
  FileWarning,
  CalendarDays,
  FolderOpen,
  Columns3
} from 'lucide-react'
import CopyInstalmentDatesModal from './CopyInstalmentDatesModal'
import { useTheme } from '../contexts/ThemeContext'
import { useToast } from '../contexts/ToastContext'
import {
  VesselAssured,
  Quotation,
  QuotationVessel,
  QuotationPIAlternative,
  QuotationHullAlternative,
  ConversionVesselOverrides,
  QuotationInstalment,
  FlagState,
  QuotationAgreedValueOption,
  QuotationDiscount,
  SanctionsScreening
} from '../../../shared/types'
import {
  computePayablePremium,
  quotationIvPayable,
  splitInstalments,
  addMonthsISO,
  round2,
  vesselTechnical,
  upccPercentText,
  ncbPercentText,
  premiumBreakdown,
  PremiumBreakdown,
  PremiumContext,
  PremiumLolOption
} from '../../../shared/premium'
import { asArray, isIpcError } from '../utils/ipc'
import { isTba } from '../../../shared/tba'
import { addressForRole, quotedAddress } from '../../../shared/assuredAddress'
import { startBesideOtherCover, resolveRenewalStart, typedPolicyStart } from '../utils/policyUtils'
import {
  addDaysISO,
  DEFAULT_TIMEZONE_OPTIONS,
  defaultExpiry,
  quotationPeriodMonths
} from '../utils/coverPeriod'
import { parsePeriodStart } from '../../../shared/periodText'
import SectionOrderModal from './quotation-tabs/SectionOrderModal'
import { ADDED_WARRANTY_PREFIX, resolvePolicySurveyWarranty } from '../utils/surveyWarrantyText'
import { captureQuotationBaseline } from '../utils/policyQuotationSync'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { instalmentProblem, periodProblem } from '../../../shared/policyChecks'
import { MoneyInput } from './quotation-tabs/shared'
import { isPiLike } from '../../../shared/quotationTypes'
import { TypeChip, Combobox, DateInput } from './ui'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import { pointAt } from '../utils/pointAt'
import { htmlToPlainText } from '../utils/htmlToDocx'
import { ScreeningPanel } from './ScreeningPanel'
import BlueCardPeriod from './BlueCardPeriod'
import YearFolderChoice from './YearFolderChoice'
import {
  buildScreeningReportPdf,
  screeningReportFileName
} from '../services/ScreeningReportService'

interface PolicySetupWizardProps {
  quotationId: string
  onComplete: (policyId: string) => void
  onCancel: () => void
}

// Step ids stay 0-7 (validation, review links and conversion use them), but 6 steps show:
// Premium (2) renders inside Period (1), Survey Warranties (7) inside Subjectivities (6)
const STEP_LABELS = [
  'Vessel and cover',
  'Period and premium',
  'Premium',
  'Insured and bank',
  'Blue cards',
  'Review',
  'Subjectivities and warranties',
  'Survey Warranties'
]
const STEP_ICONS = [
  Ship,
  Calendar,
  DollarSign,
  Settings,
  Shield,
  ClipboardCheck,
  ListChecks,
  FileWarning
]
const STEP_HINTS = [
  'Vessels and alternative',
  'Dates, premium, instalments',
  'Premium and instalments',
  'Insured, commission, bank',
  'Blue cards to issue',
  'Check and create',
  'Kept on the policy',
  'Wording per vessel'
]

interface InsuredRow {
  entityId: string
  entityName: string // typed/selected name — may be a custom name with no matching entity
  role: string
  addressText: string
  addressLabel: string // internal name for a NEW address saved back to the entity
  addressId: string // id of a picked existing entity_address, '' when typing a new one
  isNew: boolean // true when addressText is a new address to save back to the entity
}

/** What is missing, and the `data-at` of the field to fill in */
interface Problem {
  text: string
  at: string
}
/** "Insured and bank": the folders of the policies are chosen there, after the period */
const FOLDER_STEP = 3

interface WizardData {
  // Step 1
  selectedVesselIds: string[]
  selectedAltId: string
  // Step 2
  inceptionDate: string
  inceptionTime: string
  expiryDate: string
  expiryTime: string
  timezone: string
  totalPremium: number
  // Payable premium per selected vessel (vesselId → amount). Each vessel becomes its own
  // policy, so a multi-vessel conversion must carry each vessel's own premium.
  vesselPremiums: Record<string, number>
  // Step 3
  instalmentDates: string[]
  instalmentAmounts: number[]
  // Days from inception of each instalment (its due date follows the inception)
  instalmentDays: number[]
  // Non-refundable: same model as the quotation — 1st instalment OR a percentage (or none)
  nonRefundableType: 'first_instalment' | 'percentage' | null
  nonRefundablePercent: number
  outstandingPremiumEnabled: boolean
  outstandingPremiumText: string
  // Step 4
  commissionEnabled: boolean
  commissionPercent: number | ''
  bankId: string
  /** '' while the field is cleared to type a new rate */
  exchangeRate: number | ''
  insuredByVessel: Record<string, InsuredRow[]> // vesselId → insured rows
  // Step 5
  blueCards: string[]
  blueCardNone: boolean
  blueCardAddressedTo: Record<string, string>
  blueCardInception: string
  blueCardExpiry: string
  blueCardOwners: Record<string, string> // cardType → entityId
  // LOL / Agreed Value Option selection
  selectedLolOptionId: string
  selectedAgreedValueOptionId: string
  // Per-policy section order override (null = use the policy-settings default for the type)
  sectionOrder: string[] | null
  // QR verification code toggle (P&I only; default from settings, off unless enabled)
  qrEnabled: boolean
  // Subjectivities kept for the resulting policy (quotation_subjectivity IDs). Empty = "NIL".
  selectedSubjectivityIds: string[]
  // Subjectivity compliance days printed on the policy (0 = prior inception)
  subjectivityDays: number
  // Survey warranty wording per vessel (converter vessel id -> warranty id -> text);
  // a missing entry uses the quotation's wording, '' removes the warranty. Points added in the
  // converter are kept here too, under an ADDED_WARRANTY_PREFIX id
  surveyWarrantyEdits: Record<string, Record<string, string>>
  // Vessel folder per converter vessel id: the policy's exports go to a year folder inside it
  policyFolders: Record<string, string>
  /** December, no folder for the start year yet: the year chosen, by folderKey */
  policyFolderYears: Record<string, number>
}

/**
 * What one vessel of a multi-vessel conversion can have of its own, by group: changing one field
 * makes the whole group the vessel's (a period without its instalment dates would be wrong).
 */
type GroupKey =
  | 'option'
  | 'periodInstalments'
  | 'outstanding'
  | 'commission'
  | 'bank'
  | 'subjectivities'
  | 'blueCards'
  | 'sectionOrder'
  | 'qr'
const VESSEL_GROUPS: Record<GroupKey, (keyof WizardData)[]> = {
  option: ['selectedAltId', 'selectedLolOptionId', 'selectedAgreedValueOptionId'],
  periodInstalments: [
    'inceptionDate',
    'inceptionTime',
    'expiryDate',
    'expiryTime',
    'timezone',
    'instalmentDates',
    'instalmentAmounts',
    'instalmentDays',
    'nonRefundableType',
    'nonRefundablePercent'
  ],
  outstanding: ['outstandingPremiumEnabled', 'outstandingPremiumText'],
  commission: ['commissionEnabled', 'commissionPercent'],
  bank: ['bankId', 'exchangeRate'],
  subjectivities: ['selectedSubjectivityIds', 'subjectivityDays'],
  blueCards: [
    'blueCards',
    'blueCardNone',
    'blueCardInception',
    'blueCardExpiry',
    'blueCardOwners',
    'blueCardAddressedTo'
  ],
  sectionOrder: ['sectionOrder'],
  qr: ['qrEnabled']
}
const GROUP_LABELS: Record<GroupKey, string> = {
  option: 'alternative / option',
  periodInstalments: 'period and instalments',
  outstanding: 'outstanding premium notice',
  commission: 'commission',
  bank: 'bank',
  subjectivities: 'subjectivities',
  blueCards: 'blue cards',
  sectionOrder: 'section order',
  qr: 'QR code'
}
const GROUP_OF: Partial<Record<keyof WizardData, GroupKey>> = Object.fromEntries(
  (Object.entries(VESSEL_GROUPS) as [GroupKey, (keyof WizardData)[]][]).flatMap(([g, keys]) =>
    keys.map((k) => [k, g])
  )
)
// The step where each group is edited
const GROUP_STEP: Record<GroupKey, number> = {
  option: 0,
  periodInstalments: 1,
  outstanding: 1,
  commission: 3,
  bank: 3,
  subjectivities: 6,
  blueCards: 4,
  sectionOrder: 3,
  qr: 3
}

/** An alternative covers a quotation vessel when it is not scoped, or scoped to it */
function altCovers(
  alt: QuotationPIAlternative | QuotationHullAlternative,
  quotationVesselId: string
): boolean {
  // Hull alternatives can be priced for one vessel of a fleet; P&I ones cover every vessel
  const hullScope = (alt as QuotationHullAlternative).vesselScopeId
  return !hullScope || hullScope === quotationVesselId
}

interface SurveyWarrantyItem {
  id: string
  text: string
  vesselScope: string[] | null
  alternativeId: string | null
}

type LolOptionLite = PremiumLolOption

// Payable premium per selected vessel + the instalment amounts (summed over vessels).
function seedPremiums(
  ctx: PremiumContext,
  selectedIds: string[],
  altId: string,
  lolId: string,
  instalmentCount: number
): { vesselPremiums: Record<string, number>; totalPremium: number; instalmentAmounts: number[] } {
  const vesselPremiums: Record<string, number> = {}
  for (const vid of selectedIds) {
    const qv = ctx.vessels.find((v) => (v.vesselId || v.id) === vid)
    if (!qv) continue
    vesselPremiums[vid] = computePayablePremium(
      vesselTechnical(ctx, qv, altId, lolId),
      ctx.quotation,
      ctx.discounts,
      qv
    )
  }
  const totalPremium = round2(Object.values(vesselPremiums).reduce((s, a) => s + a, 0))
  return {
    vesselPremiums,
    totalPremium,
    instalmentAmounts: sumVesselInstalments(vesselPremiums, instalmentCount)
  }
}

/** The converter's starting values (before the quotation is read) */
const INITIAL_DATA: WizardData = {
  selectedVesselIds: [],
  selectedAltId: '',
  inceptionDate: '',
  inceptionTime: '12:00',
  expiryDate: '',
  expiryTime: '12:00',
  timezone: DEFAULT_TIMEZONE_OPTIONS[0],
  totalPremium: 0,
  vesselPremiums: {},
  instalmentDates: [],
  instalmentAmounts: [],
  instalmentDays: [],
  nonRefundableType: null,
  nonRefundablePercent: 0,
  outstandingPremiumEnabled: false,
  outstandingPremiumText: '',
  commissionEnabled: false,
  commissionPercent: '',
  bankId: '',
  exchangeRate: 1,
  insuredByVessel: {},
  blueCards: [],
  blueCardNone: false,
  blueCardAddressedTo: {},
  blueCardInception: '',
  blueCardExpiry: '',
  blueCardOwners: {},
  selectedLolOptionId: '',
  selectedAgreedValueOptionId: '',
  sectionOrder: null,
  qrEnabled: false,
  selectedSubjectivityIds: [],
  subjectivityDays: 7,
  surveyWarrantyEdits: {},
  policyFolders: {},
  policyFolderYears: {}
}

/** safeHandle returns `{ error: true, message }` instead of throwing; null when the call succeeded. */
function ipcFailure(result: unknown): { message?: string } | null {
  if (result && typeof result === 'object' && 'error' in result && result.error) {
    const message = 'message' in result ? result.message : undefined
    return { message: typeof message === 'string' ? message : undefined }
  }
  return null
}

// Instalment due date: each 30 days = 1 calendar month from inception (month-end clamped)
function instalmentDueDate(inception: string, daysFromInception: number): string {
  return addMonthsISO(inception, Math.round(daysFromInception / 30))
}

/** Days from one YYYY-MM-DD to another */
function daysBetweenISO(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

/** When the inception date/time changed between `prev` and `next`: an expiry that followed the
 *  inception (or was empty) becomes the usual one (`months` later, 12 or the pro-rata period);
 *  an expiry typed by hand moves with the inception, so the period keeps its length. A new
 *  inception date also recalculates the instalment due dates. */
function applyInceptionChange(prev: WizardData, next: WizardData, months = 12): WizardData {
  if (!next.inceptionDate) return next
  let out = next
  if (next.inceptionDate !== prev.inceptionDate || next.inceptionTime !== prev.inceptionTime) {
    const expiryEdited = next.expiryDate !== prev.expiryDate || next.expiryTime !== prev.expiryTime
    const prevDefault = prev.inceptionDate
      ? defaultExpiry(prev.inceptionDate, prev.inceptionTime, months)
      : null
    const followed =
      !prevDefault ||
      !prev.expiryDate ||
      (prev.expiryDate === prevDefault.expiryDate && prev.expiryTime === prevDefault.expiryTime)
    if (expiryEdited) {
      /* both changed in one update (a copied period): keep the expiry given */
    } else if (followed) {
      out = { ...out, ...defaultExpiry(next.inceptionDate, next.inceptionTime, months) }
    } else if (next.inceptionDate !== prev.inceptionDate && prev.inceptionDate) {
      out = {
        ...out,
        expiryDate: addDaysISO(
          prev.expiryDate,
          daysBetweenISO(prev.inceptionDate, next.inceptionDate)
        )
      }
    }
  }
  // Blue card dates that followed the policy period (or were empty) keep following it
  if (!next.blueCardInception || next.blueCardInception === prev.inceptionDate)
    out = { ...out, blueCardInception: out.inceptionDate }
  if (!next.blueCardExpiry || next.blueCardExpiry === prev.expiryDate)
    out = { ...out, blueCardExpiry: out.expiryDate }
  if (next.inceptionDate !== prev.inceptionDate && next.instalmentDays.length > 0) {
    const inception = next.inceptionDate
    out = {
      ...out,
      instalmentDates: next.instalmentDays.map((days) => instalmentDueDate(inception, days))
    }
  }
  return out
}

// Fleet-level instalment amounts = per-vessel splits added together
function sumVesselInstalments(vesselPremiums: Record<string, number>, count: number): number[] {
  const totals = Array.from({ length: count }, () => 0)
  for (const amt of Object.values(vesselPremiums)) {
    splitInstalments(amt, count).forEach((a, i) => {
      totals[i] += a
    })
  }
  return totals.map(round2)
}

/** A broker is on the business when the quotation's customer is a broker, a c/o name is set, or
 *  an insured carries a Broker role. Commission (and so a Credit Advice) only applies then. */
function quoteHasBroker(q: Quotation | null, rows: InsuredRow[]): boolean {
  if (!q) return false
  // A direct client: coName holds the client itself, not a broker
  if (q.customerType === 'direct') return false
  if (q.customerType === 'broker' && q.customerEntityId) return true
  if (q.coName && q.coName.trim()) return true
  return rows.some((r) => /broker/i.test(r.role || ''))
}

interface KeptSetup {
  /** What the setup started with then */
  fresh: string
  data: WizardData
  overrides: Record<string, Partial<WizardData>>
  step: number
}

export default function PolicySetupWizard({
  quotationId,
  onComplete,
  onCancel
}: PolicySetupWizardProps): React.JSX.Element {
  const { theme } = useTheme()
  const isLight = theme === 'light' || theme === 'aurora'
  const { showSuccess, showError } = useToast()

  const [currentStep, setCurrentStep] = useState(0)
  const top = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const [converting, setConverting] = useState(false)
  // A double click on Create Policy must not create two policies
  const convertingRef = useRef(false)

  // Loaded data
  const [quotation, setQuotation] = useState<Quotation | null>(null)
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [piAlts, setPiAlts] = useState<QuotationPIAlternative[]>([])
  const [hullAlts, setHullAlts] = useState<QuotationHullAlternative[]>([])
  const [banks, setBanks] = useState<
    { id: string; name: string; details: string; order: number }[]
  >([])
  const [flagStates, setFlagStates] = useState<FlagState[]>([])
  const [timezoneOptions, setTimezoneOptions] = useState<string[]>(DEFAULT_TIMEZONE_OPTIONS)
  const [baseCurrency, setBaseCurrency] = useState('USD')

  // Wizard state
  const [data, setData] = useState<WizardData>(INITIAL_DATA)
  // The quotation's survey warranties (placeholders filled, policy wording)
  const [surveyItems, setSurveyItems] = useState<SurveyWarrantyItem[]>([])

  // Quotation subjectivities available to keep/uncheck in the wizard
  const [subjectivityItems, setSubjectivityItems] = useState<{ id: string; text: string }[]>([])

  const [lolOptions, setLolOptions] = useState<LolOptionLite[]>([])
  // Extra quotation discounts (beyond NCB/UPCC) + hull alternative × vessel premium matrix
  const [discounts, setDiscounts] = useState<QuotationDiscount[]>([])
  const [altVesselPrems, setAltVesselPrems] = useState<Record<string, number>>({})
  // War Settings default rates (premium maths when the quotation stored no rate)
  const [warDefaults, setWarDefaults] = useState<PremiumContext['warDefaults']>(undefined)
  const [agreedValueOptions, setAgreedValueOptions] = useState<QuotationAgreedValueOption[]>([])
  // Insured editor data
  const [allEntities, setAllEntities] = useState<{ id: string; name: string }[]>([])
  const [vesselLinks, setVesselLinks] = useState<Record<string, VesselAssured[]>>({})
  const [entityAddrs, setEntityAddrs] = useState<
    Record<string, { id: string; addressLine1: string; label?: string }[]>
  >({})
  // Vessels of this quotation that already have a policy (multi-vessel: convert the rest later)
  const [convertedVesselIds, setConvertedVesselIds] = useState<string[]>([])
  const [showSectionOrder, setShowSectionOrder] = useState(false)

  const isPI = quotation?.quotationTypeCode === 'P'
  // The usual policy period: a pro-rata quotation's own number of months, else a year
  const periodMonths = quotationPeriodMonths(quotation)
  const allAlts = useMemo(() => [...piAlts, ...hullAlts], [piAlts, hullAlts])
  const hasAlts = allAlts.length > 1
  const isMultiVessel = qVessels.length > 1
  // More than one vessel being converted now → one policy per vessel, each with its own premium
  const isMultiSelection = data.selectedVesselIds.length > 1

  // ---- One policy per vessel: each vessel can have its own choices ----
  // `data` holds what the vessels share ("All vessels"); `overrides[vid]` what one vessel has
  // of its own, by group (changing one field of a group makes the whole group the vessel's).
  const [overrides, setOverrides] = useState<Record<string, Partial<WizardData>>>({})
  // The start date written in the quotation's period wording, and "keep the dates as they are"
  const [wordingStart, setWordingStart] = useState<string | null>(null)
  const [datesKept, setDatesKept] = useState(false)
  // Vessels whose start was taken from their own record of the cover
  const [recordStarts, setRecordStarts] = useState<Record<string, string>>({})
  // What the steps show and edit: 'all' or one vessel id (multi-vessel conversions only)
  const [scopeRaw, setScope] = useState<string>('all')
  const scope =
    isMultiSelection && data.selectedVesselIds.includes(scopeRaw) ? scopeRaw : ('all' as const)
  const qvOf = (vid: string): QuotationVessel | undefined =>
    qVessels.find((v) => (v.vesselId || v.id) === vid)
  const vesselName = (vid: string): string => {
    const qv = qvOf(vid)
    return (qv?.name || qv?.vesselLabel || 'Vessel').toUpperCase()
  }
  const ownGroups = (vid: string): GroupKey[] =>
    (Object.keys(VESSEL_GROUPS) as GroupKey[]).filter((g) =>
      VESSEL_GROUPS[g].some((k) => k in (overrides[vid] || {}))
    )
  // A vessel's instalment amounts: its own edited split while it still adds up to its premium,
  // else its premium split over its instalments
  const amountsFor = (vid: string, eff: WizardData): number[] => {
    const prem = data.vesselPremiums[vid] || 0
    const own = overrides[vid]?.instalmentAmounts
    const count = eff.instalmentDates.length
    if (
      own &&
      own.length === count &&
      round2(own.reduce((t, a) => t + (a || 0), 0)) === round2(prem)
    )
      return own
    return splitInstalments(prem, count)
  }
  // One vessel's full view: the shared values, its own groups, its own premium
  const viewFor = (vid: string): WizardData => {
    const eff = { ...data, ...(overrides[vid] || {}) } as WizardData
    // Blue cards cover the vessel's own policy period, unless its cards have their own dates
    if (!('blueCardInception' in (overrides[vid] || {}))) {
      if (!data.blueCardInception || data.blueCardInception === data.inceptionDate)
        eff.blueCardInception = eff.inceptionDate
      if (!data.blueCardExpiry || data.blueCardExpiry === data.expiryDate)
        eff.blueCardExpiry = eff.expiryDate
    }
    if (!isMultiSelection) return eff
    const prem = data.vesselPremiums[vid] || 0
    return {
      ...eff,
      selectedVesselIds: [vid],
      vesselPremiums: { [vid]: prem },
      totalPremium: prem,
      instalmentAmounts: amountsFor(vid, eff)
    }
  }
  // "All vessels": the instalment amounts add up the vessels that follow the shared schedule
  const allView: WizardData = (() => {
    if (!isMultiSelection) return data
    const following = data.selectedVesselIds.filter(
      (vid) => !ownGroups(vid).includes('periodInstalments')
    )
    const prems = Object.fromEntries(following.map((vid) => [vid, data.vesselPremiums[vid] || 0]))
    return { ...data, instalmentAmounts: sumVesselInstalments(prems, data.instalmentDates.length) }
  })()
  const view: WizardData = scope === 'all' ? allView : viewFor(scope)
  // Policies whose start differs from the date in the quotation's period wording
  const periodMismatch: { vid: string; name: string; start: string; fromRecord: boolean }[] =
    !wordingStart || datesKept
      ? []
      : (isMultiSelection ? data.selectedVesselIds : ['all'])
          .map((vid) => {
            const start = vid === 'all' ? data.inceptionDate : viewFor(vid).inceptionDate
            return {
              vid,
              name: vid === 'all' ? '' : vesselName(vid),
              start,
              fromRecord:
                vid === 'all' ? !!recordStarts[data.selectedVesselIds[0]] : !!recordStarts[vid]
            }
          })
          .filter((m) => !!m.start && m.start !== wordingStart)
  // The alternative / limit option a vessel's premium is priced on
  const altOf = (vid: string): string => overrides[vid]?.selectedAltId ?? data.selectedAltId
  const lolOf = (vid: string): string =>
    overrides[vid]?.selectedLolOptionId ?? data.selectedLolOptionId
  // Price shown on an alternative: for a fleet priced per vessel, the vessels being converted
  // (the alternative itself holds the whole fleet's total)
  const altPrice = (alt: { id: string; premiumAmount?: number | null }): number | null => {
    if (qVessels.length > 1 && Object.keys(altVesselPrems).some((k) => k.startsWith(`${alt.id}:`)))
      return (scope === 'all' ? data.selectedVesselIds : [scope]).reduce((t, vid) => {
        const qvId = qVessels.find((v) => (v.vesselId || v.id) === vid)?.id || vid
        return t + (altVesselPrems[`${alt.id}:${qvId}`] || 0)
      }, 0)
    return alt.premiumAmount ?? null
  }
  const hasBroker = useMemo(
    () => quoteHasBroker(quotation, Object.values(data.insuredByVessel || {}).flat()),
    [quotation, data.insuredByVessel]
  )

  // Determine which steps to show
  const steps = useMemo(() => {
    const s = [0, 1, 3] // Vessel, Period and premium (with instalments), Insured and bank
    // Subjectivities and survey warranty wording share one step, shown when either exists
    if (subjectivityItems.length > 0 || surveyItems.length > 0) s.push(6)
    // Step 4 (Blue Cards) only for P&I
    if (isPI) s.push(4)
    s.push(5) // Review is always last
    return s
  }, [isPI, subjectivityItems.length, surveyItems.length])

  const currentStepIndex = steps.indexOf(currentStep)
  const isLastStep = currentStepIndex === steps.length - 1
  const isFirstStep = currentStepIndex === 0

  // Sanctions check of every party, run on reaching the last step: Create Policy needs it
  // clear, or gone ahead with a reason; only a confirmed match stops it
  const [screening, setScreening] = useState<SanctionsScreening | null>(null)
  const [screeningRunning, setScreeningRunning] = useState(false)
  const [screeningError, setScreeningError] = useState('')
  // What stops the user, said beside the buttons
  const [problem, setProblem] = useState<Problem | null>(null)
  const isWar = quotation?.quotationTypeCode === 'W'
  const declarations = useWarDeclarations(isWar ? qVessels.flatMap((v) => v.vesselId || []) : [])
  const declarationOf = (vid: string): WarDeclaration | null =>
    declarationFor(
      declarations.list || [],
      vid,
      quotation?.revisionGroupId || quotation?.id || '',
      viewFor(vid).inceptionDate
    )
  const screeningOk =
    !!screening &&
    (screening.outcome === 'CLEAR' || (!!screening.overrideAt && screening.outcome !== 'MATCH'))

  // Leaving (Back to Quotation, sidebar, Ctrl+K) asks first once the user changed anything
  // or moved past the first step
  const [touched, setTouched] = useState(false)
  // Leaving loses nothing: what was entered is kept on this PC and is there when the user comes
  // back. `fresh` = what the setup starts with; when that changed meanwhile, the user chooses
  const { user } = useAuth()
  const workKey = keptKey('policy-setup', user?.id, quotationId)
  const [fresh, setFresh] = useState<string | null>(null)
  const [kept, setKept] = useState<{ at: number; work: KeptSetup; used: boolean } | null>(null)
  const applyKept = (work: KeptSetup): void => {
    setData(work.data)
    setOverrides(work.overrides)
    setTouched(true)
    // The checks of the last step are made again
    setCurrentStep(work.step === 5 ? FOLDER_STEP : work.step)
  }
  useEffect(() => {
    if (loading) return
    // Once the loaded values are in place
    const timer = setTimeout(() => {
      const start = JSON.stringify([data, overrides])
      setFresh(start)
      const found = readKept<KeptSetup>(workKey)
      if (!found) return
      const same = found.value.fresh === start
      setKept({ at: found.at, work: found.value, used: same })
      if (same) applyKept(found.value)
    })
    return () => clearTimeout(timer)
    // Only when the quotation is loaded: `data` is then what the setup starts with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, workKey])
  // A folder chosen since the setup was opened (the war declaration, the vessel's page) is taken
  const withoutFolder = data.selectedVesselIds
    .filter((vid) => !(data.policyFolders[vid] || '').trim())
    .join(',')
  const folderless = useRef(withoutFolder)
  useEffect(() => {
    folderless.current = withoutFolder
  }, [withoutFolder])
  useEffect(() => {
    if (loading || currentStep !== FOLDER_STEP || !folderless.current) return
    let live = true
    window.api
      .policyGetVesselFolders(folderless.current.split(','))
      .then((found) => {
        if (!live || !found || isIpcError(found)) return
        setData((prev) => {
          const added = Object.entries(found).filter(
            ([vid, folder]) => folder && !(prev.policyFolders[vid] || '').trim()
          )
          if (!added.length) return prev
          return {
            ...prev,
            policyFolders: { ...prev.policyFolders, ...Object.fromEntries(added) }
          }
        })
      })
      .catch(() => {
        /* the folder is chosen by hand */
      })
    return () => {
      live = false
    }
  }, [loading, currentStep])
  useEffect(() => {
    if (loading || !fresh || !(touched || currentStepIndex > 0) || convertingRef.current) return
    keepWork<KeptSetup>(workKey, { fresh, data, overrides, step: currentStep })
  }, [loading, fresh, touched, currentStep, currentStepIndex, data, overrides, workKey])
  const startAgain = (): void => {
    forgetWork(workKey)
    setKept(null)
    if (kept?.used && fresh) {
      const [d, o] = JSON.parse(fresh)
      setData(d)
      setOverrides(o)
      setCurrentStep(steps[0])
      setProblem(null)
    }
    setTouched(false)
  }

  // A different quotation shows the loading state again (reset during render, not in the effect)
  const [loadedFor, setLoadedFor] = useState(quotationId)
  if (loadedFor !== quotationId) {
    setLoadedFor(quotationId)
    setLoading(true)
  }

  const loadData = useCallback(async () => {
    try {
      const [
        q,
        qv,
        bankData,
        instData,
        piAltsRes,
        hullAltsRes,
        fs,
        entRes,
        qaRes,
        eaRes,
        convRes,
        subjRes,
        swRes
      ] = await Promise.all([
        window.api.getQuotation(quotationId),
        window.api.getQuotationVessels(quotationId),
        window.api.bankGetAll(),
        window.api.getQuotationInstalments(quotationId),
        window.api.piGetQuotationAlternatives(quotationId),
        window.api.hullGetQuotationAlternatives(quotationId),
        window.api.getFlagStates(),
        window.api.getEntities(),
        window.api.getQuotationAssureds(quotationId),
        window.api.getEntityAddresses(),
        // Guard: preload may lag renderer on a hot-update (main/preload need a full rebuild)
        typeof window.api.policyGetConvertedVesselIds === 'function'
          ? window.api.policyGetConvertedVesselIds(quotationId)
          : Promise.resolve([]),
        window.api.getQuotationSubjectivities(quotationId),
        window.api.quotationSurveyWarrantyGetAll(quotationId)
      ])
      const alreadyConverted = Array.isArray(convRes) ? convRes : []
      setConvertedVesselIds(alreadyConverted)

      // Subjectivities: show the quotation's list, all kept by default
      const safeSubj = (Array.isArray(subjRes) ? subjRes : []).map((s) => ({
        id: s.id,
        text: s.text
      }))
      setSubjectivityItems(safeSubj)
      setSurveyItems(
        (Array.isArray(swRes) ? swRes : [])
          .slice()
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map((sw) => ({
            id: sw.id,
            text: resolvePolicySurveyWarranty(sw),
            vesselScope: Array.isArray(sw.vesselScope) ? sw.vesselScope : null,
            alternativeId: sw.alternativeId || null
          }))
      )
      setData((d) => ({ ...d, selectedSubjectivityIds: safeSubj.map((s) => s.id) }))

      if (!q || ('error' in q && q.error)) {
        showError('Failed to load quotation')
        return
      }

      setQuotation(q as Quotation)
      const vessels = Array.isArray(qv) ? qv : []
      setQVessels(vessels)
      if (Array.isArray(bankData)) setBanks(bankData)
      const safeInstalments = Array.isArray(instData) ? instData : []
      if (Array.isArray(fs)) setFlagStates(fs)

      const safePiAlts = Array.isArray(piAltsRes) ? piAltsRes : []
      const safeHullAlts = Array.isArray(hullAltsRes) ? hullAltsRes : []
      setPiAlts(safePiAlts)
      setHullAlts(safeHullAlts)

      // Insured editor: entities, per-entity address map, per-vessel insured rows (from quotation assureds)
      setAllEntities((Array.isArray(entRes) ? entRes : []).map((e) => ({ id: e.id, name: e.name })))
      const addrMap: Record<string, { id: string; addressLine1: string; label?: string }[]> = {}
      for (const a of Array.isArray(eaRes) ? eaRes : []) {
        if (!addrMap[a.entityId]) addrMap[a.entityId] = []
        addrMap[a.entityId].push({ id: a.id, addressLine1: a.addressLine1 || '', label: a.label })
      }
      setEntityAddrs(addrMap)
      const entName = (id: string): string =>
        (Array.isArray(entRes) ? entRes : []).find((e) => e.id === id)?.name || ''
      const safeQA = Array.isArray(qaRes) ? qaRes : []
      const insuredByVessel: Record<string, InsuredRow[]> = {}
      const addrList = Array.isArray(eaRes) ? eaRes : []
      // The assureds of each vessel: the address chosen for a role there goes on the policy
      const linkMap: Record<string, VesselAssured[]> = {}
      await Promise.all(
        vessels.map(async (v) => {
          if (v.vesselId)
            linkMap[v.vesselId] = asArray(await window.api.getVesselAssureds(v.vesselId))
        })
      )
      setVesselLinks(linkMap)
      for (const v of vessels) {
        const vid = (v.vesselId || v.id) as string
        insuredByVessel[vid] = safeQA
          .filter((a) => !a.vesselLabel || a.vesselLabel === v.vesselLabel)
          .map((a): InsuredRow => {
            const addr = quotedAddress(a, linkMap[vid] || [], addrList)
            return {
              entityId: a.entityId || '',
              entityName: a.name || (a.entityId ? entName(a.entityId) : '') || '',
              role: a.role || '',
              addressText: (a.entityId ? addr?.addressLine1 : a.addressText) || '',
              addressLabel: '',
              addressId: addr?.id || '',
              isNew: false
            }
          })
      }
      const allInsuredRows = Object.values(insuredByVessel).flat()
      // No owner picked = each vessel's own Registered Owner (the conversion resolves it per
      // vessel). A default taken from the first vessel put its owner on every vessel's cards.
      const defaultBlueCardOwners: Record<string, string> = {}

      // The lookups below do not depend on each other: they all start now (they ran one after
      // the other) and each step awaits only its own
      const quotRead = q as Quotation
      const soft = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)
      const lolAvRead = Promise.all([
        window.api.lolGetOptions(quotationId),
        window.api.hullGetAgreedValueOptions(quotationId)
      ])
      lolAvRead.catch(() => null)
      const tzRead = soft(window.api.getSetting('policy_timezones'))
      const baseCurRead = soft(window.api.getSetting('base_currency'))
      const priceReads = Promise.all([
        window.api.quotationDiscountGetByQuotation(quotationId),
        quotRead.quotationTypeCode === 'H'
          ? window.api.hullGetAltVesselPremiums(quotationId)
          : isPiLike(quotRead.quotationTypeCode)
            ? window.api.piGetAltVesselPremiums(quotationId)
            : Promise.resolve([]),
        quotRead.quotationTypeCode === 'W' ? window.api.warGetSettings() : Promise.resolve(null)
      ])
      priceReads.catch(() => null)
      const vesselPoliciesRead = new Map(
        vessels
          .filter((v) => v.vesselId)
          .map((v) => [
            (v.vesselId || v.id) as string,
            soft(window.api.getVesselDynamicPolicies(v.vesselId!))
          ])
      )
      const commTypeId = quotRead.policyTypeId || quotRead.quotationTypeId
      const commRead = commTypeId
        ? soft(window.api.commissionResolve(quotRead.customerEntityId || null, commTypeId))
        : Promise.resolve(null)
      const foldersRead = soft(
        window.api.policyGetVesselFolders(vessels.map((v) => (v.vesselId || v.id) as string))
      )
      const qrRead =
        (quotRead.quotationTypeCode || '') === 'P'
          ? soft(window.api.getSetting('qr_default_enabled'))
          : Promise.resolve(null)

      // Load LOL options and agreed value options
      let safeLolOptions: typeof lolOptions = []
      try {
        const [lolRes, avRes] = await lolAvRead
        if (Array.isArray(lolRes)) {
          safeLolOptions = lolRes
          setLolOptions(lolRes)
        }
        if (Array.isArray(avRes)) setAgreedValueOptions(avRes)
      } catch {
        /* ignore */
      }

      // Load custom timezones
      try {
        const tzSetting = await tzRead
        if (tzSetting) {
          const parsed = JSON.parse(tzSetting)
          if (Array.isArray(parsed) && parsed.length > 0) setTimezoneOptions(parsed)
        }
      } catch {
        /* use defaults */
      }

      // Load base currency
      try {
        const bcSetting = await baseCurRead
        if (bcSetting) setBaseCurrency(bcSetting)
      } catch {
        /* use default USD */
      }

      // Extra discounts + hull alternative × vessel premiums (both feed the payable maths)
      const quot = q as Quotation
      let safeDiscounts: QuotationDiscount[] = []
      const safeAltVesselPrems: Record<string, number> = {}
      let safeWarDefaults: PremiumContext['warDefaults'] = undefined
      try {
        const [discRes, avpRes, warRes] = await priceReads
        if (Array.isArray(discRes)) safeDiscounts = discRes
        if (warRes && !isIpcError(warRes))
          safeWarDefaults = { rate: warRes.defaultRate, excessRate: warRes.defaultExcessRate }
        for (const r of Array.isArray(avpRes) ? avpRes : []) {
          if (r.premiumAmount != null)
            safeAltVesselPrems[`${r.alternativeId}:${r.quotationVesselId}`] = Number(
              r.premiumAmount
            )
        }
      } catch {
        /* non-critical — falls back to fleet-level premiums */
      }
      setDiscounts(safeDiscounts)
      setAltVesselPrems(safeAltVesselPrems)
      setWarDefaults(safeWarDefaults)

      // Default alternative / LOL option = the first one (only when there is a real choice)
      const allAltsLocal = [...safePiAlts, ...safeHullAlts]
      const firstAltId = allAltsLocal.length > 1 ? allAltsLocal[0].id : ''
      const firstLolId =
        safeLolOptions.length > 0 && safeLolOptions.some((o) => o.premiumAmount != null)
          ? safeLolOptions[0].id
          : ''

      // Payable premium per vessel being converted (skip vessels that already have a policy),
      // so a multi-vessel conversion gives every policy its own premium and instalments.
      const initialSelection = vessels
        .map((v) => (v.vesselId || v.id) as string)
        .filter((id) => !alreadyConverted.includes(id))
      // The quotation's instalment plan; none = the full premium due on inception
      const instPlan: { daysFromInception: number }[] =
        safeInstalments.length > 0 ? safeInstalments : [{ daysFromInception: 0 }]
      const seeded = seedPremiums(
        {
          quotation: quot,
          vessels,
          piAlts: safePiAlts,
          hullAlts: safeHullAlts,
          lolOptions: safeLolOptions,
          altVesselPrems: safeAltVesselPrems,
          discounts: safeDiscounts,
          warDefaults: safeWarDefaults
        },
        initialSelection,
        firstAltId,
        firstLolId,
        instPlan.length
      )
      const payable = seeded.totalPremium
      let initDates: string[] = instPlan.map(() => '')
      const initAmounts = seeded.instalmentAmounts

      // Period: the quotation's policy typed on the vessel already keeps its dates; else each
      // vessel continues its own record of this cover (the policy the quotation renews, else its
      // active one); with none, the start date in the quotation's period wording;
      // else the vessel's P&I / Hull end. The start most of the vessels share is the shared
      // period; a vessel that starts on another day gets its own period. A start that differs
      // from the wording is shown in the Period step (the user picks).
      const months = quotationPeriodMonths(quot)
      const coverTypeId = quot.quotationTypeId || quot.policyTypeId || null
      const wording = parsePeriodStart(quot.periodText)
      setWordingStart(wording)
      setDatesKept(false)
      const startFor: Record<string, string> = {}
      // A war policy takes the period the reinsurer was given
      const declared: Record<string, WarDeclaration['content']> = {}
      if (quot.quotationTypeCode === 'W') {
        const list = await soft(
          window.api.warDeclarations(vessels.flatMap((v) => v.vesselId || []))
        )
        for (const vid of initialSelection) {
          const d =
            Array.isArray(list) && declarationFor(list, vid, quot.revisionGroupId || quot.id)
          if (d) declared[vid] = d.content
        }
      }
      const periodOf = (vid: string | undefined, start: string): Partial<WizardData> => {
        const d = vid ? declared[vid] : undefined
        return d && d.fromDate === start
          ? {
              inceptionTime: d.fromTime,
              expiryDate: d.toDate,
              expiryTime: d.toTime,
              timezone: d.timezone
            }
          : defaultExpiry(start, INITIAL_DATA.inceptionTime, months)
      }
      const fromRecord: Record<string, string> = {}
      await Promise.all(
        initialSelection.map(async (vid) => {
          const qvRow = vessels.find((v) => (v.vesselId || v.id) === vid)
          if (!qvRow?.vesselId) {
            if (wording) startFor[vid] = wording
            return
          }
          try {
            const read = await vesselPoliciesRead.get(vid)
            const pols = Array.isArray(read) ? read : []
            const own =
              typedPolicyStart(pols, coverTypeId, quot.renewedFromPolicyNumber, {
                wording,
                madeOn: quot.createdAt && new Date(quot.createdAt).toISOString()
              }) || resolveRenewalStart(pols, coverTypeId, quot.renewedFromPolicyNumber, false)
            if (own) fromRecord[vid] = own
            const d = declared[vid]?.fromDate || own || wording || startBesideOtherCover(pols)
            if (d) startFor[vid] = d
          } catch {
            if (wording) startFor[vid] = wording
          }
        })
      )
      setRecordStarts(fromRecord)
      const startCounts = new Map<string, number>()
      for (const vid of initialSelection)
        if (startFor[vid]) startCounts.set(startFor[vid], (startCounts.get(startFor[vid]) || 0) + 1)
      let inception = ''
      for (const vid of initialSelection) {
        const d = startFor[vid]
        if (d && (!inception || (startCounts.get(d) || 0) > (startCounts.get(inception) || 0)))
          inception = d
      }
      const firstExpiry = inception
        ? periodOf(
            initialSelection.find((v) => startFor[v] === inception && declared[v]),
            inception
          )
        : null
      const expiry = firstExpiry?.expiryDate || ''

      // Calculate instalment dates from inception if we have both
      if (inception) {
        initDates = instPlan.map((inst) => instalmentDueDate(inception, inst.daysFromInception))
      }
      // A vessel of a multi-vessel conversion that starts on another day: its own period
      const ownPeriods: Record<string, Partial<WizardData>> = {}
      if (initialSelection.length > 1) {
        for (const vid of initialSelection) {
          const s = startFor[vid]
          if (!s || s === inception) continue
          ownPeriods[vid] = {
            inceptionDate: s,
            inceptionTime: INITIAL_DATA.inceptionTime,
            timezone: INITIAL_DATA.timezone,
            ...periodOf(vid, s),
            instalmentDays: instPlan.map((inst) => inst.daysFromInception),
            instalmentDates: instPlan.map((inst) => instalmentDueDate(s, inst.daysFromInception)),
            instalmentAmounts: splitInstalments(seeded.vesselPremiums[vid] || 0, instPlan.length),
            nonRefundableType: (quot.nonRefundableType as WizardData['nonRefundableType']) || null,
            nonRefundablePercent: quot.nonRefundablePercent || 0
          }
        }
      }

      // Resolve commission from hierarchy: customer override → policy type default
      let resolvedCommission: number | '' = ''
      {
        const comm = await commRead
        if (typeof comm === 'number') resolvedCommission = comm
      }

      // Each vessel's folder from its last conversion
      let policyFolders: Record<string, string> = {}
      {
        // none = chosen in the Review step
        const res = await foldersRead
        if (res && !isIpcError(res)) policyFolders = res
      }

      // QR default (P&I only) — settings toggle pre-fills the per-policy choice
      const qrDefault = (await qrRead) === 'true'

      setData((prev) =>
        applyInceptionChange(
          prev,
          {
            ...prev,
            // Don't pre-select vessels that already have a policy (avoids duplicate conversion)
            selectedVesselIds: initialSelection,
            selectedAltId: firstAltId,
            selectedLolOptionId: firstLolId,
            inceptionDate: inception,
            expiryDate: expiry,
            ...firstExpiry,
            totalPremium: payable,
            vesselPremiums: seeded.vesselPremiums,
            instalmentDates: initDates,
            instalmentAmounts: initAmounts,
            instalmentDays: instPlan.map((inst) => inst.daysFromInception),
            nonRefundableType: (quot.nonRefundableType as WizardData['nonRefundableType']) || null,
            nonRefundablePercent: quot.nonRefundablePercent || 0,
            // No broker on the business = no commission by default (can still be ticked by hand)
            commissionEnabled:
              quoteHasBroker(quot, allInsuredRows) &&
              resolvedCommission !== '' &&
              Number(resolvedCommission) > 0,
            commissionPercent: resolvedCommission,
            insuredByVessel,
            outstandingPremiumEnabled: !!quot.outstandingPremiumEnabled,
            outstandingPremiumText: htmlToPlainText(quot.outstandingPremiumText || ''),
            blueCardInception: inception,
            blueCardExpiry: expiry,
            blueCardOwners: defaultBlueCardOwners,
            qrEnabled: qrDefault,
            policyFolders
          },
          months
        )
      )
      // Vessel-scoped alternatives: a vessel the first alternative does not cover gets its own
      const vesselAlts: Record<string, Partial<WizardData>> = {}
      for (const v of vessels) {
        const vid = (v.vesselId || v.id) as string
        if (!initialSelection.includes(vid) || !firstAltId) continue
        const first = allAltsLocal.find((a) => a.id === firstAltId)
        if (first && altCovers(first, v.id)) continue
        const own = allAltsLocal.find((a) => altCovers(a, v.id))
        if (own) vesselAlts[vid] = { selectedAltId: own.id }
      }
      if (Object.keys(vesselAlts).length > 0 || Object.keys(ownPeriods).length > 0) {
        const seededOverrides: Record<string, Partial<WizardData>> = {}
        for (const vid of new Set([...Object.keys(vesselAlts), ...Object.keys(ownPeriods)]))
          seededOverrides[vid] = { ...(ownPeriods[vid] || {}), ...(vesselAlts[vid] || {}) }
        setOverrides(seededOverrides)
      }
      if (Object.keys(vesselAlts).length > 0) {
        setData((prev) => {
          const vesselPremiums: Record<string, number> = Object.fromEntries(
            Object.entries(prev.vesselPremiums).map(([vid, amt]) => {
              const qv = vessels.find((x) => (x.vesselId || x.id) === vid)
              const alt = vesselAlts[vid]?.selectedAltId
              if (!qv || !alt) return [vid, amt]
              return [
                vid,
                computePayablePremium(
                  vesselTechnical(
                    {
                      quotation: quot,
                      vessels,
                      piAlts: safePiAlts,
                      hullAlts: safeHullAlts,
                      lolOptions: safeLolOptions,
                      altVesselPrems: safeAltVesselPrems,
                      discounts: safeDiscounts,
                      warDefaults: safeWarDefaults
                    },
                    qv,
                    alt,
                    firstLolId
                  ),
                  quot,
                  safeDiscounts,
                  qv
                )
              ]
            })
          )
          // The total and the instalment amounts follow the vessels' own premiums
          return {
            ...prev,
            vesselPremiums,
            totalPremium: round2(Object.values(vesselPremiums).reduce((t, a) => t + a, 0)),
            instalmentAmounts: sumVesselInstalments(vesselPremiums, prev.instalmentDates.length)
          }
        })
      }
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [quotationId, showError])

  useEffect(() => {
    const run = async (): Promise<void> => {
      await loadData()
    }
    void run()
  }, [loadData])

  // Inception changes re-derive the expiry date/time and the instalment dates
  // (applied in the same update, see applyInceptionChange)
  const updateData = (partial: Partial<WizardData>): void => {
    setTouched(true)
    setData((prev) => applyInceptionChange(prev, { ...prev, ...partial }, periodMonths))
  }

  // An edit made on the current scope: "All vessels" edits the shared values; a vessel's view
  // makes the groups it touches that vessel's own (premium edits go to its own premium)
  const updateScoped = (partial: Partial<WizardData>): void => updateFor(scope, partial)

  // The same, on a given scope ('all' or one vessel)
  const updateFor = (target: string, partial: Partial<WizardData>): void => {
    if (target === 'all' || !isMultiSelection) return updateData(partial)
    const vid = target
    setTouched(true)
    // A premium change re-splits the vessel's instalments by itself: that alone does not make
    // its period and instalments its own (only a real edit of them does)
    if (
      partial.instalmentAmounts &&
      Object.keys(partial).every(
        (k) => k === 'instalmentAmounts' || k === 'totalPremium' || k === 'vesselPremiums'
      )
    ) {
      const prem = partial.totalPremium ?? view.totalPremium
      const even = splitInstalments(prem || 0, partial.instalmentAmounts.length)
      if (even.every((a, i) => round2(a) === round2(partial.instalmentAmounts![i] || 0))) {
        const rest = { ...partial }
        delete rest.instalmentAmounts
        partial = rest
      }
    }
    const shared: Partial<WizardData> = {}
    const own: Partial<WizardData> = {}
    for (const [k, val] of Object.entries(partial) as [keyof WizardData, never][]) {
      if (GROUP_OF[k]) (own as Record<string, unknown>)[k] = val
      else if (k === 'totalPremium') {
        /* below: the vessel's own premium */
      } else if (k === 'vesselPremiums' || k === 'selectedVesselIds') {
        /* a vessel view never changes the selection; its premium is handled below */
      } else (shared as Record<string, unknown>)[k] = val
    }
    const prem =
      partial.totalPremium ?? (partial.vesselPremiums ? partial.vesselPremiums[vid] : undefined)
    if (Object.keys(shared).length > 0 || prem != null)
      setData((prev) => ({
        ...prev,
        ...shared,
        ...(prem != null
          ? {
              vesselPremiums: { ...prev.vesselPremiums, [vid]: round2(prem) },
              totalPremium: round2(
                Object.entries({ ...prev.vesselPremiums, [vid]: round2(prem) })
                  .filter(([id]) => prev.selectedVesselIds.includes(id))
                  .reduce((t, [, a]) => t + a, 0)
              )
            }
          : {})
      }))
    if (Object.keys(own).length === 0) return
    setOverrides((prevAll) => {
      // As the vessel sees it now (its own period's card dates, its own instalment split)
      const before = { ...viewFor(vid), ...(prevAll[vid] || {}) } as WizardData
      // The whole group of each touched field becomes the vessel's (as it stands now)
      const mine: Partial<WizardData> = { ...(prevAll[vid] || {}) }
      for (const k of Object.keys(own) as (keyof WizardData)[])
        for (const gk of VESSEL_GROUPS[GROUP_OF[k]!])
          if (!(gk in mine)) (mine as Record<string, unknown>)[gk] = before[gk]
      const after = applyInceptionChange(
        before,
        { ...before, ...mine, ...own } as WizardData,
        periodMonths
      )
      for (const gk of Object.keys(mine) as (keyof WizardData)[])
        (mine as Record<string, unknown>)[gk] = after[gk]
      return { ...prevAll, [vid]: mine }
    })
  }

  // Back to the shared values for one group of a vessel
  const resetGroup = (vid: string, group: GroupKey): void => {
    setOverrides((prevAll) => {
      const mine = { ...(prevAll[vid] || {}) }
      for (const k of VESSEL_GROUPS[group]) delete (mine as Record<string, unknown>)[k]
      return { ...prevAll, [vid]: mine }
    })
    if (group === 'option') {
      const qv = qvOf(vid)
      if (qv && quotation)
        setData((prev) => ({
          ...prev,
          vesselPremiums: {
            ...prev.vesselPremiums,
            [vid]: payableFor(qv, prev.selectedAltId, prev.selectedLolOptionId)
          }
        }))
    }
  }

  // Default day-from-inception spacing per instalment count (mirrors PremiumTab)
  const instalmentDaysFor = (count: number, index: number): number => {
    const known: Record<number, number[]> = {
      1: [0],
      2: [0, 180],
      3: [0, 120, 240],
      4: [0, 90, 180, 270],
      12: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
    }
    return known[count]?.[index] ?? Math.round((index * 360) / count)
  }

  // Change the number of instalments: rebuild dates (from inception) and split the premium evenly
  const changeInstalmentCount = (rawCount: number): void => {
    const count = Math.max(1, Math.min(24, Math.floor(rawCount) || 1))
    const newInstalments: QuotationInstalment[] = Array.from({ length: count }, (_, i) => ({
      id: `wiz-inst-${i}`,
      quotationId,
      instalmentNumber: i + 1,
      daysFromInception: instalmentDaysFor(count, i)
    }))
    const dates = view.inceptionDate
      ? newInstalments.map((inst) => instalmentDueDate(view.inceptionDate, inst.daysFromInception))
      : Array.from({ length: count }, () => '')
    const amounts =
      isMultiSelection && scope === 'all'
        ? sumVesselInstalments(data.vesselPremiums, count)
        : splitInstalments(view.totalPremium || 0, count)
    updateScoped({
      instalmentDays: newInstalments.map((i) => i.daysFromInception),
      instalmentDates: dates,
      instalmentAmounts: amounts
    })
  }

  // Instalment dates copied from another policy: its number of instalments and due dates; the
  // amounts are split again on this premium (days from inception kept for an inception change)
  const applyCopiedDates = (dates: string[]): void => {
    const count = dates.length
    if (count === 0) return
    const inc = view.inceptionDate ? Date.parse(view.inceptionDate) : NaN
    const newInstalments: QuotationInstalment[] = dates.map((d, i) => ({
      id: `wiz-inst-${i}`,
      quotationId,
      instalmentNumber: i + 1,
      daysFromInception:
        !isNaN(inc) && d
          ? Math.round((Date.parse(d) - inc) / 86400000)
          : instalmentDaysFor(count, i)
    }))
    const amounts =
      isMultiSelection && scope === 'all'
        ? sumVesselInstalments(data.vesselPremiums, count)
        : splitInstalments(view.totalPremium || 0, count)
    updateScoped({
      instalmentDays: newInstalments.map((i) => i.daysFromInception),
      instalmentDates: [...dates],
      instalmentAmounts: amounts
    })
  }

  const premiumCtx = (): PremiumContext => ({
    quotation: quotation!,
    vessels: qVessels,
    piAlts,
    hullAlts,
    lolOptions,
    altVesselPrems,
    discounts,
    warDefaults
  })
  // One vessel's payable premium on an alternative / limit option
  const payableFor = (qv: QuotationVessel, altId: string, lolId: string): number =>
    computePayablePremium(
      vesselTechnical(premiumCtx(), qv, altId, lolId),
      quotation!,
      discounts,
      qv
    )
  // Re-derive per-vessel payable premiums + instalment amounts for a selection / alternative /
  // LOL: a vessel with its own option keeps it
  const reseedPremiums = (
    selection: string[],
    altId: string,
    lolId: string
  ): Partial<WizardData> => {
    if (!quotation) return {}
    const seeded = seedPremiums(premiumCtx(), selection, altId, lolId, data.instalmentDates.length)
    for (const vid of selection) {
      const own = overrides[vid]
      if (!own || (own.selectedAltId == null && own.selectedLolOptionId == null)) continue
      const qv = qvOf(vid)
      if (qv)
        seeded.vesselPremiums[vid] = payableFor(
          qv,
          own.selectedAltId ?? altId,
          own.selectedLolOptionId ?? lolId
        )
    }
    seeded.totalPremium = round2(Object.values(seeded.vesselPremiums).reduce((t, a) => t + a, 0))
    seeded.instalmentAmounts = sumVesselInstalments(
      seeded.vesselPremiums,
      data.instalmentDates.length
    )
    return seeded
  }
  // A vessel's payable premium as quoted, on the option it is converted with
  const quotedPayableFor = (vid: string): number | null => {
    const qv = qvOf(vid)
    if (!qv || !quotation) return null
    try {
      return round2(payableFor(qv, altOf(vid), lolOf(vid)))
    } catch {
      return null
    }
  }
  const computePayable = (techPremium: number): number =>
    quotation ? computePayablePremium(techPremium, quotation, discounts) : techPremium

  // Hull technical premium (selected alternative, else quotation premium) — excludes IV
  const hullTechnical = (() => {
    const piAlt = piAlts.find((a) => a.id === view.selectedAltId)
    const hullAlt = hullAlts.find((a) => a.id === view.selectedAltId)
    const altPremium = piAlt?.premiumAmount ?? hullAlt?.premiumAmount ?? null
    return altPremium != null ? altPremium : quotation?.premiumAmount || 0
  })()

  // Named-assured options for blue cards — unique insured entities across selected vessels (Registered Owner first)
  const ownerOptions = (() => {
    const seen = new Set<string>()
    const opts: { id: string; name: string; role: string }[] = []
    for (const vid of view.selectedVesselIds) {
      for (const r of data.insuredByVessel[vid] || []) {
        if (!r.entityId || seen.has(r.entityId)) continue
        seen.add(r.entityId)
        opts.push({ id: r.entityId, name: r.entityName, role: r.role })
      }
    }
    opts.sort((a, b) => {
      const ao = a.role.toLowerCase().includes('registered owner') ? 0 : 1
      const bo = b.role.toLowerCase().includes('registered owner') ? 0 : 1
      return ao - bo
    })
    return opts
  })()

  const handleAltChange = (altId: string): void => {
    if (!quotation) return
    if (scope !== 'all') {
      const qv = qvOf(scope)
      updateScoped({
        selectedAltId: altId,
        ...(qv ? { totalPremium: payableFor(qv, altId, lolOf(scope)) } : {})
      })
      return
    }
    updateData({
      selectedAltId: altId,
      ...reseedPremiums(data.selectedVesselIds, altId, data.selectedLolOptionId)
    })
  }
  const handleLolChange = (lolId: string): void => {
    if (scope !== 'all') {
      const qv = qvOf(scope)
      updateScoped({
        selectedLolOptionId: lolId,
        ...(qv ? { totalPremium: payableFor(qv, altOf(scope), lolId) } : {})
      })
      return
    }
    updateData({
      selectedLolOptionId: lolId,
      ...reseedPremiums(data.selectedVesselIds, data.selectedAltId, lolId)
    })
  }

  // Edit one vessel's payable premium (multi-vessel conversion) → re-split that vessel's instalments
  const updateVesselPremium = (vid: string, amount: number): void => {
    const vesselPremiums = { ...data.vesselPremiums, [vid]: round2(amount) }
    updateData({
      vesselPremiums,
      totalPremium: round2(Object.values(vesselPremiums).reduce((s, a) => s + a, 0)),
      instalmentAmounts: sumVesselInstalments(vesselPremiums, data.instalmentDates.length)
    })
  }

  const recalcPremiumFromInstalments = (amounts: number[]): void => {
    const sum = round2(amounts.reduce((s, a) => s + (a || 0), 0))
    if (scope !== 'all') {
      updateScoped({ instalmentAmounts: amounts, totalPremium: sum })
      return
    }
    const only = data.selectedVesselIds[0]
    updateData({
      instalmentAmounts: amounts,
      totalPremium: sum,
      ...(only ? { vesselPremiums: { [only]: sum } } : {})
    })
  }

  // Validation per step
  const validateStep = (step: number, d: WizardData = data): Problem | null => {
    switch (step) {
      case 0: // Vessel & Alternative
        if (d.selectedVesselIds.length === 0)
          return { text: 'Select at least one vessel', at: 'vessels' }
        if (hasAlts && !d.selectedAltId)
          return { text: 'Please select an alternative', at: 'alternative' }
        if (hasAlts && d.selectedVesselIds.length === 1) {
          const qv = qvOf(d.selectedVesselIds[0])
          const alt = allAlts.find((a) => a.id === d.selectedAltId)
          if (qv && alt && !altCovers(alt, qv.id))
            return {
              text: `${alt.label || 'This alternative'} is not for this vessel: choose its own`,
              at: 'alternative'
            }
        }
        if (lolOptions.length > 1 && !d.selectedLolOptionId)
          return { text: 'Please select a limit of liability option', at: 'lol' }
        return null
      case 1: // Period & Premium
        if (!d.inceptionDate) return { text: 'Inception date is required', at: 'inception' }
        if (!d.expiryDate) return { text: 'Expiry date is required', at: 'expiry' }
        if (!d.inceptionTime) return { text: 'Inception time is required', at: 'inceptionTime' }
        if (!d.expiryTime) return { text: 'Expiry time is required', at: 'expiryTime' }
        if (!d.timezone.trim()) return { text: 'Timezone is required', at: 'timezone' }
        {
          const bad = periodProblem(d, formatDate)
          if (bad) return { text: bad, at: 'expiry' }
        }
        if (d.totalPremium <= 0) return { text: 'Premium must be greater than 0', at: 'premium' }
        return validateStep(2, d) // instalments are on the same step
      case 2: // Instalments
        if (d.instalmentDates.some((d) => !d))
          return { text: 'All instalment dates are required', at: 'instalments' }
        if (d.instalmentAmounts.some((a) => !a || a <= 0))
          return { text: 'All instalment amounts must be greater than 0', at: 'instalments' }
        {
          const bad = instalmentProblem(
            d.instalmentDates.map((dueDate, i) => ({
              dueDate,
              amount: d.instalmentAmounts[i] || 0
            })),
            d,
            null,
            formatDate
          )
          if (bad) return { text: bad, at: 'instalments' }
        }
        if (isMultiSelection) {
          const zero = d.selectedVesselIds.find((vid) => !(d.vesselPremiums[vid] > 0))
          if (zero) {
            const qv = qVessels.find((v) => (v.vesselId || v.id) === zero)
            return {
              text: `Premium for ${(qv?.name || qv?.vesselLabel || 'a vessel').toUpperCase()} must be greater than 0`,
              at: 'premium'
            }
          }
        }
        return null
      case 3: {
        // Details. Every vessel needs an insured: the policy prints none otherwise
        const noInsured = d.selectedVesselIds.find(
          (vid) => !(d.insuredByVessel[vid] || []).some((r) => r.entityName.trim())
        )
        if (noInsured) {
          const qv = qVessels.find((v) => (v.vesselId || v.id) === noInsured)
          return {
            text: `Add the insured for ${(qv?.name || qv?.vesselLabel || 'the vessel').toUpperCase()}`,
            at: 'insured'
          }
        }
        if (!d.bankId && banks.length > 0) return { text: 'Please select a bank', at: 'bank' }
        if (d.commissionEnabled && !(Number(d.commissionPercent) > 0))
          return {
            text: 'Enter the commission %, or untick "Include commission"',
            at: 'commission'
          }
        if ((quotation?.premiumCurrency || 'USD') !== baseCurrency && !(Number(d.exchangeRate) > 0))
          return {
            text: `Enter the exchange rate (${quotation?.premiumCurrency || 'USD'} to ${baseCurrency})`,
            at: 'exchangeRate'
          }
        return null
      }
      case 4: // Blue Cards
        if (!d.blueCardNone && d.blueCards.length === 0)
          return { text: 'Please select blue cards or choose "None"', at: 'blueCards' }
        return null
      default:
        return null
    }
  }

  // Every vessel is checked on its own values (one policy each); the error names the vessel and
  // shows its view
  const checkStep = (step: number): Problem | null => {
    if (!isMultiSelection) return validateStep(step, data)
    if (step === 0 && data.selectedVesselIds.length === 0)
      return { text: 'Select at least one vessel', at: 'vessels' }
    const errors = data.selectedVesselIds.map((vid) => validateStep(step, viewFor(vid)))
    // Missing on every vessel: it is filled in once, for all of them
    if (scope === 'all' && errors[0] && errors.every((e) => e?.text === errors[0]!.text))
      return errors[0]
    const at = errors.findIndex(Boolean)
    const found = errors[at]
    if (!found) return null
    const vid = data.selectedVesselIds[at]
    setScope(vid)
    return { ...found, text: `${vesselName(vid)}: ${found.text}` }
  }

  /** Says what is missing beside the buttons and takes the user to it, on its own step */
  const stopAt = (found: Problem, step: number = currentStep): void => {
    setProblem(found)
    if (step !== currentStep) setCurrentStep(step)
    pointAt(found.at)
  }

  /** December: a policy starting in a year without a folder asks which one to use */
  const yearProblem = async (): Promise<Problem | null> => {
    for (const vid of data.selectedVesselIds) {
      const base = (data.policyFolders[vid] || '').trim()
      const start = startYearOf(viewFor(vid).inceptionDate)
      if (!base || data.policyFolderYears[folderKey(vid, base, start)]) continue
      const place = await window.api.policyPreviewFolder(base, start)
      if (place && !isIpcError(place) && place.askYears)
        return { text: `Choose the year folder of ${vesselName(vid)}`, at: `year-${vid}` }
    }
    return null
  }

  const handleNext = async (): Promise<void> => {
    const found =
      checkStep(currentStep) ||
      (currentStep === FOLDER_STEP ? await yearProblem().catch(() => null) : null)
    if (found) return stopAt(found)
    setProblem(null)
    const nextIndex = currentStepIndex + 1
    if (nextIndex < steps.length) setCurrentStep(steps[nextIndex])
    // The next step from its title, not from where the button of the last one was
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }))
    if (steps[nextIndex] === 5) void runScreening()
  }

  const runScreening = async (): Promise<void> => {
    if (!quotation) return
    setScreening(null)
    setScreeningError('')
    setScreeningRunning(true)
    try {
      // The insureds as edited here (the quotation's vessels, assureds and customer are added
      // by the screening itself)
      const extraParties = data.selectedVesselIds.flatMap((vid) =>
        (data.insuredByVessel[vid] || [])
          .map((r) => ({
            kind: (r.entityId ? 'entity' : 'name') as 'entity' | 'name',
            id: r.entityId || null,
            name:
              (r.entityName || '').trim() ||
              allEntities.find((e) => e.id === r.entityId)?.name ||
              '',
            role: r.role || 'Assured'
          }))
          .filter((p) => p.name)
      )
      setScreening(
        await window.api.screeningCreate({
          trigger: 'conversion',
          contextType: 'quotation',
          contextId: quotation.id,
          vesselIds: data.selectedVesselIds,
          extraParties
        })
      )
    } catch (err) {
      setScreeningError((err instanceof Error && err.message) || 'The sanctions check failed')
    } finally {
      setScreeningRunning(false)
    }
  }

  const handleBack = (): void => {
    const prevIndex = currentStepIndex - 1
    setProblem(null)
    if (prevIndex >= 0) setCurrentStep(steps[prevIndex])
  }

  const goToStep = (step: number): void => {
    const targetIndex = steps.indexOf(step)
    if (targetIndex < 0) return
    // Only allow going to completed steps
    if (targetIndex < currentStepIndex) {
      setProblem(null)
      setCurrentStep(step)
    }
  }

  const handleConvert = async (): Promise<void> => {
    if (!quotation || convertingRef.current) return
    // Validate all steps
    for (const step of steps.slice(0, -1)) {
      const found = checkStep(step)
      if (found) return stopAt(found, step)
    }
    if (!screening || !screeningOk) {
      stopAt({
        text: 'See the sanctions check: review the possible matches or go ahead with a reason',
        at: 'screening'
      })
      return
    }
    const noFolder = data.selectedVesselIds.filter((vid) => !(data.policyFolders[vid] || '').trim())
    if (noFolder.length > 0) {
      const answer = await choiceDialog(
        `${noFolder.map(vesselName).join(', ')}: no folder is chosen. Without one, each export asks where to save. It can be set later on the policy (Actions, Set folder).`,
        {
          title: 'Policy folder',
          options: [
            { value: 'choose', label: 'Choose the folder' },
            { value: 'later', label: 'Create without it' }
          ]
        }
      )
      if (answer !== 'later') {
        if (answer) stopAt({ text: 'Choose the folder', at: `folder-${noFolder[0]}` }, FOLDER_STEP)
        return
      }
    }
    const year = await yearProblem().catch(() => null)
    if (year) return stopAt(year, FOLDER_STEP)
    setProblem(null)

    convertingRef.current = true
    setConverting(true)
    try {
      // The year folder of each policy: its start year, or the one chosen for it in December
      const folderYears: Record<string, number> = {}
      for (const vid of data.selectedVesselIds) {
        const base = data.policyFolders[vid]
        const start = startYearOf(viewFor(vid).inceptionDate)
        const chosen = data.policyFolderYears[folderKey(vid, base, start)]
        folderYears[vid] = chosen || start
      }
      // Another policy of the cover for the same days is only said
      const coverId = quotation.quotationTypeId || quotation.policyTypeId || ''
      const twins = (
        await Promise.all(
          data.selectedVesselIds.map((vid) =>
            beforeConversion(vid, vesselName(vid), quotation.quotationTypeName || 'policy', {
              typeId: coverId,
              from: viewFor(vid).inceptionDate,
              to: viewFor(vid).expiryDate
            }).catch(() => '')
          )
        )
      ).filter(Boolean)
      if (
        twins.length &&
        !(await confirmDialog(`${twins.join('\n\n')}\n\nCreate the policy?`, {
          title: 'Policies on the vessel',
          confirmLabel: 'Create anyway',
          isDangerous: false
        }))
      )
        return
      const commPct =
        data.commissionEnabled && typeof data.commissionPercent === 'number'
          ? data.commissionPercent
          : 0
      // Flatten the per-vessel insured lists into a single array with vesselId
      const insured = Object.entries(data.insuredByVessel).flatMap(([vesselId, rows]) =>
        (rows || [])
          .filter((r) => r.entityId || (r.entityName || '').trim())
          .map((r) => ({
            vesselId,
            entityId: r.entityId,
            entityName: (r.entityName || '').trim(),
            role: r.role,
            addressText: r.addressText || '',
            addressLabel: (r.addressLabel || '').trim(),
            isNewAddress: !!r.isNew
          }))
      )
      // Each vessel gets its own policy → its own premium + instalment split. A single vessel
      // keeps the instalment amounts exactly as edited in the wizard.
      const instCount = data.instalmentDates.length
      const perVessel: Record<
        string,
        { premiumAmount: number; instalmentAmounts: number[]; breakdown: PremiumBreakdown | null }
      > = {}
      for (const vid of data.selectedVesselIds) {
        const v = viewFor(vid)
        const prem = isMultiSelection ? data.vesselPremiums[vid] || 0 : data.totalPremium || 0
        // The premium taken apart with the quotation's discounts on the vessel's option (the
        // server moves it to a typed payable, rates kept), so the policy keeps its technical
        // premium, NCB and UPCC
        const qv = qvOf(vid)
        let breakdown: PremiumBreakdown | null = null
        if (qv && quotation) {
          try {
            breakdown = premiumBreakdown(
              vesselTechnical(premiumCtx(), qv, altOf(vid), lolOf(vid)),
              quotation,
              discounts,
              qv
            )
          } catch {
            breakdown = null
          }
        }
        perVessel[vid] = {
          premiumAmount: prem,
          instalmentAmounts: isMultiSelection
            ? v.instalmentAmounts
            : data.instalmentAmounts.slice(0, instCount),
          breakdown
        }
      }
      // A multi-vessel conversion sends every vessel's full set of its own values (the server
      // lays them over the shared ones); one vessel sends exactly what it always did
      const vesselOverrides: Record<string, ConversionVesselOverrides> | null = isMultiSelection
        ? Object.fromEntries(
            data.selectedVesselIds.map((vid) => {
              const v = viewFor(vid)
              const pct =
                v.commissionEnabled && typeof v.commissionPercent === 'number'
                  ? v.commissionPercent
                  : 0
              return [
                vid,
                {
                  inceptionDate: v.inceptionDate,
                  inceptionTime: v.inceptionTime,
                  expiryDate: v.expiryDate,
                  expiryTime: v.expiryTime,
                  timezone: v.timezone,
                  instalments: v.instalmentDates.map((dueDate, i) => ({
                    dueDate,
                    premiumAmount: v.instalmentAmounts[i] || 0,
                    commissionAmount:
                      Math.round((((v.instalmentAmounts[i] || 0) * pct) / 100) * 100) / 100,
                    isNonRefundable: v.nonRefundableType === 'first_instalment' && i === 0
                  })),
                  nonRefundableType: v.nonRefundableType || 'none',
                  nonRefundablePercent:
                    v.nonRefundableType === 'percentage' ? v.nonRefundablePercent || 0 : null,
                  outstandingPremiumEnabled: v.outstandingPremiumEnabled,
                  outstandingPremiumText: v.outstandingPremiumEnabled
                    ? v.outstandingPremiumText
                    : null,
                  commissionPercent: v.commissionEnabled ? pct || null : null,
                  bankId: v.bankId || null,
                  exchangeRate: v.exchangeRate || 1,
                  selectedAlternativeId: v.selectedAltId || null,
                  selectedLolOptionId: v.selectedLolOptionId || null,
                  selectedAgreedValueOptionId: v.selectedAgreedValueOptionId || null,
                  sectionOrder: v.sectionOrder,
                  qrEnabled: v.qrEnabled,
                  blueCards: v.blueCardNone ? [] : v.blueCards,
                  blueCardInception: v.blueCardInception || v.inceptionDate || null,
                  blueCardExpiry: v.blueCardExpiry || v.expiryDate || null,
                  blueCardOwners: v.blueCardOwners,
                  selectedSubjectivityIds:
                    subjectivityItems.length > 0 ? v.selectedSubjectivityIds : null,
                  subjectivityDays: v.subjectivityDays
                }
              ]
            })
          )
        : null
      const result = await window.api.policyConvertFromQuotation(quotation.id, {
        screeningId: screening.id,
        vesselIds: data.selectedVesselIds,
        perVessel,
        vesselOverrides,
        inceptionDate: data.inceptionDate,
        inceptionTime: data.inceptionTime,
        expiryDate: data.expiryDate,
        expiryTime: data.expiryTime,
        timezone: data.timezone,
        instalments: data.instalmentDates.map((dueDate, i) => ({
          dueDate,
          premiumAmount: data.instalmentAmounts[i] || 0,
          commissionAmount:
            Math.round((((data.instalmentAmounts[i] || 0) * commPct) / 100) * 100) / 100,
          // Only the 1st instalment can be non-refundable (percentage is a policy-level note)
          isNonRefundable: data.nonRefundableType === 'first_instalment' && i === 0
        })),
        // Always store the wizard's explicit choice on the policy ('none' distinguishes it
        // from legacy NULL = inherit-from-quotation)
        nonRefundableType: data.nonRefundableType || 'none',
        nonRefundablePercent:
          data.nonRefundableType === 'percentage' ? data.nonRefundablePercent || 0 : null,
        commissionPercent: data.commissionEnabled ? commPct || null : null,
        bankId: data.bankId || null,
        showAddresses: true,
        blueCards: data.blueCardNone ? [] : data.blueCards,
        selectedAlternativeId: data.selectedAltId || null,
        exchangeRate: data.exchangeRate || 1,
        selectedLolOptionId: data.selectedLolOptionId || null,
        selectedAgreedValueOptionId: data.selectedAgreedValueOptionId || null,
        premiumAmount: data.totalPremium || null,
        sectionOrder: data.sectionOrder,
        qrEnabled: data.qrEnabled,
        insured,
        outstandingPremiumEnabled: data.outstandingPremiumEnabled,
        outstandingPremiumText: data.outstandingPremiumEnabled ? data.outstandingPremiumText : null,
        blueCardInception: data.blueCardInception || null,
        blueCardExpiry: data.blueCardExpiry || null,
        blueCardOwners: data.blueCardOwners,
        // Only send a selection when the quotation had subjectivities (step was shown);
        // otherwise null keeps legacy behavior (no subjectivities section).
        selectedSubjectivityIds: subjectivityItems.length > 0 ? data.selectedSubjectivityIds : null,
        subjectivityDays: data.subjectivityDays,
        // Final survey warranty wording per vessel (only when the quotation has any or points
        // were added here)
        surveyWarrantyTexts:
          surveyItems.length > 0 ||
          data.selectedVesselIds.some((vid) =>
            addedWarranties(data.surveyWarrantyEdits[vid]).some((w) => w.text.trim())
          )
            ? Object.fromEntries(
                data.selectedVesselIds.map((vid) => [
                  vid,
                  surveyItemsForVessel(surveyItems, qVessels, vid, altOf(vid))
                    .map((sw) => ({
                      id: sw.id,
                      text: data.surveyWarrantyEdits[vid]?.[sw.id] ?? sw.text
                    }))
                    .concat(addedWarranties(data.surveyWarrantyEdits[vid]))
                    .filter((w) => w.text.trim())
                ])
              )
            : null
      })
      const failure = ipcFailure(result)
      if (failure) {
        showError(failure.message || 'Conversion failed')
        return
      }
      const policies = Array.isArray(result) ? result : []
      forgetWork(workKey)
      // Each policy's year folder ({vessel folder}6)
      const folderErrors: string[] = []
      // The screening report PDF is built once, while the folders are set up
      const screeningPdf = buildScreeningReportPdf(screening)
        .then(async (b) => new Uint8Array(await b.arrayBuffer()))
        .catch(() => null)
      // One folder at a time: two vessels may share a folder
      for (const p of policies) {
        const base = data.policyFolders[p.vesselId]
        if (!base) continue
        try {
          await window.api.policySetExportFolder(p.id, base, folderYears[p.vesselId])
        } catch (err) {
          folderErrors.push((err instanceof Error && err.message) || base)
        }
      }
      // Then every policy at the same time: the quotation as it is now (a later change of
      // it is offered on the policy) and the sanctions check in the policy folder
      await Promise.all(
        policies.map(async (p) => {
          await captureQuotationBaseline(p.id).catch(() => null)
          const pdf = await screeningPdf
          // none = the screening stays on the policy; only the PDF copy is missing
          if (pdf)
            await window.api
              .policyWriteExportFile(p.id, pdf, screeningReportFileName(screening))
              .catch(() => null)
        })
      )
      const nameOfVessel = (vid: string): string => {
        const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
        return (qv?.name || qv?.vesselLabel || '').toUpperCase()
      }
      showSuccess(
        policies.length === 1
          ? '1 policy created successfully'
          : `${policies.length} policies created: ${policies
              .map((p) => `${nameOfVessel(p.vesselId)} ${p.policyNumber}`.trim())
              .join(', ')}. The first one is open; the others are on the Policies page.`
      )
      if (folderErrors.length > 0)
        showError(
          `The policy folder could not be created, exports will ask where to save: ${folderErrors.join('; ')}`
        )
      if (policies[0]?.id) onComplete(policies[0].id)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to convert to policy')
    } finally {
      convertingRef.current = false
      setConverting(false)
    }
  }

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.7rem',
    fontWeight: 700,
    letterSpacing: '0.8px',
    textTransform: 'uppercase',
    color: 'var(--text-secondary)',
    marginBottom: '6px'
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid var(--input-border)',
    background: 'var(--input-bg)',
    color: 'var(--text-primary)',
    fontSize: '0.88rem',
    boxSizing: 'border-box'
  }

  const cardBg = 'var(--bg-card)'
  const stepDivider: React.CSSProperties = {
    border: 'none',
    borderTop: '1px solid var(--glass-border-color)',
    margin: '24px 0'
  }

  if (loading) {
    return (
      <div style={{ padding: '32px', maxWidth: '800px', margin: '0 auto', textAlign: 'center' }}>
        <Loader2 size={32} className="spinner" style={{ color: 'var(--accent-primary)' }} />
        <p style={{ color: 'var(--text-secondary)', marginTop: '12px' }}>
          Loading quotation data...
        </p>
      </div>
    )
  }

  if (!quotation) {
    return (
      <div style={{ padding: '32px', maxWidth: '800px', margin: '0 auto', textAlign: 'center' }}>
        <p style={{ color: 'var(--danger)' }}>Failed to load quotation</p>
        <button onClick={onCancel} className="btn-secondary" style={{ marginTop: '12px' }}>
          Back
        </button>
      </div>
    )
  }

  // Typed vessels get a record or a link first: the steps below key everything on the vessel
  const unlinkedVessels = qVessels.filter((v) => !v.vesselId)
  if (unlinkedVessels.length > 0)
    return (
      <ConvertVesselGate
        vessels={unlinkedVessels}
        onCancel={onCancel}
        onResolved={() => {
          setLoading(true)
          void loadData()
        }}
      />
    )

  const fmtMoney = (n: number): string =>
    `${quotation?.premiumCurrency || 'USD'} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  const selectedVesselNames = qVessels
    .filter((v) => view.selectedVesselIds.includes(v.vesselId || v.id))
    .map((v) => v.name || '-')
  const selectedAlt = allAlts.find((a) => a.id === view.selectedAltId)
  const summaryRows: { label: string; value: React.ReactNode }[] = [
    {
      label: selectedVesselNames.length > 1 ? 'Vessels' : 'Vessel',
      value: selectedVesselNames.length ? selectedVesselNames.join(', ') : 'None selected'
    },
    ...(hasAlts
      ? [
          {
            label: 'Alternative',
            value: selectedAlt
              ? selectedAlt.label || `Alternative ${allAlts.indexOf(selectedAlt) + 1}`
              : '-'
          }
        ]
      : []),
    {
      label: 'Period',
      value:
        view.inceptionDate && view.expiryDate
          ? `${formatDate(view.inceptionDate)} to ${formatDate(view.expiryDate)}`
          : '-'
    },
    { label: 'Premium', value: view.totalPremium ? fmtMoney(view.totalPremium) : '-' },
    {
      label: 'Instalments',
      value: view.instalmentAmounts.length ? String(view.instalmentAmounts.length) : '-'
    },
    {
      label: 'Commission',
      value:
        view.commissionEnabled && view.commissionPercent !== ''
          ? `${view.commissionPercent}%`
          : 'None'
    },
    { label: 'Bank', value: banks.find((b) => b.id === view.bankId)?.name || '-' },
    ...(isPI
      ? [
          {
            label: 'Blue cards',
            value:
              view.blueCards.length > 0
                ? view.blueCards.join(', ')
                : view.blueCardNone
                  ? 'None'
                  : '-'
          }
        ]
      : [])
  ]

  return (
    <div ref={top} style={{ padding: '24px 32px 40px', maxWidth: '1320px', margin: '0 auto' }}>
      {/* Cancel link */}
      <button
        onClick={onCancel}
        style={{
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--text-secondary)',
          fontSize: '0.85rem',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          marginBottom: '12px',
          padding: 0
        }}
      >
        <ArrowLeft size={16} /> Back to Quotation
      </button>

      {/* Title */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 600, margin: 0 }}>Policy setup</h1>
        <TypeChip code={quotation.quotationTypeCode} name={quotation.quotationTypeName} />
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', margin: '4px 0 20px' }}>
        From quotation <span className="mono">{quotation.referenceNumber}</span>
      </p>

      {kept && (
        <div className="note-bar" role="status">
          <span>
            {kept.used
              ? `You started this policy on ${formatDateTime(new Date(kept.at))}: it goes on where you left it.`
              : `You started this policy on ${formatDateTime(new Date(kept.at))}. The quotation, the vessel or the settings changed since.`}
          </span>
          {!kept.used && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => {
                applyKept(kept.work)
                setKept({ ...kept, used: true })
              }}
            >
              Go on with what I entered
            </button>
          )}
          <button className="btn-secondary btn-sm" onClick={startAgain}>
            Start again
          </button>
          {kept.used && (
            <button className="btn-ghost btn-sm" onClick={() => setKept(null)}>
              OK
            </button>
          )}
        </div>
      )}
      <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* Steps */}
        <nav
          aria-label="Policy setup steps"
          style={{
            flex: '0 0 220px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            position: 'sticky',
            top: '16px'
          }}
        >
          {steps.map((step, idx) => {
            const StepIcon = STEP_ICONS[step] ?? Check
            const isCompleted = idx < currentStepIndex
            const isCurrent = idx === currentStepIndex
            return (
              <button
                key={step}
                type="button"
                onClick={() => (isCompleted ? goToStep(step) : undefined)}
                aria-current={isCurrent ? 'step' : undefined}
                disabled={!isCompleted && !isCurrent}
                title={!isCompleted && !isCurrent ? 'Continue opens the steps in order' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: 'none',
                  textAlign: 'left',
                  font: 'inherit',
                  background: isCurrent ? 'var(--accent-tint)' : 'transparent',
                  color: 'var(--text-primary)',
                  cursor: isCompleted ? 'pointer' : 'default',
                  opacity: !isCompleted && !isCurrent ? 0.75 : 1
                }}
              >
                <span
                  style={{
                    width: '26px',
                    height: '26px',
                    flex: 'none',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    background: isCompleted || isCurrent ? 'var(--accent-primary)' : 'transparent',
                    border: isCompleted || isCurrent ? 'none' : '1.5px solid var(--input-border)',
                    color:
                      isCompleted || isCurrent ? 'var(--accent-contrast)' : 'var(--text-secondary)'
                  }}
                >
                  {isCompleted ? <Check size={14} /> : <StepIcon size={14} />}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span
                    style={{
                      display: 'block',
                      fontSize: '0.88rem',
                      fontWeight: isCurrent ? 600 : 500,
                      color: isCurrent ? 'var(--accent-primary)' : 'var(--text-primary)'
                    }}
                  >
                    {STEP_LABELS[step]}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    {STEP_HINTS[step]}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        {/* Step content, with Back / Next at its foot */}
        <section
          style={{
            flex: '1 1 520px',
            minWidth: 0,
            background: cardBg,
            borderRadius: 'var(--radius-card)',
            border: '1px solid var(--glass-border-color)',
            overflow: 'hidden'
          }}
        >
          <div
            style={{ padding: '24px 28px', minHeight: '200px' }}
            onChangeCapture={() => {
              setTouched(true)
              setProblem(null)
            }}
          >
            {isMultiSelection && currentStep !== 5 && (
              <VesselScopeBar
                vessels={data.selectedVesselIds.map((vid) => ({
                  id: vid,
                  name: vesselName(vid),
                  own: ownGroups(vid)
                }))}
                scope={scope}
                step={currentStep}
                onScope={setScope}
                onReset={resetGroup}
              />
            )}
            {isWar && (currentStep === 0 || currentStep === 5) && declarations.list && (
              <div data-at="declaration">
                <WarDeclarations
                  needed={declarations.first}
                  quotationId={quotation.id}
                  rows={data.selectedVesselIds
                    .map((vid) => ({
                      vessel: { id: vid, name: vesselName(vid) },
                      declaration: declarationOf(vid),
                      start: viewFor(vid).inceptionDate || undefined
                    }))
                    .filter((r) => r.declaration || declarations.first)}
                  onChanged={() => void declarations.reload()}
                />
              </div>
            )}
            {currentStep === 0 && (
              <StepVesselAlternative
                qVessels={
                  scope === 'all'
                    ? qVessels
                    : qVessels.filter((v) => (v.vesselId || v.id) === scope)
                }
                allAlts={
                  scope === 'all'
                    ? allAlts
                    : allAlts.filter((a) => altCovers(a, qvOf(scope)?.id || ''))
                }
                altPrice={altPrice}
                hasAlts={hasAlts}
                isMultiVessel={scope === 'all' && isMultiVessel}
                data={view}
                quotation={quotation}
                isLight={isLight}
                lolOptions={lolOptions}
                agreedValueOptions={agreedValueOptions}
                convertedVesselIds={convertedVesselIds}
                onToggleVessel={(id) => {
                  if (convertedVesselIds.includes(id)) return
                  const newSelection = data.selectedVesselIds.includes(id)
                    ? data.selectedVesselIds.filter((v) => v !== id)
                    : [...data.selectedVesselIds, id]
                  // Down to one vessel: its own values become the policy's (no per-vessel view)
                  const only = newSelection.length === 1 ? newSelection[0] : null
                  const folded = only ? overrides[only] || {} : {}
                  if (only) setOverrides({})
                  updateData({
                    ...folded,
                    selectedVesselIds: newSelection,
                    ...reseedPremiums(
                      newSelection,
                      folded.selectedAltId ?? data.selectedAltId,
                      folded.selectedLolOptionId ?? data.selectedLolOptionId
                    )
                  })
                }}
                onSelectAlt={handleAltChange}
                onSelectLolOption={handleLolChange}
                onSelectAgreedValueOption={(id) =>
                  updateScoped({ selectedAgreedValueOptionId: id })
                }
                labelStyle={labelStyle}
              />
            )}

            {(currentStep === 1 || currentStep === 5) && periodMismatch.length > 0 && (
              <div
                style={{
                  border: '1px solid var(--warning)',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  marginBottom: '16px',
                  fontSize: '0.82rem'
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--warning)', marginBottom: '4px' }}>
                  The quotation says the period starts on {formatDate(wordingStart)}
                </div>
                {periodMismatch.map((m) => (
                  <div key={m.vid} style={{ color: 'var(--text-secondary)' }}>
                    {m.name ? `${m.name}: this` : 'This'} policy starts on {formatDate(m.start)}
                    {m.fromRecord ? ' (from its policy of this cover on the vessel)' : ''}
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      const date = wordingStart || ''
                      // Vessels on the shared period move together; one with its own period alone
                      let shared = false
                      for (const m of periodMismatch) {
                        if (m.vid !== 'all' && ownGroups(m.vid).includes('periodInstalments'))
                          updateFor(m.vid, { inceptionDate: date })
                        else shared = true
                      }
                      if (shared) updateData({ inceptionDate: date })
                    }}
                  >
                    Use {formatDate(wordingStart)} (quotation)
                  </button>
                  <button className="btn-secondary" onClick={() => setDatesKept(true)}>
                    Keep these dates
                  </button>
                </div>
              </div>
            )}
            {currentStep === 1 && (
              <StepPeriodPremium
                data={view}
                timezoneOptions={timezoneOptions}
                onUpdate={updateScoped}
                labelStyle={labelStyle}
                inputStyle={inputStyle}
              />
            )}
            {currentStep === 1 && <hr style={stepDivider} />}
            {currentStep === 1 && (
              <StepInstalments
                data={view}
                quotation={quotation}
                isLight={isLight}
                onUpdate={updateScoped}
                recalcPremiumFromInstalments={recalcPremiumFromInstalments}
                onChangeCount={changeInstalmentCount}
                onCopyDates={applyCopiedDates}
                hullTechnical={hullTechnical}
                inputStyle={inputStyle}
                qVessels={qVessels}
                isMultiSelection={isMultiSelection && scope === 'all'}
                onUpdateVesselPremium={updateVesselPremium}
                computePayable={computePayable}
                ivPayable={quotationIvPayable(
                  quotation.ivPremiumAmount || 0,
                  quotation,
                  qVessels,
                  discounts
                )}
                quotedPayable={quotedPayableFor}
              />
            )}

            {currentStep === 3 && (
              <StepDetails
                data={view}
                banks={banks}
                hasBroker={hasBroker}
                premiumCurrency={quotation?.premiumCurrency || 'USD'}
                baseCurrency={baseCurrency}
                onUpdate={updateScoped}
                allEntities={allEntities}
                entityAddrs={entityAddrs}
                vesselLinks={vesselLinks}
                qVessels={qVessels}
                isLight={isLight}
                labelStyle={labelStyle}
                inputStyle={inputStyle}
                onEditSectionOrder={() => setShowSectionOrder(true)}
              />
            )}

            {currentStep === 4 && (
              <StepBlueCards
                data={view}
                qVessels={qVessels}
                flagStates={flagStates}
                isLight={isLight}
                onUpdate={updateScoped}
                ownerOptions={isMultiSelection && scope === 'all' ? [] : ownerOptions}
                ownerNote={
                  isMultiSelection && scope === 'all'
                    ? "Each vessel's cards name its own Registered Owner. To name someone else, choose the vessel above."
                    : undefined
                }
                labelStyle={labelStyle}
              />
            )}

            {currentStep === 6 && subjectivityItems.length > 0 && (
              <StepSubjectivities
                items={subjectivityItems}
                selectedIds={view.selectedSubjectivityIds}
                subjectivityDays={view.subjectivityDays}
                isLight={isLight}
                onUpdate={updateScoped}
              />
            )}

            {currentStep === 6 && subjectivityItems.length > 0 && !isWar && (
              <hr style={stepDivider} />
            )}
            {currentStep === 6 && !isWar && (
              <StepSurveyWarranties
                items={surveyItems}
                qVessels={qVessels}
                selectedVesselIds={view.selectedVesselIds}
                altId={view.selectedAltId}
                altIdFor={altOf}
                edits={data.surveyWarrantyEdits}
                onUpdate={updateData}
              />
            )}

            {currentStep === FOLDER_STEP && (
              <StepPolicyFolders
                qVessels={qVessels}
                selectedVesselIds={data.selectedVesselIds}
                folders={data.policyFolders}
                chosenYears={data.policyFolderYears}
                yearOf={(vid) => startYearOf(viewFor(vid).inceptionDate)}
                inputStyle={inputStyle}
                onUpdate={updateData}
              />
            )}
            {currentStep === 5 && (
              <ScreeningPanel
                screening={screening}
                error={screeningError}
                running={screeningRunning}
                onRun={() => void runScreening()}
                onChange={setScreening}
                blockingText="Create Policy"
              />
            )}
            {currentStep === 5 &&
              isMultiSelection &&
              data.selectedVesselIds.map((vid, idx) => (
                <StepReview
                  key={vid}
                  heading={`Policy ${idx + 1} of ${data.selectedVesselIds.length}: ${vesselName(vid)}`}
                  data={viewFor(vid)}
                  quotation={quotation}
                  qVessels={qVessels}
                  allAlts={allAlts}
                  altPrice={(alt) => {
                    const qvId = qvOf(vid)?.id || vid
                    const own = altVesselPrems[`${alt.id}:${qvId}`]
                    return own != null ? own : (alt.premiumAmount ?? null)
                  }}
                  hasAlts={hasAlts}
                  banks={banks}
                  hasBroker={hasBroker}
                  isPI={!!isPI}
                  isLight={isLight}
                  onGoToStep={(step) => {
                    setScope(vid)
                    setCurrentStep(step)
                  }}
                />
              ))}
            {currentStep === 5 && !isMultiSelection && (
              <StepReview
                data={data}
                quotation={quotation}
                qVessels={qVessels}
                allAlts={allAlts}
                altPrice={altPrice}
                hasAlts={hasAlts}
                banks={banks}
                hasBroker={hasBroker}
                isPI={!!isPI}
                isLight={isLight}
                onGoToStep={setCurrentStep}
              />
            )}
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              padding: '14px 28px',
              borderTop: '1px solid var(--glass-border-color)',
              background: 'var(--bg-secondary)'
            }}
          >
            <div>
              {!isFirstStep && (
                <button
                  onClick={handleBack}
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <ArrowLeft size={16} /> Back
                </button>
              )}
            </div>
            {problem ? (
              <button
                type="button"
                role="alert"
                className="link-problem"
                title="Show it"
                onClick={() => pointAt(problem.at)}
              >
                <AlertTriangle size={14} /> {problem.text}
              </button>
            ) : (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Step {currentStepIndex + 1} of {steps.length}
              </span>
            )}
            <div>
              {isLastStep ? (
                <button
                  onClick={() => void handleConvert()}
                  disabled={converting || screeningRunning}
                  title={screeningRunning ? 'The sanctions check is running' : undefined}
                  className="btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  {converting ? <Loader2 size={18} className="spinner" /> : <Check size={18} />}
                  Create Policy
                </button>
              ) : (
                <button
                  onClick={() => void handleNext()}
                  className="btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  Continue <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Live summary of the choices so far */}
        <aside
          aria-label="Policy summary"
          style={{
            flex: '0 1 280px',
            minWidth: '240px',
            position: 'sticky',
            top: '16px',
            background: cardBg,
            borderRadius: 'var(--radius-card)',
            border: '1px solid var(--glass-border-color)',
            padding: '18px'
          }}
        >
          <h2 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: 600 }}>
            Summary
            {isMultiSelection ? `: ${scope === 'all' ? 'all vessels' : vesselName(scope)}` : ''}
          </h2>
          <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {summaryRows.map((r) => (
              <div key={r.label}>
                <dt style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{r.label}</dt>
                <dd style={{ margin: '2px 0 0', fontSize: '0.88rem', fontWeight: 500 }}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      {showSectionOrder && quotation && (
        <SectionOrderModal
          quotation={{
            ...quotation,
            id: quotationId,
            quotationTypeCode: quotation.quotationTypeCode,
            sectionOrder: view.sectionOrder ?? undefined
          }}
          docLabel="policy"
          isLight={isLight}
          showSuccess={showSuccess}
          showError={showError}
          // Load defaults from the policy settings (not the quotation defaults)
          defaultsLoader={async (tc) => {
            try {
              const raw = await window.api.getSetting(`policy_section_order_defaults_${tc}`)
              return raw ? JSON.parse(raw) : []
            } catch {
              return []
            }
          }}
          // Don't persist here — just capture the order onto the wizard state
          persist={async (order) => {
            updateScoped({ sectionOrder: order })
          }}
          onClose={() => setShowSectionOrder(false)}
          onSave={() => setShowSectionOrder(false)}
        />
      )}
    </div>
  )
}

// ==================== Step Components ====================

/**
 * Multi-vessel conversion: "All vessels" or one vessel. On a vessel, what it has of its own is
 * listed with Reset; on "All vessels", which vessels keep their own values on this step.
 */
function VesselScopeBar({
  vessels,
  scope,
  step,
  onScope,
  onReset
}: {
  vessels: { id: string; name: string; own: GroupKey[] }[]
  scope: string
  step: number
  onScope: (scope: string) => void
  onReset: (vid: string, group: GroupKey) => void
}): React.JSX.Element {
  const pill = (active: boolean): React.CSSProperties => ({
    padding: '6px 14px',
    borderRadius: '999px',
    fontSize: '0.82rem',
    fontWeight: 600,
    cursor: 'pointer',
    border: active ? '1.5px solid var(--accent-primary)' : '1px solid var(--input-border)',
    background: active ? 'rgba(var(--accent-primary-rgb), 0.1)' : 'transparent',
    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px'
  })
  // The groups edited on this step (step 1 also holds the outstanding notice)
  const onThisStep = (g: GroupKey): boolean => GROUP_STEP[g] === (step === 2 ? 1 : step)
  const current = vessels.find((v) => v.id === scope)
  const ownHere = current ? current.own.filter(onThisStep) : []
  const othersHere = scope === 'all' ? vessels.filter((v) => v.own.some(onThisStep)) : []
  return (
    <div
      style={{
        marginBottom: '20px',
        paddingBottom: '14px',
        borderBottom: '1px solid var(--glass-border-color)'
      }}
    >
      <div
        role="tablist"
        aria-label="Edit for all vessels or one vessel"
        style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={scope === 'all'}
          style={pill(scope === 'all')}
          onClick={() => onScope('all')}
        >
          All vessels
        </button>
        {vessels.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={scope === v.id}
            style={pill(scope === v.id)}
            onClick={() => onScope(v.id)}
            title={
              v.own.length
                ? `Own: ${v.own.map((g) => GROUP_LABELS[g]).join(', ')}`
                : 'Same as all vessels'
            }
          >
            <Ship size={13} />
            {v.name}
            {v.own.length > 0 && (
              <span
                aria-label={`${v.own.length} own setting${v.own.length === 1 ? '' : 's'}`}
                style={{
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  background: 'var(--accent-primary)'
                }}
              />
            )}
          </button>
        ))}
      </div>
      <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0 0' }}>
        {scope === 'all'
          ? 'Changes here apply to every vessel, except what a vessel has of its own.'
          : `Changes here apply to ${current?.name || 'this vessel'} only. Each vessel gets its own policy.`}
      </p>
      {ownHere.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
          {ownHere.map((g) => (
            <span
              key={g}
              style={{
                fontSize: '0.78rem',
                padding: '3px 10px',
                borderRadius: '6px',
                background: 'rgba(var(--accent-primary-rgb), 0.08)',
                color: 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              Own {GROUP_LABELS[g]}
              <button
                type="button"
                className="btn-ghost btn-sm"
                style={{ padding: '0 4px', fontSize: '0.75rem' }}
                onClick={() => onReset(scope, g)}
                title="Use the values of all vessels again"
              >
                Reset
              </button>
            </span>
          ))}
        </div>
      )}
      {othersHere.length > 0 && (
        <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
          Keep their own values here:{' '}
          {othersHere
            .map(
              (v) =>
                `${v.name} (${v.own
                  .filter(onThisStep)
                  .map((g) => GROUP_LABELS[g])
                  .join(', ')})`
            )
            .join('; ')}
        </p>
      )}
    </div>
  )
}

function StepVesselAlternative({
  qVessels,
  allAlts,
  altPrice,
  hasAlts,
  isMultiVessel,
  data,
  quotation,
  isLight,
  lolOptions,
  agreedValueOptions,
  convertedVesselIds,
  onToggleVessel,
  onSelectAlt,
  onSelectLolOption,
  onSelectAgreedValueOption,
  labelStyle
}: {
  qVessels: QuotationVessel[]
  allAlts: (QuotationPIAlternative | QuotationHullAlternative)[]
  altPrice: (alt: { id: string; premiumAmount?: number | null }) => number | null
  hasAlts: boolean
  isMultiVessel: boolean
  data: WizardData
  quotation: Quotation
  isLight: boolean
  lolOptions: {
    id: string
    label: string | null
    amount: number
    currency: string
    premiumAmount: number | null
    order: number
  }[]
  agreedValueOptions: QuotationAgreedValueOption[]
  convertedVesselIds: string[]
  onToggleVessel: (id: string) => void
  onSelectAlt: (id: string) => void
  onSelectLolOption: (id: string) => void
  onSelectAgreedValueOption: (id: string) => void
  labelStyle: React.CSSProperties
}): React.JSX.Element {
  const [comparing, setComparing] = useState(false)
  const altColumns = allAlts.map((alt, idx) => {
    const money = (amount: number, currency?: string | null): string =>
      `${currency || quotation.premiumCurrency || 'USD'} ${amount.toLocaleString()}`
    const price = altPrice(alt)
    const details = price != null ? [money(price)] : []
    if (quotation.ivEnabled && quotation.ivPremiumAmount)
      details.push(`+ IV ${money(quotation.ivPremiumAmount)}`)
    if ('lolAmount' in alt && alt.lolAmount)
      details.push(`Limit ${money(alt.lolAmount, alt.lolCurrency)}`)
    if ('agreedValue' in alt && alt.agreedValue)
      details.push(`Value ${money(alt.agreedValue, alt.agreedValueCurrency)}`)
    return { id: alt.id, label: alt.label || `Alternative ${idx + 1}`, details }
  })
  return (
    <div>
      <h2 style={{ fontSize: '1.1rem', margin: '0 0 4px' }}>Vessel & Alternative Selection</h2>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
        {isMultiVessel
          ? 'Select which vessels to create policies for. Each vessel gets its own policy.'
          : 'Confirm the vessel for this policy.'}
      </p>

      {/* Vessel list */}
      <div data-at="vessels" style={{ marginBottom: hasAlts ? '24px' : '0' }}>
        <label style={labelStyle}>Vessels</label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {qVessels.map((v) => {
            const id = v.vesselId || v.id
            const isConverted = convertedVesselIds.includes(id)
            const selected = data.selectedVesselIds.includes(id)
            return (
              <label
                key={v.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: selected
                    ? '1.5px solid var(--accent-primary)'
                    : '1px solid var(--input-border)',
                  background: selected ? 'rgba(var(--accent-primary-rgb), 0.06)' : 'transparent',
                  cursor: isConverted ? 'not-allowed' : isMultiVessel ? 'pointer' : 'default',
                  opacity: isConverted ? 0.55 : 1,
                  transition: 'all 0.15s'
                }}
              >
                {isMultiVessel && (
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={isConverted}
                    onChange={() => onToggleVessel(id)}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                  />
                )}
                {!isMultiVessel && (
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      background:
                        'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <Ship size={16} color="#fff" />
                  </div>
                )}
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: '0.9rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    {v.name || v.vesselLabel}
                    {isConverted && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          letterSpacing: '0.5px',
                          textTransform: 'uppercase',
                          color: '#b464ff',
                          background: 'rgba(180,100,255,0.14)',
                          border: '1px solid rgba(180,100,255,0.35)',
                          borderRadius: '5px',
                          padding: '1px 6px'
                        }}
                      >
                        Converted
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: '12px',
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary)',
                      marginTop: '2px'
                    }}
                  >
                    {v.imoNumber && <span>IMO {v.imoNumber}</span>}
                    {v.vesselType && <span>{v.vesselType}</span>}
                  </div>
                </div>
              </label>
            )
          })}
        </div>
      </div>

      {/* Alternative selection */}
      {hasAlts && (
        <div data-at="alternative">
          <label style={labelStyle}>Select Alternative</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {allAlts.map((alt, idx) => (
              <button
                key={alt.id}
                onClick={() => onSelectAlt(alt.id)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  border:
                    data.selectedAltId === alt.id
                      ? '2px solid var(--accent-primary)'
                      : '1px solid var(--input-border)',
                  background:
                    data.selectedAltId === alt.id
                      ? 'rgba(var(--accent-primary-rgb), 0.1)'
                      : 'transparent',
                  color:
                    data.selectedAltId === alt.id
                      ? 'var(--accent-primary)'
                      : 'var(--text-secondary)',
                  cursor: 'pointer',
                  transition: 'all 0.15s'
                }}
              >
                {alt.label || `Alternative ${idx + 1}`}
                {altPrice(alt) != null
                  ? ` — ${quotation.premiumCurrency || 'USD'} ${altPrice(alt)!.toLocaleString()}`
                  : ''}
                {quotation.ivEnabled && quotation.ivPremiumAmount
                  ? ` + IV ${quotation.ivPremiumAmount.toLocaleString()}`
                  : ''}
              </button>
            ))}
          </div>
          {allAlts.length > 1 && (
            <button
              className="btn-secondary btn-sm"
              style={{ marginTop: '10px', gap: '6px' }}
              onClick={() => setComparing(true)}
            >
              <Columns3 size={14} /> Compare alternatives
            </button>
          )}
          {comparing && (
            <CompareAlternatives
              quotation={quotation}
              alternatives={altColumns}
              selectedId={data.selectedAltId}
              onSelect={onSelectAlt}
              onClose={() => setComparing(false)}
            />
          )}
          {(quotation.ncbEnabled || quotation.upccEnabled) && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
              {quotation.ncbEnabled && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    background: 'rgba(34,197,94,0.1)',
                    color: 'var(--success)',
                    fontWeight: 600
                  }}
                >
                  NCB {ncbPercentText(quotation, qVessels)}
                </span>
              )}
              {quotation.upccEnabled && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    background: 'rgba(59,130,246,0.1)',
                    color: isLight ? '#1e40af' : '#93c5fd',
                    fontWeight: 600
                  }}
                >
                  UPCC {upccPercentText(quotation, qVessels)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* LOL Option selection (P&I only, when multiple LOL options exist) */}
      {lolOptions.length > 1 && (
        <div data-at="lol" style={{ marginTop: '24px' }}>
          <label style={labelStyle}>Select Limit of Liability</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {lolOptions.map((opt, idx) => (
              <button
                key={opt.id}
                onClick={() => onSelectLolOption(opt.id)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  border:
                    data.selectedLolOptionId === opt.id
                      ? '2px solid var(--accent-primary)'
                      : '1px solid var(--input-border)',
                  background:
                    data.selectedLolOptionId === opt.id
                      ? 'rgba(var(--accent-primary-rgb), 0.1)'
                      : 'transparent',
                  color:
                    data.selectedLolOptionId === opt.id
                      ? 'var(--accent-primary)'
                      : 'var(--text-secondary)',
                  cursor: 'pointer',
                  transition: 'all 0.15s'
                }}
              >
                {opt.label || `LOL ${idx + 1}`} — {opt.currency} {opt.amount?.toLocaleString()}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Agreed Value Option selection (Hull, when multiple options exist) */}
      {agreedValueOptions.length > 1 && (
        <div style={{ marginTop: '24px' }}>
          <label style={labelStyle}>Select Agreed Value Option</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {agreedValueOptions.map((opt, idx) => (
              <button
                key={opt.id}
                onClick={() => onSelectAgreedValueOption(opt.id)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  border:
                    data.selectedAgreedValueOptionId === opt.id
                      ? '2px solid var(--accent-primary)'
                      : '1px solid var(--input-border)',
                  background:
                    data.selectedAgreedValueOptionId === opt.id
                      ? 'rgba(var(--accent-primary-rgb), 0.1)'
                      : 'transparent',
                  color:
                    data.selectedAgreedValueOptionId === opt.id
                      ? 'var(--accent-primary)'
                      : 'var(--text-secondary)',
                  cursor: 'pointer',
                  transition: 'all 0.15s'
                }}
              >
                {opt.label || `Option ${idx + 1}`} — {opt.currency || 'USD'}{' '}
                {opt.amount?.toLocaleString()}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* IV is shown on the Premium step, not here */}
    </div>
  )
}

function StepPeriodPremium({
  data,
  timezoneOptions,
  onUpdate,
  labelStyle,
  inputStyle
}: {
  data: WizardData
  timezoneOptions: string[]
  onUpdate: (partial: Partial<WizardData>) => void
  labelStyle: React.CSSProperties
  inputStyle: React.CSSProperties
}): React.JSX.Element {
  return (
    <div>
      <h2 style={{ fontSize: '1.1rem', margin: '0 0 4px' }}>Period</h2>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
        Set the policy inception and expiry dates.
      </p>

      {/* Inception */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          gap: '12px',
          marginBottom: '16px'
        }}
      >
        <div data-at="inception">
          <label style={labelStyle}>Inception Date</label>
          <DateInput
            value={data.inceptionDate}
            onChange={(e) => onUpdate({ inceptionDate: e.target.value })}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Time</label>
          <input
            type="time"
            data-at="inceptionTime"
            value={data.inceptionTime}
            onChange={(e) => onUpdate({ inceptionTime: e.target.value })}
            style={inputStyle}
          />
        </div>
        <div data-at="timezone">
          <label style={labelStyle}>Timezone</label>
          <Combobox
            aria-label="Timezone"
            value={data.timezone}
            onInputChange={(t) => onUpdate({ timezone: t })}
            options={timezoneOptions}
            getKey={(tz) => tz}
            getLabel={(tz) => tz}
            onSelect={(tz) => onUpdate({ timezone: tz })}
            autoHighlight={false}
            emptyText="Your own wording is kept"
            inputStyle={inputStyle}
            placeholder="Type or select..."
          />
        </div>
      </div>

      {/* Expiry */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          gap: '12px',
          marginBottom: '20px'
        }}
      >
        <div data-at="expiry">
          <label style={labelStyle}>Expiry Date</label>
          <DateInput
            value={data.expiryDate}
            onChange={(e) => onUpdate({ expiryDate: e.target.value })}
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Time</label>
          <input
            type="time"
            data-at="expiryTime"
            value={data.expiryTime}
            onChange={(e) => onUpdate({ expiryTime: e.target.value })}
            style={inputStyle}
          />
        </div>
        <div />
      </div>
    </div>
  )
}

function StepInstalments({
  data,
  quotation,
  onUpdate,
  recalcPremiumFromInstalments,
  onChangeCount,
  onCopyDates,
  hullTechnical,
  inputStyle,
  qVessels,
  isMultiSelection,
  onUpdateVesselPremium,
  computePayable,
  ivPayable,
  quotedPayable
}: {
  data: WizardData
  quotation: Quotation
  isLight: boolean
  onUpdate: (partial: Partial<WizardData>) => void
  recalcPremiumFromInstalments: (amounts: number[]) => void
  onChangeCount: (count: number) => void
  onCopyDates: (dates: string[]) => void
  hullTechnical: number
  inputStyle: React.CSSProperties
  qVessels: QuotationVessel[]
  isMultiSelection: boolean
  onUpdateVesselPremium: (vesselId: string, amount: number) => void
  computePayable: (tech: number) => number
  /** IV after NCB, UPCC and discounts (a fixed amount comes off the hull premium only) */
  ivPayable: number
  /** A vessel's payable premium as quoted (option chosen), to flag a premium typed differently */
  quotedPayable: (vesselId: string) => number | null
}): React.JSX.Element {
  const instalmentTotal = round2(data.instalmentAmounts.reduce((s, a) => s + (a || 0), 0))
  const labelUpper: React.CSSProperties = {
    fontSize: '0.7rem',
    fontWeight: 700,
    letterSpacing: '0.8px',
    textTransform: 'uppercase',
    color: 'var(--text-secondary)',
    marginBottom: '8px'
  }
  const count = data.instalmentDates.length
  const [copyOpen, setCopyOpen] = useState(false)
  const cur = quotation?.premiumCurrency || 'USD'
  const money = (n: number): string => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
  // The quoted payable when this premium differs from it (null = same, or nothing to compare)
  const quotedDiff = (vid: string | undefined, amount: number): number | null => {
    if (!vid) return null
    const q = quotedPayable(vid)
    if (q == null || !(q > 0) || Math.abs(q - (amount || 0)) < 0.01) return null
    return q
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: '1.1rem', margin: '0 0 4px' }}>Premium & Instalments</h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
            Set the payable premium, the number of instalments, and review dates and amounts.
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={() => setCopyOpen(true)}
          title="Take the number of instalments and their due dates from another policy"
        >
          <CalendarDays size={14} /> Copy dates from a policy
        </button>
      </div>
      {copyOpen && (
        <CopyInstalmentDatesModal
          inceptionDate={data.inceptionDate}
          onClose={() => setCopyOpen(false)}
          onApply={(dates) => {
            onCopyDates(dates)
            setCopyOpen(false)
          }}
        />
      )}

      {/* Premium + number of instalments */}
      <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', marginBottom: '20px' }}>
        {isMultiSelection ? (
          <div data-at="premium" style={{ flex: '1 1 320px', maxWidth: '420px' }}>
            <div style={labelUpper}>Payable Premium per Vessel</div>
            <div
              style={{
                border: '1px solid var(--table-border)',
                borderRadius: '10px',
                overflow: 'hidden'
              }}
            >
              {data.selectedVesselIds.map((vid) => {
                const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
                return (
                  <div
                    key={vid}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 10px',
                      borderBottom: '1px solid var(--table-border)'
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        textTransform: 'uppercase'
                      }}
                    >
                      {qv?.name || qv?.vesselLabel || vid}
                    </span>
                    <MoneyInput
                      value={data.vesselPremiums[vid]}
                      onChange={(val) => onUpdateVesselPremium(vid, val || 0)}
                      style={{
                        ...inputStyle,
                        width: '140px',
                        flex: 'none',
                        textAlign: 'right',
                        padding: '5px 8px'
                      }}
                      showZero
                    />
                    {(() => {
                      const q = quotedDiff(vid, data.vesselPremiums[vid])
                      return q == null ? null : (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => onUpdateVesselPremium(vid, q)}
                          title={`Quoted payable premium: ${money(q)} ${cur}. Click to use it.`}
                          style={{ color: 'var(--warning)', padding: '2px 6px', flex: 'none' }}
                        >
                          quoted {money(q)}
                        </button>
                      )
                    })()}
                  </div>
                )
              })}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  background: 'rgba(var(--accent-primary-rgb), 0.06)',
                  fontSize: '0.82rem'
                }}
              >
                <span style={{ fontWeight: 700 }}>Total</span>
                <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                  {data.totalPremium.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                  {quotation?.premiumCurrency || 'USD'}
                </span>
              </div>
            </div>
            <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
              One policy per vessel — each vessel&apos;s premium is split over the instalments below
            </p>
          </div>
        ) : (
          <div data-at="premium">
            <div style={labelUpper}>Payable Premium</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '300px' }}>
              <MoneyInput
                value={data.totalPremium}
                onChange={(v) => {
                  const val = v || 0
                  const only = data.selectedVesselIds[0]
                  onUpdate({
                    totalPremium: val,
                    instalmentAmounts: splitInstalments(val, data.instalmentDates.length),
                    ...(only ? { vesselPremiums: { [only]: val } } : {})
                  })
                }}
                placeholder="Premium amount"
                style={{ ...inputStyle, flex: 1, textAlign: 'right' }}
              />
              <span
                style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 600 }}
              >
                {quotation?.premiumCurrency || 'USD'}
              </span>
            </div>
            <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
              Changing the premium splits the instalments again; editing an instalment changes the
              premium
            </p>
            {(() => {
              const q = quotedDiff(data.selectedVesselIds[0], data.totalPremium)
              if (q == null) return null
              const diff = Math.round((data.totalPremium - q) * 100) / 100
              const only = data.selectedVesselIds[0]
              return (
                <p
                  role="status"
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--warning)',
                    margin: '6px 0 0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  Quoted payable: {money(q)} {cur} ({diff > 0 ? '+' : ''}
                  {money(diff)} on this policy)
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() =>
                      onUpdate({
                        totalPremium: q,
                        instalmentAmounts: splitInstalments(q, data.instalmentDates.length),
                        ...(only ? { vesselPremiums: { [only]: q } } : {})
                      })
                    }
                  >
                    Use the quoted premium
                  </button>
                </p>
              )
            })()}
          </div>
        )}
        <div>
          <div style={labelUpper}>Number of Instalments</div>
          <input
            type="number"
            min={1}
            max={24}
            value={count}
            onChange={(e) => onChangeCount(parseInt(e.target.value) || 1)}
            style={{ ...inputStyle, width: '120px', textAlign: 'right' }}
          />
          <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
            Regenerates dates & splits the premium evenly
          </p>
        </div>
      </div>

      {/* Hull + IV premium breakdown (Hull quotations with IV). Technical/Payable split
          only shown when there's an NCB/UPCC discount — otherwise a single amount. */}
      {quotation.ivEnabled &&
        (() => {
          const cp = computePayable
          const hasDiscount = cp(100) !== 100
          const cur = quotation.premiumCurrency || 'USD'
          const fmt = (n: number): string =>
            `${cur} ${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
          const rows = [
            { label: 'Hull', tech: hullTechnical, pay: cp(hullTechnical) },
            {
              label: 'IV',
              tech: quotation.ivPremiumAmount || 0,
              pay: ivPayable
            }
          ]
          const totalTech = rows.reduce((s, r) => s + r.tech, 0)
          const totalPay = rows.reduce((s, r) => s + r.pay, 0)
          const cols = hasDiscount ? '1.2fr 1fr 1fr' : '1.2fr 1fr'
          return (
            <div
              style={{
                marginBottom: '20px',
                border: '1px solid var(--glass-border-color)',
                borderRadius: '10px',
                overflow: 'hidden',
                maxWidth: '540px'
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: cols,
                  padding: '8px 14px',
                  background: 'rgba(var(--accent-primary-rgb), 0.06)',
                  ...labelUpper,
                  marginBottom: 0
                }}
              >
                <span>Premium</span>
                {hasDiscount && <span style={{ textAlign: 'right' }}>Technical</span>}
                <span style={{ textAlign: 'right' }}>{hasDiscount ? 'Payable' : 'Amount'}</span>
              </div>
              {rows.map((r) => (
                <div
                  key={r.label}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: cols,
                    padding: '8px 14px',
                    fontSize: '0.85rem',
                    borderTop: '1px solid var(--table-border)'
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{r.label}</span>
                  {hasDiscount && (
                    <span style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                      {fmt(r.tech)}
                    </span>
                  )}
                  <span style={{ textAlign: 'right', fontWeight: 600 }}>
                    {fmt(hasDiscount ? r.pay : r.tech)}
                  </span>
                </div>
              ))}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: cols,
                  padding: '8px 14px',
                  fontSize: '0.85rem',
                  borderTop: '1px solid var(--glass-border-color)',
                  background: 'rgba(var(--accent-primary-rgb), 0.04)'
                }}
              >
                <span style={{ fontWeight: 700 }}>Total</span>
                {hasDiscount && (
                  <span style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                    {fmt(totalTech)}
                  </span>
                )}
                <span
                  style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary)' }}
                >
                  {fmt(hasDiscount ? totalPay : totalTech)}
                </span>
              </div>
            </div>
          )
        })()}

      {count === 0 && (
        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
          Full premium is due as a single payment on inception. Increase the count above to split it
          into instalments.
        </p>
      )}

      {count > 0 && (
        <>
          <div
            style={{ height: '1px', background: 'var(--glass-border-color)', margin: '0 0 16px' }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {data.instalmentDates.map((date, i) => (
              <div
                key={i}
                data-at={i === 0 ? 'instalments' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--table-border)',
                  background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)'
                }}
              >
                <span
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--text-secondary)',
                    minWidth: '32px',
                    fontWeight: 700,
                    background: 'rgba(var(--accent-primary-rgb), 0.1)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    textAlign: 'center'
                  }}
                >
                  #{i + 1}
                </span>
                <DateInput
                  value={date}
                  onChange={(e) => {
                    const updated = [...data.instalmentDates]
                    updated[i] = e.target.value
                    onUpdate({ instalmentDates: updated })
                  }}
                  style={{ ...inputStyle, flex: 1 }}
                />
                <MoneyInput
                  value={data.instalmentAmounts[i] || null}
                  readOnly={isMultiSelection}
                  title={
                    isMultiSelection
                      ? 'Sum of the per-vessel instalments — edit the vessel premiums above'
                      : undefined
                  }
                  onChange={(n) => {
                    if (isMultiSelection) return
                    const updated = [...data.instalmentAmounts]
                    updated[i] = n || 0
                    recalcPremiumFromInstalments(updated)
                  }}
                  placeholder="Amount"
                  aria-label={`Instalment ${i + 1} amount`}
                  style={{ ...inputStyle, width: '130px', flex: 'none', textAlign: 'right' }}
                />
                <span
                  style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', minWidth: '36px' }}
                >
                  {quotation.premiumCurrency || 'USD'}
                </span>
              </div>
            ))}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: '12px',
              padding: '8px 14px',
              borderRadius: '8px',
              background: 'rgba(var(--accent-primary-rgb), 0.06)'
            }}
          >
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Total
              {isMultiSelection && round2(data.totalPremium - instalmentTotal) > 0.01
                ? ', without the vessels that have their own instalments'
                : ''}
            </span>
            <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--accent-primary)' }}>
              {instalmentTotal.toLocaleString()} {quotation.premiumCurrency || 'USD'}
            </span>
          </div>

          {/* Non-refundable — 1st instalment OR a percentage (mirrors the quotation) */}
          <div style={{ marginTop: '16px' }}>
            <label style={labelUpper}>Non-Refundable</label>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { key: null, label: 'None' },
                  { key: 'first_instalment', label: '1st Instalment' },
                  { key: 'percentage', label: 'Percentage' }
                ] as { key: WizardData['nonRefundableType']; label: string }[]
              ).map((opt) => {
                const active = data.nonRefundableType === opt.key
                return (
                  <button
                    key={String(opt.key)}
                    type="button"
                    onClick={() => onUpdate({ nonRefundableType: opt.key })}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      fontWeight: active ? 700 : 400,
                      border: active
                        ? '2px solid var(--accent-primary)'
                        : '1px solid var(--input-border)',
                      background: active ? 'rgba(var(--accent-primary-rgb), 0.08)' : 'transparent',
                      color: active ? 'var(--accent-primary)' : 'var(--text-secondary)'
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            {data.nonRefundableType === 'percentage' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px' }}>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={data.nonRefundablePercent || ''}
                  onChange={(e) =>
                    onUpdate({ nonRefundablePercent: parseFloat(e.target.value) || 0 })
                  }
                  placeholder="e.g. 25"
                  style={{ ...inputStyle, width: '160px' }}
                />
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  % of premium is non-refundable
                </span>
              </div>
            )}
            <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '8px 0 0' }}>
              Each 30 days from inception equals 1 calendar month.
            </p>
          </div>
        </>
      )}

      {/* Outstanding premium notice — toggle + editable text (overrides the quotation for this policy) */}
      <div
        style={{
          marginTop: '20px',
          paddingTop: '16px',
          borderTop: '1px solid var(--glass-border-color)'
        }}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            fontSize: '0.88rem',
            marginBottom: data.outstandingPremiumEnabled ? '8px' : 0
          }}
        >
          <input
            type="checkbox"
            checked={data.outstandingPremiumEnabled}
            onChange={(e) => onUpdate({ outstandingPremiumEnabled: e.target.checked })}
            style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
          />
          Show outstanding-premium notice on the policy
        </label>
        {data.outstandingPremiumEnabled && (
          <textarea
            value={data.outstandingPremiumText}
            onChange={(e) => onUpdate({ outstandingPremiumText: e.target.value })}
            rows={2}
            placeholder="All outstanding premium to be settled prior inception"
            style={{ ...inputStyle, width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
          />
        )}
      </div>
    </div>
  )
}

function StepDetails({
  data,
  banks,
  hasBroker,
  premiumCurrency,
  baseCurrency,
  onUpdate,
  allEntities,
  entityAddrs,
  vesselLinks,
  qVessels,
  labelStyle,
  inputStyle,
  onEditSectionOrder
}: {
  data: WizardData
  banks: { id: string; name: string; details: string; order: number }[]
  hasBroker: boolean
  premiumCurrency: string
  baseCurrency: string
  onUpdate: (partial: Partial<WizardData>) => void
  allEntities: { id: string; name: string }[]
  entityAddrs: Record<string, { id: string; addressLine1: string; label?: string }[]>
  /** The assureds of each vessel, with the address of their role */
  vesselLinks: Record<string, VesselAssured[]>
  qVessels: QuotationVessel[]
  isLight: boolean
  labelStyle: React.CSSProperties
  inputStyle: React.CSSProperties
  onEditSectionOrder: () => void
}): React.JSX.Element {
  const sameAsBase = premiumCurrency.toUpperCase() === baseCurrency.toUpperCase()
  const vesselIds = data.selectedVesselIds
  const [activeVid, setActiveVid] = useState(vesselIds[0] || '')
  const vid = vesselIds.includes(activeVid) ? activeVid : vesselIds[0] || ''
  const rows = data.insuredByVessel[vid] || []
  const setRows = (newRows: InsuredRow[]): void =>
    onUpdate({ insuredByVessel: { ...data.insuredByVessel, [vid]: newRows } })
  const updateRow = (idx: number, patch: Partial<InsuredRow>): void =>
    setRows(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  const addRow = (): void =>
    setRows([
      ...rows,
      {
        entityId: '',
        entityName: '',
        role: '',
        addressText: '',
        addressLabel: '',
        addressId: '',
        isNew: false
      }
    ])
  const removeRow = (idx: number): void => setRows(rows.filter((_, i) => i !== idx))
  // Typed value matches an existing entity → link it (and default its address); otherwise keep as a custom name
  const onEntityPick = (idx: number, match: { id: string; name: string }): void => {
    const addr = addressForRole(
      match.id,
      rows[idx]?.role,
      vesselLinks[vid] || [],
      (entityAddrs[match.id] || []).map((a) => ({ ...a, entityId: match.id }))
    )
    updateRow(idx, {
      entityId: match.id,
      entityName: match.name,
      addressText: addr?.addressLine1 || '',
      addressId: addr?.id || '',
      isNew: false
    })
  }
  const onEntityInput = (idx: number, text: string): void => {
    const match = allEntities.find((e) => e.name.toLowerCase() === text.trim().toLowerCase())
    if (match) {
      onEntityPick(idx, match)
    } else {
      updateRow(idx, { entityId: '', entityName: text, addressId: '', isNew: false })
    }
  }
  const onAddrChange = (idx: number, r: InsuredRow, val: string): void => {
    if (val === '__new__') {
      updateRow(idx, { addressId: '', isNew: true, addressText: '' })
      return
    }
    const a = (entityAddrs[r.entityId] || []).find((x) => x.id === val)
    updateRow(idx, { addressId: val, isNew: false, addressText: a?.addressLine1 || '' })
  }
  const vesselName = (id: string): string => {
    const v = qVessels.find((q) => (q.vesselId || q.id) === id)
    return v ? v.name || v.vesselLabel || id : id
  }
  const cellInput: React.CSSProperties = { ...inputStyle, padding: '6px 8px', fontSize: '0.82rem' }

  return (
    <div>
      <h2 style={{ fontSize: '1.1rem', margin: '0 0 4px' }}>Additional Details</h2>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
        Configure commission, bank, and the insured on the policy.
      </p>

      {/* Commission — toggle to include/skip */}
      <div style={{ marginBottom: '20px' }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            fontSize: '0.88rem',
            marginBottom: data.commissionEnabled ? '8px' : 0
          }}
        >
          <input
            type="checkbox"
            checked={data.commissionEnabled}
            onChange={(e) => onUpdate({ commissionEnabled: e.target.checked })}
            style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
          />
          Include commission{hasBroker ? ' (broker — generates Credit Advice)' : ''}
        </label>
        {!hasBroker && (
          <div
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-secondary)',
              margin: '-2px 0 8px 26px'
            }}
          >
            No broker on this business, so commission is off by default.
          </div>
        )}
        {data.commissionEnabled && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="number"
              data-at="commission"
              value={data.commissionPercent}
              onChange={(e) =>
                onUpdate({
                  commissionPercent: e.target.value === '' ? '' : parseFloat(e.target.value)
                })
              }
              min={0}
              max={100}
              step={0.01}
              placeholder="e.g. 15"
              style={{ ...inputStyle, width: '160px' }}
            />
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>%</span>
          </div>
        )}
      </div>

      {/* Exchange Rate */}
      <div style={{ marginBottom: '20px' }}>
        <label style={labelStyle}>
          Exchange Rate ({premiumCurrency} to {baseCurrency})
        </label>
        <input
          type="number"
          data-at="exchangeRate"
          value={data.exchangeRate}
          onChange={(e) => {
            const n = parseFloat(e.target.value)
            onUpdate({ exchangeRate: e.target.value === '' || isNaN(n) ? '' : n })
          }}
          min={0}
          step={0.000001}
          readOnly={sameAsBase}
          style={{
            ...inputStyle,
            width: '200px',
            ...(sameAsBase ? { opacity: 0.6, cursor: 'not-allowed' } : {})
          }}
        />
        {sameAsBase && (
          <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            Same as base currency — rate fixed at 1
          </p>
        )}
        {!sameAsBase && Number(data.exchangeRate) === 1 && (
          <p style={{ fontSize: '0.72rem', color: 'var(--warning)', margin: '4px 0 0' }}>
            The rate is still 1: check it for {premiumCurrency}
          </p>
        )}
      </div>

      {/* Bank */}
      <div data-at="bank" style={{ marginBottom: '20px' }}>
        <label style={labelStyle}>Bank</label>
        {banks.length > 0 ? (
          <select
            value={data.bankId}
            onChange={(e) => onUpdate({ bankId: e.target.value })}
            style={inputStyle}
          >
            <option value="">Select bank...</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
            No banks configured
          </p>
        )}
      </div>

      {/* Insured & Addresses */}
      <div data-at="insured">
        <label style={labelStyle}>Insured & Addresses</label>
        <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
          These appear on the policy. Pick an existing address or add a new one (a new address is
          saved back to the entity).
        </p>
        {vesselIds.length > 1 && (
          <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
            {vesselIds.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveVid(id)}
                style={{
                  padding: '4px 12px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  fontWeight: id === vid ? 700 : 400,
                  border:
                    id === vid
                      ? '2px solid var(--accent-primary)'
                      : '1px solid var(--input-border)',
                  background: id === vid ? 'rgba(var(--accent-primary-rgb), 0.08)' : 'transparent',
                  color: id === vid ? 'var(--accent-primary)' : 'var(--text-secondary)'
                }}
              >
                {vesselName(id)}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {rows.map((r, idx) => {
            const addrs = entityAddrs[r.entityId] || []
            return (
              <div
                key={idx}
                style={{
                  border: '1px solid var(--table-border)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)'
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.4fr 1fr auto',
                    gap: '8px',
                    alignItems: 'center'
                  }}
                >
                  {/* A typed name that is no entity stays as a custom (unlinked) insured */}
                  <Combobox
                    aria-label="Insured"
                    value={r.entityName}
                    onInputChange={(t) => onEntityInput(idx, t)}
                    options={allEntities}
                    getKey={(e) => e.id}
                    getLabel={(e) => e.name}
                    onSelect={(e) => onEntityPick(idx, e)}
                    autoHighlight={false}
                    emptyText="Not in the Directory: kept as a custom name"
                    inputStyle={cellInput}
                    placeholder="Type to search or add a name…"
                  />
                  <input
                    type="text"
                    value={r.role}
                    onChange={(e) => updateRow(idx, { role: e.target.value })}
                    placeholder="Role (e.g. Registered Owners)"
                    style={cellInput}
                  />
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    title="Remove"
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--danger)',
                      padding: '4px',
                      fontSize: '0.9rem'
                    }}
                  >
                    ✕
                  </button>
                </div>
                {!r.entityId && (r.entityName || '').trim() && (
                  <p
                    style={{
                      fontSize: '0.7rem',
                      color: 'var(--accent-primary)',
                      margin: '4px 0 0'
                    }}
                  >
                    {isTba(r.entityName)
                      ? 'Prints as TBA. Not added to the Directory.'
                      : 'Not in the Directory yet: added as a company when the policy is created.'}
                  </p>
                )}
                <div style={{ marginTop: '8px' }}>
                  {r.entityId && (
                    <select
                      value={r.isNew ? '__new__' : r.addressId}
                      onChange={(e) => onAddrChange(idx, r, e.target.value)}
                      style={{ ...cellInput, width: '100%' }}
                    >
                      {addrs.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.addressLine1}
                          {a.label ? ` (${a.label})` : ''}
                        </option>
                      ))}
                      {addrs.length === 0 && !r.isNew && <option value="">No saved address</option>}
                      <option value="__new__">+ New address…</option>
                    </select>
                  )}
                  {(r.isNew || !r.entityId) && (
                    <>
                      {r.entityId && (
                        <input
                          type="text"
                          value={r.addressLabel}
                          onChange={(e) => updateRow(idx, { addressLabel: e.target.value })}
                          placeholder="Address name (internal, optional)"
                          style={{ ...cellInput, width: '100%', marginTop: '6px' }}
                        />
                      )}
                      <textarea
                        value={r.addressText}
                        onChange={(e) =>
                          updateRow(idx, {
                            addressText: e.target.value,
                            isNew: !!r.entityId,
                            addressId: ''
                          })
                        }
                        rows={2}
                        placeholder="Full address…"
                        style={{
                          ...cellInput,
                          width: '100%',
                          marginTop: '6px',
                          resize: 'vertical',
                          fontFamily: 'inherit'
                        }}
                      />
                    </>
                  )}
                </div>
              </div>
            )
          })}
          {rows.length === 0 && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
              No insured on this vessel yet.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={addRow}
          className="btn-secondary"
          style={{ marginTop: '10px', padding: '5px 14px', fontSize: '0.8rem' }}
        >
          + Add insured
        </button>
      </div>

      {/* Section order — override the policy-settings default for this policy */}
      <div
        style={{
          marginTop: '20px',
          paddingTop: '16px',
          borderTop: '1px solid var(--glass-border-color)'
        }}
      >
        <label style={labelStyle}>Section Order</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            type="button"
            onClick={onEditSectionOrder}
            className="btn-secondary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              fontSize: '0.82rem'
            }}
          >
            <LayoutList size={14} /> {data.sectionOrder ? 'Edit Section Order' : 'Reorder Sections'}
          </button>
          <span
            style={{
              fontSize: '0.75rem',
              color: data.sectionOrder ? 'var(--accent-primary)' : 'var(--text-secondary)'
            }}
          >
            {data.sectionOrder
              ? 'Custom order for this policy'
              : 'Using the default order for this type'}
          </span>
          {data.sectionOrder && (
            <button
              type="button"
              onClick={() => onUpdate({ sectionOrder: null })}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                fontSize: '0.75rem',
                textDecoration: 'underline'
              }}
            >
              Reset to default
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function StepBlueCards({
  data,
  qVessels,
  flagStates,
  isLight,
  onUpdate,
  ownerOptions,
  ownerNote,
  labelStyle
}: {
  data: WizardData
  qVessels: QuotationVessel[]
  flagStates: FlagState[]
  isLight: boolean
  onUpdate: (partial: Partial<WizardData>) => void
  ownerOptions: { id: string; name: string; role: string }[]
  /** Shown instead of a named-assured choice (All vessels of a multi-vessel conversion) */
  ownerNote?: string
  labelStyle: React.CSSProperties
}): React.JSX.Element {
  // Find the vessel's flag state for ratification checks
  const vesselFlagStates = useMemo(() => {
    const result: { vesselName: string; flagState: FlagState | null }[] = []
    for (const v of qVessels) {
      if (v.flag) {
        const fs = flagStates.find((f) => f.name === v.flag || f.iso3Code === v.flag)
        result.push({ vesselName: v.name || v.vesselLabel, flagState: fs || null })
      } else {
        result.push({ vesselName: v.name || v.vesselLabel, flagState: null })
      }
    }
    return result
  }, [qVessels, flagStates])

  const primaryFlag = vesselFlagStates[0]?.flagState

  const toggleCard = (card: string): void => {
    const current = data.blueCards
    const updated = current.includes(card) ? current.filter((c) => c !== card) : [...current, card]
    onUpdate({ blueCards: updated, blueCardNone: false })
  }

  const setNone = (): void => {
    onUpdate({
      blueCardNone: !data.blueCardNone,
      blueCards: !data.blueCardNone ? [] : data.blueCards
    })
  }

  const bbcWarning = data.blueCards.includes('BBC') && primaryFlag && !primaryFlag.ratifiedBunker
  const wrcWarning = data.blueCards.includes('WRC') && primaryFlag && !primaryFlag.ratifiedWreck

  const ratifiedBunkerFlags = useMemo(
    () => flagStates.filter((f) => f.ratifiedBunker),
    [flagStates]
  )
  const ratifiedWreckFlags = useMemo(() => flagStates.filter((f) => f.ratifiedWreck), [flagStates])

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    borderRadius: '8px',
    border: '1px solid var(--input-border)',
    background: 'var(--input-bg)',
    color: 'var(--text-primary)',
    fontSize: '0.88rem',
    boxSizing: 'border-box'
  }

  return (
    <div data-at="blueCards">
      <h2 style={{ fontSize: '1.1rem', margin: '0 0 4px' }}>Blue Cards</h2>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
        Select which blue cards to issue for this P&I policy.
      </p>

      {/* Blue-card period (may be shorter than the policy period) */}
      {!data.blueCardNone && (
        <div style={{ marginBottom: '18px' }}>
          <label style={labelStyle}>Blue-card period</label>
          <BlueCardPeriod
            inception={data.blueCardInception}
            expiry={data.blueCardExpiry}
            policyInception={data.inceptionDate}
            policyExpiry={data.expiryDate}
            onChange={(inc, exp) => onUpdate({ blueCardInception: inc, blueCardExpiry: exp })}
          />
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div
                style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '4px' }}
              >
                Inception
              </div>
              <DateInput
                value={data.blueCardInception}
                onChange={(e) => onUpdate({ blueCardInception: e.target.value })}
                style={inputStyle}
              />
            </div>
            <div>
              <div
                style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '4px' }}
              >
                Expiry
              </div>
              <DateInput
                value={data.blueCardExpiry}
                onChange={(e) => onUpdate({ blueCardExpiry: e.target.value })}
                style={inputStyle}
              />
            </div>
          </div>
          <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            Defaults to the policy period. Set a shorter period if the cards are issued for less
            than the policy term.
          </p>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {/* None option */}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '10px',
            border: data.blueCardNone
              ? '1.5px solid var(--text-secondary)'
              : '1px solid var(--input-border)',
            background: data.blueCardNone
              ? isLight
                ? 'rgba(0,0,0,0.03)'
                : 'rgba(255,255,255,0.03)'
              : 'transparent',
            cursor: 'pointer',
            transition: 'all 0.15s'
          }}
        >
          <input
            type="radio"
            checked={data.blueCardNone}
            onChange={setNone}
            style={{ width: '16px', height: '16px', accentColor: 'var(--text-secondary)' }}
          />
          <span style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            None
          </span>
        </label>

        {/* Card options — always visible so selecting a card clears "None" and you never get locked */}
        <div>
          <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
            <button
              onClick={() => {
                const all = ['BBC', 'WRC', 'MLC4.2', 'MLC2.5.2']
                onUpdate({ blueCards: all, blueCardNone: false })
              }}
              className="btn-secondary"
              style={{ padding: '4px 12px', fontSize: '0.75rem' }}
            >
              Select All
            </button>
            <button
              onClick={() => onUpdate({ blueCards: [] })}
              className="btn-secondary"
              style={{ padding: '4px 12px', fontSize: '0.75rem' }}
            >
              Clear
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            {['BBC', 'WRC', 'MLC4.2', 'MLC2.5.2'].map((card) => (
              <label
                key={card}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: data.blueCards.includes(card)
                    ? '1.5px solid var(--accent-primary)'
                    : '1px solid var(--input-border)',
                  background: data.blueCards.includes(card)
                    ? 'rgba(var(--accent-primary-rgb), 0.06)'
                    : 'transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s'
                }}
              >
                <input
                  type="checkbox"
                  checked={data.blueCards.includes(card)}
                  onChange={() => toggleCard(card)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                />
                <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{card}</span>
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Named assured per card (defaults to Registered Owner) */}
      {!data.blueCardNone && data.blueCards.length > 0 && ownerNote && (
        <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '18px 0 0' }}>
          {ownerNote}
        </p>
      )}
      {!data.blueCardNone && data.blueCards.length > 0 && ownerOptions.length > 0 && (
        <div style={{ marginTop: '18px' }}>
          <label style={labelStyle}>Named assured on each card</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {data.blueCards.map((card) => (
              <div
                key={card}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '90px 1fr',
                  gap: '10px',
                  alignItems: 'center'
                }}
              >
                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{card}</span>
                <select
                  value={data.blueCardOwners[card] || ''}
                  onChange={(e) =>
                    onUpdate({ blueCardOwners: { ...data.blueCardOwners, [card]: e.target.value } })
                  }
                  style={inputStyle}
                >
                  <option value="">
                    {data.selectedVesselIds.length > 1
                      ? "Each vessel's Registered Owner"
                      : 'The Registered Owner'}
                  </option>
                  {ownerOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                      {o.role ? ` — ${o.role}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            Defaults to the Registered Owner.
          </p>
        </div>
      )}

      {/* BBC ratification warning */}
      {bbcWarning && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(255,180,30,0.1)',
            border: '1px solid rgba(255,180,30,0.3)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <AlertTriangle size={16} color="#ffb020" />
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#ffb020' }}>
              Flag {primaryFlag.name} has not ratified the Bunker Convention
            </span>
          </div>
          <label style={labelStyle}>Issue BBC to:</label>
          <select
            value={data.blueCardAddressedTo['BBC'] || ''}
            onChange={(e) =>
              onUpdate({
                blueCardAddressedTo: { ...data.blueCardAddressedTo, BBC: e.target.value }
              })
            }
            style={inputStyle}
          >
            <option value="">Select flag state...</option>
            {ratifiedBunkerFlags.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.iso3Code})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* WRC ratification warning */}
      {wrcWarning && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(255,180,30,0.1)',
            border: '1px solid rgba(255,180,30,0.3)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <AlertTriangle size={16} color="#ffb020" />
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#ffb020' }}>
              Flag {primaryFlag.name} has not ratified the Wreck Removal Convention
            </span>
          </div>
          <label style={labelStyle}>Issue WRC to:</label>
          <select
            value={data.blueCardAddressedTo['WRC'] || ''}
            onChange={(e) =>
              onUpdate({
                blueCardAddressedTo: { ...data.blueCardAddressedTo, WRC: e.target.value }
              })
            }
            style={inputStyle}
          >
            <option value="">Select flag state...</option>
            {ratifiedWreckFlags.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.iso3Code})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* QR verification code toggle (P&I policy) */}
      <div
        style={{
          marginTop: '22px',
          paddingTop: '16px',
          borderTop: '1px solid var(--table-border)'
        }}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '10px',
            border: data.qrEnabled
              ? '1.5px solid var(--accent-primary)'
              : '1px solid var(--input-border)',
            background: data.qrEnabled ? 'rgba(var(--accent-primary-rgb), 0.06)' : 'transparent',
            cursor: 'pointer',
            transition: 'all 0.15s'
          }}
        >
          <input
            type="checkbox"
            checked={data.qrEnabled}
            onChange={(e) => onUpdate({ qrEnabled: e.target.checked })}
            style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
          />
          <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>
            Include QR verification code in the policy
          </span>
        </label>
        <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
          Embeds a verification QR code on the closing page of the exported P&amp;I policy. Requires
          a verification URL configured in Policy Settings &rarr; QR Verification.
        </p>
      </div>
    </div>
  )
}

/** Survey warranties that apply to one converter vessel id (vessel scope = quotation vessel ids) */
function surveyItemsForVessel(
  items: SurveyWarrantyItem[],
  qVessels: QuotationVessel[],
  vid: string,
  altId: string
): SurveyWarrantyItem[] {
  const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
  return items.filter(
    (sw) =>
      (!sw.alternativeId || !altId || sw.alternativeId === altId) &&
      (!sw.vesselScope ||
        sw.vesselScope.length === 0 ||
        qVessels.length <= 1 ||
        (qv ? sw.vesselScope.includes(qv.id) : true))
  )
}

/** Points added in the converter for one vessel, in the order they were added */
function addedWarranties(
  edits: Record<string, string> | undefined
): { id: string; text: string }[] {
  return Object.entries(edits || {})
    .filter(([id]) => id.startsWith(ADDED_WARRANTY_PREFIX))
    .map(([id, text]) => ({ id, text }))
}

const warrantyRows = (text: string): number =>
  Math.min(
    12,
    Math.max(
      2,
      text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 90)), 0)
    )
  )

function StepSurveyWarranties({
  items,
  qVessels,
  selectedVesselIds,
  altId,
  altIdFor,
  edits,
  onUpdate
}: {
  items: SurveyWarrantyItem[]
  qVessels: QuotationVessel[]
  selectedVesselIds: string[]
  altId: string
  /** Each vessel's own alternative (multi-vessel conversion) */
  altIdFor?: (vid: string) => string
  edits: Record<string, Record<string, string>>
  onUpdate: (partial: Partial<WizardData>) => void
}): React.JSX.Element {
  const setText = (vid: string, id: string, text: string): void =>
    onUpdate({ surveyWarrantyEdits: { ...edits, [vid]: { ...(edits[vid] || {}), [id]: text } } })
  const resetText = (vid: string, id: string): void => {
    const forVessel = { ...(edits[vid] || {}) }
    delete forVessel[id]
    onUpdate({ surveyWarrantyEdits: { ...edits, [vid]: forVessel } })
  }
  const nameOf = (vid: string): string => {
    const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
    return (qv?.name || qv?.vesselLabel || 'Vessel').toUpperCase()
  }
  // The box just added takes the cursor
  const [newId, setNewId] = useState('')
  const addPoint = (vid: string): void => {
    const id = `${ADDED_WARRANTY_PREFIX}${crypto.randomUUID()}`
    setNewId(id)
    setText(vid, id, '')
  }
  return (
    <div>
      <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>Survey Warranties</h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
        The wording printed on the policy. Each box is one bullet point. Edit it as needed; clearing
        a box removes that point from this policy. The quotation is not changed.
      </p>
      {selectedVesselIds.map((vid) => {
        const list = surveyItemsForVessel(items, qVessels, vid, altIdFor ? altIdFor(vid) : altId)
        const added = addedWarranties(edits[vid])
        return (
          <div key={vid} style={{ marginBottom: '18px' }}>
            {selectedVesselIds.length > 1 && (
              <div style={{ fontWeight: 700, fontSize: '0.85rem', margin: '0 0 8px' }}>
                M/V {nameOf(vid)}
              </div>
            )}
            {list.length === 0 && added.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                No survey warranties for this vessel.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {list.map((sw) => {
                  const edited = edits[vid]?.[sw.id]
                  const value = edited ?? sw.text
                  return (
                    <div key={sw.id}>
                      <textarea
                        value={value}
                        rows={warrantyRows(value)}
                        onChange={(e) => setText(vid, sw.id, e.target.value)}
                        style={{
                          width: '100%',
                          resize: 'vertical',
                          fontFamily: 'inherit',
                          fontSize: '0.85rem',
                          opacity: value.trim() ? 1 : 0.6
                        }}
                        placeholder="Removed from this policy"
                      />
                      {edited != null && (
                        <button
                          type="button"
                          onClick={() => resetText(vid, sw.id)}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-secondary)',
                            fontSize: '0.75rem',
                            textDecoration: 'underline',
                            padding: 0
                          }}
                        >
                          Restore the quotation wording
                        </button>
                      )}
                    </div>
                  )
                })}
                {added.map((w) => (
                  <div key={w.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                    <textarea
                      value={w.text}
                      rows={warrantyRows(w.text)}
                      autoFocus={w.id === newId}
                      aria-label="Added bullet point"
                      placeholder="New bullet point"
                      onChange={(e) => setText(vid, w.id, e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        resize: 'vertical',
                        fontFamily: 'inherit',
                        fontSize: '0.85rem'
                      }}
                    />
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => resetText(vid, w.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn-secondary btn-sm"
              style={{ marginTop: '10px' }}
              onClick={() => addPoint(vid)}
            >
              Add bullet point
            </button>
          </div>
        )
      })}
    </div>
  )
}

const startYearOf = (inceptionDate: string): number =>
  Number(inceptionDate.slice(0, 4)) || new Date().getFullYear()
// A new folder or start year asks again
const folderKey = (vid: string, folder: string | undefined, year: number): string =>
  `${vid}|${(folder || '').trim()}|${year}`

function StepPolicyFolders({
  qVessels,
  selectedVesselIds,
  folders,
  chosenYears,
  yearOf,
  inputStyle,
  onUpdate
}: {
  qVessels: QuotationVessel[]
  selectedVesselIds: string[]
  folders: Record<string, string>
  chosenYears: Record<string, number>
  /** The year a vessel's policy starts in */
  yearOf: (vid: string) => number
  inputStyle: React.CSSProperties
  onUpdate: (partial: Partial<WizardData>) => void
}): React.JSX.Element {
  // vessel id -> the year folder the exports will go to, or why the folder cannot be used
  type Preview = { folder?: string; error?: string; askYears?: number[] | null }
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const keyOf = (vid: string): string => folderKey(vid, folders[vid], yearOf(vid))
  const foldersKey = selectedVesselIds
    .map((vid) => `${keyOf(vid)}=${chosenYears[keyOf(vid)] || ''}`)
    .join('|')
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(async () => {
      const next: Record<string, Preview> = {}
      for (const vid of selectedVesselIds) {
        const base = (folders[vid] || '').trim()
        if (!base) continue
        const res = await window.api.policyPreviewFolder(base, yearOf(vid), chosenYears[keyOf(vid)])
        next[vid] = isIpcError(res) ? { error: res.message } : res
      }
      if (!cancelled) setPreviews(next)
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // foldersKey stands for the selected vessels, their folders and years
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foldersKey])

  const setFolder = (vid: string, folder: string): void =>
    onUpdate({ policyFolders: { ...folders, [vid]: folder } })
  const browse = async (vid: string): Promise<void> => {
    const picked = await window.api.dialogOpenFolder()
    if (typeof picked === 'string' && picked) setFolder(vid, picked)
  }
  const nameOf = (vid: string): string => {
    const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
    return (qv?.name || qv?.vesselLabel || 'Vessel').toUpperCase()
  }
  const year = yearOf(selectedVesselIds[0] || '')
  return (
    <div style={{ marginBottom: '20px' }}>
      <h3 style={{ margin: '24px 0 6px', fontSize: '1.05rem' }}>Policy folder</h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
        The vessel&apos;s folder. The folder of the year the policy starts in is made inside it (for
        example {year}) and every export of this policy is saved there.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {selectedVesselIds.map((vid) => {
          const preview = previews[vid]
          return (
            <div key={vid}>
              {selectedVesselIds.length > 1 && (
                <div style={{ fontWeight: 700, fontSize: '0.82rem', margin: '0 0 4px' }}>
                  M/V {nameOf(vid)}
                </div>
              )}
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  data-at={`folder-${vid}`}
                  value={folders[vid] || ''}
                  onChange={(e) => setFolder(vid, e.target.value)}
                  placeholder="Choose the vessel's folder"
                  aria-label={`Folder of ${nameOf(vid)}`}
                  style={inputStyle}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void browse(vid)}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
                >
                  <FolderOpen size={15} /> Browse
                </button>
              </div>
              {preview && (
                <div
                  style={{
                    fontSize: '0.75rem',
                    marginTop: '4px',
                    color: preview.error ? 'var(--danger)' : 'var(--text-secondary)'
                  }}
                >
                  {preview.error ||
                    (preview.askYears && !chosenYears[keyOf(vid)]
                      ? 'Choose the year folder below.'
                      : `Exports go to ${preview.folder}`)}
                </div>
              )}
              {preview?.askYears && (
                <div data-at={`year-${vid}`}>
                  <YearFolderChoice
                    name={`year-${vid}`}
                    startYear={yearOf(vid)}
                    years={preview.askYears}
                    value={chosenYears[keyOf(vid)]}
                    onChange={(y) =>
                      onUpdate({
                        policyFolderYears: {
                          ...chosenYears,
                          // The first answer is for every policy starting in that same year; each can
                          // still be changed
                          ...Object.fromEntries(
                            selectedVesselIds
                              .filter(
                                (o) =>
                                  yearOf(o) === yearOf(vid) &&
                                  previews[o]?.askYears?.includes(y) &&
                                  !chosenYears[keyOf(o)]
                              )
                              .map((o) => [keyOf(o), y])
                          ),
                          [keyOf(vid)]: y
                        }
                      })
                    }
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function StepSubjectivities({
  items,
  selectedIds,
  subjectivityDays,
  isLight,
  onUpdate
}: {
  items: { id: string; text: string }[]
  selectedIds: string[]
  subjectivityDays: number
  isLight: boolean
  onUpdate: (partial: Partial<WizardData>) => void
}): React.JSX.Element {
  const stripHtml = (s: string): string =>
    (s || '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .trim()
  const setSelected = (ids: string[]): void =>
    onUpdate({ selectedSubjectivityIds: items.filter((i) => ids.includes(i.id)).map((i) => i.id) })
  const toggle = (id: string): void => {
    const set = new Set(selectedIds)
    set.has(id) ? set.delete(id) : set.add(id)
    setSelected([...set])
  }
  const allChecked = items.length > 0 && selectedIds.length === items.length

  return (
    <div>
      <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>Subjectivities</h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
        Uncheck any subjectivity you don&apos;t want on this policy. Kept items render exactly as in
        the quotation. If none are kept, the policy shows <strong>NIL</strong> in this section.
      </p>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
        <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Subjectivities to be complied with within
        </label>
        <input
          type="number"
          min={0}
          value={subjectivityDays}
          onChange={(e) =>
            onUpdate({ subjectivityDays: Math.max(0, parseInt(e.target.value, 10) || 0) })
          }
          style={{ width: '80px' }}
        />
        <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          days (
          {subjectivityDays === 0
            ? 'prints "prior inception"'
            : `prints "within ${subjectivityDays} days"`}
          )
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
        <button
          type="button"
          onClick={() => setSelected(allChecked ? [] : items.map((i) => i.id))}
          style={{
            padding: '5px 12px',
            borderRadius: '6px',
            fontSize: '0.78rem',
            cursor: 'pointer',
            border: '1px solid var(--input-border)',
            background: 'transparent',
            color: 'var(--text-secondary)'
          }}
        >
          {allChecked ? 'Clear all' : 'Select all'}
        </button>
        <span
          style={{
            fontSize: '0.78rem',
            color: selectedIds.length === 0 ? 'var(--danger)' : 'var(--text-secondary)'
          }}
        >
          {selectedIds.length} of {items.length} kept
          {selectedIds.length === 0 ? ' — will show NIL' : ''}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {items.map((it) => {
          const checked = selectedIds.includes(it.id)
          return (
            <label
              key={it.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '8px',
                cursor: 'pointer',
                border: `1px solid ${checked ? 'var(--accent-primary)' : 'var(--input-border)'}`,
                background: checked
                  ? isLight
                    ? 'rgba(var(--accent-primary-rgb), 0.06)'
                    : 'rgba(var(--accent-primary-rgb), 0.10)'
                  : 'transparent'
              }}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(it.id)}
                style={{ marginTop: '2px' }}
              />
              <span
                style={{
                  fontSize: '0.85rem',
                  color: 'var(--text-primary)',
                  textDecoration: checked ? 'none' : 'line-through',
                  opacity: checked ? 1 : 0.55
                }}
              >
                {stripHtml(it.text)}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

function StepReview({
  heading,
  data,
  quotation,
  qVessels,
  allAlts,
  altPrice,
  hasAlts,
  banks,
  isPI,
  onGoToStep
}: {
  /** A multi-vessel conversion reviews each policy under its own heading */
  heading?: string
  data: WizardData
  quotation: Quotation
  qVessels: QuotationVessel[]
  allAlts: (QuotationPIAlternative | QuotationHullAlternative)[]
  altPrice: (alt: { id: string; premiumAmount?: number | null }) => number | null
  hasAlts: boolean
  banks: { id: string; name: string; details: string; order: number }[]
  hasBroker: boolean
  isPI: boolean
  isLight: boolean
  onGoToStep: (step: number) => void
}): React.JSX.Element {
  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.7rem',
    fontWeight: 700,
    letterSpacing: '0.8px',
    textTransform: 'uppercase',
    color: 'var(--text-secondary)',
    marginBottom: '6px'
  }

  const sectionStyle: React.CSSProperties = {
    padding: '14px 16px',
    borderRadius: '10px',
    border: '1px solid var(--table-border)',
    background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
    marginBottom: '12px'
  }

  const editLink = (step: number): React.JSX.Element => (
    <button
      onClick={() => onGoToStep(step)}
      style={{
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: 'var(--accent-primary)',
        fontSize: '0.75rem',
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        padding: 0
      }}
    >
      <Pencil size={12} /> Edit
    </button>
  )

  const selectedAlt = allAlts.find((a) => a.id === data.selectedAltId)
  const selectedBank = banks.find((b) => b.id === data.bankId)

  return (
    <div>
      <h2 style={{ fontSize: '1.1rem', margin: heading ? '20px 0 4px' : '0 0 4px' }}>
        {heading || 'Review & Confirm'}
      </h2>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 20px' }}>
        {heading
          ? 'This vessel gets its own policy with these details.'
          : 'Please review all details before creating the policy.'}
      </p>

      {/* Vessels */}
      <div style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px'
          }}
        >
          <span style={{ ...labelStyle, marginBottom: 0 }}>Vessels</span>
          {editLink(0)}
        </div>
        {qVessels
          .filter((v) => data.selectedVesselIds.includes(v.vesselId || v.id))
          .map((v) => (
            <div key={v.id} style={{ fontSize: '0.88rem', marginBottom: '2px' }}>
              <strong>{v.name || v.vesselLabel}</strong>
              {v.imoNumber && (
                <span style={{ color: 'var(--text-secondary)', marginLeft: '8px' }}>
                  IMO {v.imoNumber}
                </span>
              )}
            </div>
          ))}
      </div>

      {/* Alternative */}
      {hasAlts && selectedAlt && (
        <div style={sectionStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px'
            }}
          >
            <span style={{ ...labelStyle, marginBottom: 0 }}>Alternative</span>
            {editLink(0)}
          </div>
          <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>
            {selectedAlt.label || `Alternative ${allAlts.indexOf(selectedAlt) + 1}`}
            {altPrice(selectedAlt) != null
              ? ` — ${quotation.premiumCurrency || 'USD'} ${altPrice(selectedAlt)!.toLocaleString()}`
              : ''}
          </span>
        </div>
      )}

      {/* Period */}
      <div style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px'
          }}
        >
          <span style={{ ...labelStyle, marginBottom: 0 }}>Period</span>
          {editLink(1)}
        </div>
        <div style={{ fontSize: '0.88rem' }}>
          <strong>{formatDate(data.inceptionDate) || data.inceptionDate}</strong>{' '}
          {data.inceptionTime} &rarr;{' '}
          <strong>{formatDate(data.expiryDate) || data.expiryDate}</strong> {data.expiryTime}
          <span style={{ color: 'var(--text-secondary)', marginLeft: '8px' }}>
            ({data.timezone})
          </span>
        </div>
      </div>

      {/* Premium & Instalments */}
      <div style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px'
          }}
        >
          <span style={{ ...labelStyle, marginBottom: 0 }}>Premium & Instalments</span>
          {editLink(1)}
        </div>
        <div
          style={{
            fontSize: '0.95rem',
            fontWeight: 700,
            color: 'var(--accent-primary)',
            marginBottom: '10px'
          }}
        >
          {data.totalPremium.toLocaleString()} {quotation.premiumCurrency || 'USD'}
        </div>
        {data.selectedVesselIds.length > 1 && (
          <div style={{ fontSize: '0.82rem', marginBottom: '10px' }}>
            {data.selectedVesselIds.map((vid) => {
              const qv = qVessels.find((v) => (v.vesselId || v.id) === vid)
              return (
                <div
                  key={vid}
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}
                >
                  <span style={{ textTransform: 'uppercase' }}>
                    {qv?.name || qv?.vesselLabel || vid}
                  </span>
                  <span style={{ fontWeight: 600 }}>
                    {(data.vesselPremiums[vid] || 0).toLocaleString()}{' '}
                    {quotation.premiumCurrency || 'USD'}
                  </span>
                </div>
              )
            })}
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              One policy per vessel. Instalments below are fleet totals.
            </div>
          </div>
        )}
        {data.instalmentDates.length > 0 && (
          <div style={{ fontSize: '0.82rem' }}>
            {data.instalmentDates.map((date, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  gap: '12px',
                  padding: '3px 0',
                  borderBottom:
                    i < data.instalmentDates.length - 1 ? '1px solid var(--table-border)' : 'none'
                }}
              >
                <span style={{ minWidth: '28px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  #{i + 1}
                </span>
                <span style={{ flex: 1 }}>{formatDate(date) || date}</span>
                <span style={{ fontWeight: 600 }}>
                  {(data.instalmentAmounts[i] || 0).toLocaleString()}{' '}
                  {quotation.premiumCurrency || 'USD'}
                </span>
                {data.nonRefundableType === 'first_instalment' && i === 0 && (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: 'rgba(255,77,77,0.1)',
                      color: 'var(--danger)',
                      fontWeight: 600
                    }}
                  >
                    NR
                  </span>
                )}
              </div>
            ))}
            {data.nonRefundableType === 'percentage' && data.nonRefundablePercent > 0 && (
              <div
                style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}
              >
                {data.nonRefundablePercent}% of premium is non-refundable
              </div>
            )}
          </div>
        )}
      </div>

      {/* Details */}
      <div style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px'
          }}
        >
          <span style={{ ...labelStyle, marginBottom: 0 }}>Details</span>
          {editLink(3)}
        </div>
        <div style={{ fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {data.selectedVesselIds
            .flatMap((vid) => data.insuredByVessel[vid] || [])
            .filter((r) => r.entityName.trim())
            .map((r, i) => (
              <div key={i}>
                {r.role || 'Insured'}: <strong>{r.entityName}</strong>
              </div>
            ))}
          <div>
            Customer: <strong>{quotation?.customerName || 'None on the quotation'}</strong>
          </div>
          <div>
            Commission:{' '}
            <strong>
              {data.commissionEnabled && typeof data.commissionPercent === 'number'
                ? `${data.commissionPercent}%`
                : 'None'}
            </strong>
          </div>
          <div>
            Bank: <strong>{selectedBank?.name || 'Not selected'}</strong>
          </div>
          <div>
            Outstanding premium:{' '}
            <strong>{data.outstandingPremiumEnabled ? 'Shown' : 'Hidden'}</strong>
          </div>
        </div>
      </div>

      {/* Blue Cards */}
      {isPI && (
        <div style={sectionStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px'
            }}
          >
            <span style={{ ...labelStyle, marginBottom: 0 }}>Blue Cards</span>
            {editLink(4)}
          </div>
          <div style={{ fontSize: '0.88rem' }}>
            {data.blueCardNone ? (
              <span style={{ color: 'var(--text-secondary)' }}>None</span>
            ) : data.blueCards.length > 0 ? (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {data.blueCards.map((card) => (
                  <span
                    key={card}
                    style={{
                      padding: '3px 10px',
                      borderRadius: '6px',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      background: 'rgba(var(--accent-primary-rgb), 0.1)',
                      color: 'var(--accent-primary)'
                    }}
                  >
                    {card}
                  </span>
                ))}
              </div>
            ) : (
              <span style={{ color: 'var(--text-secondary)' }}>Not configured</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
