import { latestFile, suggestSameType, type SameTypeFile } from '../../../shared/documentFiling'
import type { DocFilingItem } from '../../../shared/types'

export interface SameTypeChoice {
  mode?: 'join' | 'keep'
  /** Paths in the order they are joined */
  order?: string[]
  /** The file kept as the document */
  current?: string
  expiry?: string
}

/** Files dropped together with one document type (of one vessel) */
export interface SameType {
  key: string
  title: string
  files: (SameTypeFile & { name: string })[]
  mode: 'join' | 'keep' | null
  /** The app's choice, not the user's */
  suggested: boolean
  current: string | null
  /** Why they were not filed */
  error?: string
  /** Of the joined file */
  expiry: string
}

/** The state of 2+ files of one type: the user's choice, else the app's suggestion */
export function sameTypeState(
  key: string,
  title: string,
  typeName: string,
  files: (SameTypeFile & { name: string })[],
  chose: SameTypeChoice = {}
): SameType {
  const at = (p: string): number => {
    const n = chose.order?.indexOf(p) ?? -1
    return n < 0 ? 1000 : n
  }
  const list = [...files].sort((x, y) => at(x.path) - at(y.path))
  const mode = chose.mode || suggestSameType(typeName, list)
  const dates = list.map((f) => f.expiry).filter(Boolean)
  return {
    key,
    title,
    files: list,
    mode,
    suggested: !chose.mode && !!mode,
    current: (list.some((f) => f.path === chose.current) && chose.current) || latestFile(list),
    expiry: chose.expiry ?? (dates.sort().pop() || '')
  }
}

export const sameTypeUndecided = (s: SameType): boolean =>
  !s.mode || (s.mode === 'keep' && !s.current)

/** What is filed for them: joined files as one, a kept file after its earlier ones */
export function sameTypeItems(s: SameType, documentTypeId: string): DocFilingItem[] {
  if (s.mode === 'join')
    return [
      {
        path: s.files[0].path,
        join: s.files.map((f) => f.path),
        documentTypeId,
        expiryDate: s.expiry || null
      }
    ]
  return [...s.files]
    .sort((x, y) =>
      x.path === s.current ? 1 : y.path === s.current ? -1 : x.expiry.localeCompare(y.expiry)
    )
    .map((f) => ({
      path: f.path,
      documentTypeId,
      expiryDate: f.expiry || null,
      earlier: f.path !== s.current
    }))
}
