// Folders and files moved or renamed outside the app, found again (main/movedFiles.ts looks on the
// disk, main/mysql/movedFiles.ts corrects the records)

export interface FileOwner {
  kind: 'vessel' | 'entity'
  id: string
}

export interface MovedPath {
  from: string
  to: string
}

/** One correction of the saved paths, as it can be undone */
export interface FolderMove extends MovedPath {
  id: string
  isDir: boolean
  /** Records changed */
  count: number
  at: string
  by: string
}

/** Found by name or policy number only: a person says whether it is this one */
export interface MoveSuggestion {
  /** The folder that is gone; null = single files */
  from: string | null
  /** The folder they were found in */
  to: string
  why: 'policy' | 'name' | 'chosen' | 'undone'
  items: (MovedPath & { label: string })[]
}

export interface MissingFiles {
  /** The folder that is gone, or the one a single file is no longer in */
  folder: string
  folderGone: boolean
  files: { path: string; label: string }[]
}

export interface MovedFilesCheck {
  /** The share gave no answer: nothing was looked at */
  away?: boolean
  /** Corrected just now */
  moved: FolderMove[]
  suggestions: MoveSuggestion[]
  missing: MissingFiles[]
}

/** Enough of the saved files seen to know it is the office's disk (some were lost over the years) */
export const isMost = (seen: number, all: number): boolean => all > 0 && seen >= all * 0.6

/** One form for a path, to compare it: Windows does not tell A from a, nor / from \ */
export const pathKey = (p: string): string =>
  p
    .replace(/\//g, '\\')
    .replace(/(?!^)\\{2,}/g, '\\')
    .replace(/\\+$/, '')
    .toLowerCase()

/** Is it the folder itself or something in it? "C:\A 2" is not in "C:\A" */
export function isWithin(path: string, folder: string): boolean {
  const p = pathKey(path)
  const f = pathKey(folder)
  return p === f || p.startsWith(f + '\\')
}

/** The same path with the folder's new place in it */
export function movedPath(path: string, from: string, to: string): string {
  const clean = path.replace(/\//g, '\\').replace(/(?!^)\\{2,}/g, '\\')
  const rest = clean.slice(pathKey(from).length).replace(/^\\+|\\+$/g, '')
  const base = to.replace(/[\\/]+$/, '')
  return rest ? `${base}\\${rest}` : base
}

/** The folders between the office's folder and the path, the top one first; then the path itself */
export function chainOf(path: string, root: string): string[] {
  if (!isWithin(path, root)) return []
  const base = root.replace(/[\\/]+$/, '')
  const parts = movedPath(path, root, 'x').split('\\').slice(1)
  return parts.map((_, i) => [base, ...parts.slice(0, i + 1)].join('\\'))
}

/** The folder all of them are in */
export function commonFolder(paths: string[]): string {
  const [first = '', ...others] = paths.map((p) => p.split(/[\\/]/).slice(0, -1))
  if (!first) return ''
  let n = first.length
  for (const o of others) {
    let i = 0
    while (i < n && i < o.length && o[i].toLowerCase() === first[i].toLowerCase()) i++
    n = i
  }
  return first.slice(0, n).join('\\')
}
