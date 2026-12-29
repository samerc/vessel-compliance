import type {
  Entity,
  PolicyTypeCharacteristic,
  VesselDynamicPolicy,
  VesselPolicyValue
} from '../../../shared/types'
import type { SignedScanNewPolicy } from '../../../shared/signedScan'
import type { ScanPageReading, ScanValues } from '../../../shared/scanReading'
import { readScanValues } from '../../../shared/scanReading'
import { readPolicyDetails, sameCompany, scanKeyOf } from '../../../shared/scanPolicies'
import type { ScanPolicyDetails } from '../../../shared/scanPolicies'
import { parseRecordRate, premiumBeforeDiscount, shortPeriodDays } from '../../../shared/premium'
import { formatDate } from './dateUtils'

// A policy record filled from its scan: what the pages say comes first; what they do not say is
// suggested from the vessel's last policy of the cover, except the dates and the premiums.

export type FormValue = string | number | boolean | null
export type FromWhere = 'scan' | 'last'

export interface Suggestion {
  value: FormValue
  from: FromWhere | null
}

export interface PolicySuggestions {
  /** The vessel's last policy of this cover */
  last: VesselDynamicPolicy | null
  fields: Record<string, Suggestion>
  /** Values of the last policy as text, by characteristic */
  lastText: Record<string, string>
  currency: Suggestion
  conditionId: Suggestion
  customerId: Suggestion
  customerType: 'broker' | 'direct' | ''
  lastCustomer: string
  /** Named on the scan but not found in the Directory */
  unknownCustomer: string | null
  /** The scan's premium is the total of H&M and IV: not put in either */
  totalPremium: number | null
  /** The yearly premium of a pro-rata one */
  annualPremium: number | null
  scan: ScanValues & ScanPolicyDetails
}

/** What the user changed: these win over the suggestions */
export interface PolicyEdits {
  values: Record<string, FormValue>
  currency?: string
  conditionId?: string
  customerId?: string
  customerType?: 'broker' | 'direct'
  notes?: string
  annualPremium?: number | null
  premiumBeforeDiscount?: number | null
}

export const recordDate = (p: VesselDynamicPolicy, key: 'inception' | 'end'): string => {
  const v = p.values?.find(
    (x) =>
      x.fieldType === 'date' &&
      scanKeyOf({ name: x.characteristicName || '', fieldType: 'date' }) === key
  )?.valueDate
  return v ? String(v).slice(0, 10) : ''
}
export const periodOfRecord = (p: VesselDynamicPolicy): string =>
  [recordDate(p, 'inception'), recordDate(p, 'end')].filter(Boolean).map(formatDate).join(' to ')

/** The policy before this one: the latest of the cover that started earlier */
export function lastPolicyOf(
  records: VesselDynamicPolicy[],
  typeId: string,
  inception: string | null
): VesselDynamicPolicy | null {
  return (
    records
      .filter((r) => r.policyTypeId === typeId && r.status !== 'cancelled')
      .map((r) => ({ r, from: recordDate(r, 'inception') }))
      .filter((x) => x.from && (!inception || x.from < inception))
      .sort((a, b) => b.from.localeCompare(a.from))[0]?.r || null
  )
}

function valueOf(v: VesselPolicyValue | undefined): FormValue {
  if (!v) return null
  if (v.fieldType === 'amount') return v.valueAmount == null ? null : Number(v.valueAmount)
  if (v.fieldType === 'date') return v.valueDate ? String(v.valueDate).slice(0, 10) : null
  if (v.fieldType === 'boolean') return v.valueBoolean ?? null
  return v.valueText || null
}
/** Older records have an NCB of 5% as 0.05 */
const asPercent = (name: string, v: FormValue): FormValue =>
  typeof v === 'string' && /^(?:NCB|UPCC)$/i.test(name.trim()) && /^0?\.\d+$/.test(v.trim())
    ? `${Number((Number(v) * 100).toFixed(2))}%`
    : v
