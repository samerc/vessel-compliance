// Changes to records already in the app, sent through the API: a vessel's particulars, a condition
// survey, a defect's text. Every field comes as old value + new value and is refused when the old
// one is not what the app has, both when sent and when approved.
// No Electron imports: the API server is plain Node.

import type { MySQLAdapter } from '../mysql/adapter'
import type { Surveyor, Vessel } from '../../shared/types'
import { resolveParticulars, type ParticularsLists } from '../../shared/vesselParticulars'
import { imoWarning, normalizeImo, particularsProblem } from '../../shared/vesselNumbers'
import { isIsoDate, type CheckResult } from './requests'

export type EditKind = 'vesselEdit' | 'surveyEdit' | 'defectEdit'

export const VESSEL_EDIT_FIELDS = {
  name: 'Name',
  imoNumber: 'IMO number',
  registryNumber: 'Registry no.',
  flag: 'Flag',
  vesselType: 'Type',
  classification: 'Class',
  builtYear: 'Built',
  grossTonnage: 'Gross tonnage',
  callSign: 'Call sign'
}
const SURVEY_EDIT_FIELDS = {
  code: 'Code',
  date: 'Survey date',
  surveyor: 'Surveyor',
  place: 'Place',
  line: 'Cover line',
  reference: 'Reference',
  endorsementIssued: 'Endorsement issued'
}
const DEFECT_EDIT_FIELDS = { text: 'Text' }

/** The imported line saying the text is not the surveyor's: untrue once it is */
const GENERATED_LINE = /^Text auto-generated/

export type ResolvedEdit =
  | {
      kind: 'vesselEdit'
      vesselId: string
      vesselName: string
      updates: Record<string, string | number | null>
      /** Null = the class is not changed */
      societyIds: string[] | null
      /** Set when the name changes: the approver says rename or typo */
      newName: string
    }
  | {
      kind: 'surveyEdit'
      vesselId: string
      vesselName: string
      surveyId: string
      label: string
      updates: Record<string, string>
      newSurveyor: string
      endorsementIssued: boolean | null
      audit: [string, string, string][]
    }
  | {
      kind: 'defectEdit'
      vesselId: string
      vesselName: string
      surveyLabel: string
      defectId: string
      item: string
      text: string | null
      oldText: string
      /** The defect's notes without the auto-generated line; undefined = leave them */
      notes?: string
    }

type Obj = Record<string, unknown>
interface Change {
  from: unknown
  to: unknown
}

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
/** As compared: no difference between absent and empty, or between line endings */
const text = (v: unknown): string =>
  String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
const same = (a: unknown, b: unknown): boolean => text(a).toLowerCase() === text(b).toLowerCase()

/** The body: { id, changes: { field: { from, to } } } */
function readChanges(
  r: CheckResult,
  body: Obj,
  fields: Record<string, string>,
  extra: string[] = []
): { id: string; changes: [string, Change][] } | null {
  for (const key of Object.keys(body))
    if (!['id', 'changes', ...extra].includes(key))
      r.errors.push({ field: key, message: `Unknown field "${key}"` })
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) r.errors.push({ field: 'id', message: 'Give the id of the record' })
  const changes: [string, Change][] = []
  if (!isObj(body.changes) || Object.keys(body.changes).length === 0)
    r.errors.push({ field: 'changes', message: 'changes is an object: field -> { from, to }' })
  else
    for (const [name, c] of Object.entries(body.changes)) {
      const at = `changes.${name}`
      if (!(name in fields))
        r.errors.push({
          field: at,
          message: `"${name}" cannot be changed (${Object.keys(fields).join(', ')})`
        })
      else if (!isObj(c) || !('from' in c) || !('to' in c) || Object.keys(c).length !== 2)
        r.errors.push({ field: at, message: `${name} needs exactly "from" and "to"` })
      else if (
        [c.from, c.to].some(
          (v) => v !== null && !['string', 'number', 'boolean'].includes(typeof v)
        )
      )
        r.errors.push({ field: at, message: `${name}: from and to are text, a number or null` })
      else if (text(c.to).length > 5000)
        r.errors.push({ field: at, message: `${name} is too long` })
      else changes.push([name, c as unknown as Change])
    }
  return r.errors.length ? null : { id, changes }
}

