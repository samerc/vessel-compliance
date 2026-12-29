import { randomUUID } from 'crypto'
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { HomeTodoItem, ReinsurerNotice } from '../../shared/types'
import { followWaiting } from './waitingPolicies'

// What the reinsurer of a war policy still has to be told (user 2026-12-29): it was cancelled, or
// an endorsement changed it. Written when it happens, never for what is older, and for every war
// policy: most declarations were sent by hand and are not in the app.

type Db = Pool | PoolConnection

const WAR_RECORD = `SELECT p.vessel_id AS vesselId, p.status, p.policy_number AS number,
    DATE_FORMAT(p.cancelled_on, '%Y-%m-%d') AS cancelledOn, p.cancel_reason AS reason
  FROM vessel_dynamic_policies p JOIN policy_types t ON t.id = p.policy_type_id AND t.code = 'W'
 WHERE p.id = ?`

/** After a status change: the cards of a policy typed in Word, and the notice, follow it */
export async function syncCancellation(db: Db, recordId: string): Promise<void> {
  const [[p]] = await db.query<RowDataPacket[]>(
    'SELECT status FROM vessel_dynamic_policies WHERE id = ?',
    [recordId]
  )
  if (!p) return
  const off = p.status === 'cancelled'
  await followWaiting(db, recordId, off)
  await db.query(
    'UPDATE policy_blue_cards SET status = ? WHERE vessel_policy_id = ? AND policy_doc_id IS NULL AND status = ?',
    off ? ['cancelled', recordId, 'active'] : ['active', recordId, 'cancelled']
  )
  if (!off) {
    await db.query(
      'UPDATE vessel_dynamic_policies SET cancelled_on = NULL, cancel_reason = NULL WHERE id = ?',
      [recordId]
    )
    await db.query(
      "DELETE FROM reinsurer_notices WHERE vessel_policy_id = ? AND kind = 'cancelled'",
      [recordId]
    )
    return
  }
  const [[war]] = await db.query<RowDataPacket[]>(WAR_RECORD, [recordId])
  if (!war) return
  await db.query(
    "DELETE FROM reinsurer_notices WHERE vessel_policy_id = ? AND kind = 'reinstated'",
    [recordId]
  )
  await db.query(
    `INSERT IGNORE INTO reinsurer_notices (id, vessel_id, vessel_policy_id, kind, ref, what, effective_on)
     VALUES (?, ?, ?, 'cancelled', '', ?, ?)`,
    [randomUUID(), war.vesselId, recordId, war.reason || '', war.cancelledOn]
  )
}

/** An endorsement was issued. `again` = its Word file was made again: the reinsurer hears it anew
 *  when it says something else */
export async function noticeEndorsement(
  db: Db,
  recordId: string,
  e: { number: number; subject: string; date: string },
  again = false
): Promise<void> {
  const [[war]] = await db.query<RowDataPacket[]>(WAR_RECORD, [recordId])
  // A cancellation, and what puts the policy back, have their own notice
  if (!war || !(e.number > 0) || /cancel|reinstat/i.test(e.subject)) return
  const day = /^\d{4}-\d\d-\d\d$/.test(e.date) ? e.date : null
  const row = [randomUUID(), war.vesselId, recordId, String(e.number), e.subject, day]
  await db.query(
    `INSERT ${again ? '' : 'IGNORE '}INTO reinsurer_notices
       (id, vessel_id, vessel_policy_id, kind, ref, what, effective_on)
     VALUES (?, ?, ?, 'endorsement', ?, ?, ?)
     ${
       again
         ? `ON DUPLICATE KEY UPDATE
              told_on = IF(what <=> VALUES(what) AND effective_on <=> VALUES(effective_on), told_on, NULL),
              what = VALUES(what), effective_on = VALUES(effective_on)`
         : ''
     }`,
    row
  )
}

/** Deleted, or being changed: nothing to tell until it is issued again */
export async function dropEndorsementNotice(
  db: Db,
  recordId: string | null | undefined,
  number: number
): Promise<void> {
  if (recordId)
    await db.query(
      `DELETE FROM reinsurer_notices
        WHERE vessel_policy_id = ? AND kind = 'endorsement' AND ref = ? AND told_on IS NULL`,
      [recordId, String(number)]
    )
}

const OPEN = `SELECT n.id, n.vessel_id AS vesselId, v.name AS vesselName, n.vessel_policy_id AS policyId,
    p.policy_number AS policyNumber, p.policy_document_id AS policyDocumentId, n.kind, n.ref, n.what,
    DATE_FORMAT(n.effective_on, '%Y-%m-%d') AS effectiveOn,
    DATE_FORMAT(n.created_at, '%Y-%m-%d') AS createdOn
  FROM reinsurer_notices n JOIN vessels v ON v.id = n.vessel_id
  JOIN vessel_dynamic_policies p ON p.id = n.vessel_policy_id
 WHERE n.told_on IS NULL`

export async function openNotices(db: Db, vesselId?: string): Promise<ReinsurerNotice[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `${OPEN}${vesselId ? ' AND n.vessel_id = ?' : ''} ORDER BY n.created_at`,
    vesselId ? [vesselId] : []
  )
  return rows as ReinsurerNotice[]
}

/** null = not told after all (Undo) */
export async function setNoticeTold(
  db: Db,
  id: string,
  on: string | null,
  username: string
): Promise<{ vesselId: string; policyNumber: string; kind: string; ref: string }> {
  const [res] = await db.query<ResultSetHeader>(
    'UPDATE reinsurer_notices SET told_on = ?, told_by = ? WHERE id = ?',
    [on, on && username, id]
  )
  if (!res.affectedRows) throw new Error('This is no longer to be told: the policy was changed')
  const [[r]] = await db.query<RowDataPacket[]>(
    `SELECT n.vessel_id AS vesselId, p.policy_number AS policyNumber, n.kind, n.ref
       FROM reinsurer_notices n LEFT JOIN vessel_dynamic_policies p ON p.id = n.vessel_policy_id
      WHERE n.id = ?`,
    [id]
  )
  return r as { vesselId: string; policyNumber: string; kind: string; ref: string }
}

export async function noticesTodo(pool: Pool): Promise<HomeTodoItem[]> {
  return (await openNotices(pool)).map((n) => ({
    key: `reinsurer:${n.id}`,
    kind: 'policy',
    title: 'Tell the reinsurer',
    vesselId: n.vesselId,
    vesselName: n.vesselName,
    date: n.createdOn,
    note: `War policy ${n.policyNumber || ''} ${n.kind === 'cancelled' ? 'cancelled' : n.kind === 'reinstated' ? 'is in force again' : `endorsement No. ${n.ref}${n.what ? ` ${n.what}` : ''}`}`
  }))
}
