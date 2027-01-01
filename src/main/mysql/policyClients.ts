import type { Pool, RowDataPacket } from 'mysql2/promise'
import {
  clientFolderNames,
  firstOfEach,
  plainName,
  type ClientSuggestion,
  type PolicyClientChange,
  type PolicyWithoutClient
} from '../../shared/policyClients'
import { commonRoot } from '../vesselFolders'

// The customer is on the policy. Older policies were entered without one: they are in no list by
// broker or client. Nothing is filled by itself, the office only gets what is known to choose from.

const NONE = `p.status = 'active' AND p.customer_entity_id IS NULL AND p.broker_entity_id IS NULL
  AND v.is_active = TRUE`

export async function countWithoutClient(pool: Pool): Promise<number> {
  const [[r]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM vessel_dynamic_policies p JOIN vessels v ON v.id = p.vessel_id
      WHERE ${NONE}`
  )
  return Number(r.n)
}

export async function policiesWithoutClient(pool: Pool): Promise<PolicyWithoutClient[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, v.id AS vesselId, v.name AS vesselName, t.name AS typeName,
            p.policy_number AS number, p.policy_document_id AS docId, v.policy_folder AS folder,
            (SELECT DATE_FORMAT(MAX(x.value_date), '%Y-%m-%d') FROM vessel_policy_values x
              WHERE x.policy_id = p.id) AS end
       FROM vessel_dynamic_policies p
       JOIN vessels v ON v.id = p.vessel_id
       JOIN policy_types t ON t.id = p.policy_type_id
      WHERE ${NONE}
      ORDER BY v.name, v.id, t.order_index`
  )
  if (!rows.length) return []
  const [[others], [assureds], [entities], [folders]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT o.vessel_id AS vesselId, t.name AS typeName, o.status, e.id, e.name, e.type,
              o.customer_type AS customerType
         FROM vessel_dynamic_policies o
         JOIN entities e ON e.id = COALESCE(o.customer_entity_id, o.broker_entity_id)
         JOIN policy_types t ON t.id = o.policy_type_id
        WHERE o.vessel_id IN (?)
        ORDER BY o.status = 'active' DESC, o.created_at DESC`,
      [rows.map((r) => r.vesselId)]
    ),
    pool.query<RowDataPacket[]>(
      `SELECT a.policy_id AS policyId, a.role, e.id, e.name, e.type
         FROM vessel_policy_assureds a JOIN entities e ON e.id = a.entity_id
        WHERE a.policy_id IN (?) AND (a.role LIKE '%Manager%' OR a.role LIKE '%Owner%')
        -- Who manages the vessel is its client more often than the owning company
        ORDER BY a.role = 'Managers' DESC, a.role LIKE '%Manager%' DESC, e.name`,
      [rows.map((r) => r.id)]
    ),
    pool.query<RowDataPacket[]>('SELECT id, name, type FROM entities'),
    pool.query<RowDataPacket[]>(
      "SELECT policy_folder AS dir FROM vessels WHERE COALESCE(policy_folder, '') <> ''"
    )
  ])
  const root = commonRoot(folders.map((f) => f.dir))
  const byName = new Map<string, RowDataPacket[]>()
  for (const e of entities) {
    const name = plainName(e.name)
    if (name) byName.set(name, [...(byName.get(name) || []), e])
  }
  const suggestion = (e: RowDataPacket, why: string, type?: string): ClientSuggestion => ({
    entityId: e.id,
    name: e.name,
    type: type === 'broker' || (!type && e.type === 'broker') ? 'broker' : 'direct',
    why
  })
  return rows.map((r): PolicyWithoutClient => {
    const inFolders = clientFolderNames(r.folder, root)
    return {
      id: r.id,
      vesselId: r.vesselId,
      vesselName: r.vesselName,
      typeName: r.typeName,
      number: r.number,
      end: r.end,
      docId: r.docId,
      clientFolder: inFolders.at(-1) || null,
      suggestions: firstOfEach([
        ...others
          .filter((o) => o.vesselId === r.vesselId)
          .map((o) =>
            suggestion(
              o,
              `on its ${o.status === 'active' ? '' : 'earlier '}${o.typeName} policy`,
              o.customerType || undefined
            )
          ),
        ...inFolders.flatMap((name) =>
          (byName.get(plainName(name)) || []).map((e) => suggestion(e, 'its folder'))
        ),
        ...assureds
          .filter((a) => a.policyId === r.id)
          .map((a) => suggestion(a, String(a.role).toLowerCase()))
      ])
    }
  })
}

/** The records a change may still be made on: without a client when one is given, with one when
 *  it is taken off again. Somebody else may have done it since the list was read */
export async function stillOpen(
  pool: Pool,
  changes: PolicyClientChange[]
): Promise<(PolicyClientChange & { vesselId: string; label: string; was: string | null })[]> {
  if (!changes.length) return []
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.vessel_id AS vesselId, p.policy_document_id AS docId, e.name AS was,
            COALESCE(p.customer_entity_id, p.broker_entity_id) AS clientId,
            TRIM(CONCAT(t.name, ' ', COALESCE(p.policy_number, ''))) AS label
       FROM vessel_dynamic_policies p
       JOIN policy_types t ON t.id = p.policy_type_id
       LEFT JOIN entities e ON e.id = COALESCE(p.customer_entity_id, p.broker_entity_id)
      WHERE p.id IN (?)`,
    [changes.map((c) => c.policyId)]
  )
  return changes.flatMap((c) => {
    const r = rows.find((x) => x.id === c.policyId)
    return r && !r.docId && !!r.clientId === !c.client
      ? [{ ...c, vesselId: r.vesselId, label: r.label, was: r.was }]
      : []
  })
}