/**
 * Whether a field is still to be changed. An error when the app has neither the old value nor the
 * new one; the new one already there is fine, so a half-finished approval can be approved again.
 */
function pendingChange(
  r: CheckResult,
  name: string,
  label: string,
  now: string,
  isFrom: boolean,
  isTo: boolean
): boolean {
  if (isTo) return false
  if (!isFrom)
    r.errors.push({
      field: `changes.${name}`,
      message: `${label} has changed in the app: it is now ${now ? `"${now}"` : 'empty'}`
    })
  return isFrom
}

/** A request that changes nothing is refused when sent, not when approved again */
function nothingLeft(r: CheckResult, count: number, selfId?: string): void {
  if (count > 0 || r.errors.length > 0) return
  if (selfId) r.warnings.push('The app already has these values')
  else r.errors.push({ field: 'changes', message: 'The app already has these values' })
}

const line = (label: string, from: string, to: string): string =>
  `${label}: ${from || '-'} -> ${to || '-'}`

// --- Vessel --------------------------------------------------------------------------

function classIds(value: string, lists: ParticularsLists): string | null {
  const x = resolveParticulars({ flag: '', vesselType: '', classification: value }, lists)
  return x.unmatched.classification ? null : [...x.classificationSocietyIds].sort().join()
}

