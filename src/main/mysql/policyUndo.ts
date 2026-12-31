import { randomUUID } from 'crypto'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'
import {
  isCancellation,
  openCancellation,
  type DeletedPolicy,
  type UndoPolicy,
  type UndoPreview,
  type UndoResult,
  type UndoTarget
} from '../../shared/policyUndo'
import { endorsementsOf, parseSignedScanInfo } from '../../shared/signedScan'
import { localTodayISO } from '../../shared/renewal'

// What a cancellation, a sale or a deletion changed, kept in `policy_undo` as the rows before and
// after it. Put back = a value goes back only while it is still what the action wrote; anything
// changed since stays and is told. The preview and the undo run the same plan.

type Db = Pool | PoolConnection
type Cell = string | number | null
type Row = Record<string, Cell>
interface Change {
  t: string
  id: string
  /** The policy record / policy it belongs to */
  owners: string[]
  /** null = added by the action. A changed row has only its changed columns */
  before: Row | null
  /** null = removed by the action */
  after: Row | null
}
type Kind = 'cancel' | 'sale' | 'deleted'
interface Scope {
  t: string
  where: string
  args: string[]
  columns?: string
  owners?: (r: Row) => Cell[]
}
interface Log {
  id: string
  kind: Kind
  vesselId: string
  label: string
  madeBy: string
  byName: string
  on: string
  /** yyyy-mm-dd hh:mm:ss */
  at: string
  age: number
  changes: Change[]
}
type User = { id: string; username: string; role: string }

const show = (d: Cell | undefined): string =>
  String(d || '')
    .slice(0, 10)
    .split('-')
    .reverse()
    .join('/')

/** Dates as they are written, never through a JS Date (it moves a day) */
async function rowsOf(db: Db, sql: string, args: unknown[]): Promise<Row[]> {
  const [rows] = await db.query<RowDataPacket[]>({
    sql,
    values: args,
    typeCast: (field, next) =>
      ['DATE', 'DATETIME', 'TIMESTAMP'].includes(field.type) ? field.string() : next()
  })
  return rows as Row[]
}

const RECORDS = 'SELECT id FROM vessel_dynamic_policies WHERE vessel_id = ?'
const DOCS = 'SELECT id FROM policy_documents WHERE vessel_id = ?'
const vesselScope = (v: string): Scope[] => [
  { t: 'vessels', where: 'id = ?', args: [v], columns: 'id, name, is_active' },
  { t: 'vessel_name_history', where: 'vessel_id = ?', args: [v] },
  { t: 'vessel_assureds', where: 'vessel_id = ?', args: [v] },
  { t: 'vessel_assured_history', where: 'vessel_id = ?', args: [v] },
  {
    t: 'vessel_dynamic_policies',
    where: 'vessel_id = ?',
    args: [v],
    owners: (r) => [r.id]
  },
  {
    t: 'policy_documents',
    where: 'vessel_id = ?',
    args: [v],
    columns: 'id, status, cancelled_on, cancel_reason, cancel_note',
    owners: (r) => [r.id]
  },
  {
    t: 'policy_blue_cards',
    where: `vessel_policy_id IN (${RECORDS}) OR policy_doc_id IN (${DOCS})`,
    args: [v, v],
    columns: 'id, vessel_policy_id, policy_doc_id, card_type, status',
    owners: (r) => [r.vessel_policy_id, r.policy_doc_id]
  },
  // To know the cancellation endorsement the app made with it
  {
    t: 'policy_endorsements',
    where: `vessel_policy_id IN (${RECORDS}) OR policy_doc_id IN (${DOCS})`,
    args: [v, v],
    columns: 'id'
  }
]
/** Parents first: they are put back in this order */
const recordScope = (p: string): Scope[] => {
  const own = 'SELECT id FROM policy_endorsements WHERE vessel_policy_id = ?'
  return [
    { t: 'vessel_dynamic_policies', where: 'id = ?', args: [p] },
    { t: 'vessel_policy_values', where: 'policy_id = ?', args: [p] },
    { t: 'vessel_policy_assureds', where: 'policy_id = ?', args: [p] },
    { t: 'policy_endorsements', where: 'vessel_policy_id = ?', args: [p] },
    { t: 'endorsement_sections', where: `endorsement_id IN (${own})`, args: [p] },
    { t: 'endorsement_instalments', where: `endorsement_id IN (${own})`, args: [p] },
    { t: 'policy_blue_cards', where: 'vessel_policy_id = ?', args: [p] },
    { t: 'reinsurer_notices', where: 'vessel_policy_id = ?', args: [p] }
  ]
}

