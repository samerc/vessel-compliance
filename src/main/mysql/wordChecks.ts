import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { HomeTodoItem } from '../../shared/types'
import {
  checkStateOf,
  checkStateText,
  CHECKS_SINCE,
  type WordCheckState,
  type WordPaper,
  type WordPolicyCheck
} from '../../shared/wordPolicy'

// Policies written in Word that nobody checked before signing, or that changed since. Only told:
// nothing waits for a check.

/** The numbers nobody is asked to check any more: signed and filed, ended, or made in the app */
export async function finishedNumbers(pool: Pool, vesselId: string): Promise<Set<string>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT policy_number AS number FROM vessel_dynamic_policies
      WHERE vessel_id = ? AND policy_number IS NOT NULL
        AND (signed_folder IS NOT NULL OR policy_document_id IS NOT NULL OR status <> 'active')`,
    [vesselId]
  )
  return new Set(rows.map((r) => String(r.number).trim()))
}

export interface Unchecked {
  id: string
  vesselId: string
  vesselName: string
  type: string
  number: string
  /** yyyy-mm-dd */
  start: string
  /** It starts after today: it may still be printed */
  ahead: boolean
  check: WordCheckState
}

/** The unsigned Word policies added since the checks are asked for, unless checked and right */
export async function uncheckedTodo(
  pool: Pool,
  checksOf: (vesselId: string) => Promise<WordPolicyCheck[]>,
  papersOf: (vesselId: string) => Promise<WordPaper[]>
): Promise<Unchecked[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, v.name AS vesselName, pt.name AS type, pt.code,
            TRIM(COALESCE(p.policy_number, '')) AS number,
            DATE_FORMAT(s.value_date, '%Y-%m-%d') AS start, s.value_date > CURDATE() AS ahead
       FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id AND v.is_active = TRUE
       JOIN policy_types pt ON pt.id = p.policy_type_id
       LEFT JOIN vessel_policy_values s ON s.id = (
         SELECT x.id FROM vessel_policy_values x
           JOIN policy_type_characteristics c ON c.id = x.characteristic_id
          WHERE x.policy_id = p.id AND c.field_type = 'date'
            AND (LOWER(c.name) LIKE '%inception%' OR LOWER(c.name) LIKE '%start%')
          ORDER BY x.value_date LIMIT 1)
      WHERE p.created_at >= ? AND p.status = 'active'
        AND p.policy_document_id IS NULL AND p.signed_folder IS NULL`,
    [CHECKS_SINCE]
  )
  const vessels = [...new Set(rows.map((r) => r.vesselId as string))]
  const known = new Map(
    await Promise.all(
      vessels.map(async (id) => {
        const checks = await checksOf(id)
        // Without a check there is nothing its files could have changed since
        return [id, { checks, papers: checks.length > 0 ? await papersOf(id) : [] }] as const
      })
    )
  )
  return rows.flatMap((r) => {
    const { checks, papers } = known.get(r.vesselId)!
    // No number of its own yet: the last one of its type that was checked
    const number = r.number || checks.find((c) => c.policyNumber[0] === r.code)?.policyNumber || ''
    const check = checkStateOf(
      number,
      papers.filter((p) => p.number === number),
      checks
    )
    if (check.state === 'ok') return []
    return [
      {
        id: r.id,
        vesselId: r.vesselId,
        vesselName: r.vesselName,
        type: r.type,
        number: r.number,
        start: r.start || '',
        ahead: !!r.ahead,
        check
      }
    ]
  })
}

/**
 * One line per policy: before its start "check it", once its signed files are asked for only a
 * word on that line.
 */
export function withChecks(unsigned: HomeTodoItem[], unchecked: Unchecked[]): HomeTodoItem[] {
  const by = new Map(unchecked.map((u) => [`policy:${u.id}`, u]))
  const asked = new Set(unsigned.map((i) => i.key))
  return [
    ...unsigned.map((i) => {
      const u = by.get(i.key)
      return u ? { ...i, note: [i.note, checkStateText(u.check)].filter(Boolean).join(', ') } : i
    }),
    ...unchecked
      .filter((u) => u.ahead && !asked.has(`policy:${u.id}`))
      .map((u): HomeTodoItem => ({
        key: `check:${u.id}`,
        kind: 'policy',
        title:
          u.check.state === 'open'
            ? `Correct the ${u.type} policy before it is signed`
            : `Check the ${u.type} policy ${u.check.state === 'changed' ? 'again ' : ''}before it is signed`,
        vesselId: u.vesselId,
        vesselName: u.vesselName,
        date: u.start,
        note: [
          u.number || 'No number yet',
          u.check.state === 'never' ? '' : checkStateText(u.check)
        ]
          .filter(Boolean)
          .join(', ')
      }))
  ]
}