async function checkVesselEdit(
  db: MySQLAdapter,
  r: CheckResult,
  body: Obj,
  selfId?: string
): Promise<void> {
  const sent = readChanges(r, body, VESSEL_EDIT_FIELDS)
  if (!sent) return
  const [vessel] = await db.getVessels([sent.id])
  if (!vessel) {
    r.errors.push({ field: 'id', message: 'No vessel with this id' })
    return
  }
  r.summary = `Change vessel ${vessel.name}`
  r.fields = [{ label: 'Vessel', value: vessel.name }]
  const [flags, types, societies, all] = await Promise.all([
    db.getFlagStates(),
    db.getVesselTypes(),
    db.getClassificationSocieties(),
    db.listApiRequests()
  ])
  const lists = { flags, types, societies }
  const flagName = flags.find((f) => f.id === vessel.flagStateId)?.name || ''
  const current: Record<string, string> = {
    name: vessel.name,
    imoNumber: text(vessel.imoNumber),
    registryNumber: text(vessel.registryNumber),
    flag: flagName,
    vesselType: text(vessel.vesselType),
    classification: text(vessel.classificationSociety),
    builtYear: text(vessel.builtYear),
    grossTonnage: text(vessel.grossTonnage),
    callSign: text(vessel.callSign)
  }
  const updates: Record<string, string | number | null> = {}
  let societyIds: string[] | null = null
  let newName = ''
  let count = 0

  for (const [name, c] of sent.changes) {
    const label = VESSEL_EDIT_FIELDS[name as keyof typeof VESSEL_EDIT_FIELDS]
    const field = `changes.${name}`
    const error = (message: string): void => {
      r.errors.push({ field, message })
    }
    const from = text(c.from)
    let to = text(c.to)
    const now = current[name]
    // Free text is compared exactly for the new value: correcting capitals only is a change
    let is: (v: string) => boolean = (v) => same(v, now)
    let isNew: ((v: string) => boolean) | null = ['registryNumber', 'callSign'].includes(name)
      ? (v) => v === text(now)
      : null
    if (name === 'name') {
      to = to.toUpperCase()
      isNew = (v) => v === now
    } else if (name === 'imoNumber') is = (v) => normalizeImo(v) === normalizeImo(now)
    else if (name === 'flag' || name === 'vesselType') {
      const id = (v: string): string | undefined => {
        const x = resolveParticulars(
          { flag: '', vesselType: '', classification: '', [name]: v },
          lists
        )
        return name === 'flag' ? x.flagStateId : x.vesselTypeId
      }
      const have = name === 'flag' ? vessel.flagStateId : vessel.vesselTypeId
      is = (v) => (v ? (have ? id(v) === have : same(v, now)) : !have && !now)
      if (to && !id(to)) error(`The ${label.toLowerCase()} "${to}" is not in the list`)
    } else if (name === 'classification') {
      const have = classIds(now, lists)
      is = (v) => same(v, now) || (!!v && !!have && classIds(v, lists) === have)
      if (to && classIds(to, lists) === null) error(`The class "${to}" is not in the list`)
    } else if (name === 'builtYear' || name === 'grossTonnage')
      is = (v) => (v && now ? Number(v) === Number(now) : v === now)

    if (!pendingChange(r, name, label, now, is(from), (isNew || is)(to))) continue
    count++
    r.changes.push(line(label, now, to))

    if (name === 'name') {
      if (!to) error('The vessel name cannot be empty')
      else if (to.length > 255) error('The name is too long')
      else updates.name = newName = to
      if (to && (await db.findVesselNamesakes(to)) > 0)
        r.warnings.push(`A vessel named ${to} is already in the app`)
    } else if (name === 'imoNumber') {
      const imo = normalizeImo(to)
      updates.imoNumber = imo
      const other = imo ? await db.findVesselByNumber(imo, '') : null
      if (other && other.id !== vessel.id)
        error(`IMO number ${imo} already belongs to ${other.name}`)
      if (imo && imoWarning(imo)) r.warnings.push(imoWarning(imo))
    } else if (name === 'registryNumber') {
      if (to.length > 50) error('The registry number is too long')
      updates.registryNumber = to || null
      const other = to ? await db.findVesselByNumber('', to) : null
      if (other && other.id !== vessel.id)
        r.warnings.push(`Registry number ${to} is also on ${other.name}`)
    } else if (name === 'flag')
      updates.flagStateId =
        resolveParticulars({ flag: to, vesselType: '', classification: '' }, lists).flagStateId ||
        null
    else if (name === 'vesselType') {
      updates.vesselTypeId =
        resolveParticulars({ flag: '', vesselType: to, classification: '' }, lists).vesselTypeId ||
        null
    } else if (name === 'classification') {
      const ids = resolveParticulars(
        { flag: '', vesselType: '', classification: to },
        lists
      ).classificationSocietyIds
      societyIds = ids
      // The same text the vessel page writes: abbreviations, IACS first
      updates.classificationSociety =
        societies
          .filter((s) => ids.includes(s.id))
          .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
          .map((s) => s.abbreviation || s.name)
          .join(' / ') || null
    } else if (name === 'builtYear' || name === 'grossTonnage') {
      const problem = particularsProblem(
        name === 'builtYear'
          ? { built: to, rebuilt: text(vessel.rebuiltYear) }
          : { grossTonnage: to }
      )
      if (problem) error(problem)
      updates[name] = to ? Number(to) : null
    } else if (name === 'callSign') {
      if (to.length > 50) error('The call sign is too long')
      updates.callSign = to || null
    }
  }

  const imoAfter = 'imoNumber' in updates ? String(updates.imoNumber) : current.imoNumber
  const registryAfter =
    'registryNumber' in updates ? text(updates.registryNumber) : current.registryNumber
  if (!imoAfter && !registryAfter)
    r.errors.push({
      field: 'changes.imoNumber',
      message: 'A vessel needs an IMO number or a registry number'
    })

  // Numbers that other waiting requests are about
  const numberChanged = 'imoNumber' in updates || 'registryNumber' in updates
  for (const x of all) {
    if (x.status !== 'pending' || x.id === selfId) continue
    const p = JSON.parse(x.payload) as Obj
    if (
      x.kind === 'vessel' &&
      numberChanged &&
      ((updates.imoNumber && normalizeImo(String(p.imoNumber ?? '')) === updates.imoNumber) ||
        (updates.registryNumber && same(p.registryNumber, updates.registryNumber)))
    )
      r.errors.push({
        field: 'changes.imoNumber',
        message: 'A new vessel with this number is waiting for approval'
      })
  }
  const oldImo = normalizeImo(current.imoNumber)
  const usesOld = (o: Obj): boolean => {
    const imo = normalizeImo(String(o.imo ?? o.imoNumber ?? ''))
    return (
      (!!oldImo && imo === oldImo) ||
      (!!current.registryNumber &&
        (same(o.registryNumber, current.registryNumber) || same(o.imo, current.registryNumber)))
    )
  }
  const stranded = all.some((x) => {
    if (x.status !== 'pending' || !['survey', 'policy', 'file'].includes(x.kind)) return false
    const p = JSON.parse(x.payload) as Obj
    return x.kind === 'survey' ? ((p.surveys as Obj[]) || []).some(usesOld) : usesOld(p)
  })
  if (numberChanged && stranded)
    r.warnings.push('Requests still waiting under the old number will no longer find the vessel')

  if (['name', 'flagStateId', 'classificationSociety'].some((k) => k in updates)) {
    const active = (await db.getVesselDynamicPolicies(vessel.id)).filter(
      (p) => p.status === 'active'
    )
    if (active.length)
      r.warnings.push(
        `Active policies may need an endorsement (approving here does not prepare one): ${active
          .map((p) => `${p.policyTypeName} ${p.policyNumber || ''}`.trim())
          .join(', ')}`
      )
  }
  nothingLeft(r, count, selfId)
  if (r.errors.length === 0)
    r.resolved = {
      kind: 'vesselEdit',
      vesselId: vessel.id,
      vesselName: vessel.name,
      updates,
      societyIds,
      newName
    }
}

