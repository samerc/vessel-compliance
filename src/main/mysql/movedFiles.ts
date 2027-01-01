import { createHash, randomUUID } from 'crypto'
import { dirname, isAbsolute } from 'path'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'
import {
  chainOf,
  commonFolder,
  isMost,
  isWithin,
  movedPath,
  pathKey,
  type FileOwner,
  type FolderMove,
  type MissingFiles,
  type MovedFilesCheck,
  type MovedPath,
  type MoveSuggestion
} from '../../shared/movedFiles'
import {
  FolderFinder,
  identity,
  inTurns,
  placesIn,
  traceMoves,
  type PathForms,
  type SavedId
} from '../movedFiles'
import {
  clientFolders,
  commonRoot,
  findVesselFolders,
  folderNumbers,
  holdsPolicy,
  vesselFolderAbove,
  type FolderUse
} from '../vesselFolders'
import { vesselFolderOf } from '../documentsFolder'
import { folderAnswers } from '../wordPolicies'

// Every saved path of the app, corrected together when a folder moved: a client's folder holds
// the files of many vessels and companies. Only the records change, never the disk.

interface Source {
  table: string
  column: string
  /** Title for the user, SQL on x */
  label: string
  vessel?: string
  entity?: string
  /** A list of { path } in JSON */
  json?: boolean
  /** Corrected with the others, but nobody is told when it is missing */
  quiet?: boolean
  /** Made with the first file in it: no folder there yet is nothing missing */
  madeLater?: boolean
  /** Its updated_at is the user's last change: a path is none */
  stamped?: boolean
}

const ofPolicy = `(SELECT COALESCE(
  (SELECT p.vessel_id FROM vessel_dynamic_policies p WHERE p.id = x.vessel_policy_id),
  (SELECT d.vessel_id FROM policy_documents d WHERE d.id = x.policy_doc_id)))`
const SURVEY_LABEL = `CONCAT('Survey: ', COALESCE(x.file_name, 'file'))`

const SOURCES: Source[] = [
  { table: 'vessels', column: 'policy_folder', label: `'Policy folder'`, vessel: 'x.id' },
  {
    table: 'vessels',
    column: 'documents_folder',
    label: `'Documents folder'`,
    vessel: 'x.id',
    madeLater: true
  },
  {
    table: 'vessel_documents',
    column: 'file_path',
    label: `COALESCE((SELECT t.name FROM document_types t WHERE t.id = x.document_type_id),
      (SELECT c.name FROM vessel_custom_doc_types c WHERE c.id = x.document_type_id), 'Document')`,
    vessel: 'x.vessel_id'
  },
  {
    table: 'survey_attachments',
    column: 'file_path',
    label: SURVEY_LABEL,
    vessel: '(SELECT s.vessel_id FROM condition_surveys s WHERE s.id = x.survey_id)'
  },
  {
    table: 'defect_attachments',
    column: 'file_path',
    label: SURVEY_LABEL,
    vessel: `(SELECT s.vessel_id FROM survey_defects d JOIN condition_surveys s ON s.id = d.survey_id
      WHERE d.id = x.defect_id)`
  },
  {
    table: 'policy_documents',
    column: 'export_folder',
    label: `'Folder of a policy'`,
    vessel: 'x.vessel_id',
    stamped: true
  },
  {
    table: 'vessel_dynamic_policies',
    column: 'signed_folder',
    label: `CONCAT('Signed files of ', COALESCE(x.policy_number, 'a policy'))`,
    vessel: 'x.vessel_id',
    stamped: true
  },
  {
    table: 'policy_endorsements',
    column: 'file_path',
    label: `CONCAT('Endorsement No. ', x.endorsement_number)`,
    vessel: ofPolicy,
    stamped: true
  },
  {
    table: 'policy_endorsements',
    column: 'advice_files',
    label: `CONCAT('Advice of endorsement No. ', x.endorsement_number)`,
    vessel: ofPolicy,
    json: true,
    stamped: true
  },
  {
    table: 'policy_blue_cards',
    column: 'file_path',
    label: `CONCAT('Blue card ', COALESCE(x.card_number, x.card_type))`,
    vessel: ofPolicy
  },
  {
    table: 'war_declarations',
    column: 'file_path',
    label: `'War declaration'`,
    vessel: 'x.vessel_id'
  },
  {
    table: 'entity_documents',
    column: 'file_path',
    label: `COALESCE((SELECT t.name FROM entity_document_types t WHERE t.id = x.document_type_id),
      'Document')`,
    entity: 'x.entity_id'
  },
  ...[
    'passport_file_path',
    'certificate_of_incorporation_path',
    'articles_of_association_path',
    'kyc_file_path'
  ].map((column) => ({
    table: 'entities',
    column,
    label: `'Document'`,
    entity: 'x.id',
    quiet: true
  })),
  {
    table: 'document_history',
    column: 'file_path',
    label: `'Earlier file'`,
    vessel: `IF(x.owner_type = 'vessel', x.owner_id, NULL)`,
    entity: `IF(x.owner_type = 'entity', x.owner_id, NULL)`,
    quiet: true
  },
  { table: 'wiki_attachments', column: 'file_path', label: `'Wiki file'`, quiet: true }
]

