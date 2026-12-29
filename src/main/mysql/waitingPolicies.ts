import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'
import type { HomeTodoItem, PolicyWaiting } from '../../shared/types'

// A policy left active after the vessel was sold (scrapped, lost) because its own broker or
// client has not cancelled it yet: `waiting_since` = the day of the sale, `waiting_reason` = why.
// Both stay on it once cancelled: its endorsement names the vessel as it was before that day.

type Db = Pool | PoolConnection

/** One already waiting keeps its first date */
export async function markWaiting(db: Db, ids: string[], w: PolicyWaiting): Promise<void> {
  if (ids.length)
    await db.query(
      `UPDATE vessel_dynamic_policies SET waiting_since = ?, waiting_reason = ?
        WHERE id IN (?) AND status = 'active' AND waiting_since IS NULL`,
      [w.since, w.reason.slice(0, 255) || null, ids]
    )
}

/** Not waiting any more: it stays in force. `note` goes in its notes */
export async function clearWaiting(db: Db, ids: string[], note?: string): Promise<void> {
  if (ids.length)
    await db.query(
      `UPDATE vessel_dynamic_policies SET waiting_since = NULL, waiting_reason = NULL,
              notes = NULLIF(CONCAT_WS('\n', NULLIF(notes, ''), ?), '')
        WHERE id IN (?) AND status = 'active'`,
      [note || null, ids]
    )
}

export async function takeNoteOut(db: Db, ids: string[], note: string): Promise<void> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT id, notes FROM vessel_dynamic_policies WHERE id IN (?)',
    [ids]
  )
  for (const r of rows) {
    const notes: string = r.notes || ''
    if (notes !== note && !notes.endsWith(`\n${note}`)) continue
    await db.query('UPDATE vessel_dynamic_policies SET notes = ? WHERE id = ?', [
      notes.slice(0, -note.length - 1) || null,
      r.id
    ])
  }
}

export async function labelsOf(
  db: Db,
  ids: string[]
): Promise<{ id: string; vesselId: string; label: string }[]> {
  if (!ids.length) return []
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, TRIM(CONCAT_WS(' ', t.name, p.policy_number)) AS label
       FROM vessel_dynamic_policies p LEFT JOIN policy_types t ON t.id = p.policy_type_id
      WHERE p.id IN (?)`,
    [ids]
  )
  return rows as { id: string; vesselId: string; label: string }[]
}

/** The last policy of a vessel sold to nobody we insure was cancelled: the vessel is inactive,
 *  and active again when that is undone */
export async function followWaiting(db: Db, recordId: string, cancelled: boolean): Promise<void> {
  if (!cancelled) {
    await db.query(
      `UPDATE vessels v JOIN vessel_dynamic_policies p ON p.vessel_id = v.id
          SET v.is_active = 1 WHERE p.id = ? AND p.status = 'active' AND p.waiting_since IS NOT NULL`,
      [recordId]
    )
    return
  }
  await db.query(
    `UPDATE vessels v JOIN vessel_dynamic_policies p ON p.vessel_id = v.id
        SET v.is_active = 0
      WHERE p.id = ? AND p.waiting_since IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM vessel_assureds a WHERE a.vessel_id = v.id)
        AND v.id NOT IN (SELECT * FROM (SELECT o.vessel_id FROM vessel_dynamic_policies o
                                         WHERE o.status = 'active') act)`,
    [recordId]
  )
}

export async function waitingTodo(pool: Pool): Promise<HomeTodoItem[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, v.name AS vesselName, t.name AS typeName,
            p.policy_number AS number, DATE_FORMAT(p.waiting_since, '%Y-%m-%d') AS since,
            p.waiting_reason AS reason, COALESCE(c.name, b.name) AS client
       FROM vessel_dynamic_policies p JOIN vessels v ON v.id = p.vessel_id
       LEFT JOIN policy_types t ON t.id = p.policy_type_id
       LEFT JOIN entities c ON c.id = p.customer_entity_id
       LEFT JOIN entities b ON b.id = p.broker_entity_id
      WHERE p.status = 'active' AND p.waiting_since IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM vessel_policy_values x
            JOIN policy_type_characteristics k ON k.id = x.characteristic_id
           WHERE x.policy_id = p.id AND k.name = 'End Date' AND x.value_date < CURDATE())
      ORDER BY p.waiting_since`
  )
  return rows.map((r) => ({
    key: `waiting:${r.id}`,
    kind: 'policy',
    title: `${r.typeName || 'Policy'} ${r.number || ''}`.trim() + ' is still active',
    vesselId: r.vesselId,
    vesselName: r.vesselName,
    date: r.since,
    sent: true,
    note: `${r.reason || 'Cancelled elsewhere'}. Waiting for ${r.client || 'its broker or client'}`
  }))
}
