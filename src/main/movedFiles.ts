import type { Dirent } from 'fs'
import { readdir, stat } from 'fs/promises'
import { basename, dirname, join } from 'path'
import { chainOf, isWithin, movedPath, pathKey, type MovedPath } from '../shared/movedFiles'

/**
 * Where a folder or file went that was moved or renamed outside the app. Windows gives each one an
 * ID on its disk that stays the same then; a copy, or one on another disk, gets a new ID.
 */

export type Seen = { state: 'there'; id: string; dir: boolean } | { state: 'gone' | 'unknown' }

/** Saved when the path was last seen */
export interface SavedId {
  id: string
  /** Looked for everywhere and not found: not searched again each time */
  lost: boolean
}

/** Stored paths and those of this PC (the office share by its network name) */
export interface PathForms {
  root: string
  local: (stored: string) => string
  stored: (local: string) => string
}

/** Only what the disk says is not there counts as gone: a share that is off or closed to the user
 *  says nothing about its files */
export async function identity(path: string): Promise<Seen> {
  try {
    const s = await stat(path, { bigint: true })
    // The disk's number has 32 or 64 bits depending on how Windows was asked
    const disk = BigInt.asUintN(32, s.dev)
    return { state: 'there', id: s.ino ? `${disk}:${s.ino}` : '', dir: s.isDirectory() }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return { state: code === 'ENOENT' || code === 'ENOTDIR' ? 'gone' : 'unknown' }
  }
}

/** A few at a time: the disk work of the whole app shares four threads */
export async function inTurns<T>(
  list: Iterable<T>,
  run: (x: T) => Promise<void>,
  atOnce = 3
): Promise<void> {
  const queue = [...list]
  let at = 0
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (at < queue.length) await run(queue[at++])
    })
  )
}

/** A file, by its name: what is gone cannot be asked */
const FILE_RE = /\.\w{2,5}$/
const SKIP_RE = /^[$.]|^system volume information$/i
/** root\client\fleet\vessel\year */
const SHARE_DEPTH = 4
const KEEP_MS = 3 * 60_000

/** The folders seen while searching, by ID. One search of the share at a time, used by the next */
export class FolderFinder {
  private seen = new Map<string, string>()
  /** Searched for and not found, until when not again. `whole` = the share was seen to its end */
  private nowhere = new Map<string, { until: number; whole: boolean }>()
  private last: Promise<unknown> = Promise.resolve()

  /** What was found nowhere is searched for again */
  forget(): void {
    this.nowhere.clear()
  }

  /** `groups` = the IDs of the folders above one path: one of them is enough.
   *  `complete` = all of the share was seen, so what is not found is not there */
  async find(
    groups: string[][],
    near: string[],
    root: string,
    ms = 45_000
  ): Promise<{ found: Map<string, string>; complete: boolean }> {
    const run = this.last.then(() => this.search(groups, near, root, ms))
    this.last = run.catch(() => {})
    return run
  }

  private async search(
    groups: string[][],
    near: string[],
    root: string,
    ms: number
  ): Promise<{ found: Map<string, string>; complete: boolean }> {
    const found = new Map<string, string>()
    const wanted = new Set(groups.flat())
    for (const id of wanted) {
      const path = this.seen.get(id)
      const now = path ? await identity(path) : null
      if (path && now?.state === 'there' && now.id === id) found.set(id, path)
    }
    const until = Date.now() + ms
    const without = (): string[][] => groups.filter((g) => !g.some((id) => found.has(id)))
    const open = (): boolean =>
      without().some((g) => g.some((id) => (this.nowhere.get(id)?.until || 0) < Date.now()))
    for (const dir of near) await this.walk(dir, 3, wanted, found, open, until)
    const searched = open()
    if (searched) {
      const whole = await this.walk(root, SHARE_DEPTH, wanted, found, open, until)
      // A folder closed to this user, or a slow line: not again at each opening
      const next = { until: Date.now() + (whole ? KEEP_MS : 10 * 60_000), whole }
      for (const id of without().flat()) this.nowhere.set(id, next)
    }
    const complete = without().every((g) => g.every((id) => this.nowhere.get(id)?.whole))
    return { found, complete }
  }

