/**
 * How the policy documents look: policy, Debit Advice, Credit Advice and endorsements.
 * Edited in Policy Settings > General > Document design, stored as `design` in the
 * `policyExportSettings` setting (so a signed policy keeps the design it was signed with).
 * The default is the office's own Word format.
 */
export interface PolicyDesign {
  /** Text size, in points */
  fontSize: number
  /** Opening paragraph of the policy, in points */
  openingFontSize: number
  /** Page margins, in millimetres */
  marginLeft: number
  marginRight: number
  /** Width of the column with the section titles, in millimetres */
  titleWidth: number
  /** Space between two sections of the policy / of the advices, in points */
  sectionGap: number
  adviceSectionGap: number
  /** Space between two paragraphs, in points; `blankLines` leaves a whole empty line instead */
  paragraphGap: number
  blankLines: boolean
  /** Space between two items of a list, in points */
  listGap: number
  /** Empty space to sign or stamp, above the footer of every policy page, in millimetres */
  signatureSpace: number
  /** Letterhead and footer */
  ink: 'black' | 'grey'
  /** centred: page number, then the footer text centred; left: footer text left, then the number */
  footerStyle: 'centred' | 'left'
  /** The vessel as one sentence, or as a list of details */
  vesselStyle: 'sentence' | 'list'
  /** A company with several roles once, with its roles together; false = a line for each role.
   *  A policy can choose for itself (policy_documents.merge_roles) */
  mergeRoles: boolean
  /** The class as its own section (never on a War policy: it stays with the vessel) */
  classificationSection: boolean
  /** {class} = the vessel's society */
  classificationText: string
  usdSign: 'US$' | 'USD'
  /** A dash before each clause and deductible */
  listDashes: boolean
  /** Numbers of the trading warranty: (1) a. or 1) a) */
  numbering: 'brackets' | 'plain'
  /** 1st, 4/4ths with small raised letters */
  raisedOrdinals: boolean
  /** Name of the Terms and Conditions in italics in the closing text */
  italicTerms: boolean
  /** The Important Notice in bold */
  boldNotice: boolean
  /** The Important Notice on War policies too (the office prints none there) */
  warNotice: boolean
  /** Agreed value (Hull) and sum insured (War) in bold */
  boldSums: boolean
  /** Note under the subjectivities; empty = the quotation's note */
  subjectivitiesNote: string
  /** Under the signature date of the advices; empty = the company name of the report settings */
  adviceCompany: string
  daPerAnnum: boolean
  daFullPremiumLoss: boolean
  /** The "1st Instalment due ..." line when there is only one payment */
  daSingleInstalment: boolean
  bankPosition: 'bottom' | 'table'
  /** Above the bank details at the bottom; {currency}. The part before ":" is underlined */
  bankHeading: string
  /** "Subject to the terms, clauses..." on the Credit Advice */
  caSubjectLine: boolean
}

export const OFFICE_DESIGN: PolicyDesign = {
  fontSize: 9,
  openingFontSize: 10,
  marginLeft: 25,
  marginRight: 21,
  titleWidth: 40,
  sectionGap: 6,
  adviceSectionGap: 12,
  paragraphGap: 3,
  blankLines: false,
  listGap: 0,
  signatureSpace: 6,
  ink: 'black',
  footerStyle: 'centred',
  vesselStyle: 'sentence',
  mergeRoles: true,
  classificationSection: true,
  classificationText:
    'Warranted Insured Vessel classed {class} and that existing class shall be maintained during the whole period of insurance.',
  usdSign: 'US$',
  listDashes: true,
  numbering: 'brackets',
  raisedOrdinals: true,
  italicTerms: true,
  boldNotice: true,
  warNotice: false,
  boldSums: false,
  subjectivitiesNote:
    'Failure to supply satisfactory information on any subjectivity may result in cover being cancelled and/or claims being excluded.',
  adviceCompany: 'AL-BAHRIAH INSURANCE & REINSURANCE S.A.L.',
  daPerAnnum: true,
  daFullPremiumLoss: true,
  daSingleInstalment: false,
  bankPosition: 'bottom',
  bankHeading:
    'Payment made by international transfer in {currency} to our bank account details below: (Please quote Cover N°)',
  caSubjectLine: true
}

