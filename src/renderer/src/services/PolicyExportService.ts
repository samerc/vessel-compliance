import { vesselNumber } from '../../../shared/vesselNumbers'
import { tcTypeTitle } from '../../../shared/signedScan'
import { saveFile, savePolicyFile } from '../utils/saveFile'
import {
  Document,
  TabStopType,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  PageBreak,
  VerticalAlign,
  PageOrientation,
  TableLayoutType,
  LevelFormat,
  Footer,
  PageNumber,
  ImageRun,
  Header,
  type ITableCellBorders,
  type INumberingOptions,
  type ISectionPropertiesOptions,
  type ISectionOptions
} from 'docx'
import {
  Quotation,
  Vessel,
  QuotationAssured,
  QuotationSubLimit,
  QuotationDeductible,
  QuotationTextDeductible,
  QuotationExcludedCountry,
  PIClause,
  PIWarranty,
  PIExclusion,
  PIAdditionalClause,
  PISectionTexts,
  PISanctionsVersion,
  QuotationVessel,
  QuotationCustomWarranty,
  QuotationCustomExclusion,
  QuotationSubjectivity,
  HullClause,
  HullClauseCondition,
  HullAdditionalCondition,
  QuotationAgreedValueItem,
  QuotationHullCondition,
  QuotationHullAdditionalCondition,
  QuotationHullAlternative,
  QuotationPIAlternative,
  WarCondition,
  QuotationWarCondition,
  WarSettings,
  QuotationAssuredGroup,
  QuotationAgreedValueOption,
  QuotationDiscount,
  PolicyDocument,
  PolicyDocInstalment,
  PolicyDocAddress,
  PolicyBlueCard,
  PolicyEndorsement,
  EndorsementSection,
  EndorsementInstalment
} from '../../../shared/types'
import { computePayablePremium, ivPayablePremium, vesselTechnical } from '../../../shared/premium'
import { careOfName } from '../../../shared/careOf'
import { resolvePolicySurveyWarranty, DEFAULT_UPCC_TITLE } from '../utils/surveyWarrantyText'
import { warSectionTexts } from '../utils/warTexts'
import JSZip from 'jszip'
import {
  DEFAULT_SECTION_TEXTS,
  getDefaultPolicySectionOrder,
  getDefaultSectionOrder,
  addMissingSections
} from '../components/quotationSettingsConstants'
import { parseHtmlToParagraphs, htmlToPlainText } from '../utils/htmlToDocx'
import { integerToWords, numberToWords } from '../utils/numberToWords'
import { stripHtml } from '../utils/htmlToPdfText'
import { getReportSettings } from './ReportSettingsService'
import { ok, isIpcError } from '../utils/ipc'
import { isPiLike, textsForType } from '../../../shared/quotationTypes'
import { fillTextDeductibles } from '../../../shared/deductibleValues'
import { BC_DEFAULTS } from './policyExportDefaults'
import {
  FIRST_DESIGN,
  OFFICE_DESIGN,
  policyIntro,
  resolvePolicyDesign,
  type PolicyDesign
} from '../../../shared/policyDesign'
import { policyCoverId } from '../../../shared/policyCover'
import { localTodayISO } from '../../../shared/renewal'
import {
  addressLines,
  closingText,
  DEFAULT_COVER_TITLES,
  endorsementBody,
  escapeHtml,
  headingAfter,
  type EndorsedCompany,
  type EndorsementBlock,
  type EndorsementPage
} from '../../../shared/endorsementPage'
// formatDate not needed — blue cards use bcFormatDate, policies use polFormatDateUS

// ==================== Blue Card Types ====================

type BlueCardType = 'BBC' | 'WRC' | 'MLC4.2' | 'MLC2.5.2'

// ==================== Input Types ====================

export interface BlueCardData {
  policyNumber: string
  vesselName: string
  imoNumber: string
  /** Printed under its own label when the vessel has no IMO number */
  registryNumber?: string | null
  flagState: string
  grossTonnage: number | string
  inceptionDate: string
  inceptionTime: string
  expiryDate: string
  expiryTime: string
  timezone: string
  callSign?: string
  portOfRegistry?: string
  ownerName?: string
  ownerAddress?: string
  /** Further assureds printed under the owner */
  additionalOwners?: { name: string; address?: string | null }[]
  flagAuthorityName?: string
  flagAuthorityAddress?: string
  companyName: string
  companyAddress?: string
  companyWebsite?: string
  contactEmail?: string
  contactPhone?: string
  closingCity?: string
  cancelReplaceText?: string
}

// ==================== Blue Card Helpers ====================

const BC_FONT = 'Arial'
let BC_SIZE = 20 // 10pt default, configurable via same setting as policy

// ---- Blue Card Default Texts (policyExportDefaults.ts) ----

export { BC_DEFAULTS }

type BcSettingsMap = Record<keyof typeof BC_DEFAULTS, string>

// Exports freeze their content on the first export: a read that failed must stop the export,
// never fall back to an empty value that would then be frozen into the document
const EXPORT_LOAD_FAILED =
  'Some policy data could not be loaded (network or database), so nothing was exported. Try again.'

/** A setting for an export: null when unset, throws when the read failed */
async function exportSetting(key: string): Promise<string | null> {
  const val: unknown = await window.api.getSetting(key)
  if (val != null && typeof val !== 'string') throw new Error(EXPORT_LOAD_FAILED)
  return (val as string | null) || null
}

/** Promise.all for export loads: throws when any read came back as an IPC error value */
async function allLoaded<T extends readonly unknown[]>(
  reads: readonly [...T]
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const results = await Promise.all(reads)
  if (results.some((r) => isIpcError(r))) throw new Error(EXPORT_LOAD_FAILED)
  return results as { -readonly [K in keyof T]: Awaited<T[K]> }
}

async function loadBcSettings(): Promise<BcSettingsMap> {
  const result = { ...BC_DEFAULTS } as unknown as BcSettingsMap
  const keys = Object.keys(BC_DEFAULTS) as (keyof typeof BC_DEFAULTS)[]
  await Promise.all(
    keys.map(async (key) => {
      const val = await exportSetting(key)
      if (val) result[key] = val
    })
  )
  return result
}

// ---- Blue Card DOCX primitives ----

function bcNoBorders(): ITableCellBorders {
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  return { top: none, bottom: none, left: none, right: none }
}

function bcText(text: string, opts?: { bold?: boolean; size?: number; caps?: boolean }): TextRun {
  return new TextRun({
    text: opts?.caps ? text.toUpperCase() : text,
    font: BC_FONT,
    size: opts?.size ?? BC_SIZE,
    bold: opts?.bold ?? false
  })
}

function bcParagraph(
  text: string,
  opts?: {
    bold?: boolean
    size?: number
    caps?: boolean
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType]
    spacingBefore?: number
    spacingAfter?: number
    indent?: number
  }
): Paragraph {
  return new Paragraph({
    alignment: opts?.alignment ?? AlignmentType.LEFT,
    spacing: { before: opts?.spacingBefore ?? 0, after: opts?.spacingAfter ?? 60 },
    indent: opts?.indent ? { left: opts.indent } : undefined,
    children: [bcText(text, { bold: opts?.bold, size: opts?.size, caps: opts?.caps })]
  })
}

function bcSpacer(twips: number = 200): Paragraph {
  return new Paragraph({ spacing: { before: twips }, children: [] })
}

const BC_LABEL_W = 3800
const BC_SEP_W = 300
const BC_VALUE_W = 5900

// Zero the default cell inset so table cell text aligns flush-left with the
// surrounding paragraphs (Word's default ~108twip left cell margin nudges tables right).
const BC_TABLE_MARGINS = { marginUnitType: WidthType.DXA, top: 0, bottom: 0, left: 0, right: 0 }

/** Borderless key : value row for vessel detail tables — 3 columns */
function bcDetailRow(label: string, value: string): TableRow {
  return new TableRow({
    children: [
      new TableCell({
        width: { size: BC_LABEL_W, type: WidthType.DXA },
        borders: bcNoBorders(),
        children: [
          new Paragraph({
            spacing: { before: 100, after: 100 },
            children: [bcText(label, { caps: true })]
          })
        ]
      }),
      new TableCell({
        width: { size: BC_SEP_W, type: WidthType.DXA },
        borders: bcNoBorders(),
        children: [new Paragraph({ spacing: { before: 100, after: 100 }, children: [bcText(':')] })]
      }),
      new TableCell({
        width: { size: BC_VALUE_W, type: WidthType.DXA },
        borders: bcNoBorders(),
        children: [
          new Paragraph({
            spacing: { before: 100, after: 100 },
            children: [bcText(value, { bold: true })]
          })
        ]
      })
    ]
  })
}

/** Multi-line address block */
function bcAddressBlock(
  lines: string[],
  spacingAfter: number = 120,
  bold: boolean = false
): Paragraph[] {
  return lines.filter(Boolean).map(
    (line, i) =>
      new Paragraph({
        spacing: { after: i === lines.length - 1 ? spacingAfter : 20 },
        children: [bcText(line, { bold })]
      })
  )
}

/** Further assureds of a blue card, each printed like the owner: name, then its address (bold) */
function bcAdditionalOwners(
  data: BlueCardData,
  nameSpacingAfter: number,
  blockSpacingAfter: number
): Paragraph[] {
  const out: Paragraph[] = []
  for (const o of data.additionalOwners || []) {
    if (!o.name?.trim()) continue
    const lines = (o.address || '')
      .split('\n')
      .map((l) => l.trim().toUpperCase())
      .filter(Boolean)
    out.push(
      bcParagraph(o.name.trim().toUpperCase(), {
        bold: true,
        spacingAfter: lines.length ? nameSpacingAfter : blockSpacingAfter
      })
    )
    if (lines.length) out.push(...bcAddressBlock(lines, blockSpacingAfter, true))
  }
  return out
}

/** Format date in long US style for blue cards: "November 10, 2023" */
function bcFormatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ]
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

// bcTitleBlock removed — title rendering inlined with per-line size control

// ==================== BBC / WRC Page Builder ====================

function buildBbcWrcPage(
  data: BlueCardData,
  cardType: 'BBC' | 'WRC',
  isLastPage: boolean,
  settings: BcSettingsMap
): Paragraph[] {
  const ref = `${data.policyNumber}/${cardType}`
  const inceptionFmt = bcFormatDate(data.inceptionDate)
  const expiryFmt = bcFormatDate(data.expiryDate)
  const gtNum =
    typeof data.grossTonnage === 'number'
      ? data.grossTonnage
      : parseFloat(String(data.grossTonnage))
  const gt = !isNaN(gtNum)
    ? gtNum.toLocaleString('en-US', { maximumFractionDigits: gtNum % 1 === 0 ? 0 : 2 })
    : String(data.grossTonnage || '')
  const portOfRegistry = data.portOfRegistry || ''
  const today = bcFormatDate(new Date().toISOString())
  const city = data.closingCity || 'Beirut'

  const titleKey = cardType === 'BBC' ? 'bc_text_BBC_title' : 'bc_text_WRC_title'
  const certifyKey = cardType === 'BBC' ? 'bc_text_BBC_certify' : 'bc_text_WRC_certify'
  const cancelKey = cardType === 'BBC' ? 'bc_text_BBC_cancel' : 'bc_text_WRC_cancel'

  const children: Paragraph[] = []

  // 1+2. NOT TRANSFERABLE (left) + REF (right) on same line
  children.push(
    new Paragraph({
      spacing: { after: 300 },
      children: [
        bcText('NOT TRANSFERABLE', { bold: true }),
        new TextRun({ text: '\t', font: BC_FONT, size: BC_SIZE }),
        bcText(`REF: ${ref}`, { bold: true })
      ],
      tabStops: [{ type: 'right' as const, position: 9600 }]
    })
  )

  // 3. To: flag authority
  children.push(bcParagraph('To:', { bold: true, spacingAfter: 40 }))
  if (data.flagAuthorityName) {
    children.push(
      ...bcAddressBlock(
        [data.flagAuthorityName, ...(data.flagAuthorityAddress || '').split('\n')],
        300
      )
    )
  } else {
    children.push(bcSpacer(200))
  }

  // 4. Title lines — bold, centered, CERTIFICATE OF INSURANCE bigger
  const titleLines = settings[titleKey].split('\n').filter(Boolean)
  titleLines.forEach((line, i) => {
    const isCertLine = line.trim().toUpperCase().startsWith('CERTIFICATE OF INSURANCE')
    children.push(
      bcParagraph(line.trim(), {
        bold: true,
        alignment: AlignmentType.CENTER,
        size: isCertLine ? 32 : BC_SIZE,
        spacingBefore: i > 0 ? 120 : 0,
        spacingAfter: i === titleLines.length - 1 ? 300 : 80
      })
    )
  })

  // 5. Vessel details table (3 col fixed: label | : | value bold)
  const vesselRows = [bcDetailRow('NAME OF SHIP', data.vesselName)]
  if (cardType === 'WRC') {
    vesselRows.push(bcDetailRow('GROSS TONNAGE', gt))
  }
  vesselRows.push(
    bcDetailRow('DISTINCTIVE NUMBER OR LETTERS', data.callSign || ''),
    bcDetailRow(
      'PORT OF REGISTRY',
      portOfRegistry
        ? `${portOfRegistry.toUpperCase()}${data.flagState ? ' / ' + data.flagState.toUpperCase() : ''}`
        : data.flagState?.toUpperCase() || ''
    ),
    bcDetailRow(
      vesselNumber(data.imoNumber, data.registryNumber, 'IMO NUMBER', 'REGISTRY NUMBER').label,
      vesselNumber(data.imoNumber, data.registryNumber).value
    )
  )

  children.push(
    new Table({
      width: { size: 10000, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      margins: BC_TABLE_MARGINS,
      columnWidths: [BC_LABEL_W, BC_SEP_W, BC_VALUE_W],
      rows: vesselRows
    }) as unknown as Paragraph
  )

  children.push(bcSpacer(240))

  // 6. Owner block
  // 6+7. Owner block — no border
  children.push(
    bcParagraph(
      'NAME AND FULL ADDRESS OF THE PRINCIPAL PLACE OF BUSINESS OF THE REGISTERED OWNER:',
      { bold: false, spacingAfter: 80 }
    )
  )
  if (data.ownerName) {
    children.push(bcParagraph(data.ownerName.toUpperCase(), { bold: true, spacingAfter: 20 }))
  }
  if (data.ownerAddress) {
    const addrLines = data.ownerAddress.split('\n').filter((l) => l.trim())
    for (let i = 0; i < addrLines.length; i++) {
      children.push(
        bcParagraph(addrLines[i].trim().toUpperCase(), {
          bold: true,
          spacingAfter: i === addrLines.length - 1 ? 240 : 0
        })
      )
    }
  } else {
    children.push(bcSpacer(240))
  }
  children.push(...bcAdditionalOwners(data, 0, 240))

  // 7. Certification paragraph — justified (from settings)
  children.push(
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 240 },
      children: [bcText(settings[certifyKey])]
    })
  )

  // 8. Period of Insurance — one block: the label sits on the From line, then
  // From:/To: (plain) | date (bold) | time + timezone (bold), rows tight together
  const pHeadW = 2500
  const pLabelW = 800
  const pDateW = 3000
  const pTimeTzW = 10000 - pHeadW - pLabelW - pDateW

  const bcPeriodCell = (text: string, w: number, bold: boolean): TableCell =>
    new TableCell({
      width: { size: w, type: WidthType.DXA },
      borders: bcNoBorders(),
      children: [
        new Paragraph({ spacing: { before: 0, after: 0 }, children: [bcText(text, { bold })] })
      ]
    })
  const bcPeriodRow = (
    head: string,
    label: string,
    date: string,
    time: string | null | undefined
  ): TableRow =>
    new TableRow({
      children: [
        bcPeriodCell(head, pHeadW, false),
        bcPeriodCell(label, pLabelW, false),
        bcPeriodCell(date, pDateW, true),
        bcPeriodCell(`${polFormatTime(time)} ${data.timezone || ''}`.trim(), pTimeTzW, true)
      ]
    })

  children.push(
    new Table({
      width: { size: 10000, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      margins: BC_TABLE_MARGINS,
      columnWidths: [pHeadW, pLabelW, pDateW, pTimeTzW],
      rows: [
        bcPeriodRow('Period of the Insurance:', 'From:', inceptionFmt, data.inceptionTime),
        bcPeriodRow('', 'To:', expiryFmt, data.expiryTime)
      ]
    }) as unknown as Paragraph
  )

  children.push(bcSpacer(200))

  // 9. Cancellation paragraph — justified (from settings)
  children.push(
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 300 },
      children: [bcText(settings[cancelKey])]
    })
  )

  // 10. Place & date
  children.push(
    new Paragraph({
      spacing: { after: 0 },
      children: [bcText('PLACE & DATE: '), bcText(`${city}${city ? ', ' : ''}${today}`)]
    })
  )

  // 11. Cancel and replace text (if applicable)
  if (data.cancelReplaceText) {
    children.push(bcSpacer(200))
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 0 },
        children: [bcText(data.cancelReplaceText, { bold: true })]
      })
    )
  }

  // Page break unless last page
  if (!isLastPage) {
    children.push(new Paragraph({ children: [new PageBreak()] }))
  }

  return children
}

// ==================== MLC Page Builder ====================

function buildMlcPage(
  data: BlueCardData,
  cardType: 'MLC4.2' | 'MLC2.5.2',
  isLastPage: boolean,
  settings: BcSettingsMap
): Paragraph[] {
  const is42 = cardType === 'MLC4.2'
  const ref = `${data.policyNumber}/${is42 ? 'MLC REG 4.2' : 'MLC REG 2.5.2'}`
  const inceptionFmt = bcFormatDate(data.inceptionDate)
  const expiryFmt = bcFormatDate(data.expiryDate)
  const portOfRegistry = data.portOfRegistry || ''
  const today = bcFormatDate(new Date().toISOString())
  const city = data.closingCity || 'Beirut'

  const titleKey = is42 ? 'bc_text_MLC42_title' : 'bc_text_MLC252_title'
  const certifyKey = is42 ? 'bc_text_MLC42_certify' : 'bc_text_MLC252_certify'
  const cancelKey = is42 ? 'bc_text_MLC42_cancel' : 'bc_text_MLC252_cancel'

  // MLC contact info from settings, with data overrides
  const mlcEmail = data.contactEmail || settings.bc_mlc_email
  const mlcPhone = data.contactPhone || settings.bc_mlc_phone
  const mlcWebsite = data.companyWebsite || settings.bc_mlc_website
  const mlcCompanyAddress = data.companyAddress || settings.bc_mlc_company_address

  const children: Paragraph[] = []

  // 1. REF line — bold, right-aligned
  children.push(
    bcParagraph(`REF: ${ref}`, { bold: true, alignment: AlignmentType.RIGHT, spacingAfter: 300 })
  )

  // 2. Full title — bold, centered (from settings)
  children.push(
    bcParagraph(settings[titleKey], {
      bold: true,
      alignment: AlignmentType.CENTER,
      spacingAfter: 300
    })
  )

  // 3. Vessel details table — same design as BBC/WRC (reuse bcDetailRow)
  const vesselRows = [
    bcDetailRow('NAME OF SHIP', data.vesselName),
    bcDetailRow(
      vesselNumber(data.imoNumber, data.registryNumber, 'IMO NUMBER', 'REGISTRY NUMBER').label,
      vesselNumber(data.imoNumber, data.registryNumber).value
    ),
    bcDetailRow('DISTINCTIVE NUMBER OR LETTERS', data.callSign || ''),
    bcDetailRow(
      'PORT OF REGISTRY',
      portOfRegistry
        ? `${portOfRegistry.toUpperCase()}${data.flagState ? ' / ' + data.flagState.toUpperCase() : ''}`
        : data.flagState?.toUpperCase() || ''
    ),
    bcDetailRow(
      'PERIOD OF INSURANCE',
      `FROM ${inceptionFmt.toUpperCase()} TO ${expiryFmt.toUpperCase()}`
    )
  ]

  children.push(
    new Table({
      width: { size: 10000, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      margins: BC_TABLE_MARGINS,
      columnWidths: [BC_LABEL_W, BC_SEP_W, BC_VALUE_W],
      rows: vesselRows
    }) as unknown as Paragraph
  )

  children.push(bcSpacer(200))

  // 5. Shipowner block — label NOT bold, entity bold + uppercase
  children.push(
    bcParagraph('NAME OF THE SHIPOWNER ON WHOSE BEHALF FINANCIAL SECURITY HAS BEEN PROVIDED:', {
      bold: false,
      spacingAfter: 80
    })
  )
  if (data.ownerName) {
    children.push(bcParagraph(data.ownerName.toUpperCase(), { bold: true, spacingAfter: 40 }))
  }
  if (data.ownerAddress) {
    children.push(
      ...bcAddressBlock(
        data.ownerAddress.split('\n').map((l) => l.toUpperCase()),
        240,
        true
      )
    )
  } else {
    children.push(bcSpacer(200))
  }
  children.push(...bcAdditionalOwners(data, 40, 240))

  // 6. Provider block — label NOT bold, entity from settings
  children.push(
    bcParagraph(
      'NAME, FULL ADDRESS AND WEBSITE OF THE PROVIDER OF INSURANCE OR OTHER FINANCIAL SECURITY:',
      { bold: false, spacingAfter: 80 }
    )
  )
  // The MLC company-address setting usually already leads with the provider name (which may
  // differ from data.companyName only by punctuation/hyphenation), so avoid printing it twice.
  const providerAddrLines = (mlcCompanyAddress || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const normProvider = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const includeCompanyName =
    !!data.companyName &&
    (providerAddrLines.length === 0 ||
      normProvider(providerAddrLines[0]) !== normProvider(data.companyName))
  const providerLines = [
    ...(includeCompanyName ? [data.companyName] : []),
    ...providerAddrLines,
    mlcWebsite
  ].filter(Boolean)
  for (let i = 0; i < providerLines.length; i++) {
    children.push(
      new Paragraph({
        spacing: { after: i === providerLines.length - 1 ? 240 : 0 },
        children: [bcText(providerLines[i], { bold: true })]
      })
    )
  }

  // 7. Contact details — label NOT bold, values bold
  children.push(
    bcParagraph(
      'CONTACT DETAILS OF THE PERSONS OR ENTITY RESPONSIBLE FOR HANDLING SEAFARERS\u2019 REQUEST FOR RELIEF:',
      { bold: false, spacingAfter: 80 }
    )
  )
  const contactRows: TableRow[] = []
  const cLabelW = 800
  const cValueW = 9200
  const cRow = (label: string, value: string): TableRow =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: cLabelW, type: WidthType.DXA },
          borders: bcNoBorders(),
          children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [bcText(label)] })]
        }),
        new TableCell({
          width: { size: cValueW, type: WidthType.DXA },
          borders: bcNoBorders(),
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [bcText(value, { bold: true })]
            })
          ]
        })
      ]
    })
  if (mlcEmail) contactRows.push(cRow('Email', mlcEmail))
  if (mlcPhone) {
    const phoneLines = mlcPhone.split('\n').filter(Boolean)
    phoneLines.forEach((line, i) => contactRows.push(cRow(i === 0 ? 'Tel' : '', line.trim())))
  }
  if (contactRows.length > 0) {
    children.push(
      new Table({
        width: { size: 10000, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        margins: BC_TABLE_MARGINS,
        columnWidths: [cLabelW, cValueW],
        rows: contactRows
      }) as unknown as Paragraph
    )
    children.push(bcSpacer(200))
  } else {
    children.push(bcSpacer(100))
  }

  // 8. Certification paragraph — justified (from settings)
  children.push(
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 200 },
      children: [bcText(settings[certifyKey])]
    })
  )

  // 9. Cancellation paragraph — justified (from settings)
  children.push(
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 300 },
      children: [bcText(settings[cancelKey])]
    })
  )

  // 10. Place & date — NOT bold
  children.push(
    new Paragraph({
      spacing: { after: 0 },
      children: [bcText('PLACE & DATE: '), bcText(`${city}${city ? ', ' : ''}${today}`)]
    })
  )

  // 11. Cancel and replace text (if applicable)
  if (data.cancelReplaceText) {
    children.push(bcSpacer(200))
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 0 },
        children: [bcText(data.cancelReplaceText, { bold: true })]
      })
    )
  }

  // Page break unless last page
  if (!isLastPage) {
    children.push(new Paragraph({ children: [new PageBreak()] }))
  }

  return children
}

// ==================== Blue Card Page Router ====================

async function buildBlueCardPage(
  data: BlueCardData,
  cardType: BlueCardType,
  isLastPage: boolean,
  settings: BcSettingsMap
): Promise<Paragraph[]> {
  if (cardType === 'BBC' || cardType === 'WRC') {
    return buildBbcWrcPage(data, cardType, isLastPage, settings)
  }
  return buildMlcPage(data, cardType, isLastPage, settings)
}

// ==================== Stored files of signed policies ====================

// A SIGNED policy's documents are stored byte for byte on their first export after signing
// (policy_export_files). Re-exporting returns the stored file, so a later change to this export
// code never changes a signed document. The store is cleared whenever the frozen content is reset
// (policy or blue-card edit, signing); a revision is a new policy. Unsigned policies are never stored.
const POL_MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf'
}

// A preview of the document design: built like the export, but nothing is read from or written
// to the policy's own files
let polPreviewing = false

async function polStoredFile(
  policyId: string,
  docKey: string
): Promise<{ blob: Blob; fileName: string } | null> {
  if (polPreviewing) return null
  try {
    const f = await window.api.policyGetExportFile(policyId, docKey)
    if (f && f.data && f.data.byteLength > 0) {
      const ext = (f.fileName.split('.').pop() || '').toLowerCase()
      return {
        blob: new Blob([new Uint8Array(f.data)], {
          type: POL_MIME[ext] || 'application/octet-stream'
        }),
        fileName: f.fileName
      }
    }
  } catch (e) {
    console.warn('[PolicyExport] stored file read failed; building fresh', e)
  }
  return null
}

async function polStoreFile(
  policyId: string,
  docKey: string,
  built: { blob: Blob; fileName: string }
): Promise<void> {
  if (polPreviewing) return
  try {
    await window.api.policySaveExportFile(
      policyId,
      docKey,
      built.fileName,
      new Uint8Array(await built.blob.arrayBuffer())
    )
  } catch (e) {
    console.warn('[PolicyExport] storing the signed file failed', e)
  }
}

/** Stored file when there is one, otherwise build it (and store it if the policy is signed). */
async function polFrozenFile(
  policyId: string,
  docKey: string,
  build: () => Promise<{ blob: Blob; fileName: string }>
): Promise<{ blob: Blob; fileName: string }> {
  const stored = await polStoredFile(policyId, docKey)
  if (stored) return stored
  const built = await build()
  await polStoreFile(policyId, docKey, built)
  return built
}

async function buildBlueCardBlob(
  data: BlueCardData,
  cardType: BlueCardType,
  policyId?: string
): Promise<{ blob: Blob; fileName: string }> {
  if (!policyId) return buildBlueCardBlobFresh(data, cardType)
  return polFrozenFile(policyId, `bc:${cardType}:${data.policyNumber}`, () =>
    buildBlueCardBlobFresh(data, cardType, policyId)
  )
}

async function buildDebitAdviceBlob(policyId: string): Promise<{ blob: Blob; fileName: string }> {
  return polFrozenFile(policyId, 'da', () => buildDebitAdviceBlobFresh(policyId))
}

async function buildCreditAdviceBlob(policyId: string): Promise<{ blob: Blob; fileName: string }> {
  return polFrozenFile(policyId, 'ca', () => buildCreditAdviceBlobFresh(policyId))
}

// ==================== Public Export Functions ====================

/**
 * Export a single blue card as a DOCX document.
 */
export async function exportBlueCardDocx(
  data: BlueCardData,
  cardType: BlueCardType,
  policyId?: string
): Promise<void> {
  const { blob, fileName } = await polInTurn(() => buildBlueCardBlob(data, cardType, policyId))
  await polDownloadBlob(blob, fileName, policyId)
}

async function buildBlueCardBlobFresh(
  data: BlueCardData,
  cardType: BlueCardType,
  policyId?: string
): Promise<{ blob: Blob; fileName: string }> {
  await loadBlueCardFontSize()
  // When a policyId is given, freeze the policy on first export and pull the blue-card
  // texts / letterhead / footer from its frozen snapshot so re-exports never change.
  let settings: BcSettingsMap
  let headerHtml = ''
  let headerSpacing: number | undefined
  let footerSettings: PolicyExportSettings | null = null
  if (policyId) {
    const exp = await loadFrozenExportData(policyId)
    const f = exp.frozen
    settings = { ...BC_DEFAULTS, ...(f?.bcSettings || {}) } as unknown as BcSettingsMap
    headerHtml = f?.docHeader || ''
    headerSpacing = f?.docHeaderSpacing
    footerSettings = f?.exportSettings || null
    polApplyDesign(exp)
  } else {
    settings = await loadBcSettings()
    try {
      const st = await window.api.piGetSectionTexts()
      headerHtml = st?.docHeader || ''
      headerSpacing = st?.docHeaderSpacing || undefined
    } catch {
      /* no header */
    }
    try {
      const raw = await window.api.getSetting('policyExportSettings')
      footerSettings = raw ? JSON.parse(raw) : null
    } catch {
      /* no footer */
    }
  }
  const children = await buildBlueCardPage(data, cardType, true, settings)

  // Build header + footer matching policy style
  const headerParas: Paragraph[] = []
  if (headerHtml) {
    headerParas.push(
      ...parseHtmlToParagraphs(headerHtml, {
        size: 18,
        font: 'Times New Roman',
        color: '666666',
        lineSpacing: headerSpacing,
        spacingAfter: 0
      })
    )
  }
  // No policy/vessel line in header — shown in body REF line instead

  // Footer text (no page number for blue cards)
  const footerParas: Paragraph[] = []
  if (footerSettings?.footerText) {
    const plainFt = footerSettings.footerText
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
    for (const line of plainFt.split('\n')) {
      if (line.trim()) {
        footerParas.push(
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: 0 },
            children: [new TextRun({ text: line.trim(), size: 18, font: BC_FONT, color: '999999' })]
          })
        )
      }
    }
  }

  const document = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1200,
              bottom: 1000,
              left: 900,
              right: 900
            }
          }
        },
        // A draft needs a header to carry its watermark
        headers:
          headerParas.length > 0 || polIsDraftNumber(data.policyNumber)
            ? {
                default: new Header({
                  children: headerParas.length > 0 ? headerParas : [polEmptyP()]
                })
              }
            : undefined,
        footers:
          footerParas.length > 0 ? { default: new Footer({ children: footerParas }) } : undefined,
        children
      }
    ]
  })

  const blob = await polPack(document, polIsDraftNumber(data.policyNumber))
  const bcVName = data.vesselName ? ` - ${data.vesselName}` : ''
  return { blob, fileName: `${data.policyNumber}${bcVName} - ${cardType}.docx` }
}

/**
 * Export multiple blue cards as a single DOCX document with page breaks.
 */
export async function exportBlueCardsDocx(
  data: BlueCardData,
  cardTypes: BlueCardType[],
  policyId?: string
): Promise<void> {
  if (cardTypes.length === 0) return
  await loadBlueCardFontSize()

  // Export each card as a separate file
  for (const cardType of cardTypes) {
    await exportBlueCardDocx(data, cardType, policyId)
  }
}

// ==================== Policy Document / Debit Advice / Credit Advice ====================

// Page geometry (A4)
const POL_PAGE_W_DXA = 11906
const POL_PAGE_H_DXA = 16838
const POL_MARGIN_TOP = 900
const POL_MARGIN_BOT = 850
const POL_HEADER_DXA = 450
const POL_FOOTER_DXA = 450
// The rest of the geometry follows the document design: set together by polApplyDesign
let POL_MARGIN_L = 0
let POL_MARGIN_R = 0
let POL_CONTENT_W = 0
let POL_TITLE_W = 0
let POL_BODY_W = 0
// makeRow body cell has left/right margins of 80 twips. Nested tables ignore the
// parent cell's left margin and hug the cell border, so they render ~80 twips left
// of the paragraph-based sections. Indent nested tables by this margin and base
// their width on the inner content area so they align with paragraph content.
let POL_BODY_CELL_MARGIN = 0
let POL_BODY_INNER_W = 0
// Zero the nested-table cell inset (Word/LibreOffice default ~108twip) so nested-table
// cell text aligns flush-left with the paragraph sections in the same body cell.
// Verified via docx→LibreOffice render (inner-width alone left a ~108twip residual).
const POL_TABLE_MARGINS = { marginUnitType: WidthType.DXA, top: 0, bottom: 0, left: 0, right: 0 }

// ---- Policy data interfaces ----

// Policy records come from the shared IPC types. A frozen snapshot may hold rows captured by
// older versions, so the legacy optional fields they could carry stay readable.
type PolicyDocRecord = PolicyDocument
type PolicyInstalment = PolicyDocInstalment & { amount?: number }
type PolicyAddress = PolicyDocAddress & { address?: string; country?: string }

interface BankRecord {
  id: string
  name: string
  details: string
  order: number
}

interface PolicyExportData {
  policy: PolicyDocRecord
  quotation: Quotation
  instalments: PolicyInstalment[]
  addresses: PolicyAddress[]
  blueCards: PolicyBlueCard[]
  vessel: QuotationVessel | null
  vesselInfo: PolVesselInfo
  bank: BankRecord | null
  quotationVessels: QuotationVessel[]
  allVessels: Vessel[]
  flagStates: { id: string; name: string }[]
  assureds: QuotationAssured[]
  subLimits: QuotationSubLimit[]
  selectedClauseIds: string[]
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
  excludedCountries: QuotationExcludedCountry[]
  subjectivities: QuotationSubjectivity[]
  subjectivityDays: number
  subjectivitiesNil: boolean // true when the converter explicitly kept none → render "NIL"
  sectionTexts: PISectionTexts
  sanctionsVersions: PISanctionsVersion[]
  clauseOverrides: Record<string, string>
  piAlternatives: QuotationPIAlternative[]
  hullAgreedValueItems: QuotationAgreedValueItem[]
  hullClauses: HullClause[]
  hullConditions: QuotationHullCondition[]
  allHullConditions: HullClauseCondition[]
  hullAdditionalConditions: QuotationHullAdditionalCondition[]
  allHullAdditionalConditions: HullAdditionalCondition[]
  hullAlternatives: QuotationHullAlternative[]
  hullCustomConditions: { id: string; text: string; title?: string; order: number }[]
  warConditions: QuotationWarCondition[]
  allWarConditions: WarCondition[]
  warSettings: WarSettings | null
  surveyWarranties: {
    id: string
    text: string
    order: number
    vesselScope?: string[] | null
    alternativeId?: string | null
  }[]
  tradingIntros: { id: string; text: string; vesselScope: string[] | null; order: number }[]
  companyName: string
  assuredGroups: QuotationAssuredGroup[]
  customSections: { id: string; title: string; text?: string; order: number }[]
  lolOptions: {
    id: string
    label: string | null
    amount: number
    currency: string
    premiumAmount: number | null
    order: number
  }[]
  agreedValueOptions: QuotationAgreedValueOption[]
  /** This policy's vessel is IACS classed ("vessel classed" warranties read "vessel IACS classed") */
  vesselIacs?: boolean
  /** Technical premium of this policy's vessel for its chosen alternative / LOL option
   *  (before NCB/UPCC/discounts); base for the {amount} placeholders */
  technicalPremium?: number | null
  fleets: { id: string; name: string }[]
  vesselClassificationNames: Record<string, string>
  // Extra quotation discounts (beyond NCB/UPCC). Optional: absent on older frozen snapshots.
  discounts?: QuotationDiscount[]
  // Frozen render settings — everything the builders would otherwise read live from
  // getSetting/settings. Captured on first export so re-exports (policy/DA/CA/BC) never
  // pick up later setting changes. A new revision produces a new row with no snapshot,
  // which re-freezes on its first export.
  frozen?: FrozenExportSettings
  // Set on captured snapshots only
  signatureSnapshot?: SignatureSnapshot | null
  snapshotAt?: string
}

