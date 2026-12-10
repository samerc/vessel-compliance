import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ComplianceCheckResult,
  Entity,
  ScreenedParty,
  Vessel,
  VesselAssured
} from '../../../shared/types'
import { Modal, Spinner } from './ui'
import SanctionsReviewDetail from './SanctionsReviewDetail'
import { promptDialog } from './DialogHost'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { asArray } from '../utils/ipc'

/**
 * The pending sanctions hits of some screened parties (a quotation's, a conversion's), reviewed
 * where they were found: the Compliance Center's review panel in a window, Clear / Sanction
 * with a reason (user 2026-12-10: "resolve it in the quotation window").
 */
export default function SanctionsHitReview({
  parties,
  onClose,
  onDecided
}: {
  parties: ScreenedParty[]
  onClose: () => void
  /** After each decision (reload the status / screen again) */
  onDecided: () => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const { showSuccess, showError } = useToast()
  const canReview = hasPermission('compliance:clear')
  const [results, setResults] = useState<ComplianceCheckResult[] | null>(null)
  const [index, setIndex] = useState(0)
  const [deciding, setDeciding] = useState(false)
  const [vessels, setVessels] = useState<Vessel[]>([])
  const [entities, setEntities] = useState<Entity[]>([])
  const [assureds, setAssureds] = useState<VesselAssured[]>([])

  const partyKeys = parties.map((p) => `${p.kind}:${p.id}`).join('|')
  // One review per party: a party screened several times has several pending results; their
  // list entries are merged (the same entry once, best score kept) and decided together
  const loadResults = useCallback(async (): Promise<ComplianceCheckResult[]> => {
    const keys = new Set(partyKeys.split('|'))
    const pending = asArray<ComplianceCheckResult>(await window.api.complianceGetPendingResults())
    const bySubject = new Map<string, ComplianceCheckResult[]>()
    for (const r of pending) {
      const k = `${r.entityType}:${r.entityId}`
      if (keys.has(k)) bySubject.set(k, [...(bySubject.get(k) || []), r])
    }
    return [...bySubject.values()].map((rs) => {
      const entries = new Map<string, Record<string, unknown>>()
      for (const r of rs) {
        let list: Record<string, unknown>[] = []
        try {
          const parsed = JSON.parse(r.matchDetails || '[]')
          if (Array.isArray(parsed)) list = parsed
        } catch {
          list = []
        }
        for (const m of list) {
          // Same key as the cleared-hits memory (source:source_id:first name)
          const k = `${m.source || ''}:${m.source_id || ''}:${String((m.names as string[] | undefined)?.[0] || '').toLowerCase()}`
          const prev = entries.get(k)
          if (!prev || Number(m.score || 0) > Number(prev.score || 0)) entries.set(k, m)
        }
      }
      return {
        ...rs[0],
        matchScore: Math.max(...rs.map((r) => Number(r.matchScore) || 0)),
        matchDetails: JSON.stringify([...entries.values()])
      }
    })
  }, [partyKeys])

  useEffect(() => {
    let alive = true
    void (async () => {
      const [found, v, e, a] = await Promise.all([
        loadResults(),
        window.api.getVessels(),
        window.api.getEntities(),
        window.api.getVesselAssureds()
      ])
      if (!alive) return
      setResults(found)
      setVessels(asArray<Vessel>(v))
      setEntities(asArray<Entity>(e))
      setAssureds(asArray<VesselAssured>(a))
    })()
    return () => {
      alive = false
    }
  }, [loadResults])

  const current = results && results.length ? results[Math.min(index, results.length - 1)] : null

  const decide = async (decision: 'cleared' | 'sanctioned'): Promise<void> => {
    if (!current || deciding) return
    const note = await promptDialog(
      decision === 'cleared'
        ? 'Why is this not a match? (optional, kept with the decision)'
        : 'Reason for sanctioning (optional, kept with the decision)'
    )
    if (note === null) return
    setDeciding(true)
    try {
      // The whole party: all its pending results, and (cleared) its entries remembered so the
      // next screening does not flag them again
      let matches: { source?: string; source_id?: string; names?: string[] }[] = []
      try {
        const parsed = JSON.parse(current.matchDetails || '[]')
        if (Array.isArray(parsed)) matches = parsed
      } catch {
        matches = []
      }
      await window.api.complianceDecideSubject({
        subjectType: current.entityType,
        subjectId: current.entityId,
        decision,
        note,
        matches
      })
      showSuccess(`${current.entityName}: ${decision === 'cleared' ? 'cleared' : 'sanctioned'}`)
      const left = await loadResults()
      setResults(left)
      setIndex((i) => Math.min(i, Math.max(left.length - 1, 0)))
      onDecided()
      if (!left.length) onClose()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The decision was not saved')
    } finally {
      setDeciding(false)
    }
  }

  // The keys the panel shows: J / K next / previous, C clear, S sanction (not while typing)
  const decideRef = useRef(decide)
  useEffect(() => {
    decideRef.current = decide
  })
  const count = results?.length || 0
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target
      const typing = t instanceof Element && !!t.closest('input, textarea, select')
      if (e.ctrlKey || e.metaKey || e.altKey || typing) return
      const k = e.key.toLowerCase()
      if (k === 'j') setIndex((i) => Math.min(i + 1, Math.max(count - 1, 0)))
      else if (k === 'k') setIndex((i) => Math.max(i - 1, 0))
      else if (canReview && k === 'c') void decideRef.current('cleared')
      else if (canReview && k === 's') void decideRef.current('sanctioned')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [count, canReview])

  return (
    <Modal
      title="Review sanctions hits"
      onClose={onClose}
      width={980}
      footer={
        results && results.length > 1 ? (
          <>
            <button
              className="btn-secondary"
              disabled={index === 0}
              onClick={() => setIndex((i) => i - 1)}
            >
              Previous
            </button>
            <button
              className="btn-secondary"
              disabled={index >= results.length - 1}
              onClick={() => setIndex((i) => i + 1)}
            >
              Next
            </button>
          </>
        ) : undefined
      }
    >
      {!results ? (
        <Spinner />
      ) : !current ? (
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
          No hit is waiting for a review: they were decided already. Screen again to refresh the
          status.
        </p>
      ) : (
        <>
          {!canReview && (
            <p style={{ marginTop: 0, fontSize: '0.85rem', color: 'var(--warning)' }}>
              You can look at the hits, but clearing or sanctioning needs the &quot;clear sanctions
              hits&quot; permission: ask a Compliance user.
            </p>
          )}
          <SanctionsReviewDetail
            result={current}
            vessel={
              current.entityType === 'vessel'
                ? vessels.find((v) => v.id === current.entityId)
                : undefined
            }
            entity={
              current.entityType === 'entity'
                ? entities.find((e) => e.id === current.entityId)
                : undefined
            }
            entityVessels={
              current.entityType === 'entity'
                ? assureds
                    .filter((a) => a.entityId === current.entityId)
                    .map((a) => ({
                      vesselName:
                        vessels.find((v) => v.id === a.vesselId)?.name || 'Inactive vessel',
                      role: a.role
                    }))
                : []
            }
            vesselAssureds={
              current.entityType === 'vessel'
                ? assureds.filter((a) => a.vesselId === current.entityId)
                : []
            }
            canReview={canReview}
            deciding={deciding}
            position={{ index: results.indexOf(current), total: results.length }}
            onDecide={(d) => void decide(d)}
            onClose={onClose}
          />
        </>
      )}
    </Modal>
  )
}
