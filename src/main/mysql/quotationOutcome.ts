import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { QuotationCandidates, QuotationOutcomeInfo } from '../../shared/types'
import { quotationSent } from './quotationSent'

// What became of a quotation. Accepted is never stored: it is read from the policies made from it
// (converted) or linked to it (`vessel_dynamic_policies.accepted_quotation_id`), so deleting the
// policy takes it back. Lost is stored on the quotation. Both count for all its revisions.

/** Vessels with a policy, per quotation (all its revisions): joined on q.revision_group_id */
export const ACCEPTED_VESSELS_JOIN = `
  LEFT JOIN (
    SELECT a.grp, COUNT(DISTINCT a.vessel) AS n FROM (
      SELECT aq.revision_group_id AS grp, CAST(ap.vessel_id AS BINARY) AS vessel
        FROM vessel_dynamic_policies ap JOIN quotations aq ON aq.id = ap.accepted_quotation_id
      UNION ALL
      SELECT cq.revision_group_id, CAST(cd.vessel_id AS BINARY)
        FROM policy_documents cd JOIN quotations cq ON cq.id = cd.quotation_id
    ) a GROUP BY a.grp
  ) acc ON acc.grp = q.revision_group_id`

/**
 * accepted: every vessel has its policy, or some have and the rest is lost. waiting: it went out.
 * NULL = a draft. `vessels` = the SQL of the quotation's number of vessels.
 */
export const outcomeSql = (vessels: string): string => `CASE
    WHEN q.status = 'converted' THEN 'accepted'
    WHEN COALESCE(acc.n, 0) > 0 AND (acc.n >= ${vessels} OR q.lost_at IS NOT NULL) THEN 'accepted'
    WHEN q.lost_at IS NOT NULL THEN 'lost'
    WHEN q.status IN ('approved', 'exported', 'sent') THEN 'waiting'
    ELSE NULL END`

/** A quotation's vessel is this vessel: linked, or typed with its IMO, or its name when one of
 *  the two has no IMO */
export const sameVessel = (qv: string, v: string): string => `(${qv}.vessel_id = ${v}.id
    OR (${qv}.vessel_id IS NULL AND (
         (TRIM(COALESCE(${qv}.imo_number, '')) <> ''
           AND TRIM(${qv}.imo_number) = TRIM(COALESCE(${v}.imo_number, '')))
         OR ((TRIM(COALESCE(${qv}.imo_number, '')) = '' OR TRIM(COALESCE(${v}.imo_number, '')) = '')
             AND TRIM(COALESCE(${qv}.name, '')) <> ''
             AND UPPER(TRIM(${qv}.name)) = UPPER(TRIM(${v}.name))))))`

const VESSELS_OF_Q = '(SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id)'

/**
 * Joins and WHERE of a quotation (q, its type qt) still without an answer, newest revision only.
 * One whose vessels all have a policy of the cover starting around its date was answered before
 * the app kept the link: left out.
 */
export const UNANSWERED_SQL = `
       ${ACCEPTED_VESSELS_JOIN}
      WHERE q.deleted_at IS NULL
        AND ${outcomeSql(VESSELS_OF_Q)} = 'waiting'
        AND NOT EXISTS (SELECT 1 FROM quotations z
                         WHERE z.revision_group_id = q.revision_group_id AND z.deleted_at IS NULL
                           AND z.revision_number > q.revision_number)
        -- One of its vessels is still without a policy
        AND (${VESSELS_OF_Q} = 0 OR EXISTS (
          SELECT 1 FROM quotation_vessels qv
           WHERE qv.quotation_id = q.id AND NOT EXISTS (
             SELECT 1 FROM (
               SELECT rv.id, rv.name, rv.imo_number, rt.code, rs.value_date AS start
                 FROM vessel_policy_values rs
                 JOIN policy_type_characteristics rc ON rc.id = rs.characteristic_id
                  AND rc.field_type = 'date'
                  AND (LOWER(rc.name) LIKE '%inception%' OR LOWER(rc.name) LIKE '%start%')
                 JOIN vessel_dynamic_policies rp ON rp.id = rs.policy_id
                 JOIN policy_types rt ON rt.id = rp.policy_type_id
                 JOIN vessels rv ON rv.id = rp.vessel_id
                WHERE rs.value_date >= CURDATE() - INTERVAL 195 DAY) v
              WHERE v.code = qt.code AND ${sameVessel('qv', 'v')}
                AND v.start BETWEEN q.quotation_date - INTERVAL 15 DAY
                                AND q.quotation_date + INTERVAL 90 DAY)))`

