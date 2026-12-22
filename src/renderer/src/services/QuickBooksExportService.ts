import XLSX from 'xlsx-js-style'
import { computePayablePremium, vesselTechnical } from '../../../shared/premium'
import { isIpcError } from '../utils/ipc'
import { savePolicyFile } from '../utils/saveFile'
import type {
  HullAltVesselPremium,
  PIClause,
  PIDeductible,
  Quotation,
  QuotationDeductible,
  QuotationDiscount,
  QuotationSubjectivity,
  QuotationVessel
} from '../../../shared/types'
import { isPiLike } from '../../../shared/quotationTypes'

type QuotationWarrantyRow = Awaited<ReturnType<typeof window.api.getQuotationWarranties>>[number]

// ── Column descriptions (Row 1) ─────────────────────────────────────────────
const HEADER_DESCRIPTIONS = [
  'Serial Number',
  'Sales Order No',
  'End',
  'PO Number',
  'Sales Order Date',
  'Customer',
  'Billing Address Line 1',
  'Billing Address Line 2',
  'Billing Address Line 3',
  'Billing Address Line 4',
  'Billing Address City',
  'Billing Address State',
  'Billing Address Country',
  'FOB',
  'P_Date',
  'Due Date',
  'Ship Date',
  'No. of Days',
  'Product/Service Class',
  'Memo',
  'Class',
  'Shipping Address Line 1',
  'Shipping Address Line 2',
  'Shipping Address Line 3',
  'Shipping Address City',
  'Shipping Address State',
  'Shipping Address Zip',
  'Shipping Address Country',
  'IMO',
  'IMO #',
  'M/V Type',
  'Flag',
  'Built',
  'GT',
  'M/V Class',
  'Ex.Com',
  'Terms',
  'Product/Service Amount',
  'Shipping Method',
  'Currency',
  'Exchange Rate',
  'Amount Received',
  'Total Amount',
  'Value',
  'Order',
  'Sum Insured',
  'AGR/Rate',
  'Tech Prem',
  'NCB',
  'G A Prem',
  'Conditions',
  'Deductible',
  'Condition Survey',
  'Interest',
  'Remarks',
  'Subjectivities',
  'Matter Insured',
  'Voyage Fm',
  'Voyage To',
  'Product/Service',
  'Product/Service Description',
  'Template',
  'Is Closed',
  'Sales Rep'
]