const capture = (db: Db, scope: Scope[]): Promise<Row[][]> =>
  Promise.all(
    scope.map((s) => rowsOf(db, `SELECT ${s.columns || '*'} FROM ${s.t} WHERE ${s.where}`, s.args))
  )

/** Rows that were in `before` are read again by id: the action may have taken them out of scope */
async function changesOf(db: Db, scope: Scope[], before: Row[][]): Promise<Change[]> {
  const out: Change[] = []
  for (const [i, s] of scope.entries()) {
    const ids = before[i].map((r) => String(r.id))
    const now = await rowsOf(
      db,
      `SELECT ${s.columns || '*'} FROM ${s.t} WHERE (${s.where})${ids.length ? ' OR id IN (?)' : ''}`,
      [...s.args, ...(ids.length ? [ids] : [])]
    )
    const owners = (r: Row): string[] => (s.owners?.(r) || []).filter(Boolean).map(String)
    for (const old of before[i]) {
      const cur = now.find((r) => r.id === old.id)
      if (!cur) {
        out.push({ t: s.t, id: String(old.id), owners: owners(old), before: old, after: null })
        continue
      }
      const cols = Object.keys(old).filter((c) => c !== 'updated_at' && old[c] !== cur[c])
      if (cols.length)
        out.push({
          t: s.t,
          id: String(old.id),
          owners: owners(old),
          before: Object.fromEntries(cols.map((c) => [c, old[c]])),
          after: Object.fromEntries(cols.map((c) => [c, cur[c]]))
        })
    }
    for (const r of now)
      if (!before[i].some((o) => o.id === r.id))
        out.push({ t: s.t, id: String(r.id), owners: owners(r), before: null, after: r })
  }
  return out
}

