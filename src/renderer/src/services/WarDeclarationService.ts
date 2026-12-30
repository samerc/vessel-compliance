import {
  AlignmentType,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType
} from 'docx'
import {
  DECLARATION_SETTINGS_KEY,
  declarationYear,
  parseDeclarationSettings,
  type DeclarationContent,
  type DeclarationSettings
} from '../../../shared/warDeclaration'
import { parsePeriodStart } from '../../../shared/periodText'
import { vesselNumber } from '../../../shared/vesselNumbers'
import type {
  PIWarranty,
  VesselAssured,
  VesselDynamicPolicy,
  WarCondition,
  WarSettings
} from '../../../shared/types'
import {
  DEFAULT_TIMEZONE_OPTIONS,
  defaultExpiry,
  quotationPeriodMonths
} from '../utils/coverPeriod'
import { asArray, ok } from '../utils/ipc'
import { stripHtml } from '../utils/htmlToPdfText'
import { isCareOfRole } from '../utils/policyAssureds'
import { resolveRenewalStart, typedPolicyStart } from '../utils/policyUtils'
import { recordDate } from '../utils/scanPolicyForm'
import { loadVesselRecord } from '../utils/scanVessel'
import { loadAssuredLists } from '../utils/assuredDraft'
import { getReportSettings } from './ReportSettingsService'
import {
  loadPolicyExportData,
  loadQuotationCover,
  polFormatDateUS,
  polFormatTime,
  polNoBorders,
  type PolicyExportData
} from './PolicyExportService'

/** Where the texts come from: the policy of the app, else the quotation, else the vessel alone */
export interface DeclarationSource {
  vesselId: string
  quotationId?: string | null
  policyId?: string | null
}

export const loadDeclarationSettings = async (): Promise<DeclarationSettings> =>
  parseDeclarationSettings(ok(await window.api.getSetting(DECLARATION_SETTINGS_KEY)))

/** The start and what follows from it: the usual year, and the references of that year */
export function withStart(
  c: DeclarationContent,
  start: { fromDate: string; fromTime: string },
  settings: DeclarationSettings,
  months = 12
): DeclarationContent {
  const year = start.fromDate.slice(0, 4)
  const end = start.fromDate ? defaultExpiry(start.fromDate, start.fromTime, months) : null
  return {
    ...c,
    ...start,
    ...(end && { toDate: end.expiryDate, toTime: end.expiryTime }),
    // Another year of account has other references; within it, what was typed stays
    ...(year &&
      year !== c.yearOfAccount && { yearOfAccount: year, ...declarationYear(settings, year) })
  }
}

const plain = (text: string): string => (/<[a-z/]/i.test(text) ? stripHtml(text) : text).trim()

const withWarSettings = (text: string, war: WarSettings | null): string =>
  plain(
    war
      ? text
          .replace(/\{jwla_code\}/g, war.jwlaCode)
          .replace(/\{jwla_date\}/g, war.jwlaDate)
          .replace(/\{tc_text\}/g, war.tcText)
      : text
  )
    .replace(/ {2,}/g, ' ')
    .replace(/ \./g, '.')

const amount = (currency: string, n: number): string =>
  `${currency === 'USD' ? 'US$' : `${currency} `}${n.toLocaleString('en-US')}`

// Old quotations keep the assureds of every vessel unlabelled, so a line can come twice
const onlyOnce = (line: string, i: number, all: string[]): boolean => all.indexOf(line) === i

const assuredLine = (role: string | null | undefined, name: string): string =>
  role ? `${role.toUpperCase()}: ${name}` : name

/** "AL BAHRIAH INSURANCE & REINSURANCE SAL" signs its declarations as "AL BAHRIAH" */
const office = (companyName: string): Pick<DeclarationContent, 'title' | 'reinsured'> => {
  const name = companyName.trim().toUpperCase()
  return {
    title: name.replace(/\s+(?:RE)?INSURANCE\b.*$/, ''),
    reinsured: `${name.replace(/&/g, 'AND')}, LEBANON.`
  }
}

const NO_PERIOD = {
  yearOfAccount: '',
  umr: '',
  amlinRef: '',
  riskCode: '',
  fromDate: '',
  fromTime: '12:00',
  toDate: '',
  toTime: '12:00',
  timezone: DEFAULT_TIMEZONE_OPTIONS[0],
  // The office cedes the whole war cover
  orderCeded: '100 %'
}

