import { useState, useMemo, useEffect } from 'react'
import { RotateCcw, Copy, Check, FileSpreadsheet, Printer } from 'lucide-react'
import { calcProRataPremium, discountGivenFromPayable } from '../utils/premiumCalc'
import type { GivenDiscount, InstalmentRow } from '../utils/premiumCalc'
import type { SalePolicy, Vessel } from '../../../shared/types'
import {
  daysBetween,
  parseGivenText,
  reclaimedAmount,
  RECLAIM_BASIS_LABEL,
  type ReclaimBasis
} from '../utils/cancellationCalc'
import { givenFromQuotation } from '../utils/givenFromQuotation'
import { asArray } from '../utils/ipc'
import { StrMoneyInput } from './quotation-tabs/shared'
import { Combobox, DateInput, Field } from './ui'
import { useToast } from '../contexts/ToastContext'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { getReportSettings } from '../services/ReportSettingsService'

// ── Number to words ────────────────────────────────────────────────────────────
const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen'
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function intToWords(n: number): string {
  if (n === 0) return 'Zero'
  function helper(num: number): string {
    if (num === 0) return ''
    if (num < 20) return ONES[num]
    if (num < 100) return TENS[Math.floor(num / 10)] + (num % 10 ? '-' + ONES[num % 10] : '')
    if (num < 1000)
      return ONES[Math.floor(num / 100)] + ' Hundred' + (num % 100 ? ' ' + helper(num % 100) : '')
    if (num < 1_000_000)
      return (
        helper(Math.floor(num / 1000)) + ' Thousand' + (num % 1000 ? ' ' + helper(num % 1000) : '')
      )
    if (num < 1_000_000_000)
      return (
        helper(Math.floor(num / 1_000_000)) +
        ' Million' +
        (num % 1_000_000 ? ' ' + helper(num % 1_000_000) : '')
      )
    return (
      helper(Math.floor(num / 1_000_000_000)) +
      ' Billion' +
      (num % 1_000_000_000 ? ' ' + helper(num % 1_000_000_000) : '')
    )
  }
  return helper(Math.round(n))
}

function numberToText(n: number): string {
  const int = Math.floor(Math.abs(n))
  const dec = Math.round((Math.abs(n) - int) * 100)
  const words = int === 0 ? 'Zero' : intToWords(int)
  const formatted = n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
  return `${formatted} - ${words} and ${dec.toString().padStart(2, '0')}/100`
}

interface CalcDetails {
  /** Days with decimals, to the minute (an end at 23:59 = the end of that day) */
  days: number
  grossProRataPremium: number
  /** What is taken off: all of the discount given, or its share for the days on risk */
  reclaimAmount: number
  /** The whole NCB/UPCC given */
  givenTotal: number
  /** Standard period - days: the time on risk before the cancellation */
  onRiskDays: number
  // % mode: the technical premium worked back from the annual (payable) premium
  technical: number
  ncbAmount: number
  upccAmount: number
  proRataPremium: number
  annualInstalment: number
  fullInstalments: number
  firstPremiumInstalment: number
  commissionTotal: number
  annualCommission: number
  annualCommissionInstalment: number
  firstCommissionInstalment: number
  rows: InstalmentRow[]
}

/** 232.5, 365 (days to 2 decimals, no trailing zeros) */
const fmtDays = (n: number): string => String(Math.round(n * 100) / 100)

