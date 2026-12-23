import type { ComplianceCheckResult } from './types'

/** One sanctions list entry kept in a result's match details */
export interface SanctionsHit {
  source?: string
  source_id?: string
  names?: string[]
  score?: number
}

/** Key of one list entry (source, id and listed name): the cleared-hits memory uses the same */
export function sanctionsHitKey(m: SanctionsHit): string {
  return `${m.source || ''}:${m.source_id || ''}:${(m.names?.[0] || '').toLowerCase()}`.slice(
    0,
    255
  )
}

export function parseHits(details: unknown): SanctionsHit[] {
  try {
    const parsed = JSON.parse(String(details || '[]'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * One review per screened name. The weekly check and the party screenings each store a result,
 * so a name waiting for a review has several: their list entries are merged (the same entry
 * once, best score kept) and `resultIds` lists the results a decision settles. The newest
 * result gives the id; the date is the first time the name was flagged.
 */
export function mergePendingResults(results: ComplianceCheckResult[]): ComplianceCheckResult[] {
  const bySubject = new Map<string, ComplianceCheckResult[]>()
  for (const r of results) {
    const k = `${r.entityType}:${r.entityId}`
    const list = bySubject.get(k)
    if (list) list.push(r)
    else bySubject.set(k, [r])
  }
  const time = (r: ComplianceCheckResult): number =>
    r.createdAt ? new Date(r.createdAt).getTime() || 0 : 0
  return [...bySubject.values()].map((group) => {
    const rows = [...group].sort((a, b) => time(b) - time(a))
    const entries = new Map<string, SanctionsHit>()
    for (const r of rows)
      for (const m of parseHits(r.matchDetails)) {
        const k = sanctionsHitKey(m)
        const prev = entries.get(k)
        if (!prev || Number(m.score || 0) > Number(prev.score || 0)) entries.set(k, m)
      }
    return {
      ...rows[0],
      resultIds: rows.map((r) => r.id),
      createdAt: rows[rows.length - 1].createdAt,
      matchScore: Math.max(...rows.map((r) => Number(r.matchScore) || 0)),
      matchDetails: JSON.stringify([...entries.values()])
    }
  })
}