function fromCover(data: PolicyExportData): DeclarationContent {
  const { quotation: q, vessel, vesselInfo: vi, warSettings: war } = data
  const currency =
    vessel?.agreedValueCurrency || q.agreedValueCurrency || q.premiumCurrency || 'USD'
  const value = Number(vessel?.agreedValue ?? q.agreedValue ?? 0)
  const iv = q.ivEnabled ? Number(vessel?.ivValue ?? q.ivValue ?? 0) : 0
  const excess = Number(vessel?.warExcessAmount ?? q.warExcessAmount ?? 0)
  const money = (n: number): string => (n > 0 ? amount(currency, n) : '')
  const rate1 = q.premiumRate ?? war?.defaultRate
  const rate2 = q.warExcessRate ?? war?.defaultExcessRate
  const percent = (r: number | null | undefined): string => (r != null ? `${r} %` : '')

  let insuredValue = money(value)
  let annualRate = percent(rate1)
  if (q.warExcessEnabled && q.warSection2Only) {
    insuredValue = `${money(excess)} in excess of ${money(value)} primary war P&I risks`
    annualRate = percent(rate2)
  } else if (q.warExcessEnabled) {
    insuredValue = `Section 1: ${money(value)}\nSection 2: ${money(excess)}`
    // A missing rate leaves the field empty, and it has to be filled in
    annualRate =
      rate1 != null && rate2 != null
        ? `Section 1: ${percent(rate1)}\nSection 2: ${percent(rate2)}`
        : ''
  } else if (iv > 0)
    insuredValue = `A) Agreed Insured Value: ${money(value)}\nB) Agreed Increased Value: ${money(iv)}\nTotal Value: ${money(value + iv)}`

  const intro =
    (vessel && data.tradingIntros.find((t) => t.vesselScope?.includes(vessel.id))?.text) ||
    q.tradingWarrantyIntro ||
    war?.tradingWarrantyText ||
    ''
  const conditions = data.warConditions.map(
    (c) => c.textOverride || data.allWarConditions.find((x) => x.id === c.warConditionId)?.text
  )
  const warranties = [
    ...data.selectedWarrantyIds.map((id) => data.allWarranties.find((w) => w.id === id)?.text),
    ...data.customWarranties.map((w) => w.text)
  ]
  const lines = (texts: (string | undefined)[]): string =>
    texts
      .filter((t): t is string => !!t?.trim())
      .map((t) => withWarSettings(t, war))
      .join('\n')
  return {
    ...NO_PERIOD,
    ...office(data.companyName),
    assured: data.assureds
      .filter((a) => !isCareOfRole(a.role))
      .map((a) => assuredLine(a.role, a.name))
      .filter(onlyOnce)
      .join('\n'),
    vesselName: vi.name.toUpperCase(),
    imo: vesselNumber(vi.imo, vi.registry).text,
    insuredValue,
    built: vi.built ? String(vi.built) : '',
    gt: vi.gt ? Number(vi.gt).toLocaleString('en-US') : '',
    type: vi.typeName || vi.type || '',
    classification:
      (vessel && data.vesselClassificationNames[vessel.id]) || vi.classification || '',
    wording: lines(conditions),
    warranties: lines(warranties),
    annualRate,
    trading: withWarSettings(intro, war)
  }
}

/** The insured value of the vessel's war policy, the running one first */
async function valueOnVessel(vesselId: string): Promise<string> {
  const [policies, war] = await Promise.all([
    window.api.getVesselDynamicPolicies(vesselId),
    warTypeId()
  ])
  const last = asArray<VesselDynamicPolicy>(policies)
    .filter((p) => p.policyTypeId === war)
    .sort(
      (a, b) =>
        Number(b.status === 'active') - Number(a.status === 'active') ||
        recordDate(b, 'end').localeCompare(recordDate(a, 'end'))
    )[0]
  const value = Number(
    last?.values?.find((v) => /^sum insured$/i.test((v.characteristicName || '').trim()))
      ?.valueAmount || 0
  )
  return value > 0 ? amount(last?.currency || 'USD', value) : ''
}