/** The app's first design: kept as a choice, and for policies signed before the design existed */
export const FIRST_DESIGN: PolicyDesign = {
  ...OFFICE_DESIGN,
  fontSize: 10,
  openingFontSize: 10,
  marginLeft: 15,
  marginRight: 15,
  titleWidth: 36,
  sectionGap: 13,
  adviceSectionGap: 13,
  paragraphGap: 4,
  blankLines: true,
  listGap: 2,
  signatureSpace: 0,
  ink: 'grey',
  footerStyle: 'left',
  vesselStyle: 'list',
  mergeRoles: false,
  classificationSection: false,
  usdSign: 'USD',
  listDashes: false,
  numbering: 'plain',
  raisedOrdinals: false,
  italicTerms: false,
  boldNotice: false,
  warNotice: true,
  boldSums: true,
  subjectivitiesNote: '',
  adviceCompany: '',
  daPerAnnum: false,
  daFullPremiumLoss: false,
  daSingleInstalment: true,
  bankPosition: 'table',
  caSubjectLine: false
}

/** Smallest and largest value of each number, also applied when a design is read */
export const DESIGN_LIMITS = {
  fontSize: [7, 14],
  openingFontSize: [7, 16],
  marginLeft: [10, 40],
  marginRight: [10, 40],
  titleWidth: [25, 70],
  sectionGap: [0, 30],
  adviceSectionGap: [0, 40],
  paragraphGap: [0, 20],
  listGap: [0, 20],
  signatureSpace: [0, 40]
} as const

const CHOICES: Partial<Record<keyof PolicyDesign, readonly string[]>> = {
  ink: ['black', 'grey'],
  footerStyle: ['centred', 'left'],
  vesselStyle: ['sentence', 'list'],
  usdSign: ['US$', 'USD'],
  numbering: ['brackets', 'plain'],
  bankPosition: ['bottom', 'table']
}

/** A saved design over the office one: what is missing or not valid keeps the office value */
export function resolvePolicyDesign(saved: unknown): PolicyDesign {
  const out: Record<string, unknown> = { ...OFFICE_DESIGN }
  if (saved && typeof saved === 'object') {
    for (const key of Object.keys(OFFICE_DESIGN) as (keyof PolicyDesign)[]) {
      const v = (saved as Record<string, unknown>)[key]
      if (typeof v !== typeof OFFICE_DESIGN[key]) continue
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) continue
        const [min, max] = DESIGN_LIMITS[key as keyof typeof DESIGN_LIMITS]
        out[key] = Math.min(max, Math.max(min, v))
      } else if (!CHOICES[key] || CHOICES[key]!.includes(v as string)) out[key] = v
    }
  }
  return out as unknown as PolicyDesign
}

// ── Premium wording of the policy and the advices (Policy Settings > Premium Intro) ──

export const POLICY_INTRO_DEFAULTS = {
  premiumIntroText:
    'Premium of {currency} {amount} shall be payable in {instalments} Instalments on the following dates, at {time} {timezone}, time being of the essence, as per attached Debit Advice.',
  premiumIntroSingleText:
    'Premium of {currency} {amount} shall be payable on {date}, at {time} {timezone}, time being of the essence, as per attached Debit Advice.',
  debitAdviceIntroText:
    'Premium shall be payable in {instalments} Instalments on the following dates, at {time} {timezone}, time being of the essence:',
  debitAdviceIntroSingleText:
    'Premium shall be payable on {date}, at {time} {timezone}, time being of the essence.',
  creditAdviceCommissionText:
    'Commission shall be payable in {instalments} Instalments on the following dates:',
  creditAdviceCommissionSingleText: 'Commission shall be payable on {date}.'
}
export type PolicyIntroKey = keyof typeof POLICY_INTRO_DEFAULTS

// The defaults before the office format: the settings page saved them with any other change, so
// a saved copy of one is not somebody's own wording
const OLD_INTRO_DEFAULTS = new Set([
  'Premium {currency} {amount} shall be payable in {instalments} Instalments on the following dates, at {time} {timezone}, time being of the essence:',
  'Premium of {currency} {amount} shall be payable on {date} as per attached debit advice, at {time} {timezone}, time being of the essence.',
  'Commission payable in {instalments} instalments:',
  'Commission payable on {date}.'
])

export function policyIntro(
  settings: Record<string, unknown> | null | undefined,
  key: PolicyIntroKey
): string {
  const saved = settings?.[key]
  return typeof saved === 'string' && saved.trim() && !OLD_INTRO_DEFAULTS.has(saved.trim())
    ? saved
    : POLICY_INTRO_DEFAULTS[key]
}
