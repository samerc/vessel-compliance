// Survey files sent through the API: the report, follow-up, evidence or endorsement itself.
// The API writes the file into a holding folder on the shared folder and queues a request;
// approving it in the app moves it to its folder and links it with the app's own functions.
// No Electron imports: the API server is plain Node. What needs the shared folder as the app
// sees it comes in as `disk`, which only the app gives.

import { createHash } from 'crypto'
import { constants, copyFileSync, existsSync, mkdirSync, unlinkSync } from 'fs'
import { readdir, readFile, stat } from 'fs/promises'
import { basename, dirname, extname, join, normalize } from 'path'
import type { MySQLAdapter } from '../mysql/adapter'
import type { ApiRequestRow } from '../../shared/types'
import { safeFileName } from '../../shared/signedScan'
import { normalizeImo } from '../../shared/vesselNumbers'
import { isIsoDate, type CheckResult } from './requests'

export const MAX_FILE = 25 * 1024 * 1024
export const HOLDING_FOLDER = '_Claude pending'
const EXTENSIONS = 'pdf jpg jpeg png doc docx xls xlsx txt zip mp4 mov'.split(' ')
const TYPES = ['report', 'followup', 'evidence', 'endorsement'] as const
type FileKind = (typeof TYPES)[number]
const LABEL: Record<FileKind, string> = {
  report: 'Survey report',
  followup: 'Follow-up report',
  evidence: 'Evidence',
  endorsement: 'Endorsement'
}

export interface FilePayload {
  imo: string
  code: string
  type: string
  date: string
  title: string
  items: string[]
  policyNumber: string
  endorsementNumber: string
  /** The sender's file name: only its extension is used */
  name: string
  size: number
  sha256: string
  /** Where the file waits; '' on a dry run */
  held: string
}

/** The shared folder as the app sees it. Paths given and returned are the stored form. */
export interface FileDisk {
  local: (stored: string) => string
  stored: (local: string) => string
  /** Folders of the vessel's folder that hold a file of this policy number */
  policyFolders: (vesselFolder: string, policyNumber: string) => string[]
}

export interface ResolvedFile {
  kind: 'file'
  type: FileKind
  vesselId: string
  vesselName: string
  surveyId: string
  defectIds: string[]
  year: string
  /** The folder it goes to (stored form); '' when the approver has to choose */
  folder: string
  fileName: string
  /** The same file already in the vessel's folders (stored form): linked instead of copied; '' = none */
  existing: string
  payload: FilePayload
}

export const sha256Of = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

const low = (s: string): string => s.trim().toLowerCase()
const plain = (s: string): string => low(s).replace(/[^a-z0-9]/g, '')
const extOf = (name: string): string => extname(name).slice(1).toLowerCase()

/** Why the bytes cannot be taken ('' = fine) */
export function fileProblem(name: string, data: Buffer): string {
  const ext = extOf(name)
  if (!EXTENSIONS.includes(ext))
    return `File type ".${ext}" is not accepted (${EXTENSIONS.join(', ')})`
  if (data.length === 0) return 'The file is empty'
  if (ext === 'pdf' && !data.subarray(0, 1024).includes('%PDF'))
    return 'This is not a readable PDF: the file is damaged'
  return ''
}

/**
 * A held file is only ever one the API wrote: its own folder, a random name, the size sent.
 * Cheap (nothing is read): for the list, which looks at every waiting file
 */
export async function heldPath(p: FilePayload, disk: FileDisk): Promise<string> {
  const path = normalize(disk.local(disk.stored(p.held)))
  const ok =
    basename(dirname(path)) === HOLDING_FOLDER &&
    /^[0-9a-f-]{36}\.[a-z0-9]+$/.test(basename(path)) &&
    extOf(path) === extOf(p.name)
  if (!ok) return ''
  const info = await stat(path).catch(() => null)
  return info?.size === p.size ? path : ''
}

