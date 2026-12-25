import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { HomeTodoItem } from '../../shared/types'
import { ACCEPTED_VESSELS_JOIN, outcomeSql, UNANSWERED_SQL } from './quotationOutcome'
import { quotationSent } from './quotationSent'

// Home's to-do list, read from the records: a line leaves when its record changes. Only what is
// near counts (the older backlog is a number with a link, not lines).

/** Signed files are kept by the app since this day; older policies are not asked for */
const SIGNED_SINCE = '2026-12-23'

const isEnd = (c: string): string => `${c}.field_type = 'date' AND LOWER(${c}.name) LIKE '%end%'`
const isStart = (c: string): string =>
  `${c}.field_type = 'date' AND (LOWER(${c}.name) LIKE '%inception%' OR LOWER(${c}.name) LIKE '%start%')`

/** One date of a policy record */
const dateOf = (policy: string, is: (c: string) => string): string =>
  `(SELECT MIN(xv.value_date) FROM vessel_policy_values xv
      JOIN policy_type_characteristics xc ON xc.id = xv.characteristic_id
     WHERE xv.policy_id = ${policy}.id AND ${is('xc')})`

const ymd = (expr: string): string => `DATE_FORMAT(${expr}, '%Y-%m-%d')`

const andList = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const FIRST_VESSEL = `(SELECT COALESCE(v1.name, qv1.name) FROM quotation_vessels qv1
    LEFT JOIN vessels v1 ON v1.id = qv1.vessel_id
   WHERE qv1.quotation_id = q.id ORDER BY qv1.order_index LIMIT 1)`
/** "MV NAME and 2 more" */
const andMore = (r: RowDataPacket): string =>
  r.vesselName ? `${r.vesselName}${r.vessels > 1 ? ` and ${r.vessels - 1} more` : ''}` : ''