// ── Column names (Row 2) ────────────────────────────────────────────────────
const HEADER_NAMES = [
  'S.No',
  'Sales Order No',
  'End',
  'PO Number',
  'Sales Order Date',
  'Customer',
  'Billing Address Line 1',
  'Billing Address Line 2',
  'Billing Address Line 3',
  'Billing Address Line 4',
  'Billing Address City',
  'Billing Address State',
  'Billing Address Country',
  'FOB',
  'P_Date',
  'Due Date',
  'Ship Date',
  'No. of Days',
  'Product/Service Class',
  'Memo',
  'Class',
  'Shipping Address Line 1',
  'Shipping Address Line 2',
  'Shipping Address Line 3',
  'Shipping Address City',
  'Shipping Address State',
  'Shipping Address Zip',
  'Shipping Address Country',
  'IMO',
  'IMO #',
  'M/V Type',
  'Flag',
  'Built',
  'GT',
  'M/V Class',
  'Ex.Com',
  'Terms',
  'Product/Service Amount',
  'Shipping Method',
  'Currency',
  'Exchange Rate',
  'Amount Received',
  'Total Amount',
  'Value',
  'Order',
  'Sum Insured',
  'AGR/Rate',
  'Tech Prem',
  'NCB',
  'G A Prem',
  'Conditions',
  'Deductible',
  'Condition Survey',
  'Interest',
  'Remarks',
  'Subjectivities',
  'Matter Insured',
  'Voyage Fm',
  'Voyage To',
  'Product/Service',
  'Product/Service Description',
  'Template',
  'Is Closed',
  'Sales Rep'
]

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatDateMDY(dateStr: string | null | undefined): string {
  if (!dateStr) return '--'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return '--'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${mm}-${dd}-${yyyy}`
}

function formatDateDMY(dateStr: string | null | undefined): string {
  if (!dateStr) return '--'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return '--'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

function daysBetween(start: string, end: string): number {
  const s = new Date(start)
  const e = new Date(end)
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return 0
  return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24))
}

function formatWithCommas(n: number | undefined | null): string {
  if (n == null || isNaN(n)) return '--'
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function encodeDeductibles(
  deductibles: QuotationDeductible[],
  allDeductibleDefs: PIDeductible[]
): string {
  if (!deductibles.length) return '--'
  return deductibles
    .map((d) => {
      const def = allDeductibleDefs.find((dd) => dd.id === d.piDeductibleId)
      const code = def?.letterCode || '?'
      const amount = (d.amount || 0) / 1000
      const amtStr = amount === Math.floor(amount) ? String(amount) : amount.toFixed(1)
      return code + amtStr
    })
    .join('')
}

/** The conditions the policy was issued on: its chosen alternative's hull clause, else the
 *  quotation's selected P&I clauses (not the whole settings list) */
function getConditionsSummary(quotation: Quotation | null, clauseNames: string[]): string {
  if (!quotation) return '--'
  return clauseNames.length > 0 ? clauseNames.join(', ') : '--'
}

function getInterestLabel(typeCode: string | null, typeName: string | null): string {
  const codeMap: Record<string, string> = { P: 'P&I', H: 'H&M', W: 'WAR', C: 'CARGO' }
  return (typeCode != null && codeMap[typeCode]) || typeName || '--'
}

// ── Main export function ────────────────────────────────────────────────────

export async function exportPolicyToQuickBooks(policyId: string): Promise<void> {
  // 1. Load policy data
  const policy = await window.api.policyGetById(policyId)
  if (!policy || (policy as { error?: unknown }).error) throw new Error('Policy not found')

  const [instalments, addresses] = await Promise.all([
    window.api.policyGetInstalments(policyId),
    window.api.policyGetAddresses(policyId)
  ])
  const safeInstalments = Array.isArray(instalments) ? instalments : []
  const safeAddresses = Array.isArray(addresses) ? addresses : []

  // 2. Load quotation data if linked
  let quotation: Quotation | null = null
  let qDeductibles: QuotationDeductible[] = []
  let qWarranties: QuotationWarrantyRow[] = []
  let qSubjectivities: QuotationSubjectivity[] = []
  let qClauseNames: string[] = []
  let deductibleDefs: PIDeductible[] = []
  // This policy's own technical premium (one policy per vessel) — null = fall back to quotation
  let vesselTech: number | null = null
  let qVessel: QuotationVessel | null = null
  let qDiscounts: QuotationDiscount[] = []

  if (policy.quotationId) {
    try {
      const [q, deds, wars, subs, cls, dedDefs, selectedCls, hullAlts, hullCls] = await Promise.all(
        [
          window.api.getQuotation(policy.quotationId),
          window.api.getQuotationDeductibles(policy.quotationId),
          window.api.getQuotationWarranties(policy.quotationId),
          window.api.getQuotationSubjectivities(policy.quotationId),
          window.api.piGetClauses(),
          window.api.piGetDeductibles(),
          window.api.getQuotationClauses(policy.quotationId),
          window.api.hullGetQuotationAlternatives(policy.quotationId),
          window.api.hullGetClauses()
        ]
      )
      quotation = q
      qDeductibles = Array.isArray(deds) ? deds : []
      qWarranties = Array.isArray(wars) ? wars : []
      qSubjectivities = Array.isArray(subs) ? subs : []
      const altId = policy.selectedAlternativeId || null
      if (q?.quotationTypeCode === 'H') {
        const alts = Array.isArray(hullAlts) ? hullAlts : []
        const alt = alts.find((a) => a.id === altId) || alts[0]
        const hc = (Array.isArray(hullCls) ? hullCls : []).find((c) => c.id === alt?.hullClauseId)
        qClauseNames = hc ? [hc.code || hc.name] : []
      } else {
        const master = new Map(
          (Array.isArray(cls) ? (cls as PIClause[]) : []).map((c) => [c.id, c])
        )
        qClauseNames = (Array.isArray(selectedCls) ? selectedCls : [])
          .filter((r) => !r.alternativeId || !altId || r.alternativeId === altId)
          .map((r) => master.get(r.piClauseId)?.name || '')
          .filter(Boolean)
      }
      deductibleDefs = Array.isArray(dedDefs) ? dedDefs : []
      if (q && !(q as { error?: unknown }).error) {
        const isHull = q.quotationTypeCode === 'H'
        const [qvs, piAlts, hullAlts, lols, avp, disc, warSet] = await Promise.all([
          window.api.getQuotationVessels(policy.quotationId),
          isPiLike(q.quotationTypeCode)
            ? window.api.piGetQuotationAlternatives(policy.quotationId)
            : Promise.resolve([]),
          isHull
            ? window.api.hullGetQuotationAlternatives(policy.quotationId)
            : Promise.resolve([]),
          isPiLike(q.quotationTypeCode)
            ? window.api.lolGetOptions(policy.quotationId)
            : Promise.resolve([]),
          isHull
            ? window.api.hullGetAltVesselPremiums(policy.quotationId)
            : isPiLike(q.quotationTypeCode)
              ? window.api.piGetAltVesselPremiums(policy.quotationId)
              : Promise.resolve([]),
          window.api.quotationDiscountGetByQuotation(policy.quotationId),
          q.quotationTypeCode === 'W' ? window.api.warGetSettings() : Promise.resolve(null)
        ])
        const vessels = Array.isArray(qvs) ? qvs : []
        qDiscounts = Array.isArray(disc) ? disc : []
        qVessel =
          vessels.find((v) => v.vesselId === policy.vesselId) ||
          (vessels.length === 1 ? vessels[0] : null)
        if (qVessel) {
          const altVesselPrems: Record<string, number> = {}
          for (const r of (Array.isArray(avp) ? avp : []) as HullAltVesselPremium[]) {
            if (r.premiumAmount != null)
              altVesselPrems[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
          }
          vesselTech = vesselTechnical(
            {
              quotation: q,
              vessels,
              piAlts: Array.isArray(piAlts) ? piAlts : [],
              hullAlts: Array.isArray(hullAlts) ? hullAlts : [],
              lolOptions: Array.isArray(lols) ? lols : [],
              altVesselPrems,
              discounts: qDiscounts,
              warDefaults:
                warSet && !isIpcError(warSet)
                  ? { rate: warSet.defaultRate, excessRate: warSet.defaultExcessRate }
                  : undefined
            },
            qVessel,
            policy.selectedAlternativeId || '',
            policy.selectedLolOptionId || ''
          )
        }
      }
    } catch {
      /* ignore — quotation data is supplementary */
    }
  }

  // 4. Resolve entity addresses
  const ownerAddr = safeAddresses.find((a) => a.role?.toLowerCase().includes('owner'))
  const managerAddr = safeAddresses.find((a) => a.role?.toLowerCase().includes('manager'))
  const otherAddrs = safeAddresses.filter(
    (a) => !a.role?.toLowerCase().includes('owner') && !a.role?.toLowerCase().includes('manager')
  )

  // 5. Compute fields
  const premium = policy.premiumAmount || 0
  const exchangeRate = policy.exchangeRate || 1
  const amountReceived = Math.round(premium * exchangeRate * 100) / 100
  const commPct = policy.commissionPercent ? `${policy.commissionPercent}%` : '--'
  const numDays =
    policy.inceptionDate && policy.expiryDate
      ? daysBetween(policy.inceptionDate, policy.expiryDate)
      : 0

  // Value / insured value from quotation
  // (a fleet P&I limit may be this vessel's own amount)
  const insuredValue =
    quotation?.agreedValue ||
    (qVessel ? quotation?.limitOfLiabilityVesselAmounts?.[qVessel.id] : undefined) ||
    quotation?.limitOfLiabilityAmount ||
    0
  // Technical premium of THIS vessel (not the fleet total of the quotation)
  const technicalPremium = vesselTech ?? (quotation?.premiumAmount || premium)
  const ncbApplies = !!quotation?.ncbEnabled && !qVessel?.ncbExcluded
  const ncbPct = !ncbApplies
    ? '--'
    : quotation?.ncbDiscountType === 'amount'
      ? quotation.ncbDiscountAmount
        ? formatWithCommas(quotation.ncbDiscountAmount)
        : '--'
      : (qVessel?.ncbPercent ?? quotation?.ncbDiscountPercent)
        ? `${qVessel?.ncbPercent ?? quotation?.ncbDiscountPercent}%`
        : '--'

  // Gross adjusted premium (after NCB/UPCC/extra discounts, honouring per-vessel exclusions)
  const grossPremium = quotation
    ? computePayablePremium(technicalPremium, quotation, qDiscounts, qVessel)
    : technicalPremium

  // Rate
  const rate = insuredValue > 0 ? ((premium / insuredValue) * 100).toFixed(4) + '%' : '--'

  // Flag format: "ISO3  FlagName"
  const flagStr =
    policy.flagIso3Code && policy.flagStateName
      ? `${policy.flagIso3Code}  ${policy.flagStateName}`
      : policy.flagStateName || '--'

  // Shipping method
  // The customer type lives on the quotation (policy documents have none)
  const shippingMethod = quotation?.customerType === 'broker' ? 'Indirect' : 'Direct'

  // Conditions summary
  const conditionsSummary = getConditionsSummary(quotation, qClauseNames)

  // Deductible encoded
  const deductibleStr = encodeDeductibles(qDeductibles, deductibleDefs)

  // Survey warranty text
  const surveyWarranty = qWarranties.length > 0 ? 'Yes' : '--'

  // Subjectivities
  const hasSubjectivities = qSubjectivities.length > 0 ? 'Yes' : 'No'

  // Currency from quotation or default
  const currency = quotation?.premiumCurrency || 'USD'

  // 6. Build data row
  const dataRow = [
    1, // S.No
    policy.policyNumber || '', // Sales Order No
    '--', // End
    policy.policyNumber || '', // PO Number
    formatDateMDY(policy.createdAt), // Sales Order Date
    policy.customerName || '', // Customer
    ownerAddr?.addressText || '', // Billing Address Line 1
    '',
    '',
    '',
    '',
    '',
    '', // Billing Address Lines 2-Country
    policy.fleetName || '', // FOB
    formatDateDMY(policy.inceptionDate), // P_Date
    formatDateMDY(policy.inceptionDate), // Due Date
    formatDateMDY(policy.expiryDate), // Ship Date
    numDays, // No. of Days
    policy.vesselName || '', // Product/Service Class
    policy.vesselName || '', // Memo
    policy.vesselName || '', // Class
    ownerAddr?.entityName || '', // Shipping Address Line 1 — owners
    managerAddr?.entityName || '', // Shipping Address Line 2 — managers
    otherAddrs.map((a) => a.entityName).join(', ') || '', // Shipping Address Line 3
    '',
    '',
    '',
    '', // Shipping Address City-Country
    policy.imoNumber || '', // IMO
    policy.imoNumber || '', // IMO #
    policy.vesselType || '', // M/V Type
    flagStr, // Flag
    policy.builtYear
      ? policy.rebuiltYear
        ? `${policy.builtYear}/${policy.rebuiltYear}`
        : policy.builtYear
      : '', // Built
    policy.grossTonnage || '', // GT
    policy.classificationSociety || '', // M/V Class
    commPct, // Ex.Com
    safeInstalments.length || 1, // Terms
    premium, // Product/Service Amount
    shippingMethod, // Shipping Method
    currency, // Currency
    exchangeRate, // Exchange Rate
    amountReceived, // Amount Received
    premium, // Total Amount
    insuredValue || '', // Value
    '100.00%', // Order
    insuredValue || '', // Sum Insured
    rate, // AGR/Rate
    formatWithCommas(technicalPremium), // Tech Prem
    ncbPct, // NCB
    formatWithCommas(grossPremium), // G A Prem
    conditionsSummary, // Conditions
    deductibleStr, // Deductible
    surveyWarranty, // Condition Survey
    getInterestLabel(policy.quotationTypeCode, policy.quotationTypeName), // Interest
    '--', // Remarks
    hasSubjectivities, // Subjectivities
    '--', // Matter Insured
    '--', // Voyage Fm
    '--', // Voyage To
    'BGP', // Product/Service
    'Gross Premium', // Product/Service Description
    'Policy/Slip/End', // Template
    'false', // Is Closed
    policy.createdByName || '' // Sales Rep
  ]

  // 7. Build workbook
  const ws = XLSX.utils.aoa_to_sheet([HEADER_DESCRIPTIONS, HEADER_NAMES, dataRow])

  // Set column widths
  ws['!cols'] = HEADER_NAMES.map((_name, i) => {
    if (i <= 1) return { wch: 16 }
    if (i === 5) return { wch: 30 } // Customer
    if (i === 6) return { wch: 30 } // Address
    if (i === 18 || i === 19 || i === 20) return { wch: 24 } // Vessel name cols
    if (i === 31) return { wch: 22 } // Flag
    return { wch: 14 }
  })

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'QuickBooks')

  // 8. Export
  const fileName = `QB - ${policy.policyNumber || 'export'}.xlsx`
  const xlsx = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  await savePolicyFile(
    new Blob([xlsx], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }),
    fileName,
    policyId
  )
}