/** The same and the same bytes: before it is opened, moved or removed */
export async function heldFile(p: FilePayload, disk: FileDisk): Promise<string> {
  const path = await heldPath(p, disk)
  if (!path) return ''
  return sha256Of(await readFile(path)) === p.sha256 ? path : ''
}

/** The first of the files that is these bytes, '' = none. Only one of the same size is read */
async function sameAs(p: FilePayload, paths: string[], disk: FileDisk): Promise<string> {
  for (const stored of new Set(paths)) {
    try {
      const path = disk.local(stored)
      if ((await stat(path)).size === p.size && sha256Of(await readFile(path)) === p.sha256)
        return stored
    } catch {
      /* gone or offline: nothing to compare with */
    }
  }
  return ''
}

/** Sizes of the files in a folder, kept a moment: every waiting file of a vessel looks there */
const listings = new Map<string, { at: number; files: Promise<[string, number][]> }>()
const LISTING_MS = 15_000

function filesIn(folder: string): Promise<[string, number][]> {
  const now = Date.now()
  for (const [k, l] of listings) if (now - l.at > LISTING_MS) listings.delete(k)
  const key = folder.toLowerCase()
  const known = listings.get(key)
  if (known) return known.files
  const files = readdir(folder, { withFileTypes: true })
    .then((all) =>
      Promise.all(
        all
          .filter((e) => e.isFile())
          .map(async (e): Promise<[string, number]> => {
            const info = await stat(join(folder, e.name)).catch(() => null)
            return [e.name, info ? info.size : -1]
          })
      )
    )
    .catch(() => []) // not there or offline: nothing to compare with
  listings.set(key, { at: now, files })
  return files
}

/** The same file (bytes and type) already in one of the folders, in their order; '' = none */
async function alreadyIn(p: FilePayload, folders: string[], disk: FileDisk): Promise<string> {
  for (const folder of new Map(folders.map((f) => [normalize(f).toLowerCase(), f])).values()) {
    const same = (await filesIn(disk.local(folder)))
      .filter(([name, size]) => size === p.size && extOf(name) === extOf(p.name))
      .map(([name]) => join(folder, name))
    const found = await sameAs(p, same, disk)
    if (found) return found
  }
  return ''
}

/** The year folders of a vessel's folder and those the app and the office file into */
async function yearFolders(vesselFolder: string, disk: FileDisk): Promise<string[]> {
  const all = await readdir(disk.local(vesselFolder), { withFileTypes: true }).catch(() => [])
  return all
    .filter((e) => e.isDirectory() && /^(19|20)\d\d(-\d+)?$/.test(e.name))
    .map((e) => join(vesselFolder, e.name))
    .sort()
    .reverse()
    .flatMap((y) => [y, join(y, 'PDF'), join(y, 'Survey'), join(y, 'Survey', 'Rectification')])
}

/** The folder named after the vessel above each stored folder; one answer, or none */
function vesselFolders(dirs: string[], vesselName: string): string[] {
  const found = new Map<string, string>()
  for (const d of dirs) {
    for (let dir = normalize(d); dirname(dir) !== dir; dir = dirname(dir))
      if (plain(basename(dir)) === plain(vesselName)) {
        found.set(dir.toLowerCase(), dir)
        break
      }
  }
  return [...found.values()]
}

const surveyFolder = (vesselFolder: string, year: string, type: FileKind): string =>
  join(vesselFolder, year, 'Survey', ...(type === 'evidence' ? ['Rectification'] : []))

/** PDFs of a policy sit in the PDF folder of its year folder, Word files in the year folder */
function inPolicyFolder(folder: string, ext: string): string {
  const base = basename(folder).toLowerCase() === 'pdf' ? dirname(folder) : folder
  return ext === 'pdf' ? join(base, 'PDF') : base
}

function buildName(p: FilePayload, type: FileKind, vesselName: string, surveyType: string): string {
  const parts =
    type === 'endorsement' && p.policyNumber
      ? [p.policyNumber, vesselName, `End ${p.endorsementNumber}`]
      : [
          vesselName,
          type === 'report'
            ? `${surveyType} Report`
            : type === 'followup'
              ? 'Follow-up Report'
              : type === 'endorsement'
                ? 'Survey Endorsement'
                : `${p.items.join(' ')} ${p.title}`.trim(),
          p.date
        ]
  return `${safeFileName(parts.join(' - '))}.${extOf(p.name)}`
}