/** One saved value: a path, or the list of paths in a JSON column */
interface Saved {
  source: Source
  id: string
  value: string
  paths: string[]
  label: string
  vesselId: string | null
  entityId: string | null
}

type Db = Pool | PoolConnection

/** Of a path key: paths are longer than an index allows */
const hashOf = (key: string): string => createHash('sha1').update(key).digest('hex')

const advices = (value: string): { path?: string }[] => {
  try {
    const list = JSON.parse(value)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

async function savedPaths(pool: Db, owner: FileOwner | null, forms: PathForms): Promise<Saved[]> {
  const all: Saved[] = []
  for (const source of SOURCES) {
    const who = owner && (owner.kind === 'vessel' ? source.vessel : source.entity)
    if (owner && !who) continue
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM (
         SELECT x.id, x.${source.column} AS value, ${source.label} AS label,
                ${source.vessel || 'NULL'} AS vesselId, ${source.entity || 'NULL'} AS entityId
           FROM ${source.table} x WHERE COALESCE(x.${source.column}, '') <> '') y
        ${owner ? `WHERE y.${owner.kind}Id = ?` : ''}`,
      owner ? [owner.id] : []
    )
    for (const r of rows) {
      const raw = source.json ? advices(r.value).map((a) => a.path || '') : [String(r.value)]
      // A path on one user's own disk says nothing to the others
      const paths = raw.filter((p) => isAbsolute(p) && isWithin(forms.stored(p), forms.root))
      if (paths.length) all.push({ ...(r as Saved), source, paths })
    }
  }
  return all
}

const storedKey = (p: string, forms: PathForms): string => pathKey(forms.stored(p))

async function savedIds(pool: Db, keys: string[]): Promise<Map<string, SavedId>> {
  const map = new Map<string, SavedId>()
  for (let i = 0; i < keys.length; i += 500) {
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT path, file_id, lost_at IS NOT NULL OR ignored_at IS NOT NULL AS lost FROM file_ids WHERE path_hash IN (?)',
      [keys.slice(i, i + 500).map(hashOf)]
    )
    for (const r of rows) map.set(pathKey(r.path), { id: r.file_id || '', lost: !!r.lost })
  }
  return map
}

/** What is there, with its ID. Only what is new or different is written */
async function rememberIds(
  pool: Db,
  there: { path: string; id: string }[],
  known?: Map<string, SavedId>
): Promise<void> {
  const before =
    known ||
    (await savedIds(
      pool,
      there.map((t) => pathKey(t.path))
    ))
  const rows = there
    .filter((t) => {
      const was = before.get(pathKey(t.path))
      return !was || was.id !== t.id || was.lost
    })
    .map((t) => [hashOf(pathKey(t.path)), t.path, t.id])
  for (let i = 0; i < rows.length; i += 500)
    await pool.query(
      `INSERT INTO file_ids (path_hash, path, file_id) VALUES ?
       ON DUPLICATE KEY UPDATE file_id = VALUES(file_id), lost_at = NULL, ignored_at = NULL`,
      [rows.slice(i, i + 500)]
    )
}

/** The folder on the share all the files are in: the one set for the office, else the usual one */
export async function officeRoot(pool: Pool, set: string): Promise<string | null> {
  if (set) return set.replace(/[\\/]+$/, '')
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT file_path AS p FROM vessel_documents WHERE COALESCE(file_path, '') <> ''"
  )
  const root = commonRoot(rows.map((r) => String(r.p)).filter((p) => isAbsolute(p)))
  // Files on the PC of whoever entered them are nobody's share
  return root && !/^[a-z]:\\users$/i.test(root) ? root : null
}

/** The office's disk, as it was when all IDs were saved. Another one at the same path (the PC of
 *  someone at home, a test folder) has none of the files, and must not say they are gone */
async function onOfficeDisk(pool: Pool, forms: PathForms): Promise<boolean> {
  const [[row]] = await pool.query<RowDataPacket[]>(
    'SELECT setting_value AS id FROM app_settings WHERE setting_key = ?',
    [ROOT_ID]
  )
  if (!row?.id) return false
  const now = await identity(forms.local(forms.root))
  return now.state === 'there' && now.id === row.id
}

const toMove = (r: RowDataPacket): FolderMove => ({
  id: r.id,
  from: r.from_path,
  to: r.to_path,
  isDir: !!r.is_dir,
  count: Number(r.changed),
  at: r.at,
  by: r.moved_by || ''
})
const MOVE_COLUMNS = `id, from_path, to_path, is_dir, changed, moved_by,
  DATE_FORMAT(moved_at, '%Y-%m-%d %H:%i') AS at`

const LOCK = 'vc_moved_files'
const ROOT_ID = 'file_ids_root'

export interface Corrected {
  move: FolderMove
  vesselIds: string[]
  entityIds: string[]
}

/** Writes the new paths into every record that has the old ones; null = there was nothing left to
 *  change (another PC did it) */
async function correct(
  pool: Pool,
  info: MovedPath & { dir: boolean; how: string; by: string },
  places: (saved: Saved[]) => Map<string, string>,
  forms: PathForms
): Promise<Corrected | null> {
  const conn = await pool.getConnection()
  try {
    // Two vessels of a client opened together: the second finds its paths corrected already
    const [[lock]] = await conn.query<RowDataPacket[]>('SELECT GET_LOCK(?, 30) AS got', [LOCK])
    if (Number(lock.got) !== 1) throw new Error('Another user is correcting folders: try again')
    await conn.beginTransaction()
    const all = await savedPaths(conn, null, forms)
    const to = places(all)
    const place = (p: string): string => to.get(storedKey(p, forms)) || p
    const changes: { table: string; column: string; id: string; from: string; to: string }[] = []
    const vessels = new Set<string>()
    const entities = new Set<string>()
    for (const s of all) {
      if (!s.paths.some((p) => to.has(storedKey(p, forms)))) continue
      const { table, column, stamped, json } = s.source
      const value = json
        ? JSON.stringify(advices(s.value).map((a) => (a.path ? { ...a, path: place(a.path) } : a)))
        : place(s.value)
      if (value === s.value) continue
      const [r] = await conn.query(
        `UPDATE ${table} SET ${column} = ?${stamped ? ', updated_at = updated_at' : ''}
          WHERE id = ? AND BINARY ${column} = ?`,
        [value, s.id, s.value]
      )
      if (!(r as { affectedRows: number }).affectedRows) continue
      changes.push({ table, column, id: s.id, from: s.value, to: value })
      if (s.vesselId) vessels.add(s.vesselId)
      if (s.entityId) entities.add(s.entityId)
    }
    if (!changes.length) {
      await conn.rollback()
      return null
    }
    const id = randomUUID()
    await conn.query(
      `INSERT INTO folder_moves
         (id, from_path, to_path, is_dir, how, owners, changed, changes, moved_by, moved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        id,
        info.from,
        info.to,
        info.dir,
        info.how,
        [...vessels, ...entities].join(','),
        changes.length,
        JSON.stringify(changes),
        info.by
      ]
    )
    const [[row]] = await conn.query<RowDataPacket[]>(
      `SELECT ${MOVE_COLUMNS} FROM folder_moves WHERE id = ?`,
      [id]
    )
    await conn.commit()
    // The files of the other vessels too, should the folder move again before they are opened
    void noteFiles(pool, [...to.values()], forms).catch(() => {})
    return { move: toMove(row), vesselIds: [...vessels], entityIds: [...entities] }
  } catch (err) {
    await conn.rollback().catch(() => {})
    throw err
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [LOCK]).catch(() => {})
    conn.release()
  }
}