  /** Level by level; true = all of it was seen */
  private async walk(
    start: string,
    depth: number,
    wanted: Set<string>,
    found: Map<string, string>,
    open: () => boolean,
    until: number
  ): Promise<boolean> {
    let level = [start]
    let whole = true
    for (let d = 0; d < depth && level.length && open(); d++) {
      const next: string[] = []
      await inTurns(level, async (dir) => {
        if (Date.now() > until) {
          whole = false
          return
        }
        let items: Dirent[]
        try {
          items = await readdir(dir, { withFileTypes: true })
        } catch {
          // Closed to this user: it may be in there
          whole = false
          return
        }
        for (const e of items) {
          // Links to folders elsewhere are no directories here
          if (!e.isDirectory() || SKIP_RE.test(e.name)) continue
          const path = join(dir, e.name)
          const now = await identity(path)
          if (now.state !== 'there' || !now.id) continue
          this.seen.set(now.id, path)
          if (wanted.has(now.id)) found.set(now.id, path)
          next.push(path)
        }
      })
      level = next
    }
    return whole
  }
}

/** The files in a folder and those below it */
export async function filesBelow(folder: string, depth = 5, most = 20_000): Promise<string[]> {
  const files: string[] = []
  let level = [folder]
  let n = 0
  for (let d = 0; d <= depth && level.length && n < most; d++) {
    const next: string[] = []
    await inTurns(level, async (dir) => {
      if (n >= most) return
      const items = await readdir(dir, { withFileTypes: true }).catch(() => [] as Dirent[])
      n += items.length
      for (const e of items)
        if (e.isDirectory()) next.push(join(dir, e.name))
        else if (e.isFile()) files.push(join(dir, e.name))
    })
    level = next
  }
  return files
}

export interface Traced {
  /** `whole` = the old folder is gone: everything in it moved along */
  moves: (MovedPath & { dir: boolean; whole: boolean })[]
  /** The stored paths that are gone, whether found or not */
  gone: string[]
  /** What is there: to be saved with its ID */
  there: { path: string; id: string; dir: boolean }[]
  /** Saved IDs found nowhere (path keys) */
  lost: string[]
}