/** Policies ending within 30 days, or ended in the last 30, that nothing has replaced */
export async function renewalsTodo(pool: Pool, userId: string): Promise<HomeTodoItem[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, v.name AS vesselName, pt.name AS type,
            ${ymd('e.value_date')} AS endDate, rst.name AS renewal, q.id AS quotationId,
            q.reference_number AS reference, q.created_by AS createdBy,
            q.revision_group_id AS grp,
            CASE WHEN q.id IS NULL THEN NULL
                 ELSE COALESCE(${outcomeSql('(SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id)')}, 'draft')
            END AS outcome
       FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id AND v.is_active = TRUE
       JOIN policy_types pt ON pt.id = p.policy_type_id
       JOIN vessel_policy_values e ON e.policy_id = p.id
       JOIN policy_type_characteristics ec ON ec.id = e.characteristic_id AND ${isEnd('ec')}
       LEFT JOIN renewal_status_types rst ON rst.id = p.renewal_status_id
       LEFT JOIN quotations q ON q.id = (
         SELECT q2.id FROM quotations q2
           JOIN quotation_vessels qv ON qv.quotation_id = q2.id AND qv.vessel_id = p.vessel_id
           JOIN policy_types qt ON qt.id = q2.quotation_type_id AND qt.code = pt.code
          WHERE q2.deleted_at IS NULL
            AND (qv.renews_vdp_id = p.id
                 OR (q2.quotation_date >= e.value_date - INTERVAL 90 DAY
                     -- Not the quotation this policy came from (a short policy: it is as recent)
                     AND q2.quotation_date > COALESCE(${dateOf('p', isStart)}, '1000-01-01')
                     AND NOT EXISTS (
                       SELECT 1 FROM quotations own
                        WHERE own.revision_group_id = q2.revision_group_id
                          AND own.id IN (p.accepted_quotation_id,
                                         (SELECT od.quotation_id FROM policy_documents od
                                           WHERE od.id = p.policy_document_id)))))
          ORDER BY qv.renews_vdp_id = p.id DESC, q2.quotation_date DESC, q2.created_at DESC
          LIMIT 1)
       ${ACCEPTED_VESSELS_JOIN}
      WHERE p.status = 'active' AND p.expired_by_policy_document_id IS NULL
        AND e.value_date BETWEEN CURDATE() - INTERVAL 30 DAY AND CURDATE() + INTERVAL 30 DAY
        AND COALESCE(LOWER(rst.name), '') NOT LIKE '%policy sent%'
        AND NOT EXISTS (
          SELECT 1 FROM vessel_dynamic_policies n
            JOIN policy_types nt ON nt.id = n.policy_type_id AND nt.code = pt.code
           WHERE n.vessel_id = p.vessel_id AND n.id <> p.id
             AND COALESCE(n.status, '') <> 'cancelled'
             AND ${dateOf('n', isEnd)} > e.value_date)
      ORDER BY e.value_date, v.name, pt.order_index`,
    []
  )
  // One line per vessel, end date and state of the renewal
  type Line = { item: HomeTodoItem; types: string[]; quotes: Set<string> }
  const lines = new Map<string, Line>()
  for (const r of rows) {
    if (r.outcome === 'accepted' || r.outcome === 'lost') continue
    const sent = r.outcome === 'waiting' || /quotation sent/i.test(r.renewal || '')
    const state = sent ? 'sent' : r.outcome === 'draft' ? 'draft' : 'none'
    const key = `renewal:${r.vesselId}:${r.endDate}:${state}`
    const line: Line = lines.get(key) || {
      item: {
        key,
        kind: 'renewal',
        title: '',
        vesselId: r.vesselId,
        vesselName: r.vesselName,
        date: r.endDate,
        note: { sent: 'Quotation sent', draft: 'Quotation in draft', none: 'No quotation yet' }[
          state
        ],
        waiting: state === 'sent',
        policyIds: []
      },
      types: [],
      quotes: new Set()
    }
    if (!line.types.includes(r.type)) line.types.push(r.type)
    if (!line.item.policyIds?.includes(r.id)) line.item.policyIds?.push(r.id)
    if (r.quotationId && state !== 'none' && !line.quotes.has(r.quotationId)) {
      line.quotes.add(r.quotationId)
      line.item.quotations = [
        ...(line.item.quotations || []),
        { id: r.quotationId, reference: r.reference || 'No reference', group: r.grp }
      ]
      line.item.mine = line.item.mine || r.createdBy === userId
    }
    lines.set(key, line)
  }
  return [...lines.values()].map(({ item, types }) => ({
    ...item,
    title: `Renew ${andList(types)}`
  }))
}

/** Quotations the user is asked to approve (at the step Under Review), their own requests aside */
export async function approvalsTodo(pool: Pool, userId: string): Promise<HomeTodoItem[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT q.id, q.reference_number AS reference, q.revision_group_id AS grp, qt.name AS type,
            ${ymd('l.created_at')} AS date, l.comment,
            COALESCE(NULLIF(u.full_name, ''), l.username) AS askedBy,
            (SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id) AS vessels,
            ${FIRST_VESSEL} AS vesselName
       FROM quotations q
       JOIN quotation_workflow_steps s ON s.id = q.workflow_step_id AND LOWER(s.name) = 'under review'
       JOIN quotation_workflow_log l ON l.id = (
         SELECT l2.id FROM quotation_workflow_log l2
          WHERE l2.quotation_id = q.id AND l2.to_step_id = s.id
          ORDER BY l2.created_at DESC LIMIT 1)
       LEFT JOIN policy_types qt ON qt.id = q.quotation_type_id
       LEFT JOIN users u ON u.id = l.user_id
      WHERE q.status = 'draft' AND q.deleted_at IS NULL AND q.lost_at IS NULL
        AND q.is_locked = FALSE AND COALESCE(l.user_id, '') <> ?
      ORDER BY l.created_at`,
    [userId]
  )
  return rows.map((r) => ({
    key: `approval:${r.id}`,
    kind: 'quotation',
    title: `${r.type || ''} quotation to approve`.trim(),
    vesselName: andMore(r),
    date: r.date,
    approval: true,
    note: `${r.reference || 'No reference'}, asked by ${r.askedBy}${r.comment ? `: ${r.comment}` : ''}`,
    quotations: [{ id: r.id, reference: r.reference || 'No reference', group: r.grp }]
  }))
}

