import { readdir } from 'fs/promises'
import { normalize, parse } from 'path'
import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { FolderOption, VesselFolderList, VesselFolderRow } from '../shared/vesselFolderRows'
import { policyBaseFolder, vesselFolderOf } from './documentsFolder'
import {
  clientFolders,
  commonRoot,
  folderNumbers,
  holdsPolicy,
  vesselFolderAbove,
  walkForVessels
} from './vesselFolders'
import { folderAnswers } from './wordPolicies'

/**
 * The folder of every vessel that has none yet: the one above its documents with its name, else
 * one with its name on the share. Nothing on the disk is changed.
 */

type Local = (p: string) => string

interface VesselPaths {
  id: string
  name: string
  imo: string
  insured: boolean
  policies: string
  documents: string
  /** The folders of its files, as stored, one per file */
  dirs: string[]
  /** The policy numbers that tell its folder */
  numbers: string[]
}

const YEAR_RE = /^((?:19|20)\d\d)(?:\s*-\s*\d+)?$/
/** Where the office keeps the risks that ended */
const ENDED_RE = /\bterminated\b/i
const AT_ONCE = 12

async function vesselPaths(pool: Pool): Promise<VesselPaths[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT v.id, v.name, v.imo_number, v.policy_folder, v.documents_folder, d.file_path,
            EXISTS (SELECT 1 FROM vessel_dynamic_policies p
                     WHERE p.vessel_id = v.id AND p.status = 'active') AS insured
       FROM vessels v
       LEFT JOIN vessel_documents d ON d.vessel_id = v.id AND d.file_path <> ''
      ORDER BY v.name, v.id`
  )
  const [policies] = await pool.query<RowDataPacket[]>(
    `SELECT p.vessel_id AS vesselId, COALESCE(p.policy_number, '') AS number, t.code,
            p.status = 'active' AS active,
            COALESCE((SELECT DATE_FORMAT(MAX(x.value_date), '%Y-%m-%d')
                        FROM vessel_policy_values x WHERE x.policy_id = p.id), '') AS end
       FROM vessel_dynamic_policies p JOIN policy_types t ON t.id = p.policy_type_id`
  )
  const cover = new Map<string, Parameters<typeof folderNumbers>[0]>()
  for (const p of policies)
    cover.set(p.vesselId, [
      ...(cover.get(p.vesselId) || []),
      { number: p.number, code: p.code || '', active: !!Number(p.active), end: p.end }
    ])
  const out = new Map<string, VesselPaths>()
  for (const r of rows) {
    const v: VesselPaths = out.get(r.id) || {
      id: r.id,
      name: r.name || '',
      imo: r.imo_number || '',
      insured: !!Number(r.insured),
      policies: r.policy_folder || '',
      documents: r.documents_folder || '',
      dirs: [],
      numbers: folderNumbers(cover.get(r.id) || [])
    }
    if (r.file_path) v.dirs.push(normalize(String(r.file_path)).replace(/[\\/][^\\/]*$/, ''))
    out.set(r.id, v)
  }
  return [...out.values()]
}

const low = (p: string): string => normalize(p).toLowerCase()

/** Its newest year folder (null = none); undefined = the folder is not there */
async function newestYear(folder: string): Promise<number | null | undefined> {
  const items = await readdir(folder, { withFileTypes: true }).catch(() => null)
  if (!items) return undefined
  const years = items.flatMap((e) => (e.isDirectory() && YEAR_RE.exec(e.name)?.[1]) || [])
  return years.length ? Math.max(...years.map(Number)) : null
}

async function inTurns<T>(list: T[], run: (x: T) => Promise<void>): Promise<void> {
  const queue = [...list]
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let x = queue.shift(); x !== undefined; x = queue.shift()) await run(x)
    })
  )
}

/** The folders a vessel has already, or its own above them */
const ownFolders = (v: VesselPaths): string[] =>
  [v.policies && policyBaseFolder(v.policies), v.documents && vesselFolderOf(v.documents)].filter(
    (d): d is string => !!d
  )

/** How many vessels each folder is set for or offered to */
function claims(vessels: VesselPaths[], rows: VesselFolderRow[]): Map<string, number> {
  const by = new Map<string, Set<string>>()
  const add = (folder: string, id: string): void => {
    by.set(low(folder), (by.get(low(folder)) || new Set()).add(id))
  }
  for (const v of vessels) for (const d of ownFolders(v)) add(d, v.id)
  for (const r of rows) for (const o of r.options) add(o.folder, r.vesselId)
  return new Map([...by].map(([k, ids]) => [k, ids.size]))
}

/** What is known of a folder besides its name; null = it is not there */
async function seen(
  here: string,
  v: VesselPaths
): Promise<Pick<FolderOption, 'year' | 'proven'> | null> {
  const year = await newestYear(here)
  return year === undefined ? null : { year, proven: await holdsPolicy(here, v.numbers) }
}

/** The one with its policy first, then the newest */
const byProof = (a: FolderOption, b: FolderOption): number =>
  Number(b.proven) - Number(a.proven) || (b.year || 0) - (a.year || 0) || b.files - a.files

function judge(row: VesselFolderRow, claimed: Map<string, number>, byName: boolean): void {
  const [one, second] = row.options
  const note = !one
    ? undefined
    : second
      ? 'several folders: choose one'
      : one.kind === 'other'
        ? 'its documents are here, but the folder has another name'
        : (claimed.get(low(one.folder)) || 0) > 1
          ? 'another vessel has this folder too'
          : ENDED_RE.test(one.folder)
            ? 'among the terminated risks'
            : one.proven
              ? undefined
              : byName
                ? 'found by its name only'
                : row.insured
                  ? 'its active policy is not in this folder'
                  : 'none of its policies is in this folder'
  row.note = note
  row.sure = !!one && !note
}

const rootOf = (vessels: VesselPaths[]): string | null => {
  const uses = vessels.flatMap((v) =>
    [v.policies, v.documents, ...v.dirs]
      .filter(Boolean)
      .map((dir) => ({ vesselId: v.id, vesselName: v.name, dir }))
  )
  return commonRoot([...clientFolders(uses).values()])
}

/** The vessels without a policy or documents folder, with the folders their documents tell */
export async function foldersToSet(pool: Pool, local: Local): Promise<VesselFolderList> {
  const vessels = await vesselPaths(pool)
  const open = vessels.filter((v) => !v.policies || !v.documents)
  const done = vessels.length - open.length
  const first = vessels.flatMap((v) => v.dirs)[0]
  const root = rootOf(vessels) || (first && parse(first).root)
  if (root && !(await folderAnswers(normalize(local(root)), 8000)))
    return { rows: [], done, away: true }

  // Documents of several vessels under it: a client's folder
  const shared = new Map<string, Set<string>>()
  for (const v of vessels)
    for (const d of new Set(v.dirs)) {
      const base = vesselFolderOf(d)
      if (base) shared.set(low(base), (shared.get(low(base)) || new Set()).add(v.id))
    }
  const rows: VesselFolderRow[] = []
  await inTurns(open, async (v) => {
    const found = new Map<string, FolderOption>()
    const add = (folder: string, kind: FolderOption['kind'], files: number): void => {
      const o = found.get(low(folder))
      if (o) o.files += files
      else
        found.set(low(folder), {
          folder: normalize(folder),
          files,
          year: null,
          kind,
          proven: false
        })
    }
    // One of the two is set already: the other follows it
    for (const d of ownFolders(v)) add(d, 'named', 0)
    const set = found.size > 0
    for (const d of v.dirs) {
      const own = vesselFolderAbove(d, v.name)
      if (own && (!set || found.has(low(own)))) add(own, 'named', 1)
    }
    if (found.size === 0)
      for (const d of v.dirs) {
        const base = vesselFolderOf(d)
        if (base && shared.get(low(base))!.size === 1) add(base, 'other', 1)
      }
    const options: FolderOption[] = []
    for (const o of found.values()) {
      const at = await seen(normalize(local(o.folder)), v)
      if (at) options.push({ ...o, ...at })
    }
    options.sort(byProof)
    rows.push({
      vesselId: v.id,
      vesselName: v.name,
      imo: v.imo,
      insured: v.insured,
      options: options.slice(0, 5),
      sure: false
    })
  })
  const claimed = claims(vessels, rows)
  for (const r of rows) judge(r, claimed, false)
  const order = new Map(vessels.map((v, i) => [v.id, i]))
  rows.sort((a, b) => order.get(a.vesselId)! - order.get(b.vesselId)!)
  return { rows, done }
}

/** The share looked through once for the vessels whose documents do not tell their folder.
 *  `stored` = a path of this PC as the office PC has it */
export async function searchVesselFolders(
  pool: Pool,
  ids: string[],
  local: Local,
  stored: Local
): Promise<{ rows: VesselFolderRow[]; complete: boolean }> {
  const vessels = await vesselPaths(pool)
  const wanted = vessels.filter((v) => ids.includes(v.id))
  const root = rootOf(vessels)
  if (!root || wanted.length === 0) return { rows: [], complete: !!root }
  const names = [...new Set(wanted.map((v) => v.name))]
  const { found, complete } = await walkForVessels(names, normalize(local(root)))
  const rows: VesselFolderRow[] = []
  await inTurns(wanted, async (v) => {
    const options: FolderOption[] = []
    for (const dir of (found.get(v.name) || []).slice(0, 5)) {
      const at = await seen(dir, v)
      if (at) options.push({ folder: stored(dir), files: 0, kind: 'named', ...at })
    }
    options.sort(byProof)
    if (options.length)
      rows.push({
        vesselId: v.id,
        vesselName: v.name,
        imo: v.imo,
        insured: v.insured,
        options,
        sure: false
      })
  })
  const claimed = claims(vessels, rows)
  for (const r of rows) judge(r, claimed, true)
  return { rows, complete }
}