/** Runs the action and keeps what it changed, also when it failed halfway */
async function logged<T>(
  pool: Pool,
  kind: Kind,
  vesselId: string,
  label: string,
  user: Pick<User, 'id' | 'username'>,
  scope: Scope[],
  run: () => Promise<T>
): Promise<T> {
  const before = await capture(pool, scope)
  try {
    return await run()
  } finally {
    try {
      const changes = await changesOf(pool, scope, before)
      if (changes.length)
        await pool.query(
          `INSERT INTO policy_undo (id, kind, vessel_id, label, made_by, made_by_name, data)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            kind,
            vesselId,
            label.slice(0, 255),
            user.id,
            user.username,
            JSON.stringify(changes)
          ]
        )
    } catch (e) {
      console.error('[policyUndo] not kept, it cannot be put back as a whole:', e)
    }
  }
}

export const loggedOnVessel = <T>(
  pool: Pool,
  kind: 'cancel' | 'sale',
  vesselId: string,
  label: string,
  user: Pick<User, 'id' | 'username'>,
  run: () => Promise<T>
): Promise<T> => logged(pool, kind, vesselId, label, user, vesselScope(vesselId), run)

export const loggedDeletion = <T>(
  pool: Pool,
  recordId: string,
  vesselId: string,
  label: string,
  user: Pick<User, 'id' | 'username'>,
  run: () => Promise<T>
): Promise<T> => logged(pool, 'deleted', vesselId, label, user, recordScope(recordId), run)

const LOG = `SELECT id, kind, vessel_id AS vesselId, label, made_by AS madeBy, made_by_name AS byName,
    DATE_FORMAT(made_at, '%Y-%m-%d') AS madeOn, DATE_FORMAT(made_at, '%Y-%m-%d %H:%i:%s') AS madeAt, TIMESTAMPDIFF(SECOND, made_at, NOW()) AS age, data
  FROM policy_undo WHERE undone_at IS NULL`

async function logs(db: Db, where: string, args: unknown[]): Promise<Log[]> {
  const [rows] = await db.query<RowDataPacket[]>(`${LOG} AND ${where} ORDER BY made_at DESC`, args)
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    vesselId: r.vesselId,
    label: r.label,
    madeBy: r.madeBy,
    byName: r.byName,
    on: r.madeOn,
    at: r.madeAt,
    age: Number(r.age),
    changes: JSON.parse(r.data) as Change[]
  }))
}

const cancels = (c: Change): boolean =>
  (c.t === 'vessel_dynamic_policies' || c.t === 'policy_documents') &&
  c.after?.status === 'cancelled' &&
  !!c.before

interface Policy extends UndoPolicy {
  vesselId: string
  vesselName: string
  status: string
  end: string | null
  info: string | null
  /** Record's own label parts */
  endorsements: Row[]
}

const DB_POLICY = `SELECT p.id AS recordId, p.policy_document_id AS docId, p.vessel_id AS vesselId,
    v.name AS vesselName, TRIM(CONCAT_WS(' ', t.name, COALESCE(d.policy_number, p.policy_number))) AS label,
    t.code AS typeCode, p.status, p.cancelled_on AS cancelledOn, p.signed_info AS info,
    COALESCE(d.expiry_date,
      (SELECT MAX(x.value_date) FROM vessel_policy_values x JOIN policy_type_characteristics k
         ON k.id = x.characteristic_id WHERE x.policy_id = p.id AND k.name = 'End Date')) AS end
  FROM vessel_dynamic_policies p JOIN vessels v ON v.id = p.vessel_id
  LEFT JOIN policy_types t ON t.id = p.policy_type_id
  LEFT JOIN policy_documents d ON d.id = p.policy_document_id`
const DB_DOC = `SELECT NULL AS recordId, d.id AS docId, d.vessel_id AS vesselId, v.name AS vesselName,
    TRIM(CONCAT_WS(' ', t.name, d.policy_number)) AS label, t.code AS typeCode, d.status,
    d.cancelled_on AS cancelledOn, NULL AS info, d.expiry_date AS end
  FROM policy_documents d JOIN vessels v ON v.id = d.vessel_id
  LEFT JOIN quotations q ON q.id = d.quotation_id LEFT JOIN policy_types t ON t.id = q.quotation_type_id`

/** The policy with its cancellation endorsement, as it is now */
async function policyNow(
  db: Db,
  t: { recordId?: string | null; docId?: string | null },
  /** The cancellation looked at: an endorsement of an earlier one is not its own */
  log: Log | null = null
): Promise<Policy | null> {
  const [r] = t.recordId
    ? await rowsOf(db, `${DB_POLICY} WHERE p.id = ?`, [t.recordId])
    : await rowsOf(
        db,
        `${DB_POLICY} WHERE p.policy_document_id = ? ORDER BY p.status = 'cancelled' DESC`,
        [t.docId || '']
      )
  const row = r || (t.docId ? (await rowsOf(db, `${DB_DOC} WHERE d.id = ?`, [t.docId]))[0] : null)
  if (!row) return null
  const all = await rowsOf(
    db,
    `SELECT id, created_at AS createdAt, endorsement_number AS number, signed_at AS signedAt, file_path AS filePath,
            advice_files AS advices,
            premium_amount AS premium, commission_percent AS commission, page,
            CASE WHEN is_cancellation = 1 THEN 'Cancellation' ELSE COALESCE(subject, '') END AS subject
       FROM policy_endorsements WHERE vessel_policy_id = ? OR policy_doc_id = ?`,
    [row.recordId || '', row.docId || '']
  )
  const cancelledOn = row.cancelledOn ? String(row.cancelledOn).slice(0, 10) : null
  const ownOne = (e: Row): boolean =>
    !log ||
    !isCancellation(String(e.subject)) ||
    String(e.createdAt) >= log.at ||
    log.changes.some((c) => c.t === 'policy_endorsements' && !c.before && c.id === e.id)
  const endorsements = all.filter(ownOne)
  const scanned = endorsementsOf(parseSignedScanInfo(row.info as string | null)).filter((s) => {
    if (!log || !isCancellation(s.subject)) return true
    const issued = all.find((e) => Number(e.number) === parseInt(s.number, 10))
    return issued ? ownOne(issued) : !s.date || s.date === cancelledOn
  })
  const last = openCancellation([
    ...endorsements.map((e) => ({
      number: String(e.number),
      subject: String(e.subject),
      signed: !!e.signedAt
    })),
    ...scanned.map((e) => ({ number: e.number, subject: e.subject, signed: true }))
  ])
  const signed =
    !!last &&
    (last.signed || scanned.some((e) => e.number === last.number && /cancel/i.test(e.subject)))
  return {
    key: String(row.recordId || row.docId),
    recordId: row.recordId as string | null,
    docId: row.docId as string | null,
    label: String(row.label || 'Policy'),
    typeCode: row.typeCode as string | null,
    cancelledOn,
    signed,
    status: String(row.status),
    end: row.end ? String(row.end).slice(0, 10) : null,
    info: null,
    endorsements,
    vesselId: String(row.vesselId),
    vesselName: String(row.vesselName)
  }
}

interface Plan {
  lines: string[]
  kept: string[]
  steps: ((db: PoolConnection) => Promise<unknown>)[]
  reinstate: UndoResult['reinstate']
  policies: Policy[]
  /** Of the endorsement that is deleted */
  files: string[]
}

/** The line the action added to the notes is taken out, what was written since stays */
function notesBack(before: Cell, after: Cell, now: Cell): Cell {
  if (now === after) return before
  const added = String(after || '')
    .slice(String(before || '').length)
    .replace(/^\n/, '')
  const left = String(now || '')
    .split('\n')
    .filter((l) => !added.split('\n').includes(l))
    .join('\n')
  return left || null
}

async function planOf(
  db: Db,
  log: Log | null,
  changes: Change[],
  /** Only this policy of a sale; null = everything */
  only: Policy | null,
  sent: Record<string, boolean>,
  reason: string
): Promise<Plan> {
  const plan: Plan = { lines: [], kept: [], steps: [], reinstate: [], policies: [], files: [] }
  const { lines, kept } = plan
  const set = (t: string, id: string, values: Row): void => {
    const cols = Object.keys(values)
    if (cols.length)
      plan.steps.push((c) =>
        c.query(`UPDATE ${t} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [
          ...cols.map((k) => values[k]),
          id
        ])
      )
  }
  const today = localTodayISO()
  const of = (t: string): Change[] => changes.filter((c) => c.t === t)
  const now = async (c: Change): Promise<Row | undefined> =>
    (await rowsOf(db, `SELECT * FROM ${c.t} WHERE id = ?`, [c.id]))[0]
  const mine = (c: Change): boolean =>
    !only || c.owners.some((o) => o === only.recordId || o === only.docId)

  // The policies cancelled, each once: its record on the vessel and the policy made in the app
  const back: Policy[] = []
  for (const c of changes.filter((x) => cancels(x) && mine(x))) {
    const p =
      c.t === 'vessel_dynamic_policies'
        ? await policyNow(db, { recordId: c.id }, log)
        : await policyNow(db, { docId: c.id }, log)
    if (!p) {
      if (c.t === 'vessel_dynamic_policies') kept.push('One of its policies was deleted since')
      continue
    }
    if (back.some((x) => x.key === p.key)) continue
    if (p.status !== 'cancelled') {
      if (only) kept.push(`${p.label} is not cancelled any more`)
      continue
    }
    const day = c.after?.cancelled_on ? String(c.after.cancelled_on).slice(0, 10) : null
    if (day && p.cancelledOn && day !== p.cancelledOn) {
      kept.push(`${p.label} was cancelled again since, from ${show(p.cancelledOn)}`)
      continue
    }
    back.push(p)
  }
  plan.policies = back
  const isSent = (p: Policy): boolean => p.signed || !!sent[p.key]
  const ownerOf = (c: Change): Policy | undefined =>
    back.find((p) => c.owners.some((o) => o === p.recordId || o === p.docId))

  for (const p of back) {
    const wasSent = isSent(p)
    const over = !!p.end && p.end < today
    const status = over ? 'expired' : 'active'
    const day = p.cancelledOn || today
    lines.push(
      over
        ? `${p.label} is no longer cancelled. Its period is over: it shows as expired`
        : wasSent
          ? `${p.label} is in force again. The cancellation stays on file, and the endorsement that puts it back is next`
          : `${p.label} is in force again, as if it was never cancelled`
    )
    if (p.recordId) {
      const rec = of('vessel_dynamic_policies').find((c) => c.id === p.recordId)
      const cur = rec && (await now(rec))
      const values: Row = { status, cancelled_on: null, cancel_reason: null }
      if (rec?.before && cur) {
        if ('notes' in rec.before && !wasSent)
          values.notes = notesBack(rec.before.notes, rec.after?.notes ?? null, cur.notes)
        if (
          'policy_document_id' in rec.before &&
          cur.policy_document_id === rec.after?.policy_document_id &&
          !wasSent
        )
          values.policy_document_id = rec.before.policy_document_id
      }
      if (wasSent)
        values.notes = [
          cur
            ? cur.notes
            : (
                await rowsOf(db, 'SELECT notes FROM vessel_dynamic_policies WHERE id = ?', [
                  p.recordId
                ])
              )[0]?.notes,
          `Put back in force from ${show(day)}: ${reason.replace(/\.$/, '')}.`
        ]
          .filter(Boolean)
          .join('\n')
      set('vessel_dynamic_policies', p.recordId, values)
    }
    if (p.docId)
      set('policy_documents', p.docId, {
        status: 'active',
        cancelled_on: null,
        cancel_reason: null,
        cancel_note: null
      })

    // Its cancellation endorsement
    const open = openCancellation(p.endorsements as (Row & { number: string; subject: string })[])
    if (wasSent && p.recordId && !over) {
      const page = open?.page ? JSON.parse(String(open.page)) : null
      const amount = Math.abs(Number(page?.premium?.amount ?? open?.premium ?? 0))
      const pct = Number(page?.premium?.commission ?? open?.commission ?? 0)
      plan.reinstate.push({
        recordId: p.recordId,
        date: day,
        credit: amount > 0 ? { amount, commission: pct > 0 ? pct : null } : null
      })
    }
    if (open && !wasSent) {
      lines.push(
        `Endorsement No. ${open.number} Cancellation of ${p.label} is deleted${open.filePath ? ' with its Word files' : ''}`
      )
      if (open.filePath) {
        const advices = JSON.parse(String(open.advices || '[]')) as { path: string }[]
        plan.files.push(String(open.filePath), ...advices.map((a) => a.path))
      }
      plan.steps.push(async (c) => {
        await c.query('DELETE FROM endorsement_sections WHERE endorsement_id = ?', [open.id])
        await c.query('DELETE FROM endorsement_instalments WHERE endorsement_id = ?', [open.id])
        await c.query('DELETE FROM policy_endorsements WHERE id = ? AND signed_at IS NULL', [
          open.id
        ])
      })
    }

    // Blue cards: a paper that was sent cancelled them, new ones are needed
    const cards = of('policy_blue_cards').filter(
      (c) => c.before?.status === 'active' && ownerOf(c) === p
    )
    let valid = 0
    for (const c of cards) {
      const cur = await now(c)
      if (!cur || cur.status !== c.after?.status) continue
      if (wasSent) continue
      const [other] = await rowsOf(
        db,
        `SELECT id FROM policy_blue_cards WHERE card_type = ? AND status = 'active'
            AND (policy_doc_id = ? OR vessel_policy_id = ?)`,
        [cur.card_type, p.docId || '', p.recordId || '']
      )
      if (other) {
        kept.push(`A newer ${cur.card_type} blue card of ${p.label} is valid: it stays`)
        continue
      }
      valid++
      set('policy_blue_cards', c.id, { status: 'active' })
    }
    if (valid) lines.push(`${valid} blue card${valid > 1 ? 's' : ''} of ${p.label} valid again`)
    if (wasSent && cards.length)
      lines.push(`The blue cards of ${p.label} stay cancelled: issue new ones from Blue cards`)

    // The reinsurer: told of the cancellation, he has to hear that the policy is back
    if (p.recordId && p.typeCode === 'W') {
      const [n] = await rowsOf(
        db,
        "SELECT id, told_on FROM reinsurer_notices WHERE vessel_policy_id = ? AND kind = 'cancelled'",
        [p.recordId]
      )
      const recordId = p.recordId
      if (n) {
        plan.steps.push((c) => c.query('DELETE FROM reinsurer_notices WHERE id = ?', [n.id]))
        lines.push(
          n.told_on
            ? `The reinsurer was told that ${p.label} is cancelled: a reminder to tell him it is in force`
            : `No reminder to tell the reinsurer any more for ${p.label}`
        )
        if (n.told_on)
          plan.steps.push((c) =>
            c.query(
              `INSERT INTO reinsurer_notices (id, vessel_id, vessel_policy_id, kind, ref, what, effective_on)
               VALUES (?, ?, ?, 'reinstated', '', NULL, ?)
               ON DUPLICATE KEY UPDATE told_on = NULL, effective_on = VALUES(effective_on)`,
              [randomUUID(), p.vesselId, recordId, day]
            )
          )
      }
    }
    if (!over)
      plan.steps.push((c) => c.query('UPDATE vessels SET is_active = 1 WHERE id = ?', [p.vesselId]))
  }

  for (const c of of('vessel_dynamic_policies')) {
    if (!c.before || !c.after) continue
    // A record the cancellation had released from its renewal
    if (c.after.status === 'active' || 'expired_by_policy_document_id' in c.before) {
      const by = c.before.expired_by_policy_document_id
      if (!by || !back.some((p) => p.docId === by)) continue
      const cur = await now(c)
      if (cur && !cur.expired_by_policy_document_id && cur.status !== 'cancelled')
        set('vessel_dynamic_policies', c.id, {
          expired_by_policy_document_id: by,
          ...(c.before.status && { status: c.before.status })
        })
    }
    // The others that wait for their own broker
    if (!only && c.after.waiting_since && !c.before.waiting_since) {
      const p = await policyNow(db, { recordId: c.id })
      const cur = await now(c)
      if (!p || !cur || cur.waiting_since !== c.after.waiting_since) continue
      if (cur.status === 'cancelled') {
        kept.push(`${p.label} was cancelled since on its own: it stays cancelled`)
        continue
      }
      set('vessel_dynamic_policies', c.id, { waiting_since: null, waiting_reason: null })
      lines.push(`${p.label} no longer waits for its broker or client`)
    }
  }
  if (only) return plan

  // The vessel itself
  let nameStays = false
  for (const c of of('vessels')) {
    const cur = await now(c)
    if (!cur || !c.before || !c.after) continue
    if ('name' in c.before) {
      nameStays = cur.name !== c.after.name
      if (!nameStays) {
        set('vessels', c.id, { name: c.before.name })
        lines.push(`The vessel is named ${c.before.name} again`)
      } else if (cur.name !== c.before.name)
        kept.push(`The vessel was renamed again since: it stays ${cur.name}`)
    }
    if ('is_active' in c.before && cur.is_active === c.after.is_active) {
      set('vessels', c.id, { is_active: c.before.is_active })
      if (c.before.is_active) lines.push('The vessel is active again')
    }
  }
  if (!nameStays)
    for (const c of of('vessel_name_history'))
      if (!c.before)
        plan.steps.push((db2) => db2.query('DELETE FROM vessel_name_history WHERE id = ?', [c.id]))
  const names = async (r: Row): Promise<string> => {
    const [e] = await rowsOf(db, 'SELECT name FROM entities WHERE id = ?', [r.entity_id])
    return e ? `${e.name} (${r.role})` : ''
  }
  const twin = async (r: Row): Promise<boolean> =>
    (
      await rowsOf(
        db,
        'SELECT id FROM vessel_assureds WHERE vessel_id = ? AND entity_id = ? AND role = ?',
        [r.vessel_id, r.entity_id, r.role]
      )
    ).length > 0
  const gone: Row[] = []
  for (const c of of('vessel_assureds')) {
    const r = (c.before || c.after) as Row
    if (c.before && c.after) continue
    const name = await names(r)
    if (!c.before) {
      const cur = await now(c)
      if (!cur) continue
      if (cur.entity_id !== r.entity_id || cur.role !== r.role) {
        kept.push(`${name || 'A new company'} was changed since on the vessel: it stays`)
        continue
      }
      plan.steps.push((d) => d.query('DELETE FROM vessel_assureds WHERE id = ?', [c.id]))
      lines.push(`${name} leaves the vessel`)
    } else if (!name) kept.push('A company of the vessel is no longer in the Directory')
    else {
      gone.push(r)
      if (await twin(r)) continue
      plan.steps.push((d) => insertRow(d, c.t, r))
      lines.push(`${name} is back on the vessel`)
    }
  }
  for (const c of of('vessel_assured_history'))
    if (
      !c.before &&
      gone.some((g) => g.entity_id === c.after?.entity_id && g.role === c.after.role)
    )
      plan.steps.push((d) => d.query('DELETE FROM vessel_assured_history WHERE id = ?', [c.id]))
  return plan
}