interface FrozenExportSettings {
  exportSettings: PolicyExportSettings // parsed policyExportSettings (footer, header titles, intros…)
  bcSettings: Record<string, string> // blue-card title/certify/cancel + MLC contact block
  docHeader: string // company letterhead HTML
  docHeaderSpacing?: number
  fontSize?: number | null
  qrBase?: string | null
  sectionOrderDefault?: string[] | null
  brokerEntity?: { id: string; name: string; email?: string; phone?: string } | null
  brokerAddress?: { addressLine1?: string; city?: string; country?: string } | null
  logoPath?: string | null
  declarationSettings?: DeclarationSettings | null // per-year War declaration config (UMR/Amlin/risk code)
  endorsementClosingText?: string | null
  policyImportantNotice?: string | null // per-type notice (policy_text_{code}_importantNotice)
  policyPremiumIntro?: string | null // per-type premium intro, 2+ instalments
  policyClosingText?: string | null // per-type policy closing section text (policy_text_{code}_closingText)
}

/** Parsed `policyExportSettings` JSON; only the keys read directly are listed */
interface PolicyExportSettings {
  footerText?: string
  premiumPaymentTime?: unknown
  design?: PolicyDesign
  [key: string]: unknown
}

/** Parsed `declaration_settings` JSON, keyed by year */
type DeclarationSettings = Record<
  string,
  { umr?: string; amlinRef?: string; riskCode?: string } | undefined
>

/** Signature image frozen into the export snapshot */
interface SignatureSnapshot {
  imageData: number[]
  signerName: string
}

/** Signature bytes as they may arrive: a plain array or a serialized Buffer / index map */
type SigImageData = number[] | { data?: number[]; [key: string]: unknown }

/** Rows that can be scoped to a P&I alternative and/or vessels */
interface AltScopedRow {
  alternativeId?: string | null
  vesselScope?: unknown
}

interface PolVesselInfo {
  name: string
  /** The type's full name ("Bulk Carrier" for BC) */
  typeName?: string
  imo?: string
  registry?: string | null
  built?: number
  rebuilt?: number | null
  gt?: number
  type?: string
  flag?: string
  classification?: string
  callSign?: string
}

// ---- Data loading ----

/** Load every live render setting the builders would otherwise read via getSetting, so it
 * can be frozen into the snapshot. Reused for fresh loads and to backfill legacy snapshots. */
async function loadFrozenSettings(
  quotation: Quotation,
  sectionTextsRaw?: PISectionTexts | null
): Promise<FrozenExportSettings> {
  // Invalid JSON in a setting keeps its default; a failed read throws (see exportSetting)
  const parseOr = <T>(raw: string | null, fallback: T): T => {
    if (!raw) return fallback
    try {
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  }
  const savedSettings = parseOr<PolicyExportSettings>(
    await exportSetting('policyExportSettings'),
    {}
  )
  const exportSettings = { ...savedSettings, design: resolvePolicyDesign(savedSettings.design) }
  const bcSettings = await loadBcSettings()
  const fontRaw = await exportSetting('policy_font_size')
  const sectionOrderDefault = parseOr<string[] | null>(
    await exportSetting(`policy_section_order_defaults_${quotation.quotationTypeCode}`),
    null
  )
  const qrBase =
    quotation.quotationTypeCode === 'P' ? await exportSetting('qr_verification_url') : null
  const logoPath = await window.api.piGetQuotationLogoPath()
  if (isIpcError(logoPath)) throw new Error(EXPORT_LOAD_FAILED)
  const declarationSettings = parseOr<DeclarationSettings | null>(
    await exportSetting('declaration_settings'),
    null
  )
  const endorsementClosingText = await exportSetting('endorsement_closing_text')
  const policyClosingText = await exportSetting(
    `policy_text_${quotation.quotationTypeCode}_closingText`
  )
  const policyImportantNotice = await exportSetting(
    `policy_text_${quotation.quotationTypeCode}_importantNotice`
  )
  const policyPremiumIntro = await exportSetting(
    `policy_text_${quotation.quotationTypeCode}_premiumIntro`
  )
  let st: PISectionTexts | null | undefined = sectionTextsRaw
  if (!st) st = await window.api.piGetSectionTexts()
  if (isIpcError(st)) throw new Error(EXPORT_LOAD_FAILED)
  let brokerEntity: FrozenExportSettings['brokerEntity'] = null
  let brokerAddress: FrozenExportSettings['brokerAddress'] = null
  if (quotation.customerEntityId && quotation.customerType === 'broker') {
    const [ents, addrs] = await allLoaded([
      window.api.getEntities(),
      window.api.getEntityAddresses(quotation.customerEntityId)
    ])
    const be = (Array.isArray(ents) ? ents : []).find((e) => e.id === quotation.customerEntityId)
    if (be) brokerEntity = { id: be.id, name: be.name, email: be.email, phone: be.phone }
    if (Array.isArray(addrs) && addrs.length > 0)
      brokerAddress = {
        addressLine1: addrs[0].addressLine1,
        city: addrs[0].city,
        country: addrs[0].country
      }
  }
  return {
    exportSettings,
    bcSettings,
    docHeader: st?.docHeader || '',
    docHeaderSpacing: st?.docHeaderSpacing,
    fontSize: fontRaw ? parseInt(fontRaw, 10) : null,
    qrBase,
    sectionOrderDefault,
    brokerEntity,
    brokerAddress,
    logoPath,
    declarationSettings,
    endorsementClosingText,
    policyClosingText,
    policyImportantNotice,
    policyPremiumIntro
  }
}

async function loadPolicyExportData(policyId: string): Promise<PolicyExportData> {
  const policyOrNull = await window.api.policyGetById(policyId)
  if (isIpcError(policyOrNull)) throw new Error(EXPORT_LOAD_FAILED)
  if (!policyOrNull) throw new Error('This policy no longer exists')
  const policy: PolicyDocRecord = policyOrNull

  // A SIGNED policy exports its frozen snapshot; until signing every export uses the latest
  // data (the policy stays editable and follows its quotation), so a snapshot is ignored
  if (policy.exportSnapshot && policy.signedAt) {
    try {
      const snapshot = JSON.parse(policy.exportSnapshot) as PolicyExportData
      // Restore the policy record from snapshot but keep current signedBy/signedAt
      if (snapshot.policy) {
        snapshot.policy.exportSnapshot = policy.exportSnapshot
        snapshot.policy.signedBy = policy.signedBy
        snapshot.policy.signedAt = policy.signedAt
        snapshot.policy.signedMethod = policy.signedMethod
      }
      // Legacy snapshots (captured before the freeze-everything change) have no `frozen`
      // bundle — backfill it from current settings so footer/titles/etc. aren't blank.
      if (!snapshot.frozen && snapshot.quotation) {
        try {
          snapshot.frozen = await loadFrozenSettings(snapshot.quotation)
        } catch {
          /* leave undefined */
        }
      }
      return snapshot
    } catch {
      console.warn('[PolicyExport] Invalid snapshot JSON, falling back to live data')
    }
  }

  // The policy's own cover once it was changed on the policy, else its quotation
  const qid = policyCoverId(policy)
  const quotationOrNull = await window.api.getQuotation(qid)
  if (!quotationOrNull) throw new Error('Quotation not found')
  const quotation: Quotation = quotationOrNull

  // Reads that do not depend on the big batch below start now and run alongside it
  const typeCode = quotation.quotationTypeCode
  const qvRead = window.api.getQuotationVessels(qid)
  // Only the vessels this export prints (the policy's and the quotation's), not every vessel
  const vesselsRead = qvRead.then((qvs) =>
    window.api.getVessels([
      ...new Set(
        [policy.vesselId, ...(Array.isArray(qvs) ? qvs.map((q) => q.vesselId) : [])].filter(
          (x): x is string => !!x
        )
      )
    ])
  )
  const soft = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null)
  const piAltsRead = soft(
    isPiLike(typeCode) ? window.api.piGetQuotationAlternatives(qid) : Promise.resolve([])
  )
  const lolRead = soft(isPiLike(typeCode) ? window.api.lolGetOptions(qid) : Promise.resolve([]))
  const classSocRead = soft(window.api.getClassificationSocieties())
  const discountsRead = soft(window.api.quotationDiscountGetByQuotation(qid))
  const avpRead = soft(
    typeCode === 'H'
      ? window.api.hullGetAltVesselPremiums(qid)
      : isPiLike(typeCode)
        ? window.api.piGetAltVesselPremiums(qid)
        : Promise.resolve([])
  )

  const [
    instalments,
    addresses,
    blueCards,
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
    excludedCountries,
    subjectivities,
    sectionTexts,
    sanctionsVersions,
    clauseOverridesArr,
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
    banks,
    assuredGroupsRaw,
    customSectionsRaw,
    agreedValueOptionsRaw,
    fleetsRaw,
    tradingIntrosRaw,
    assuredRolesRaw
  ] = await allLoaded([
    window.api.policyGetInstalments(policyId),
    window.api.policyGetAddresses(policyId),
    window.api.policyGetBlueCards(policyId),
    qvRead,
    vesselsRead,
    window.api.getQuotationAssureds(qid),
    window.api.getQuotationSubLimits(qid),
    window.api.getQuotationClauses(qid),
    window.api.piGetClauses(),
    window.api.getQuotationAdditionalClauses(qid),
    window.api.piGetAdditionalClauses(),
    window.api.getQuotationWarranties(qid),
    window.api.piGetWarranties(),
    window.api.getQuotationCustomWarranties(qid),
    window.api.getQuotationDeductibles(qid),
    window.api.getQuotationTextDeductibles(qid),
    window.api.getQuotationExclusions(qid),
    window.api.piGetExclusions(),
    window.api.getQuotationCustomExclusions(qid),
    window.api.getQuotationExcludedCountries(qid),
    window.api.getQuotationSubjectivities(qid),
    window.api.piGetSectionTexts(),
    window.api.piGetSanctionsVersions(),
    window.api.getQuotationClauseOverrides(qid),
    window.api.hullGetQuotationAgreedValueItems(qid),
    window.api.hullGetClauses(),
    window.api.hullGetQuotationHullConditions(qid),
    window.api.hullGetClauseConditions(),
    window.api.hullGetQuotationHullAdditionalConditions(qid),
    window.api.hullGetAdditionalConditions(),
    window.api.hullGetQuotationAlternatives(qid),
    window.api.hullGetQuotationCustomConditions(qid),
    window.api.warGetQuotationWarConditions(qid),
    window.api.warGetConditions(),
    window.api.warGetSettings(),
    window.api.getFlagStates(),
    window.api.quotationSurveyWarrantyGetAll(qid),
    window.api.bankGetAll(),
    window.api.getQuotationAssuredGroups(qid),
    window.api.getQuotationCustomSections(qid),
    window.api.hullGetAgreedValueOptions(qid),
    window.api.getFleets(),
    window.api.tradingGetIntros(qid),
    window.api.getAssuredRoles()
  ])

  // Sort assureds by the configured role order (Registered Owners → Managers → …) so the
  // Insured section renders them in role order within each vessel.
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

  // Resolve the target vessel up-front — filterByAlt (below) references these.
  const safeQVessels = Array.isArray(quotationVessels) ? quotationVessels : []
  const vessel = safeQVessels.find((v) => v.vesselId === policy.vesselId) || safeQVessels[0] || null

  // Filter by selected alternative and vessel scope
  const altId = policy.selectedAlternativeId || null
  const filterByAlt = <T>(items: T[]): T[] => {
    let result = items
    if (altId) {
      result = result.filter((row) => {
        const item = row as AltScopedRow
        return !item.alternativeId || item.alternativeId === altId
      })
    }
    // Also filter by vessel scope if multi-vessel quotation
    if (vessel && safeQVessels.length > 1) {
      result = result.filter((row) => {
        const item = row as AltScopedRow
        if (!item.vesselScope || !Array.isArray(item.vesselScope) || item.vesselScope.length === 0)
          return true
        return item.vesselScope.includes(vessel!.id)
      })
    }
    return result
  }

  const safeClauseRows = filterByAlt(Array.isArray(clauseRows) ? clauseRows : [])
  const selectedClauseIds = [...new Set(safeClauseRows.map((r) => r.piClauseId))]
  const clauseOverrides: Record<string, string> =
    clauseOverridesArr &&
    typeof clauseOverridesArr === 'object' &&
    !Array.isArray(clauseOverridesArr)
      ? (clauseOverridesArr as Record<string, string>)
      : {}

  const safeWarrantyRows = filterByAlt(Array.isArray(warrantyRows) ? warrantyRows : [])
  const selectedWarrantyIds = [...new Set(safeWarrantyRows.map((r) => r.piWarrantyId))]

  // P&I and FD&D: alternatives and limit options
  const piAlternativesRaw = (await piAltsRead) || []

  const lolOptionsRaw = (await lolRead) || []

  // Resolve IACS classification from junction table
  const vesselClassificationNames: Record<string, string> = {}
  const vesselIacsById: Record<string, boolean> = {}
  try {
    const classSocieties = (await classSocRead) || []
    const safeQV = Array.isArray(quotationVessels) ? quotationVessels : []
    // Each vessel's classes, read all at once
    const classIdsByQv = new Map(
      await Promise.all(
        safeQV
          .filter((qv) => qv.vesselId)
          .map(
            async (qv) =>
              [
                qv.id,
                await window.api.getVesselClassifications(qv.vesselId!).catch(() => null)
              ] as const
          )
      )
    )
    for (const qv of safeQV) {
      if (!qv.vesselId) continue
      try {
        const classIds = classIdsByQv.get(qv.id)
        if (Array.isArray(classIds) && classIds.length > 0) {
          // Sort IACS first
          const iacsIds = new Set(classSocieties.filter((s) => s.isIacs).map((s) => s.id))
          if (
            classIds.some((c) => iacsIds.has(typeof c === 'string' ? c : c.classificationSocietyId))
          )
            vesselIacsById[qv.id] = true
          const sorted = [...classIds].sort((a, b) => {
            const aId = typeof a === 'string' ? a : a.classificationSocietyId
            const bId = typeof b === 'string' ? b : b.classificationSocietyId
            return (iacsIds.has(bId) ? 1 : 0) - (iacsIds.has(aId) ? 1 : 0)
          })
          const names = sorted
            .map((c) => {
              const cid = typeof c === 'string' ? c : c.classificationSocietyId
              const cs = classSocieties.find((s) => s.id === cid)
              if (!cs) return null
              return cs.abbreviation ? `${cs.name} (${cs.abbreviation})` : cs.name
            })
            .filter(Boolean)
          if (names.length > 0) vesselClassificationNames[qv.id] = names.join(' / ')
        }
      } catch {
        /* fall back to the vessel's classification below */
      }
      // Fallback: if junction table empty, resolve classificationSociety ID from vessel
      if (!vesselClassificationNames[qv.id] && qv.vesselId) {
        const realV = (Array.isArray(quotationVessels) ? quotationVessels : []).find(
          (v) => v.id === qv.id
        )
        const classId = realV?.classification || safeQV.find((v) => v.id === qv.id)?.classification
        if (classId) {
          const cs = classSocieties.find(
            (s) => s.id === classId || s.name === classId || s.abbreviation === classId
          )
          if (cs) {
            vesselClassificationNames[qv.id] = cs.abbreviation
              ? `${cs.name} (${cs.abbreviation})`
              : cs.name
            if (cs.isIacs) vesselIacsById[qv.id] = true
          }
        }
      }
    }
  } catch {
    /* classification names are optional */
  }

  // FD&D uses the FD&D wording of the texts that have one (as its quotation)
  const mergedTexts: PISectionTexts = {
    ...textsForType(
      { ...DEFAULT_SECTION_TEXTS, ...(sectionTexts || {}) },
      quotation.quotationTypeCode
    ),
    ...(quotation.sectionTextsOverride || {})
  }

  const safeFlagStates: { id: string; name: string }[] = Array.isArray(flagStatesRaw)
    ? flagStatesRaw
    : []
  const safeAllVessels: Vessel[] = Array.isArray(allVessels) ? allVessels : []

  // Try quotation vessel first, then fall back to real vessel data from the policy JOIN
  let vesselInfo: PolVesselInfo = vessel
    ? polGetVesselInfo(vessel, safeAllVessels, safeFlagStates)
    : { name: 'Unknown' }
  // If vessel info is empty/dashes, try loading directly from the vessels table
  if (policy.vesselId && (!vesselInfo.type || !vesselInfo.flag)) {
    const realVessel = safeAllVessels.find((v) => v.id === policy.vesselId)
    if (realVessel) {
      const flagName = realVessel.flagStateId
        ? safeFlagStates.find((f) => f.id === realVessel.flagStateId)?.name || vesselInfo.flag
        : vesselInfo.flag
      vesselInfo = {
        name: realVessel.name || vesselInfo.name,
        imo: realVessel.imoNumber || vesselInfo.imo,
        registry: realVessel.registryNumber || vesselInfo.registry,
        built: realVessel.builtYear || vesselInfo.built,
        rebuilt: realVessel.rebuiltYear ?? vesselInfo.rebuilt,
        gt: realVessel.grossTonnage || vesselInfo.gt,
        type: realVessel.vesselType || vesselInfo.type,
        flag: flagName || vesselInfo.flag,
        classification: realVessel.classificationSociety || vesselInfo.classification,
        callSign: realVessel.callSign || vesselInfo.callSign
      }
    }
  }

  const safeBanks: BankRecord[] = Array.isArray(banks) ? banks : []
  const bank = policy.bankId ? safeBanks.find((b) => b.id === policy.bankId) || null : null

  // "BC" is written out in the policy
  const vesselTypes = await window.api.getVesselTypes().catch(() => null)
  const typeRow = (Array.isArray(vesselTypes) ? vesselTypes : []).find(
    (t) => t.name.toLowerCase() === (vesselInfo.type || '').toLowerCase()
  )
  vesselInfo = { ...vesselInfo, typeName: typeRow?.description?.trim() || vesselInfo.type }

  const reportSettings = await getReportSettings()

  // Freeze all live render settings so the snapshot fully determines the output.
  const frozen = await loadFrozenSettings(quotation, sectionTexts)

  // Per-policy subjectivity selection (set in the converter). Filter by vessel scope first,
  // then by the kept-ID list when the converter recorded one. An explicit selection that
  // resolves to nothing renders "NIL"; a legacy policy (null selection) keeps all.
  const selSubjIds = policy.selectedSubjectivityIds ?? null
  const scopedSubjectivities = (Array.isArray(subjectivities) ? subjectivities : []).filter(
    (s: QuotationSubjectivity) => !s.vesselScope || !vessel || s.vesselScope.includes(vessel.id)
  )
  const finalSubjectivities =
    selSubjIds != null
      ? scopedSubjectivities.filter((s) => selSubjIds.includes(s.id))
      : scopedSubjectivities
  const subjectivitiesNil = selSubjIds != null && finalSubjectivities.length === 0

  let discounts: QuotationDiscount[] = []
  {
    const dRes = await discountsRead
    if (Array.isArray(dRes)) discounts = dRes
  }

  // Technical premium of this vessel for the chosen alternative / LOL option (same maths as
  // the converter), the base of the NCB / UPCC / discount {amount} placeholders
  let technicalPremium: number | null = null
  if (vessel) {
    try {
      const altVesselPrems: Record<string, number> = {}
      if (quotation.quotationTypeCode === 'H' || isPiLike(quotation.quotationTypeCode)) {
        const avp = await avpRead
        for (const r of Array.isArray(avp) ? avp : []) {
          if (r.premiumAmount != null)
            altVesselPrems[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
        }
      }
      technicalPremium = vesselTechnical(
        {
          quotation,
          vessels: safeQVessels,
          piAlts: Array.isArray(piAlternativesRaw) ? piAlternativesRaw : [],
          hullAlts: Array.isArray(hullAlternativesRaw) ? hullAlternativesRaw : [],
          lolOptions: Array.isArray(lolOptionsRaw) ? lolOptionsRaw : [],
          altVesselPrems,
          discounts,
          warDefaults:
            warSettingsRaw && !isIpcError(warSettingsRaw)
              ? {
                  rate: warSettingsRaw.defaultRate,
                  excessRate: warSettingsRaw.defaultExcessRate
                }
              : undefined
        },
        vessel,
        policy.selectedAlternativeId || '',
        policy.selectedLolOptionId || ''
      )
    } catch {
      technicalPremium = null
    }
  }

  return {
    policy,
    quotation,
    frozen,
    discounts,
    technicalPremium,
    vesselIacs: vessel ? !!vesselIacsById[vessel.id] : false,
    instalments: Array.isArray(instalments) ? instalments : [],
    addresses: Array.isArray(addresses) ? addresses : [],
    blueCards: Array.isArray(blueCards) ? blueCards : [],
    vessel,
    vesselInfo,
    bank,
    quotationVessels: safeQVessels,
    allVessels: safeAllVessels,
    flagStates: safeFlagStates,
    assureds: (() => {
      const all = assuredsSorted
      if (!vessel || safeQVessels.length <= 1) return all
      // Filter assureds to only those belonging to this vessel
      const vLabel = vessel.vesselLabel
      // Find the group matching this vessel's label
      const safeGroups = Array.isArray(assuredGroupsRaw) ? assuredGroupsRaw : []
      const vesselGroup = safeGroups.find((g) => g.name === vLabel)
      if (vesselGroup) {
        return all.filter((a) => a.groupId === vesselGroup.id)
      }
      // Legacy: filter by vesselLabel
      return all.filter((a) => !a.vesselLabel || a.vesselLabel === vLabel)
    })(),
    subLimits: Array.isArray(subLimits) ? subLimits : [],
    selectedClauseIds,
    allClauses: Array.isArray(allClauses) ? allClauses : [],
    // An additional clause stored both shared and for the chosen alternative prints once
    additionalClauses: (() => {
      const seen = new Set<string>()
      return filterByAlt(Array.isArray(additionalClauses) ? additionalClauses : []).filter((ac) => {
        const key = ac.piAdditionalClauseId || ac.id
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    })(),
    allAdditionalClauses: Array.isArray(allAdditionalClauses) ? allAdditionalClauses : [],
    selectedWarrantyIds,
    allWarranties: Array.isArray(allWarranties) ? allWarranties : [],
    customWarranties: filterByAlt(Array.isArray(customWarranties) ? customWarranties : []),
    deductibles: filterByAlt(Array.isArray(deductibles) ? deductibles : []),
    // Values ({percent}, {minimum}...) filled into the wording
    textDeductibles: filterByAlt(fillTextDeductibles(textDeductibles, quotation.premiumCurrency)),
    selectedExclusions: filterByAlt(Array.isArray(selectedExclusions) ? selectedExclusions : []),
    allExclusions: Array.isArray(allExclusions) ? allExclusions : [],
    customExclusions: filterByAlt(Array.isArray(customExclusions) ? customExclusions : []),
    excludedCountries: Array.isArray(excludedCountries) ? excludedCountries : [],
    subjectivities: finalSubjectivities,
    subjectivitiesNil,
    subjectivityDays: policy.subjectivityDays ?? 7,
    sectionTexts: mergedTexts,
    sanctionsVersions: Array.isArray(sanctionsVersions) ? sanctionsVersions : [],
    clauseOverrides,
    piAlternatives: Array.isArray(piAlternativesRaw) ? piAlternativesRaw : [],
    hullAgreedValueItems: filterByAlt(
      Array.isArray(hullAgreedValueItems) ? hullAgreedValueItems : []
    ),
    hullClauses: Array.isArray(hullClausesRaw) ? hullClausesRaw : [],
    hullConditions: filterByAlt(Array.isArray(hullConditionsRaw) ? hullConditionsRaw : []),
    allHullConditions: Array.isArray(allHullConditionsRaw) ? allHullConditionsRaw : [],
    hullAdditionalConditions: filterByAlt(
      Array.isArray(hullAdditionalConditionsRaw) ? hullAdditionalConditionsRaw : []
    ),
    allHullAdditionalConditions: Array.isArray(allHullAdditionalConditionsRaw)
      ? allHullAdditionalConditionsRaw
      : [],
    hullAlternatives: Array.isArray(hullAlternativesRaw) ? hullAlternativesRaw : [],
    hullCustomConditions: filterByAlt(
      Array.isArray(hullCustomConditionsRaw) ? hullCustomConditionsRaw : []
    ),
    warConditions: filterByAlt(Array.isArray(warConditionsRaw) ? warConditionsRaw : []),
    allWarConditions: Array.isArray(allWarConditionsRaw) ? allWarConditionsRaw : [],
    warSettings:
      warSettingsRaw && !('error' in warSettingsRaw && warSettingsRaw.error)
        ? warSettingsRaw
        : null,
    surveyWarranties: filterByAlt(
      (Array.isArray(surveyWarrantiesRaw) ? surveyWarrantiesRaw : [])
        .filter((sw) => {
          // Filter by vessel scope: null/empty = all vessels, array = specific vessels
          if (!sw.vesselScope || !Array.isArray(sw.vesselScope) || sw.vesselScope.length === 0)
            return true
          return vessel ? sw.vesselScope.includes(vessel.id) : true
        })
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((sw) => ({ ...sw, text: resolvePolicySurveyWarranty(sw) }))
    ),
    tradingIntros: Array.isArray(tradingIntrosRaw) ? tradingIntrosRaw : [],
    companyName: reportSettings.companyName || 'Insurance Company',
    assuredGroups: (() => {
      const all = Array.isArray(assuredGroupsRaw) ? assuredGroupsRaw : []
      if (!vessel || safeQVessels.length <= 1) return all
      // Only include the group matching this vessel's label
      return all.filter((g) => g.name === vessel.vesselLabel)
    })(),
    customSections: Array.isArray(customSectionsRaw) ? customSectionsRaw : [],
    lolOptions: Array.isArray(lolOptionsRaw) ? lolOptionsRaw : [],
    agreedValueOptions: Array.isArray(agreedValueOptionsRaw) ? agreedValueOptionsRaw : [],
    fleets: Array.isArray(fleetsRaw) ? fleetsRaw : [],
    vesselClassificationNames
  }
}

// ---- Export Snapshot ----

/**
 * Freeze the given already-loaded export data as a JSON snapshot on the policy.
 * All future exports (policy/DA/CA/BC) read from this so documents never change on
 * re-export. Called at signing (with the signature) and on the first export of a signed
 * policy without one. A new revision is a new policy row with no snapshot and re-freezes.
 */
async function capturePolicyExportSnapshotFromData(
  policyId: string,
  data: PolicyExportData
): Promise<void> {
  // Strip the exportSnapshot field from the nested policy to avoid storing a snapshot-of-a-snapshot
  const snapshotPolicy: Omit<PolicyDocRecord, 'exportSnapshot'> & {
    exportSnapshot?: string | null
  } = {
    ...data.policy
  }
  delete snapshotPolicy.exportSnapshot

  // Capture the signature image so it's frozen with the policy
  let signatureSnapshot: SignatureSnapshot | null = data.signatureSnapshot || null
  try {
    const sigData = await window.api.policyGetSignature(policyId)
    if (sigData && sigData.imageData) {
      signatureSnapshot = {
        imageData: Array.isArray(sigData.imageData)
          ? sigData.imageData
          : Array.from(sigData.imageData as ArrayLike<number>),
        signerName: sigData.signerName || ''
      }
    }
  } catch {
    /* no signature */
  }

  const snapshot = {
    ...data,
    policy: snapshotPolicy,
    signatureSnapshot,
    snapshotAt: new Date().toISOString()
  }
  ok(await window.api.policyUpdate(policyId, { exportSnapshot: JSON.stringify(snapshot) }))
}

/** Public capture (used at signing) — loads current data, then freezes it. */
export async function capturePolicyExportSnapshot(policyId: string): Promise<void> {
  const data = await loadPolicyExportData(policyId)
  await capturePolicyExportSnapshotFromData(policyId, data)
}

/**
 * Load export data and, if the policy is signed and has no snapshot yet, freeze one now.
 * Every export entry point uses this; before signing exports are never frozen.
 */
async function loadFrozenExportData(policyId: string): Promise<PolicyExportData> {
  if (!exportRunCache) return loadFrozenExportDataNow(policyId)
  let run = exportRunCache.get(policyId)
  if (!run) {
    run = loadFrozenExportDataNow(policyId)
    exportRunCache.set(policyId, run)
    // A failed read is not kept: the next document of the run tries again
    run.catch(() => exportRunCache?.delete(policyId))
  }
  return run
}

/** While "Export All" builds its documents, they share one read of the policy (each one read it
 *  again: some 45 calls per document) */
let exportRunCache: Map<string, Promise<PolicyExportData>> | null = null

async function loadFrozenExportDataNow(policyId: string): Promise<PolicyExportData> {
  const data = await loadPolicyExportData(policyId)
  if (data.policy.signedAt && !data.policy.exportSnapshot) {
    try {
      await capturePolicyExportSnapshotFromData(policyId, data)
    } catch (e) {
      console.warn('[PolicyExport] freeze-on-first-export failed; exporting live', e)
    }
  }
  return data
}

// ---- Number to Words ----

// numberToWords / integerToWords / currencyName moved to '../utils/numberToWords' (shared with receipts)

// ---- Formatting helpers ----

function polFormatDateUS(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ]
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

export function polFormatTime(time: string | null | undefined): string {
  if (!time) return ''
  if (time === '12:00') return 'Noon'
  return time
}

function polFormatCurrency(amount: number | undefined, currency: string | undefined): string {
  if (amount == null) return '-'
  const c = currency || 'USD'
  // Whole amounts print without decimals; cents are kept so the figure matches its words
  return `${c} ${polFormatAmountOnly(Math.round(amount * 100) / 100)}`
}

function polFormatAmountOnly(amount: number | undefined): string {
  if (amount == null) return '-'
  const isWhole = Number.isInteger(amount)
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2
  })
}

function polGetVesselInfo(
  qv: QuotationVessel,
  allVessels: Vessel[],
  flagStates?: { id: string; name: string }[]
): PolVesselInfo {
  const reg = qv.vesselId ? allVessels.find((v) => v.id === qv.vesselId) : null
  if (reg) {
    const flagName =
      reg.flagStateId && flagStates
        ? flagStates.find((f) => f.id === reg.flagStateId)?.name || qv.flag
        : qv.flag
    return {
      name: reg.name,
      imo: reg.imoNumber,
      registry: reg.registryNumber,
      built: reg.builtYear,
      rebuilt: reg.rebuiltYear,
      gt: reg.grossTonnage,
      type: reg.vesselType,
      flag: flagName,
      classification: reg.classificationSociety,
      callSign: reg.callSign
    }
  }
  return {
    name: qv.name || 'Unknown',
    imo: qv.imoNumber,
    registry: qv.registryNumber,
    built: qv.builtYear,
    rebuilt: qv.rebuiltYear,
    gt: qv.grossTonnage,
    type: qv.vesselType,
    flag: qv.flag,
    classification: qv.classification,
    callSign: qv.callSign
  }
}

function polOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function polIsHtml(text: string): boolean {
  return /<[a-z][\s\S]*>/i.test(text)
}

function polSt(data: PolicyExportData, key: keyof PISectionTexts): string {
  const raw = String(data.sectionTexts[key] || '')
  return decodeHtmlEntities(
    raw.replace(/\{quotation_type\}/g, data.quotation.quotationTypeName || 'P&I')
  )
}

function polFmtPct(val: number | string): string {
  const n = typeof val === 'string' ? parseFloat(val) : val
  return n % 1 === 0 ? String(Math.round(n)) : String(n)
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

// polGetTypeLabel removed — replaced by configurable headerTitles

function polGetSanctionsText(data: PolicyExportData): string {
  if (data.quotation.sanctionsTextOverride) return data.quotation.sanctionsTextOverride
  const versionKey = data.quotation.sanctionsClauseVersion
  if (!versionKey) return ''
  const version = data.sanctionsVersions.find((v) => v.key === versionKey)
  return version?.text || ''
}

// ---- DOCX paragraph helpers (10pt Arial) ----
let POL_FONT_SIZE = 18 // half-points, from the document design
// The look of the document being built (Policy Settings > General > Document design)
let DESIGN: PolicyDesign = OFFICE_DESIGN

const mmToDxa = (mm: number): number => Math.round((mm / 25.4) * 1440)

function polSetDesign(d: PolicyDesign): void {
  DESIGN = d
  POL_FONT_SIZE = Math.round(d.fontSize * 2)
  POL_MARGIN_L = mmToDxa(d.marginLeft)
  POL_MARGIN_R = mmToDxa(d.marginRight)
  POL_CONTENT_W = POL_PAGE_W_DXA - POL_MARGIN_L - POL_MARGIN_R
  POL_TITLE_W = mmToDxa(d.titleWidth)
  POL_BODY_W = POL_CONTENT_W - POL_TITLE_W
  // With a sentence layout the titles line up with the text above the table
  POL_BODY_CELL_MARGIN = d.blankLines ? 80 : 0
  POL_BODY_INNER_W = POL_BODY_W - 2 * POL_BODY_CELL_MARGIN
}
polSetDesign(OFFICE_DESIGN)

/** Letterhead and footer colour */
const polInk = (grey: string): string => (DESIGN.ink === 'black' ? '000000' : grey)
/** Space after a paragraph / a list item, in twips */
const polParaAfter = (): number => Math.round(DESIGN.paragraphGap * 20)
const polListAfter = (): number => Math.round(DESIGN.listGap * 20)

/** Cell margins of a section row: the gap between two sections is split above and under them */
function polRowMargins(advice = false): {
  top: number
  bottom: number
  left: number
  right: number
} {
  const gap = Math.round((advice ? DESIGN.adviceSectionGap : DESIGN.sectionGap) * 20)
  const top = Math.min(60, Math.floor(gap / 2))
  return { top, bottom: gap - top, left: POL_BODY_CELL_MARGIN, right: POL_BODY_CELL_MARGIN }
}

/** Blue cards keep their own text size, whatever the design of the policies */
async function loadBlueCardFontSize(): Promise<void> {
  try {
    const raw = await window.api.getSetting('policy_font_size')
    if (raw) {
      const pt = parseInt(raw, 10)
      if (pt >= 8 && pt <= 16) BC_SIZE = pt * 2
    }
  } catch {
    /* use default */
  }
}

/** The design (and blue card size) this policy exports with: frozen once it is signed */
function polApplyDesign(data: PolicyExportData): void {
  const fs = data.frozen?.fontSize
  if (fs && fs >= 8 && fs <= 16) BC_SIZE = fs * 2
  const saved = data.frozen?.exportSettings?.design
  // Signed before the design existed: the look it was signed with
  polSetDesign(saved ? resolvePolicyDesign(saved) : FIRST_DESIGN)
}

/** "... Thousand Thirty & 27/100 Only", as the office writes an amount with cents */
function polWords(amount: number, currency: string): string {
  const cents = Math.round(amount * 100) % 100
  const words = numberToWords(amount, currency)
  return cents ? words.replace(/ and [^&]* Cents Only$/, ` & ${cents}/100 Only`) : words
}

/** "three" for 3 (instalments) */
const polCountWord = (n: number): string => (n <= 12 ? integerToWords(n).toLowerCase() : String(n))

/** "A, B and C" */
const polList = (names: string[]): string =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]

function polNp(text: string, keepNext = false): Paragraph {
  return new Paragraph({
    keepNext,
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: polParaAfter(), line: 240, lineRule: 'auto' as const },
    children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
  })
}

function polBp(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: polParaAfter(), line: 240, lineRule: 'auto' as const },
    children: [
      new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000', bold: true })
    ]
  })
}

// Premium-payment time-of-day text used in the premium payment condition precedent
// (policy, DA, endorsement DA). This is a FIXED, settings-driven value (default
// "Noon Lebanon LST") — intentionally NOT the policy's own inception time/timezone,
// which is only shown in the PERIOD section.
function polPremiumPaymentTime(data: PolicyExportData): string {
  try {
    const es = data.frozen?.exportSettings
    if (es && typeof es.premiumPaymentTime === 'string' && es.premiumPaymentTime.trim()) {
      return es.premiumPaymentTime.trim()
    }
  } catch {
    /* default */
  }
  return 'Noon Lebanon LST'
}