/** Every path in the folder, with the new one in its place */
const allBelow =
  (from: string, to: string, forms: PathForms, only?: Set<string>) =>
  (saved: Saved[]): Map<string, string> => {
    const map = new Map<string, string>()
    for (const p of saved.flatMap((s) => s.paths)) {
      const path = forms.stored(p)
      if (isWithin(path, from) && (!only || only.has(pathKey(path))))
        map.set(pathKey(path), movedPath(path, from, to))
    }
    return map
  }

/** Of a folder that was made again at its old place: what is gone here and there in the new one */
async function wentAlong(
  pool: Pool,
  from: string,
  to: string,
  forms: PathForms
): Promise<Set<string>> {
  const keys = new Map<string, string>()
  for (const s of await savedPaths(pool, null, forms))
    for (const p of s.paths) {
      const path = forms.stored(p)
      if (isWithin(path, from)) keys.set(pathKey(path), path)
    }
  const only = new Set<string>()
  await inTurns(keys, async ([key, path]) => {
    if ((await identity(forms.local(path))).state !== 'gone') return
    if ((await identity(forms.local(movedPath(path, from, to)))).state === 'there') only.add(key)
  })
  return only
}

const finder = new FolderFinder()
/** What the search by name gave, for a while: a vessel is opened many times */
const askedLately = new Map<string, { at: number; list: MoveSuggestion[] }>()
const ASK_AGAIN_MS = 10 * 60_000
const ownerKey = (o: FileOwner): string => `${o.kind}:${o.id}`