const asText = (v: FormValue): string =>
  v === null || v === ''
    ? ''
    : typeof v === 'number'
      ? v.toLocaleString('en-US')
      : typeof v === 'boolean'
        ? v
          ? 'Yes'
          : 'No'
        : /^\d{4}-\d\d-\d\d$/.test(v)
          ? formatDate(v)
          : v

export function suggestPolicy(
  pages: ScanPageReading[],
  type: { id: string; code?: string },
  characteristics: PolicyTypeCharacteristic[],
  records: VesselDynamicPolicy[],
  entities: Entity[]
): PolicySuggestions {
  const scan = { ...readScanValues(pages), ...readPolicyDetails(pages) }
  const last = lastPolicyOf(records, type.id, scan.inception)
  // A Hull policy with an increased value prints one premium for both
  const total = type.code === 'H' && scan.increasedValue
  const read: Record<string, FormValue> = {
    inception: scan.inception,
    end: scan.end,
    premium: total ? null : scan.premium,
    ivPremium: null,
    value: scan.insuredValue,
    ivValue: scan.ivValue,
    limit: scan.limitOfLiability,
    deductible: scan.deductible,
    coverage: type.code === 'H' ? scan.hullClause : type.code === 'P' ? scan.piCoverage : null,
    ncb: scan.ncb,
    share: scan.ourShare
  }
  const fields: PolicySuggestions['fields'] = {}
  const lastText: Record<string, string> = {}
  for (const c of characteristics.filter((x) => x.policyTypeId === type.id)) {
    const key = scanKeyOf(c)
    const before = asPercent(
      c.name,
      valueOf(last?.values?.find((v) => v.characteristicId === c.id))
    )
    lastText[c.id] = asText(before)
    const found = key ? read[key] : null
    if (found !== null && found !== undefined)
      // The office leaves the share empty when it is the whole
      fields[c.id] = { value: key === 'share' && found === '100%' ? '' : found, from: 'scan' }
    else if (before !== null && c.fieldType !== 'date' && !/premium/i.test(c.name))
      fields[c.id] = { value: before, from: 'last' }
    else fields[c.id] = { value: null, from: null }
  }
  const named = scan.customer
  const match = named ? entities.find((e) => sameCompany(e.name, named)) : undefined
  const lastId = last?.customerEntityId || last?.brokerEntityId || ''
  return {
    last,
    fields,
    lastText,
    currency: scan.currency
      ? { value: scan.currency, from: 'scan' }
      : last
        ? { value: last.currency, from: 'last' }
        : { value: 'USD', from: null },
    conditionId: last?.conditionId
      ? { value: last.conditionId, from: 'last' }
      : { value: '', from: null },
    customerId: match
      ? { value: match.id, from: 'scan' }
      : lastId
        ? { value: lastId, from: 'last' }
        : { value: '', from: null },
    // Another company than last time comes from the "c/o" line: a broker
    customerType:
      (match && match.id !== lastId ? 'broker' : last?.customerType) ||
      (match || last?.brokerEntityId ? ('broker' as const) : ('' as const)),
    lastCustomer: last?.customerName || last?.brokerName || '',
    unknownCustomer: named && !match ? named : null,
    totalPremium: total ? scan.premium : null,
    annualPremium: total ? null : scan.annualPremium,
    scan
  }
}

/** The value shown: the user's, else the suggested one */
export function shownValue(s: PolicySuggestions, e: PolicyEdits, id: string): FormValue {
  return id in e.values ? e.values[id] : (s.fields[id]?.value ?? null)
}

export function formDate(
  s: PolicySuggestions,
  e: PolicyEdits,
  characteristics: PolicyTypeCharacteristic[],
  key: 'inception' | 'end'
): { exists: boolean; value: string } {
  const c = characteristics.find((x) => x.id in s.fields && scanKeyOf(x) === key)
  return { exists: !!c, value: c ? String(shownValue(s, e, c.id) || '') : '' }
}