const numbered = (name: string, n: number): string =>
  n < 2 ? name : `${basename(name, extname(name))} (${n})${extname(name)}`

interface SurveyRef {
  id: string
  date: string
  type: string
  items: Map<string, string>
}

async function findSurvey(
  db: MySQLAdapter,
  vesselId: string,
  code: string
): Promise<SurveyRef | null> {
  const s = (await db.getConditionSurveys(vesselId)).find(
    (x) => low(x.surveyCode || '') === low(code)
  )
  if (!s) return null
  const defects = await db.getSurveyDefects(s.id)
  const day = new Date(s.surveyDate)
  const two = (n: number): string => String(n).padStart(2, '0')
  return {
    id: s.id,
    date: `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`,
    type: s.surveyType || 'Condition Survey',
    items: new Map(defects.map((d) => [low(String(d.defectNumber)), d.id]))
  }
}

interface PendingSurvey {
  vesselName: string
  date: string
  type: string
  items: string[]
}

/** The survey of this vessel and code among those waiting for approval */
async function pendingSurvey(
  db: MySQLAdapter,
  imo: string,
  code: string
): Promise<PendingSurvey | null> {
  let found: PendingSurvey | null = null
  const all: string[] = []
  for (const x of await db.listApiRequests()) {
    if (x.kind !== 'survey' || x.status !== 'pending') continue
    const body = JSON.parse(x.payload) as { surveys?: Record<string, unknown>[] }
    for (const s of body.surveys || []) {
      if (normalizeImo(String(s.imo)) !== imo || low(String(s.code)) !== low(code)) continue
      const kind = low(String(s.kind || 'condition'))
      const items = ((s.defects || []) as { item?: unknown }[]).map((d) => String(d.item))
      all.push(...items)
      found = {
        vesselName: String(s.vesselName || '').toUpperCase(),
        date: String(s.date),
        type: `${kind.charAt(0).toUpperCase()}${kind.slice(1)} Survey`,
        items: all
      }
    }
  }
  return found
}

function readPayload(r: CheckResult, p: FilePayload): void {
  const error = (field: string, message: string): void => {
    r.errors.push({ field, message })
  }
  if (!p.imo) error('imo', 'Give the imo')
  if (!p.code) error('code', 'Give the survey code (S1...)')
  if (!(TYPES as readonly string[]).includes(p.type))
    error('type', `type is one of: ${TYPES.join(', ')}`)
  if (!isIsoDate(p.date)) error('date', 'date must be a date as YYYY-MM-DD')
  if (p.type === 'evidence' && !p.title) error('title', 'Give a short title for evidence')
  if (p.title.length > 100) error('title', 'title is longer than 100 characters')
  if (p.items.length > 0 && p.type !== 'evidence') error('items', 'items are for evidence only')
  if (p.items.length > 50) error('items', 'Up to 50 items')
  if (p.policyNumber.length > 100) error('policyNumber', 'policyNumber is too long')
  if (p.endorsementNumber && !/^\d{1,3}$/.test(p.endorsementNumber))
    error('endorsementNumber', 'endorsementNumber is a number')
  if (p.type === 'endorsement' && !p.policyNumber !== !p.endorsementNumber)
    error('endorsementNumber', 'Give policyNumber and endorsementNumber together, or neither')
  if (p.type !== 'endorsement' && (p.policyNumber || p.endorsementNumber))
    error('policyNumber', 'policyNumber and endorsementNumber are for an endorsement only')
}