/** The company and its beneficial owners, as its page shows them together */
async function ownersOf(pool: Pool, owner: FileOwner): Promise<FileOwner[]> {
  if (owner.kind === 'vessel') return [owner]
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT ubo_entity_id AS id FROM entity_ubos WHERE assured_entity_id = ?',
    [owner.id]
  )
  return [owner, ...rows.map((r): FileOwner => ({ kind: 'entity', id: r.id }))]
}

async function pathsOf(pool: Pool, owner: FileOwner, forms: PathForms): Promise<Saved[]> {
  const lists: Saved[] = []
  for (const o of await ownersOf(pool, owner)) lists.push(...(await savedPaths(pool, o, forms)))
  return lists
}

export async function checkMovedFiles(
  pool: Pool,
  owner: FileOwner,
  forms: PathForms,
  by: string,
  again = false
): Promise<{ result: MovedFilesCheck; corrected: Corrected[] }> {
  const corrected: Corrected[] = []
  const away = { result: { away: true, moved: [], suggestions: [], missing: [] }, corrected }
  const answers = async (): Promise<boolean> =>
    (await folderAnswers(forms.local(forms.root), 8000)) && onOfficeDisk(pool, forms)
  if (!(await answers())) return away
  const undone = new Set<string>()
  const [back] = await pool.query<RowDataPacket[]>(
    'SELECT from_path, to_path FROM folder_moves WHERE undone_at IS NOT NULL'
  )
  for (const r of back) undone.add(`${pathKey(r.from_path)}|${pathKey(r.to_path)}`)

  if (again) finder.forget()
  let saved: Saved[] = []
  let gone: string[] = []
  const refused = new Map<string, MovedPath>()
  // A file can have moved inside a folder that moved: found in the next round
  for (let round = 0; round < 3; round++) {
    saved = await pathsOf(pool, owner, forms)
    const paths = [
      ...new Map(saved.flatMap((s) => s.paths.map((p) => [storedKey(p, forms), forms.stored(p)])))
    ].map(([, p]) => p)
    if (!paths.length) return { result: { moved: [], suggestions: [], missing: [] }, corrected }
    const keys = [...new Set(paths.flatMap((p) => chainOf(p, forms.root)).map(pathKey))]
    const ids = await savedIds(pool, keys)
    if (again && !round) for (const i of ids.values()) i.lost = false
    const r = await traceMoves(paths, forms, ids, finder)
    // It went away meanwhile: everything would look gone
    if (r.gone.length && !(await answers())) return { ...away, corrected }
    gone = r.gone
    let changed = false
    for (const m of r.moves) {
      if (undone.has(`${pathKey(m.from)}|${pathKey(m.to)}`)) {
        refused.set(pathKey(m.from), m)
        continue
      }
      const only = m.whole ? undefined : await wentAlong(pool, m.from, m.to, forms)
      const done = await correct(
        pool,
        { ...m, how: 'id', by },
        allBelow(m.from, m.to, forms, only),
        forms
      )
      if (done) corrected.push(done)
      changed = true
    }
    if (r.lost.length)
      await pool.query(
        'UPDATE file_ids SET lost_at = NOW() WHERE path_hash IN (?) AND lost_at IS NULL',
        [r.lost.map(hashOf)]
      )
    // A moved folder's old ID goes on with its new path
    if (!changed) {
      await rememberIds(pool, r.there, ids)
      break
    }
  }

  const label = new Map<string, string>()
  for (const s of saved)
    if (!s.source.quiet) for (const p of s.paths) label.set(storedKey(p, forms), s.label || 'File')
  const [told] = gone.length
    ? await pool.query<RowDataPacket[]>(
        'SELECT path FROM file_ids WHERE path_hash IN (?) AND ignored_at IS NOT NULL',
        [gone.map((p) => hashOf(pathKey(p)))]
      )
    : [[]]
  for (const r of told) label.delete(pathKey(r.path))
  for (const p of saved.filter((s) => s.source.madeLater).flatMap((s) => s.paths)) {
    const vessel = vesselFolderOf(forms.stored(p))
    if (vessel && (await identity(forms.local(vessel))).state === 'there')
      label.delete(storedKey(p, forms))
  }
  const open = gone.filter((p) => label.has(pathKey(p)))

  const labelled = (m: MovedPath): MovedPath & { label: string } => ({
    ...m,
    label: label.get(pathKey(m.from)) || 'File'
  })
  const suggestions: MoveSuggestion[] = []
  for (const m of refused.values()) {
    const items = await placesIn(
      open.filter((p) => isWithin(p, m.from)),
      m.to,
      forms,
      m.from
    )
    if (items.length)
      suggestions.push({ from: m.from, to: m.to, why: 'undone', items: items.map(labelled) })
  }
  const taken = (p: string): boolean =>
    suggestions.some((s) => s.items.some((i) => pathKey(i.from) === pathKey(p)))
  const rest = open.filter((p) => !taken(p))
  if (rest.length) {
    const was = askedLately.get(ownerKey(owner))
    const list =
      !again && was && Date.now() - was.at < ASK_AGAIN_MS
        ? was.list
        : await searchByName(pool, owner, rest, forms)
    askedLately.set(ownerKey(owner), { at: was && list === was.list ? was.at : Date.now(), list })
    for (const s of list) {
      const items = s.items.filter((i) => rest.some((p) => pathKey(p) === pathKey(i.from)))
      if (items.length) suggestions.push({ ...s, items: items.map(labelled) })
    }
  }

  const missing = new Map<string, MissingFiles>()
  for (const p of open.filter((x) => !taken(x))) {
    const chain = chainOf(p, forms.root)
    let folder = ''
    for (const c of chain)
      if ((await identity(forms.local(c))).state === 'gone') {
        folder = c
        break
      }
    const folderGone = !!folder && pathKey(folder) !== pathKey(p)
    const at = folderGone ? folder : dirname(p)
    const m = missing.get(pathKey(at)) || { folder: at, folderGone, files: [] }
    m.files.push({ path: p, label: label.get(pathKey(p))! })
    missing.set(pathKey(at), m)
  }
  return {
    result: { moved: corrected.map((c) => c.move), suggestions, missing: [...missing.values()] },
    corrected
  }
}

