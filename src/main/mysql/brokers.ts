import type { Pool, RowDataPacket } from 'mysql2/promise'
import type {
  BrokerCandidate,
  BrokerDocProblem,
  BrokerMistake,
  BrokerRow,
  CustomerTypeChange,
  EntityVessels,
  ManagedVessel,
  PlacedPolicy
} from '../../shared/brokers'
import { isCustomerOf, papersNameAsBroker } from '../../shared/brokers'
import { localTodayISO } from '../../shared/renewal'
import type { HomeTodoItem } from '../../shared/types'

// Brokers of the Directory: entities of type "broker". What is placed through them is read from
// the customer of each policy; a company that is not one is the client itself ("direct").

/** A broker's paper is asked for again this many days before it runs out */
const EXPIRY_DAYS = 60

const date = (name: string): string =>
  `(SELECT DATE_FORMAT(MIN(xv.value_date), '%Y-%m-%d') FROM vessel_policy_values xv
      JOIN policy_type_characteristics xc ON xc.id = xv.characteristic_id
     WHERE xv.policy_id = p.id AND xc.field_type = 'date' AND LOWER(xc.name) LIKE '%${name}%')`
const CUSTOMER = 'COALESCE(p.customer_entity_id, p.broker_entity_id)'
const isCareOf = (role: string | null): boolean =>
  (role || '').toLowerCase().replace(/[/\s]/g, '') === 'co'

async function placedPolicies(
  pool: Pool,
  where: string,
  values: string[]
): Promise<(PlacedPolicy & { customerId: string })[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, ${CUSTOMER} AS customerId, v.id AS vesselId, v.name AS vesselName,
            v.imo_number AS imoNumber, f.name AS fleetName, t.name AS typeName,
            p.policy_number AS number, COALESCE(p.status, 'active') AS status,
            ${date('inception')} AS start, ${date('end')} AS end
       FROM vessel_dynamic_policies p JOIN vessels v ON v.id = p.vessel_id
       LEFT JOIN fleets f ON f.id = v.fleet_id
       LEFT JOIN policy_types t ON t.id = p.policy_type_id
      WHERE ${where}
      ORDER BY v.name, end DESC`,
    values
  )
  return rows as (PlacedPolicy & { customerId: string })[]
}

async function docProblems(pool: Pool): Promise<Map<string, BrokerDocProblem[]>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT e.id, t.name, (d.file_path IS NOT NULL AND d.file_path <> '') AS onFile,
            DATE_FORMAT(d.expiry_date, '%Y-%m-%d') AS expiry,
            d.expiry_date < CURDATE() AS expired
       FROM entities e
       JOIN entity_document_types t ON t.is_active = 1 AND t.entity_scope = 'broker'
       LEFT JOIN entity_documents d ON d.entity_id = e.id AND d.document_type_id = t.id
      WHERE e.type = 'broker'
        AND (d.expiry_date <= CURDATE() + INTERVAL ? DAY
             OR (t.is_required = 1 AND COALESCE(d.file_path, '') = ''))
      ORDER BY t.order_index`,
    [EXPIRY_DAYS]
  )
  const by = new Map<string, BrokerDocProblem[]>()
  for (const r of rows)
    by.set(r.id, [
      ...(by.get(r.id) || []),
      r.onFile
        ? { name: r.name, state: r.expired ? 'expired' : 'expiring', expiry: r.expiry }
        : { name: r.name, state: 'missing' }
    ])
  return by
}