/** A policy starts around its quotation's date: a little before it, up to three months after */
const DAYS_BEFORE = 15
const DAYS_AFTER = 90

interface PolicyOf {
  vesselId: string
  policyTypeId: string
  /** yyyy-mm-dd */
  start: string | null
  /** The policy record, when it exists */
  policyId?: string | null
}

/** The quotations a policy may come from, one per quotation (its newest revision that went out) */
export async function quotationCandidates(pool: Pool, of: PolicyOf): Promise<QuotationCandidates> {
  const none: QuotationCandidates = { linked: null, list: [] }
  let linked: string | null = null
  if (of.policyId) {
    const [own] = await pool.query<RowDataPacket[]>(
      `SELECT accepted_quotation_id AS q, policy_document_id AS doc
         FROM vessel_dynamic_policies WHERE id = ?`,
      [of.policyId]
    )
    // A policy made in the app has its quotation already
    if (!own[0] || own[0].doc) return none
    linked = own[0].q || null
  }
  const start = /^\d{4}-\d\d-\d\d/.test(of.start || '') ? String(of.start).slice(0, 10) : null
  if (!start && !linked) return none

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT q.id, q.reference_number AS reference, q.revision_group_id AS grp,
            DATE_FORMAT(COALESCE(q.quotation_date, q.created_at), '%Y-%m-%d') AS date,
            q.premium_amount AS premium, q.premium_currency AS currency,
            q.lost_at IS NOT NULL AS lost,
            (SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id) AS vessels
       FROM quotations q
       JOIN policy_types qt ON qt.id = q.quotation_type_id
       JOIN policy_types pt ON pt.id = ? AND pt.code = qt.code
       JOIN vessels v ON v.id = ?
      WHERE q.deleted_at IS NULL
        AND (q.id = ? OR (q.status IN ('approved', 'exported', 'sent')
             AND DATE(COALESCE(q.quotation_date, q.created_at))
                 BETWEEN ? - INTERVAL ${DAYS_AFTER} DAY AND ? + INTERVAL ${DAYS_BEFORE} DAY))
        AND EXISTS (
          SELECT 1 FROM quotation_vessels qv
           WHERE qv.quotation_id = q.id
             AND ${sameVessel('qv', 'v')})
        -- Not one this vessel already has a policy of
        AND (q.id = ? OR NOT EXISTS (
          SELECT 1 FROM vessel_dynamic_policies ap JOIN quotations aq ON aq.id = ap.accepted_quotation_id
           WHERE aq.revision_group_id = q.revision_group_id AND ap.vessel_id = v.id AND ap.id <> ?))
        AND NOT EXISTS (
          SELECT 1 FROM policy_documents cd JOIN quotations cq ON cq.id = cd.quotation_id
           WHERE cq.revision_group_id = q.revision_group_id AND cd.vessel_id = v.id)
      ORDER BY q.revision_number DESC, q.created_at DESC`,
    [of.policyTypeId, of.vesselId, linked, start, start, linked, of.policyId || '']
  )
  // The linked revision stands for its quotation, else the newest one that went out
  const groups = new Map<string, RowDataPacket>()
  for (const r of rows) if (!groups.has(r.grp) || r.id === linked) groups.set(r.grp, r)
  return {
    linked: rows.some((r) => r.id === linked) ? linked : null,
    list: [...groups.values()]
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .map((r) => ({
        id: r.id,
        reference: r.reference || 'No reference',
        date: r.date,
        premium: r.premium == null ? null : Number(r.premium),
        currency: r.currency || 'USD',
        vessels: Number(r.vessels),
        lost: Boolean(r.lost)
      }))
  }
}

/** Links a policy record to the quotation it accepts, or takes the link away (null) */
export async function setAcceptedQuotation(
  pool: Pool,
  policyId: string,
  quotationId: string | null
): Promise<{ reference: string | null; vesselName: string }> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT v.name, p.policy_document_id AS doc FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id WHERE p.id = ?`,
    [policyId]
  )
  if (!rows[0]) throw new Error('The policy was not found on the vessel')
  if (rows[0].doc && quotationId) throw new Error('This policy was made from its quotation already')
  let reference: string | null = null
  if (quotationId) {
    const [q] = await pool.query<RowDataPacket[]>(
      'SELECT reference_number AS ref FROM quotations WHERE id = ? AND deleted_at IS NULL',
      [quotationId]
    )
    if (!q[0]) throw new Error('The quotation was not found')
    reference = q[0].ref || ''
  }
  await pool.execute('UPDATE vessel_dynamic_policies SET accepted_quotation_id = ? WHERE id = ?', [
    quotationId,
    policyId
  ])
  return { reference, vesselName: rows[0].name }
}