// Substitute {time} {timezone} (or a lone {time}) in a premium-payment intro with the
// fixed premium-payment time; drop any leftover {timezone}.
function polApplyPremiumTime(tpl: string, ppTime: string): string {
  return tpl
    .replace(/\{time\}\s*\{timezone\}/g, ppTime)
    .replace(/\{time\}/g, ppTime)
    .replace(/\{timezone\}/g, '')
}

// Bold amount followed by a non-bold parenthetical (the amount-in-words), e.g.
// **USD 6,000,000** (US Dollars Six Million Only)
function polAmountWordsP(amountText: string, wordsText: string, bold = true): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: polParaAfter(), line: 240, lineRule: 'auto' as const },
    children: [
      new TextRun({
        text: amountText,
        size: POL_FONT_SIZE,
        font: 'Arial',
        color: '000000',
        bold
      }),
      new TextRun({ text: ` (${wordsText})`, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
    ]
  })
}

// Tight variants (no trailing `after`) — for a heading/line immediately followed by a
// polEmptyP() spacer, so the gap is exactly one blank line (matching the insured section).
function polBupTight(text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 0, line: 240, lineRule: 'auto' as const },
    children: [
      new TextRun({
        text,
        size: POL_FONT_SIZE,
        font: 'Arial',
        color: '000000',
        bold: true,
        underline: {}
      })
    ]
  })
}

function polNpTight(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 0, line: 240, lineRule: 'auto' as const },
    children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
  })
}

function polBulletP(text: string): Paragraph {
  return new Paragraph({
    numbering: { reference: 'dash-bullet', level: 0 },
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: polListAfter(), line: 240, lineRule: 'auto' as const },
    children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
  })
}

// A typed item with paragraphs: the first paragraph is the bullet, the next ones follow under it
// at the bullet's text indent (Word ignores line breaks inside one TextRun); a blank line keeps a gap
function polBulletLinesP(text: string): Paragraph[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: Paragraph[] = []
  let gap = false
  for (const line of lines) {
    if (!line.trim()) {
      gap = out.length > 0
      continue
    }
    if (out.length === 0) {
      out.push(polBulletP(line))
    } else {
      out.push(
        new Paragraph({
          indent: { left: 280 },
          alignment: AlignmentType.JUSTIFIED,
          spacing: {
            before: gap ? polParaAfter() : 0,
            after: polListAfter(),
            line: 240,
            lineRule: 'auto' as const
          },
          children: [
            new TextRun({ text: line, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
          ]
        })
      )
    }
    gap = false
  }
  return out.length ? out : [polBulletP(text)]
}

// HTML to plain lines that KEEPS paragraph breaks (htmlToPlainText alone uses textContent,
// which runs separate <p>s together into one paragraph)
function polHtmlToLines(html: string): string {
  return htmlToPlainText(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n'))
}

// Blank-line paragraphs are tagged so a section can be cleaned up by polCollapseEmpty
const polEmptyParas = new WeakSet<object>()
function polEmptyP(keepNext = false): Paragraph {
  const p = new Paragraph({
    keepNext,
    spacing: { after: 40, line: 240, lineRule: 'auto' as const },
    children: []
  })
  polEmptyParas.add(p as unknown as object)
  return p
}

// Stands in the footer for the page total until polPack writes the field
const POL_TOTAL_MARKER = 'VCPOLTOTALPAGES'

/**
 * "Page X of Y" of a policy exported without its T&C, Y = the policy's pages + the T&C's:
 * Word's formula field { = { NUMPAGES } + n }, worked out by Word, so an edit that changes the
 * policy's length keeps the right total
 */
async function polAddTcToPageTotal(zip: JSZip, tcPages: number): Promise<boolean> {
  let done = false
  const footers = Object.keys(zip.files).filter((f) => /^word\/footer\d*\.xml$/.test(f))
  for (const name of footers) {
    const xml = await zip.file(name)!.async('string')
    const runRe = new RegExp(
      `<w:r>(<w:rPr>(?:(?!<\\/w:rPr>)[\\s\\S])*<\\/w:rPr>)?<w:t[^>]*>${POL_TOTAL_MARKER}<\\/w:t><\\/w:r>`,
      'g'
    )
    if (!runRe.test(xml)) continue
    const out = xml.replace(runRe, (_m, rPr: string | undefined) => {
      const r = (inner: string): string => `<w:r>${rPr || ''}${inner}</w:r>`
      const fld = (type: string): string => r(`<w:fldChar w:fldCharType="${type}"/>`)
      const instr = (t: string): string => r(`<w:instrText xml:space="preserve">${t}</w:instrText>`)
      return (
        fld('begin') +
        instr(' = ') +
        fld('begin') +
        instr(' NUMPAGES ') +
        fld('separate') +
        r('<w:t>1</w:t>') +
        fld('end') +
        instr(` + ${tcPages} `) +
        fld('separate') +
        r(`<w:t>${tcPages + 1}</w:t>`) +
        fld('end')
      )
    })
    zip.file(name, out)
    done = true
  }
  return done
}

/** A policy still on a draft number: its documents carry the DRAFT watermark */
function polIsDraftNumber(policyNumber: string | null | undefined): boolean {
  return String(policyNumber || '').startsWith('POL-DRAFT-')
}

// Word's own text watermark (Design > Watermark), behind the text of every page
const DRAFT_SHAPETYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e">' +
  '<v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/>' +
  '<v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/>' +
  '<v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/>' +
  '<v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas>' +
  '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/>' +
  '<v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles>' +
  '<o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>'

function draftWatermarkRun(n: number): string {
  return (
    '<w:r><w:rPr><w:noProof/></w:rPr><w:pict>' +
    DRAFT_SHAPETYPE +
    `<v:shape id="DraftWaterMark${n}" o:spid="_x0000_s${2049 + n}" type="#_x0000_t136" ` +
    'style="position:absolute;margin-left:0;margin-top:0;width:440pt;height:146pt;rotation:315;z-index:-251655168;' +
    'mso-position-horizontal:center;mso-position-horizontal-relative:margin;' +
    'mso-position-vertical:center;mso-position-vertical-relative:margin" ' +
    'o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/>' +
    '<v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="DRAFT"/></v:shape>' +
    '</w:pict></w:r>'
  )
}

/** Puts the DRAFT watermark in every header of the packed document; false when it has none */
async function polAddDraftWatermark(zip: JSZip): Promise<boolean> {
  const headers = Object.keys(zip.files).filter((f) => /^word\/header\d*\.xml$/.test(f))
  let n = 0
  for (const name of headers) {
    let xml = await zip.file(name)!.async('string')
    for (const [prefix, uri] of [
      ['v', 'urn:schemas-microsoft-com:vml'],
      ['o', 'urn:schemas-microsoft-com:office:office']
    ]) {
      if (!xml.includes(`xmlns:${prefix}=`))
        xml = xml.replace(/<w:hdr\b/, `<w:hdr xmlns:${prefix}="${uri}"`)
    }
    const run = draftWatermarkRun(++n)
    const first = xml.match(/<w:p\b[^>]*\/>|<w:p\b[^>]*>(?:\s*<w:pPr>[\s\S]*?<\/w:pPr>)?/)
    if (first) {
      const tag = first[0]
      const withRun = tag.endsWith('/>') ? `${tag.slice(0, -2)}>${run}</w:p>` : tag + run
      xml = xml.slice(0, first.index!) + withRun + xml.slice(first.index! + tag.length)
    } else {
      xml = xml.replace('</w:hdr>', `<w:p>${run}</w:p></w:hdr>`)
    }
    zip.file(name, xml)
  }
  return n > 0
}

/** US$50,000 for "USD 50,000", and 1st / 4/4ths with raised letters, wherever they are written */
function polTextLook(xml: string): string {
  let out = xml
  if (DESIGN.usdSign === 'US$')
    out = out.replace(/(<w:t\b[^>]*>)([^<]*)/g, (_m, tag: string, text: string) => {
      return tag + text.replace(/\bUSD\s?(?=\d)/g, 'US$$')
    })
  if (DESIGN.raisedOrdinals)
    out = out.replace(
      /<w:r>(<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:t\b[^>]*>([^<]*)<\/w:t><\/w:r>/g,
      (run, rPr: string | undefined, text: string) => {
        const parts = text.split(/(?<=\d)(st|nd|rd|ths|th)\b/)
        if (parts.length === 1) return run
        const raised = '<w:vertAlign w:val="superscript"/>'
        // Its place in the run properties: after the underline, before right-to-left
        const up = !rPr
          ? `<w:rPr>${raised}</w:rPr>`
          : rPr.includes('<w:rtl')
            ? rPr.replace('<w:rtl', `${raised}<w:rtl`)
            : rPr.replace('</w:rPr>', `${raised}</w:rPr>`)
        return parts
          .map((t, i) =>
            t ? `<w:r>${i % 2 ? up : rPr || ''}<w:t xml:space="preserve">${t}</w:t></w:r>` : ''
          )
          .join('')
      }
    )
  return out
}

/**
 * Packs a policy-family document. A blank line between two paragraphs is exactly one empty
 * line: the blank line's own space after, and the space after / before the paragraphs on
 * either side of it, are removed. Spacer gaps (polSpacerPts, no space after) and the empty
 * paragraph a table cell needs after a nested table are left as they are.
 */
async function polPack(
  document: Document,
  draft = false,
  tcExtraPages?: number,
  /** The document follows the design; an advice has its own gap between its parts */
  look?: 'policy' | 'advice'
): Promise<Blob> {
  const blob = await Packer.toBlob(document)
  const zip = await JSZip.loadAsync(blob)
  const file = zip.file('word/document.xml')
  if (!file) return blob
  const watermarked = draft && (await polAddDraftWatermark(zip))
  // undefined = no total marker in the footer; 0 = a T&C that could not be counted
  const totalled = tcExtraPages !== undefined && (await polAddTcToPageTotal(zip, tcExtraPages))
  const xml = await file.async('string')
  const paras = [...xml.matchAll(/<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g)]
  const spaceOf = (p: string, attr: 'after' | 'before'): number =>
    Number(p.match(new RegExp(`<w:spacing\\b[^>]*\\bw:${attr}="(\\d+)"`))?.[1] || 0)
  const zero = (p: string, attr: 'after' | 'before'): string =>
    p.replace(new RegExp(`(<w:spacing\\b[^>]*\\bw:${attr}=")\\d+"`), '$10"')
  const isBlankLine = (p: string): boolean =>
    !/<w:(t|drawing|br|tab|numPr|sym|object|pict)\b/.test(p) && spaceOf(p, 'after') > 0
  const out = paras.map((m) => m[0])
  // Paragraphs right next to each other (nothing but the end of one and the start of the next)
  const adjacent = (i: number, j: number): boolean => {
    const [a, b] = i < j ? [paras[i], paras[j]] : [paras[j], paras[i]]
    return xml.slice(a.index! + a[0].length, b.index!).trim() === ''
  }
  // Inside a table: more tables opened than closed before it
  const inTable = (index: number): boolean => {
    const before = xml.slice(0, index)
    return (
      before.lastIndexOf('<w:tbl>') > before.lastIndexOf('</w:tbl>') ||
      (before.match(/<w:tbl>/g) || []).length > (before.match(/<\/w:tbl>/g) || []).length
    )
  }
  let changed = !!look
  // Where the document itself ends: a T&C of the wording editor follows it as a section of its own
  const ownEnd = xml.indexOf('<w:sectPr')
  // The gap under a section is the design's: its last paragraph adds none
  if (look && !DESIGN.blankLines)
    paras.forEach((m, i) => {
      if (m.index! >= ownEnd) return
      if (xml.startsWith('</w:tc>', m.index! + m[0].length)) out[i] = zero(out[i], 'after')
    })
  paras.forEach((m, i) => {
    if (!isBlankLine(m[0])) return
    changed = true
    out[i] = zero(out[i], 'after')
    if (look && !DESIGN.blankLines && m.index! < ownEnd) {
      // A gap of the design's height instead of an empty line
      const pt = look === 'advice' ? DESIGN.adviceSectionGap : DESIGN.sectionGap
      const line = Math.max(20, Math.round((inTable(m.index!) ? DESIGN.paragraphGap : pt) * 20))
      out[i] = out[i].replace(
        /<w:spacing\b[^>]*\/>/,
        `<w:spacing w:before="0" w:after="0" w:line="${line}" w:lineRule="exact"/>`
      )
    }
    if (i > 0 && adjacent(i - 1, i)) out[i - 1] = zero(out[i - 1], 'after')
    if (i + 1 < paras.length && adjacent(i, i + 1)) out[i + 1] = zero(out[i + 1], 'before')
  })
  if (!changed && !watermarked && !totalled) return blob
  let rebuilt = ''
  let pos = 0
  paras.forEach((m, i) => {
    rebuilt += xml.slice(pos, m.index!) + out[i]
    pos = m.index! + m[0].length
  })
  rebuilt += xml.slice(pos)
  if (look) {
    // Not the T&C, a section of its own after the policy
    const end = rebuilt.indexOf('<w:sectPr')
    rebuilt = polTextLook(rebuilt.slice(0, end)) + rebuilt.slice(end)
  }
  zip.file('word/document.xml', rebuilt)
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  })
}

// Same rule as the quotation export: a run of blank lines becomes ONE blank line, and a
// section never starts or ends with a blank line. polSpacerPts gaps are not blank lines.
function polCollapseEmpty(items: (Paragraph | Table)[]): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = []
  for (const it of items) {
    if (polEmptyParas.has(it as unknown as object)) {
      const prev = out[out.length - 1]
      if (!prev || polEmptyParas.has(prev as unknown as object)) continue
    }
    out.push(it)
  }
  while (out.length && polEmptyParas.has(out[out.length - 1] as unknown as object)) out.pop()
  return out
}

// A precise, tiny vertical gap (exact line height in points) — used where a full blank line
// is too much, e.g. a 3pt gap between a paragraph and a following block.
function polSpacerPts(pts: number): Paragraph {
  if (!DESIGN.blankLines) pts = Math.min(pts, Math.max(DESIGN.paragraphGap, 0.5))
  return new Paragraph({
    spacing: { before: 0, after: 0, line: Math.round(pts * 20), lineRule: 'exact' as const },
    children: []
  })
}

function polMp(text: string): Paragraph[] {
  if (!text) return []
  const decoded = decodeHtmlEntities(text)
  if (polIsHtml(decoded))
    return parseHtmlToParagraphs(decoded, {
      size: POL_FONT_SIZE,
      font: 'Arial',
      color: '000000',
      alignment: AlignmentType.JUSTIFIED,
      spacingAfter: polParaAfter(),
      uniform: true
    })
  return decoded.split('\n').map((p) => (p.trim() ? polNp(p) : polEmptyP()))
}

/** Like polMp, with the typed "- ..." and "a) ..." lines as real list items (hanging indent) */
function polMpLists(text: string): Paragraph[] {
  if (!DESIGN.listDashes) return polMp(decodeHtmlEntities(text))
  // Editor lists become typed lines first (a nested list stays as it is)
  const decoded = decodeHtmlEntities(text).replace(
    /<(ul|ol)\b[^>]*>((?:(?!<[uo]l\b)[\s\S])*?)<\/\1>/gi,
    (_all, tag: string, inner: string) => {
      let n = 0
      return inner.replace(
        /<li\b[^>]*>\s*(?:<p\b[^>]*>)?([\s\S]*?)(?:<\/p>)?\s*<\/li>/gi,
        (_li, body: string) =>
          `<p>${tag.toLowerCase() === 'ol' ? `${String.fromCharCode(97 + n++)})` : '-'} ${body}</p>`
      )
    }
  )
  const parts = polIsHtml(decoded)
    ? decoded.match(/<p\b[^>]*>[\s\S]*?<\/p>|(?:(?!<p\b)[\s\S])+/gi) || [decoded]
    : decoded.split('\n')
  const items = parts.map((part) => {
    const plain = part
      .replace(/<\/?(p|span)\b[^>]*>/gi, '')
      .replace(/&nbsp;|\u00a0/g, ' ')
      .trim()
    // An item with its own formatting or line breaks stays as typed
    const m = /<|\n/.test(plain) ? null : /^(?:([-\u2013\u2022])|\(?([a-z])\))\s+(.+)$/.exec(plain)
    return m ? { letter: m[2] || '', text: decodeHtmlEntities(m[3]) } : part
  })
  return items.flatMap((item, i) => {
    if (typeof item === 'string') return item.trim() ? polMp(item) : []
    const next = items[i + 1]
    const inList = !item.letter && !!next && typeof next !== 'string' && !next.letter
    const mark = DESIGN.numbering === 'brackets' ? `(${item.letter})` : `${item.letter})`
    return [
      new Paragraph({
        ...(item.letter
          ? {
              indent: { left: 340, hanging: 340 },
              tabStops: [{ type: TabStopType.LEFT, position: 340 }]
            }
          : { numbering: { reference: 'dash-bullet', level: 0 } }),
        alignment: AlignmentType.JUSTIFIED,
        spacing: {
          after: inList ? polListAfter() : polParaAfter(),
          line: 240,
          lineRule: 'auto' as const
        },
        children: [
          new TextRun({
            text: item.letter ? `${mark}\t${item.text}` : item.text,
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000'
          })
        ]
      })
    ]
  })
}

/** Builds with another text size than the document's (the opening paragraph) */
function polAtSize<T>(pt: number, build: () => T): T {
  const size = POL_FONT_SIZE
  POL_FONT_SIZE = Math.round(pt * 2)
  try {
    return build()
  } finally {
    POL_FONT_SIZE = size
  }
}

// Like polMp but the last text paragraph carries no trailing `after`, so a following
// polEmptyP() spacer produces exactly one blank line — matching a block that ends with a
// table (which has no trailing spacing). Keeps inter-paragraph spacing for multi-line text.
function polMpTight(text: string): Paragraph[] {
  if (!text) return []
  const decoded = decodeHtmlEntities(text)
  if (polIsHtml(decoded)) return polMp(text) // HTML paths keep their own spacing
  const lines = decoded.split('\n')
  let lastNonEmpty = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim()) {
      lastNonEmpty = i
      break
    }
  }
  const out: Paragraph[] = []
  lines.forEach((p, i) => {
    if (!p.trim()) {
      if (i < lastNonEmpty) out.push(polEmptyP())
      return
    }
    out.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: {
          after: i === lastNonEmpty ? 0 : polParaAfter(),
          line: 240,
          lineRule: 'auto' as const
        },
        children: [new TextRun({ text: p, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
      })
    )
  })
  return out
}

// Render authored HTML with uniform inter-paragraph spacing: empty <p>/<br> separators
// are dropped so every clause is spaced by the same `after` gap (used for the trading
// warranty, whose source mixes blank-line separators with tightly-packed sub-clauses).
function polMpUniform(text: string): Paragraph[] {
  if (!text) return []
  const decoded = decodeHtmlEntities(text)
  if (polIsHtml(decoded)) {
    return parseHtmlToParagraphs(decoded, {
      size: POL_FONT_SIZE,
      font: 'Arial',
      color: '000000',
      alignment: AlignmentType.JUSTIFIED,
      collapseEmpty: true,
      spacingAfter: polParaAfter(),
      uniform: true
    })
  }
  return decoded
    .split('\n')
    .filter((l) => l.trim())
    .map((p) => polNp(p))
}

// Aligned "Section A / Section B / Total" amount breakdown, shared by the Debit Advice
// premium split and the Hull Agreed Insured Value section. Amounts left-aligned; the
// Total row is bold with a top rule, and the total is spelled out in words below.
function polBuildAmountBreakdown(
  sections: { label: string; amount: number }[],
  totalLabel: string,
  total: number,
  currency: string
): (Paragraph | Table)[] {
  const labelW = Math.round(POL_BODY_INNER_W * 0.45)
  const amtW = POL_BODY_INNER_W - labelW
  const totalTop = {
    top: { style: BorderStyle.SINGLE, size: 8, color: '000000' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  }
  const brRow = (
    label: string,
    amount: number,
    opts?: { bold?: boolean; total?: boolean }
  ): TableRow =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: labelW, type: WidthType.DXA },
          borders: opts?.total ? totalTop : polNoBorders(),
          children: [
            new Paragraph({
              spacing: { after: 20, line: 240, lineRule: 'auto' as const },
              children: [
                new TextRun({
                  text: label,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000',
                  bold: !!opts?.bold
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: amtW, type: WidthType.DXA },
          borders: opts?.total ? totalTop : polNoBorders(),
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { after: 20, line: 240, lineRule: 'auto' as const },
              children: [
                new TextRun({
                  text: polFormatCurrency(amount, currency),
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000',
                  bold: !!opts?.bold
                })
              ]
            })
          ]
        })
      ]
    })
  return [
    new Table({
      width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
      margins: POL_TABLE_MARGINS,
      layout: TableLayoutType.FIXED,
      columnWidths: [labelW, amtW],
      rows: [
        ...sections.map((s) => brRow(s.label, s.amount)),
        brRow(totalLabel, total, { bold: true, total: true })
      ]
    }),
    new Paragraph({
      spacing: { before: 40, after: 40, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `(${polWords(total, currency)})`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  ]
}

function polMpBullet(text: string): Paragraph[] {
  if (!text) return []
  const decoded = decodeHtmlEntities(text)
  if (polIsHtml(decoded)) {
    if (/<(ul|ol|li)\b/i.test(decoded)) {
      // Bullet a leading intro <p> that precedes an embedded list so the whole
      // condition reads as a bullet (e.g. "<p>Including ...:</p><ul><li>...</li></ul>").
      const listStart = decoded.search(/<(ul|ol)\b/i)
      if (listStart > 0) {
        const lead = decoded.slice(0, listStart)
        const rest = decoded.slice(listStart)
        if (/<p\b/i.test(lead)) {
          // Intro as the SAME native dash-bullet as plain conditions; sub-list + closing nest under it.
          const introText = stripHtml(lead).trim()
          const baseOpt = {
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            alignment: AlignmentType.JUSTIFIED,
            spacingAfter: polListAfter(),
            uniform: true
          }
          const introParas = introText ? [polBulletP(introText)] : []
          const restParas = parseHtmlToParagraphs(rest, { ...baseOpt, indentOffset: 280 })
          return [...introParas, ...restParas]
        }
      }
      return parseHtmlToParagraphs(decoded, {
        size: POL_FONT_SIZE,
        font: 'Arial',
        color: '000000',
        alignment: AlignmentType.JUSTIFIED,
        spacingAfter: polListAfter(),
        uniform: true
      })
    }
    // One condition of several paragraphs is one item, as the office writes it
    if (DESIGN.listDashes && !/<(b|strong|i|em|u)\b/i.test(decoded))
      return polBulletLinesP(polHtmlToLines(decoded))
    const bulletHtml = decoded.replace(/<p\b/gi, '<li').replace(/<\/p>/gi, '</li>')
    return parseHtmlToParagraphs(`<ul>${bulletHtml}</ul>`, {
      size: POL_FONT_SIZE,
      font: 'Arial',
      color: '000000',
      alignment: AlignmentType.JUSTIFIED,
      spacingAfter: polListAfter(),
      uniform: true
    })
  }
  return [polBulletP(decoded)]
}

function polCenteredP(text: string, bold = false, keepNext = false): Paragraph {
  return new Paragraph({
    keepNext,
    alignment: AlignmentType.CENTER,
    spacing: { after: polParaAfter(), line: 240, lineRule: 'auto' as const },
    children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000', bold })]
  })
}

function polNoBorders(): ITableCellBorders {
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  return { top: none, bottom: none, left: none, right: none }
}

/** Indent of the numbered trading warranties; the country list follows the same one */
const polNumberIndent = (): { left: number; hanging: number } =>
  DESIGN.numbering === 'brackets' ? { left: 440, hanging: 360 } : { left: 240, hanging: 240 }

function polMakeDocxNumbering(): INumberingOptions {
  return {
    config: [
      {
        reference: 'dash-bullet',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '-',
            alignment: AlignmentType.LEFT,
            style: {
              run: { font: 'Arial', size: POL_FONT_SIZE },
              paragraph: { indent: { left: 280, hanging: DESIGN.listDashes ? 240 : 200 } }
            }
          }
        ]
      },
      {
        reference: 'trading-numbered',
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: DESIGN.numbering === 'brackets' ? '(%1)' : '%1)',
            alignment: AlignmentType.LEFT,
            style: {
              run: { font: 'Arial', size: POL_FONT_SIZE },
              paragraph: { indent: polNumberIndent() }
            }
          },
          {
            level: 1,
            format: LevelFormat.LOWER_LETTER,
            text: DESIGN.numbering === 'brackets' ? '%2.' : '%2)',
            alignment: AlignmentType.LEFT,
            style: {
              run: { font: 'Arial', size: POL_FONT_SIZE },
              paragraph: {
                indent:
                  DESIGN.numbering === 'brackets'
                    ? { left: 720, hanging: 280 }
                    : { left: 720, hanging: 360 }
              }
            }
          }
        ]
      }
    ]
  }
}

function polMakePageProperties(): ISectionPropertiesOptions {
  return {
    page: {
      size: {
        width: POL_PAGE_W_DXA,
        height: POL_PAGE_H_DXA,
        orientation: PageOrientation.PORTRAIT
      },
      margin: {
        top: POL_MARGIN_TOP,
        bottom: POL_MARGIN_BOT,
        left: POL_MARGIN_L,
        right: POL_MARGIN_R,
        header: POL_HEADER_DXA,
        footer: POL_FOOTER_DXA
      }
    }
  }
}

// Capture mode: when enabled, polDownloadBlob stores the blob instead of downloading
// Policy documents are built one at a time: the font sizes above are shared by the whole build
let polBuildChain: Promise<unknown> = Promise.resolve()
function polInTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = polBuildChain.then(work, work)
  polBuildChain = run.catch(() => {})
  return run
}

// Resolves once the file is saved; rejects on cancel or a failed write, so nothing after it
// (exported marks, success toasts) runs for a file that was never written. A policy with a
// folder (set by the converter) saves there without asking; otherwise, or when the folder
// cannot be reached, the Save dialog asks
async function polDownloadBlob(blob: Blob, filename: string, policyId?: string): Promise<void> {
  if (policyId) await savePolicyFile(blob, filename, policyId)
  else await saveFile(blob, filename)
}

async function polLoadLogoAsBuffer(
  logoPath: string
): Promise<{ buffer: ArrayBuffer; width: number; height: number } | null> {
  try {
    const resp = await fetch(`safe-file://${logoPath}`)
    const blob = await resp.blob()
    const buffer = await blob.arrayBuffer()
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

// ---- Section builders ----

function polBuildInsuredSection(data: PolicyExportData): (Paragraph | Table)[] {
  const content: (Paragraph | Table)[] = []

  // Build insured rows as a borderless table: Name (+ country) | As Role + Address
  const tableRows: TableRow[] = []

  if (data.addresses.length > 0) {
    // Sort addresses: by explicit order field first, then by quotation assured order
    const assuredOrder: (string | null | undefined)[] = data.assureds.map(
      (a) => a.entityId || (a as QuotationAssured & { entity_id?: string }).entity_id
    )
    const sortedAddrs = [...data.addresses].sort((a, b) => {
      // If addresses have distinct explicit order, use that
      if (a.order != null && b.order != null && a.order !== b.order) return a.order - b.order
      // Fall back to quotation assured order
      const aIdx = assuredOrder.indexOf(a.entityId)
      const bIdx = assuredOrder.indexOf(b.entityId)
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx
      if (aIdx !== -1) return -1
      if (bIdx !== -1) return 1
      return 0
    })
    for (const addr of sortedAddrs) {
      // Left: entity name – country
      const leftChildren: Paragraph[] = []
      const nameRuns: TextRun[] = [
        new TextRun({
          text: addr.entityName as string,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
      if (addr.country)
        nameRuns.push(
          new TextRun({
            text: ` \u2013 ${addr.country}`,
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000'
          })
        )
      leftChildren.push(
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: nameRuns
        })
      )

      // Right: role only ("As <role>") — the address goes on its own full-width row below
      const rightChildren: Paragraph[] = []
      if (addr.role)
        rightChildren.push(
          new Paragraph({
            spacing: { after: 0, line: 240, lineRule: 'auto' as const },
            children: [
              new TextRun({
                text: `\u201cas ${addr.role}\u201d`,
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
      if (rightChildren.length === 0) rightChildren.push(polEmptyP())

      tableRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: 62, type: WidthType.PERCENTAGE },
              borders: polNoBorders(),
              verticalAlign: VerticalAlign.TOP,
              children: leftChildren
            }),
            new TableCell({
              width: { size: 38, type: WidthType.PERCENTAGE },
              borders: polNoBorders(),
              verticalAlign: VerticalAlign.TOP,
              children: rightChildren
            })
          ]
        })
      )

      // Address as a full-width row (spanning both columns) directly under the insured
      const addrText = addr.addressText || addr.address || ''
      if (addrText) {
        const addrParas: Paragraph[] = []
        const addrLines = addrText.split('\n').filter((l: string) => l.trim())
        for (let li = 0; li < addrLines.length; li++) {
          addrParas.push(
            new Paragraph({
              spacing: { after: 0, line: 240, lineRule: 'auto' as const },
              children: [
                new TextRun({
                  text: addrLines[li].trim(),
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          )
        }
        tableRows.push(
          new TableRow({
            children: [
              new TableCell({
                columnSpan: 2,
                borders: polNoBorders(),
                verticalAlign: VerticalAlign.TOP,
                children: addrParas
              })
            ]
          })
        )
      }
    }
  } else if (data.assureds.length > 0) {
    for (const a of data.assureds) {
      tableRows.push(
        new TableRow({
          children: [
            new TableCell({
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                  children: [
                    new TextRun({
                      text: a.name,
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                })
              ]
            }),
            new TableCell({
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                  children: [
                    new TextRun({
                      text: a.role ? `\u201cas ${a.role}\u201d` : '',
                      size: POL_FONT_SIZE,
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
  }

  if (tableRows.length > 0) {
    content.push(
      new Table({
        width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
        margins: POL_TABLE_MARGINS,
        layout: TableLayoutType.AUTOFIT,
        rows: tableRows
      })
    )
  }

  // "For their respective rights…" follows the insured block directly (no blank line).
  if (polSt(data, 'insuredFooter')) {
    content.push(...polMpTight(polSt(data, 'insuredFooter')))
  }

  // Broker (c/o …) comes just after the footer with a tiny 3pt gap — unless suppressed.
  // Only a broker business has a c/o line: a policy issued to a DIRECT client never shows one
  // (even if a c/o name was typed on the quotation). Customer type not set = legacy, kept as before.
  const brokerName = careOfName(
    data.quotation,
    data.assureds.find((a) => a.role?.toLowerCase().includes('broker'))?.name
  )
  if (brokerName && !data.policy.hideBroker) {
    content.push(polSpacerPts(3))
    content.push(polNpTight(`c/o ${brokerName}`))
  }

  return content
}

/** The vessel's society, as printed */
const polVesselClass = (data: PolicyExportData): string =>
  (data.vessel && data.vesselClassificationNames[data.vessel.id]) ||
  data.vesselInfo.classification ||
  ''

/** The class has its own section: never on War, where it stays with the vessel */
const polHasClassSection = (data: PolicyExportData): boolean =>
  DESIGN.classificationSection &&
  data.quotation.quotationTypeCode !== 'W' &&
  !!polVesselClass(data).trim()

/** "M/V NAME, Bulk Carrier, Panama Flag, Built 1998, GT 9,815, IMO N° 9111357." */
function polVesselSentence(data: PolicyExportData): string {
  const vi = data.vesselInfo
  const id = vesselNumber(vi.imo, vi.registry)
  const cls = polVesselClass(data).trim()
  const parts = [
    `M/V ${vi.name.toUpperCase()}`,
    vi.typeName || vi.type,
    vi.flag && `${vi.flag} Flag`,
    vi.built && `Built ${vi.built}`,
    vi.rebuilt && `Rebuilt ${vi.rebuilt}`,
    vi.gt && `GT ${Number(vi.gt).toLocaleString('en-US')}`,
    id.value && `${/imo/i.test(id.label) ? 'IMO N°' : id.label} ${id.value}`,
    cls && !polHasClassSection(data) && `Class: ${cls}`
  ]
  return `${parts.filter(Boolean).join(', ')}.`
}

function polBuildVesselTable(data: PolicyExportData): Table {
  const vi = data.vesselInfo
  const rows: [string, string][] = [
    ['Vessel Name', vi.name.toUpperCase()],
    ['Vessel Type', vi.type || '-'],
    ['Flag', vi.flag || '-'],
    [
      'Year Built',
      vi.built ? (vi.rebuilt ? `${vi.built} - Rebuilt: ${vi.rebuilt}` : String(vi.built)) : '-'
    ],
    ['GT', vi.gt ? Number(vi.gt).toLocaleString() : '-'],
    [vesselNumber(vi.imo, vi.registry).label, vesselNumber(vi.imo, vi.registry).value || '-'],
    ...(polHasClassSection(data)
      ? []
      : [['Classification', polVesselClass(data) || '-'] as [string, string]])
  ]
  // Call sign is intentionally omitted from policy documents — it only appears on blue cards.

  const labelW = Math.round(POL_BODY_INNER_W * 0.25)
  const sepW = Math.round(POL_BODY_INNER_W * 0.05)
  const valW = POL_BODY_INNER_W - labelW - sepW

  return new Table({
    width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
    margins: POL_TABLE_MARGINS,
    layout: TableLayoutType.FIXED,
    columnWidths: [labelW, sepW, valW],
    rows: rows.map(
      ([label, value]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: labelW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                })
              ]
            }),
            new TableCell({
              width: { size: sepW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: ':', size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
                  ]
                })
              ]
            }),
            new TableCell({
              width: { size: valW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: value,
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000',
                      bold: true
                    })
                  ]
                })
              ]
            })
          ]
        })
    )
  })
}

function polBuildPeriodSection(data: PolicyExportData): (Paragraph | Table)[] {
  const { inceptionDate, inceptionTime, expiryDate, expiryTime, timezone } = data.policy
  const labelW = Math.round(POL_BODY_INNER_W * 0.1)
  const dateW = Math.round(POL_BODY_INNER_W * 0.3)
  const timeTzW = POL_BODY_INNER_W - labelW - dateW

  const makeCell = (text: string, bold = false): TableCell =>
    new TableCell({
      width: { size: 0, type: WidthType.AUTO },
      borders: polNoBorders(),
      children: [
        new Paragraph({
          children: [
            new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000', bold })
          ]
        })
      ]
    })

  const fmtTimeTz = (time: string | null | undefined, tz: string | null | undefined): string => {
    const parts = [polFormatTime(time), tz || ''].filter(Boolean)
    return parts.join(' ')
  }

  return [
    new Table({
      width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
      margins: POL_TABLE_MARGINS,
      layout: TableLayoutType.FIXED,
      columnWidths: [labelW, dateW, timeTzW],
      rows: [
        new TableRow({
          children: [
            makeCell('From'),
            makeCell(polFormatDateUS(inceptionDate)),
            makeCell(fmtTimeTz(inceptionTime, timezone))
          ]
        }),
        new TableRow({
          children: [
            makeCell('To'),
            makeCell(polFormatDateUS(expiryDate)),
            makeCell(fmtTimeTz(expiryTime, timezone))
          ]
        })
      ]
    })
  ]
}

function polBuildPeriodParagraphs(data: PolicyExportData): (Paragraph | Table)[] {
  const { inceptionDate, inceptionTime, expiryDate, expiryTime, timezone } = data.policy
  const labelW = Math.round(POL_BODY_INNER_W * 0.08)
  const dateW = Math.round(POL_BODY_INNER_W * 0.33)
  const timeW = POL_BODY_INNER_W - labelW - dateW
  const pCell = (text: string, w: number): TableCell =>
    new TableCell({
      width: { size: w, type: WidthType.DXA },
      borders: polNoBorders(),
      children: [
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
        })
      ]
    })
  return [
    new Table({
      width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
      margins: POL_TABLE_MARGINS,
      layout: TableLayoutType.FIXED,
      columnWidths: [labelW, dateW, timeW],
      rows: [
        new TableRow({
          children: [
            pCell('From', labelW),
            pCell(polFormatDateUS(inceptionDate), dateW),
            pCell(`${polFormatTime(inceptionTime)} ${timezone || ''}`.trim(), timeW)
          ]
        }),
        new TableRow({
          children: [
            pCell('To', labelW),
            pCell(polFormatDateUS(expiryDate), dateW),
            pCell(`${polFormatTime(expiryTime)} ${timezone || ''}`.trim(), timeW)
          ]
        })
      ]
    })
  ]
}