/** Quotations that went out 7 to 60 days ago without an answer */
export async function quotationsTodo(pool: Pool, userId: string): Promise<HomeTodoItem[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT q.id, q.reference_number AS reference, q.revision_group_id AS grp,
            q.created_by AS createdBy, qt.name AS type,
            (SELECT COUNT(*) FROM quotation_vessels n WHERE n.quotation_id = q.id) AS vessels,
            ${FIRST_VESSEL} AS vesselName
       FROM quotations q
       JOIN policy_types qt ON qt.id = q.quotation_type_id
       ${UNANSWERED_SQL}
        AND q.quotation_date BETWEEN CURDATE() - INTERVAL 90 DAY AND CURDATE()`
  )
  const [sent, [[days]]] = await Promise.all([
    quotationSent(
      pool,
      rows.map((r) => r.id)
    ),
    pool.query<RowDataPacket[]>(
      `SELECT ${ymd('CURDATE() - INTERVAL 60 DAY')} AS first, ${ymd('CURDATE() - INTERVAL 7 DAY')} AS last`
    )
  ])
  return rows
    .filter((r) => !sent.get(r.id)?.policySent)
    .map((r): HomeTodoItem => ({
      key: `quotation:${r.id}`,
      kind: 'quotation',
      title: `Ask for an answer on the ${r.type} quotation`,
      vesselName: andMore(r),
      date: sent.get(r.id)?.outOn || '',
      sent: true,
      quotations: [{ id: r.id, reference: r.reference || 'No reference', group: r.grp }],
      mine: r.createdBy === userId
    }))
    .filter((i) => i.date >= days.first && i.date <= days.last)
    .sort((a, b) => b.date.localeCompare(a.date))
}

/** Policies added since the app keeps the signed files, a week after their start without one */
export async function unsignedTodo(pool: Pool): Promise<HomeTodoItem[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, v.name AS vesselName, pt.name AS type,
            p.policy_number AS number,
            ${ymd(`GREATEST(COALESCE(${dateOf('p', isStart)}, p.created_at), DATE(p.created_at)) + INTERVAL 7 DAY`)} AS date
       FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id AND v.is_active = TRUE
       JOIN policy_types pt ON pt.id = p.policy_type_id
       LEFT JOIN policy_documents pd ON pd.id = p.policy_document_id
      WHERE p.created_at >= ? AND p.status = 'active'
        AND (CASE WHEN pd.id IS NULL THEN p.signed_folder IS NULL ELSE pd.signed_at IS NULL END)
     HAVING date <= CURDATE() + INTERVAL 7 DAY
      ORDER BY date`,
    [SIGNED_SINCE]
  )
  return rows.map((r) => ({
    key: `policy:${r.id}`,
    kind: 'policy',
    title: `File the signed ${r.type} policy`,
    vesselId: r.vesselId,
    vesselName: r.vesselName,
    date: r.date,
    note: /^POL-DRAFT|PLEASE VERIFY/.test(r.number || '') ? 'No number yet' : r.number || undefined
  }))
}