/** Without an ID to go by: a folder with the vessel's name, files with the same name near by */
async function searchByName(
  pool: Pool,
  owner: FileOwner,
  gone: string[],
  forms: PathForms
): Promise<MoveSuggestion[]> {
  const list: MoveSuggestion[] = []
  const add = (s: Omit<MoveSuggestion, 'items'>, items: MovedPath[]): void => {
    if (items.length) list.push({ ...s, items: items.map((i) => ({ ...i, label: '' })) })
  }
  const byFolder = new Map<string, string[]>()
  let rest = gone
  if (owner.kind === 'vessel') {
    const [[vessel]] = await pool.query<RowDataPacket[]>('SELECT name FROM vessels WHERE id = ?', [
      owner.id
    ])
    rest = []
    for (const p of gone) {
      const own = vessel && vesselFolderAbove(p, vessel.name)
      if (own && (await identity(forms.local(own))).state === 'gone')
        byFolder.set(own, [...(byFolder.get(own) || []), p])
      else rest.push(p)
    }
    if (byFolder.size) {
      const [uses] = await pool.query<RowDataPacket[]>(
        `SELECT id AS vesselId, name AS vesselName, policy_folder AS dir FROM vessels
          WHERE COALESCE(policy_folder, '') <> ''`
      )
      const clients = [...new Set(clientFolders(uses as unknown as FolderUse[]).values())]
      const found = await findVesselFolders(
        vessel.name,
        clients.filter((c) => isWithin(forms.stored(c), forms.root)).map(forms.local),
        forms.local(forms.root),
        20_000
      )
      const [policies] = await pool.query<RowDataPacket[]>(
        `SELECT COALESCE(p.policy_number, '') AS number, t.code, p.status = 'active' AS active,
                COALESCE((SELECT DATE_FORMAT(MAX(x.value_date), '%Y-%m-%d')
                            FROM vessel_policy_values x WHERE x.policy_id = p.id), '') AS end
           FROM vessel_dynamic_policies p JOIN policy_types t ON t.id = p.policy_type_id
          WHERE p.vessel_id = ?`,
        [owner.id]
      )
      const numbers = folderNumbers(policies as Parameters<typeof folderNumbers>[0])
      for (const dir of found) {
        const why = (await holdsPolicy(dir, numbers)) ? 'policy' : 'name'
        for (const [from, files] of byFolder) {
          const to = forms.stored(dir)
          add({ from, to, why }, await placesIn(files, to, forms, from))
        }
      }
      // The one with its policy first
      list.sort((a, b) => Number(b.why === 'policy') - Number(a.why === 'policy'))
    }
  }
  // Single files: below the nearest folder that is still there
  const places = new Map<string, string[]>()
  for (const p of rest) {
    const there: string[] = []
    for (const c of chainOf(p, forms.root).slice(0, -1)) {
      if ((await identity(forms.local(c))).state !== 'there') break
      there.push(c)
    }
    const place = there[1]
    if (place) places.set(place, [...(places.get(place) || []), p])
  }
  for (const [place, files] of places) {
    const items = await placesIn(files, place, forms, place)
    if (items.length)
      add({ from: null, to: commonFolder(items.map((i) => i.to)), why: 'name' }, items)
  }
  return list
}