/** Period for endorsement DA/CA: from endorsement effective date to policy expiry */
function polBuildEndorsementPeriod(
  effectiveDate: string,
  data: PolicyExportData
): (Paragraph | Table)[] {
  const { expiryDate, expiryTime, timezone } = data.policy
  const labelW = Math.round(POL_BODY_INNER_W * 0.08)
  const dateW = Math.round(POL_BODY_INNER_W * 0.33)
  const timeW = POL_BODY_INNER_W - labelW - dateW
  const pCell = (text: string, w: number): TableCell =>
    new TableCell({
      width: { size: w, type: WidthType.DXA },
      borders: polNoBorders(),
      children: [
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
        })
      ]
    })
  return [
    new Table({
      width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
      margins: POL_TABLE_MARGINS,
      layout: TableLayoutType.FIXED,
      columnWidths: [labelW, dateW, timeW],
      rows: [
        new TableRow({
          children: [
            pCell('From', labelW),
            pCell(polFormatDateUS(effectiveDate), dateW),
            pCell(`${polFormatTime(data.policy.inceptionTime)} ${timezone || ''}`.trim(), timeW)
          ]
        }),
        new TableRow({
          children: [
            pCell('To', labelW),
            pCell(polFormatDateUS(expiryDate), dateW),
            pCell(`${polFormatTime(expiryTime)} ${timezone || ''}`.trim(), timeW)
          ]
        })
      ]
    })
  ]
}

/** Columns of a list with dashes: the dash, the reference or amount, then the text */
const POL_DASH_W = 280
const polRefW = (): number => Math.round((1400 * POL_FONT_SIZE) / 18)
function polDashCell(empty = false): TableCell {
  return new TableCell({
    width: { size: POL_DASH_W, type: WidthType.DXA },
    borders: polNoBorders(),
    children: [
      new Paragraph({
        indent: { left: 40 },
        children: [
          new TextRun({
            text: empty ? '' : '-',
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000'
          })
        ]
      })
    ]
  })
}