/** No quotation in the app: the vessel's record and the standard war texts */
async function fromVessel(vesselId: string): Promise<DeclarationContent> {
  const [record, links, lists, conditions, warranties, warRead, report, types, insuredValue] =
    await Promise.all([
      loadVesselRecord(vesselId),
      window.api.getVesselAssureds(vesselId),
      loadAssuredLists(),
      window.api.warGetConditions(),
      window.api.piGetWarranties(),
      window.api.warGetSettings(),
      getReportSettings(),
      window.api.getVesselTypes(),
      valueOnVessel(vesselId).catch(() => '')
    ])
  if (!record || !Array.isArray(links) || !Array.isArray(conditions) || !Array.isArray(warranties))
    throw new Error('The vessel could not be loaded')
  const war = ok(warRead)
  const order = new Map(lists.roles.map((r, i) => [r.name.toLowerCase(), r.order ?? i]))
  const rank = (a: VesselAssured): number => order.get((a.role || '').toLowerCase()) ?? 999
  const standard = (list: (WarCondition | PIWarranty)[]): string =>
    list
      .filter((c) => c.defaultSelected && !c.isHidden)
      .map((c) => withWarSettings(c.text, war))
      .join('\n')
  const { vessel, now } = record
  const type = asArray<{ name: string; description?: string | null }>(types).find(
    (t) => t.name.toLowerCase() === (vessel.vesselType || '').toLowerCase()
  )
  return {
    ...NO_PERIOD,
    ...office(report.companyName || ''),
    assured: links
      .filter((a) => !isCareOfRole(a.role))
      .sort((a, b) => rank(a) - rank(b))
      .map((a) => assuredLine(a.role, a.entityName || ''))
      .filter(onlyOnce)
      .join('\n'),
    vesselName: vessel.name.toUpperCase(),
    imo: vesselNumber(now.imoNumber, now.registryNumber).text,
    insuredValue,
    built: now.builtYear || '',
    gt: now.grossTonnage ? Number(now.grossTonnage).toLocaleString('en-US') : '',
    type: type?.description?.trim() || vessel.vesselType || '',
    classification: now.classification || '',
    wording: standard(conditions),
    warranties: standard(warranties.filter((w) => (w.typeScope || '').split(',').includes('war'))),
    annualRate: war?.defaultRate != null ? `${war.defaultRate} %` : '',
    trading: withWarSettings(war?.tradingWarrantyText || '', war)
  }
}

/** The declaration as the quotation, the policy or the vessel gives it today */
export async function loadDeclaration(
  source: DeclarationSource
): Promise<{ content: DeclarationContent; months: number; policyNumber: string }> {
  const { vesselId, quotationId, policyId } = source
  const settings = await loadDeclarationSettings()
  if (!policyId && !quotationId) {
    const content = await fromVessel(vesselId)
    const start = resolveRenewalStart(
      asArray(await window.api.getVesselDynamicPolicies(vesselId)),
      await warTypeId(),
      null,
      false
    )
    return {
      content: start
        ? withStart(content, { fromDate: start, fromTime: '12:00' }, settings)
        : content,
      months: 12,
      policyNumber: ''
    }
  }
  const data = policyId
    ? await loadPolicyExportData(policyId)
    : await loadQuotationCover(quotationId!, vesselId)
  if (data.vessel?.vesselId !== vesselId)
    throw new Error('The vessel is not on this quotation any more')
  const content = fromCover(data)
  const months = quotationPeriodMonths(data.quotation)
  const p = data.policy
  if (policyId) {
    const start = { fromDate: p.inceptionDate || '', fromTime: p.inceptionTime || '12:00' }
    return {
      content: {
        ...withStart(content, start, settings, months),
        ...(p.expiryDate && { toDate: p.expiryDate, toTime: p.expiryTime || '12:00' }),
        ...(p.timezone && { timezone: p.timezone })
      },
      months,
      policyNumber: p.policyNumber || ''
    }
  }
  // The day written in the quotation, else the one the vessel's running war policy ends
  const wording = parsePeriodStart(data.quotation.periodText)
  const typeId = data.quotation.quotationTypeId || data.quotation.policyTypeId || null
  const renews = data.quotation.renewedFromPolicyNumber
  const records = wording ? [] : asArray(await window.api.getVesselDynamicPolicies(vesselId))
  const { createdAt } = data.quotation
  const start =
    wording ||
    typedPolicyStart(records, typeId, renews, {
      madeOn: createdAt && new Date(createdAt).toISOString()
    }) ||
    resolveRenewalStart(records, typeId, renews, false)
  return {
    content: start
      ? withStart(content, { fromDate: start, fromTime: '12:00' }, settings, months)
      : content,
    months,
    policyNumber: ''
  }
}