const NOT_THE_OFFICE = 'The office files cannot be seen from this PC'

/** A folder the user chose: which of the missing files are in it */
export async function lookInFolder(
  pool: Pool,
  owner: FileOwner,
  paths: string[],
  folder: string,
  forms: PathForms
): Promise<MoveSuggestion> {
  const to = forms.stored(folder)
  if (!(await onOfficeDisk(pool, forms))) throw new Error(NOT_THE_OFFICE)
  if (!isWithin(to, forms.root))
    throw new Error(`Choose a folder in ${forms.root}: the others cannot open files elsewhere`)
  const mine = new Map<string, string>()
  for (const s of await pathsOf(pool, owner, forms))
    for (const p of s.paths) mine.set(storedKey(p, forms), s.label || 'File')
  const wanted = paths.filter((p) => mine.has(pathKey(p)))
  // The folder that is gone is the one chosen now
  const gone = await topGone(wanted, forms)
  const items = new Map<string, MovedPath>()
  for (const from of [gone, null])
    for (const i of await placesIn(
      wanted.filter((p) => !items.has(pathKey(p)) && (!from || isWithin(p, from))),
      to,
      forms,
      from
    ))
      items.set(pathKey(i.from), i)
  return {
    from: null,
    to,
    why: 'chosen',
    items: [...items.values()].map((i) => ({ ...i, label: mine.get(pathKey(i.from)) || 'File' }))
  }
}

