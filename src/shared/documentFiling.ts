// Several files of one document type dropped together: joined into one PDF, or the newest kept as
// the document and the others in its history

export const canJoin = (path: string): boolean => /\.(?:pdf|jpe?g|png)$/i.test(path)
export const canPreview = (path: string): boolean => /\.(?:pdf|jpe?g|png|webp|gif|bmp)$/i.test(path)

export interface SameTypeFile {
  path: string
  /** YYYY-MM-DD, '' = none */
  expiry: string
  /** Its expiry is still being read */
  reading: boolean
}

/** The file with the latest expiry date, when every file has one and no other has the same */
export function latestFile(files: SameTypeFile[]): string | null {
  if (files.some((f) => !f.expiry)) return null
  const sorted = [...files].sort((a, b) => b.expiry.localeCompare(a.expiry))
  return sorted.length > 1 && sorted[0].expiry === sorted[1].expiry ? null : sorted[0].path
}

/**
 * What to do with them unless the user says otherwise. Reports are parts of one document: joined.
 * Others with an expiry date each are an old and a new one: the latest is kept. Without any date
 * they are joined too, except certificates. Null = the user has to choose.
 */
export function suggestSameType(typeName: string, files: SameTypeFile[]): 'join' | 'keep' | null {
  const join = files.every((f) => canJoin(f.path)) ? 'join' : null
  if (/report/i.test(typeName)) return join
  if (files.some((f) => f.reading)) return null
  if (latestFile(files)) return 'keep'
  return /certificate/i.test(typeName) || files.some((f) => f.expiry) ? null : join
}