/** Survey warranties, defects and endorsements due in the last or the next 14 days */
export async function surveysTodo(pool: Pool): Promise<HomeTodoItem[]> {
  const near = (d: string): string =>
    `${d} BETWEEN CURDATE() - INTERVAL 14 DAY AND CURDATE() + INTERVAL 14 DAY`
  const due = 'DATE_ADD(w.inception_date, INTERVAL w.deadline_days DAY)'
  const [[warranties], [defects], [endorsements]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT w.id, w.vessel_id AS vesselId, v.name AS vesselName, w.description,
              ${ymd(due)} AS date
         FROM survey_warranties w JOIN vessels v ON v.id = w.vessel_id AND v.is_active = TRUE
        WHERE w.status = 'pending' AND w.deadline_type = 'days' AND ${near(due)}
          -- "Remind me later" is respected
          AND COALESCE((SELECT r.next_reminder_date FROM survey_warranty_reminders r
                         WHERE r.warranty_id = w.id ORDER BY r.created_at DESC LIMIT 1),
                       CURDATE()) <= CURDATE()`
    ),
    pool.query<RowDataPacket[]>(
      `SELECT s.id, s.vessel_id AS vesselId, v.name AS vesselName, COUNT(*) AS n,
              ${ymd('MIN(d.due_date)')} AS date
         FROM survey_defects d JOIN condition_surveys s ON s.id = d.survey_id
         JOIN vessels v ON v.id = s.vessel_id AND v.is_active = TRUE
        WHERE d.status = 'OPEN' AND ${near('d.due_date')}
        GROUP BY s.id, s.vessel_id, v.name`
    ),
    pool.query<RowDataPacket[]>(
      `SELECT s.id, s.vessel_id AS vesselId, v.name AS vesselName,
              ${ymd('s.endorsement_reminder_date')} AS date
         FROM condition_surveys s JOIN vessels v ON v.id = s.vessel_id AND v.is_active = TRUE
        WHERE s.endorsement_issued = 0 AND s.completed_at IS NULL
          AND s.endorsement_reminder_date BETWEEN CURDATE() - INTERVAL 14 DAY AND CURDATE()`
    )
  ])
  const base = (r: RowDataPacket): Pick<HomeTodoItem, 'vesselId' | 'vesselName' | 'date'> => ({
    vesselId: r.vesselId,
    vesselName: r.vesselName,
    date: r.date
  })
  return [
    ...warranties.map((r): HomeTodoItem => {
      const text = String(r.description || '').trim()
      return {
        key: `warranty:${r.id}`,
        kind: 'survey',
        title: 'Survey warranty due',
        note: text.length > 90 ? `${text.slice(0, 87)}...` : text,
        ...base(r)
      }
    }),
    ...defects.map((r): HomeTodoItem => ({
      key: `defect:${r.id}`,
      kind: 'survey',
      title: `${r.n} survey defect${r.n === 1 ? '' : 's'} to close`,
      ...base(r)
    })),
    ...endorsements.map((r): HomeTodoItem => ({
      key: `endorsement:${r.id}`,
      kind: 'survey',
      title: 'Issue the survey endorsement',
      ...base(r)
    }))
  ]
}

/** Draft quotations, all and the user's own */
export async function draftCounts(
  pool: Pool,
  userId: string
): Promise<{ all: number; mine: number }> {
  const [[r]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(created_by = ?), 0) AS mine FROM quotations
      WHERE status = 'draft' AND deleted_at IS NULL AND lost_at IS NULL`,
    [userId]
  )
  return { all: Number(r.n), mine: Number(r.mine) }
}

/** Survey warranties past their deadline, the old ones included */
export async function lateWarranties(pool: Pool): Promise<number> {
  const [[r]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM survey_warranties w
       JOIN vessels v ON v.id = w.vessel_id AND v.is_active = TRUE
      WHERE w.status = 'pending' AND w.deadline_type = 'days'
        AND DATE_ADD(w.inception_date, INTERVAL w.deadline_days DAY) < CURDATE()`
  )
  return Number(r.n)
}

/** Vessels whose policy started in the last 30 days, with the date: their documents are due */
export async function startedVessels(pool: Pool): Promise<{ vesselId: string; start: string }[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.vessel_id AS vesselId, ${ymd('MIN(s.value_date)')} AS start
       FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id AND v.is_active = TRUE
       JOIN vessel_policy_values s ON s.policy_id = p.id
       JOIN policy_type_characteristics sc ON sc.id = s.characteristic_id AND ${isStart('sc')}
      WHERE p.status = 'active'
        AND s.value_date BETWEEN CURDATE() - INTERVAL 30 DAY AND CURDATE()
      GROUP BY p.vessel_id`
  )
  return rows as { vesselId: string; start: string }[]
}