/** The vessel's folder or the one above the files that is no longer there */
async function topGone(paths: string[], forms: PathForms): Promise<string | null> {
  for (const c of chainOf(paths[0] || '', forms.root))
    if ((await identity(forms.local(c))).state === 'gone') return c
  return null
}

/** Confirmed by the user. Checked again: the screen only says which */
export async function applyMovedFiles(
  pool: Pool,
  owner: FileOwner,
  suggestion: MoveSuggestion,
  forms: PathForms,
  by: string
): Promise<Corrected | null> {
  if (!(await onOfficeDisk(pool, forms))) throw new Error(NOT_THE_OFFICE)
  const mine = new Set(
    (await pathsOf(pool, owner, forms)).flatMap((s) => s.paths.map((p) => storedKey(p, forms)))
  )
  const places = new Map<string, string>()
  for (const i of suggestion.items) {
    const to = forms.stored(i.to)
    if (!mine.has(pathKey(i.from)) || !isWithin(to, forms.root)) continue
    if ((await identity(forms.local(i.from))).state !== 'gone') continue
    if ((await identity(forms.local(to))).state === 'there') places.set(pathKey(i.from), to)
  }
  const { from, to } = suggestion
  // The files of others in the same folder went along
  const along =
    from && [...places.keys()].some((p) => isWithin(p, from))
      ? allBelow(from, to, forms, await wentAlong(pool, from, to, forms))
      : () => new Map<string, string>()
  const froms = suggestion.items.map((i) => i.from)
  const one = suggestion.items.length === 1 && !from
  return correct(
    pool,
    {
      from: from || (one ? froms[0] : commonFolder(froms)),
      to: one ? suggestion.items[0].to : to,
      dir: !one,
      how: suggestion.why,
      by
    },
    (saved) => new Map([...along(saved), ...places]),
    forms
  )
}

/** The user says they are gone: not told about again, unless they come back */
export async function ignoreMissing(
  pool: Pool,
  owner: FileOwner,
  paths: string[],
  forms: PathForms
): Promise<void> {
  const mine = new Map<string, string>()
  for (const s of await pathsOf(pool, owner, forms))
    for (const p of s.paths) mine.set(storedKey(p, forms), forms.stored(p))
  const rows = paths
    .filter((p) => mine.has(pathKey(p)))
    .map((p) => [hashOf(pathKey(p)), mine.get(pathKey(p)), new Date()])
  if (rows.length)
    await pool.query(
      `INSERT INTO file_ids (path_hash, path, ignored_at) VALUES ?
       ON DUPLICATE KEY UPDATE ignored_at = VALUES(ignored_at)`,
      [rows]
    )
}