function polBuildConditionsSection(data: PolicyExportData): (Paragraph | Table)[] {
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const content: (Paragraph | Table)[] = []

  if (isPiLike(typeCode)) {
    // FD&D conditions are custom (no Section B numbering): their name on the left, as the quotation
    const isFdd = typeCode === 'F'
    const selectedClauses = data.allClauses.filter((c) => data.selectedClauseIds.includes(c.id))
    if (polSt(data, 'conditionsIntro')) content.push(...polMp(polSt(data, 'conditionsIntro')))
    if (selectedClauses.length > 0) {
      const dashes = DESIGN.listDashes && !isFdd
      const dashW = dashes ? POL_DASH_W : 0
      const clauseRefW = dashes ? polRefW() : Math.round(POL_BODY_INNER_W * 0.32)
      const clauseDescW = POL_BODY_INNER_W - clauseRefW - dashW
      content.push(
        new Table({
          width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
          margins: POL_TABLE_MARGINS,
          layout: TableLayoutType.FIXED,
          columnWidths: [...(dashes ? [dashW] : []), clauseRefW, clauseDescW],
          rows: selectedClauses.map((c) => {
            const desc =
              (data.policy.selectedAlternativeId
                ? data.clauseOverrides[`${c.id}::${data.policy.selectedAlternativeId}`]
                : undefined) ||
              data.clauseOverrides[c.id] ||
              c.description
            const clauseDesc = desc ? ` \u2013 ${desc}` : ''
            const displayName = (c.name || '')
              .replace(/^Section\s*B\s*Cl\.?\s*\d+\s*[-\u2013\u2014]?\s*/i, '')
              .trim()
            const rightText = isFdd
              ? desc || ''
              : displayName
                ? `${displayName}${clauseDesc}`
                : desc || ''
            return new TableRow({
              children: [
                ...(dashes ? [polDashCell()] : []),
                new TableCell({
                  width: { size: clauseRefW, type: WidthType.DXA },
                  borders: polNoBorders(),
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: isFdd
                            ? c.name || `Cl.${c.clauseNumber}`
                            : `Section B Cl.${dashes ? ' ' : ''}${c.clauseNumber}`,
                          size: POL_FONT_SIZE,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                }),
                new TableCell({
                  width: { size: clauseDescW, type: WidthType.DXA },
                  borders: polNoBorders(),
                  children: [
                    new Paragraph({
                      alignment: dashes ? AlignmentType.JUSTIFIED : undefined,
                      children: [
                        new TextRun({
                          text: rightText,
                          size: POL_FONT_SIZE,
                          font: 'Arial',
                          color: '000000'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          })
        })
      )
    }
    if (data.additionalClauses.length > 0) {
      content.push(polEmptyP())
      for (const ac of data.additionalClauses) {
        const def = data.allAdditionalClauses.find((a) => a.id === ac.piAdditionalClauseId)
        const code = def?.code || ''
        const text = ac.customText || def?.text || ''
        if (!text) continue
        content.push(
          new Paragraph({
            numbering: { reference: 'dash-bullet', level: 0 },
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: polListAfter() },
            children: [
              ...(code
                ? [
                    new TextRun({
                      text: decodeHtmlEntities(code) + ' - ',
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                : []),
              new TextRun({
                text: decodeHtmlEntities(text),
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
      }
    }
  } else if (typeCode === 'H') {
    polBuildHullConditionsContent(data, content)
  } else if (typeCode === 'W') {
    polBuildWarConditionsContent(data, content)
  }

  return content
}

function polBuildHullConditionsContent(
  data: PolicyExportData,
  content: (Paragraph | Table)[]
): void {
  const hc = data.hullConditions
  const ha = data.hullAdditionalConditions
  const dAlts = data.hullAlternatives
  // Use selectedAlternativeId, or auto-select first non-IV alt if only one exists
  let altId = data.policy.selectedAlternativeId || null
  if (!altId && dAlts.length === 1) altId = dAlts[0].id
  if (!altId && dAlts.length > 1) {
    // If there's a selected alternative stored on the quotation, use that
    // Quotation has no such field today, so this reads undefined (kept as is)
    const qAltId = (data.quotation as Quotation & { selectedAlternativeId?: string | null })
      .selectedAlternativeId
    if (qAltId && dAlts.some((a) => a.id === qAltId)) altId = qAltId
  }
  const currency = data.quotation.premiumCurrency || 'USD'
  if (hc.length === 0 && ha.length === 0) return

  const dashes = DESIGN.listDashes
  const condCol1W = dashes ? polRefW() : Math.round(POL_BODY_INNER_W * 0.2)
  const condCol2W = POL_BODY_INNER_W - condCol1W - (dashes ? POL_DASH_W : 0)

  // Resolve amount: check vesselAmounts for this vessel first, then the condition itself, then any sibling
  const policyVesselId = data.vessel?.id || null
  const resolveAmount = (qc: (typeof hc)[0]): number | null | undefined => {
    if (policyVesselId && qc.vesselAmounts && qc.vesselAmounts[policyVesselId] != null) {
      return qc.vesselAmounts[policyVesselId]
    }
    if (qc.amount != null) return qc.amount
    const sibling = hc.find(
      (c) => c.hullConditionId === qc.hullConditionId && c.id !== qc.id && c.amount != null
    )
    return sibling?.amount
  }

  const makeCondTable = (conds: typeof hc): Table =>
    new Table({
      width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
      margins: POL_TABLE_MARGINS,
      layout: TableLayoutType.FIXED,
      columnWidths: [...(dashes ? [POL_DASH_W] : []), condCol1W, condCol2W],
      rows: conds
        .map((qc) => {
          const def = data.allHullConditions.find((c) => c.id === qc.hullConditionId)
          if (!def) return null
          let text = qc.textOverride || def.text
          const amount = resolveAmount(qc)
          if (def.hasAmount && amount != null) {
            if (def.amountPlaceholder && text.includes(def.amountPlaceholder)) {
              const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              text = text.replace(new RegExp(escaped, 'g'), polFormatCurrency(amount, currency))
            } else if (!text.includes('{amount}')) {
              // Placeholder not present in the text — append the amount (mirrors the quotation
              // export) so conditions like "Deductible of" still show their value in the policy.
              text = text.trimEnd() + ' ' + polFormatCurrency(amount, currency)
            }
          }
          // Issue 3: resolve generic {currency} and {amount} placeholders
          text = text
            .replace(new RegExp(`\\{currency\\}\\s*${currency}`, 'gi'), currency)
            .replace(/\{currency\}/g, currency)
            .replace(/\{amount\}/g, amount != null ? polFormatCurrency(amount, currency) : '')
          return new TableRow({
            children: [
              ...(dashes ? [polDashCell()] : []),
              new TableCell({
                width: { size: condCol1W, type: WidthType.DXA },
                borders: polNoBorders(),
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: decodeHtmlEntities(`Cl. ${def.conditionNumber}`),
                        size: POL_FONT_SIZE,
                        font: 'Arial',
                        color: '000000'
                      })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: condCol2W, type: WidthType.DXA },
                borders: polNoBorders(),
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: decodeHtmlEntities(text),
                        size: POL_FONT_SIZE,
                        font: 'Arial',
                        color: '000000'
                      })
                    ]
                  })
                ]
              })
            ]
          })
        })
        .filter(Boolean) as TableRow[]
    })

  // Helper: get which hull clause a condition belongs to
  const getCondClauseId = (qc: (typeof hc)[0]): string | null => {
    const def = data.allHullConditions.find((c) => c.id === qc.hullConditionId)
    return def?.hullClauseId || null
  }
  const ivClauseId = data.quotation.ivClauseId || null

  // Dedup helper: merge alt-specific + null, prefer alt-specific
  const dedupConds = (conds: typeof hc): QuotationHullCondition[] => {
    const seen = new Map<string, (typeof hc)[0]>()
    // Alt-specific first
    for (const c of conds.filter((x) => x.alternativeId)) {
      seen.set(c.hullConditionId, c)
    }
    // Then null-scoped (only if not already present)
    for (const c of conds.filter((x) => !x.alternativeId)) {
      if (!seen.has(c.hullConditionId)) seen.set(c.hullConditionId, c)
    }
    return Array.from(seen.values()).sort((a, b) => {
      const da = data.allHullConditions.find((c) => c.id === a.hullConditionId)
      const db = data.allHullConditions.find((c) => c.id === b.hullConditionId)
      return parseFloat(da?.conditionNumber || '0') - parseFloat(db?.conditionNumber || '0')
    })
  }

  const selectedAlt = altId ? dAlts.find((a) => a.id === altId) : null
  const ivOn = !!(data.quotation.ivEnabled && ivClauseId)

  // ---- Additional + custom conditions (one shared order) ----
  const filteredHa = altId
    ? (() => {
        const ownAddls = ha.filter((qa) => qa.alternativeId === altId)
        const nullAddls = ha.filter((qa) => !qa.alternativeId)
        const merged = [...ownAddls]
        for (const nc of nullAddls) {
          if (!merged.some((c) => c.hullAdditionalConditionId === nc.hullAdditionalConditionId))
            merged.push(nc)
        }
        return merged
      })()
    : ha

  // Active hull clauses for this policy — used to hide orphaned additional conditions
  // (linked only to clauses no active alternative/IV uses), mirroring the quotation export.
  const activeClauseIds: string[] = []
  if (selectedAlt) activeClauseIds.push(selectedAlt.hullClauseId)
  else if (dAlts.length > 1) activeClauseIds.push(...dAlts.map((a) => a.hullClauseId))
  else {
    const sc = dAlts[0]?.hullClauseId || data.quotation.hullClauseId
    if (sc) activeClauseIds.push(sc)
  }
  if (ivOn && ivClauseId) activeClauseIds.push(ivClauseId)

  const visibleHa = filteredHa.filter((qa) => {
    const def = data.allHullAdditionalConditions.find((c) => c.id === qa.hullAdditionalConditionId)
    if (!def) return false
    const linked = def.hullClauseIds || []
    // No links = applies to all; links present = keep only if at least one matches an active clause
    return linked.length === 0 || linked.some((id) => activeClauseIds.includes(id))
  })

  // Merge additional + custom conditions by the shared order_index so they interleave
  // as bullets (matching the quotation export), instead of a separate trailing block.
  type MergedAddl =
    | { order: number; kind: 'addl'; qa: (typeof visibleHa)[number] }
    | { order: number; kind: 'custom'; cc: PolicyExportData['hullCustomConditions'][number] }
  const mergedAddl: MergedAddl[] = [
    ...visibleHa.map((qa) => ({ order: qa.order ?? 0, kind: 'addl' as const, qa })),
    ...data.hullCustomConditions.map((cc) => ({
      order: cc.order ?? 0,
      kind: 'custom' as const,
      cc
    }))
  ].sort((a, b) => a.order - b.order)

  // With an IV section, an additional condition linked only to the H&M clause belongs under
  // Hull and Machinery, one linked only to the IV clause under Increased Value; unlinked,
  // both-linked and custom conditions go under "Applicable to both sections" (as the quotation)
  const mainClauseForAddl = selectedAlt?.hullClauseId || dAlts[0]?.hullClauseId || null
  const addlSection = (it: MergedAddl): 'hm' | 'iv' | 'both' => {
    if (!ivOn || it.kind === 'custom') return 'both'
    const def = data.allHullAdditionalConditions.find(
      (c) => c.id === it.qa.hullAdditionalConditionId
    )
    const ids = def?.hullClauseIds || []
    const onMain = !!mainClauseForAddl && ids.includes(mainClauseForAddl)
    const onIv = !!ivClauseId && ids.includes(ivClauseId)
    if (onMain && !onIv) return 'hm'
    if (onIv && !onMain) return 'iv'
    return 'both'
  }
  const renderAddl = (items: MergedAddl[]): Paragraph[] => {
    const paras: Paragraph[] = []
    for (const it of items) {
      if (it.kind === 'addl') {
        const qa = it.qa
        const def = data.allHullAdditionalConditions.find(
          (c) => c.id === qa.hullAdditionalConditionId
        )
        if (!def) continue
        let condText = qa.textOverride || def.text
        if (def.hasAmount && def.amountPlaceholder && qa.amount != null) {
          const escaped = def.amountPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          condText = condText.replace(
            new RegExp(escaped, 'g'),
            polFormatCurrency(qa.amount, currency)
          )
        }
        condText = condText
          .replace(/\{currency\}/g, currency)
          .replace(/\{amount\}/g, qa.amount != null ? polFormatCurrency(qa.amount, currency) : '')
        paras.push(...polMpBullet(condText))
      } else {
        const cc = it.cc
        paras.push(...polMpBullet(cc.title ? `${cc.title} — ${cc.text}` : cc.text))
      }
    }
    return paras
  }
  const pushAddl = (items: MergedAddl[]): void => {
    const paras = renderAddl(items)
    if (paras.length === 0) return
    content.push(polEmptyP())
    content.push(...paras)
  }

  // Conditions of one clause, alt-specific rows winning over shared ones
  const clauseConds = (
    clauseId: string | null | undefined,
    alt?: { id: string } | null
  ): QuotationHullCondition[] =>
    dedupConds(
      hc
        .filter((qc) => (clauseId ? getCondClauseId(qc) === clauseId : true))
        .filter((qc) => !qc.alternativeId || !alt || qc.alternativeId === alt.id)
    )

  if (selectedAlt || (dAlts.length <= 1 && ivOn)) {
    // === One alternative: main clause, then IV as its own section ===
    const mainClauseId = selectedAlt?.hullClauseId || dAlts[0]?.hullClauseId || null
    const clause = mainClauseId
      ? data.hullClauses.find((c) => c.id === mainClauseId)
      : data.quotation.hullClauseId
        ? data.hullClauses.find((c) => c.id === data.quotation.hullClauseId)
        : null
    const effMainId = mainClauseId || data.quotation.hullClauseId || null

    // Main clause conditions (not IV)
    const dedupedMain = dedupConds(
      hc
        .filter((qc) => {
          const clauseId = getCondClauseId(qc)
          return clauseId === effMainId || (!clauseId && !ivClauseId)
        })
        .filter((qc) => !qc.alternativeId || !selectedAlt || qc.alternativeId === selectedAlt.id)
    )

    // "Hull and Machinery" sub-heading when IV exists
    if (ivOn) {
      content.push(polBupTight('Hull and Machinery'))
      content.push(polEmptyP())
    }
    if (clause) {
      content.push(polNpTight(decodeHtmlEntities(clause.description || clause.name)))
      content.push(polEmptyP())
    }
    if (dedupedMain.length > 0) content.push(makeCondTable(dedupedMain))

    if (ivOn) {
      pushAddl(mergedAddl.filter((it) => addlSection(it) === 'hm'))
      // IV conditions (separate section)
      const dedupedIV = clauseConds(ivClauseId, selectedAlt)
      const ivClause = data.hullClauses.find((c) => c.id === ivClauseId)
      content.push(polEmptyP())
      content.push(polBupTight('Increased Value'))
      content.push(polEmptyP())
      if (ivClause) {
        content.push(polNpTight(decodeHtmlEntities(ivClause.description || ivClause.name)))
        content.push(polEmptyP())
      }
      if (dedupedIV.length > 0) content.push(makeCondTable(dedupedIV))
      pushAddl(mergedAddl.filter((it) => addlSection(it) === 'iv'))
      const both = mergedAddl.filter((it) => addlSection(it) === 'both')
      if (renderAddl(both).length > 0) {
        content.push(polEmptyP())
        content.push(polBupTight('Applicable to both sections:'))
        pushAddl(both)
      }
      return
    }
  } else if (dAlts.length > 1) {
    // Legacy policy with no recorded alternative: every alternative with its own clause's
    // conditions only
    for (let i = 0; i < dAlts.length; i++) {
      const alt = dAlts[i]
      const clause = data.hullClauses.find((c) => c.id === alt.hullClauseId)
      const altMerged = clauseConds(alt.hullClauseId, alt)
      content.push(polBupTight(`Alternative ${i + 1}`))
      content.push(polEmptyP())
      if (clause) {
        content.push(polNpTight(decodeHtmlEntities(clause.description || clause.name)))
        content.push(polEmptyP())
      }
      if (altMerged.length > 0) content.push(makeCondTable(altMerged))
      content.push(polEmptyP())
    }
  } else {
    // No alternatives: the quotation's hull clause, its conditions only
    const singleAlt = dAlts[0]
    const clauseId = singleAlt?.hullClauseId || data.quotation.hullClauseId || null
    const selectedClause = clauseId ? data.hullClauses.find((c) => c.id === clauseId) : null
    if (selectedClause) {
      content.push(
        polNpTight(decodeHtmlEntities(selectedClause.description || selectedClause.name))
      )
      content.push(polEmptyP())
    }
    const conds = clauseConds(clauseId, singleAlt)
    if (conds.length > 0) content.push(makeCondTable(conds))
  }

  // No IV section: additional + custom conditions as one list after the conditions
  pushAddl(mergedAddl)
}

function polBuildWarConditionsContent(
  data: PolicyExportData,
  content: (Paragraph | Table)[]
): void {
  const wc = data.warConditions
  if (wc.length === 0) return

  const resolveWarText = (text: string): string => {
    if (!data.warSettings) return text
    return text
      .replace(/\{jwla_code\}/g, data.warSettings.jwlaCode)
      .replace(/\{jwla_date\}/g, data.warSettings.jwlaDate)
      .replace(/\{tc_text\}/g, data.warSettings.tcText)
  }

  for (const qc of wc) {
    const def = data.allWarConditions.find((c) => c.id === qc.warConditionId)
    if (!def) continue
    content.push(polBulletP(decodeHtmlEntities(resolveWarText(qc.textOverride || def.text))))
  }
  // The T&C version is NOT repeated under the conditions: the policy's closing sentence names it
  // ("The said Vessel is covered subject to {tc_text} - {jwla_code}")
}

/** Hull agreed value of this policy: the agreed-value option chosen in the converter, else the
 *  chosen alternative's own agreed value (single-vessel quotes, as the quotation shows it), else
 *  the vessel's, else the quotation's. Currency follows the same source. */
function polHullAgreedValue(data: PolicyExportData): {
  amount: number | null | undefined
  currency: string | null
} {
  const opt = data.policy.selectedAgreedValueOptionId
    ? data.agreedValueOptions.find((o) => o.id === data.policy.selectedAgreedValueOptionId)
    : null
  if (opt) return { amount: opt.amount, currency: opt.currency || null }
  const alt = data.policy.selectedAlternativeId
    ? data.hullAlternatives.find((a) => a.id === data.policy.selectedAlternativeId)
    : null
  if (alt && alt.agreedValue != null && data.quotationVessels.length <= 1)
    return { amount: alt.agreedValue, currency: alt.agreedValueCurrency || null }
  if (data.vessel?.agreedValue != null)
    return { amount: data.vessel.agreedValue, currency: data.vessel.agreedValueCurrency || null }
  return { amount: data.quotation.agreedValue, currency: null }
}

function polBuildValueSection(data: PolicyExportData): (Paragraph | Table)[] {
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const content: (Paragraph | Table)[] = []

  if (isPiLike(typeCode)) {
    // Resolve LOL amount: selected LOL option → selected PI alternative → quotation
    let resolvedLolAmount = data.quotation.limitOfLiabilityAmount
    let resolvedLolCurrency = data.quotation.limitOfLiabilityCurrency || 'USD'
    if (data.policy.selectedLolOptionId && data.lolOptions.length > 0) {
      const selLol = data.lolOptions.find((o) => o.id === data.policy.selectedLolOptionId)
      if (selLol) {
        resolvedLolAmount = selLol.amount
        resolvedLolCurrency = selLol.currency || resolvedLolCurrency
      }
    } else if (
      data.piAlternatives.length > 0 &&
      data.policy.selectedAlternativeId &&
      data.piAlternatives.find((a) => a.id === data.policy.selectedAlternativeId)?.lolAmount != null
    ) {
      const selAlt = data.piAlternatives.find((a) => a.id === data.policy.selectedAlternativeId)!
      resolvedLolAmount = selAlt.lolAmount!
      if (selAlt.lolCurrency) resolvedLolCurrency = selAlt.lolCurrency
    } else if (
      data.vessel &&
      data.quotation.limitOfLiabilityVesselAmounts?.[data.vessel.id] != null
    ) {
      // Fleet quotation with a per-vessel limit — this policy covers just this vessel
      resolvedLolAmount = data.quotation.limitOfLiabilityVesselAmounts[data.vessel.id]
    }

    // Amount rendered with its wording in parentheses, e.g. "50,000,000 (US Dollars Fifty Million Only)"
    const lolAmountWithWords =
      resolvedLolAmount != null
        ? `${polFormatAmountOnly(resolvedLolAmount)} (${polWords(resolvedLolAmount, resolvedLolCurrency)})`
        : '___'
    let lolText = ''
    if (data.quotation.limitOfLiabilityText) {
      const rawLol = decodeHtmlEntities(data.quotation.limitOfLiabilityText)
      lolText = (polIsHtml(rawLol) ? polHtmlToLines(rawLol) : rawLol)
        .replace(/\{amount\}/g, lolAmountWithWords)
        .replace(/\{currency\}/g, resolvedLolCurrency)
    } else if (polSt(data, 'limitOfLiabilityDefaultText') && resolvedLolAmount != null) {
      // Preserve paragraph breaks (e.g. the "Under no circumstances…" sentence sits in its own
      // <p>) — htmlToPlainText uses textContent which would otherwise concatenate them.
      lolText = htmlToPlainText(
        polSt(data, 'limitOfLiabilityDefaultText')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/p>/gi, '\n')
      )
        .replace(/\{amount\}/g, lolAmountWithWords)
        .replace(/\{currency\}/g, resolvedLolCurrency)
    } else if (resolvedLolAmount != null) {
      lolText = `${polFormatCurrency(resolvedLolAmount, resolvedLolCurrency)} (${polWords(resolvedLolAmount, resolvedLolCurrency)}) all claims in the aggregate.`
    }
    // Layout matches the quotation export: intro → sub-limits → "Under no circumstances…", each
    // block separated by exactly ONE blank line; sub-limit lines are a tight group (no gap).
    const subLimitParas = data.subLimits.map(
      (sl) =>
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: [
            new TextRun({
              text: sl.text
                .replace(/\{amount\}/g, polFormatAmountOnly(sl.amount))
                .replace(/\{currency\}/g, sl.currency || 'USD'),
              size: POL_FONT_SIZE,
              font: 'Arial',
              color: '000000'
            })
          ]
        })
    )
    const lolParas = (text: string): Paragraph[] =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => polNp(l))
    const pushBlock = (paras: Paragraph[]): void => {
      if (paras.length === 0) return
      if (content.length > 0) content.push(polEmptyP())
      content.push(...paras)
    }
    const cleanLol = lolText.replace(/[ \t]{2,}/g, ' ').trim()
    if (cleanLol.includes('{sub_limits}')) {
      const [before, ...rest] = cleanLol.split('{sub_limits}')
      pushBlock(lolParas(before))
      pushBlock(subLimitParas)
      pushBlock(lolParas(rest.join(' ')))
    } else {
      // The closing "Under no circumstances…" sentence stays last, after any sub-limits
      const underNo = cleanLol.match(/(Under\s+no\s+circumstances[\s\S]*)/i)
      const intro = underNo ? cleanLol.substring(0, underNo.index).trim() : cleanLol
      pushBlock(lolParas(intro))
      pushBlock(subLimitParas)
      if (underNo) pushBlock(lolParas(underNo[1]))
      else if (subLimitParas.length > 0)
        pushBlock([
          polNp(
            'Under no circumstances is the Combined Single Limit detailed above to be exceeded.'
          )
        ])
    }
  } else if (typeCode === 'H') {
    const hav = polHullAgreedValue(data)
    const vesselCur = hav.currency || data.vessel?.agreedValueCurrency || null
    const hmCurrency = vesselCur || data.quotation.agreedValueCurrency || 'USD'
    const ivCurrency = vesselCur || data.quotation.ivCurrency || hmCurrency
    const hmItems = data.hullAgreedValueItems.filter((it) => (it.section || 'hm') === 'hm')
    const ivItems = data.quotation.ivEnabled
      ? data.hullAgreedValueItems.filter((it) => it.section === 'iv')
      : []
    // Converter's agreed-value option / alternative / vessel / quotation (polHullAgreedValue)
    const vesselAgreedValue = hav.amount
    const vesselIvValue =
      data.vessel?.ivValue != null ? data.vessel.ivValue : data.quotation.ivValue

    if (data.quotation.ivEnabled && vesselIvValue != null) {
      // Section A / Section B format
      if (vesselAgreedValue != null) {
        content.push(
          polBp(
            `Section A: ${polFormatCurrency(vesselAgreedValue, hmCurrency)} (${polWords(vesselAgreedValue, hmCurrency)})`
          )
        )
      }
      if (hmItems.length > 0) {
        for (const it of hmItems) content.push(polNp(decodeHtmlEntities(it.text)))
      }
      content.push(polEmptyP())
      content.push(
        polBp(
          `Section B: ${polFormatCurrency(vesselIvValue, ivCurrency)} (${polWords(vesselIvValue, ivCurrency)})`
        )
      )
      if (ivItems.length > 0) {
        for (const it of ivItems) content.push(polNp(decodeHtmlEntities(it.text)))
      }
    } else {
      // Single value format (no IV)
      if (vesselAgreedValue != null) {
        content.push(
          (DESIGN.boldSums ? polBp : polNp)(
            `${polFormatCurrency(vesselAgreedValue, hmCurrency)} (${polWords(vesselAgreedValue, hmCurrency)})`
          )
        )
      }
      if (hmItems.length > 0) {
        content.push(polEmptyP())
        for (const it of hmItems) content.push(polNp(decodeHtmlEntities(it.text)))
      }
    }
  } else if (typeCode === 'W') {
    const wCurrency = data.quotation.agreedValueCurrency || 'USD'
    if (data.quotation.warExcessEnabled) {
      const vIsS2Only = Boolean(data.quotation.warSection2Only)

      const vesselAV = data.vessel?.agreedValue ?? data.quotation.agreedValue ?? 0
      const sec2Amt = data.vessel?.warExcessAmount ?? data.quotation.warExcessAmount ?? 0
      if (vIsS2Only) {
        // Section 2 only: "USD X in excess of USD Y primary war P&I risks"
        content.push(
          polNp(
            `${polFormatCurrency(sec2Amt, wCurrency)} in excess of ${polFormatCurrency(vesselAV, wCurrency)} primary war P&I risks.`
          )
        )
      } else {
        content.push(polBp('Section 1'))
        content.push(
          polNpTight(`${polFormatCurrency(vesselAV, wCurrency)} (${polWords(vesselAV, wCurrency)})`)
        )
        content.push(polEmptyP())
        content.push(polBp('Section 2'))
        content.push(
          polNpTight(`${polFormatCurrency(sec2Amt, wCurrency)} (${polWords(sec2Amt, wCurrency)})`)
        )
      }
      // Combined limit: Sections 1 + 2 only (not Section-2-only cover); default text when blank
      if (!vIsS2Only) {
        content.push(polEmptyP())
        content.push(
          polNp(
            warSectionTexts(data.quotation, data.warSettings).combinedLimit.replace(
              /\{amount\}/g,
              polFormatCurrency(sec2Amt, wCurrency)
            )
          )
        )
      }
    } else {
      const warAV = data.vessel?.agreedValue ?? data.quotation.agreedValue
      if (warAV != null) {
        content.push(
          polAmountWordsP(
            polFormatCurrency(warAV, wCurrency),
            polWords(warAV, wCurrency),
            DESIGN.boldSums
          )
        )
      }
    }
  }

  return content
}

function polGetValueSectionTitle(typeCode: string | undefined): string {
  switch (typeCode) {
    case 'P':
      return 'Limit of Liability'
    case 'H':
      return 'Agreed Insured Value'
    case 'W':
      return 'Sum Insured'
    default:
      return 'Limit of Liability'
  }
}

// Section-order key for the generic value/limit section (mirrors quotationSettingsConstants keys)
function polGetValueSectionKey(typeCode: string | undefined): string {
  switch (typeCode) {
    case 'H':
      return 'agreedValue'
    case 'W':
      return 'sumInsured'
    case 'C':
      return 'insuredValue'
    default:
      return 'liability'
  }
}

// Section-order key for the conditions section, per type
function polGetConditionsKey(typeCode: string | undefined): string {
  switch (typeCode) {
    case 'H':
      return 'hullConditions'
    case 'W':
      return 'warConditions'
    case 'C':
      return 'cargoConditions'
    default:
      return 'conditions'
  }
}

// Resolve the section order for a policy: per-policy saved order → policy-settings default
// (per type) → hardcoded default. Any missing hardcoded keys and custom sections are appended.
function resolvePolicySectionOrder(data: PolicyExportData, settingsDefault?: string[]): string[] {
  const typeCode = data.quotation.quotationTypeCode || 'P'
  // A policy signed before the design existed keeps the order it was signed with
  const hardcoded = data.frozen?.exportSettings?.design
    ? getDefaultPolicySectionOrder(typeCode)
    : getDefaultSectionOrder(typeCode)
  const def = settingsDefault && settingsDefault.length > 0 ? settingsDefault : hardcoded
  const saved = data.policy.sectionOrder
  // Sections missing from a saved order go after their default predecessor, not at the end
  const order = addMissingSections(
    Array.isArray(saved) && saved.length > 0 ? [...saved] : [...def],
    hardcoded
  )
  for (const cs of data.customSections) {
    const key = `custom:${cs.id}`
    if (!order.includes(key)) order.push(key)
  }
  return order
}

function polBuildTradingSection(data: PolicyExportData): (Paragraph | Table)[] {
  const content: (Paragraph | Table)[] = []
  const wq = data.quotation
  // Gap before a numbered item: the first one is set apart by a blank line, like the intro and
  // the excluded countries above it; the items themselves keep the small list gap
  let listStarted = false
  const itemSpacing = {
    before: DESIGN.blankLines ? 60 : 0,
    after: DESIGN.blankLines ? 40 : polParaAfter(),
    line: 240,
    lineRule: 'auto' as const
  }
  // The paragraphs are named the way they are numbered
  const ref = (text: string): string =>
    DESIGN.numbering === 'brackets'
      ? text.replace(/\b[Pp]aragraph (\d+)\b/g, 'Paragraph ($1)')
      : text
  const pushListGap = (): void => {
    // Without blank lines every item keeps the paragraph gap on its own
    if (listStarted && DESIGN.blankLines) content.push(polSpacerPts(3))
    else if (!listStarted && content.length > 0) content.push(polEmptyP())
    listStarted = true
  }
  const excCountries = data.excludedCountries.filter((c) => c.listType === 'excluded')
  const ddqCountries = data.excludedCountries.filter((c) => c.listType === 'ddq')

  // Per-vessel trading intro: find the intro scoped to this vessel, falling back to quotation-level intro
  const policyVesselQvId = data.vessel?.id || null
  const perVesselIntro = policyVesselQvId
    ? (data.tradingIntros || []).find(
        (ti) => ti.vesselScope && ti.vesselScope.includes(policyVesselQvId)
      )
    : null
  const effectiveIntro = perVesselIntro ? perVesselIntro.text : wq.tradingWarrantyIntro
  if (effectiveIntro) content.push(...polMpUniform(effectiveIntro))
  if (wq.tradingCustomMode && wq.tradingCustomWording) {
    content.push(polEmptyP())
    content.push(...polMp(wq.tradingCustomWording))
  } else {
    if (wq.tradingCustomText) {
      content.push(polEmptyP())
      content.push(...polMpTight(wq.tradingCustomText))
    }
    if (wq.tradingShowExcluded !== false && excCountries.length > 0) {
      content.push(polEmptyP())
      content.push(polNpTight(`Excluding ${polList(excCountries.map((c) => c.name))}.`))
    }
    if (wq.tradingShowDdqList && ddqCountries.length > 0) {
      const ddqList = polList(
        [...ddqCountries].sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.name)
      )
      const ddqIntro = ref(
        stripHtml(
          polSt(data, 'ddqCountriesIntro') ||
            'Due Diligence Questionnaire required for trading with the following countries:'
        )
      )
      pushListGap()
      if (ddqIntro.includes('{ddq_countries}')) {
        content.push(
          new Paragraph({
            numbering: { reference: 'trading-numbered', level: 0 },
            alignment: AlignmentType.JUSTIFIED,
            spacing: itemSpacing,
            children: [
              new TextRun({
                text: ddqIntro.replace(/\{ddq_countries\}/g, ddqList),
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
      } else {
        content.push(
          new Paragraph({
            numbering: { reference: 'trading-numbered', level: 0 },
            alignment: AlignmentType.JUSTIFIED,
            spacing: itemSpacing,
            children: [
              new TextRun({ text: ddqIntro, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
            ]
          })
        )
        // Country list indented to align under the numbered item's text (240 = numbering indent)
        content.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: itemSpacing.after, line: 240, lineRule: 'auto' as const },
            indent: { left: polNumberIndent().left },
            children: [
              new TextRun({
                // "... with the following countries is excluded." and then the countries
                text: /excluded\W*$/i.test(ddqIntro) ? `Excluding ${ddqList}.` : `${ddqList}.`,
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
      }
    }
    if (wq.tradingShowDdqWarranties) {
      const intro = polSt(data, 'tradingConditionA')
      if (intro) {
        pushListGap()
        content.push(
          new Paragraph({
            numbering: { reference: 'trading-numbered', level: 0 },
            alignment: AlignmentType.JUSTIFIED,
            spacing: itemSpacing,
            children: [
              new TextRun({
                text: ref(stripHtml(intro)),
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
      }
      const condKeys: (keyof PISectionTexts)[] = [
        'tradingConditionB',
        'tradingConditionC',
        'tradingConditionD',
        'tradingConditionE',
        'tradingConditionF',
        'tradingConditionG'
      ]
      for (const key of condKeys) {
        const txt = polSt(data, key)
        if (txt) {
          content.push(
            new Paragraph({
              numbering: { reference: 'trading-numbered', level: 1 },
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 0, line: 240, lineRule: 'auto' as const },
              children: [
                new TextRun({
                  text: ref(stripHtml(txt)),
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          )
        }
      }
    }
    if (wq.tradingShowIsrael && polSt(data, 'tradingIsrael')) {
      pushListGap()
      content.push(
        new Paragraph({
          numbering: { reference: 'trading-numbered', level: 0 },
          alignment: AlignmentType.JUSTIFIED,
          spacing: {
            ...itemSpacing,
            // The lettered items above it have no space of their own
            before: wq.tradingShowDdqWarranties
              ? Math.max(itemSpacing.before, polParaAfter())
              : itemSpacing.before
          },
          children: [
            new TextRun({
              text: ref(stripHtml(polSt(data, 'tradingIsrael'))),
              size: POL_FONT_SIZE,
              font: 'Arial',
              color: '000000'
            })
          ]
        })
      )
    }
  }

  return content
}

function polBuildWarrantiesSection(data: PolicyExportData): (Paragraph | Table)[] {
  const content: (Paragraph | Table)[] = []
  // Same rule as the quotation: an IACS-classed vessel's "vessel classed" warranty reads
  // "vessel IACS classed"
  const iacs = (t: string): string =>
    data.vesselIacs ? t.replace(/vessel\s+classed/i, 'vessel IACS classed') : t

  for (const wid of data.selectedWarrantyIds) {
    const w = data.allWarranties.find((ww) => ww.id === wid)
    if (w) content.push(polBulletP(iacs(decodeHtmlEntities(w.text))))
  }
  for (const cw of [...data.customWarranties].sort((a, b) => a.order - b.order)) {
    content.push(...polBulletLinesP(iacs(decodeHtmlEntities(cw.text))))
  }
  if (data.quotation.quotationTypeCode !== 'W') {
    // Wording edited in the converter wins over the quotation's survey warranties
    const swTexts = data.policy.surveyWarrantyTexts
      ? data.policy.surveyWarrantyTexts.map((w) => w.text).filter((t) => t.trim())
      : data.surveyWarranties.map((sw) => sw.text)
    for (const t of swTexts) content.push(...polBulletLinesP(iacs(decodeHtmlEntities(t))))
  }
  // Like the quotation, the section only exists when it has warranty items
  if (content.length === 0) return content
  if (polSt(data, 'warrantiesAdditionalText')) {
    content.push(polEmptyP())
    content.push(...polMpUniform(polSt(data, 'warrantiesAdditionalText')))
  }
  if (polSt(data, 'warrantiesBreach')) {
    content.push(polEmptyP())
    content.push(...polMpUniform(polSt(data, 'warrantiesBreach')))
  }

  // Warranty NOTE — the warrantiesNote text for every type (as in the quotation); Hull keeps
  // its hardcoded default when no text is set
  {
    const noteText = polSt(data, 'warrantiesNote')
    const defaultNote =
      data.quotation.quotationTypeCode === 'H'
        ? "NOTE: The Insured's attention is drawn to the provisions of the H&M Terms and Conditions, which also include Warranties."
        : ''
    if (noteText) {
      content.push(polEmptyP())
      content.push(...polMp(noteText))
    } else if (defaultNote) {
      content.push(polEmptyP())
      content.push(polNp(defaultNote))
    }
  }

  return content
}

function polBuildDeductiblesSection(data: PolicyExportData): (Paragraph | Table)[] {
  const content: (Paragraph | Table)[] = []
  // As in the quotation: no deductibles = no section (the additional text alone doesn't make one)
  if (data.deductibles.length === 0 && data.textDeductibles.length === 0) return content
  const dashes = DESIGN.listDashes
  const dedAmtW = dashes ? polRefW() : Math.round(POL_BODY_INNER_W * 0.2)
  const dedDescW = POL_BODY_INNER_W - dedAmtW - (dashes ? POL_DASH_W : 0)

  if (data.deductibles.length > 0) {
    const policyVesselId = data.vessel?.id || null
    const dedRows: TableRow[] = []
    for (const d of data.deductibles) {
      const resolvedAmount =
        policyVesselId && d.vesselAmounts && d.vesselAmounts[policyVesselId] != null
          ? d.vesselAmounts[policyVesselId]
          : d.amount
      // Per-vessel secondary amount (fleet quotes) — falls back to the deductible's own value
      const resolvedSecondary =
        policyVesselId &&
        d.vesselSecondaryAmounts &&
        d.vesselSecondaryAmounts[policyVesselId] != null
          ? d.vesselSecondaryAmounts[policyVesselId]
          : d.secondaryAmount
      const replDed = (text: string, cur: string, amt: number | undefined | null): string => {
        const a = amt != null ? polFormatCurrency(amt, cur) : '___'
        return text
          .replace(/\{currency\}\s*\{amount\}/g, a)
          .replace(/\{currency\}/g, cur)
          .replace(/\{amount\}/g, a)
      }
      const mainDesc = replDed(d.description, d.currency, resolvedSecondary)
      dedRows.push(
        new TableRow({
          children: [
            ...(dashes ? [polDashCell()] : []),
            new TableCell({
              width: { size: dedAmtW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: polFormatCurrency(resolvedAmount, d.currency),
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                })
              ]
            }),
            new TableCell({
              width: { size: dedDescW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  alignment: dashes ? AlignmentType.JUSTIFIED : undefined,
                  children: [
                    new TextRun({
                      text: mainDesc,
                      size: POL_FONT_SIZE,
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
      if (d.secondaryDescription) {
        const secDesc = replDed(d.secondaryDescription, d.currency, resolvedSecondary)
        dedRows.push(
          new TableRow({
            children: [
              ...(dashes ? [polDashCell(resolvedSecondary == null)] : []),
              new TableCell({
                width: { size: dedAmtW, type: WidthType.DXA },
                borders: polNoBorders(),
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text:
                          resolvedSecondary != null
                            ? polFormatCurrency(resolvedSecondary, d.currency)
                            : '',
                        size: POL_FONT_SIZE,
                        font: 'Arial',
                        color: '000000'
                      })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: dedDescW, type: WidthType.DXA },
                borders: polNoBorders(),
                children: [
                  new Paragraph({
                    alignment: dashes ? AlignmentType.JUSTIFIED : undefined,
                    children: [
                      new TextRun({
                        text: secDesc,
                        size: POL_FONT_SIZE,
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
    }
    content.push(
      new Table({
        width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
        margins: POL_TABLE_MARGINS,
        layout: TableLayoutType.FIXED,
        columnWidths: [...(dashes ? [POL_DASH_W] : []), dedAmtW, dedDescW],
        rows: dedRows
      })
    )
  }
  // Aggregate clause ("When one incident gives rise to...") comes immediately after the
  // deductibles table, before any text deductibles (matches the quotation export order).
  const dedAggText = data.quotation.deductibleAggregateEnabled
    ? data.quotation.deductibleAggregateText ||
      (polSt(data, 'deductiblesAggregate') ? stripHtml(polSt(data, 'deductiblesAggregate')) : '')
    : ''
  // Only with table deductibles (as in the quotation)
  if (dedAggText && data.deductibles.length > 0) {
    content.push(polEmptyP())
    content.push(...polMp(dedAggText))
  }

  if (data.textDeductibles.length > 0) {
    // One blank line after the table / aggregate clause (as in the quotation)
    if (content.length > 0) content.push(polEmptyP())
    data.textDeductibles.forEach((td, i) => {
      content.push(
        ...(i === data.textDeductibles.length - 1 ? polMpTight(td.text) : polMp(td.text))
      )
    })
  }

  if (polSt(data, 'deductiblesAdditionalText')) {
    content.push(polEmptyP())
    content.push(...polMpTight(polSt(data, 'deductiblesAdditionalText')))
  }

  return content
}

async function polBuildPremiumPaymentSection(
  data: PolicyExportData,
  /** Discount wording placed in the Premium section: goes below the premium and instalments,
   *  before the outstanding / loss / condition texts */
  discountContent: (Paragraph | Table)[] = []
): Promise<(Paragraph | Table)[]> {
  const content: (Paragraph | Table)[] = []
  const { instalments } = data
  const numInst = instalments.length || 1
  const currency = data.quotation.premiumCurrency || 'USD'
  const wq = data.quotation
  // Non-refundable: policy override wins ('none' = explicitly none; NULL = inherit from quotation)
  const polNr = data.policy.nonRefundableType
  const nrType = polNr != null ? (polNr === 'none' ? null : polNr) : wq.nonRefundableType
  const nrPct =
    data.policy.nonRefundablePercent != null
      ? data.policy.nonRefundablePercent
      : wq.nonRefundablePercent
  // Priority: instalment sum (most accurate) → policy premium → quotation premium
  const instalmentSum = instalments.reduce((sum, i) => sum + (i.premiumAmount || i.amount || 0), 0)
  const totalPremium =
    instalmentSum > 0
      ? instalmentSum
      : data.policy.premiumAmount != null && data.policy.premiumAmount > 0
        ? data.policy.premiumAmount
        : wq.premiumAmount || 0
  const ppTime = polPremiumPaymentTime(data)

  // A wording typed for this policy type (Policy Settings) wins for 2+ instalments
  const typeIntro = polHtmlToLines(data.frozen?.policyPremiumIntro || '').trim()
  const multiTemplate = typeIntro || policyIntro(data.frozen?.exportSettings, 'premiumIntroText')
  const singleTemplate = policyIntro(data.frozen?.exportSettings, 'premiumIntroSingleText')

  if (numInst === 1 && instalments.length === 1) {
    // Single instalment: "Premium of {currency} {amount} shall be payable on {date}..."
    const singleIntro = polApplyPremiumTime(
      singleTemplate
        .replace(/\{currency\}/g, currency)
        .replace(
          /\{amount\}/g,
          polFormatCurrency(totalPremium, currency).replace(`${currency} `, '')
        )
        .replace(/\{date\}/g, polFormatDateUS(instalments[0].dueDate)),
      ppTime
    )
    content.push(polNpTight(singleIntro))
    content.push(polSpacerPts(6))

    // Non-refundable text for single instalment
    if (nrType === 'first_instalment' || instalments[0].isNonRefundable) {
      content.push(
        polNpTight('Non-refundable in case of cancellation, whether before or after inception.')
      )
      content.push(polSpacerPts(6))
    }
    if (nrType === 'percentage' && nrPct) {
      const nrText = stripHtml(
        (
          polSt(data, 'nonRefundablePercentText') ||
          '{percent}% of premium is non-refundable in case of cancellation, whether before or after inception.'
        ).replace(/\{percent\}/g, polFmtPct(nrPct))
      )
      if (nrText) {
        content.push(polNpTight(nrText))
        content.push(polSpacerPts(6))
      }
    }
  } else {
    // Multiple instalments
    const premIntro = polApplyPremiumTime(
      multiTemplate
        .replace(/\{currency\}/g, currency)
        .replace(
          /\{amount\}/g,
          polFormatCurrency(totalPremium, currency).replace(`${currency} `, '')
        )
        .replace(/\{instalments\}/g, polCountWord(numInst)),
      ppTime
    )
    content.push(polNpTight(premIntro))
    content.push(polSpacerPts(6))

    // Instalment lines
    if (instalments.length > 0) {
      const isFirstInstNr = nrType === 'first_instalment'
      instalments.forEach((inst) => {
        let line = `${polOrdinal(inst.instalmentNumber)} Instalment due ${polFormatDateUS(inst.dueDate)}`
        if (inst.isNonRefundable || (isFirstInstNr && inst.instalmentNumber === 1)) {
          line += ' (non-refundable in case of cancellation, whether before or after inception)'
        }
        // Instalments are a tight list — no inter-line spacing (the small gap below separates
        // the whole group from the next block).
        content.push(polNpTight(line))
      })
      content.push(polSpacerPts(6))

      if (nrType === 'percentage' && nrPct) {
        const nrText = stripHtml(
          (
            polSt(data, 'nonRefundablePercentText') ||
            '{percent}% of premium is non-refundable in case of cancellation, whether before or after inception.'
          ).replace(/\{percent\}/g, polFmtPct(nrPct))
        )
        if (nrText) {
          content.push(polNpTight(nrText))
          content.push(polSpacerPts(6))
        }
      }
    }
  }

  // 2a. Discounts placed in the Premium section
  for (const dc of discountContent) content.push(dc)

  // 2b. Outstanding premium notice — policy override (set in the conversion wizard) wins over the quotation
  const outstandingEnabled =
    data.policy.outstandingPremiumEnabled != null
      ? data.policy.outstandingPremiumEnabled
      : wq.outstandingPremiumEnabled
  const outstandingText =
    data.policy.outstandingPremiumText != null
      ? data.policy.outstandingPremiumText
      : wq.outstandingPremiumText
  if (outstandingEnabled && outstandingText) {
    content.push(
      new Paragraph({
        spacing: { after: 0, line: 240, lineRule: 'auto' as const },
        children: [
          new TextRun({
            // Older quotations copied the rich-text default ("<p>...</p>")
            text: htmlToPlainText(outstandingText),
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            bold: wq.outstandingPremiumBold !== false,
            underline: wq.outstandingPremiumUnderline !== false ? {} : undefined
          })
        ]
      })
    )
    content.push(polSpacerPts(6))
  }

  // 2c. Full premium in case of loss
  if (wq.fullPremiumLossEnabled && wq.fullPremiumLossText) {
    content.push(polNpTight(htmlToPlainText(wq.fullPremiumLossText)))
    content.push(polSpacerPts(6))
  }

  // 3. Additional premium text
  if (wq.premiumAdditionalText) {
    content.push(...polMpTight(wq.premiumAdditionalText))
    content.push(polSpacerPts(6))
  }

  // 4. Condition precedent text
  if (polSt(data, 'premiumCondition')) {
    const condition = polSt(data, 'premiumCondition')
    content.push(
      ...polMpTight(
        numInst === 1 ? condition.replace(/ including all unpaid instal?lments/i, '') : condition
      )
    )
    // The same gap as between the other parts of the section
    content.push(polSpacerPts(6))
  }

  // 5. Premium earned text
  if (polSt(data, 'premiumEarned')) {
    content.push(...polMp(polSt(data, 'premiumEarned')))
  }

  return content
}

function polGetDefaultOpeningClause(typeCode: string): string {
  if (typeCode === 'F') {
    return 'In consideration of the Insured paying the premium as hereinafter set out, the Insurer hereby agrees to insure the Insured against the legal costs and expenses as set out below and subject to the terms and conditions as hereinafter provided.'
  }
  if (typeCode === 'P') {
    return 'In consideration of the Insured paying the premium as hereinafter set out, the Insurer hereby agrees to insure the Insured against their legal liabilities, costs and expenses as set out below and subject to the terms and conditions as hereinafter provided.'
  }
  return 'In consideration of the Insured paying the premium as hereinafter set out, the Insurer hereby agrees to insure against the risks and upon the terms and conditions as hereinafter provided.'
}

// ==================== Policy Document Export ====================

export function exportPolicyDocx(policyId: string): Promise<void> {
  return polInTurn(() => buildPolicyDocx(policyId))
}

/** Builds the policy document: saved as a file, or handed to `capture` for a bundle or a PDF */
async function buildPolicyDocx(
  policyId: string,
  totalPages?: number,
  includeTC?: boolean,
  capture?: (blob: Blob) => void
): Promise<void> {
  const storable = !totalPages && !includeTC
  if (storable) {
    const stored = await polStoredFile(policyId, 'policy')
    if (stored) {
      if (capture) capture(stored.blob)
      else await polDownloadBlob(stored.blob, stored.fileName, policyId)
      return
    }
  }
  await loadBlueCardFontSize()
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'

  // The policy on its own still counts its T&C: "Page X of {policy pages + T&C pages}"
  const countTc = !totalPages && !includeTC

  // Resolve rich-text (html) T&C to append inline as a new section (docx T&C is handled by the
  // merge path). Left out of the export, it is still built, on its own, to count its pages
  let tcHtml: string | null = null
  let tcKind: string | null = null
  if (includeTC || countTc) {
    try {
      const tcTpl = await window.api.tcGetTemplate(typeCode)
      if (tcTpl && !isIpcError(tcTpl)) {
        tcKind = tcTpl.kind || 'docx'
        if (tcTpl.kind === 'html' && tcTpl.contentHtml) tcHtml = tcTpl.contentHtml
      }
    } catch {
      /* no T&C */
    }
  }
  const tcCountHtml = countTc && !!tcHtml

  let tcExtraPages = 0
  if (countTc && tcKind === 'docx') {
    try {
      const n = await window.api.tcPageCount(typeCode)
      if (typeof n === 'number' && n > 0) tcExtraPages = n
    } catch {
      /* the Word T&C could not be counted: the policy's own total */
    }
  }
  // The footer's total is a marker, made a field by polPack once the T&C's pages are known
  const tcTotalMarker = tcExtraPages > 0 || tcCountHtml

  const children: (Paragraph | Table)[] = []

  // Logo — frozen path from the snapshot (falls back to live if an older snapshot lacks it)
  const logoPath =
    data.frozen?.logoPath !== undefined
      ? data.frozen.logoPath
      : await window.api.piGetQuotationLogoPath()
  if (logoPath) {
    const logoData = await polLoadLogoAsBuffer(logoPath)
    if (logoData) {
      const maxW = 200
      const maxH = 80
      const scale = Math.min(maxW / logoData.width, maxH / logoData.height)
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 100 },
          children: [
            new ImageRun({
              data: logoData.buffer,
              transformation: {
                width: Math.round(logoData.width * scale),
                height: Math.round(logoData.height * scale)
              },
              type: 'png'
            })
          ]
        })
      )
    }
  }

  // Title now in header — no body title needed

  // Opening Clause: frozen on the policy at conversion time (per-policy override) →
  // hardcoded fallback for legacy policies that predate the capture. NOT read from live
  // settings here, so an old policy always exports the wording in effect when it was issued.
  const openingClause = data.policy.openingClause || polGetDefaultOpeningClause(typeCode)
  if (openingClause) {
    children.push(
      ...polAtSize(DESIGN.openingFontSize, () => polMpTight(openingClause)),
      polEmptyP()
    )
  }

  // THE SCHEDULE header (Hull/War only)
  if (typeCode === 'H' || typeCode === 'W') {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 0, line: 240, lineRule: 'auto' as const },
        children: [
          new TextRun({
            text: '\u201cTHE SCHEDULE\u201d',
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            bold: true,
            underline: {}
          })
        ]
      })
    )
    children.push(polEmptyP())
  }

  // Build main two-column table
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thinBorders = (): ITableCellBorders => ({
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder
  })

  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    return new TableRow({
      // The section content may flow across pages, but the multi-line title must never split
      // across a page boundary — keepLines holds all its lines together on one page.
      children: [
        new TableCell({
          width: { size: POL_TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(),
          children: [
            new Paragraph({
              keepLines: true,
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: title.toUpperCase(),
                  bold: true,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: POL_BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(),
          children: ((c) => (c.length > 0 ? c : [polEmptyP()]))(polCollapseEmpty(content))
        })
      ]
    })
  }

  // Collect each section with its order-key; emitted in the configured section order below.
  const secList: { key: string; row: TableRow }[] = []
  const addRow = (key: string, row: TableRow): number => secList.push({ key, row })

  // INSURED
  const insuredContent = polBuildInsuredSection(data)
  if (insuredContent.length > 0) addRow('insured', makeRow('Insured', insuredContent))

  // INSURED VESSEL
  addRow(
    'vessel',
    makeRow('Insured Vessel', [
      DESIGN.vesselStyle === 'sentence' ? polNp(polVesselSentence(data)) : polBuildVesselTable(data)
    ])
  )

  // VALUE / LIMIT — Hull with IV gets split into Interest + Agreed Insured Value
  {
    // Hull: converter's agreed-value option / alternative / vessel / quotation
    const polHav = typeCode === 'H' ? polHullAgreedValue(data) : null
    const polVesselAv = polHav
      ? polHav.amount
      : data.vessel?.agreedValue != null
        ? data.vessel.agreedValue
        : data.quotation.agreedValue
    const polVesselIv = data.vessel?.ivValue != null ? data.vessel.ivValue : data.quotation.ivValue
    if (typeCode === 'H' && data.quotation.ivEnabled && polVesselIv != null) {
      const hmItems = data.hullAgreedValueItems.filter((it) => (it.section || 'hm') === 'hm')
      const ivItems = data.hullAgreedValueItems.filter((it) => it.section === 'iv')
      // Interest section (text descriptions)
      if (hmItems.length > 0 || ivItems.length > 0) {
        const intContent: (Paragraph | Table)[] = []
        if (hmItems.length > 0)
          intContent.push(
            polNp('A) ' + hmItems.map((it) => decodeHtmlEntities(it.text)).join('\n'))
          )
        if (ivItems.length > 0)
          intContent.push(
            polNp('B) ' + ivItems.map((it) => decodeHtmlEntities(it.text)).join('\n'))
          )
        addRow('interest', makeRow('Interest', intContent))
      }
      // Agreed Insured Value (amounts) — Section A / Section B / Total (bold), Total in words
      const avContent: (Paragraph | Table)[] = []
      const vesselCur = polHav?.currency || data.vessel?.agreedValueCurrency || null
      const hmCurrency = vesselCur || data.quotation.agreedValueCurrency || 'USD'
      const ivCurrency = vesselCur || data.quotation.ivCurrency || hmCurrency
      if (ivCurrency === hmCurrency) {
        const avSections: { label: string; amount: number }[] = []
        if (polVesselAv != null) avSections.push({ label: 'Section A', amount: polVesselAv })
        avSections.push({ label: 'Section B', amount: polVesselIv })
        avContent.push(
          ...polBuildAmountBreakdown(
            avSections,
            'Total',
            (polVesselAv || 0) + polVesselIv,
            hmCurrency
          )
        )
      } else {
        // Mixed currencies — a combined total isn't meaningful; keep the per-section lines
        if (polVesselAv != null)
          avContent.push(
            polNp(
              `Section A: ${polFormatCurrency(polVesselAv, hmCurrency)} (${polWords(polVesselAv, hmCurrency)})`
            )
          )
        avContent.push(
          polNp(
            `Section B: ${polFormatCurrency(polVesselIv, ivCurrency)} (${polWords(polVesselIv, ivCurrency)})`
          )
        )
      }
      addRow('agreedValue', makeRow('Agreed Insured\nValue', avContent))
    } else if (typeCode === 'W' && data.quotation.warExcessEnabled) {
      const polIsS2Only = Boolean(data.quotation.warSection2Only)

      // War P&I Excess: Interest section
      const intContent: (Paragraph | Table)[] = []
      // Same wording chain as the editor and the quotation: field -> War Settings -> default
      const { section1: sec1Text, section2: sec2Text } = warSectionTexts(
        data.quotation,
        data.warSettings
      )
      if (polIsS2Only) {
        intContent.push(polNp(sec2Text))
      } else {
        intContent.push(polBp('Section 1'))
        intContent.push(polNpTight(sec1Text))
        intContent.push(polEmptyP())
        intContent.push(polBp('Section 2'))
        intContent.push(polNp(sec2Text))
      }
      if (intContent.length > 0) addRow('interest', makeRow('Interest', intContent))
      const valueContent = polBuildValueSection(data)
      if (valueContent.length > 0)
        addRow('sumInsured', makeRow('Sum Insured / Limits', valueContent))
    } else {
      const valueContent = polBuildValueSection(data)
      if (valueContent.length > 0)
        addRow(
          polGetValueSectionKey(typeCode),
          makeRow(polGetValueSectionTitle(typeCode), valueContent)
        )
    }
  }

  // PERIOD
  const periodContent = polBuildPeriodSection(data)
  if (periodContent.length > 0) addRow('period', makeRow('Period', periodContent))

  // CONDITIONS
  const conditionsContent = polBuildConditionsSection(data)
  if (conditionsContent.length > 0)
    addRow(polGetConditionsKey(typeCode), makeRow('Conditions', conditionsContent))

  // TRADING WARRANTY
  if (typeCode !== 'W') {
    const tradingContent = polBuildTradingSection(data)
    if (tradingContent.length > 0) addRow('trading', makeRow('Trading Warranty', tradingContent))
  } else {
    // War: use per-vessel intro or quotation-level intro
    const warVesselQvId = data.vessel?.id || null
    const warPerVIntro = warVesselQvId
      ? (data.tradingIntros || []).find(
          (ti) => ti.vesselScope && ti.vesselScope.includes(warVesselQvId)
        )
      : null
    const warEffIntro = warPerVIntro ? warPerVIntro.text : data.quotation.tradingWarrantyIntro
    if (warEffIntro) addRow('warTrading', makeRow('Trading Warranty', polMpUniform(warEffIntro)))
  }

  // CLASSIFICATION — its own section, or part of the vessel (see polHasClassSection)
  if (polHasClassSection(data))
    addRow(
      'classification',
      makeRow('Classification', [
        polNp(DESIGN.classificationText.replace(/\{class\}/g, polVesselClass(data).trim()))
      ])
    )

  // WARRANTIES
  const warrantiesContent = polBuildWarrantiesSection(data)
  if (warrantiesContent.length > 0) addRow('warranties', makeRow('Warranties', warrantiesContent))

  // DEDUCTIBLES (P&I and FD&D)
  if (isPiLike(typeCode)) {
    const dedContent = polBuildDeductiblesSection(data)
    if (dedContent.length > 0) addRow('deductibles', makeRow('Deductibles', dedContent))
  }

  // SANCTIONS
  const sanctionsText = polGetSanctionsText(data)
  if (sanctionsText)
    addRow(
      'sanctions',
      makeRow('Sanction Limitation and Exclusion Clause', polMpLists(sanctionsText))
    )

  // EXCLUSIONS
  const exclusionsContent: Paragraph[] = []
  // Exclusions are already narrowed to the policy's selected alternative at load time.
  // Only legacy policies with no recorded alternative fall back to the first one.
  const hasAltExclusions = data.piAlternatives.length > 0
  const exclAltId =
    data.policy.selectedAlternativeId || (hasAltExclusions ? data.piAlternatives[0].id : null)
  const seenExcl = new Set<string>()
  for (const se of data.selectedExclusions) {
    if (hasAltExclusions && se.alternativeId && se.alternativeId !== exclAltId) continue
    // An exclusion stored both shared and for the chosen alternative prints once
    const exKey = se.piExclusionId || `custom:${se.customText || ''}`
    if (seenExcl.has(exKey)) continue
    seenExcl.add(exKey)
    if (se.customText) exclusionsContent.push(polBulletP(decodeHtmlEntities(se.customText)))
    else if (se.piExclusionId) {
      const found = data.allExclusions.find((e) => e.id === se.piExclusionId)
      if (found) exclusionsContent.push(polBulletP(decodeHtmlEntities(found.text)))
    }
  }
  for (const ce of data.customExclusions) {
    if (hasAltExclusions && ce.alternativeId && ce.alternativeId !== exclAltId) continue
    exclusionsContent.push(polBulletP(decodeHtmlEntities(ce.text)))
  }
  if (exclusionsContent.length > 0) addRow('exclusions', makeRow('Exclusions', exclusionsContent))

  // CUSTOM SECTIONS
  for (const cs of data.customSections) {
    if (cs.text) {
      addRow(`custom:${cs.id}`, makeRow(cs.title || 'Additional', polMp(cs.text)))
    }
  }

  // SUBJECTIVITIES
  if (data.subjectivities.length > 0) {
    const subjContent: (Paragraph | Table)[] = []
    const polSubjIntro = polSt(data, 'subjectivitiesIntro')
    if (polSubjIntro) {
      const psDays = data.subjectivityDays ?? 7
      const psTiming = psDays === 0 ? 'prior inception' : `within ${psDays} days`
      let psIntroFixed = polSubjIntro
      if (psIntroFixed.includes('{subjectivity_days}')) {
        psIntroFixed = psIntroFixed.replace(/\{subjectivity_days\}/g, psTiming)
      } else {
        psIntroFixed = psIntroFixed
          .replace(/within \d+ days?\s*(of|prior)?\s*inception/i, psTiming)
          .replace(/prior\s+inception/i, psTiming)
      }
      subjContent.push(...polMp(psIntroFixed))
    }
    for (const sub of data.subjectivities)
      subjContent.push(polBulletP(decodeHtmlEntities(sub.text)))
    const subjNote = DESIGN.subjectivitiesNote.trim() || polSt(data, 'subjectivitiesNote')
    if (subjNote) {
      subjContent.push(polEmptyP())
      subjContent.push(...polMp(subjNote))
    }
    addRow('subjectivities', makeRow('Subjectivities', subjContent))
  } else if (data.subjectivitiesNil) {
    // Converter kept no subjectivities for this policy → explicit NIL
    addRow('subjectivities', makeRow('Subjectivities', [polNp('NIL')]))
  }

  // NCB (No Claims Bonus) — skip if this vessel is excluded from NCB
  const polCur = data.quotation.premiumCurrency || 'USD'
  if (data.quotation.ncbEnabled && data.quotation.ncbText && !data.vessel?.ncbExcluded) {
    const ncbContent: (Paragraph | Table)[] = []
    // Placeholders resolved in the HTML so the wording keeps its formatting (as the quotation)
    let ncbText = data.quotation.ncbText
    // {ncb_amount} follows the discount TYPE (mirrors the quotation export): a fixed amount
    // for amount-type, "X%" for percentage-type — a stale value of the other type is ignored.
    // This vessel's own NCB rate when it has one
    const ncbPct = data.vessel?.ncbPercent ?? data.quotation.ncbDiscountPercent
    const ncbAmt = data.quotation.ncbDiscountAmount
    const ncbIsAmount = data.quotation.ncbDiscountType === 'amount'
    if (ncbPct != null) ncbText = ncbText.replace(/\{ncb_percent\}/g, String(ncbPct))
    if (ncbIsAmount && ncbAmt != null)
      ncbText = ncbText.replace(/\{ncb_amount\}/g, polFormatCurrency(ncbAmt, polCur))
    else if (!ncbIsAmount && ncbPct != null)
      ncbText = ncbText.replace(/\{ncb_amount\}/g, `${ncbPct}%`)
    ncbText = ncbText.replace(/\{currency\}/g, polCur)
    ncbContent.push(...polMp(ncbText))
    addRow('ncb', makeRow('No Claims\nBonus (NCB)', ncbContent))
  }

  // UPCC (Upfront Profit Continuity Credit) — skip if this vessel is excluded from UPCC
  if (data.quotation.upccEnabled && data.quotation.upccText && !data.vessel?.upccExcluded) {
    const upccContent: (Paragraph | Table)[] = []
    let upccText = data.quotation.upccText
    const upccIsAmount = data.quotation.upccDiscountType === 'amount'
    // This vessel's own UPCC rate when it has one
    const upccPct = data.vessel?.upccPercent ?? data.quotation.upccDiscountPercent
    if (upccPct != null) upccText = upccText.replace(/\{upcc_percent\}/g, String(upccPct))
    if (upccIsAmount && data.quotation.upccDiscountAmount != null)
      upccText = upccText.replace(
        /\{upcc_amount\}/g,
        polFormatCurrency(data.quotation.upccDiscountAmount, polCur)
      )
    else if (!upccIsAmount && upccPct != null)
      upccText = upccText.replace(/\{upcc_amount\}/g, `${upccPct}%`)
    upccText = upccText.replace(/\{currency\}/g, polCur)
    upccContent.push(...polMp(upccText))
    addRow(
      'upcc',
      makeRow(data.policy.upccTitle || data.quotation.upccTitle || DEFAULT_UPCC_TITLE, upccContent)
    )
  }

  // EXTRA DISCOUNTS (beyond NCB/UPCC) — wording with {amount}/{percentage} resolved against
  // this vessel's premium. A targeted discount is placed right under its target section.
  const targetedDiscountRows: { target: string; label: string; content: (Paragraph | Table)[] }[] =
    []
  // Discounts in their own section print after the Premium section (as in the quotation)
  const standaloneDiscountRows: { key: string; row: TableRow }[] = []
  // Discounts placed in the Premium section are merged into it, right below the premium
  const premiumDiscountContent: (Paragraph | Table)[] = []
  if ((data.discounts || []).length > 0) {
    const q = data.quotation
    const cur = q.premiumCurrency || 'USD'
    const tech = data.technicalPremium ?? (data.vessel?.premiumAmount || q.premiumAmount || 0)
    // Base after NCB/UPCC (no extra discounts), then each discount reduces it in order
    let base = computePayablePremium(tech, q, [], data.vessel)
    for (const d of data.discounts || []) {
      const ded = d.discountType === 'amount' ? d.amount || 0 : (base * (d.percent || 0)) / 100
      // A conditional discount (granted later) is worded but never deducted
      if (!d.excludeFromPremium) base -= ded
      if (!d.text) continue
      const pctStr = `${d.percent || 0}%`
      // Placeholders resolved in the HTML so the wording keeps its formatting
      const resolved = d.text
        .replace(/\{amount\}/g, polFormatCurrency(Math.round(ded * 100) / 100, cur))
        .replace(/\{percentage\}/g, pctStr)
        .replace(/\{percent\}/g, pctStr)
        .replace(/\{currency\}/g, cur)
      const dContent: (Paragraph | Table)[] = polMp(resolved)
      if (dContent.length === 0) continue
      if (d.targetSection === 'premium') premiumDiscountContent.push(...dContent, polSpacerPts(6))
      else if (d.targetSection)
        targetedDiscountRows.push({
          target: d.targetSection,
          label: d.label || 'Discount',
          content: dContent
        })
      else
        standaloneDiscountRows.push({
          key: `discount:${d.id}`,
          row: makeRow(d.label || 'Discount', dContent)
        })
    }
  }

  // PREMIUM PAYMENT
  const premiumContent = await polBuildPremiumPaymentSection(data, premiumDiscountContent)
  if (premiumContent.length > 0)
    addRow('premium', makeRow('Premium\nPayment\nCondition\nPrecedent', premiumContent))
  for (const sd of standaloneDiscountRows) addRow(sd.key, sd.row)

  // Emit sections in the configured order. Any section whose key isn't in the configured
  // order (e.g. a War policy's sanctions section) is anchored right after its original
  // preceding section, so it keeps its natural position instead of jumping to the end.
  // Targeted discounts: insert directly after their target section (untitled, so they read as
  // the end of that section); unknown target → appended at the end
  // A discount whose target section is not on this policy (e.g. NCB for an NCB-excluded vessel)
  // gets its own titled section instead, like the quotation
  for (const td of targetedDiscountRows) {
    const at = secList.findIndex((s) => s.key === td.target)
    if (at >= 0)
      secList.splice(at + 1, 0, {
        key: `discount-in:${td.target}:${at}`,
        row: makeRow('', td.content)
      })
    else secList.push({ key: `discount-own:${td.target}`, row: makeRow(td.label, td.content) })
  }
  const policySecDefault: string[] = data.frozen?.sectionOrderDefault || []
  const secOrder = resolvePolicySectionOrder(data, policySecDefault)
  const inOrder = new Set(secOrder)
  let lastKnownIdx = -1
  for (const { key } of secList) {
    if (inOrder.has(key)) {
      lastKnownIdx = secOrder.indexOf(key)
      continue
    }
    const insertAt = lastKnownIdx + 1
    secOrder.splice(insertAt, 0, key)
    inOrder.add(key)
    lastKnownIdx = insertAt
  }
  const secIndex = (k: string): number => secOrder.indexOf(k)
  const rows = secList
    .map((s, i) => ({ s, i }))
    .sort((a, b) => secIndex(a.s.key) - secIndex(b.s.key) || a.i - b.i)
    .map((x) => x.s.row)

  // Build main table
  const mainTable = new Table({
    width: { size: POL_CONTENT_W, type: WidthType.DXA },
    columnWidths: [POL_TITLE_W, POL_BODY_W],
    layout: TableLayoutType.FIXED,
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder
    },
    rows
  })
  children.push(mainTable)

  // Terms reference / closing text — from per-type Policy Settings (frozen), hardcoded fallback.
  // War closing text may reference the T&C version / JWLA via {tc_text}, {jwla_code}, {jwla_date}
  // placeholders, resolved from War Settings (same as war conditions / declaration).
  children.push(polEmptyP())
  const isWarPolicy = (data.quotation.quotationTypeCode || '') === 'W'
  let policyClosingText =
    data.frozen?.policyClosingText ||
    (isWarPolicy && data.warSettings?.tcText
      ? 'The said Vessel is covered subject to {tc_text}' +
        (data.warSettings.jwlaCode ? ' - {jwla_code}' : '')
      : 'The said Vessel is covered subject to the terms, clauses, conditions, and warranties as herein set out.')
  if (data.warSettings) {
    policyClosingText = policyClosingText
      .replace(/\{tc_text\}/g, data.warSettings.tcText)
      .replace(/\{jwla_code\}/g, data.warSettings.jwlaCode)
      .replace(/\{jwla_date\}/g, data.warSettings.jwlaDate)
  }
  // The name of the T&C in italics, unless somebody already set italics in the text
  if (DESIGN.italicTerms && !/<(em|i)\b/i.test(policyClosingText)) {
    const html = polIsHtml(policyClosingText)
      ? policyClosingText
      : `<p>${policyClosingText.replace(/&/g, '&amp;')}</p>`
    policyClosingText = html.replace(
      /Al-Bahriah [^<.,]*?Terms (?:and|&(?:amp;)?) Conditions(?: \d{1,2}\.\d{1,2}\.\d{4})?(?:\s+-\s+JWLA[\w-]*)?/i,
      '<em>$&</em>'
    )
  }
  if (polIsHtml(policyClosingText)) {
    children.push(...polMp(policyClosingText))
  } else {
    children.push(polNpTight(policyClosingText))
  }
  children.push(polEmptyP())

  // Important Notice: the policy's own text, else the type's notice from Quotation Settings
  // (as the quotation prints it), else the general one with its P&I references made type-aware
  const typeNoticeKey: Record<string, keyof PISectionTexts> = {
    P: 'importantNoticePI',
    H: 'importantNoticeHull',
    W: 'importantNoticeWar',
    F: 'importantNoticeFDD'
  }
  let importantNotice =
    data.policy.importantNotice ||
    (htmlToPlainText(data.frozen?.policyImportantNotice || '').trim()
      ? data.frozen!.policyImportantNotice
      : '') ||
    (typeNoticeKey[typeCode] ? polSt(data, typeNoticeKey[typeCode]) : '') ||
    polSt(data, 'importantNotice')
  if (importantNotice && (typeCode !== 'W' || DESIGN.warNotice)) {
    // Replace type-specific references if not P&I
    if (typeCode === 'H') {
      importantNotice = importantNotice
        .replace(/P&I Terms and Conditions/gi, 'H&M Terms and Conditions')
        .replace(/P&I terms and conditions/gi, 'H&M Terms and Conditions')
    } else if (typeCode === 'W') {
      importantNotice = importantNotice
        .replace(/P&I Terms and Conditions/gi, 'War Terms and Conditions')
        .replace(/P&I terms and conditions/gi, 'War Terms and Conditions')
    } else if (typeCode === 'F') {
      importantNotice = importantNotice.replace(
        /P&I Terms and Conditions/gi,
        'FD&D Terms and Conditions'
      )
    }
    // The heading is printed always; the per-type texts are the notice body only
    children.push(polCenteredP('IMPORTANT NOTICE', true, true))
    let notice = importantNotice.replace(/^(<p>)?IMPORTANT NOTICE(<\/p>)?\n*/i, '')
    if (DESIGN.boldNotice && !/<(b|strong)\b/i.test(notice))
      notice = polIsHtml(notice)
        ? notice.replace(/(<p\b[^>]*>)([\s\S]*?)<\/p>/gi, '$1<strong>$2</strong></p>')
        : notice
            .split('\n')
            .map((l) => `<p><strong>${l.replace(/&/g, '&amp;')}</strong></p>`)
            .join('')
    children.push(
      ...parseHtmlToParagraphs(notice, {
        size: POL_FONT_SIZE,
        font: 'Arial',
        color: '000000',
        alignment: AlignmentType.JUSTIFIED,
        spacingAfter: polParaAfter(),
        uniform: true,
        // The signatures never go to a page of their own
        keepNext: true
      })
    )
    children.push(polEmptyP(true))
  }

  // Resolve cancel/replace text for both body and footer
  let cancelReplaceResolved = ''
  if (
    (data.policy.revisionNumber > 0 && data.policy.previousPolicyNumber) ||
    data.policy.cancelReplaceText
  ) {
    cancelReplaceResolved = data.policy.cancelReplaceText || ''
    if (!cancelReplaceResolved && data.policy.previousPolicyNumber) {
      cancelReplaceResolved = `This policy ${data.policy.policyNumber} cancels and replaces policy ${data.policy.previousPolicyNumber}`
      if (data.policy.previousPolicyDate)
        cancelReplaceResolved += ` dated ${polFormatDateUS(data.policy.previousPolicyDate)}`
    }
  }

  // QR Verification — P&I only, and only when enabled for this policy (wizard toggle, default off)
  try {
    const qrEnabled = data.policy.qrEnabled === true
    const qrBase =
      data.quotation.quotationTypeCode === 'P' && qrEnabled ? data.frozen?.qrBase || null : null
    if (qrBase && data.vesselInfo.imo) {
      const qrFullUrl = `${qrBase}${data.vesselInfo.imo}`
      // Generate QR code as PNG buffer
      try {
        const QRCode = await import('qrcode')
        const qrDataUrl = await QRCode.toDataURL(qrFullUrl, {
          width: 120,
          margin: 1,
          color: { dark: '#000000', light: '#ffffff' }
        })
        const qrBase64 = qrDataUrl.replace(/^data:image\/png;base64,/, '')
        const qrBuffer = Uint8Array.from(atob(qrBase64), (c) => c.charCodeAt(0))
        children.push(polEmptyP())
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 40 },
            children: [
              new ImageRun({
                data: qrBuffer,
                transformation: { width: 80, height: 80 },
                type: 'png'
              })
            ]
          })
        )
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 60 },
            children: [
              new TextRun({
                text: qrFullUrl,
                size: POL_FONT_SIZE - 4,
                font: 'Arial',
                color: '666666',
                italics: true
              })
            ]
          })
        )
        children.push(polEmptyP())
      } catch {
        // Fallback: just show URL text if QR generation fails
        children.push(polEmptyP())
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 60 },
            children: [
              new TextRun({
                text: 'Verify: ',
                size: POL_FONT_SIZE - 2,
                font: 'Arial',
                color: '666666',
                italics: true
              }),
              new TextRun({
                text: qrFullUrl,
                size: POL_FONT_SIZE - 2,
                font: 'Arial',
                color: '0066CC',
                italics: true
              })
            ]
          })
        )
        children.push(polEmptyP())
      }
    }
  } catch {
    /* no QR url configured */
  }

  // Closing
  const closingCity = data.policy.closingCity || 'Beirut'
  const closingDate = polFormatDateUS(data.policy.createdAt)
  // Never the signatures alone on a page
  children.push(polNp(`Drawn up in Duplicate, in ${closingCity} on ${closingDate}`, true))
  children.push(polEmptyP(true))
  children.push(polEmptyP(true))

  // Signature block — use snapshot if available, otherwise load live
  let signatureImageRun: ImageRun | null = null
  let signatureFooterRun: ImageRun | null = null
  let sigBuf: Uint8Array | null
  try {
    const snapshotSig = data.signatureSnapshot
    let imageData: SigImageData | null = null
    if (snapshotSig && snapshotSig.imageData) {
      imageData = snapshotSig.imageData as SigImageData
    } else {
      const sigData = await window.api.policyGetSignature(policyId)
      if (sigData) imageData = sigData.imageData as SigImageData
    }
    if (imageData) {
      const arr = Array.isArray(imageData)
        ? imageData
        : imageData.data || (Object.values(imageData) as number[])
      sigBuf = new Uint8Array(arr)
      signatureImageRun = new ImageRun({
        data: sigBuf,
        transformation: { width: 150, height: 75 },
        type: 'png'
      })
      signatureFooterRun = new ImageRun({
        data: sigBuf,
        transformation: { width: 120, height: 60 },
        type: 'png'
      })
    }
  } catch {
    /* no signature */
  }

  const sigLabelW = Math.round(POL_CONTENT_W * 0.45)
  const sigGapW = POL_CONTENT_W - 2 * sigLabelW

  // Build insurer cell children: signature image (if present) + label
  const insurerCellChildren: Paragraph[] = []
  if (signatureImageRun) {
    insurerCellChildren.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 40 },
        children: [signatureImageRun]
      })
    )
  }
  insurerCellChildren.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { after: 80, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'THE INSURER',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        })
      ]
    })
  )

  children.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [sigLabelW, sigGapW, sigLabelW],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: sigLabelW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { after: 80, line: 240, lineRule: 'auto' as const },
                  children: [
                    new TextRun({
                      text: 'THE INSURED',
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000',
                      bold: true
                    })
                  ]
                })
              ]
            }),
            new TableCell({
              width: { size: sigGapW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [polEmptyP()]
            }),
            new TableCell({
              width: { size: sigLabelW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: insurerCellChildren
            })
          ]
        })
      ]
    })
  )

  // (cancelReplaceResolved declared above, before body content)

  // Build header — company details (Times New Roman) + policy number & vessel (Arial)
  const headerHtml = polSt(data, 'docHeader')
  const headerSpacing = data.sectionTexts.docHeaderSpacing || undefined
  const headerParas = headerHtml
    ? parseHtmlToParagraphs(headerHtml, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: headerSpacing,
        spacingAfter: 0
      })
    : []
  // Load policy export settings
  let footerText = ''
  const configTotalPages = totalPages
  let headerTitles: Record<string, string> = {
    P: 'Protection and Indemnity Certificate',
    H: 'Hull Cover',
    W: 'War Risk Certificate',
    F: 'Freight, Demurrage and Defence Certificate'
  }
  let tcFooterText = ''
  let tcTitleLine = '{type} Cover {number}'
  let tcShowPageNumbers = true
  try {
    const settings = data.frozen?.exportSettings ? JSON.stringify(data.frozen.exportSettings) : null
    if (settings) {
      const parsed = JSON.parse(settings)
      if (parsed.footerText) footerText = parsed.footerText
      if (parsed.headerTitles) headerTitles = { ...headerTitles, ...parsed.headerTitles }
      if (parsed.tcFooterText != null) tcFooterText = parsed.tcFooterText
      if (parsed.tcTitleLine != null && parsed.tcTitleLine !== '') tcTitleLine = parsed.tcTitleLine
      if (parsed.tcShowPageNumbers != null) tcShowPageNumbers = parsed.tcShowPageNumbers !== false
    }
  } catch {
    /* ignore */
  }

  // Total pages: use the passed-in value (computed by the two-pass T&C pipeline) when present,
  // otherwise fall back to Word's live NUMPAGES field (PageNumber.TOTAL_PAGES) at render time.

  // Add policy title (configurable per type)
  const headerTitle = (headerTitles[typeCode] || 'Certificate').toUpperCase()
  const vesselName = data.vesselInfo?.name || ''
  headerParas.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0 },
      children: [
        new TextRun({
          text: `${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true,
          underline: {}
        })
      ]
    })
  )
  if (vesselName) {
    headerParas.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0 },
        children: [
          new TextRun({
            text: `M/V ${vesselName.toUpperCase()}`,
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            bold: true,
            underline: {}
          })
        ]
      })
    )
  }
  // Add spacing after vessel name line before header ends
  headerParas.push(
    new Paragraph({
      spacing: DESIGN.blankLines
        ? { after: 60 }
        : { before: 0, after: 0, line: 110, lineRule: 'exact' as const },
      children: []
    })
  )
  const defaultHeader = new Header({
    children: headerParas.length > 0 ? headerParas : [polEmptyP()]
  })

  const footerChildren: (Paragraph | Table)[] = []
  // Cancel and replace on every page (in footer) — uses cancelReplaceResolved from above
  if (cancelReplaceResolved) {
    footerChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 20 },
        children: [
          new TextRun({
            text: cancelReplaceResolved,
            size: 16,
            font: 'Arial',
            color: '000000',
            italics: true
          })
        ]
      })
    )
  }
  // Page number paragraph (consistent styling — all runs use identical rPr)
  const centredFooter = DESIGN.footerStyle === 'centred'
  const pnStyle = {
    size: centredFooter ? 18 : 16,
    font: 'Arial',
    color: polInk('999999'),
    bold: centredFooter,
    italics: false
  }
  const pageNumPara = new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 40, after: 0 },
    children: [
      new TextRun({ text: 'Page ', ...pnStyle }),
      new TextRun({ children: [PageNumber.CURRENT], ...pnStyle }),
      new TextRun({ text: ' of ', ...pnStyle }),
      ...(configTotalPages
        ? [new TextRun({ text: String(configTotalPages), ...pnStyle })]
        : tcTotalMarker
          ? [new TextRun({ text: POL_TOTAL_MARKER, ...pnStyle })]
          : [new TextRun({ children: [PageNumber.TOTAL_PAGES], ...pnStyle })])
    ]
  })

  // Parse footer text lines
  const footerTextLines: string[] = []
  if (footerText) {
    const plainFooter = footerText
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
    for (const line of plainFooter.split('\n')) {
      if (line.trim()) footerTextLines.push(line.trim())
    }
  }

  // Footer layout: the page number, then the text centred; or a 2-column table (left = stamps
  // text, right = signature) and the page number under it
  if (centredFooter) {
    footerChildren.push(...polCentredFooter(footerTextLines, pageNumPara, signatureFooterRun))
  } else if (signatureFooterRun || footerTextLines.length > 0) {
    const footerW = POL_CONTENT_W || 9000
    const leftW = Math.round(footerW * 0.75)
    const rightW = footerW - leftW
    // Left column: stamps/registration text
    const leftParas: Paragraph[] =
      footerTextLines.length > 0
        ? footerTextLines.map(
            (line) =>
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({ text: line, size: 18, font: 'Arial', color: polInk('999999') })
                ]
              })
          )
        : [new Paragraph({ spacing: { after: 0 }, children: [] })]
    footerChildren.push(
      new Table({
        width: { size: footerW, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [leftW, rightW],
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: leftW, type: WidthType.DXA },
                borders: polNoBorders(),
                verticalAlign: VerticalAlign.BOTTOM,
                children: leftParas
              }),
              new TableCell({
                width: { size: rightW, type: WidthType.DXA },
                borders: polNoBorders(),
                verticalAlign: VerticalAlign.BOTTOM,
                children: signatureFooterRun
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { after: 0 },
                        children: [signatureFooterRun]
                      })
                    ]
                  : [new Paragraph({ spacing: { after: 0 }, children: [] })]
              })
            ]
          })
        ]
      })
    )
    footerChildren.push(pageNumPara)
  } else {
    // No signature or footer text — just centered page number
    footerChildren.push(pageNumPara)
  }
  // Room to sign or stamp above the footer; the signature of the app takes it by itself
  if (DESIGN.signatureSpace > 0 && !signatureFooterRun)
    footerChildren.unshift(
      new Paragraph({
        spacing: {
          before: 0,
          after: 0,
          line: mmToDxa(DESIGN.signatureSpace),
          lineRule: 'exact' as const
        },
        children: []
      })
    )
  const policyFooter = new Footer({ children: footerChildren })

  const docSections: ISectionOptions[] = [
    {
      properties: polMakePageProperties(),
      headers: { default: defaultHeader },
      footers: { default: policyFooter },
      children
    }
  ]

  // Append the rich-text T&C as a new section (starts on a fresh page, own footer,
  // continuous page numbering — no separate merge needed)
  if (tcHtml) {
    const tcChildren: (Paragraph | Table)[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 160 },
        children: [
          new TextRun({
            text: 'TERMS AND CONDITIONS',
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            bold: true,
            underline: {}
          })
        ]
      }),
      ...parseHtmlToParagraphs(decodeHtmlEntities(tcHtml), {
        size: POL_FONT_SIZE,
        font: 'Arial',
        color: '000000',
        alignment: AlignmentType.JUSTIFIED
      })
    ]
    // T&C footer: configurable title line + optional page numbers
    const tcTitleResolved = tcTitleLine
      .replace(/\{type\}/gi, headerTitle)
      .replace(/\{number\}/gi, data.policy.policyNumber)
    const tcFooterChildren: Paragraph[] = []
    const tcFooterLines = tcFooterText
      ? tcFooterText
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&nbsp;/g, ' ')
          .split('\n')
          .filter((l) => l.trim())
      : []
    if (tcTitleResolved.trim())
      tcFooterChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: [
            new TextRun({
              text: tcTitleResolved.trim(),
              size: 16,
              font: 'Arial',
              color: polInk('999999')
            })
          ]
        })
      )
    for (const l of tcFooterLines)
      tcFooterChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: [
            new TextRun({ text: l.trim(), size: 16, font: 'Arial', color: polInk('999999') })
          ]
        })
      )
    if (tcShowPageNumbers)
      tcFooterChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 40, after: 0 },
          children: [
            new TextRun({ text: 'Page ', ...pnStyle }),
            new TextRun({ children: [PageNumber.CURRENT], ...pnStyle }),
            new TextRun({ text: ' of ', ...pnStyle }),
            ...(configTotalPages
              ? [new TextRun({ text: String(configTotalPages), ...pnStyle })]
              : [new TextRun({ children: [PageNumber.TOTAL_PAGES], ...pnStyle })])
          ]
        })
      )
    if (tcFooterChildren.length === 0)
      tcFooterChildren.push(new Paragraph({ spacing: { after: 0 }, children: [] }))
    docSections.push({
      properties: polMakePageProperties(),
      headers: { default: new Header({ children: [polEmptyP()] }) },
      footers: { default: new Footer({ children: tcFooterChildren }) },
      children: tcChildren
    })
  }

  // A rich-text T&C left out of the export: Word counts its section on its own
  if (tcCountHtml) {
    const tcSection = docSections.pop()!
    try {
      const tcBlob = await Packer.toBlob(
        new Document({ numbering: polMakeDocxNumbering(), sections: [tcSection] })
      )
      const n = await window.api.tcPageCount(
        typeCode,
        Array.from(new Uint8Array(await tcBlob.arrayBuffer()))
      )
      if (typeof n === 'number' && n > 0) tcExtraPages = n
    } catch {
      /* not counted: the policy's own total */
    }
  }

  const document = new Document({
    numbering: polMakeDocxNumbering(),
    sections: docSections
  })

  const blob = await polPack(
    document,
    polIsDraftNumber(data.policy.policyNumber),
    tcTotalMarker ? tcExtraPages : undefined,
    'policy'
  )
  const vName = data.vesselInfo?.name || ''
  const revSuffix = data.policy.revisionNumber > 0 ? ` - R${data.policy.revisionNumber}` : ''
  const polFileName = `${data.policy.policyNumber} - ${vName}${revSuffix}.docx`
  if (storable) await polStoreFile(policyId, 'policy', { blob, fileName: polFileName })
  if (capture) capture(blob)
  else await polDownloadBlob(blob, polFileName, policyId)

  if (polPreviewing) return
  // Mark policy as exported
  try {
    ok(
      await window.api.policyUpdate(policyId, {
        exportedAt: new Date().toISOString().slice(0, 19).replace('T', ' ')
      })
    )
  } catch {
    /* non-critical */
  }
}

/**
 * Generate a policy DOCX as an ArrayBuffer (without downloading).
 * @param totalPages - if provided, hardcodes "Page X of N" instead of using auto NUMPAGES
 */
function generatePolicyDocxBuffer(
  policyId: string,
  totalPages?: number,
  includeTC?: boolean
): Promise<{ buffer: ArrayBuffer; fileName: string; typeCode: string }> {
  return polInTurn(() => capturePolicyDocxBuffer(policyId, totalPages, includeTC))
}

/** Only for code already holding its turn */
async function capturePolicyDocxBuffer(
  policyId: string,
  totalPages?: number,
  includeTC?: boolean
): Promise<{ buffer: ArrayBuffer; fileName: string; typeCode: string }> {
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const vName = data.vesselInfo?.name || ''
  const revSuffix = data.policy.revisionNumber > 0 ? ` - R${data.policy.revisionNumber}` : ''
  const fileName = `${data.policy.policyNumber} - ${vName}${revSuffix}`

  let captured: Blob | null = null
  await buildPolicyDocx(policyId, totalPages, includeTC, (blob) => {
    captured = blob
  })
  // Set by the callback above (TS can't track this)
  const blob = captured as Blob | null
  if (!blob) throw new Error('Failed to generate policy document')
  const buffer = await blob.arrayBuffer()
  return { buffer, fileName, typeCode }
}

/**
 * Export a policy as PDF with T&C appended.
 * Two-pass pipeline:
 * Pass 1: Generate DOCX (auto page count) → convert + merge → get combined total
 * Pass 2: Re-generate DOCX with hardcoded total → convert + merge → final PDF
 */
export async function exportPolicyPdfWithTC(policyId: string): Promise<void> {
  const storedPdf = await polStoredFile(policyId, 'policy-pdf')
  if (storedPdf) {
    await polDownloadBlob(storedPdf.blob, storedPdf.fileName, policyId)
    return
  }
  // Check if T&C template exists for this policy type
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'

  const tcTemplate = await window.api.tcGetTemplate(typeCode)
  if (!tcTemplate || isIpcError(tcTemplate)) {
    throw new Error(
      'No T&C template set for this policy type. Add one in Policy Settings → T&C Templates.'
    )
  }

  // Rich-text (html) T&C: build ONE combined DOCX (policy + T&C section) and convert once.
  if (tcTemplate.kind === 'html' && tcTemplate.contentHtml) {
    const { buffer, fileName } = await generatePolicyDocxBuffer(policyId, undefined, true)
    const res = await window.api.convertDocxBufferToPdf({
      docxData: Array.from(new Uint8Array(buffer)),
      fileName
    })
    if (!res || isIpcError(res))
      throw new Error((isIpcError(res) && res.message) || 'PDF conversion failed')
    const htmlPdf = {
      blob: new Blob([new Uint8Array(res.data)], { type: 'application/pdf' }),
      fileName: res.fileName
    }
    await polStoreFile(policyId, 'policy-pdf', htmlPdf)
    await polDownloadBlob(htmlPdf.blob, htmlPdf.fileName, policyId)
    try {
      ok(
        await window.api.policyUpdate(policyId, {
          exportedAt: new Date().toISOString().slice(0, 19).replace('T', ' ')
        })
      )
    } catch {
      /* non-critical */
    }
    return
  }

  // Word T&C: count the pages (policy + T&C), then the policy with that total in its footer and
  // the T&C numbered after it, merged into one PDF
  const policyTypeTitle = tcTypeTitle(typeCode, data.quotation.quotationTypeName)
  const policyNumber = data.policy.policyNumber
  const { total, fileName } = await countPolicyWithWordTc(
    policyId,
    typeCode,
    policyNumber,
    policyTypeTitle
  )
  const { buffer: buf2 } = await generatePolicyDocxBuffer(policyId, total)
  const result = await window.api.convertBuildPolicyWithTC({
    policyDocxData: Array.from(new Uint8Array(buf2)),
    tcTypeCode: typeCode,
    filePrefix: fileName,
    policyNumber,
    policyTypeTitle,
    totalPages: total
  })

  if (!result || isIpcError(result)) {
    throw new Error((isIpcError(result) && result.message) || 'PDF conversion failed')
  }

  // Download the merged PDF
  const pdfBlob = new Blob([new Uint8Array(result.data)], { type: 'application/pdf' })
  await polStoreFile(policyId, 'policy-pdf', { blob: pdfBlob, fileName: result.fileName })
  await polDownloadBlob(pdfBlob, result.fileName, policyId)

  // Mark policy as exported
  try {
    ok(
      await window.api.policyUpdate(policyId, {
        exportedAt: new Date().toISOString().slice(0, 19).replace('T', ' ')
      })
    )
  } catch {
    /* non-critical */
  }
}

/** Pages of the policy and of its Word T&C, as the PDF converter lays them out */
async function countPolicyWithWordTc(
  policyId: string,
  typeCode: string,
  policyNumber: string,
  policyTypeTitle: string
): Promise<{ total: number; policyPages: number; fileName: string }> {
  const { buffer, fileName } = await generatePolicyDocxBuffer(policyId)
  const res = await window.api.convertBuildPolicyWithTC({
    policyDocxData: Array.from(new Uint8Array(buffer)),
    tcTypeCode: typeCode,
    filePrefix: fileName,
    policyNumber,
    policyTypeTitle,
    countOnly: true
  })
  if (!res || isIpcError(res))
    throw new Error((isIpcError(res) && res.message) || 'PDF conversion failed')
  return { total: res.totalPages, policyPages: res.policyPages, fileName }
}

/** PDF bytes of a DOCX, with its page count */
async function docxToPdf(
  buffer: ArrayBuffer,
  fileName: string
): Promise<{ blob: Blob; pageCount: number }> {
  const res = await window.api.convertDocxBufferToPdf({
    docxData: Array.from(new Uint8Array(buffer)),
    fileName
  })
  if (!res || isIpcError(res))
    throw new Error((isIpcError(res) && res.message) || 'PDF conversion failed')
  return {
    blob: new Blob([new Uint8Array(res.data)], { type: 'application/pdf' }),
    pageCount: res.pageCount
  }
}

/**
 * The policy to print, sign and scan: a PDF of the policy alone whose footer already counts the
 * T&C pages ("Page 1 of 24"). The T&C is added to the scan afterwards
 * (appendTcToSignedScan). The policy remembers its pages and the total, to check the scan.
 */
export async function exportPolicyForSigning(
  policyId: string
): Promise<{ policyPages: number; total: number }> {
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const tcTemplate = await window.api.tcGetTemplate(typeCode)
  // Remembered to check the scan later; a user without policies:manage still gets the PDF
  const remember = async (pages: number, total: number): Promise<void> => {
    try {
      const live = await window.api.policyGetById(policyId)
      ok(
        await window.api.policyUpdate(policyId, {
          signingPages: pages,
          signingTotal: total,
          ...(live && !isIpcError(live) && live.exportedAt
            ? {}
            : { exportedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') })
        })
      )
    } catch {
      /* non-critical */
    }
  }
  if (!tcTemplate || isIpcError(tcTemplate)) {
    // No T&C for this policy type: the policy alone is printed and signed
    const gen = await generatePolicyDocxBuffer(policyId)
    const pdf = await docxToPdf(gen.buffer, gen.fileName)
    await polDownloadBlob(pdf.blob, `${gen.fileName} (for signing).pdf`, policyId)
    await remember(pdf.pageCount, pdf.pageCount)
    return { policyPages: pdf.pageCount, total: pdf.pageCount }
  }
  const policyNumber = data.policy.policyNumber
  let total: number
  let expectedPages: number | null = null
  let fileName: string
  if (tcTemplate.kind === 'html' && tcTemplate.contentHtml) {
    // Rich-text T&C: the policy + T&C document gives the total
    const combined = await generatePolicyDocxBuffer(policyId, undefined, true)
    total = (await docxToPdf(combined.buffer, combined.fileName)).pageCount
    fileName = combined.fileName
  } else {
    const counted = await countPolicyWithWordTc(
      policyId,
      typeCode,
      policyNumber,
      tcTypeTitle(typeCode, data.quotation.quotationTypeName)
    )
    total = counted.total
    expectedPages = counted.policyPages
    fileName = counted.fileName
  }
  const { buffer } = await generatePolicyDocxBuffer(policyId, total)
  const pdf = await docxToPdf(buffer, fileName)
  if (expectedPages != null && pdf.pageCount !== expectedPages)
    throw new Error(
      `The policy came out on ${pdf.pageCount} pages instead of ${expectedPages}. Please try again.`
    )
  await polDownloadBlob(pdf.blob, `${fileName} (for signing).pdf`, policyId)
  await remember(pdf.pageCount, total)
  return { policyPages: pdf.pageCount, total }
}

/**
 * The signed, scanned policy followed by the T&C (numbered from the page after the scan, same
 * total). `confirm` is asked when the scan does not look like the copy printed for signing.
 */
export async function appendTcToSignedScan(
  policyId: string,
  confirm: (message: string) => Promise<boolean>
): Promise<{ scanPages: number; tcPages: number; total: number } | null> {
  const data = await loadFrozenExportData(policyId)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const picked = await window.api.tcScanPick()
  if (isIpcError(picked)) throw new Error(picked.message || 'Could not open the file')
  if (picked.canceled) return null
  // From the live record: the export data may be the content frozen at the first export
  const live = await window.api.policyGetById(policyId)
  const signingPages = live && !isIpcError(live) ? (live.signingPages ?? null) : null
  const signingTotal = live && !isIpcError(live) ? (live.signingTotal ?? null) : null
  if (signingPages == null) {
    if (
      !(await confirm(
        'This policy was not printed with "Export for signing", so the signed pages may not show the right page total. Add the T&C anyway?'
      ))
    )
      return null
  } else if (picked.pages !== signingPages) {
    if (
      !(await confirm(
        `The scan has ${picked.pages} page${picked.pages === 1 ? '' : 's'}, but the policy printed for signing had ${signingPages}. ` +
          `The T&C would start at page ${picked.pages + 1}, and the signed pages say "of ${signingTotal}". Add the T&C anyway?`
      ))
    )
      return null
  }
  const vName = data.vesselInfo?.name || ''
  const revSuffix = data.policy.revisionNumber > 0 ? ` - R${data.policy.revisionNumber}` : ''
  const baseName = `${data.policy.policyNumber} - ${vName}${revSuffix}`
  const res = await window.api.tcScanAppend({
    tcTypeCode: typeCode,
    filePrefix: data.policy.policyNumber,
    policyNumber: data.policy.policyNumber,
    policyTypeTitle: tcTypeTitle(typeCode, data.quotation.quotationTypeName)
  })
  if (!res || isIpcError(res))
    throw new Error((isIpcError(res) && res.message) || 'Could not add the T&C')
  await polDownloadBlob(
    new Blob([new Uint8Array(res.data)], { type: 'application/pdf' }),
    res.tcPages > 0 ? `${baseName} (signed with T&C).pdf` : `${baseName} (signed).pdf`,
    policyId
  )
  return { scanPages: res.scanPages, tcPages: res.tcPages, total: res.scanPages + res.tcPages }
}

// ==================== Shared DA/CA Helpers ====================

/** Build the same header paragraphs used by the policy export (company details + title line) */
/** Build footer for DA/CA — footer text only, NO page number. Footer text comes from the
 * policy's frozen export settings (passed in) so it never changes on re-export. */
/** The footer's sentences: a line that goes on in the next one is joined to it */
function polJoinFooterLines(lines: string[]): string[] {
  const out: string[] = []
  for (const line of lines) {
    const prev = out[out.length - 1]
    if (prev && !/\.$/.test(prev) && prev !== prev.toUpperCase()) out[out.length - 1] += ` ${line}`
    else out.push(line)
  }
  return out.map((l) => l.replace(/\.$/, ''))
}

/** Page number, then the footer text over the whole width: a line in capitals (STAMPS
 *  ACQUITTED) on the left, the others centred. The signature sits right of the page number */
function polCentredFooter(
  lines: string[],
  pageNum: Paragraph | null,
  signature: ImageRun | null
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = []
  if (signature) {
    const side = Math.round(POL_CONTENT_W * 0.3)
    const mid = POL_CONTENT_W - 2 * side
    const cell = (w: number, child: Paragraph): TableCell =>
      new TableCell({
        width: { size: w, type: WidthType.DXA },
        borders: polNoBorders(),
        verticalAlign: VerticalAlign.BOTTOM,
        children: [child]
      })
    const none = (): Paragraph => new Paragraph({ spacing: { after: 0 }, children: [] })
    out.push(
      new Table({
        width: { size: POL_CONTENT_W, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [side, mid, side],
        rows: [
          new TableRow({
            children: [
              cell(side, none()),
              cell(mid, pageNum || none()),
              cell(
                side,
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 0 },
                  children: [signature]
                })
              )
            ]
          })
        ]
      })
    )
  } else if (pageNum) out.push(pageNum)
  for (const line of polJoinFooterLines(lines))
    out.push(
      new Paragraph({
        alignment: line === line.toUpperCase() ? AlignmentType.LEFT : AlignmentType.CENTER,
        spacing: { before: 0, after: 0 },
        children: [
          new TextRun({
            text: line,
            size: 18,
            font: 'Times New Roman',
            color: polInk('999999'),
            bold: true
          })
        ]
      })
    )
  return out
}

/** The bank at the bottom of a debit advice: the heading, then "Correspondent: | The Bank ..." */
function polBankBlock(details: string, currency: string): (Paragraph | Table)[] {
  const run = (text: string, opts: { bold?: boolean; underline?: boolean } = {}): TextRun =>
    new TextRun({
      text,
      size: POL_FONT_SIZE,
      font: 'Arial',
      color: '000000',
      bold: opts.bold,
      underline: opts.underline ? {} : undefined
    })
  const out: (Paragraph | Table)[] = []
  const heading = DESIGN.bankHeading
    .replace(/\{currency\}/g, currency === 'USD' ? DESIGN.usdSign : currency)
    .trim()
  if (heading) {
    const cut = heading.indexOf(':')
    out.push(
      new Paragraph({
        spacing: { before: 0, after: 0 },
        children:
          cut > 0
            ? [
                run(heading.slice(0, cut), { bold: true, underline: true }),
                run(heading.slice(cut), { bold: true })
              ]
            : [run(heading, { bold: true, underline: true })]
      })
    )
  }
  const lines = details.split('\n').filter((l) => l.trim())
  if (!lines.some((l) => l.includes('\t'))) {
    for (const l of lines)
      out.push(new Paragraph({ spacing: { before: 0, after: 0 }, children: [run(l.trim())] }))
  } else {
    const cell = (text: string, w: number): TableCell =>
      new TableCell({
        width: { size: w, type: WidthType.DXA },
        borders: polNoBorders(),
        children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [run(text)] })]
      })
    out.push(
      new Table({
        width: { size: POL_CONTENT_W, type: WidthType.DXA },
        margins: POL_TABLE_MARGINS,
        layout: TableLayoutType.FIXED,
        columnWidths: [POL_TITLE_W, POL_BODY_W],
        rows: lines.map((l) => {
          const cut = l.indexOf('\t')
          return new TableRow({
            children: [
              cell(cut < 0 ? '' : l.slice(0, cut).trim(), POL_TITLE_W),
              cell(l.slice(cut + 1).trim(), POL_BODY_W)
            ]
          })
        })
      })
    )
  }
  // Off the footer text under it
  out.push(new Paragraph({ spacing: { before: 0, after: 120 }, children: [] }))
  return out
}

async function polBuildAdviceFooter(
  sigBuf: Uint8Array | null,
  frozenSettings?: PolicyExportSettings | null,
  bank?: { details: string; currency: string } | null
): Promise<Footer> {
  let footerText = ''
  try {
    const parsed = frozenSettings || {}
    if (parsed.footerText) footerText = parsed.footerText
  } catch {
    /* ignore */
  }

  // Parse footer text lines
  const footerLines: string[] = []
  if (footerText) {
    const plainFooter = footerText
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
    for (const line of plainFooter.split('\n')) {
      if (line.trim()) footerLines.push(line.trim())
    }
  }

  const bankParas = bank ? polBankBlock(bank.details, bank.currency) : []
  if (DESIGN.footerStyle === 'centred') {
    const signature = sigBuf
      ? new ImageRun({
          data: sigBuf,
          transformation: { width: 120, height: 60 },
          type: 'png'
        })
      : null
    const lines = polCentredFooter(footerLines, null, signature)
    return new Footer({
      children: bankParas.length || lines.length ? [...bankParas, ...lines] : [polEmptyP()]
    })
  }

  // Build a single-row table: footer text on left, signature on right
  if (footerLines.length > 0 || sigBuf) {
    const footerW = POL_CONTENT_W || 9000
    const fColLeft = Math.round(footerW * 0.67)
    const fColRight = footerW - fColLeft

    const leftParas: Paragraph[] = footerLines.map(
      (line) =>
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 0 },
          children: [new TextRun({ text: line, size: 18, font: 'Arial', color: polInk('999999') })]
        })
    )
    if (leftParas.length === 0)
      leftParas.push(new Paragraph({ spacing: { after: 0 }, children: [] }))

    const rightParas: Paragraph[] = []
    if (sigBuf) {
      rightParas.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { after: 0 },
          children: [
            new ImageRun({
              data: sigBuf,
              transformation: { width: 120, height: 60 },
              type: 'png'
            })
          ]
        })
      )
    } else {
      rightParas.push(new Paragraph({ spacing: { after: 0 }, children: [] }))
    }

    const footerTable = new Table({
      width: { size: footerW, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [fColLeft, fColRight],
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: fColLeft, type: WidthType.DXA },
              borders: polNoBorders(),
              verticalAlign: VerticalAlign.BOTTOM,
              children: leftParas
            }),
            new TableCell({
              width: { size: fColRight, type: WidthType.DXA },
              borders: polNoBorders(),
              verticalAlign: VerticalAlign.BOTTOM,
              children: rightParas
            })
          ]
        })
      ]
    })

    return new Footer({ children: [...bankParas, footerTable] })
  }

  return new Footer({ children: bankParas.length ? bankParas : [polEmptyP()] })
}

/** Build the closing block for DA/CA — subject line, city/date, company name + signature (right-aligned) */
function polBuildAdviceClosing(
  data: PolicyExportData,
  signatureImageRun: ImageRun | null,
  omitSubjectLine = false
): (Paragraph | Table)[] {
  const content: (Paragraph | Table)[] = []

  // The "Subject to the terms..." line is shown on the DA but suppressed on the CA.
  if (!omitSubjectLine) {
    content.push(polEmptyP())
    content.push(
      polNp('Subject to the terms, clauses, conditions, and warranties of cover afforded.')
    )
  }
  content.push(polEmptyP())

  const closingCity = data.policy.closingCity || 'Beirut'
  const closingDate = polFormatDateUS(data.policy.createdAt)
  content.push(polNp(`${closingCity}, ${closingDate}`))
  content.push(polEmptyP())

  // Company name + signature — right-aligned
  const closingRuns: Paragraph[] = []
  if (signatureImageRun) {
    closingRuns.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 40 },
        children: [signatureImageRun]
      })
    )
  }
  closingRuns.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: DESIGN.adviceCompany.trim() || data.companyName,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: !DESIGN.adviceCompany.trim()
        })
      ]
    })
  )

  content.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [POL_CONTENT_W],
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: POL_CONTENT_W, type: WidthType.DXA },
              borders: polNoBorders(),
              children: closingRuns
            })
          ]
        })
      ]
    })
  )

  return content
}

/** Load digital signature for closing + footer */
async function polLoadSignature(
  policyId: string,
  snapshotSig?: SignatureSnapshot | null
): Promise<{ sigBuf: Uint8Array | null; signatureImageRun: ImageRun | null }> {
  let sigBuf: Uint8Array | null = null
  let signatureImageRun: ImageRun | null = null
  try {
    // Use snapshot signature if available (frozen at signing time)
    let imageData: SigImageData | null = null
    if (snapshotSig && snapshotSig.imageData) {
      imageData = snapshotSig.imageData as SigImageData
    } else {
      const sigData = await window.api.policyGetSignature(policyId)
      if (sigData) imageData = sigData.imageData as SigImageData
    }
    if (imageData) {
      const arr = Array.isArray(imageData)
        ? imageData
        : imageData.data || (Object.values(imageData) as number[])
      sigBuf = new Uint8Array(arr)
      signatureImageRun = new ImageRun({
        data: sigBuf,
        transformation: { width: 150, height: 75 },
        type: 'png'
      })
    }
  } catch {
    /* no signature */
  }
  return { sigBuf, signatureImageRun }
}

/** Build the DA/CA instalment table (3-col: label, date, amount) */
// ==================== Debit Advice Export ====================

export async function exportDebitAdviceDocx(policyId: string): Promise<void> {
  const { blob, fileName } = await polInTurn(() => buildDebitAdviceBlob(policyId))
  await polDownloadBlob(blob, fileName, policyId)
}

/** The yearly premium behind a pro-rata one, after the discounts: this vessel's own */
function polPerAnnum(data: PolicyExportData): number | null {
  const q = data.quotation
  const annual = Number(q.annualPremiumAmount) || 0
  if (!q.isProRata || !annual) return null
  let tech = annual
  const own = data.technicalPremium
  if (
    own &&
    q.premiumAmount &&
    (data.quotationVessels.length > 1 || data.policy.selectedAlternativeId)
  )
    tech = (annual * own) / q.premiumAmount
  return computePayablePremium(tech, q, data.discounts || [], data.vessel)
}

async function buildDebitAdviceBlobFresh(
  policyId: string
): Promise<{ blob: Blob; fileName: string }> {
  await loadBlueCardFontSize()
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const currency = data.quotation.premiumCurrency || 'USD'

  // Load header title setting
  let headerTitles: Record<string, string> = {
    P: 'Protection and Indemnity Certificate',
    H: 'Hull Cover',
    W: 'War Risk Certificate',
    F: 'Freight, Demurrage and Defence Certificate'
  }
  try {
    const settings = data.frozen?.exportSettings ? JSON.stringify(data.frozen.exportSettings) : null
    if (settings) {
      const parsed = JSON.parse(settings)
      if (parsed.headerTitles) headerTitles = { ...headerTitles, ...parsed.headerTitles }
    }
  } catch {
    /* ignore */
  }
  // Title Case (not upper) for the Debit Advice heading + attachment sentence
  const headerTitle = headerTitles[typeCode] || 'Certificate'

  // Load signature (for closing section — not in footer for DA)
  const { signatureImageRun } = await polLoadSignature(policyId, data.signatureSnapshot)

  // Build header (company details only, no certificate title) + footer
  const daHeaderParas: Paragraph[] = []
  const daHeaderHtml = polSt(data, 'docHeader')
  const daHeaderSpacing = data.sectionTexts.docHeaderSpacing || 220
  if (daHeaderHtml) {
    daHeaderParas.push(
      ...parseHtmlToParagraphs(daHeaderHtml, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: daHeaderSpacing,
        spacingAfter: 0
      })
    )
  }
  const bankAtBottom = DESIGN.bankPosition === 'bottom' && !!data.bank?.details.trim()
  const adviceFooter = await polBuildAdviceFooter(
    null,
    data.frozen?.exportSettings,
    bankAtBottom ? { details: data.bank!.details, currency } : null
  )

  const children: (Paragraph | Table)[] = []

  // Title block — centered, compact spacing
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'DEBIT ADVICE',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true,
          underline: {}
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'In connection with',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 240, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `M/V ${data.vesselInfo.name.toUpperCase()}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        })
      ]
    })
  )

  // Attachment sentence — this DA forms an integral part of the policy
  children.push(
    polNp(
      `This Debit Advice shall be deemed to be attached to and forming an integral part of ${headerTitle} ${data.policy.policyNumber}`
    )
  )
  children.push(polEmptyP())

  // Build main two-column table (same pattern as policy)
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thinBorders = (): ITableCellBorders => ({
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder
  })

  const DA_ROW_MARGINS = polRowMargins(true)
  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    return new TableRow({
      // The section content may flow across pages, but the multi-line title must never split
      // across a page boundary — keepLines holds all its lines together on one page.
      children: [
        new TableCell({
          width: { size: POL_TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: DA_ROW_MARGINS,
          children: [
            new Paragraph({
              keepLines: true,
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: title.toUpperCase(),
                  bold: true,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: POL_BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: DA_ROW_MARGINS,
          children: content.length > 0 ? content : [polEmptyP()]
        })
      ]
    })
  }

  const rows: TableRow[] = []

  // INSURED
  const insuredContent = polBuildInsuredSection(data)
  if (insuredContent.length > 0) rows.push(makeRow('Insured', insuredContent))

  // PREMIUM — amount bold + words on same line: "USD 45,000 (US Dollars Forty-Five Thousand Only)"
  const totalPremium =
    data.instalments.reduce((sum, i) => sum + (i.premiumAmount || i.amount || 0), 0) ||
    data.policy.premiumAmount ||
    data.quotation.premiumAmount ||
    0
  // Increased Value (Hull): split the premium into Section A (H&M) + Section B (IV) + Total.
  // IV payable = ivPremium after NCB/UPCC discounts (mirrors the wizard); H&M = Total − IV.
  const ivPremRaw = data.quotation.ivPremiumAmount || 0
  const showIvSplit = data.quotation.ivEnabled === true && ivPremRaw > 0
  // War P&I excess with both sections: the payable premium split into Section 1 / Section 2,
  // in proportion to the two sections' technical premiums (the policy itself shows the total)
  const wq = data.quotation
  const warSplit = (() => {
    if (wq.quotationTypeCode !== 'W' || !wq.warExcessEnabled || wq.warSection2Only) return null
    const v = data.vessel
    const s1Amt = v?.agreedValue ?? wq.agreedValue ?? 0
    const s2Amt = v?.warExcessAmount ?? wq.warExcessAmount ?? 0
    const s1Rate = wq.premiumRate ?? data.warSettings?.defaultRate ?? 0
    const s2Rate = wq.warExcessRate ?? data.warSettings?.defaultExcessRate ?? 0
    const s1Tech = v?.warSection1Premium ?? (s1Amt * s1Rate) / 100
    const s2Tech = v?.warSection2Premium ?? ((s2Amt - s1Amt) * s2Rate) / 100
    const techSum = s1Tech + s2Tech
    if (!(techSum > 0)) return null
    const s1Pay = Math.round(((totalPremium * s1Tech) / techSum) * 100) / 100
    return { s1Pay, s2Pay: Math.round((totalPremium - s1Pay) * 100) / 100 }
  })()
  const premiumContent: (Paragraph | Table)[] = []
  if (warSplit) {
    premiumContent.push(
      ...polBuildAmountBreakdown(
        [
          { label: 'Section 1', amount: warSplit.s1Pay },
          { label: 'Section 2', amount: warSplit.s2Pay }
        ],
        'Total',
        totalPremium,
        currency
      )
    )
  } else if (showIvSplit) {
    // Fleet quotes: IV is a fleet-level amount, so this vessel carries its share
    // (in proportion to the vessels' own premiums, evenly if none are set)
    const qvs = data.quotationVessels
    const sumVP = qvs.reduce((s, v) => s + (v.premiumAmount || 0), 0)
    const ivShare =
      qvs.length <= 1 || !data.vessel
        ? ivPremRaw
        : sumVP > 0
          ? (ivPremRaw * (data.vessel.premiumAmount || 0)) / sumVP
          : ivPremRaw / qvs.length
    const ivPay = ivPayablePremium(ivShare, data.quotation, data.discounts || [], data.vessel)
    const hmPay = Math.round((totalPremium - ivPay) * 100) / 100
    premiumContent.push(
      ...polBuildAmountBreakdown(
        [
          { label: 'Section A: H&M', amount: hmPay },
          { label: 'Section B: IV', amount: ivPay }
        ],
        'Total',
        totalPremium,
        currency
      )
    )
  } else {
    premiumContent.push(
      new Paragraph({
        spacing: { after: 40, line: 240, lineRule: 'auto' as const },
        children: [
          new TextRun({
            text: polFormatCurrency(totalPremium, currency),
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000',
            bold: true
          }),
          new TextRun({
            text: ` (${polWords(totalPremium, currency)})`,
            size: POL_FONT_SIZE,
            font: 'Arial',
            color: '000000'
          })
        ]
      })
    )
  }
  const perAnnum = polPerAnnum(data)
  if (DESIGN.daPerAnnum && perAnnum)
    premiumContent.push(polNpTight(`Pro-rata ${polFormatCurrency(perAnnum, currency)} per annum`))
  rows.push(makeRow('Premium', premiumContent))

  // PREMIUM PAYMENT CONDITION PRECEDENT
  const ppcpContent: (Paragraph | Table)[] = []
  const numInst = data.instalments.length || 1

  const singleTpl = policyIntro(data.frozen?.exportSettings, 'debitAdviceIntroSingleText')
  const multiTpl = policyIntro(data.frozen?.exportSettings, 'debitAdviceIntroText')

  const ppTime = polPremiumPaymentTime(data)
  if (numInst === 1 && data.instalments.length === 1) {
    ppcpContent.push(
      polNpTight(
        polApplyPremiumTime(
          singleTpl
            .replace(/\{currency\}/g, currency)
            .replace(
              /\{amount\}/g,
              polFormatCurrency(totalPremium, currency).replace(`${currency} `, '')
            )
            .replace(/\{date\}/g, polFormatDateUS(data.instalments[0].dueDate)),
          ppTime
        )
      )
    )
  } else {
    // DA multi-instalment intro: drop the total premium amount (per-instalment amounts stay in the list below)
    ppcpContent.push(
      polNpTight(
        polApplyPremiumTime(
          multiTpl
            .replace(/\{currency\}\s*\{amount\}\s*/g, '')
            .replace(/\{currency\}/g, currency)
            .replace(
              /\{amount\}/g,
              polFormatCurrency(totalPremium, currency).replace(`${currency} `, '')
            )
            .replace(/\{instalments\}/g, polCountWord(numInst)),
          ppTime
        )
      )
    )
  }

  // Non-refundable: policy override wins ('none' = explicitly none; NULL = inherit from quotation)
  const daPolNr = data.policy.nonRefundableType
  const daNrType =
    daPolNr != null ? (daPolNr === 'none' ? null : daPolNr) : data.quotation.nonRefundableType
  const daNrPct =
    data.policy.nonRefundablePercent != null
      ? data.policy.nonRefundablePercent
      : data.quotation.nonRefundablePercent
  // Instalment table — 2 columns: "Xth Instalment due {date}" | "USD X (non-refundable)"
  // One payment: the sentence above already says when
  const listInstalments = data.instalments.length > 1 || DESIGN.daSingleInstalment
  if (data.instalments.length > 0 && listInstalments) {
    ppcpContent.push(polSpacerPts(3))
    const isFirstInstNr = daNrType === 'first_instalment'
    const instDescW = Math.round(POL_BODY_INNER_W * 0.55)
    const instAmtW = POL_BODY_INNER_W - instDescW
    const instRows = data.instalments.map((inst) => {
      const label = `${polOrdinal(inst.instalmentNumber)} Instalment due ${polFormatDateUS(inst.dueDate)}`
      const isNR = inst.isNonRefundable || (isFirstInstNr && inst.instalmentNumber === 1)
      const amtText =
        polFormatCurrency(inst.premiumAmount || inst.amount || 0, currency) +
        (isNR ? ' (non-refundable)' : '')
      return new TableRow({
        children: [
          new TableCell({
            width: { size: instDescW, type: WidthType.DXA },
            borders: polNoBorders(),
            children: [
              new Paragraph({
                spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                children: [
                  new TextRun({ text: label, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: instAmtW, type: WidthType.DXA },
            borders: polNoBorders(),
            children: [
              new Paragraph({
                spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                children: [
                  new TextRun({
                    text: amtText,
                    size: POL_FONT_SIZE,
                    font: 'Arial',
                    color: '000000'
                  })
                ]
              })
            ]
          })
        ]
      })
    })
    ppcpContent.push(
      new Table({
        width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
        margins: POL_TABLE_MARGINS,
        layout: TableLayoutType.FIXED,
        columnWidths: [instDescW, instAmtW],
        rows: instRows
      })
    )
  }

  // Non-refundable percentage note (only for percentage type)
  if (daNrType === 'percentage' && daNrPct) {
    ppcpContent.push(polEmptyP(), polNp(`${polFmtPct(daNrPct)}% of premium is non-refundable.`))
  } else if (
    !listInstalments &&
    (daNrType === 'first_instalment' || data.instalments[0]?.isNonRefundable)
  ) {
    ppcpContent.push(
      polEmptyP(),
      polNp('Non-refundable in case of cancellation, whether before or after inception.')
    )
  }
  if (
    DESIGN.daFullPremiumLoss &&
    data.quotation.fullPremiumLossEnabled &&
    data.quotation.fullPremiumLossText
  )
    ppcpContent.push(polEmptyP(), polNp(htmlToPlainText(data.quotation.fullPremiumLossText).trim()))

  rows.push(makeRow('Premium\nPayment\nCondition\nPrecedent', ppcpContent))

  // PERIOD
  rows.push(makeRow('Period', polBuildPeriodParagraphs(data)))

  // BANK DETAILS — bank name is internal, only show details
  if (data.bank && !bankAtBottom) {
    const bankContent: (Paragraph | Table)[] = []
    for (const line of data.bank.details.split('\n')) {
      if (line.trim())
        bankContent.push(
          new Paragraph({
            spacing: { after: 0, line: 240, lineRule: 'auto' as const },
            children: [
              new TextRun({
                text: line.trim(),
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
    }
    rows.push(makeRow('Bank Details', bankContent))
  }

  // Build main table
  children.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      columnWidths: [POL_TITLE_W, POL_BODY_W],
      layout: TableLayoutType.FIXED,
      borders: {
        top: noBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder
      },
      rows
    })
  )

  // Closing block
  children.push(...polBuildAdviceClosing(data, signatureImageRun))

  const document = new Document({
    numbering: polMakeDocxNumbering(),
    sections: [
      {
        properties: polMakePageProperties(),
        headers: {
          default: new Header({
            children: daHeaderParas.length > 0 ? daHeaderParas : [polEmptyP()]
          })
        },
        footers: { default: adviceFooter },
        children
      }
    ]
  })

  const blob = await polPack(
    document,
    polIsDraftNumber(data.policy.policyNumber),
    undefined,
    'advice'
  )
  const daVName = data.vesselInfo?.name || ''
  const daRevSuffix = data.policy.revisionNumber > 0 ? ` - R${data.policy.revisionNumber}` : ''
  return {
    blob,
    fileName: `${data.policy.policyNumber} - ${daVName} - Debit Advice${daRevSuffix}.docx`
  }
}

// ==================== Credit Advice Export ====================

export async function exportCreditAdviceDocx(policyId: string): Promise<void> {
  const { blob, fileName } = await polInTurn(() => buildCreditAdviceBlob(policyId))
  await polDownloadBlob(blob, fileName, policyId)
}

async function buildCreditAdviceBlobFresh(
  policyId: string
): Promise<{ blob: Blob; fileName: string }> {
  await loadBlueCardFontSize()
  const data = await loadFrozenExportData(policyId)
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const currency = data.quotation.premiumCurrency || 'USD'

  // Load header title setting
  let headerTitles: Record<string, string> = {
    P: 'Protection and Indemnity Certificate',
    H: 'Hull Cover',
    W: 'War Risk Certificate',
    F: 'Freight, Demurrage and Defence Certificate'
  }
  try {
    const settings = data.frozen?.exportSettings ? JSON.stringify(data.frozen.exportSettings) : null
    if (settings) {
      const parsed = JSON.parse(settings)
      if (parsed.headerTitles) headerTitles = { ...headerTitles, ...parsed.headerTitles }
    }
  } catch {
    /* ignore */
  }
  const headerTitle = headerTitles[typeCode] || 'Certificate'

  // Load signature (for closing section — not in footer for CA)
  const { signatureImageRun } = await polLoadSignature(policyId, data.signatureSnapshot)

  // Build header (company details only) + footer
  const caHeaderParas: Paragraph[] = []
  const caHeaderHtml = polSt(data, 'docHeader')
  const caHeaderSpacing = data.sectionTexts.docHeaderSpacing || 220
  if (caHeaderHtml) {
    caHeaderParas.push(
      ...parseHtmlToParagraphs(caHeaderHtml, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: caHeaderSpacing,
        spacingAfter: 0
      })
    )
  }
  const adviceFooter = await polBuildAdviceFooter(null, data.frozen?.exportSettings)

  const caSettings = data.frozen?.exportSettings
  const caCommissionMultiText = policyIntro(caSettings, 'creditAdviceCommissionText')
  const caCommissionSingleText = policyIntro(caSettings, 'creditAdviceCommissionSingleText')

  const children: (Paragraph | Table)[] = []

  // Broker block — load from quotation customer (broker), show at top left with 0 spacing.
  // The hide-broker toggle intentionally does NOT apply here: the CA is the broker's document.
  const brokerEntityId = data.quotation.customerEntityId
  const isBroker = data.quotation.customerType === 'broker'
  const caZeroP = (text: string): Paragraph =>
    new Paragraph({
      spacing: { after: 0, line: 240, lineRule: 'auto' as const },
      children: [new TextRun({ text, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })]
    })
  if (brokerEntityId && isBroker) {
    try {
      // Broker entity + address are frozen on the policy snapshot (first export).
      const brokerEntity = data.frozen?.brokerEntity || null
      if (brokerEntity) {
        children.push(caZeroP(brokerEntity.name))
        const brokerAddr = data.frozen?.brokerAddress || null
        if (brokerAddr) {
          const addrText = brokerAddr.addressLine1 || ''
          if (addrText) {
            for (const line of addrText.split('\n')) {
              if (line.trim()) children.push(caZeroP(line.trim()))
            }
          }
          if (brokerAddr.city || brokerAddr.country) {
            const cityCountry = [brokerAddr.city, brokerAddr.country].filter(Boolean).join(', ')
            children.push(caZeroP(cityCountry))
          }
        }
        if (brokerEntity.phone) children.push(caZeroP(`Phone: ${brokerEntity.phone}`))
        children.push(polEmptyP())
      }
    } catch {
      /* ignore broker load errors */
    }
  }

  // Title block — centered, compact spacing
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'CREDIT ADVICE',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true,
          underline: {}
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'In connection with',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 240, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `M/V ${data.vesselInfo.name.toUpperCase()}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        })
      ]
    })
  )

  // Build main two-column table (same pattern as policy)
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thinBorders = (): ITableCellBorders => ({
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder
  })

  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    return new TableRow({
      // The section content may flow across pages, but the multi-line title must never split
      // across a page boundary — keepLines holds all its lines together on one page.
      children: [
        new TableCell({
          width: { size: POL_TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: [
            new Paragraph({
              keepLines: true,
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: title.toUpperCase(),
                  bold: true,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: POL_BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: content.length > 0 ? content : [polEmptyP()]
        })
      ]
    })
  }

  const rows: TableRow[] = []

  // INSURED — exclude broker entity and c/o line (broker already shown at top of CA)
  const caFilteredData = brokerEntityId
    ? {
        ...data,
        quotation: { ...data.quotation, coName: '' },
        addresses: data.addresses.filter((a) => a.entityId !== brokerEntityId),
        assureds: data.assureds.filter((a) => a.entityId !== brokerEntityId)
      }
    : data
  const insuredContent = polBuildInsuredSection(caFilteredData)
  if (insuredContent.length > 0) rows.push(makeRow('Insured', insuredContent))

  // CREDIT AMOUNT — amount + words on same line
  const totalPremium =
    data.instalments.reduce((sum, i) => sum + (i.premiumAmount || i.amount || 0), 0) ||
    data.policy.premiumAmount ||
    data.quotation.premiumAmount ||
    0
  const commissionPercent = data.policy.commissionPercent || 0
  const commissionAmount = (totalPremium * commissionPercent) / 100
  const creditContent: (Paragraph | Table)[] = [
    new Paragraph({
      spacing: { after: 120, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: polFormatCurrency(Math.round(commissionAmount * 100) / 100, currency),
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        }),
        new TextRun({
          text: ` (${polWords(Math.round(commissionAmount * 100) / 100, currency)})`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  ]
  rows.push(makeRow('Credit Amount', creditContent))

  // DETAILS
  const detailsContent: (Paragraph | Table)[] = []
  detailsContent.push(
    new Paragraph({
      spacing: { after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `Being ${polFmtPct(commissionPercent)}% commission on premium ${polFormatCurrency(totalPremium, currency)}.`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )

  if (data.instalments.length > 0) {
    const numInst = data.instalments.length
    if (numInst === 1) {
      const singleText = caCommissionSingleText
        .replace('{date}', polFormatDateUS(data.instalments[0].dueDate))
        .replace('{instalments}', '1')
      detailsContent.push(
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: [
            new TextRun({ text: singleText, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
          ]
        })
      )
    } else {
      const multiText = caCommissionMultiText.replace('{instalments}', polCountWord(numInst))
      detailsContent.push(
        new Paragraph({
          spacing: { after: 0, line: 240, lineRule: 'auto' as const },
          children: [
            new TextRun({ text: multiText, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
          ]
        })
      )
    }
    if (numInst > 1) {
      // 3pt gap between the commission intro line and the instalment list (matches DA)
      detailsContent.push(polSpacerPts(3))
      const caInstDescW = Math.round(POL_BODY_INNER_W * 0.55)
      const caInstAmtW = POL_BODY_INNER_W - caInstDescW
      const caInstRows = data.instalments.map((inst) => {
        const commAmt =
          inst.commissionAmount != null
            ? inst.commissionAmount
            : Math.round(
                (((inst.premiumAmount || inst.amount || 0) * commissionPercent) / 100) * 100
              ) / 100
        return new TableRow({
          children: [
            new TableCell({
              width: { size: caInstDescW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                  children: [
                    new TextRun({
                      text: `${polOrdinal(inst.instalmentNumber)} Instalment due ${polFormatDateUS(inst.dueDate)}`,
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                })
              ]
            }),
            new TableCell({
              width: { size: caInstAmtW, type: WidthType.DXA },
              borders: polNoBorders(),
              children: [
                new Paragraph({
                  spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                  children: [
                    new TextRun({
                      text: polFormatCurrency(commAmt, currency),
                      size: POL_FONT_SIZE,
                      font: 'Arial',
                      color: '000000'
                    })
                  ]
                })
              ]
            })
          ]
        })
      })
      detailsContent.push(
        new Table({
          width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
          margins: POL_TABLE_MARGINS,
          layout: TableLayoutType.FIXED,
          columnWidths: [caInstDescW, caInstAmtW],
          rows: caInstRows
        })
      )
      detailsContent.push(
        new Paragraph({
          spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
          children: [new TextRun({ text: ' ', size: POL_FONT_SIZE, font: 'Arial' })]
        })
      )
    }
  }
  rows.push(makeRow('Details', detailsContent))

  // PERIOD
  rows.push(makeRow('Period', polBuildPeriodParagraphs(data)))

  // Build main table
  children.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      columnWidths: [POL_TITLE_W, POL_BODY_W],
      layout: TableLayoutType.FIXED,
      borders: {
        top: noBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder
      },
      rows
    })
  )

  // Closing block
  children.push(...polBuildAdviceClosing(data, signatureImageRun, !DESIGN.caSubjectLine))

  const document = new Document({
    numbering: polMakeDocxNumbering(),
    sections: [
      {
        properties: polMakePageProperties(),
        headers: {
          default: new Header({
            children: caHeaderParas.length > 0 ? caHeaderParas : [polEmptyP()]
          })
        },
        footers: { default: adviceFooter },
        children
      }
    ]
  })

  const blob = await polPack(
    document,
    polIsDraftNumber(data.policy.policyNumber),
    undefined,
    'advice'
  )
  const caVName = data.vesselInfo?.name || ''
  const caRevSuffix = data.policy.revisionNumber > 0 ? ` - R${data.policy.revisionNumber}` : ''
  return {
    blob,
    fileName: `${data.policy.policyNumber} - ${caVName} - Credit Advice${caRevSuffix}.docx`
  }
}

// ==================== Document design preview ====================

/** A policy document with a design that is not saved yet, as a PDF (Policy Settings) */
export function previewPolicyDesign(
  policyId: string,
  design: PolicyDesign | null,
  kind: 'policy' | 'da' | 'ca'
): Promise<Uint8Array> {
  return polInTurn(async () => {
    const data = await loadPolicyExportData(policyId)
    if (data.frozen && design)
      data.frozen = {
        ...data.frozen,
        exportSettings: { ...data.frozen.exportSettings, design }
      }
    // Every read of the policy during the build gets this copy
    const before = exportRunCache
    exportRunCache = new Map([[policyId, Promise.resolve(data)]])
    polPreviewing = true
    try {
      let buffer: ArrayBuffer
      if (kind === 'policy') buffer = (await capturePolicyDocxBuffer(policyId)).buffer
      else {
        const built =
          kind === 'da'
            ? await buildDebitAdviceBlobFresh(policyId)
            : await buildCreditAdviceBlobFresh(policyId)
        buffer = await built.blob.arrayBuffer()
      }
      const { blob } = await docxToPdf(buffer, 'preview')
      return new Uint8Array(await blob.arrayBuffer())
    } finally {
      polPreviewing = false
      exportRunCache = before
    }
  })
}

/** A policy document as it prints now, as a PDF (the review before printing) */
export const previewPolicyDocument = (
  policyId: string,
  kind: 'policy' | 'da' | 'ca'
): Promise<Uint8Array> => previewPolicyDesign(policyId, null, kind)

// ==================== Policy Bundle (ZIP) Export ====================

/**
 * Export all policy documents as a single ZIP: policy DOCX, Debit Advice,
 * optional Credit Advice (when there is commission), and each supplied blue card.
 * All content comes from the frozen export snapshot, exactly like the individual exports.
 */
export function exportPolicyBundleZip(
  policyId: string,
  opts: { includeCA?: boolean; blueCards?: { data: BlueCardData; cardType: BlueCardType }[] } = {}
): Promise<void> {
  return polInTurn(() => buildPolicyBundleZip(policyId, opts))
}

async function buildPolicyBundleZip(
  policyId: string,
  opts: { includeCA?: boolean; blueCards?: { data: BlueCardData; cardType: BlueCardType }[] }
): Promise<void> {
  const zip = new JSZip()
  exportRunCache = new Map()
  try {
    await buildPolicyBundleFiles(zip, policyId, opts)
  } finally {
    exportRunCache = null
  }
}

async function buildPolicyBundleFiles(
  zip: JSZip,
  policyId: string,
  opts: { includeCA?: boolean; blueCards?: { data: BlueCardData; cardType: BlueCardType }[] }
): Promise<void> {
  const pol = await capturePolicyDocxBuffer(policyId)
  // generatePolicyDocxBuffer returns fileName WITHOUT extension (the PDF path re-derives it)
  const polFileName = /\.docx$/i.test(pol.fileName) ? pol.fileName : `${pol.fileName}.docx`
  zip.file(polFileName, pol.buffer)

  const da = await buildDebitAdviceBlob(policyId)
  zip.file(da.fileName, da.blob)

  if (opts.includeCA) {
    const ca = await buildCreditAdviceBlob(policyId)
    zip.file(ca.fileName, ca.blob)
  }

  for (const bc of opts.blueCards || []) {
    const built = await buildBlueCardBlob(bc.data, bc.cardType, policyId)
    zip.file(built.fileName, built.blob)
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  const base = pol.fileName.replace(/\.docx$/i, '')
  await polDownloadBlob(zipBlob, `${base} (All Documents).zip`, policyId)
}

// ==================== War Declaration Export ====================

export interface DeclarationFields {
  yearOfAccount: string
  umr: string
  reinsured: string
  assuredText: string
  vesselName: string
  vesselImo: string
  vesselSumInsured: string
  vesselSumInsuredIV: string
  vesselTotalValue: string
  vesselBuilt: string
  vesselGT: string
  vesselType: string
  vesselClass: string
  periodFrom: string
  periodTo: string
  wording: string
  warranties: string
  annualRate: string
  ourShare: string
  trading: string
  riskCode: string
  amlinRef: string
}

export async function loadDeclarationFields(policyId: string): Promise<DeclarationFields> {
  const data = await loadPolicyExportData(policyId)
  const q = data.quotation
  const currency =
    data.vessel?.agreedValueCurrency || q.agreedValueCurrency || q.premiumCurrency || 'USD'
  const curSymbol = currency === 'USD' ? 'US$' : currency

  // Year from inception
  const year = data.policy.inceptionDate
    ? data.policy.inceptionDate.split('-')[0]
    : String(new Date().getFullYear())

  // Load declaration settings
  let umr = ''
  let amlinRef = ''
  let riskCode = '"W" in respect of War Risks Premium\t\t"WB" in respect of War Breach Premium'
  try {
    const parsed = data.frozen?.declarationSettings
    if (parsed) {
      const yearSettings = parsed[year] || {}
      umr = yearSettings.umr || ''
      amlinRef = yearSettings.amlinRef || ''
      if (yearSettings.riskCode) riskCode = yearSettings.riskCode
    }
  } catch {
    /* keep the default declaration values */
  }

  // Assured text
  const assuredLines: string[] = []
  for (const a of data.assureds) {
    const role = a.role ? a.role.toUpperCase() : ''
    assuredLines.push(`${role}:  ${a.name}`)
  }

  // Vessel details
  const vi = data.vesselInfo
  const vesselAV = data.vessel?.agreedValue ?? q.agreedValue ?? 0
  const vesselIV = data.vessel?.ivValue ?? q.ivValue
  const hasIV = q.ivEnabled && vesselIV != null && vesselIV > 0
  const totalValue = hasIV ? vesselAV + vesselIV : vesselAV

  // Classification
  const classification =
    (data.vessel && data.vesselClassificationNames[data.vessel.id]) || vi.classification || ''

  // Period
  const periodFrom = `${polFormatDateUS(data.policy.inceptionDate)}\t\t${polFormatTime(data.policy.inceptionTime)} ${data.policy.timezone || ''}`
  const periodTo = `${polFormatDateUS(data.policy.expiryDate)}\t\t${polFormatTime(data.policy.expiryTime)} ${data.policy.timezone || ''}`

  // Resolve war placeholders ({jwla_code}, {jwla_date}, {tc_text}) from war settings
  const resolveWarPh = (text: string): string => {
    if (!data.warSettings) return text
    return text
      .replace(/\{jwla_code\}/g, data.warSettings.jwlaCode)
      .replace(/\{jwla_date\}/g, data.warSettings.jwlaDate)
      .replace(/\{tc_text\}/g, data.warSettings.tcText)
  }

  // Wording from war conditions
  const wordingLines: string[] = []
  for (const wc of data.warConditions) {
    const def = data.allWarConditions.find((c) => c.id === wc.warConditionId)
    if (def) wordingLines.push(resolveWarPh(wc.textOverride || def.text))
  }

  // Warranties
  const warrantyLines: string[] = []
  for (const wid of data.selectedWarrantyIds) {
    const w = data.allWarranties.find((aw) => aw.id === wid)
    if (w)
      warrantyLines.push(
        resolveWarPh((w.text || (w as PIWarranty & { name?: string }).name) as string)
      )
  }
  for (const cw of data.customWarranties) warrantyLines.push(resolveWarPh(cw.text))

  // Trading: this vessel's own intro first (as the policy), then the quotation's
  let tradingText = ''
  const declIntro =
    (data.vessel
      ? (data.tradingIntros || []).find(
          (ti) => ti.vesselScope && ti.vesselScope.includes(data.vessel!.id)
        )?.text
      : undefined) || q.tradingWarrantyIntro
  if (declIntro) tradingText = resolveWarPh(stripHtml(declIntro))

  // War P&I excess: Section 1 / Section 2 values and rates (War Settings defaults when unset)
  const s1Rate = q.premiumRate ?? data.warSettings?.defaultRate ?? null
  const s2Rate = q.warExcessRate ?? data.warSettings?.defaultExcessRate ?? null
  const warExcess = q.warExcessEnabled
    ? {
        s2Only: Boolean(q.warSection2Only),
        s2Amt: data.vessel?.warExcessAmount ?? q.warExcessAmount ?? 0
      }
    : null
  const fmtAmt = (n: number): string => `${curSymbol} ${n.toLocaleString()}`
  const sumInsured = warExcess
    ? warExcess.s2Only
      ? {
          main: `${fmtAmt(warExcess.s2Amt)} in excess of ${fmtAmt(vesselAV)} primary war P&I risks`,
          second: '',
          total: ''
        }
      : {
          main: `Section 1\t\t${fmtAmt(vesselAV)}`,
          second: `Section 2\t\t${fmtAmt(warExcess.s2Amt)}`,
          total: ''
        }
    : hasIV
      ? {
          main: `A)\tAgreed Insured Value\t\t${fmtAmt(vesselAV)}`,
          second: `B)\tAgreed Increased Value\t\t${fmtAmt(vesselIV!)}`,
          total: fmtAmt(totalValue)
        }
      : { main: fmtAmt(vesselAV), second: '', total: '' }
  const annualRate = warExcess
    ? warExcess.s2Only
      ? s2Rate != null
        ? `${s2Rate} %`
        : ''
      : [
          s1Rate != null ? `Section 1: ${s1Rate} %` : '',
          s2Rate != null ? `Section 2: ${s2Rate} %` : ''
        ]
          .filter(Boolean)
          .join('\n')
    : s1Rate != null
      ? `${s1Rate} %`
      : ''

  return {
    yearOfAccount: year,
    umr,
    reinsured: data.companyName + ', LEBANON.',
    assuredText: assuredLines.join('\n'),
    vesselName: vi.name,
    vesselImo: vesselNumber(vi.imo, vi.registry).text,
    vesselSumInsured: sumInsured.main,
    vesselSumInsuredIV: sumInsured.second,
    vesselTotalValue: sumInsured.total,
    vesselBuilt: vi.built ? String(vi.built) : '',
    vesselGT: vi.gt ? vi.gt.toLocaleString() : '',
    vesselType: vi.type || '',
    vesselClass: classification,
    periodFrom,
    periodTo,
    wording: wordingLines.join('\n\n'),
    warranties: warrantyLines.join('\n\n'),
    annualRate,
    ourShare: data.policy.ourShare != null ? `${data.policy.ourShare} %` : '',
    trading: tradingText,
    riskCode,
    amlinRef
  }
}

export async function exportDeclarationDocx(
  policyId: string,
  fields: DeclarationFields
): Promise<void> {
  // A declaration is issued once per policy: a signed policy re-exports its stored declaration
  // (field edits are ignored). A changed declaration needs a policy revision (new policy row).
  const declKey = 'decl'
  const storedDecl = await polStoredFile(policyId, declKey)
  if (storedDecl) {
    await polDownloadBlob(storedDecl.blob, storedDecl.fileName, policyId)
    return
  }
  const data = await loadFrozenExportData(policyId)

  const FONT = 'Arial'
  const SIZE = 20 // 10pt

  const emptyP = (): Paragraph => new Paragraph({ spacing: { after: 0 }, children: [] })

  const LABEL_W = 1800
  const VALUE_W = 8200

  // Extra top/bottom cell padding to space the sections apart a little more
  const SECTION_MARGINS = { top: 90, bottom: 90, left: 0, right: 0 }

  const labelCell = (text: string): TableCell =>
    new TableCell({
      width: { size: LABEL_W, type: WidthType.DXA },
      borders: polNoBorders(),
      verticalAlign: VerticalAlign.TOP,
      margins: SECTION_MARGINS,
      children: [
        new Paragraph({
          spacing: { after: 0 },
          children: [new TextRun({ text, size: SIZE, font: FONT, bold: true })]
        })
      ]
    })

  const valueCell = (lines: string[]): TableCell =>
    new TableCell({
      width: { size: VALUE_W, type: WidthType.DXA },
      borders: polNoBorders(),
      verticalAlign: VerticalAlign.TOP,
      margins: SECTION_MARGINS,
      children:
        lines.length > 0
          ? lines.map(
              (l) =>
                new Paragraph({
                  spacing: { after: 60, line: 240, lineRule: 'auto' as const },
                  children: [new TextRun({ text: l, size: SIZE, font: FONT })]
                })
            )
          : [emptyP()]
    })

  const makeRow = (label: string, lines: string[]): TableRow =>
    new TableRow({
      children: [labelCell(label), valueCell(lines)]
    })

  const children: (Paragraph | Table)[] = []

  // Title \u2014 two centered bold caps lines (name/declaration + year of account)
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: `${data.companyName.toUpperCase()} WAR COVER \u2013 DECLARATION`,
          size: SIZE,
          font: FONT,
          bold: true
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `YEAR OF ACCOUNT ${fields.yearOfAccount}`,
          size: SIZE,
          font: FONT,
          bold: true
        })
      ]
    })
  )
  children.push(emptyP())

  // Main table \u2014 UMR is the first section (year of account moved into the title)
  const rows: TableRow[] = []

  rows.push(makeRow('UMR:', [fields.umr]))
  rows.push(makeRow('REINSURED:', [fields.reinsured]))
  rows.push(makeRow('ASSURED:', fields.assuredText.split('\n')))

  // Vessel block
  const vesselLines = [`NAME: ${fields.vesselName}`, `IMO: ${fields.vesselImo}`]
  if (fields.vesselSumInsuredIV) {
    vesselLines.push(`SUM INSURED:  ${fields.vesselSumInsured}`)
    vesselLines.push(`\t\t${fields.vesselSumInsuredIV}`)
    // War Section 1 / Section 2 has no total line (Section 2 is in excess of Section 1)
    if (fields.vesselTotalValue) {
      vesselLines.push('')
      vesselLines.push(`\t\tTotal Value:\t\t${fields.vesselTotalValue}`)
    }
  } else {
    vesselLines.push(`INSURED VALUE: ${fields.vesselSumInsured}`)
  }
  vesselLines.push(`BUILT: ${fields.vesselBuilt}`)
  vesselLines.push(`GT:  ${fields.vesselGT}`)
  vesselLines.push(`TYPE: ${fields.vesselType}`)
  vesselLines.push(`CLASS: ${fields.vesselClass}`)
  rows.push(makeRow('VESSEL(S):', vesselLines))

  // Period — no blank line between the dates (tighter spacing)
  rows.push(makeRow('PERIOD:', [`From ${fields.periodFrom}`, `To     ${fields.periodTo}`]))

  // Wording
  rows.push(
    makeRow(
      'WORDING',
      fields.wording.split('\n').filter((l) => l.trim())
    )
  )

  // Warranties
  rows.push(
    makeRow(
      'WARRANTIES',
      fields.warranties.split('\n').filter((l) => l.trim())
    )
  )

  // Annual Rate
  rows.push(makeRow('ANNUAL\nRATE:', fields.annualRate.split('\n')))

  // Our Share
  rows.push(makeRow('OUR\nSHARE:', [fields.ourShare]))

  // Trading
  rows.push(
    makeRow(
      'TRADING:',
      fields.trading.split('\n').filter((l) => l.trim())
    )
  )

  // Risk Code
  rows.push(
    makeRow(
      'RISK CODE:',
      fields.riskCode.split('\n').filter((l) => l.trim())
    )
  )

  // Amlin Ref
  rows.push(makeRow('AMLIN\nREF:', [fields.amlinRef]))

  children.push(
    new Table({
      width: { size: 10000, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [LABEL_W, VALUE_W],
      borders: {
        top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
      },
      rows
    })
  )

  const document = new Document({
    sections: [
      {
        properties: { page: { margin: { top: 900, bottom: 900, left: 900, right: 900 } } },
        children
      }
    ]
  })

  const blob = await polPack(document, polIsDraftNumber(data.policy.policyNumber))
  const vName = data.vesselInfo?.name || ''
  const declFile = { blob, fileName: `${data.policy.policyNumber} - ${vName} (Declaration).docx` }
  await polStoreFile(policyId, declKey, declFile)
  await polDownloadBlob(declFile.blob, declFile.fileName, policyId)
}

// ============================================================================
// ENDORSEMENT EXPORT
// ============================================================================

async function loadEndorsementExportData(
  policyId: string,
  endorsementId: string
): Promise<{
  data: PolicyExportData
  endorsement: PolicyEndorsement
  sections: EndorsementSection[]
  instalments: EndorsementInstalment[]
}> {
  const data = await loadFrozenExportData(policyId)
  const endorsement = await window.api.endorsementGet(endorsementId)
  if (!endorsement) throw new Error('Endorsement not found')
  const sections = await window.api.endorsementGetSections(endorsementId)
  const instalments = await window.api.endorsementGetInstalments(endorsementId)
  return {
    data,
    endorsement,
    sections: Array.isArray(sections) ? sections : [],
    instalments: Array.isArray(instalments) ? instalments : []
  }
}

export function exportEndorsementDocx(policyId: string, endorsementId: string): Promise<void> {
  return polInTurn(() => buildEndorsementDocx(policyId, endorsementId))
}

async function buildEndorsementDocx(policyId: string, endorsementId: string): Promise<void> {
  // A signed endorsement re-exports its stored file (see polFrozenFile)
  const storedEnd = await polStoredFile(policyId, `end:${endorsementId}`)
  if (storedEnd) {
    await polDownloadBlob(storedEnd.blob, storedEnd.fileName, policyId)
    return
  }
  await loadBlueCardFontSize()
  const { data, endorsement, sections } = await loadEndorsementExportData(policyId, endorsementId)
  polApplyDesign(data)
  const all = await window.api.endorsementList(policyId)
  const before = (Array.isArray(all) ? all : []).filter(
    (e) => e.endorsementNumber < endorsement.endorsementNumber
  )
  const page = endorsement.page || endorsementPageOf(data, endorsement, before)
  const body = endorsement.page
    ? endorsementBody(endorsement.page)
    : {
        lead: '',
        blocks: sections
          .filter((s) => s.isEnabled)
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((s): EndorsementBlock => {
            const html = polIsHtml(s.content)
              ? s.content
              : `<p>${escapeHtml(s.content).replace(/\n/g, '</p><p>')}</p>`
            return s.isFullWidth
              ? { kind: 'html', html }
              : { kind: 'htmlRow', title: s.sectionTitle.toUpperCase(), html }
          })
      }
  const { sigBuf } = await polLoadSignature(policyId, data.signatureSnapshot)
  const blob = await polEndorsementBlob(page, endorsement.endorsementNumber, body, {
    header: polSt(data, 'docHeader') || '',
    headerSpacing: data.sectionTexts.docHeaderSpacing,
    settings: data.frozen?.exportSettings || {},
    signature: endorsement.signedAt ? sigBuf : null
  })
  const vName = page.vesselName
  const endFile = {
    blob,
    fileName: `${data.policy.policyNumber} - ${vName} (Endorsement ${endorsement.endorsementNumber}).docx`
  }
  await polStoreFile(policyId, `end:${endorsementId}`, endFile)
  await polDownloadBlob(endFile.blob, endFile.fileName, policyId)
}

/** The heading of an endorsement written in the premium form of an app policy */
function endorsementPageOf(
  data: PolicyExportData,
  endorsement: PolicyEndorsement,
  before: PolicyEndorsement[]
): EndorsementPage {
  const p = data.policy
  const time = (t: string | null | undefined): string =>
    `${polFormatTime(t)} ${p.timezone || ''}`.trim()
  const order = data.assureds.map((a) => a.entityId)
  const insured = [...data.addresses]
    .sort((a, b) =>
      a.order != null && b.order != null && a.order !== b.order
        ? a.order - b.order
        : order.indexOf(a.entityId || '') - order.indexOf(b.entityId || '')
    )
    .map((a) => ({
      name: String(a.entityName || ''),
      role: a.role || '',
      address: a.addressText || a.address || a.country || ''
    }))
  const code = data.quotation.quotationTypeCode || 'P'
  const titles = data.frozen?.exportSettings?.headerTitles as Record<string, string> | undefined
  const careOf = careOfName(
    data.quotation,
    data.assureds.find((a) => a.role?.toLowerCase().includes('broker'))?.name
  )
  return {
    cover: titles?.[code] || DEFAULT_COVER_TITLES[code] || 'Certificate',
    policyNumber: p.policyNumber,
    ...headingAfter(
      {
        vesselName: data.vesselInfo?.name || '',
        insured: insured.length
          ? insured
          : data.assureds.map((a) => ({ name: a.name, role: a.role || '', address: '' }))
      },
      before.flatMap((e) => (e.page && e.status !== 'draft' ? [e.page] : []))
    ),
    insuredNote: polHtmlToLines(polSt(data, 'insuredFooter')).trim(),
    careOf: (!p.hideBroker && careOf) || '',
    from: p.inceptionDate || '',
    fromTime: time(p.inceptionTime),
    to: p.expiryDate || '',
    toTime: time(p.expiryTime),
    withAdvice: !!endorsement.affectsDebitAdvice,
    dates: [{ date: endorsement.effectiveDate, time: time(p.inceptionTime), about: '' }],
    fields: {},
    ends: [],
    starts: [],
    lead: '',
    classLine: '',
    paragraphs: [],
    extra: '',
    closing: polHtmlToLines(data.frozen?.endorsementClosingText || '').trim(),
    // Also those issued before the app was used
    earlier: Array.from(
      { length: Math.max(0, endorsement.endorsementNumber - 1) },
      (_, i) => i + 1
    ),
    city: p.closingCity || 'Beirut',
    issuedOn: localTodayISO()
  }
}

interface EndorsementLook {
  /** Letterhead (HTML) */
  header: string
  headerSpacing?: number
  settings: PolicyExportSettings
  signature?: Uint8Array | null
}

/** The page of an endorsement as the office writes it, for any policy. The design is set already */
async function polEndorsementBlob(
  page: EndorsementPage,
  number: number,
  body: { lead: string; blocks: EndorsementBlock[] },
  look: EndorsementLook
): Promise<Blob> {
  const W = POL_CONTENT_W
  const LABEL = Math.round(W * 0.3)
  const run = (text: string, bold = false, underline = false): TextRun =>
    new TextRun({
      text,
      size: POL_FONT_SIZE,
      font: 'Arial',
      color: '000000',
      bold,
      ...(underline && { underline: {} })
    })
  const line = (
    text: string,
    o: { bold?: boolean; underline?: boolean; align?: 'center' | 'right'; after?: number } = {}
  ): Paragraph =>
    new Paragraph({
      alignment:
        o.align === 'center'
          ? AlignmentType.CENTER
          : o.align === 'right'
            ? AlignmentType.RIGHT
            : AlignmentType.LEFT,
      spacing: { before: 0, after: o.after || 0, line: 240, lineRule: 'auto' as const },
      children: [run(text, o.bold, o.underline)]
    })
  type Cell = { w: number; content: (Paragraph | Table)[]; bottom?: boolean }
  const table = (rows: Cell[][]): Table =>
    new Table({
      width: { size: W, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: rows[0].map((c) => c.w),
      rows: rows.map(
        (cells) =>
          new TableRow({
            cantSplit: true,
            children: cells.map(
              (c) =>
                new TableCell({
                  width: { size: c.w, type: WidthType.DXA },
                  borders: polNoBorders(),
                  verticalAlign: c.bottom ? VerticalAlign.BOTTOM : VerticalAlign.TOP,
                  margins: { top: 0, bottom: 0, left: 0, right: 60 },
                  children: c.content
                })
            )
          })
      )
    })
  // The office leaves one empty line between two parts of the page
  const gap = (): Paragraph =>
    new Paragraph({
      spacing: { before: 0, after: 0, line: POL_FONT_SIZE * 12, lineRule: 'exact' as const },
      children: []
    })
  const companies = (
    list: EndorsedCompany[],
    title: string,
    share: number,
    bold = false
  ): Table => {
    const lead = title ? LABEL : 0
    const name = Math.round((W - lead) * share)
    const role = W - lead - name
    return table(
      list.map((c, i) => [
        ...(title ? [{ w: lead, content: [line(i ? '' : title, { bold: true })] }] : []),
        {
          w: name,
          content: [
            line(c.name, { bold }),
            ...addressLines(c.address).map((l) => line(l, { bold }))
          ]
        },
        { w: role, content: [line(c.role ? `\u201cas ${c.role}\u201d` : '', { bold })] }
      ])
    )
  }
  const row = (title: string, content: (Paragraph | Table)[]): Table =>
    table([
      [
        { w: LABEL, content: [line(title, { bold: true })] },
        { w: W - LABEL, content: content.length ? content : [line('')] }
      ]
    ])

  const children: (Paragraph | Table)[] = [
    line(`ENDORSEMENT N\u00b0 ${number}`, { bold: true, underline: true, align: 'center' }),
    line('In connection with', { align: 'center' }),
    line(`${page.cover} ${page.policyNumber}`, { align: 'center' }),
    ...(page.withAdvice ? [line('And the relative Debit Advice', { align: 'center' })] : []),
    line(`M/V ${page.vesselName.toUpperCase()}`, { bold: true, align: 'center' }),
    gap(),
    gap()
  ]
  if (page.insured.length) children.push(companies(page.insured, '', 0.64, true))
  if (page.insured.length && page.insuredNote.trim())
    children.push(...addressLines(page.insuredNote).map((l) => line(l, { bold: true })))
  if (page.careOf.trim()) children.push(line(`c/o ${page.careOf.trim()}`, { bold: true }))
  if (page.insured.length || page.careOf.trim()) children.push(gap())

  // From / To, then the effective date under the same columns
  const label = Math.round(W * 0.075)
  const date = Math.round(W * 0.225)
  const time = W - LABEL - label - date
  const dated = (title: string, mark: string, day: string, at: string): Cell[] => [
    { w: LABEL, content: [line(title, { bold: true })] },
    { w: label, content: [line(mark)] },
    { w: date, content: [line(polFormatDateUS(day))] },
    { w: time, content: [line(at)] }
  ]
  if (page.from || page.to)
    children.push(
      table([
        dated('PERIOD', 'From', page.from, page.fromTime),
        dated('', 'To', page.to, page.toTime)
      ]),
      gap()
    )
  children.push(
    line('ENDORSEMENT', { bold: true }),
    table(
      page.dates.map((d, i) => [
        { w: LABEL, content: [line(i ? '' : 'EFFECTIVE DATE', { bold: true })] },
        { w: label + date, content: [line(polFormatDateUS(d.date))] },
        { w: time, content: [line(`${d.time}${d.about ? ` (${d.about})` : ''}`.trim())] }
      ])
    ),
    gap()
  )

  const text = (t: string): Paragraph[] =>
    addressLines(t).map(
      (l) =>
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
          children: [run(l)]
        })
    )
  const html = (h: string): Paragraph[] =>
    parseHtmlToParagraphs(h, { size: POL_FONT_SIZE, font: 'Arial' })
  if (body.lead) children.push(...text(body.lead), gap())
  for (const b of body.blocks) {
    if (b.kind === 'text') children.push(...text(b.text))
    else if (b.kind === 'html') children.push(...html(b.html))
    else if (b.kind === 'htmlRow') children.push(row(b.title, html(b.html)))
    else if (b.kind === 'row')
      children.push(
        row(
          b.title,
          b.lines.map((l) => line(l))
        )
      )
    else {
      children.push(companies(b.list, b.title, b.title ? 0.62 : 0.48))
      if (b.note.trim())
        children.push(
          ...(b.title
            ? [
                row(
                  '',
                  addressLines(b.note).map((l) => line(l))
                )
              ]
            : text(b.note))
        )
    }
    children.push(gap())
  }

  children.push(
    ...text(closingText(page)),
    gap(),
    line(`Drawn up in Duplicate, in ${page.city || 'Beirut'} on ${polFormatDateUS(page.issuedOn)}`),
    gap(),
    table([
      [
        { w: Math.round(W / 2), content: [line('THE INSURED', { bold: true })] },
        {
          w: W - Math.round(W / 2),
          content: [
            line('THE INSURER', { bold: true, align: 'right' }),
            ...(look.signature
              ? [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [
                      new ImageRun({
                        data: look.signature,
                        transformation: { width: 150, height: 75 },
                        type: 'png'
                      })
                    ]
                  })
                ]
              : [])
          ]
        }
      ]
    ])
  )

  const header = look.header
    ? parseHtmlToParagraphs(look.header, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: look.headerSpacing || 220,
        spacingAfter: 0
      })
    : [polEmptyP()]
  const document = new Document({
    numbering: polMakeDocxNumbering(),
    sections: [
      {
        properties: polMakePageProperties(),
        headers: { default: new Header({ children: header }) },
        footers: { default: await polBuildAdviceFooter(null, look.settings) },
        children
      }
    ]
  })
  return polPack(document, polIsDraftNumber(page.policyNumber))
}

/** What an endorsement page takes from the settings, whatever its policy */
async function endorsementLook(): Promise<EndorsementLook> {
  const [raw, st] = await allLoaded([
    exportSetting('policyExportSettings'),
    window.api.piGetSectionTexts()
  ])
  let settings: PolicyExportSettings = {}
  try {
    if (raw) settings = JSON.parse(raw)
  } catch {
    /* unreadable: the defaults */
  }
  polSetDesign(resolvePolicyDesign(settings.design))
  return { header: st?.docHeader || '', headerSpacing: st?.docHeaderSpacing, settings }
}

/** The Word file of an endorsement written in the endorsement window */
export function endorsementWordFile(page: EndorsementPage, number: number): Promise<Blob> {
  return polInTurn(async () =>
    polEndorsementBlob(page, number, endorsementBody(page), await endorsementLook())
  )
}

/** The same page as a PDF, to read before it is made */
export async function previewEndorsement(
  page: EndorsementPage,
  number: number
): Promise<Uint8Array> {
  const file = await endorsementWordFile(page, number)
  const { blob } = await docxToPdf(await file.arrayBuffer(), 'preview')
  return new Uint8Array(await blob.arrayBuffer())
}

export function exportEndorsementDADocx(policyId: string, endorsementId: string): Promise<void> {
  return polInTurn(() => buildEndorsementDADocx(policyId, endorsementId))
}

async function buildEndorsementDADocx(policyId: string, endorsementId: string): Promise<void> {
  // A signed endorsement re-exports its stored file (see polFrozenFile)
  const storedEnd = await polStoredFile(policyId, `end-da:${endorsementId}`)
  if (storedEnd) {
    await polDownloadBlob(storedEnd.blob, storedEnd.fileName, policyId)
    return
  }
  await loadBlueCardFontSize()
  const { data, endorsement, instalments } = await loadEndorsementExportData(
    policyId,
    endorsementId
  )
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const currency = endorsement.premiumCurrency || data.quotation.premiumCurrency || 'USD'

  let headerTitles: Record<string, string> = {
    P: 'Protection and Indemnity Certificate',
    H: 'Hull Cover',
    W: 'War Risk Certificate',
    F: 'Freight, Demurrage and Defence Certificate'
  }
  try {
    const settings = data.frozen?.exportSettings ? JSON.stringify(data.frozen.exportSettings) : null
    if (settings) {
      const parsed = JSON.parse(settings)
      if (parsed.headerTitles) headerTitles = { ...headerTitles, ...parsed.headerTitles }
    }
  } catch {
    /* ignore */
  }
  const headerTitle = (headerTitles[typeCode] || 'Certificate').toUpperCase()

  const { signatureImageRun } = await polLoadSignature(policyId, data.signatureSnapshot)

  const hdrParas: Paragraph[] = []
  const hdrHtml = polSt(data, 'docHeader')
  const hdrSpacing = data.sectionTexts.docHeaderSpacing || 220
  if (hdrHtml) {
    hdrParas.push(
      ...parseHtmlToParagraphs(hdrHtml, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: hdrSpacing,
        spacingAfter: 0
      })
    )
  }
  const bankAtBottom = DESIGN.bankPosition === 'bottom' && !!data.bank?.details.trim()
  const adviceFooter = await polBuildAdviceFooter(
    null,
    data.frozen?.exportSettings,
    bankAtBottom ? { details: data.bank!.details, currency } : null
  )

  const children: (Paragraph | Table)[] = []

  // Title block — matches screenshot layout
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'DEBIT ADVICE',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true,
          underline: {}
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'In connection with',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `Endorsement N° ${endorsement.endorsementNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 240, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `M/V ${data.vesselInfo.name.toUpperCase()}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        })
      ]
    })
  )

  // Preamble
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 120, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `This Debit Advice shall be deemed to be attached to and forming an integral part of Endorsement N° ${endorsement.endorsementNumber} - ${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thinBorders = (): ITableCellBorders => ({
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder
  })

  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    return new TableRow({
      // The section content may flow across pages, but the multi-line title must never split
      // across a page boundary — keepLines holds all its lines together on one page.
      children: [
        new TableCell({
          width: { size: POL_TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: [
            new Paragraph({
              keepLines: true,
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: title,
                  bold: true,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000'
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: POL_BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: content.length > 0 ? content : [polEmptyP()]
        })
      ]
    })
  }

  const rows: TableRow[] = []

  // INSURED — same as policy DA
  const insuredContent = polBuildInsuredSection(data)
  if (insuredContent.length > 0) rows.push(makeRow('INSURED', insuredContent))

  // ADDITIONAL PREMIUM / CREDIT PREMIUM — amount bold + words
  const premiumAmt = Number(endorsement.premiumAmount) || 0
  const absPremium = Math.abs(premiumAmt)
  const premLabel = premiumAmt < 0 ? 'CREDIT PREMIUM' : 'ADDITIONAL PREMIUM'
  const premiumContent: (Paragraph | Table)[] = [
    new Paragraph({
      spacing: { after: 40, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: polFormatCurrency(absPremium, currency),
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        }),
        new TextRun({
          text: ` (${polWords(absPremium, currency)})`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  ]
  // Pro-rata line if endorsement is pro-rata
  if (endorsement.isProRata && endorsement.annualPremium) {
    premiumContent.push(
      polNp(`Pro-rata ${polFormatCurrency(Number(endorsement.annualPremium), currency)} per annum`)
    )
  }
  rows.push(makeRow(premLabel, premiumContent))

  // ADDITIONAL PREMIUM PAYMENT CONDITION PRECEDENT
  const ppcpContent: (Paragraph | Table)[] = []
  const ppTime = polPremiumPaymentTime(data)

  if (instalments.length === 1) {
    ppcpContent.push(
      polNp(
        `Additional Premium shall be payable on ${polFormatDateUS(instalments[0].dueDate)} at ${ppTime}, time being of the essence.`
      )
    )
  } else if (instalments.length > 1) {
    ppcpContent.push(
      polNp(
        `Additional Premium ${polFormatCurrency(absPremium, currency)} shall be payable in ${instalments.length} Instalments on the following dates, at ${ppTime}, time being of the essence:`
      )
    )
    ppcpContent.push(polEmptyP())

    // Instalment table — same pattern as policy DA
    const instDescW = Math.round(POL_BODY_INNER_W * 0.55)
    const instAmtW = POL_BODY_INNER_W - instDescW
    const instRows = instalments.map((inst) => {
      const label = `${polOrdinal(inst.instalmentNumber)} Instalment due ${polFormatDateUS(inst.dueDate)}`
      const amtText = polFormatCurrency(Number(inst.premiumAmount) || 0, currency)
      return new TableRow({
        children: [
          new TableCell({
            width: { size: instDescW, type: WidthType.DXA },
            borders: polNoBorders(),
            children: [
              new Paragraph({
                spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                children: [
                  new TextRun({ text: label, size: POL_FONT_SIZE, font: 'Arial', color: '000000' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: instAmtW, type: WidthType.DXA },
            borders: polNoBorders(),
            children: [
              new Paragraph({
                spacing: { after: 0, line: 240, lineRule: 'auto' as const },
                children: [
                  new TextRun({
                    text: amtText,
                    size: POL_FONT_SIZE,
                    font: 'Arial',
                    color: '000000'
                  })
                ]
              })
            ]
          })
        ]
      })
    })
    ppcpContent.push(
      new Table({
        width: { size: POL_BODY_INNER_W, type: WidthType.DXA },
        margins: POL_TABLE_MARGINS,
        layout: TableLayoutType.FIXED,
        columnWidths: [instDescW, instAmtW],
        rows: instRows
      })
    )
    ppcpContent.push(polEmptyP())
  }

  if (ppcpContent.length > 0) {
    rows.push(makeRow(`Additional\nPremium Payment\nCondition\nPrecedent`, ppcpContent))
  }

  // PERIOD — from endorsement effective date to policy expiry
  rows.push(makeRow('Period', polBuildEndorsementPeriod(endorsement.effectiveDate, data)))

  // BANK DETAILS
  if (data.bank && !bankAtBottom) {
    const bankContent: (Paragraph | Table)[] = []
    for (const line of data.bank.details.split('\n')) {
      if (line.trim())
        bankContent.push(
          new Paragraph({
            spacing: { after: 0, line: 240, lineRule: 'auto' as const },
            children: [
              new TextRun({
                text: line.trim(),
                size: POL_FONT_SIZE,
                font: 'Arial',
                color: '000000'
              })
            ]
          })
        )
    }
    rows.push(makeRow('Bank Details', bankContent))
  }

  children.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      columnWidths: [POL_TITLE_W, POL_BODY_W],
      layout: TableLayoutType.FIXED,
      borders: {
        top: noBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder
      },
      rows
    })
  )

  // Closing
  children.push(...polBuildAdviceClosing(data, signatureImageRun))

  const document = new Document({
    numbering: polMakeDocxNumbering(),
    sections: [
      {
        properties: polMakePageProperties(),
        headers: {
          default: new Header({ children: hdrParas.length > 0 ? hdrParas : [polEmptyP()] })
        },
        footers: { default: adviceFooter },
        children
      }
    ]
  })

  const blob = await polPack(
    document,
    polIsDraftNumber(data.policy.policyNumber),
    undefined,
    'advice'
  )
  const vName = data.vesselInfo?.name || ''
  const endFile = {
    blob,
    fileName: `${data.policy.policyNumber} - ${vName} (Endorsement ${endorsement.endorsementNumber} DA).docx`
  }
  await polStoreFile(policyId, `end-da:${endorsementId}`, endFile)
  await polDownloadBlob(endFile.blob, endFile.fileName, policyId)
}

export function exportEndorsementCADocx(policyId: string, endorsementId: string): Promise<void> {
  return polInTurn(() => buildEndorsementCADocx(policyId, endorsementId))
}

async function buildEndorsementCADocx(policyId: string, endorsementId: string): Promise<void> {
  // A signed endorsement re-exports its stored file (see polFrozenFile)
  const storedEnd = await polStoredFile(policyId, `end-ca:${endorsementId}`)
  if (storedEnd) {
    await polDownloadBlob(storedEnd.blob, storedEnd.fileName, policyId)
    return
  }
  await loadBlueCardFontSize()
  const { data, endorsement, instalments } = await loadEndorsementExportData(
    policyId,
    endorsementId
  )
  polApplyDesign(data)
  const typeCode = data.quotation.quotationTypeCode || 'P'
  const currency = endorsement.premiumCurrency || data.quotation.premiumCurrency || 'USD'
  const commPct =
    Number(endorsement.commissionPercent) || Number(data.policy.commissionPercent) || 0

  let headerTitles: Record<string, string> = {
    P: 'Protection and Indemnity Certificate',
    H: 'Hull Cover',
    W: 'War Risk Certificate',
    F: 'Freight, Demurrage and Defence Certificate'
  }
  try {
    const settings = data.frozen?.exportSettings ? JSON.stringify(data.frozen.exportSettings) : null
    if (settings) {
      const parsed = JSON.parse(settings)
      if (parsed.headerTitles) headerTitles = { ...headerTitles, ...parsed.headerTitles }
    }
  } catch {
    /* ignore */
  }
  const headerTitle = (headerTitles[typeCode] || 'Certificate').toUpperCase()

  const { signatureImageRun } = await polLoadSignature(policyId, data.signatureSnapshot)

  const hdrParas: Paragraph[] = []
  const hdrHtml = polSt(data, 'docHeader')
  const hdrSpacing = data.sectionTexts.docHeaderSpacing || 220
  if (hdrHtml) {
    hdrParas.push(
      ...parseHtmlToParagraphs(hdrHtml, {
        size: 18,
        font: 'Times New Roman',
        color: polInk('666666'),
        overhang: 200,
        lineSpacing: hdrSpacing,
        spacingAfter: 0
      })
    )
  }
  const adviceFooter = await polBuildAdviceFooter(null, data.frozen?.exportSettings)

  const children: (Paragraph | Table)[] = []

  // Title
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 20, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `CREDIT ADVICE — Endorsement No. ${endorsement.endorsementNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true,
          underline: {}
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: 'In connection with',
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `${headerTitle} ${data.policy.policyNumber}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000'
        })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 240, line: 240, lineRule: 'auto' as const },
      children: [
        new TextRun({
          text: `M/V ${data.vesselInfo.name.toUpperCase()}`,
          size: POL_FONT_SIZE,
          font: 'Arial',
          color: '000000',
          bold: true
        })
      ]
    })
  )

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const thinBorders = (): ITableCellBorders => ({
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder
  })

  function makeRow(title: string, content: (Paragraph | Table)[]): TableRow {
    return new TableRow({
      // The section content may flow across pages, but the title must never split across a
      // page boundary — keepLines holds all its lines together on one page.
      children: [
        new TableCell({
          width: { size: POL_TITLE_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: [
            new Paragraph({
              keepLines: true,
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 80, line: 240, lineRule: 'auto' as const },
              children: [
                new TextRun({
                  text: title,
                  size: POL_FONT_SIZE,
                  font: 'Arial',
                  color: '000000',
                  bold: true
                })
              ]
            })
          ]
        }),
        new TableCell({
          width: { size: POL_BODY_W, type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          borders: thinBorders(),
          margins: polRowMargins(true),
          children: content.length > 0 ? content : [polEmptyP()]
        })
      ]
    })
  }

  const rows: TableRow[] = []

  // Commission
  const premiumAmt = Math.abs(Number(endorsement.premiumAmount) || 0)
  const totalComm = (premiumAmt * commPct) / 100
  rows.push(
    makeRow('COMMISSION', [
      polNp(
        `${commPct}% of ${currency} ${premiumAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })} = ${currency} ${totalComm.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
      )
    ])
  )

  // Commission per instalment
  if (instalments.length > 0) {
    const instContent: (Paragraph | Table)[] = []
    for (const inst of instalments) {
      const commAmt = Number(inst.commissionAmount) || 0
      instContent.push(
        polNp(
          `${polOrdinal(inst.instalmentNumber)} instalment: ${currency} ${commAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })} due ${polFormatDateUS(inst.dueDate)}`
        )
      )
    }
    rows.push(makeRow('INSTALMENTS', instContent))
  }

  // PERIOD — from endorsement effective date to policy expiry
  rows.push(makeRow('Period', polBuildEndorsementPeriod(endorsement.effectiveDate, data)))

  children.push(
    new Table({
      width: { size: POL_CONTENT_W, type: WidthType.DXA },
      columnWidths: [POL_TITLE_W, POL_BODY_W],
      layout: TableLayoutType.FIXED,
      borders: {
        top: noBorder,
        bottom: noBorder,
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder
      },
      rows
    })
  )

  // Closing — endorsement CA omits the "Subject to the terms..." line
  const closingParas = polBuildAdviceClosing(data, signatureImageRun, !DESIGN.caSubjectLine)
  children.push(...closingParas)

  const document = new Document({
    sections: [
      {
        properties: polMakePageProperties(),
        // A draft needs a header to carry its watermark
        headers:
          hdrParas.length > 0 || polIsDraftNumber(data.policy.policyNumber)
            ? { default: new Header({ children: hdrParas.length > 0 ? hdrParas : [polEmptyP()] }) }
            : undefined,
        footers: adviceFooter ? { default: adviceFooter } : undefined,
        children
      }
    ]
  })

  const blob = await polPack(
    document,
    polIsDraftNumber(data.policy.policyNumber),
    undefined,
    'advice'
  )
  const vName = data.vesselInfo?.name || ''
  const endFile = {
    blob,
    fileName: `${data.policy.policyNumber} - ${vName} (Endorsement ${endorsement.endorsementNumber} CA).docx`
  }
  await polStoreFile(policyId, `end-ca:${endorsementId}`, endFile)
  await polDownloadBlob(endFile.blob, endFile.fileName, policyId)
}