export async function listBrokers(pool: Pool): Promise<BrokerRow[]> {
  const [[brokers], placed, problems] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT id, name, identifier, ofac_status AS ofacStatus FROM entities
        WHERE type = 'broker' ORDER BY name`
    ),
    placedPolicies(pool, `${CUSTOMER} IN (SELECT id FROM entities WHERE type = 'broker')`, []),
    docProblems(pool)
  ])
  const today = localTodayISO()
  return brokers.map((b) => {
    const mine = placed.filter((p) => p.customerId === b.id)
    const active = mine.filter((p) => p.status === 'active')
    const now = new Set(active.map((p) => p.vesselId))
    return {
      id: b.id,
      name: b.name,
      identifier: b.identifier,
      ofacStatus: b.ofacStatus,
      vessels: now.size,
      pastVessels: new Set(mine.map((p) => p.vesselId).filter((id) => !now.has(id))).size,
      policies: active.length,
      nextEnd:
        active
          .flatMap((p) => p.end || [])
          .filter((end) => end >= today)
          .sort()[0] || null,
      docProblems: problems.get(b.id) || []
    }
  })
}

export async function entityVessels(pool: Pool, entityId: string): Promise<EntityVessels> {
  const [placed, [roles]] = await Promise.all([
    placedPolicies(pool, `${CUSTOMER} = ?`, [entityId]),
    pool.query<RowDataPacket[]>(
      `SELECT v.id AS vesselId, v.name AS vesselName, v.imo_number AS imoNumber,
              f.name AS fleetName, a.role,
              (v.is_active = 1 AND EXISTS (SELECT 1 FROM vessel_dynamic_policies p
                                            WHERE p.vessel_id = v.id AND p.status = 'active')) AS active
         FROM vessel_assureds a JOIN vessels v ON v.id = a.vessel_id
         LEFT JOIN fleets f ON f.id = v.fleet_id
        WHERE a.entity_id = ? ORDER BY v.name`,
      [entityId]
    )
  ])
  const managed = new Map<string, ManagedVessel>()
  for (const { role, active, ...v } of roles) {
    if (isCareOf(role)) continue
    const one = managed.get(v.vesselId) || {
      ...(v as Omit<ManagedVessel, 'roles' | 'active'>),
      roles: [],
      active: !!active
    }
    if (role && !one.roles.includes(role)) one.roles.push(role)
    managed.set(v.vesselId, one)
  }
  return { placed, managed: [...managed.values()] }
}

/** Every company used as broker so far, and the brokers already chosen */
export async function brokerCandidates(pool: Pool): Promise<BrokerCandidate[]> {
  const [[rows], [roles]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT e.id, e.name, e.type,
              COALESCE(SUM(p.type = 'broker'), 0) AS asBroker,
              COALESCE(SUM(p.type = 'broker' AND p.status = 'active'), 0) AS active,
              COALESCE(SUM(p.type = 'direct'), 0) AS direct
         FROM entities e
         LEFT JOIN (SELECT ${CUSTOMER} AS entity_id, customer_type AS type, status
                      FROM vessel_dynamic_policies p) p ON p.entity_id = e.id
        WHERE e.type <> 'person'
        GROUP BY e.id, e.name, e.type
       HAVING e.type = 'broker' OR asBroker > 0
           OR e.id IN (SELECT customer_entity_id FROM quotations
                        WHERE customer_type = 'broker' AND deleted_at IS NULL
                          AND customer_entity_id IS NOT NULL)
           OR e.id IN (SELECT entity_id FROM vessel_assureds
                        WHERE LOWER(REPLACE(REPLACE(role, '/', ''), ' ', '')) = 'co')
        ORDER BY e.name`
    ),
    pool.query<RowDataPacket[]>('SELECT DISTINCT entity_id AS id, role FROM vessel_assureds')
  ])
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isBroker: r.type === 'broker',
    asBroker: Number(r.asBroker),
    active: Number(r.active),
    direct: Number(r.direct),
    roles: roles.filter((x) => x.id === r.id && x.role && !isCareOf(x.role)).map((x) => x.role)
  }))
}

/** Companies made brokers, or brokers made companies again; returns those that changed */
export async function setBrokers(
  pool: Pool,
  ids: string[],
  on: boolean
): Promise<{ id: string; name: string }[]> {
  if (!ids.length) return []
  const [from, to] = on ? ['company', 'broker'] : ['broker', 'company']
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, name FROM entities WHERE id IN (?) AND type = ?',
    [ids, from]
  )
  if (rows.length)
    await pool.query('UPDATE entities SET type = ? WHERE id IN (?)', [to, rows.map((r) => r.id)])
  return rows as { id: string; name: string }[]
}

/** Policies and undecided quotations entered as broker with a company that is not one. Empty while
 *  no broker is chosen: all of them would be */
