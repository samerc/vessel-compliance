import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'path'
import { PDFDocument } from 'pdf-lib'
import { PDF_FOLDER, writeIntoFolder } from '../policyFolder'
import { appendTcToPdf, countPdfPages, removeTempFiles } from './DocxToPdfService'
import { safeFileName } from '../../shared/signedScan'
import type { ScanAddedFile, ScanFile, ScanJoined } from '../../shared/signedScan'

/** The PDFs in a scan folder, newest first */
export function listScans(folder: string): ScanFile[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.pdf$/i.test(e.name))
    .flatMap((e) => {
      try {
        const st = statSync(join(folder, e.name))
        return [{ name: e.name, size: st.size, modified: Math.round(st.mtimeMs) }]
      } catch {
        return [] // removed meanwhile
      }
    })
    .sort((a, b) => b.modified - a.modified)
}

/** The scan's path; refuses a name outside the folder and a file that is gone or was replaced */
export function scanPath(folder: string, scan: ScanFile): string {
  if (!scan?.name || basename(scan.name) !== scan.name || !/\.pdf$/i.test(scan.name))
    throw new Error('Invalid scan name')
  const p = join(folder, scan.name)
  if (!existsSync(p)) throw new Error(`${scan.name} is no longer in the scan folder`)
  const st = statSync(p)
  if (st.size !== scan.size || Math.round(st.mtimeMs) !== scan.modified)
    throw new Error(`${scan.name} was changed since it was opened. Retrieve it again.`)
  return p
}

/**
 * The scan with the added PDFs behind it. The scan window reads this and the save splits this: the
 * page numbers mean the same in both. A file changed since it was added is refused.
 */
export async function joinScan(
  scan: string,
  added: (Pick<ScanAddedFile, 'path'> & Partial<ScanAddedFile>)[]
): Promise<ScanJoined> {
  const first = readFileSync(scan)
  if (!added.length) return { data: new Uint8Array(first), added: [] }
  const load = async (data: Buffer, name: string): Promise<PDFDocument> => {
    try {
      return await PDFDocument.load(data)
    } catch (err) {
      throw new Error(
        `${name} could not be added: it is protected or damaged. Open it, print it to PDF, and add that file.`,
        { cause: err }
      )
    }
  }
  const out = await PDFDocument.create()
  const append = async (src: PDFDocument): Promise<number> => {
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page)
    return src.getPageCount()
  }
  let start = await append(await load(first, basename(scan)))
  const seen = new Set([resolve(scan).toLowerCase()])
  const files: ScanAddedFile[] = []
  for (const a of added) {
    const path = normalize(String(a?.path || ''))
    const name = basename(path)
    if (!isAbsolute(path) || !/\.pdf$/i.test(name)) throw new Error('Only PDF files can be added')
    const key = resolve(path).toLowerCase()
    if (seen.has(key)) throw new Error(`${name} is there already`)
    seen.add(key)
    if (!existsSync(path)) throw new Error(`${name} is no longer in ${dirname(path)}`)
    const st = statSync(path)
    const modified = Math.round(st.mtimeMs)
    if (a.size !== undefined && (a.size !== st.size || a.modified !== modified))
      throw new Error(`${name} was changed since it was added. Remove it and add it again.`)
    const pages = await append(await load(readFileSync(path), name))
    files.push({ path, name, size: st.size, modified, start, pages })
    start += pages
  }
  return { data: await out.save(), added: files }
}

const YEAR_FOLDER_RE = /^(?:19|20)\d\d(?:-\d+)?$/

export function holdsPolicyNumber(dir: string, number: string): boolean {
  const n = safeFileName(number).toLowerCase()
  if (!n) return false
  try {
    return readdirSync(dir, { withFileTypes: true }).some((e) => {
      const f = e.name.toLowerCase()
      return e.isFile() && f.startsWith(n) && !/[a-z0-9]/.test(f.charAt(n.length))
    })
  } catch {
    return false
  }
}

/**
 * The folder of a policy made outside the app, from the vessel's folder (`base`): the one that
 * already holds a file of this policy number (its Word file), else the folder of its year
 * (`byYear`), also when another policy is in it: the office keeps those of a year together. A year folder chosen by the user is kept. The files go to its
 * PDF folder, as the office does.
 */