/** Looks at the paths and, for those that are gone, finds where they went by their saved IDs */
export async function traceMoves(
  paths: string[],
  forms: PathForms,
  saved: Map<string, SavedId>,
  finder: FolderFinder
): Promise<Traced> {
  const now = new Map<string, Seen>()
  const chains = new Map<string, string[]>()
  for (const p of paths) chains.set(pathKey(p), chainOf(p, forms.root))
  const all = new Map<string, string>()
  for (const c of chains.values()) for (const p of c) all.set(pathKey(p), p)
  await inTurns(all, async ([key, p]) => {
    now.set(key, await identity(forms.local(p)))
  })
  const at = (p: string): Seen => now.get(pathKey(p)) || { state: 'unknown' }
  /** Gone, or another one stands in its place */
  const left = (p: string): string | null => {
    const s = saved.get(pathKey(p))
    const n = at(p)
    if (!s?.id || s.lost || n.state === 'unknown') return null
    if (n.state === 'there') return n.id && n.id !== s.id ? s.id : null
    return s.id
  }

  const gone = paths.filter((p) => at(p).state === 'gone')
  const moves = new Map<string, Traced['moves'][number]>()
  const lost: string[] = []
  const open: string[] = []
  let complete = true

  // The folders above them, all in one search
  const wanted = new Map<string, string>()
  const near = new Map<string, string>()
  const groups: string[][] = []
  for (const p of gone) {
    const group: string[] = []
    for (const c of chains.get(pathKey(p)) || []) {
      const id = left(c)
      const wasDir = pathKey(c) !== pathKey(p) || !FILE_RE.test(p)
      if (!id || !wasDir) continue
      wanted.set(pathKey(c), id)
      group.push(id)
      let up = dirname(c)
      while (at(up).state === 'gone' && isWithin(up, forms.root)) up = dirname(up)
      if (pathKey(up) !== pathKey(forms.root)) near.set(pathKey(up), forms.local(up))
    }
    if (group.length) groups.push(group)
  }
  let found = new Map<string, string>()
  if (wanted.size) {
    const r = await finder.find(groups, [...near.values()], forms.local(forms.root))
    found = r.found
    complete = r.complete
    if (complete)
      for (const g of groups)
        if (!g.some((id) => found.has(id)))
          for (const [key, id] of wanted) if (g.includes(id)) lost.push(key)
  }
  const proven = new Map<string, boolean>()
  for (const p of gone) {
    let done = false
    for (const c of chains.get(pathKey(p)) || []) {
      const key = pathKey(c)
      const spot = wanted.has(key) && found.get(wanted.get(key)!)
      if (!spot) continue
      const to = forms.stored(spot)
      if (pathKey(to) === key) continue
      if (!proven.has(key)) {
        // One of its files seen before must be in it
        const known = gone.filter((g) => isWithin(g, c) && saved.has(pathKey(g)))
        let sure = false
        for (const g of known.slice(0, 50)) {
          sure = (await identity(forms.local(movedPath(g, c, to)))).state === 'there'
          if (sure) break
        }
        proven.set(key, sure)
      }
      if (!proven.get(key)) continue
      const whole = at(c).state === 'gone'
      // The folder was made again: only what really went along
      if (!whole && (await identity(forms.local(movedPath(p, c, to)))).state !== 'there') continue
      moves.set(key, { from: c, to, dir: true, whole })
      done = true
      break
    }
    if (!done) open.push(p)
  }

  // Single files: in the vessel's folder, those with the same name first
  const byPlace = new Map<string, string[]>()
  for (const p of open) {
    if (!left(p) || !FILE_RE.test(p)) continue
    // Its folder may still turn up
    if (!complete && at(dirname(p)).state === 'gone') continue
    const dirs = (chains.get(pathKey(p)) || [])
      .slice(0, -1)
      .filter((c) => at(c).state === 'there' && !moves.has(pathKey(c)))
    const place = dirs[1] || dirs[0]
    if (place) byPlace.set(place, [...(byPlace.get(place) || []), p])
  }
  for (const [place, files] of byPlace) {
    const ids = new Map(files.map((f) => [left(f)!, f]))
    const names = new Set(files.map((f) => basename(f).toLowerCase()))
    const kinds = new Set(files.map((f) => f.split('.').pop()!.toLowerCase()))
    const list = await filesBelow(forms.local(place))
    const named = (f: string): boolean => names.has(basename(f).toLowerCase())
    const same = list
      .filter((f) => named(f) || kinds.has(f.split('.').pop()!.toLowerCase()))
      .sort((a, b) => Number(named(b)) - Number(named(a)))
      .slice(0, 3000)
    await inTurns(same, async (f) => {
      if (!ids.size) return
      const n = await identity(f)
      const from = n.state === 'there' && ids.get(n.id)
      if (!from || n.state !== 'there') return
      ids.delete(n.id)
      moves.set(pathKey(from), { from, to: forms.stored(f), dir: false, whole: true })
    })
    for (const f of ids.values()) lost.push(pathKey(f))
  }

  const there = [...all].flatMap(([key, path]) => {
    const n = now.get(key)
    if (n?.state !== 'there' || !n.id) return []
    // Still searched for: the new folder in its place must not take its ID over
    if (left(path) && n.dir && !complete) return []
    return [{ path, id: n.id, dir: n.dir }]
  })
  return { moves: [...moves.values()], gone, there, lost }
}

/** The places of these paths in a folder that took the place of `instead` (null = of any above
 *  them): the same below it, else the only file with that name */
export async function placesIn(
  paths: string[],
  to: string,
  forms: PathForms,
  instead: string | null = null
): Promise<MovedPath[]> {
  const out: MovedPath[] = []
  const left: string[] = []
  await inTurns(paths, async (p) => {
    for (const c of chainOf(p, forms.root)) {
      // A year folder is not the folder chosen, unless it was that one
      if (pathKey(c) === pathKey(p) && (!instead || pathKey(instead) !== pathKey(p))) break
      if (instead && !isWithin(c, instead)) continue
      const path = movedPath(p, c, to)
      if (pathKey(path) === pathKey(p)) continue
      if ((await identity(forms.local(path))).state !== 'there') continue
      out.push({ from: p, to: path })
      return
    }
    left.push(p)
  })
  const files = left.filter((p) => FILE_RE.test(p))
  if (files.length) {
    const byName = new Map<string, string[]>()
    for (const f of await filesBelow(forms.local(to))) {
      const name = basename(f).toLowerCase()
      byName.set(name, [...(byName.get(name) || []), f])
    }
    for (const p of files) {
      const hits = byName.get(basename(p).toLowerCase()) || []
      if (hits.length === 1) out.push({ from: p, to: forms.stored(hits[0]) })
    }
  }
  return out
}