export async function movesOf(pool: Pool, owner: FileOwner): Promise<FolderMove[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${MOVE_COLUMNS} FROM folder_moves
      WHERE undone_at IS NULL AND FIND_IN_SET(?, owners) ORDER BY moved_at DESC LIMIT 10`,
    [owner.id]
  )
  return rows.map(toMove)
}

/** The saved paths as they were before, except where they were changed again since */
export async function undoMove(pool: Pool, id: string, by: string): Promise<Corrected | null> {
  const conn = await pool.getConnection()
  try {
    await conn.query('SELECT GET_LOCK(?, 30)', [LOCK])
    await conn.beginTransaction()
    const [[row]] = await conn.query<RowDataPacket[]>(
      `SELECT ${MOVE_COLUMNS}, changes, owners FROM folder_moves
        WHERE id = ? AND undone_at IS NULL FOR UPDATE`,
      [id]
    )
    if (!row) {
      await conn.rollback()
      return null
    }
    let back = 0
    for (const c of JSON.parse(row.changes)) {
      const s = SOURCES.find((x) => x.table === c.table && x.column === c.column)
      if (!s) continue
      const [r] = await conn.query(
        `UPDATE ${s.table} SET ${s.column} = ?${s.stamped ? ', updated_at = updated_at' : ''}
          WHERE id = ? AND BINARY ${s.column} = ?`,
        [c.from, c.id, c.to]
      )
      back += (r as { affectedRows: number }).affectedRows
    }
    if (!back) throw new Error('It was moved again since: undo the last move first')
    await conn.query('UPDATE folder_moves SET undone_at = NOW(), undone_by = ? WHERE id = ?', [
      by,
      id
    ])
    await conn.commit()
    const owners = String(row.owners).split(',').filter(Boolean)
    const [vessels] = owners.length
      ? await pool.query<RowDataPacket[]>('SELECT id FROM vessels WHERE id IN (?)', [owners])
      : [[]]
    const vesselIds = vessels.map((v) => String(v.id))
    return {
      move: toMove(row),
      vesselIds,
      entityIds: owners.filter((o) => !vesselIds.includes(o))
    }
  } catch (err) {
    await conn.rollback().catch(() => {})
    throw err
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [LOCK]).catch(() => {})
    conn.release()
  }
}

/** Files the screens just saw, a new one among them: saved once per run of the app */
const noted = new Set<string>()
export async function noteFiles(pool: Pool, paths: string[], forms: PathForms): Promise<void> {
  const fresh = paths.filter(
    (p) => isAbsolute(p) && !noted.has(pathKey(p)) && isWithin(forms.stored(p), forms.root)
  )
  if (!fresh.length || !(await onOfficeDisk(pool, forms))) return
  const all = new Map(
    fresh.flatMap((p) => chainOf(forms.stored(p), forms.root)).map((p) => [pathKey(p), p])
  )
  const known = await savedIds(pool, [...all.keys()])
  const there: { path: string; id: string }[] = []
  // Only what is new: one that differs is looked into when its vessel is opened
  await inTurns(
    [...all].filter(([key]) => !known.has(key)),
    async ([, path]) => {
      const n = await identity(forms.local(path))
      if (n.state === 'there' && n.id) there.push({ path, id: n.id })
    }
  )
  await rememberIds(pool, there, known)
  for (const p of fresh) noted.add(pathKey(p))
}

/** Once, after the update, and again if the office gets another disk: the IDs of all files and
 *  folders in the records. Nothing is saved from a PC where most of the files are not */
export async function rememberAll(pool: Pool, forms: PathForms): Promise<boolean> {
  if (!(await folderAnswers(forms.local(forms.root), 8000))) return false
  if (await onOfficeDisk(pool, forms)) return true
  const all = new Map<string, string>()
  const saved = new Set<string>()
  for (const s of await savedPaths(pool, null, forms))
    for (const p of s.paths) {
      saved.add(storedKey(p, forms))
      for (const c of chainOf(forms.stored(p), forms.root)) all.set(pathKey(c), c)
    }
  const there: { path: string; id: string }[] = []
  await inTurns(all.values(), async (path) => {
    const n = await identity(forms.local(path))
    if (n.state === 'there' && n.id) there.push({ path, id: n.id })
  })
  const seen = there.filter((t) => saved.has(pathKey(t.path))).length
  const root = await identity(forms.local(forms.root))
  if (root.state !== 'there' || !root.id || !isMost(seen, saved.size)) return false
  await rememberIds(pool, there)
  await pool.query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [ROOT_ID, root.id]
  )
  return true
}
