import { useEffect, useState } from 'react'
import type {
  SurveyHistoryRow,
  SurveyWarranty,
  VesselDynamicPolicy,
  VesselQuotationRow
} from '../../../shared/types'
import { formatDate } from './dateUtils'

/** A short status shown on a vessel page tab: a number, its colour and what it stands for */
export interface TabStatus {
  count: number
  color?: string
  title: string
}

const OPEN_QUOTATION = new Set(['draft', 'sent', 'approved', 'exported'])

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** What each tab of the vessel page has waiting (formerly the boxes under the vessel name) */
export function useVesselTabStatus(
  vesselId: string,
  docs: Record<'missing' | 'expired' | 'expiring', number>,
  dynamicPolicies: VesselDynamicPolicy[]
): {
  status: Partial<Record<'documents' | 'policies' | 'quotations' | 'surveys', TabStatus>>
  /** For the summary under the vessel's name; null until read */
  surveys: {
    lastSurvey: SurveyHistoryRow | null
    openDefects: number
    warranties: SurveyWarranty[]
  } | null
} {
  const [quotations, setQuotations] = useState<VesselQuotationRow[]>([])
  const [surveys, setSurveys] = useState<SurveyHistoryRow[]>([])
  const [warranties, setWarranties] = useState<{ of: string; list: SurveyWarranty[] } | null>(null)
  // Any save in the app may change them; a burst of saves reloads once
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const onSaved = (): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setRefresh((n) => n + 1), 400)
    }
    window.addEventListener('vc-save-end', onSaved)
    return () => {
      window.removeEventListener('vc-save-end', onSaved)
      if (timer) clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    window.api
      .vesselGetQuotations(vesselId)
      .then((d) => !cancelled && setQuotations(Array.isArray(d) ? d : []))
      .catch(() => !cancelled && setQuotations([]))
    window.api
      .getSurveyHistory(vesselId)
      .then((d) => !cancelled && setSurveys(Array.isArray(d) ? d : []))
      .catch(() => !cancelled && setSurveys([]))
      .then(() => window.api.surveyWarrantyGetByVessel(vesselId))
      .catch(() => [])
      .then((d) => !cancelled && setWarranties({ of: vesselId, list: Array.isArray(d) ? d : [] }))
    return () => {
      cancelled = true
    }
  }, [vesselId, refresh])

  const status: ReturnType<typeof useVesselTabStatus>['status'] = {}

  const toFix = docs.missing + docs.expired
  if (toFix + docs.expiring > 0)
    status.documents = {
      count: toFix || docs.expiring,
      color: toFix ? 'var(--danger)' : 'var(--warning)',
      title: [
        docs.expired && `${docs.expired} expired`,
        docs.missing && `${docs.missing} missing`,
        docs.expiring && `${docs.expiring} expiring in 60 days`
      ]
        .filter(Boolean)
        .join(', ')
    }

  const active = dynamicPolicies.filter((p) => p.status === 'active')
  if (active.length)
    status.policies = {
      count: active.length,
      title: `${active.length} active: ${[...new Set(active.map((p) => p.policyTypeName).filter(Boolean))].join(', ')}`
    }

  const open = quotations.filter((q) => OPEN_QUOTATION.has(q.status))
  if (open.length)
    status.quotations = {
      count: open.length,
      title: `${open.length} open: ${open.map((q) => q.referenceNumber).join(', ')}`
    }

  const defects = surveys.reduce((n, s) => n + Number(s.openDefects || 0), 0)
  if (defects)
    status.surveys = {
      count: defects,
      color: 'var(--warning)',
      title: `${plural(defects, 'open defect')}${surveys[0]?.surveyDate ? `, last survey ${formatDate(surveys[0].surveyDate)}` : ''}`
    }

  return {
    status,
    surveys:
      warranties?.of === vesselId
        ? { lastSurvey: surveys[0] || null, openDefects: defects, warranties: warranties.list }
        : null
  }
}