// --- Condition survey -----------------------------------------------------------------

async function checkSurveyEdit(
  db: MySQLAdapter,
  r: CheckResult,
  body: Obj,
  selfId?: string
): Promise<void> {
  const sent = readChanges(r, body, SURVEY_EDIT_FIELDS)
  if (!sent) return
  const survey = await db.getSurveyForEdit(sent.id)
  if (!survey) {
    r.errors.push({ field: 'id', message: 'No survey with this id' })
    return
  }
  const label = `${survey.code || '(no code)'} of ${survey.date}`
  r.summary = `Change survey ${label}, ${survey.vesselName}`
  r.fields = [
    { label: 'Vessel', value: survey.vesselName },
    { label: 'Survey', value: label }
  ]
  const current: Record<string, string> = {
    code: survey.code,
    date: survey.date,
    surveyor: survey.surveyor,
    place: survey.place,
    line: survey.line,
    reference: survey.reference,
    endorsementIssued: survey.endorsementIssued ? 'true' : 'false'
  }
  const updates: Record<string, string> = {}
  const audit: [string, string, string][] = []
  let newSurveyor = ''
  let endorsementIssued: boolean | null = null
  let count = 0

  for (const [name, c] of sent.changes) {
    const title = SURVEY_EDIT_FIELDS[name as keyof typeof SURVEY_EDIT_FIELDS]
    const field = `changes.${name}`
    const error = (message: string): void => {
      r.errors.push({ field, message })
    }
    const now = current[name]
    let from = text(c.from)
    let to = text(c.to)
    if (name === 'endorsementIssued') {
      if (typeof c.to !== 'boolean') error('endorsementIssued is true or false')
      from = c.from === true ? 'true' : 'false'
      to = c.to === true ? 'true' : 'false'
    }
    let shown = to
    let surveyorId = ''
    if (name === 'surveyor' && to) {
      // Matched as the survey import does: the same name, else one that contains the other
      const all = await db.getSurveyors()
      const t = to.toLowerCase()
      const known =
        all.find((s) => s.companyName.toLowerCase() === t) ||
        all.find(
          (s) => s.companyName.toLowerCase().includes(t) || t.includes(s.companyName.toLowerCase())
        )
      surveyorId = known?.id || ''
      shown = known?.companyName || to
    }
    const isTo = ['place', 'line', 'reference'].includes(name)
      ? shown === text(now)
      : same(shown, now)
    if (!pendingChange(r, name, title, now, same(from, now), isTo)) continue
    count++

    if (name === 'code') {
      if (!to || to.length > 20) error('code is 1-20 characters')
      else if (await db.hasSurveyCode(survey.vesselId, to, survey.id))
        error(`${survey.vesselName} already has a survey ${to}`)
      else {
        const waiting = (await db.listApiRequests()).some(
          (x) =>
            x.kind === 'survey' &&
            x.status === 'pending' &&
            (JSON.parse(x.payload).surveys as Obj[] | undefined)?.some(
              (s) => same(s.code, to) && normalizeImo(String(s.imo)) === survey.vesselImo
            )
        )
        if (waiting)
          r.warnings.push(
            `A waiting request has survey ${to}: approve this change first, so it adds to this survey`
          )
      }
      updates.surveyCode = to
    } else if (name === 'date') {
      if (!isIsoDate(to)) error('date must be a date as YYYY-MM-DD')
      updates.surveyDate = to
    } else if (name === 'surveyor') {
      if (!to) error('The surveyor cannot be empty')
      else if (surveyorId) updates.surveyorId = surveyorId
      else {
        newSurveyor = to
        r.warnings.push(`New surveyor will be created: ${to}`)
      }
    } else if (name === 'place') {
      if (to.length > 255) error('place is too long')
      updates.location = to
    } else if (name === 'line') {
      if (to.length > 20) error('line is longer than 20 characters')
      updates.coverLine = to
    } else if (name === 'reference') {
      if (to.length > 100) error('reference is too long')
      updates.reference = to
    } else {
      endorsementIssued = to === 'true'
      if (!endorsementIssued) r.warnings.push('The endorsement reminder comes back in 2 days')
      shown = endorsementIssued ? 'yes' : 'no'
    }
    const was = name === 'endorsementIssued' ? (survey.endorsementIssued ? 'yes' : 'no') : now
    r.changes.push(line(title, was, shown))
    audit.push([`Survey ${updates.surveyCode || survey.code} ${title}`, was, shown])
  }
  nothingLeft(r, count, selfId)
  if (r.errors.length === 0)
    r.resolved = {
      kind: 'surveyEdit',
      vesselId: survey.vesselId,
      vesselName: survey.vesselName,
      surveyId: survey.id,
      label,
      updates,
      newSurveyor,
      endorsementIssued,
      audit
    }
}