/** Marks a quotation as lost with a note, or takes it back (null). Its status does not change */
export async function setQuotationLost(
  pool: Pool,
  quotationId: string,
  userId: string,
  notes: string | null
): Promise<string> {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT reference_number AS ref, status FROM quotations WHERE id = ? AND deleted_at IS NULL',
    [quotationId]
  )
  if (!rows[0]) throw new Error('The quotation was not found')
  if (notes !== null && rows[0].status === 'converted')
    throw new Error('This quotation has its policies: it cannot be lost')
  await pool.execute(
    notes === null
      ? `UPDATE quotations SET lost_at = NULL, lost_by = NULL, lost_notes = NULL,
                updated_at = updated_at WHERE id = ?`
      : `UPDATE quotations SET lost_at = NOW(), lost_by = ?, lost_notes = ?,
                updated_at = updated_at WHERE id = ?`,
    notes === null ? [quotationId] : [userId, notes.trim().slice(0, 5000) || null, quotationId]
  )
  return rows[0].ref || ''
}

export async function getQuotationOutcome(
  pool: Pool,
  quotationId: string
): Promise<QuotationOutcomeInfo | null> {
  const vessels = '(SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id)'
  const [[rows], [policies], [converted], sent] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT ${outcomeSql(vessels)} AS outcome, COALESCE(acc.n, 0) AS accepted,
              ${vessels} AS vessels, q.lost_at AS lostAt, q.lost_notes AS lostNotes,
              COALESCE(NULLIF(u.full_name, ''), u.username) AS lostBy
         FROM quotations q ${ACCEPTED_VESSELS_JOIN}
         LEFT JOIN users u ON u.id = q.lost_by
        WHERE q.id = ?`,
      [quotationId]
    ),
    pool.query<RowDataPacket[]>(
      `SELECT p.id, p.policy_number AS number, p.vessel_id AS vesselId, v.name AS vesselName
         FROM vessel_dynamic_policies p
         JOIN quotations aq ON aq.id = p.accepted_quotation_id
         JOIN quotations q ON q.revision_group_id = aq.revision_group_id
         JOIN vessels v ON v.id = p.vessel_id
        WHERE q.id = ? ORDER BY v.name`,
      [quotationId]
    ),
    pool.query<RowDataPacket[]>(
      `SELECT d.id, d.policy_number AS number, d.status, v.name AS vesselName
         FROM policy_documents d
         JOIN quotations dq ON dq.id = d.quotation_id
         JOIN quotations q ON q.revision_group_id = dq.revision_group_id
         JOIN vessels v ON v.id = d.vessel_id
        WHERE q.id = ? AND d.status <> 'superseded' ORDER BY v.name, d.policy_number`,
      [quotationId]
    ),
    quotationSent(pool, [quotationId])
  ])
  const r = rows[0]
  if (!r) return null
  return {
    outcome: r.outcome,
    accepted: Number(r.accepted),
    vessels: Number(r.vessels),
    lostAt: r.lostAt,
    lostBy: r.lostBy,
    lostNotes: r.lostNotes,
    renewal: !!sent.get(quotationId)?.renewal,
    sentOn: sent.get(quotationId)?.markedOn || null,
    policies: policies.map((p) => ({
      id: p.id,
      number: p.number,
      vesselId: p.vesselId,
      vesselName: p.vesselName
    })),
    converted: converted.map((p) => ({
      id: p.id,
      number: p.number,
      status: p.status,
      vesselName: p.vesselName
    }))
  }
}