function fmt(n: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// One calculation step as shown on screen and written to the Excel file (the print leaves the
// steps out). tone = the rgb triplet of the step's colour
interface StepLine {
  text: string
  strong?: boolean
  danger?: boolean
  note?: { text: string; accent: boolean }
}
interface CalcStep {
  title: string
  tone: string
  lines: StepLine[]
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export default function PremiumCalculator(): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [annualPremium, setAnnualPremium] = useState<string>('')
  const [standardPeriod, setStandardPeriod] = useState<string>('365')
  const [numInstalments, setNumInstalments] = useState<string>('1')
  const [commissionPct, setCommissionPct] = useState<string>('0')
  // Cancellation: the NCB/UPCC given to the client is taken back from the pro-rata result
  const [reclaimOn, setReclaimOn] = useState(false)
  const [reclaimMode, setReclaimMode] = useState<'pct' | 'amount'>('pct')
  // On risk = the discount x days on risk / period (the office's way); full = all of it
  const [reclaimBasis, setReclaimBasis] = useState<ReclaimBasis>('onRisk')
  const [reclaimValue, setReclaimValue] = useState<string>('')
  const [ncbPct, setNcbPct] = useState<string>('')
  const [upccPct, setUpccPct] = useState<string>('')
  const [copiedField, setCopiedField] = useState<'premium' | 'commission' | null>(null)
  // Fill from a policy (a cancellation): its expiry, premium, NCB / UPCC and commission. A
  // hand-filled policy may lack some; those stay blank to be typed
  const [vessels, setVessels] = useState<Vessel[]>([])
  const [vesselText, setVesselText] = useState('')
  const [pickedVessel, setPickedVessel] = useState<Vessel | null>(null)
  const [vesselPolicies, setVesselPolicies] = useState<SalePolicy[] | null>(null)
  const [filledFrom, setFilledFrom] = useState<{
    vessel: string
    policy: string
    currency: string
    filled: string[]
    missing: string[]
  } | null>(null)

  useEffect(() => {
    let alive = true
    void window.api.getVessels().then((v) => {
      if (alive)
        setVessels(asArray<Vessel>(v).sort((a, b) => (a.name || '').localeCompare(b.name || '')))
    })
    return () => {
      alive = false
    }
  }, [])

  const pickVessel = (v: Vessel): void => {
    setPickedVessel(v)
    setVesselText(v.name || '')
    setVesselPolicies(null)
    void window.api.getVesselSalePolicies(v.id).then((p) => setVesselPolicies(asArray(p)))
  }

  const policyLabel = (p: SalePolicy): string =>
    [
      p.typeName || p.typeCode || 'Policy',
      p.policyNumber,
      p.expiryDate ? `to ${formatDate(p.expiryDate)}` : ''
    ]
      .filter(Boolean)
      .join(' · ')

  const applyPolicy = async (p: SalePolicy): Promise<void> => {
    if (!pickedVessel) return
    const filled: string[] = []
    const missing: string[] = []
    // The end of the period = the policy's expiry; the start (the cancellation) is typed
    if (p.expiryDate) {
      setEndDate(`${p.expiryDate.slice(0, 10)}T${(p.expiryTime || '12:00').slice(0, 5)}`)
      filled.push('expiry')
    } else {
      setEndDate('')
      missing.push('expiry date')
    }
    // Pro-rata over the policy's own period when its inception is known
    if (p.inceptionDate && p.expiryDate) {
      const days = daysBetween(
        `${p.inceptionDate.slice(0, 10)}T${(p.inceptionTime || '12:00').slice(0, 5)}`,
        `${p.expiryDate.slice(0, 10)}T${(p.expiryTime || '12:00').slice(0, 5)}`
      )
      if (days > 0) {
        setStandardPeriod(fmtDays(days))
        filled.push(`period ${fmtDays(days)} days`)
      }
    } else {
      setStandardPeriod('365')
    }
    const premium = Number(p.premium) || 0
    if (premium > 0) {
      setAnnualPremium(String(premium))
      filled.push('premium')
    } else {
      setAnnualPremium('')
      missing.push('premium')
    }
    if (Number(p.commissionPercent) > 0) {
      setCommissionPct(String(p.commissionPercent))
      filled.push('commission')
    } else {
      setCommissionPct('')
      missing.push('commission')
    }
    let instalments = 0
    let ncb: GivenDiscount | null = parseGivenText(p.ncbText)
    let upcc: GivenDiscount | null = parseGivenText(p.upccText)
    let discountKnown = !!(ncb || upcc)
    if (p.policyDocId) {
      try {
        instalments = asArray(await window.api.policyGetInstalments(p.policyDocId)).length
        const fromQ = p.quotationId
          ? await givenFromQuotation(p.quotationId, pickedVessel.id)
          : null
        if (fromQ) {
          ;({ ncb, upcc } = fromQ)
          discountKnown = true // made in the app: no NCB / UPCC on the quotation = none given
        }
      } catch {
        /* what the vessel's policy row holds stays */
      }
    }
    setNumInstalments(String(instalments > 0 ? instalments : 1))
    if (instalments > 1) filled.push(`${instalments} instalments`)
    // NCB / UPCC: filled, but only taken off when Reclaim is ticked (only some cancellations)
    setReclaimOn(false)
    setNcbPct('')
    setUpccPct('')
    setReclaimValue('')
    setReclaimMode('pct')
    if (ncb || upcc) {
      if (ncb?.type !== 'amount' && upcc?.type !== 'amount') {
        setNcbPct(ncb ? String(ncb.value) : '')
        setUpccPct(upcc ? String(upcc.value) : '')
      } else {
        // A fixed amount: the calculator takes the whole discount as one amount
        setReclaimMode('amount')
        if (premium > 0)
          setReclaimValue(discountGivenFromPayable(premium, ncb, upcc).total.toFixed(2))
      }
      filled.push('NCB/UPCC (tick Reclaim to take it off)')
    } else if (!discountKnown) {
      missing.push('NCB/UPCC')
    }
    setFilledFrom({
      vessel: pickedVessel.name || '',
      policy: p.policyNumber || p.typeName || '',
      currency: p.currency || '',
      filled,
      missing
    })
  }

  const copyToClipboard = (value: number, field: 'premium' | 'commission'): void => {
    navigator.clipboard.writeText(numberToText(value)).then(() => {
      setCopiedField(field)
      setTimeout(() => setCopiedField(null), 2000)
    })
  }

  const calculation = useMemo((): CalcDetails | null => {
    // To the minute, like the Cancel Policy dialog (user 2026-12-18; was whole days)
    const days = Math.round(daysBetween(startDate, endDate) * 100) / 100
    const annual = parseFloat(annualPremium) || 0
    const period = parseFloat(standardPeriod) || 365
    const instalments = parseInt(numInstalments) || 1
    const commission = parseFloat(commissionPct) || 0

    if (days <= 0 || annual <= 0 || period <= 0 || instalments <= 0) {
      return null
    }

    // The annual premium is the payable one. NCB is a % of the technical premium and UPCC a %
    // of what is left after NCB (as in quotations), so the technical premium is worked back:
    // technical = payable / ((1 - NCB%) x (1 - UPCC%)), and the discount given = NCB + UPCC
    let technical = 0
    let ncbAmount = 0
    let upccAmount = 0
    let givenTotal = 0
    if (reclaimOn && reclaimMode === 'pct') {
      const n = parseFloat(ncbPct) || 0
      const u = parseFloat(upccPct) || 0
      if (n > 0 || u > 0) {
        const given = discountGivenFromPayable(
          annual,
          { type: 'pct', value: n },
          { type: 'pct', value: u }
        )
        ;({ technical, ncbAmount, upccAmount } = given)
        givenTotal = given.total
      }
    } else if (reclaimOn) {
      givenTotal = parseFloat(reclaimValue) || 0
    }
    // The start is the cancellation and the end the expiry: on risk = the rest of the period
    const onRiskDays = Math.max(0, Math.round((period - days) * 100) / 100)
    const reclaim = reclaimedAmount(givenTotal, reclaimBasis, onRiskDays, period)
    const calc = calcProRataPremium(days, annual, period, instalments, commission, reclaim)

    return {
      days,
      givenTotal,
      onRiskDays,
      technical,
      ncbAmount,
      upccAmount,
      ...calc
    }
  }, [
    startDate,
    endDate,
    annualPremium,
    standardPeriod,
    numInstalments,
    commissionPct,
    reclaimOn,
    reclaimMode,
    reclaimBasis,
    reclaimValue,
    ncbPct,
    upccPct
  ])

  const commissionOn = parseFloat(commissionPct) > 0

  const steps = useMemo((): CalcStep[] => {
    const c = calculation
    if (!c) return []
    const annual = parseFloat(annualPremium) || 0
    const out: CalcStep[] = [
      {
        title: 'Calculate Number of Days',
        tone: 'var(--accent-primary-rgb)',
        lines: [
          {
            text: `${formatDateTime(startDate)} to ${formatDateTime(endDate)}`,
            note:
              endDate.slice(11, 16) === '23:59'
                ? { text: '→ to the minute, 23:59 = the end of that day', accent: true }
                : { text: '→ to the minute (hours / 24)', accent: false }
          },
          { text: `Total days = ${fmtDays(c.days)}`, strong: true }
        ]
      },
      {
        title: 'Calculate Pro-Rata Premium',
        tone: '0, 255, 136',
        lines: [
          {
            text: `(${fmtDays(c.days)} × ${fmt(annual)}) / ${standardPeriod} = ${fmt(c.grossProRataPremium)}`
          }
        ]
      }
    ]
    if (c.reclaimAmount > 0) {
      const lines: StepLine[] = []
      if (reclaimMode === 'pct' && c.technical > 0) {
        const n = parseFloat(ncbPct) > 0
        const u = parseFloat(upccPct) > 0
        lines.push({
          text: `Technical premium = ${fmt(annual)} / ${
            n && u ? `((1 - ${ncbPct}%) × (1 - ${upccPct}%))` : `(1 - ${n ? ncbPct : upccPct}%)`
          } = ${fmt(c.technical)}`
        })
        if (c.ncbAmount > 0)
          lines.push({ text: `NCB = ${fmt(c.technical)} × ${ncbPct}% = ${fmt(c.ncbAmount)}` })
        if (c.upccAmount > 0)
          lines.push({
            text: `UPCC = (${fmt(c.technical)} - ${fmt(c.ncbAmount)}) × ${upccPct}% = ${fmt(c.upccAmount)}`
          })
        if (c.ncbAmount > 0 && c.upccAmount > 0)
          lines.push({
            text: `Discount given = ${fmt(c.ncbAmount)} + ${fmt(c.upccAmount)} = ${fmt(c.givenTotal)}`
          })
      } else {
        lines.push({ text: `Discount given = ${fmt(c.givenTotal)}` })
      }
      if (reclaimBasis === 'onRisk') {
        lines.push({
          text: `Days on risk = ${standardPeriod} - ${fmtDays(c.days)} = ${fmtDays(c.onRiskDays)}`
        })
        lines.push({
          text: `Reclaimed for the period on risk = ${fmt(c.givenTotal)} × ${fmtDays(c.onRiskDays)} / ${standardPeriod} = ${fmt(c.reclaimAmount)}`,
          strong: true
        })
      } else {
        lines.push({ text: `Reclaimed in full = ${fmt(c.reclaimAmount)}`, strong: true })
      }
      lines.push({
        text: `${fmt(c.grossProRataPremium)} - ${fmt(c.reclaimAmount)} = ${fmt(c.proRataPremium)}`
      })
      if (c.proRataPremium < 0)
        lines.push({ text: 'The reclaim is more than the pro-rata premium', danger: true })
      out.push({ title: 'Reclaim NCB/UPCC', tone: '255, 77, 77', lines })
    }
    const purple = '150, 100, 255'
    out.push(
      {
        title: 'Calculate Annual Instalment Amount',
        tone: purple,
        lines: [{ text: `${fmt(annual)} / ${numInstalments} = ${fmt(c.annualInstalment)}` }]
      },
      {
        title: 'Full Instalments Covered',
        tone: purple,
        lines: [
          {
            text: `${fmt(c.proRataPremium)} / ${fmt(c.annualInstalment)} = ${(c.proRataPremium / c.annualInstalment).toFixed(4)}...`
          },
          { text: `Full instalments = ${c.fullInstalments}`, strong: true }
        ]
      },
      {
        title: 'First Instalment (Remainder)',
        tone: purple,
        lines: [
          {
            text: `${fmt(c.proRataPremium)} - (${fmt(c.annualInstalment)} × ${c.fullInstalments}) = ${fmt(c.proRataPremium)} - ${fmt(c.annualInstalment * c.fullInstalments)} = ${fmt(c.firstPremiumInstalment)}`
          }
        ]
      }
    )
    if (commissionOn) {
      const orange = '255, 165, 0'
      out.push(
        {
          title: 'Calculate Pro-Rata Commission',
          tone: orange,
          lines: [
            { text: `${fmt(c.proRataPremium)} × ${commissionPct}% = ${fmt(c.commissionTotal)}` }
          ]
        },
        {
          title: 'Annual Commission',
          tone: orange,
          lines: [{ text: `${fmt(annual)} × ${commissionPct}% = ${fmt(c.annualCommission)}` }]
        },
        {
          title: 'Annual Commission per Instalment',
          tone: orange,
          lines: [
            {
              text: `${fmt(c.annualCommission)} / ${numInstalments} = ${fmt(c.annualCommissionInstalment)}`
            }
          ]
        },
        {
          title: 'Commission Instalments Covered',
          tone: orange,
          lines: [{ text: `Same as the premium = ${c.fullInstalments} full instalments` }]
        },
        {
          title: 'First Commission Instalment (Remainder)',
          tone: orange,
          lines: [
            {
              text: `${fmt(c.commissionTotal)} - (${fmt(c.annualCommissionInstalment)} × ${c.fullInstalments}) = ${fmt(c.commissionTotal)} - ${fmt(c.annualCommissionInstalment * c.fullInstalments)} = ${fmt(c.firstCommissionInstalment)}`
            }
          ]
        }
      )
    }
    return out
  }, [
    calculation,
    startDate,
    endDate,
    reclaimBasis,
    annualPremium,
    standardPeriod,
    reclaimMode,
    ncbPct,
    upccPct,
    numInstalments,
    commissionOn,
    commissionPct
  ])

  // The inputs and results as label / value pairs, shared by the Excel file and the print
  const summaryRows = (): {
    inputs: [string, string | number][]
    results: [string, string | number][]
  } => {
    const c = calculation as CalcDetails
    const inputs: [string, string | number][] = []
    if (filledFrom) {
      inputs.push(['Vessel', filledFrom.vessel])
      if (filledFrom.policy) inputs.push(['Policy', filledFrom.policy])
      if (filledFrom.currency) inputs.push(['Currency', filledFrom.currency])
    }
    inputs.push(
      ['Start date & time', formatDateTime(startDate)],
      ['End date & time', formatDateTime(endDate)],
      ['Annual premium', parseFloat(annualPremium) || 0],
      ['Standard period (days)', parseFloat(standardPeriod) || 365],
      ['Number of instalments', parseInt(numInstalments) || 1]
    )
    if (commissionOn) inputs.push(['Commission', `${commissionPct}%`])
    if (c.reclaimAmount > 0) {
      if (reclaimMode === 'pct') {
        if (parseFloat(ncbPct) > 0) inputs.push(['NCB reclaimed', `${ncbPct}%`])
        if (parseFloat(upccPct) > 0) inputs.push(['UPCC reclaimed', `${upccPct}%`])
      } else {
        inputs.push(['NCB/UPCC given', parseFloat(reclaimValue) || 0])
      }
      inputs.push(['Reclaim', RECLAIM_BASIS_LABEL[reclaimBasis]])
    }
    const results: [string, string | number][] = [['Policy days', c.days]]
    if (c.reclaimAmount > 0) {
      results.push(['Pro-rata premium', c.grossProRataPremium])
      if (reclaimBasis === 'onRisk') {
        results.push(['NCB/UPCC given', c.givenTotal])
        results.push(['Days on risk', c.onRiskDays])
      }
      results.push(['Less NCB/UPCC reclaimed', -c.reclaimAmount])
      results.push(['Pro-rata premium less NCB/UPCC', c.proRataPremium])
    } else {
      results.push(['Pro-rata premium', c.proRataPremium])
    }
    if (commissionOn) results.push(['Total commission', c.commissionTotal])
    return { inputs, results }
  }

  const fileStamp = (): string => `${startDate.slice(0, 10)} to ${endDate.slice(0, 10)}`

  const exportExcel = async (): Promise<void> => {
    const c = calculation
    if (!c) return
    try {
      const XLSX = await import('xlsx-js-style')
      const { inputs, results } = summaryRows()
      const money = '#,##0.00'
      const bold = { font: { bold: true } }
      const head = {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '1F3A5F' } }
      }
      const aoa: (string | number)[][] = [['Pro-rata premium calculation'], []]
      const styles: { r: number; c: number; s: object; z?: string }[] = [
        { r: 0, c: 0, s: { font: { bold: true, sz: 14 } } }
      ]
      const section = (title: string, rows: [string, string | number][]): void => {
        styles.push({ r: aoa.length, c: 0, s: head }, { r: aoa.length, c: 1, s: head })
        aoa.push([title, ''])
        for (const [label, value] of rows) {
          if (typeof value === 'number' && !/days|period|instalments/i.test(label))
            styles.push({ r: aoa.length, c: 1, s: {}, z: money })
          aoa.push([label, value])
        }
        aoa.push([])
      }
      section('Inputs', inputs)
      section('Results', results)
      const hdr = ['#', 'Premium instalment', ...(commissionOn ? ['Commission instalment'] : [])]
      hdr.forEach((_, i) => styles.push({ r: aoa.length, c: i, s: head }))
      aoa.push(hdr)
      for (const row of c.rows) {
        styles.push({ r: aoa.length, c: 1, s: {}, z: money })
        if (commissionOn) styles.push({ r: aoa.length, c: 2, s: {}, z: money })
        aoa.push([row.number, row.premium, ...(commissionOn ? [row.commission] : [])])
      }
      hdr.forEach((_, i) =>
        styles.push({ r: aoa.length, c: i, s: bold, z: i > 0 ? money : undefined })
      )
      aoa.push(['Total', c.proRataPremium, ...(commissionOn ? [c.commissionTotal] : [])])

      const ws = XLSX.utils.aoa_to_sheet(aoa)
      for (const st of styles) {
        const cell = ws[XLSX.utils.encode_cell({ r: st.r, c: st.c })]
        if (!cell) continue
        cell.s = { ...(cell.s || {}), ...st.s }
        if (st.z) cell.z = st.z
      }
      ws['!cols'] = [{ wch: 34 }, { wch: 22 }, { wch: 22 }]

      // The steps on their own sheet
      const stepAoa: string[][] = [['Calculation steps'], []]
      steps.forEach((st, i) => {
        stepAoa.push([`Step ${i + 1}: ${st.title}`])
        for (const l of st.lines) stepAoa.push([l.text + (l.note ? ` ${l.note.text}` : '')])
        stepAoa.push([])
      })
      const ws2 = XLSX.utils.aoa_to_sheet(stepAoa)
      ws2['A1'].s = { font: { bold: true, sz: 14 } }
      stepAoa.forEach((r, i) => {
        if (r[0]?.startsWith('Step ')) ws2[XLSX.utils.encode_cell({ r: i, c: 0 })].s = bold
      })
      ws2['!cols'] = [{ wch: 100 }]

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Pro-rata premium')
      XLSX.utils.book_append_sheet(wb, ws2, 'Calculation steps')
      XLSX.writeFile(wb, `Pro-rata premium ${fileStamp()}.xlsx`)
      showSuccess('Exported to Excel')
    } catch (err) {
      showError(`Could not export to Excel: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // The print shows the inputs, the results and the instalments, without the steps
  const printResult = async (): Promise<void> => {
    const c = calculation
    if (!c) return
    try {
      const settings = await getReportSettings()
      const { inputs, results } = summaryRows()
      const val = (label: string, v: string | number): string =>
        typeof v === 'number' && !/days|period|instalments/i.test(label) ? fmt(v) : String(v)
      const pairs = (rows: [string, string | number][]): string =>
        rows
          .map(
            ([l, v]) =>
              `<tr><td>${escapeHtml(l)}</td><td class="num">${escapeHtml(val(l, v))}</td></tr>`
          )
          .join('')
      const instRows = c.rows
        .map(
          (r) =>
            `<tr><td>${r.number}</td><td class="num">${fmt(r.premium)}</td>${commissionOn ? `<td class="num">${fmt(r.commission)}</td>` : ''}</tr>`
        )
        .join('')
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pro-rata premium calculation</title>
<style>
@page { size: A4; margin: 18mm 16mm; }
body { font-family: Arial, sans-serif; font-size: 10.5pt; color: #000; }
.company { font-size: 9pt; color: #555; }
h1 { font-size: 15pt; margin: 4px 0 2px; }
.date { font-size: 9pt; color: #555; margin-bottom: 16px; }
h2 { font-size: 11pt; margin: 18px 0 6px; border-bottom: 1px solid #999; padding-bottom: 3px; }
table { border-collapse: collapse; width: 100%; }
td, th { padding: 5px 8px; border-bottom: 1px solid #ddd; text-align: left; }
th { background: #eee; font-weight: bold; }
.pairs td:first-child { width: 55%; color: #333; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
tr.total td { font-weight: bold; border-top: 1.5px solid #000; border-bottom: none; }
</style></head><body>
<div class="company">${escapeHtml(settings.companyName || '')}</div>
<h1>Pro-rata premium calculation</h1>
<div class="date">Printed ${escapeHtml(formatDateTime(new Date()))}</div>
<h2>Inputs</h2><table class="pairs">${pairs(inputs)}</table>
<h2>Results</h2><table class="pairs">${pairs(results)}</table>
<h2>Instalments</h2>
<table><thead><tr><th>#</th><th class="num">Premium instalment</th>${commissionOn ? '<th class="num">Commission instalment</th>' : ''}</tr></thead>
<tbody>${instRows}<tr class="total"><td>Total</td><td class="num">${fmt(c.proRataPremium)}</td>${commissionOn ? `<td class="num">${fmt(c.commissionTotal)}</td>` : ''}</tr></tbody></table>
</body></html>`
      await window.api.printHtml(html, 'Pro-rata premium calculation')
    } catch (err) {
      showError(`Could not print: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleReset = (): void => {
    setStartDate('')
    setEndDate('')
    setAnnualPremium('')
    setStandardPeriod('365')
    setNumInstalments('1')
    setCommissionPct('0')
    setReclaimOn(false)
    setReclaimMode('pct')
    setReclaimBasis('onRisk')
    setReclaimValue('')
    setNcbPct('')
    setUpccPct('')
    setFilledFrom(null)
    setPickedVessel(null)
    setVesselText('')
    setVesselPolicies(null)
  }

  const stepStyle = (color: string): React.CSSProperties => ({
    padding: '12px 16px' as const,
    background: `rgba(${color}, 0.06)`,
    borderRadius: '8px',
    border: `1px solid rgba(${color}, 0.15)`
  })
  const stepLabel: React.CSSProperties = {
    color: 'var(--text-secondary)',
    fontSize: '0.8rem',
    marginBottom: '4px',
    fontFamily: 'inherit'
  }
  const stepVal: React.CSSProperties = { color: 'var(--text-primary)' }
  const stepHighlight: React.CSSProperties = {
    color: 'var(--text-primary)',
    fontWeight: '600',
    marginTop: '4px'
  }

  return (
    <div>
      {/* Input Section */}
      <section className="glass-card" style={{ padding: '24px', marginBottom: '24px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '20px'
          }}
        >
          <div style={{ flex: '1 1 420px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Fill from a policy
              </span>
              <div style={{ width: '220px' }}>
                <Combobox
                  options={vessels}
                  getKey={(v) => v.id}
                  getLabel={(v) => v.name || ''}
                  getDetail={(v) => v.imoNumber || null}
                  value={vesselText}
                  onInputChange={setVesselText}
                  onSelect={pickVessel}
                  placeholder="Vessel..."
                  aria-label="Vessel of the policy"
                />
              </div>
              {pickedVessel && vesselPolicies && vesselPolicies.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const pol = vesselPolicies.find(
                      (x) => (x.vesselPolicyId || x.policyDocId) === e.target.value
                    )
                    if (pol) void applyPolicy(pol)
                  }}
                  aria-label="Policy to fill from"
                  style={{ maxWidth: '320px' }}
                >
                  <option value="">Choose the policy...</option>
                  {vesselPolicies.map((x) => (
                    <option
                      key={x.vesselPolicyId || x.policyDocId || ''}
                      value={x.vesselPolicyId || x.policyDocId || ''}
                    >
                      {policyLabel(x)}
                    </option>
                  ))}
                </select>
              )}
              {pickedVessel && vesselPolicies && vesselPolicies.length === 0 && (
                <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  No active policy on this vessel
                </span>
              )}
            </div>
            {filledFrom && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
                From {filledFrom.vessel}
                {filledFrom.policy ? ` ${filledFrom.policy}` : ''}
                {filledFrom.currency ? ` (${filledFrom.currency})` : ''}:{' '}
                {filledFrom.filled.length ? filledFrom.filled.join(', ') : 'nothing found'}.
                {filledFrom.missing.length > 0 && (
                  <span style={{ color: 'var(--warning)' }}>
                    {' '}
                    Not on the policy, type it: {filledFrom.missing.join(', ')}.
                  </span>
                )}{' '}
                Type the cancellation date as the start.
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={handleReset}
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px' }}
            >
              <RotateCcw size={14} /> Reset
            </button>
            <button
              onClick={() => void exportExcel()}
              className="btn-secondary"
              disabled={!calculation}
              title={
                !calculation
                  ? 'No calculation yet: fill in the figures first'
                  : 'Inputs, results, instalments and the calculation steps'
              }
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px' }}
            >
              <FileSpreadsheet size={14} /> Excel
            </button>
            <button
              onClick={() => void printResult()}
              className="btn-primary"
              disabled={!calculation}
              title={
                !calculation
                  ? 'No calculation yet: fill in the figures first'
                  : 'Inputs, results and instalments (without the calculation steps)'
              }
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px' }}
            >
              <Printer size={14} /> Print
            </button>
          </div>
        </div>

        <div className="form-grid cols-2">
          <Field label="Start date & time">
            <span style={{ display: 'flex', gap: '8px' }}>
              <DateInput
                value={startDate}
                onChange={(e) =>
                  setStartDate(
                    e.target.value ? `${e.target.value}T${startDate.slice(11, 16) || '12:00'}` : ''
                  )
                }
                aria-label="Policy start date"
                style={{ flex: 1 }}
              />
              <input
                type="time"
                value={startDate.slice(11, 16)}
                disabled={!startDate}
                onChange={(e) =>
                  e.target.value && setStartDate(`${startDate.slice(0, 10)}T${e.target.value}`)
                }
                aria-label="Policy start time"
              />
            </span>
          </Field>
          <Field label="End date & time">
            <span style={{ display: 'flex', gap: '8px' }}>
              <DateInput
                value={endDate}
                onChange={(e) =>
                  setEndDate(
                    e.target.value ? `${e.target.value}T${endDate.slice(11, 16) || '12:00'}` : ''
                  )
                }
                aria-label="Policy end date"
                style={{ flex: 1 }}
              />
              <input
                type="time"
                value={endDate.slice(11, 16)}
                disabled={!endDate}
                onChange={(e) =>
                  e.target.value && setEndDate(`${endDate.slice(0, 10)}T${e.target.value}`)
                }
                aria-label="Policy end time"
              />
            </span>
          </Field>
          <Field label="Annual premium">
            <StrMoneyInput
              value={annualPremium}
              onChange={(s) => setAnnualPremium(s)}
              placeholder="e.g. 10000"
              style={{ width: '100%' }}
              aria-label="Annual premium amount"
            />
          </Field>
          <Field label="Standard period (days)">
            <input
              type="number"
              value={standardPeriod}
              onChange={(e) => setStandardPeriod(e.target.value)}
              min="1"
              aria-label="Standard policy period in days"
            />
          </Field>
          <Field label="Number of instalments">
            <input
              type="number"
              value={numInstalments}
              onChange={(e) => setNumInstalments(e.target.value)}
              min="1"
              aria-label="Number of premium instalments"
            />
          </Field>
          <Field label="Commission (%)">
            <input
              type="number"
              value={commissionPct}
              onChange={(e) => setCommissionPct(e.target.value)}
              min="0"
              max="100"
              step="0.01"
              aria-label="Commission percentage"
            />
          </Field>
          <Field
            label="Reclaim NCB/UPCC"
            hint="When cancelling (start = the cancellation, end = the expiry): the discount given is taken off the credit, for the period on risk (discount x days on risk / period) or in full. The annual premium above is the payable one; NCB % is of the technical premium, UPCC % of what is left after NCB; Amount = the whole discount given"
            span={2}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <input
                  type="checkbox"
                  checked={reclaimOn}
                  onChange={(e) => setReclaimOn(e.target.checked)}
                  aria-label="Reclaim the NCB/UPCC"
                />
                Reclaim
              </label>
              {reclaimOn && (
                <>
                  <div className="segmented">
                    <button
                      type="button"
                      className={reclaimMode === 'pct' ? 'active' : ''}
                      onClick={() => setReclaimMode('pct')}
                    >
                      NCB / UPCC %
                    </button>
                    <button
                      type="button"
                      className={reclaimMode === 'amount' ? 'active' : ''}
                      onClick={() => setReclaimMode('amount')}
                    >
                      Amount
                    </button>
                  </div>
                  {reclaimMode === 'pct' ? (
                    <>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        NCB %
                        <input
                          type="number"
                          value={ncbPct}
                          onChange={(e) => setNcbPct(e.target.value)}
                          min="0"
                          max="99.99"
                          step="0.01"
                          placeholder="e.g. 5"
                          style={{ width: '100px' }}
                          aria-label="NCB percentage"
                        />
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        UPCC %
                        <input
                          type="number"
                          value={upccPct}
                          onChange={(e) => setUpccPct(e.target.value)}
                          min="0"
                          max="99.99"
                          step="0.01"
                          placeholder="e.g. 5"
                          style={{ width: '100px' }}
                          aria-label="UPCC percentage"
                        />
                      </label>
                    </>
                  ) : (
                    <StrMoneyInput
                      value={reclaimValue}
                      onChange={(v) => setReclaimValue(v)}
                      placeholder="e.g. 1000"
                      style={{ width: '160px' }}
                      aria-label="NCB/UPCC amount to reclaim"
                    />
                  )}
                  <div className="segmented" title="How much of the discount given is taken back">
                    {(['onRisk', 'full'] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        className={reclaimBasis === b ? 'active' : ''}
                        onClick={() => setReclaimBasis(b)}
                      >
                        {RECLAIM_BASIS_LABEL[b]}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </Field>
        </div>
      </section>

      {/* Results Section */}
      {calculation && (
        <>
          {/* Summary */}
          <section className="glass-card" style={{ padding: '24px', marginBottom: '24px' }}>
            <h3 style={{ margin: '0 0 16px 0', color: 'var(--text-primary)' }}>Summary</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px' }}>
              <div
                style={{
                  padding: '16px',
                  background: 'rgba(var(--accent-primary-rgb), 0.08)',
                  borderRadius: '10px',
                  border: '1px solid rgba(var(--accent-primary-rgb), 0.2)'
                }}
              >
                <div
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    marginBottom: '4px'
                  }}
                >
                  Policy Days
                </div>
                <div
                  style={{ fontSize: '1.5rem', fontWeight: '700', color: 'var(--text-primary)' }}
                >
                  {calculation.days}
                </div>
              </div>
              <div
                style={{
                  padding: '16px',
                  background: 'color-mix(in srgb, var(--success) 8%, transparent)',
                  borderRadius: '10px',
                  border: '1px solid color-mix(in srgb, var(--success) 20%, transparent)'
                }}
              >
                <div
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    marginBottom: '4px'
                  }}
                >
                  {calculation.reclaimAmount > 0
                    ? 'Pro-Rata Premium less NCB/UPCC'
                    : 'Pro-Rata Premium'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div
                    style={{ fontSize: '1.5rem', fontWeight: '700', color: 'var(--text-primary)' }}
                  >
                    {fmt(calculation.proRataPremium)}
                  </div>
                  <button
                    onClick={() => copyToClipboard(calculation.proRataPremium, 'premium')}
                    title={numberToText(calculation.proRataPremium)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: copiedField === 'premium' ? 'var(--success)' : 'var(--text-secondary)',
                      display: 'flex',
                      padding: '4px',
                      borderRadius: '6px',
                      flexShrink: 0
                    }}
                  >
                    {copiedField === 'premium' ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                </div>
              </div>
              <div
                style={{
                  padding: '16px',
                  background: 'color-mix(in srgb, var(--warning) 8%, transparent)',
                  borderRadius: '10px',
                  border: '1px solid color-mix(in srgb, var(--warning) 20%, transparent)'
                }}
              >
                <div
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-secondary)',
                    marginBottom: '4px'
                  }}
                >
                  Total Commission
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div
                    style={{ fontSize: '1.5rem', fontWeight: '700', color: 'var(--text-primary)' }}
                  >
                    {fmt(calculation.commissionTotal)}
                  </div>
                  <button
                    onClick={() => copyToClipboard(calculation.commissionTotal, 'commission')}
                    title={numberToText(calculation.commissionTotal)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color:
                        copiedField === 'commission' ? 'var(--success)' : 'var(--text-secondary)',
                      display: 'flex',
                      padding: '4px',
                      borderRadius: '6px',
                      flexShrink: 0
                    }}
                  >
                    {copiedField === 'commission' ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Instalment Breakdown */}
          <section className="glass-card" style={{ padding: '24px', marginBottom: '24px' }}>
            <h3 style={{ margin: '0 0 16px 0', color: 'var(--text-primary)' }}>
              Instalment Breakdown
            </h3>
            <div className="table-wrap">
              <table className="data-table">
                <caption className="sr-only">Premium and commission instalment breakdown</caption>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '80px' }}>
                      #
                    </th>
                    <th scope="col" className="num">
                      Premium Instalment
                    </th>
                    {commissionOn && (
                      <th scope="col" className="num">
                        Commission Instalment
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {calculation.rows.map((row) => (
                    <tr key={row.number}>
                      <td className="muted">{row.number}</td>
                      <td className="num" style={{ fontWeight: '500' }}>
                        {fmt(row.premium)}
                      </td>
                      {commissionOn && (
                        <td className="num" style={{ fontWeight: '500' }}>
                          {fmt(row.commission)}
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 600, background: 'var(--table-header-bg)' }}>
                    <td>Total</td>
                    <td className="num">{fmt(calculation.proRataPremium)}</td>
                    {commissionOn && <td className="num">{fmt(calculation.commissionTotal)}</td>}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Calculation Steps */}
          <section className="glass-card" style={{ padding: '24px' }}>
            <h3 style={{ margin: '0 0 16px 0', color: 'var(--text-primary)' }}>
              Calculation Steps
            </h3>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.9rem'
              }}
            >
              {steps.map((st, i) => (
                <div key={st.title} style={stepStyle(st.tone)}>
                  <div style={stepLabel}>{`Step ${i + 1}: ${st.title}`}</div>
                  {st.lines.map((l, j) => (
                    <div
                      key={j}
                      style={
                        l.danger
                          ? { ...stepVal, color: 'var(--danger)' }
                          : l.strong
                            ? stepHighlight
                            : stepVal
                      }
                    >
                      {l.text}
                      {l.note && (
                        <span
                          style={{
                            color: l.note.accent ? 'var(--accent-primary)' : 'var(--text-secondary)'
                          }}
                        >
                          {' '}
                          {l.note.text}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {!calculation && startDate && endDate && (
        <div
          className="glass-card"
          style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}
        >
          Enter valid dates and a premium amount to see the calculation results.
        </div>
      )}
    </div>
  )
}