// --- Defect text -----------------------------------------------------------------------

async function checkDefectEdit(
  db: MySQLAdapter,
  r: CheckResult,
  body: Obj,
  selfId?: string
): Promise<void> {
  const sent = readChanges(r, body, DEFECT_EDIT_FIELDS, ['surveyorWording'])
  if (body.surveyorWording !== undefined && typeof body.surveyorWording !== 'boolean')
    r.errors.push({ field: 'surveyorWording', message: 'surveyorWording is true or false' })
  if (!sent) return
  const defect = await db.getDefectForEdit(sent.id)
  if (!defect) {
    r.errors.push({ field: 'id', message: 'No defect with this id' })
    return
  }
  const surveyLabel = `${defect.surveyCode || '(no code)'} of ${defect.surveyDate}`
  r.summary = `Change the text of ${defect.item}, ${defect.vesselName} ${defect.surveyCode}`
  r.fields = [
    { label: 'Vessel', value: defect.vesselName },
    { label: 'Survey', value: surveyLabel },
    { label: 'Item', value: `${defect.item} (${defect.status})` }
  ]
  const [, c] = sent.changes[0]
  const now = text(defect.text)
  const to = text(c.to)
  let newText: string | null = null
  // Exactly, not ignoring case: capitals are part of the surveyor's wording
  if (pendingChange(r, 'text', 'The text', now, text(c.from) === now, to === now)) {
    if (!to) r.errors.push({ field: 'changes.text', message: 'The text cannot be empty' })
    newText = to
    r.changes.push(`${defect.item} text\nNow: ${now}\nNew: ${to}`)
  }
  let notes: string | undefined
  const lines = text(defect.notes).split('\n')
  if (body.surveyorWording === true && lines.some((l) => GENERATED_LINE.test(l.trim()))) {
    notes = lines.filter((l) => !GENERATED_LINE.test(l.trim())).join('\n')
    r.changes.push('The note "Text auto-generated, not the surveyor\'s wording" is removed')
  }
  nothingLeft(r, newText === null && notes === undefined ? 0 : 1, selfId)
  if (r.errors.length === 0)
    r.resolved = {
      kind: 'defectEdit',
      vesselId: defect.vesselId,
      vesselName: defect.vesselName,
      surveyLabel,
      defectId: defect.id,
      item: defect.item,
      text: newText,
      oldText: now,
      notes
    }
}

