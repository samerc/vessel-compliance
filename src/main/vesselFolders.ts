import { existsSync } from 'fs'
import { readdir } from 'fs/promises'
import { basename, dirname, join, normalize } from 'path'
import { vesselFolderOf } from './documentsFolder'

/**
 * Which folder on the share is a vessel's. The office keeps {root}\{client}\{vessel}, with a
 * fleet folder between them at times, and no list of them: the clients' folders are known from
 * the files the app holds.
 */

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/**
 * Is a folder with this name the vessel's? "Name", "MV Name", "Name ex Old", "Name (Old)",
 * "Client - Name". A former name alone does not count: the folder has its new one.
 */
export function isVesselFolderName(folder: string, vesselName: string): boolean {
  const wanted = plain(vesselName)
  if (!wanted) return false
  if (plain(folder) === wanted) return true
  const now = folder.split(/[\s(,-]+(?:ex|formerly)\b/i)[0]
  return [now, ...now.split(/\s+[-–—]+\s+|\s*[(,]/)]
    .map((s) => plain(s.replace(/^\s*M\s*[/.]?\s*[VTY]\b\.?\s+/i, '')))
    .includes(wanted)
}

const YEAR_FOLDER_RE = /^(?:19|20)\d\d(?:\s*-\s*\d+)?$/
/** Folders that are inside a vessel's folder */
const WITHIN_RE = /^(?:(?:19|20)\d\d(?:\s*-\s*\d+)?|documents)$/i

/** The vessel's folder above one of its files or folders; null = no folder has its name.
 *  Vessel\2026\Documents\Vessel is the outer one; without a year or Documents between them the
 *  inner one is taken, for a client with the vessel's name */
export function vesselFolderAbove(path: string, vesselName: string): string | null {
  let found: string | null = null
  let within = false
  for (let dir = normalize(path); dirname(dir) !== dir; dir = dirname(dir)) {
    if (WITHIN_RE.test(basename(dir))) within = true
    else if (isVesselFolderName(basename(dir), vesselName) && (!found || within)) {
      found = dir
      within = false
    }
  }
  return found
}

/** The policy numbers written in a text or file name: "P26990001 - Sample.doc", "P-26990001" */
export const policyNumbersIn = (text: string): string[] =>
  [...text.toUpperCase().matchAll(/(?<![A-Z])([A-Z])[\s-]?(2\d{6,9})(?!\d)/g)].map(
    (m) => m[1] + m[2]
  )

/** The numbers that tell a vessel's folder of today: its newest active policy, the P&I one when
 *  there is one (the office rule for a vessel in two folders); without an active one, its last */
export function folderNumbers(
  policies: { number: string; code: string; active: boolean; end: string }[]
): string[] {
  const active = policies.filter((p) => p.active)
  const open = active.length ? active : policies
  const pi = open.filter((p) => p.code === 'P')
  const list = pi.length ? pi : open
  const last = list
    .map((p) => p.end)
    .sort()
    .at(-1)
  return list.filter((p) => p.end === last).flatMap((p) => policyNumbersIn(p.number))
}

/** Is one of the numbers in a file name of the folder, its year folders or a folder in these? */
export async function holdsPolicy(folder: string, numbers: string[], below = 2): Promise<boolean> {
  if (!numbers.length) return false
  const items = await readdir(folder, { withFileTypes: true }).catch(() => [])
  if (items.some((e) => e.isFile() && policyNumbersIn(e.name).some((n) => numbers.includes(n))))
    return true
  if (!below) return false
  // The newest year first: most are found there
  const dirs = items.filter((e) => e.isDirectory()).map((e) => e.name)
  dirs.sort((a, b) =>
    (YEAR_FOLDER_RE.test(b) ? b : '').localeCompare(YEAR_FOLDER_RE.test(a) ? a : '')
  )
  for (const d of dirs) if (await holdsPolicy(join(folder, d), numbers, below - 1)) return true
  return false
}

export interface FolderUse {
  vesselId: string
  vesselName: string
  /** A folder of the vessel or one its documents are in, as stored */
  dir: string
}

/** The folder each vessel's own folder is in (its client's or fleet's), as stored */
export function clientFolders(uses: FolderUse[]): Map<string, string> {
  const seen = new Map<string, Map<string, number>>()
  for (const u of uses) {
    const own = vesselFolderAbove(u.dir, u.vesselName) || vesselFolderOf(u.dir)
    if (!own || dirname(own) === own) continue
    const m = seen.get(u.vesselId) || new Map<string, number>()
    m.set(dirname(own), (m.get(dirname(own)) || 0) + 1)
    seen.set(u.vesselId, m)
  }
  return new Map([...seen].map(([id, m]) => [id, [...m].sort((a, b) => b[1] - a[1])[0][0]]))
}

/** The folder most clients are in: C:\Files or \\server\share; null = too few to tell */
export function commonRoot(clients: string[]): string | null {
  const n = new Map<string, number>()
  for (const c of clients) {
    const top = /^(?:\\\\[^\\]+\\[^\\]+|[a-z]:\\[^\\]+)/i.exec(normalize(c))?.[0]
    if (top) n.set(top.toLowerCase(), (n.get(top.toLowerCase()) || 0) + 1)
  }
  const best = [...n].sort((a, b) => b[1] - a[1])[0]
  if (!best || best[1] < 3) return null
  const at = clients.map(normalize).find((c) => c.toLowerCase().startsWith(best[0]))
  return at ? at.slice(0, best[0].length) : null
}

/** Folders that hold files, never a vessel's folder */
const INSIDE_RE =
  /^(?:(?:19|20)\d\d\b.*|documents?|signed|pdf|policies|quotations?|surveys?|required docs?|\$.*|\..*)$/i
/** root\client\fleet\vessel */
const DEPTH = 3
const AT_ONCE = 12

/** The folders with the vessel's name, those in a client's folder already known first */
export async function findVesselFolders(
  vesselName: string,
  clients: string[],
  root: string | null,
  ms = 6000
): Promise<string[]> {
  const found = new Map<string, string>()
  const seen = new Set<string>()
  let over = false
  const look = async (dir: string, below: number): Promise<[string, number][]> => {
    const key = normalize(dir).toLowerCase()
    if (over || seen.has(key)) return []
    seen.add(key)
    const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const dirs = items.filter((e) => e.isDirectory()).map((e) => e.name)
    const next: [string, number][] = []
    for (const name of dirs) {
      const path = join(dir, name)
      if (isVesselFolderName(name, vesselName)) found.set(path.toLowerCase(), path)
      else if (below > 1 && !INSIDE_RE.test(name)) next.push([path, below - 1])
    }
    // A vessel's folder: nothing of another vessel is in it
    return dirs.some((d) => YEAR_FOLDER_RE.test(d)) ? [] : next
  }
  const walk = async (start: [string, number][]): Promise<void> => {
    let level = start
    while (level.length && !over) {
      const next: [string, number][] = []
      const queue = [...level]
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let at = queue.shift(); at && !over; at = queue.shift())
            next.push(...(await look(at[0], at[1])))
        })
      )
      level = next
    }
  }
  const search = async (): Promise<void> => {
    await walk(clients.map((c) => [c, 1]))
    // The known folders again, now with what is below them
    seen.clear()
    if (root) await walk([[root, DEPTH]])
  }
  let timer: NodeJS.Timeout | undefined
  // A share that is slow or down must not keep the user waiting
  await Promise.race([search(), new Promise((r) => (timer = setTimeout(r, ms)))])
  clearTimeout(timer)
  over = true
  return [...found.values()]
}

