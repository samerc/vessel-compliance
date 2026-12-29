import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { basename, extname, join } from 'path'

/**
 * Policy folders: the converter asks for a vessel's folder and the policy's exports are saved in
 * one folder per year inside it ({base}\2026), shared by all its policies of that year (user
 * 2026-12-29). Files are never overwritten: an existing name gets " (2)".
 */

/** The office keeps a policy's PDFs in this folder of its year folder, next to the Word files */
export const PDF_FOLDER = 'PDF'

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** The year folder exports would go to */
export function findYearFolder(base: string, year: number): { folder: string; exists: boolean } {
  if (!isDir(base)) throw new Error(`The folder ${base} was not found`)
  const folder = join(base, String(year))
  if (existsSync(folder) && !isDir(folder)) throw new Error(`${folder} is a file, not a folder`)
  return { folder, exists: existsSync(folder) }
}

/** Finds the year folder and creates it when it is new */
export function prepareYearFolder(base: string, year: number): string {
  const { folder, exists } = findYearFolder(base, year)
  if (!exists) mkdirSync(folder, { recursive: true })
  return folder
}

/** Where an export goes: a PDF into the PDF folder of the policy's folder, the rest next to it */
export function exportFolderFor(folder: string, fileName: string): string {
  if (extname(fileName).toLowerCase() !== '.pdf') return folder
  if (basename(folder).toLowerCase() === PDF_FOLDER.toLowerCase()) return folder
  const pdfs = join(folder, PDF_FOLDER)
  mkdirSync(pdfs, { recursive: true })
  return pdfs
}

/** Writes the file into the folder without asking; an existing name gets " (2)", " (3)"... */
export function writeIntoFolder(folder: string, fileName: string, data: Uint8Array): string {
  const name = basename(fileName).replace(/[<>:"/\\|?*]/g, '_')
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let target = join(folder, name)
  for (let n = 2; existsSync(target); n++) target = join(folder, `${stem} (${n})${ext}`)
  writeFileSync(target, Buffer.from(data))
  return target
}