export async function brokerMistakes(pool: Pool): Promise<BrokerMistake[]> {
  const [any] = await pool.query<RowDataPacket[]>(
    "SELECT 1 FROM entities WHERE type = 'broker' LIMIT 1"
  )
  if (!any.length) return []
  const [[policies], [quotations]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT p.id, e.id AS entityId, e.name AS entityName, v.id AS vesselId,
              v.name AS vesselName, t.name AS typeName, p.policy_number AS number, p.status,
              p.policy_document_id AS docId, ${date('end')} AS end,
              d.signed_at AS signedAt, q.id AS quotationId, q.customer_type AS onPaper,
              q.customer_entity_id AS paperCustomer, q.co_name AS coName
         FROM vessel_dynamic_policies p
         JOIN entities e ON e.id = ${CUSTOMER} AND e.type <> 'broker'
         JOIN vessels v ON v.id = p.vessel_id
         LEFT JOIN policy_types t ON t.id = p.policy_type_id
         LEFT JOIN policy_documents d ON d.id = p.policy_document_id
         LEFT JOIN quotations q ON q.id = COALESCE(d.cover_quotation_id, d.quotation_id)
        WHERE p.customer_type = 'broker'
        ORDER BY e.name, v.name, end DESC`
    ),
    pool.query<RowDataPacket[]>(
      `SELECT q.id, e.id AS entityId, e.name AS entityName, q.reference_number AS reference,
              (SELECT GROUP_CONCAT(COALESCE(v.name, qv.name) ORDER BY qv.order_index SEPARATOR ', ')
                 FROM quotation_vessels qv LEFT JOIN vessels v ON v.id = qv.vessel_id
                WHERE qv.quotation_id = q.id) AS vesselName
         FROM quotations q JOIN entities e ON e.id = q.customer_entity_id AND e.type <> 'broker'
        WHERE q.customer_type = 'broker' AND q.deleted_at IS NULL AND q.lost_at IS NULL
          AND q.is_locked = 0 AND q.status IN ('draft', 'approved', 'exported')
          AND q.quotation_date >= CURDATE() - INTERVAL 90 DAY
          AND NOT EXISTS (SELECT 1 FROM vessel_dynamic_policies a WHERE a.accepted_quotation_id = q.id)
        ORDER BY e.name, q.quotation_date DESC`
    )
  ])
  return [
    ...policies.map((p): BrokerMistake => ({
      kind: 'policy',
      id: p.id,
      entityId: p.entityId,
      entityName: p.entityName,
      vesselId: p.vesselId,
      vesselName: p.vesselName,
      label: `${p.typeName || 'Policy'} ${p.number || ''}`.trim(),
      end: p.end,
      current: p.status === 'active',
      fixed:
        p.signedAt &&
        p.quotationId &&
        papersNameAsBroker(
          { customerId: p.paperCustomer, coName: p.coName, type: p.onPaper },
          { id: p.entityId, name: p.entityName }
        )
          ? 'Signed with the name as c/o: open it and make a new revision to change it'
          : null,
      open: p.docId ? { type: 'policy', id: p.docId } : { type: 'vessel', id: p.vesselId }
    })),
    ...quotations.map((q): BrokerMistake => ({
      kind: 'quotation',
      id: q.id,
      entityId: q.entityId,
      entityName: q.entityName,
      vesselId: null,
      vesselName: q.vesselName || '',
      label: `Quotation ${q.reference || 'without a reference'}`,
      end: null,
      current: true,
      fixed: null,
      open: { type: 'quotation', id: q.id }
    }))
  ]
}

/** Broker or client itself. A policy made by the app and not signed yet takes the change on its
 *  papers too (its quotation). Returns what each record held before, to put it back */
export async function setCustomerTypes(
  pool: Pool,
  changes: CustomerTypeChange[]
): Promise<{ before: CustomerTypeChange[]; policyIds: string[] }> {
  const before: CustomerTypeChange[] = []
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    for (const c of changes) {
      const quotation = c.kind === 'quotation'
      const [[was]] = await conn.query<RowDataPacket[]>(
        quotation
          ? 'SELECT customer_type AS type FROM quotations WHERE id = ? FOR UPDATE'
          : `SELECT p.customer_type AS type, p.broker_entity_id AS broker, d.signed_at AS signed,
                    q.id AS quotationId, q.customer_type AS onPaper,
                    q.customer_entity_id AS paperCustomer, q.co_name AS coName,
                    e.id AS entityId, e.name AS entityName
               FROM vessel_dynamic_policies p
               LEFT JOIN entities e ON e.id = ${CUSTOMER}
               LEFT JOIN policy_documents d ON d.id = p.policy_document_id
               LEFT JOIN quotations q ON q.id = COALESCE(d.cover_quotation_id, d.quotation_id)
              WHERE p.id = ? FOR UPDATE`,
        [c.id]
      )
      // Changed by somebody else since the list was read
      if (!was || was.type === c.customerType) continue
      if (quotation)
        await conn.query('UPDATE quotations SET customer_type = ? WHERE id = ?', [
          c.customerType,
          c.id
        ])
      else
        await conn.query(
          `UPDATE vessel_dynamic_policies
              SET customer_type = ?, customer_entity_id = ${CUSTOMER.replaceAll('p.', '')},
                  broker_entity_id = ? WHERE id = ?`,
          [c.customerType, c.customerType === 'direct' ? null : (c.brokerEntityId ?? null), c.id]
        )
      const papers =
        c.papers !== false &&
        !!was.quotationId &&
        !!was.entityId &&
        (was.onPaper || 'broker') !== c.customerType &&
        isCustomerOf(
          { customerId: was.paperCustomer, coName: was.coName },
          { id: was.entityId, name: was.entityName }
        )
      if (papers) {
        if (was.signed)
          throw new Error('A signed policy names it: make a new revision to change it')
        await conn.query('UPDATE quotations SET customer_type = ? WHERE id = ?', [
          c.customerType,
          was.quotationId
        ])
      }
      before.push({ ...c, customerType: was.type, brokerEntityId: was.broker ?? null, papers })
    }
    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
  return { before, policyIds: before.filter((c) => c.kind === 'policy').map((c) => c.id) }
}

/** Home: the papers of a broker about to run out, or that did */
export async function brokerPapersTodo(pool: Pool): Promise<HomeTodoItem[]> {
  const problems = await docProblems(pool)
  if (!problems.size) return []
  const [names] = await pool.query<RowDataPacket[]>(
    "SELECT id, name FROM entities WHERE type = 'broker'"
  )
  return names.flatMap((b) =>
    (problems.get(b.id) || []).flatMap((d): HomeTodoItem[] =>
      d.expiry
        ? [
            {
              key: `broker:${b.id}:${d.name}`,
              kind: 'document',
              title: `Ask for the new ${d.name}`,
              entityId: b.id,
              vesselName: b.name,
              date: d.expiry,
              note: d.state === 'expired' ? 'Expired' : 'About to expire'
            }
          ]
        : []
    )
  )
}
