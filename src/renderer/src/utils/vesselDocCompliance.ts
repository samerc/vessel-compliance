import type { DocumentType, Vessel, VesselDocument } from '../../../shared/types'
import { effectiveDocExpiry, getDocStatus } from './docStatus'

export interface VesselDocCounts {
  /** Required documents without a file */
  missing: number
  expired: number
  /** Expiring within 30 days */
  soon: number
}

/** The same documents by name */
export interface VesselDocIssues {
  missing: string[]
  expired: string[]
  soon: string[]
}

/**
 * Per vessel, its own documents that need attention, with the Compliance Center's rule (required
 * per vessel override, annual documents follow the policy end date, 30-day window). Entity
 * documents are not included.
 */
export function vesselDocIssues(
  vessels: Pick<Vessel, 'id' | 'policyExpiryDate'>[],
  docs: (Pick<
    VesselDocument,
    'vesselId' | 'documentTypeId' | 'required' | 'expiryDate' | 'receivedDate'
  > & { hasFile: boolean })[],
  docTypes: Pick<DocumentType, 'id' | 'name' | 'required' | 'annualRenewal'>[],
  policyExpiries: Record<string, string>
): Map<string, VesselDocIssues> {
  const today = new Date(new Date().setHours(0, 0, 0, 0))
  const docMap = new Map(docs.map((d) => [`${d.vesselId}:${d.documentTypeId}`, d]))
  const out = new Map<string, VesselDocIssues>()
  for (const v of vessels) {
    const c: VesselDocIssues = { missing: [], expired: [], soon: [] }
    for (const t of docTypes) {
      const doc = docMap.get(`${v.id}:${t.id}`)
      const required = doc ? doc.required : t.required
      if (!doc?.hasFile) {
        if (required) c.missing.push(t.name)
        continue
      }
      const status = getDocStatus({
        hasFile: true,
        expiryDate: effectiveDocExpiry(
          t.annualRenewal,
          doc.expiryDate,
          policyExpiries[v.id] || v.policyExpiryDate
        ),
        required,
        annualRenewal: t.annualRenewal,
        receivedDate: doc.receivedDate,
        soonDays: 30,
        today
      })
      if (status === 'expired') c.expired.push(t.name)
      else if (status === 'expiring') c.soon.push(t.name)
    }
    out.set(v.id, c)
  }
  return out
}

/** Per-vessel counts of vesselDocIssues */
export function vesselDocCounts(
  vessels: Pick<Vessel, 'id' | 'policyExpiryDate'>[],
  docs: VesselDocument[],
  docTypes: DocumentType[],
  policyExpiries: Record<string, string>
): Map<string, VesselDocCounts> {
  const issues = vesselDocIssues(
    vessels,
    docs.map((d) => ({ ...d, hasFile: !!d.filePath })),
    docTypes,
    policyExpiries
  )
  return new Map(
    [...issues].map(([id, i]) => [
      id,
      { missing: i.missing.length, expired: i.expired.length, soon: i.soon.length }
    ])
  )
}