export async function checkEdit(
  db: MySQLAdapter,
  r: CheckResult,
  kind: EditKind,
  body: Obj,
  selfId?: string
): Promise<CheckResult> {
  r.summary = `Change (${kind.replace('Edit', '')})`
  if (kind === 'vesselEdit') await checkVesselEdit(db, r, body, selfId)
  else if (kind === 'surveyEdit') await checkSurveyEdit(db, r, body, selfId)
  else await checkDefectEdit(db, r, body, selfId)
  return r
}

/** Saves an approved change, in the app only */
export async function applyEdit(
  db: MySQLAdapter,
  edit: ResolvedEdit,
  by: string,
  audit: (vesselId: string, field: string, from: string | null, to: string) => Promise<void>,
  nameChange?: { kind: 'rename' | 'typo'; date?: string },
  sanctions: Partial<Vessel> = {}
): Promise<void> {
  if (edit.kind === 'vesselEdit') {
    if (edit.newName && !nameChange) throw new Error('Say whether it is a rename or a typo')
    const [vessel] = await db.getVessels([edit.vesselId])
    // A new name was checked against the sanctions lists; a confirmed status is never lowered
    const confirmed = ['SANCTIONED', 'MATCH'].includes(String(vessel?.ofacStatus))
    const ofac =
      edit.newName && !confirmed
        ? {
            ofacStatus: sanctions.ofacStatus,
            ofacMatchFound: sanctions.ofacMatchFound,
            ofacCheckedAt: sanctions.ofacCheckedAt
          }
        : {}
    // updateVessel writes the vessel's audit log and the name history itself
    await db.updateVessel(
      edit.vesselId,
      { ...edit.updates, ...ofac } as Partial<Vessel>,
      by,
      edit.newName ? nameChange : undefined
    )
    if (edit.societyIds) await db.setVesselClassifications(edit.vesselId, edit.societyIds)
    return
  }

  if (edit.kind === 'surveyEdit') {
    const updates = { ...edit.updates }
    if (edit.newSurveyor)
      updates.surveyorId = (
        await db.addSurveyor({ companyName: edit.newSurveyor, country: '' } as Omit<Surveyor, 'id'>)
      ).id
    await db.updateConditionSurvey(edit.surveyId, updates)
    if (edit.endorsementIssued !== null)
      await db.updateConditionSurveyEndorsement(edit.surveyId, edit.endorsementIssued)
    for (const [field, from, to] of edit.audit) await audit(edit.vesselId, field, from, to)
    return
  }

  await db.updateSurveyDefect(edit.defectId, {
    ...(edit.text !== null ? { description: edit.text } : {}),
    ...(edit.notes !== undefined ? { notes: edit.notes } : {})
  })
  if (edit.text !== null)
    await audit(edit.vesselId, `Defect ${edit.item} text`, edit.oldText, edit.text)
}