export async function checkFile(
  db: MySQLAdapter,
  r: CheckResult,
  p: FilePayload,
  selfId?: string,
  disk?: FileDisk
): Promise<CheckResult> {
  readPayload(r, p)
  r.summary = `Survey file (${p.type}) for IMO ${p.imo}`
  if (r.errors.length > 0) return r
  const type = p.type as FileKind
  const imo = normalizeImo(p.imo)
  const error = (field: string, message: string): void => {
    r.errors.push({ field, message })
  }

  const vessel = await db.findVesselByNumber(imo, p.imo)
  const survey = vessel ? await findSurvey(db, vessel.id, p.code) : null
  const missing = p.items.filter((i) => !survey?.items.has(low(i)))
  const pending = !survey || missing.length ? await pendingSurvey(db, imo, p.code) : null
  if (!survey && !pending) {
    error('code', `No survey ${p.code} for IMO ${p.imo}, in the app or waiting`)
    return r
  }
  const unknown = missing.filter((i) => !pending?.items.some((x) => low(x) === low(i)))
  if (unknown.length) error('items', `Survey ${p.code} has no item ${unknown.join(', ')}`)
  r.waitsForSurvey = !survey || missing.length > 0

  const vesselName = vessel?.name || pending?.vesselName || `IMO ${p.imo}`
  const date = survey?.date || pending!.date
  const year = date.slice(0, 4)
  const fileName = buildName(p, type, vesselName, survey?.type || pending!.type)
  r.summary = `${vesselName} ${p.code}: ${fileName}`

  // The same bytes twice on one survey: among what was sent, then among what is attached
  const sent = (await db.listApiFileRequests()).some((x) => {
    if (x.id === selfId || x.status === 'rejected' || x.status === 'withdrawn') return false
    const o = JSON.parse(x.payload) as FilePayload
    return o.sha256 === p.sha256 && normalizeImo(o.imo) === imo && low(o.code) === low(p.code)
  })
  if (sent) error('file', 'This file was already sent for this survey')
  if (disk && survey) {
    const attached = (await db.getSurveyAttachments(survey.id)).map((a) => a.filePath)
    for (const id of survey.items.values())
      attached.push(...(await db.getDefectAttachments(id)).map((a) => a.filePath))
    if (await sameAs(p, attached, disk))
      error('file', 'This file is already attached to the survey')
  }

  // Where it goes
  let folder = ''
  let existing = ''
  if (vessel) {
    const known = await db.getVesselDocumentsFolder(vessel.id)
    const dirs = [...(known.folder ? [known.folder] : []), ...known.candidates]
    for (const s of await db.getConditionSurveys(vessel.id))
      dirs.push(...(await db.getSurveyAttachments(s.id)).map((a) => dirname(a.filePath)))
    const roots = vesselFolders(dirs, vessel.name).filter((f) => !disk || existsSync(disk.local(f)))
    const places: string[] = []
    if (type !== 'endorsement') {
      if (roots.length === 1) folder = surveyFolder(roots[0], year, type)
    } else if (p.policyNumber) {
      const holding = await db.getPolicyFoldersByNumber(vessel.id, p.policyNumber)
      if (disk) for (const root of roots) holding.push(...disk.policyFolders(root, p.policyNumber))
      const distinct = new Map(
        holding
          .map((f) => inPolicyFolder(normalize(f), extOf(p.name)))
          .filter((f) => !disk || existsSync(disk.local(dirname(f))))
          .map((f) => [f.toLowerCase(), f])
      )
      if (distinct.size === 1) folder = [...distinct.values()][0]
      places.push(...distinct.values())
    }
    // Already saved by the office: that file is linked, no second copy
    if (disk) {
      if (folder) places.unshift(folder)
      for (const root of roots) places.push(...(await yearFolders(root, disk)))
      existing = await alreadyIn(p, places, disk)
    }
  }
  if (existing)
    r.warnings.push("This file is already in the vessel's folder: it is linked there, not copied")
  else if (!folder) r.needsFolder = true

  let shownName = existing ? basename(existing) : fileName
  if (disk && folder && !existing)
    for (let n = 2; existsSync(join(disk.local(folder), shownName)); n++)
      shownName = numbered(fileName, n)

  if (disk && !(await heldPath(p, disk)))
    error('file', 'The file sent is gone or was changed: reject this')
  // The app's own file type settings: said on the card, not only when approving fails
  if (disk) {
    const allowed = await db.validateFileExtension(shownName)
    if (!allowed.valid) error('file', `${allowed.reason} (Settings, file types)`)
  }

  r.fields = [
    ['Vessel', vesselName],
    ['Survey', `${p.code} of ${date}`],
    ['File', LABEL[type]],
    ['Answers', p.items.join(', ')],
    ['Sent as', p.name],
    [
      'Size',
      p.size < 1024 * 1024
        ? `${Math.ceil(p.size / 1024)} KB`
        : `${(p.size / 1024 / 1024).toFixed(1)} MB`
    ],
    [
      'Folder',
      (existing ? dirname(existing) : folder) ||
        (type === 'endorsement' ? 'You choose the policy folder' : 'You choose the vessel folder')
    ],
    ['File name', shownName]
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value }))

  if (r.errors.length === 0 && !r.waitsForSurvey && vessel && survey)
    r.resolved = {
      kind: 'file',
      type,
      vesselId: vessel.id,
      vesselName: vessel.name,
      surveyId: survey.id,
      defectIds: p.items.map((i) => survey.items.get(low(i))!),
      year,
      folder,
      fileName,
      existing,
      payload: p
    }
  return r
}