export function resolveSignedFolder(
  chosen: string,
  policyNumber: string,
  year: number
): { folder: string; base: string; exists: boolean; byYear?: boolean } {
  const dir = normalize(chosen).replace(/[\\/]+$/, '')
  const inPdf = (d: string, base: string): { folder: string; base: string; exists: boolean } => {
    const folder = join(d, PDF_FOLDER)
    return { folder, base, exists: existsSync(folder) }
  }
  const isPdf = basename(dir).toLowerCase() === PDF_FOLDER.toLowerCase()
  const yearDir = isPdf ? dirname(dir) : dir
  if (YEAR_FOLDER_RE.test(basename(yearDir))) {
    if (!existsSync(dir)) throw new Error(`The folder ${dir} was not found`)
    return inPdf(yearDir, dirname(yearDir))
  }
  if (existsSync(dir)) {
    const years = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && YEAR_FOLDER_RE.test(e.name))
      .map((e) => join(dir, e.name))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    const own = [...years, dir].find(
      (d) =>
        holdsPolicyNumber(d, policyNumber) || holdsPolicyNumber(join(d, PDF_FOLDER), policyNumber)
    )
    if (own) return inPdf(own, dir)
  }
  if (!existsSync(dir)) throw new Error(`The folder ${dir} was not found`)
  return { ...inPdf(join(dir, String(year)), dir), byYear: true }
}

export async function pdfPageCount(data: Buffer): Promise<number> {
  try {
    return (await PDFDocument.load(data)).getPageCount()
  } catch (err) {
    throw new Error(
      'The scan could not be read: it is protected, damaged or still being written by the scanner.',
      { cause: err }
    )
  }
}

/** Every page of the scan is in exactly one part or left out */
export function assertPagesCovered(total: number, parts: number[][], leftOut: number[]): void {
  const all = [...parts.flat(), ...leftOut]
  if (
    all.some((p) => !Number.isInteger(p) || p < 0 || p >= total) ||
    new Set(all).size !== all.length ||
    all.length !== total ||
    parts.some((p) => p.length === 0)
  )
    throw new Error('Some pages of the scan have no document type. Check the split and try again.')
}

export interface BuiltPart {
  fileName: string
  data: Uint8Array
  pages: number
  tcPages: number
}

/** Splits the scan and adds the T&C behind the parts that have one. Nothing is written yet. */
export async function buildParts(
  scan: Buffer,
  parts: {
    fileName: string
    pages: number[]
    tc?: { docx: Buffer; pageCount: number; policyNumber: string; typeTitle: string } | null
  }[]
): Promise<BuiltPart[]> {
  const src = await PDFDocument.load(scan)
  const out: BuiltPart[] = []
  for (const [i, part] of parts.entries()) {
    const pdf = await PDFDocument.create()
    for (const page of await pdf.copyPages(src, part.pages)) pdf.addPage(page)
    let data = await pdf.save()
    let tcPages = 0
    if (part.tc) {
      const r = await appendTcToPdf(
        Buffer.from(data),
        part.tc.docx,
        tmpdir(),
        `signed_scan_${process.pid}_${Date.now()}_${i}`,
        part.tc.policyNumber,
        part.tc.typeTitle,
        part.tc.pageCount
      )
      try {
        data = new Uint8Array(readFileSync(r.pdfPath))
        tcPages = r.tcPages
      } finally {
        removeTempFiles(r.tempFiles)
      }
    }
    out.push({ fileName: part.fileName, data, pages: part.pages.length, tcPages })
  }
  return out
}

/** Writes the files and reads each one back; on any failure the ones already written are removed */
export async function writeParts(folder: string, built: BuiltPart[]): Promise<string[]> {
  const written: string[] = []
  try {
    for (const b of built) {
      const p = writeIntoFolder(folder, b.fileName, b.data)
      written.push(p)
      if ((await countPdfPages(p)) !== b.pages + b.tcPages)
        throw new Error(`${basename(p)} was not saved completely`)
    }
    return written
  } catch (err) {
    for (const p of written) {
      try {
        unlinkSync(p)
      } catch {
        /* left behind: the error below is what matters */
      }
    }
    throw err
  }
}
