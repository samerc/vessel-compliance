import type { Pool, RowDataPacket } from 'mysql2/promise'

// When a quotation went to the client. Nobody marks it on the quotation: the office marks the
// renewal (status "Quotation sent" and the Quot. Sent date on the Renewals page). That mark sits
// on the ending policy, not on a revision, and the date is also filled by the first export: it
// counts for a revision only from the day this one was approved.

/** The policy a quotation renews: the linked one, else the vessel's policy of the same cover
 *  ending around the quotation's date. Joins q, qv (its vessels) and vdp */
export const renewedPolicySql = (q: string, qv: string, vdp: string): string => `
  ${vdp}.vessel_id = ${qv}.vessel_id AND ${vdp}.policy_type_id = ${q}.quotation_type_id
  AND COALESCE(${vdp}.status, '') <> 'cancelled'
  AND (${qv}.renews_vdp_id = ${vdp}.id OR (${qv}.renews_vdp_id IS NULL AND EXISTS (
    SELECT 1 FROM vessel_policy_values rv
      JOIN policy_type_characteristics rc ON rc.id = rv.characteristic_id
     WHERE rv.policy_id = ${vdp}.id AND rc.field_type = 'date' AND LOWER(rc.name) LIKE '%end%'
       AND rv.value_date BETWEEN COALESCE(${q}.quotation_date, CURDATE()) - INTERVAL 1 MONTH
                             AND COALESCE(${q}.quotation_date, CURDATE()) + INTERVAL 6 MONTH)))`

/** The last approval of a quotation */
const approvedSql = (q: string): string => `
  (SELECT MAX(al.created_at) FROM quotation_workflow_log al
     JOIN quotation_workflow_steps st ON st.id = al.to_step_id
    WHERE al.quotation_id = ${q}.id AND LOWER(st.name) = 'approved')`

export interface QuotationSent {
  /** It has a policy to renew, so the Renewals page can say if it was sent */
  renewal: boolean
  /** yyyy-mm-dd: marked as sent by the office on the Renewals page */
  markedOn: string | null
  /** yyyy-mm-dd: when it went out, as far as known (marked, first export, approval, its date) */
  outOn: string | null
  /** The office marked the renewal of every vessel as "Policy sent": the client has answered */
  policySent: boolean
  /** yyyy-mm-dd: the last day it is open, once exported and until the policy is sent */
  validUntil: string | null
}

export async function quotationSent(
  pool: Pool,
  ids: string[]
): Promise<Map<string, QuotationSent>> {
  const out = new Map<string, QuotationSent>()
  if (!ids.length) return out
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT x.id, COUNT(vdp.id) AS renewals,
            COUNT(DISTINCT qv.id) > 0 AND COUNT(DISTINCT qv.id) =
              COUNT(DISTINCT IF(rst.name LIKE 'policy sent%', qv.id, NULL)) AS policySent,
            DATE_FORMAT(MAX(IF(rst.name LIKE '%sent%' AND vdp.quotation_sent_date >= x.since,
                               vdp.quotation_sent_date, NULL)), '%Y-%m-%d') AS markedOn,
            DATE_FORMAT(COALESCE(
              MAX(IF(vdp.quotation_sent_date >= x.since, vdp.quotation_sent_date, NULL)),
              x.since), '%Y-%m-%d') AS outOn,
            IF(x.status IN ('exported', 'sent') AND x.validity_days > 0, DATE_FORMAT(COALESCE(
              MAX(IF(vdp.quotation_sent_date >= x.since, vdp.quotation_sent_date, NULL)),
              x.since) + INTERVAL x.validity_days DAY, '%Y-%m-%d'), NULL) AS validUntil
       FROM (SELECT q.*, DATE(COALESCE(${approvedSql('q')}, q.quotation_date, q.created_at)) AS since
               FROM quotations q WHERE q.id IN (?)) x
       LEFT JOIN quotation_vessels qv ON qv.quotation_id = x.id
       LEFT JOIN vessel_dynamic_policies vdp ON ${renewedPolicySql('x', 'qv', 'vdp')}
       LEFT JOIN renewal_status_types rst ON rst.id = vdp.renewal_status_id
      GROUP BY x.id, x.status, x.validity_days, x.since`,
    [ids]
  )
  for (const r of rows)
    out.set(r.id, {
      renewal: Number(r.renewals) > 0,
      markedOn: r.markedOn,
      outOn: r.outOn,
      policySent: Boolean(Number(r.policySent)),
      validUntil: Number(r.policySent) ? null : r.validUntil
    })
  return out
}

/** The first export fills the empty Quot. Sent date of the policies the quotation renews */
export async function markRenewalQuotationSent(pool: Pool, quotationId: string): Promise<void> {
  await pool.query(
    `UPDATE vessel_dynamic_policies vdp
       JOIN quotations q ON q.id = ?
       JOIN quotation_vessels qv ON qv.quotation_id = q.id
        SET vdp.quotation_sent_date = CURDATE()
      WHERE vdp.quotation_sent_date IS NULL AND ${renewedPolicySql('q', 'qv', 'vdp')}`,
    [quotationId]
  )
}

/** An exported quotation opened again was not sent: the date its export filled goes, unless the
 *  office marked the renewal as sent. The next export fills it again */
export async function clearUnsentDate(pool: Pool, quotationId: string): Promise<void> {
  await pool.query(
    `UPDATE vessel_dynamic_policies vdp
       JOIN quotations q ON q.id = ?
       JOIN quotation_vessels qv ON qv.quotation_id = q.id
       LEFT JOIN renewal_status_types rst ON rst.id = vdp.renewal_status_id
        SET vdp.quotation_sent_date = NULL
      WHERE ${renewedPolicySql('q', 'qv', 'vdp')}
        AND COALESCE(rst.name, '') NOT LIKE '%sent%'
        AND vdp.quotation_sent_date >= DATE(${approvedSql('q')})`,
    [quotationId]
  )
}

/** Days before its end a quotation counts as ending, and after it as just ended */
const ENDING = 3
const ENDED = 14

/** Quotations waiting for an answer whose validity ends soon or ended lately. `waiting` = the SQL
 *  condition of a quotation (q) still without an answer */
export async function validityEnding(pool: Pool, waiting: string): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT q.id FROM quotations q
       JOIN policy_types qt ON qt.id = q.quotation_type_id
       ${waiting}
        AND q.quotation_date >= CURDATE() - INTERVAL 180 DAY`
  )
  const day = (n: number): string => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const [from, to] = [day(-ENDED), day(ENDING)]
  const sent = await quotationSent(
    pool,
    rows.map((r) => r.id)
  )
  return [...sent].flatMap(([id, s]) =>
    s.validUntil && s.validUntil >= from && s.validUntil <= to ? [id] : []
  )
}