/**
 * Copies the held file to its folder without overwriting, links it to the survey or its
 * defects, then removes the held one. The same file already there is linked instead of copied.
 * `chosen` = the folder the approver picked (stored form): then only that folder counts.
 */
export async function fileSurveyFile(
  db: MySQLAdapter,
  request: ApiRequestRow,
  f: ResolvedFile,
  disk: FileDisk,
  uploadedBy: string,
  chosen?: string
): Promise<string> {
  const source = await heldFile(f.payload, disk)
  if (!source) throw new Error('The file sent is gone or was changed')
  const folder = chosen
    ? f.type === 'endorsement'
      ? inPolicyFolder(chosen, extOf(f.payload.name))
      : surveyFolder(chosen, f.year, f.type)
    : f.folder
  // Read again now: it may have been changed, moved or removed since the check
  listings.clear()
  let existing = !chosen && f.existing ? await sameAs(f.payload, [f.existing], disk) : ''
  if (!existing && folder) existing = await alreadyIn(f.payload, [folder], disk)
  if (!existing && !folder) throw new Error('Choose the folder first')
  const allowed = await db.validateFileExtension(f.fileName)
  if (!allowed.valid) throw new Error(allowed.reason)

  // `target` = the copy made here, the only file that may be removed again
  let target = ''
  let name = existing ? basename(existing) : f.fileName
  if (!existing) mkdirSync(disk.local(folder), { recursive: true })
  for (let n = 2; !existing && !target; n++) {
    const path = join(disk.local(folder), name)
    try {
      copyFileSync(source, path, constants.COPYFILE_EXCL)
      target = path
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      name = numbered(f.fileName, n)
    }
  }

  const filePath = existing || join(folder, name)
  try {
    if (f.defectIds.length)
      for (const defectId of f.defectIds)
        await db.addDefectAttachment({ defectId, filePath, fileName: name, uploadedBy })
    else
      await db.addSurveyAttachment({
        surveyId: f.surveyId,
        filePath,
        fileName: name,
        fileType: f.type === 'report' || f.type === 'followup' ? 'report' : 'other',
        uploadedBy
      })
  } catch (err) {
    // A link already made keeps the copy: removing it would leave a dead link
    const linked = (await db.getSurveyAttachments(f.surveyId)).map((a) => a.filePath)
    for (const id of f.defectIds)
      linked.push(...(await db.getDefectAttachments(id)).map((a) => a.filePath))
    if (target && !linked.includes(filePath)) unlinkSync(target)
    throw err
  }
  try {
    unlinkSync(source)
  } catch (err) {
    console.error('Held API file not removed:', (err as NodeJS.ErrnoException).code)
  }
  console.log(`API request ${request.id} filed`)
  return name
}