/** Only the columns the table still has */
async function insertRow(db: Db, t: string, r: Row): Promise<void> {
  const cols = (await rowsOf(db, `SHOW COLUMNS FROM ${t}`, []))
    .map((c) => String(c.Field))
    .filter((c) => c in r)
  await db.query(
    `INSERT INTO ${t} (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((c) => r[c])
  )
}

/** What is to be put back, and the action that is undone (null = before the app kept them) */
async function find(
  db: Db,
  t: UndoTarget
): Promise<{
  log: Log | null
  policy: Policy | null
  changes: Change[]
  vessel: [string, string]
}> {
  if (t.logId) {
    const [log] = await logs(db, "id = ? AND kind = 'sale'", [t.logId])
    if (!log) throw new Error('This sale was undone already')
    const [v] = await rowsOf(db, 'SELECT name FROM vessels WHERE id = ?', [log.vesselId])
    return { log, policy: null, changes: log.changes, vessel: [log.vesselId, String(v?.name)] }
  }
  const policy = await policyNow(db, t)
  if (!policy) throw new Error('The policy was not found')
  if (policy.status !== 'cancelled') throw new Error('This policy is not cancelled any more')
  const own = (c: Change): boolean =>
    cancels(c) && (c.id === policy.recordId || c.id === policy.docId)
  const [log] = (await logs(db, "vessel_id = ? AND kind <> 'deleted'", [policy.vesselId])).filter(
    (l) => l.changes.some(own)
  )
  const vessel: [string, string] = [policy.vesselId, policy.vesselName]
  if (log) return { log, policy, changes: log.changes, vessel }
  if (policy.docId && !policy.recordId)
    throw new Error('This policy was cancelled before the app kept what a cancellation changes')
  const cards = await rowsOf(
    db,
    "SELECT id FROM policy_blue_cards WHERE vessel_policy_id = ? AND policy_doc_id IS NULL AND status = 'cancelled'",
    [policy.recordId]
  )
  const owners = [String(policy.recordId)]
  return {
    log: null,
    policy,
    vessel,
    changes: [
      {
        t: 'vessel_dynamic_policies',
        id: String(policy.recordId),
        owners,
        before: { status: 'active' },
        after: { status: 'cancelled' }
      },
      ...cards.map((c) => ({
        t: 'policy_blue_cards',
        id: String(c.id),
        owners,
        before: { status: 'active' },
        after: { status: 'cancelled' }
      }))
    ]
  }
}

const mayUndo = (user: User, log: Log | null): boolean =>
  user.role === 'admin' || (!!log && log.madeBy === user.id)

export async function undoPreview(
  pool: Pool,
  user: User,
  t: UndoTarget,
  sent: Record<string, boolean>
): Promise<UndoPreview> {
  const { log, policy, changes, vessel } = await find(pool, t)
  // One policy of a sale: the sale itself stays
  const plan = await planOf(pool, log, changes, log?.kind === 'sale' ? policy : null, sent, '')
  return {
    vesselId: vessel[0],
    vesselName: vessel[1],
    kind: t.logId ? 'sale' : 'cancel',
    by: log?.byName || '',
    on: log?.on || '',
    allowed: mayUndo(user, log),
    policies: plan.policies.map((p) => ({
      key: p.key,
      recordId: p.recordId,
      docId: p.docId,
      label: p.label,
      typeCode: p.typeCode,
      cancelledOn: p.cancelledOn,
      signed: p.signed
    })),
    lines: plan.lines,
    kept: [...new Set(plan.kept)]
  }
}

/** Undo in the message right after it needs no reason */
const QUICK = 120

export async function undoNow(
  pool: Pool,
  user: User,
  t: UndoTarget,
  opts: { sent: Record<string, boolean>; reason: string; quick?: boolean }
): Promise<UndoResult & { lines: string[]; label: string; files: string[] }> {
  const conn = await pool.getConnection()
  try {
    // Reads see what another PC just undid, once its turn is over
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await conn.beginTransaction()
    const { vessel } = await find(conn, t)
    await conn.query('SELECT id FROM vessels WHERE id = ? FOR UPDATE', [vessel[0]])
    const { log, policy, changes } = await find(conn, t)
    if (!mayUndo(user, log))
      throw new Error(
        `Only an administrator${log?.byName ? ` or ${log.byName}` : ''} can put this back`
      )
    const quick = !!opts.quick && !!log && log.madeBy === user.id && log.age < QUICK
    if (!quick && !opts.reason) throw new Error('Give the reason')
    const only = log?.kind === 'sale' ? policy : null
    const plan = await planOf(conn, log, changes, only, opts.sent, opts.reason)
    if (!plan.steps.length) throw new Error('Nothing is left to put back: it was changed since')
    for (const step of plan.steps) await step(conn)
    if (log && !only)
      await conn.query(
        'UPDATE policy_undo SET undone_at = NOW(), undone_by = ?, undone_reason = ? WHERE id = ?',
        [user.username, opts.reason || null, log.id]
      )
    await conn.commit()
    return {
      vesselId: vessel[0],
      reinstate: plan.reinstate,
      files: plan.files,
      lines: plan.lines,
      label: policy?.label || `Sale of ${vessel[1]}`
    }
  } catch (e) {
    await conn.rollback().catch(() => {})
    throw e
  } finally {
    conn.release()
  }
}

/** The last sale recorded on the vessel that this user can undo */
export async function lastSale(
  pool: Pool,
  user: User,
  vesselId: string
): Promise<{ id: string; on: string } | null> {
  const [log] = await logs(pool, "vessel_id = ? AND kind = 'sale'", [vesselId])
  return log && mayUndo(user, log) ? { id: log.id, on: log.on } : null
}

export async function deletedPolicies(pool: Pool, vesselId: string): Promise<DeletedPolicy[]> {
  return (await logs(pool, "vessel_id = ? AND kind = 'deleted'", [vesselId])).map((l) => {
    const dates = l.changes
      .filter((c) => c.t === 'vessel_policy_values' && c.before?.value_date)
      .map((c) => String(c.before?.value_date).slice(0, 10))
      .sort()
    return {
      id: l.id,
      label: l.label,
      by: l.byName,
      on: l.on,
      period: dates.length > 1 ? `${show(dates[0])} to ${show(dates[dates.length - 1])}` : ''
    }
  })
}

/** Everything the deletion removed; a link to what is gone since is left out */
export async function restoreDeleted(
  pool: Pool,
  logId: string,
  username: string
): Promise<{ vesselId: string; label: string; recordId: string }> {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    await conn.query('SELECT id FROM policy_undo WHERE id = ? FOR UPDATE', [logId])
    const [log] = await logs(conn, "id = ? AND kind = 'deleted'", [logId])
    if (!log) throw new Error('This policy was restored already')
    const exists = async (t: string, id: Cell): Promise<boolean> =>
      !!id && (await rowsOf(conn, `SELECT id FROM ${t} WHERE id = ?`, [id])).length > 0
    let recordId = ''
    for (const c of log.changes) {
      if (!c.before) continue
      if (c.after) {
        // An endorsement of a policy of the app, that had lost its record
        for (const [col, v] of Object.entries(c.before))
          await conn.query(`UPDATE ${c.t} SET ${col} = ? WHERE id = ? AND ${col} IS NULL`, [
            v,
            c.id
          ])
        continue
      }
      const r = { ...c.before }
      if (c.t === 'vessel_dynamic_policies') {
        recordId = c.id
        for (const [col, t] of [
          ['policy_document_id', 'policy_documents'],
          ['expired_by_policy_document_id', 'policy_documents'],
          ['accepted_quotation_id', 'quotations']
        ])
          if (r[col] && !(await exists(t, r[col]))) r[col] = null
      }
      await insertRow(conn, c.t, r)
    }
    await conn.query('UPDATE policy_undo SET undone_at = NOW(), undone_by = ? WHERE id = ?', [
      username,
      logId
    ])
    await conn.commit()
    return { vesselId: log.vesselId, label: log.label, recordId }
  } catch (e) {
    await conn.rollback().catch(() => {})
    throw e
  } finally {
    conn.release()
  }
}