const warTypeId = async (): Promise<string | null> =>
  asArray<{ id: string; name: string }>(await window.api.getPolicyTypes()).find((t) =>
    /^war\b/i.test(t.name)
  )?.id || null

/** The Word file, laid out as the office's own declarations */
export async function declarationFile(c: DeclarationContent): Promise<Uint8Array> {
  const FONT = 'Arial'
  const SIZE = 20
  const LABEL = 1640
  const VALUE = 7580
  const run = (text: string, bold = false, underline = false): TextRun =>
    new TextRun({ text, size: SIZE, font: FONT, bold, ...(underline && { underline: {} }) })
  const heading = (text: string, after: number): Paragraph =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after },
      children: [run(text, true, true)]
    })
  const linesOf = (text: string): string[] =>
    text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  const cell = (width: number, children: Paragraph[]): TableCell =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders: polNoBorders(),
      verticalAlign: VerticalAlign.TOP,
      margins: { top: 70, bottom: 70, left: 0, right: 0 },
      children
    })
  const row = (label: string, lines: string[], justified = false): TableRow =>
    new TableRow({
      // Only the long wording may go over the page
      cantSplit: !justified,
      children: [
        cell(LABEL, [new Paragraph({ children: [run(label, true)] })]),
        cell(
          VALUE,
          (lines.length ? lines : ['']).map(
            (l) =>
              new Paragraph({
                ...(justified && { alignment: AlignmentType.JUSTIFIED }),
                spacing: { line: 252, lineRule: 'auto' as const },
                tabStops: [
                  { type: 'left' as const, position: 640 },
                  { type: 'left' as const, position: 2760 }
                ],
                children: l
                  .split('\t')
                  .flatMap((t, i) =>
                    i ? [new TextRun({ text: '\t', size: SIZE, font: FONT }), run(t)] : [run(t)]
                  )
              })
          )
        )
      ]
    })
  const moment = (date: string, time: string): string =>
    `${polFormatDateUS(date)}\t${polFormatTime(time)} ${c.timezone}`.trim()
  const values = linesOf(c.insuredValue)

  const table = new Table({
    width: { size: LABEL + VALUE, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [LABEL, VALUE],
    borders: {
      ...polNoBorders(),
      insideHorizontal: polNoBorders().top,
      insideVertical: polNoBorders().top
    },
    rows: [
      row('UMR:', [c.umr]),
      row('REINSURED:', [c.reinsured]),
      row('ASSURED:', linesOf(c.assured)),
      row('VESSEL(S):', [
        `NAME: ${c.vesselName}`,
        ...(c.imo ? [`IMO: ${c.imo}`] : []),
        ...(values.length > 1
          ? ['INSURED VALUE:', ...values]
          : [`INSURED VALUE: ${values[0] || ''}`]),
        ...(c.built ? [`BUILT: ${c.built}`] : []),
        ...(c.gt ? [`GT: ${c.gt}`] : []),
        ...(c.type ? [`TYPE: ${c.type}`] : []),
        ...(c.classification ? [`CLASS: ${c.classification}`] : [])
      ]),
      row('PERIOD:', [
        `From\t${moment(c.fromDate, c.fromTime)}`,
        `To\t${moment(c.toDate, c.toTime)}`
      ]),
      row('WORDING:', linesOf(c.wording), true),
      ...(c.warranties.trim() ? [row('WARRANTIES:', linesOf(c.warranties))] : []),
      row('ANNUAL RATE:', linesOf(c.annualRate)),
      row('ORDER CEDED:', [c.orderCeded]),
      row('TRADING:', linesOf(c.trading)),
      row('RISK CODE:', linesOf(c.riskCode)),
      row('AMLIN REF:', [c.amlinRef])
    ]
  })
  const document = new Document({
    sections: [
      {
        properties: { page: { margin: { top: 1361, bottom: 1361, left: 1250, right: 1440 } } },
        children: [
          heading(`${c.title} WAR COVER – DECLARATION`, 0),
          heading(`YEAR OF ACCOUNT ${c.yearOfAccount}`, 200),
          table
        ]
      }
    ]
  })
  return new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer())
}