/** The folders of many vessels, the share looked through once. `complete` = all of it was seen */
export async function walkForVessels(
  names: string[],
  root: string,
  ms = 90_000
): Promise<{ found: Map<string, string[]>; complete: boolean }> {
  const found = new Map<string, string[]>()
  const until = Date.now() + ms
  let level: [string, number][] = [[root, DEPTH + 1]]
  while (level.length && Date.now() < until) {
    const next: [string, number][] = []
    const queue = level
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let at = queue.shift(); at && Date.now() < until; at = queue.shift()) {
          const [dir, below] = at
          const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
          const dirs = items.filter((e) => e.isDirectory()).map((e) => e.name)
          // A vessel's folder: nothing of another vessel is in it
          const inVessel = dirs.some((d) => YEAR_FOLDER_RE.test(d))
          for (const d of dirs) {
            const path = join(dir, d)
            const own = names.filter((n) => isVesselFolderName(d, n))
            for (const n of own) found.set(n, [...(found.get(n) || []), path])
            if (!own.length && !inVessel && below > 1 && !INSIDE_RE.test(d))
              next.push([path, below - 1])
          }
        }
      })
    )
    level = next
  }
  return { found, complete: Date.now() < until }
}

/** Clients' folders the vessel's new folder may belong in: those of its relations, most first */
export function relatedClientFolders(
  folders: Map<string, string>,
  relatedIds: string[],
  local: (p: string) => string
): string[] {
  const n = new Map<string, { dir: string; count: number }>()
  for (const id of relatedIds) {
    const dir = folders.get(id)
    if (!dir) continue
    const at = n.get(dir.toLowerCase()) || { dir, count: 0 }
    at.count++
    n.set(dir.toLowerCase(), at)
  }
  return [...n.values()]
    .sort((a, b) => b.count - a.count)
    .map((x) => normalize(local(x.dir)))
    .filter((d) => existsSync(d))
}