/** A period shorter than a year: its days, the premium charged and the yearly one */
export function shortPeriodOf(
  s: PolicySuggestions,
  e: PolicyEdits,
  characteristics: PolicyTypeCharacteristic[]
): { days: number; charged: number | null; annual: number | null } {
  const at = (key: 'inception' | 'end'): string => formDate(s, e, characteristics, key).value
  const c = characteristics.find((x) => x.id in s.fields && scanKeyOf(x) === 'premium')
  return {
    days: c ? shortPeriodDays(at('inception'), at('end')) : 0,
    charged: c ? Number(shownValue(s, e, c.id)) || null : null,
    annual: e.annualPremium !== undefined ? e.annualPremium : s.annualPremium
  }
}

/** The NCB / UPCC of the form and the premium before them, worked back from the scan's premium
 *  (the debit advice's is after the discount) unless the user typed another */
export function beforeDiscountOf(
  s: PolicySuggestions,
  e: PolicyEdits,
  characteristics: PolicyTypeCharacteristic[]
): { ncb: number | null; upcc: number | null; worked: number | null; value: number | null } {
  const rate = (name: string): number | null => {
    const c = characteristics.find(
      (x) => x.id in s.fields && x.name.trim().toUpperCase() === name && x.fieldType !== 'amount'
    )
    return c ? parseRecordRate(shownValue(s, e, c.id)).pct : null
  }
  const ncb = rate('NCB')
  const upcc = rate('UPCC')
  const short = shortPeriodOf(s, e, characteristics)
  const worked = premiumBeforeDiscount(short.days ? short.annual : short.charged, ncb, upcc)
  return {
    ncb,
    upcc,
    worked,
    value: e.premiumBeforeDiscount !== undefined ? e.premiumBeforeDiscount : worked
  }
}

/** What is missing in the form; '' = it can be saved */
export function formProblem(
  s: PolicySuggestions,
  e: PolicyEdits,
  characteristics: PolicyTypeCharacteristic[]
): string {
  const start = formDate(s, e, characteristics, 'inception')
  const end = formDate(s, e, characteristics, 'end')
  if ((start.exists && !start.value) || (end.exists && !end.value))
    return 'enter the start and end dates'
  if (start.value && end.value && end.value <= start.value)
    return 'the end date is not after the start date'
  const empty = characteristics.find((c) => {
    if (!(c.id in s.fields) || !c.isRequired || c.fieldType === 'boolean') return false
    const v = shownValue(s, e, c.id)
    return v === null || v === ''
  })
  return empty ? `enter ${empty.name}` : ''
}

export function newPolicyOf(
  s: PolicySuggestions,
  e: PolicyEdits,
  of: { vesselId: string; policyTypeId: string; policyNumber: string },
  characteristics: PolicyTypeCharacteristic[],
  today: string
): SignedScanNewPolicy {
  const end = formDate(s, e, characteristics, 'end').value
  const customerId = e.customerId ?? String(s.customerId.value || '')
  const short = shortPeriodOf(s, e, characteristics)
  const before = beforeDiscountOf(s, e, characteristics)
  return {
    ...of,
    conditionId: e.conditionId ?? (String(s.conditionId.value || '') || undefined),
    status: end && end < today ? 'expired' : 'active',
    currency: e.currency ?? String(s.currency.value || 'USD'),
    customerEntityId: customerId || undefined,
    customerType: customerId ? e.customerType || s.customerType || 'broker' : undefined,
    notes: e.notes?.trim() || undefined,
    annualPremium: short.days ? short.annual : null,
    premiumBeforeDiscount: before.ncb || before.upcc ? before.value : null,
    values: characteristics
      .filter((c) => c.id in s.fields)
      .flatMap((c): SignedScanNewPolicy['values'] => {
        const v = shownValue(s, e, c.id)
        if (v === null || v === '' || v === false) return []
        const characteristicId = c.id
        if (c.fieldType === 'amount') return [{ characteristicId, valueAmount: Number(v) }]
        if (c.fieldType === 'date') return [{ characteristicId, valueDate: String(v) }]
        if (c.fieldType === 'boolean') return [{ characteristicId, valueBoolean: true }]
        return [{ characteristicId, valueText: String(v) }]
      })
  }
}
