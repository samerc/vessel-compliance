import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { RecordTarget } from '../../shared/recordTarget'

/** Each kind of id the Activity Log keeps, with the page that shows the record */
const LOOKUPS: { sql: string; to: (r: RowDataPacket) => RecordTarget }[] = [
  {
    sql: 'SELECT id FROM policy_documents WHERE id = ?',
    to: (r) => ({ type: 'policy', id: r.id })
  },
  {
    sql: `SELECT p.id, p.vessel_id AS vesselId FROM vessel_dynamic_policies p
            JOIN vessels v ON v.id = p.vessel_id WHERE p.id = ?`,
    to: (r) => ({ type: 'vessel', id: r.vesselId, section: 'policies', recordId: r.id })
  },
  { sql: 'SELECT id FROM vessels WHERE id = ?', to: (r) => ({ type: 'vessel', id: r.id }) },
  {
    sql: 'SELECT id FROM quotations WHERE id = ? AND deleted_at IS NULL',
    to: (r) => ({ type: 'quotation', id: r.id })
  },
  { sql: 'SELECT id FROM entities WHERE id = ?', to: (r) => ({ type: 'entity', id: r.id }) },
  { sql: 'SELECT id FROM wiki_topics WHERE id = ?', to: (r) => ({ type: 'wiki', id: r.id }) },
  {
    sql: `SELECT e.policy_doc_id AS docId, e.vessel_policy_id AS recordId, p.vessel_id AS vesselId
            FROM policy_endorsements e
            LEFT JOIN vessel_dynamic_policies p ON p.id = e.vessel_policy_id
           WHERE e.id = ? AND (e.policy_doc_id IS NOT NULL OR p.id IS NOT NULL)`,
    to: (r) =>
      r.docId
        ? { type: 'policy', id: r.docId }
        : { type: 'vessel', id: r.vesselId, section: 'policies', recordId: r.recordId }
  },
  {
    sql: `SELECT s.vessel_id AS vesselId FROM condition_surveys s
            JOIN vessels v ON v.id = s.vessel_id WHERE s.id = ?`,
    to: (r) => ({ type: 'vessel', id: r.vesselId, section: 'surveys' })
  },
  {
    sql: `SELECT s.vessel_id AS vesselId FROM survey_defects d
            JOIN condition_surveys s ON s.id = d.survey_id
            JOIN vessels v ON v.id = s.vessel_id WHERE d.id = ?`,
    to: (r) => ({ type: 'vessel', id: r.vesselId, section: 'surveys' })
  },
  {
    sql: `SELECT w.vessel_id AS vesselId FROM survey_warranties w
            JOIN vessels v ON v.id = w.vessel_id WHERE w.id = ?`,
    to: (r) => ({ type: 'vessel', id: r.vesselId, section: 'surveys' })
  },
  {
    sql: `SELECT w.vessel_id AS vesselId FROM war_declarations w
            JOIN vessels v ON v.id = w.vessel_id WHERE w.id = ?`,
    to: (r) => ({ type: 'vessel', id: r.vesselId, section: 'policies' })
  }
]

/** The page of a log entry's record. The log writes ids of many tables: ids are unique, so the
 *  record itself says what it is. Null = it was deleted since. */
export async function findRecordTarget(pool: Pool, id: string): Promise<RecordTarget | null> {
  for (const l of LOOKUPS) {
    const [rows] = await pool.query<RowDataPacket[]>(l.sql, [id])
    if (rows[0]) return l.to(rows[0])
  }
  return null
}
