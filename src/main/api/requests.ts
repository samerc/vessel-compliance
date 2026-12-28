// What the API accepts (a new vessel, condition surveys, a vessel policy), how it is checked and
// how it is saved. The API server runs the check when a request arrives; the app runs the same
// check again when a user approves it, then saves with the adapter's own functions.
// No Electron imports: the API server is plain Node.

import type { MySQLAdapter } from '../mysql/adapter'
import type {
  ApiCheck,
  ApiRequestKind,
  ApiRequestRow,
  SurveyImportDefect,
  SurveyImportFile,
  SurveyImportSurvey,
  Vessel
} from '../../shared/types'
import {
  EMPTY_VESSEL_PARTICULARS,
  fleetByName,
  newVesselProblem,
  resolveParticulars,
  type VesselParticulars
} from '../../shared/vesselParticulars'
import { imoWarning, normalizeImo } from '../../shared/vesselNumbers'
import {
  checkFile,
  fileSurveyFile,
  type FileDisk,
  type FilePayload,
  type ResolvedFile
} from './files'
import { applyEdit, checkEdit, type EditKind, type ResolvedEdit } from './edits'
import { applyQuotation, checkQuotation, type ResolvedQuotation } from './quotations'

export const API_ACTOR = 'Claude'

/** A vessel that is waiting for approval: other requests may be for it */
interface PendingVessel {
  requestId: string
  imo: string
  registry: string
}

interface PolicyValue {
  characteristicId: string
  valueText?: string
  valueAmount?: number
  valueDate?: string
  valueBoolean?: boolean
}

type Resolved =
  | ResolvedFile
  | ResolvedEdit
  | ResolvedQuotation
  | {
      kind: 'vessel'
      vessel: Partial<Vessel> & {
        name: string
        imoNumber: string
        classificationSocietyIds?: string[]
      }
    }
  | { kind: 'survey'; file: SurveyImportFile }
  | {
      kind: 'policy'
      vesselName: string
      policy: {
        vesselId: string
        policyTypeId: string
        policyNumber?: string
        conditionId?: string
        status: 'active' | 'expired'
        currency: string
        brokerEntityId?: string
        customerEntityId?: string
        customerType?: 'broker' | 'direct'
        notes?: string
      }
      values: PolicyValue[]
    }

export interface CheckResult extends ApiCheck {
  summary: string
  /** Null while there are errors or the vessel is still waiting */
  resolved: Resolved | null
}

const emptyCheck = (): CheckResult => ({
  errors: [],
  fields: [],
  additions: [],
  changes: [],
  warnings: [],
  waitsForVessel: false,
  summary: '',
  resolved: null
})

// --- Reading the body ----------------------------------------------------------------

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

const low = (s: string): string => s.trim().toLowerCase()

/** Reports fields the endpoint does not have: a misspelled field must not be dropped silently */
function unknownFields(r: CheckResult, o: Obj, allowed: string[], at = ''): void {
  for (const key of Object.keys(o))
    if (!allowed.includes(key))
      r.errors.push({ field: `${at}${key}`, message: `Unknown field "${key}"` })
}

/** A text field: '' when left out; numbers are accepted for years, tonnage and numbers */
function str(r: CheckResult, o: Obj, key: string, max = 255, at = ''): string {
  const v = o[key]
  if (v === undefined || v === null) return ''
  if (typeof v !== 'string' && typeof v !== 'number') {
    r.errors.push({ field: `${at}${key}`, message: `${key} must be text` })
    return ''
  }
  const text = String(v).trim()
  if (text.length > max)
    r.errors.push({ field: `${at}${key}`, message: `${key} is longer than ${max} characters` })
  return text
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  const y = d.getUTCFullYear()
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && y >= 1950 && y <= 2100
}

const numberText = (imo: string, registry: string): string => imo || `registry no. ${registry}`

const sameVessel = (p: PendingVessel, imo: string, registry: string): boolean =>
  (!!imo && p.imo === imo) || (!!registry && low(p.registry) === low(registry))

async function pendingVessels(db: MySQLAdapter, exceptId?: string): Promise<PendingVessel[]> {
  const rows = await db.listApiRequests()
  return rows
    .filter((x) => x.kind === 'vessel' && x.status === 'pending' && x.id !== exceptId)
    .map((x) => {
      const p = JSON.parse(x.payload) as Obj
      return {
        requestId: x.id,
        imo: normalizeImo(String(p.imoNumber ?? '')),
        registry: String(p.registryNumber ?? '').trim()
      }
    })
}

// --- Vessel --------------------------------------------------------------------------

async function checkVessel(db: MySQLAdapter, body: Obj, selfId?: string): Promise<CheckResult> {
  const r = emptyCheck()
  unknownFields(r, body, [...Object.keys(EMPTY_VESSEL_PARTICULARS), 'fleet'])
  const v: VesselParticulars = { ...EMPTY_VESSEL_PARTICULARS }
  for (const key of Object.keys(v) as (keyof VesselParticulars)[]) v[key] = str(r, body, key)
  v.name = v.name.toUpperCase()
  v.imoNumber = normalizeImo(v.imoNumber)
  const fleetText = str(r, body, 'fleet')
  r.summary = `New vessel ${v.name || '(no name)'}`

  const [flags, types, societies, fleets] = await Promise.all([
    db.getFlagStates(),
    db.getVesselTypes(),
    db.getClassificationSocieties(),
    db.getFleets()
  ])
  const lists = { flags, types, societies }
  const problem = newVesselProblem(v, lists, fleetText, fleets)
  if (problem) r.errors.push(problem)

  const existing = await db.findVesselByNumber(v.imoNumber, '')
  if (existing)
    r.errors.push({
      field: 'imoNumber',
      message: `IMO number ${v.imoNumber} already belongs to ${existing.name}${existing.isActive ? '' : ' (inactive)'}`
    })
  if ((await pendingVessels(db, selfId)).some((p) => sameVessel(p, v.imoNumber, v.registryNumber)))
    r.errors.push({
      field: 'imoNumber',
      message: 'A vessel with this number is already waiting for approval'
    })
  const sameRegistry = await db.findVesselByNumber('', v.registryNumber)
  if (sameRegistry && !v.imoNumber)
    r.errors.push({
      field: 'registryNumber',
      message: `Registry number ${v.registryNumber} already belongs to ${sameRegistry.name}`
    })
  else if (sameRegistry)
    r.warnings.push(`Registry number ${v.registryNumber} is also on ${sameRegistry.name}`)
  if (v.name && (await db.findVesselNamesakes(v.name)) > 0)
    r.warnings.push(`A vessel named ${v.name} is already in the app`)
  if (imoWarning(v.imoNumber)) r.warnings.push(imoWarning(v.imoNumber))

  const links = resolveParticulars(v, lists)
  const fleet = fleetByName(fleets, fleetText)
  r.fields = [
    ['Name', v.name],
    ['IMO number', v.imoNumber],
    ['Registry no.', v.registryNumber],
    ['Flag', flags.find((f) => f.id === links.flagStateId)?.name || ''],
    ['Type', types.find((t) => t.id === links.vesselTypeId)?.name || ''],
    [
      'Class',
      societies
        .filter((s) => links.classificationSocietyIds.includes(s.id))
        .map((s) => s.name)
        .join(', ')
    ],
    ['Built', v.builtYear],
    ['Rebuilt', v.rebuiltYear],
    ['Gross tonnage', v.grossTonnage],
    ['Call sign', v.callSign],
    ['Fleet', fleet?.name || '']
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value }))

  if (r.errors.length === 0)
    r.resolved = {
      kind: 'vessel',
      vessel: {
        name: v.name,
        imoNumber: v.imoNumber,
        registryNumber: v.registryNumber || undefined,
        fleetId: fleet?.id,
        flagStateId: links.flagStateId,
        vesselTypeId: links.vesselTypeId,
        classificationSocietyIds: links.classificationSocietyIds,
        builtYear: v.builtYear ? Number(v.builtYear) : undefined,
        rebuiltYear: v.rebuiltYear ? Number(v.rebuiltYear) : undefined,
        grossTonnage: v.grossTonnage ? Number(v.grossTonnage) : undefined,
        callSign: v.callSign || undefined,
        isActive: true
      }
    }
  return r
}

// --- Condition surveys ---------------------------------------------------------------

const SURVEY_FIELDS = [
  'imo',
  'vesselName',
  'code',
  'date',
  'kind',
  'surveyor',
  'place',
  'line',
  'reference',
  'defects'
]

// Sent for every defect, null or "" when there is nothing: on a defect already in the app they
// replace what is there, so leaving one out by mistake must not clear it
const DEFECT_REQUIRED = [
  'item',
  'text',
  'status',
  'due',
  'lastUpdate',
  'lastUpdateBy',
  'lastNote',
  'history'
]

const DEFECT_FIELDS = [
  ...DEFECT_REQUIRED,
  'reportRef',
  'area',
  'notSurveyed',
  'generated',
  'reservation',
  'dueCondition'
]

function optionalDate(r: CheckResult, o: Obj, key: string, at: string): string | null {
  const v = str(r, o, key, 10, at)
  if (v && !isIsoDate(v))
    r.errors.push({ field: `${at}${key}`, message: `${key} must be a date as YYYY-MM-DD` })
  return v || null
}

function readDefect(r: CheckResult, o: unknown, at: string): SurveyImportDefect | null {
  if (!isObj(o)) {
    r.errors.push({ field: at, message: 'A defect must be an object' })
    return null
  }
  const a = `${at}.`
  unknownFields(r, o, DEFECT_FIELDS, a)
  for (const key of DEFECT_REQUIRED)
    if (!(key in o))
      r.errors.push({ field: `${a}${key}`, message: `${key} is missing (null or "" if none)` })
  const status = str(r, o, 'status', 10, a).toUpperCase()
  if (status !== 'OPEN' && status !== 'CLOSED')
    r.errors.push({ field: `${a}status`, message: 'status must be OPEN or CLOSED' })
  const d: SurveyImportDefect = {
    item: str(r, o, 'item', 50, a),
    text: str(r, o, 'text', 5000, a),
    status: status === 'CLOSED' ? 'CLOSED' : 'OPEN',
    due: optionalDate(r, o, 'due', a),
    lastUpdate: optionalDate(r, o, 'lastUpdate', a),
    lastUpdateBy: str(r, o, 'lastUpdateBy', 100, a),
    lastNote: str(r, o, 'lastNote', 5000, a),
    history: str(r, o, 'history', 20000, a),
    reportRef: str(r, o, 'reportRef', 50, a),
    area: str(r, o, 'area', 100, a),
    notSurveyed: o.notSurveyed === true,
    generated: o.generated === true,
    reservation: str(r, o, 'reservation', 500, a),
    dueCondition: str(r, o, 'dueCondition', 500, a)
  }
  if (!d.item) r.errors.push({ field: `${a}item`, message: 'Give the item number (D1, D2...)' })
  if (!d.text) r.errors.push({ field: `${a}text`, message: 'Give the defect text' })
  return d
}

function readSurveyFile(r: CheckResult, body: Obj): SurveyImportFile {
  unknownFields(r, body, ['surveys', 'notes'])
  const file: SurveyImportFile = { surveys: [], notes: [] }
  const surveys = Array.isArray(body.surveys) ? body.surveys : []
  if (surveys.length === 0 || surveys.length > 50)
    r.errors.push({ field: 'surveys', message: 'Send 1 to 50 surveys' })
  const items = new Set<string>()
  surveys.slice(0, 50).forEach((o, i) => {
    const at = `surveys[${i}]`
    if (!isObj(o)) {
      r.errors.push({ field: at, message: 'A survey must be an object' })
      return
    }
    const a = `${at}.`
    unknownFields(r, o, SURVEY_FIELDS, a)
    const defects = Array.isArray(o.defects) ? o.defects : null
    if (!defects || defects.length > 500)
      r.errors.push({ field: `${a}defects`, message: 'defects must be a list (up to 500)' })
    const s: SurveyImportSurvey = {
      sheet: at,
      imo: str(r, o, 'imo', 20, a),
      vesselName: str(r, o, 'vesselName', 255, a),
      code: str(r, o, 'code', 20, a),
      date: optionalDate(r, o, 'date', a),
      kind: str(r, o, 'kind', 50, a),
      surveyor: str(r, o, 'surveyor', 255, a),
      place: str(r, o, 'place', 255, a),
      line: str(r, o, 'line', 20, a),
      reference: str(r, o, 'reference', 100, a),
      documents: [],
      defects: (defects || [])
        .slice(0, 500)
        .map((d, j) => readDefect(r, d, `${a}defects[${j}]`))
        .filter((d): d is SurveyImportDefect => !!d)
    }
    for (const [key, value] of [
      ['imo', s.imo],
      ['code', s.code],
      ['date', s.date],
      ['surveyor', s.surveyor]
    ])
      if (!value) r.errors.push({ field: `${a}${key}`, message: `Give the ${key}` })
    for (const d of s.defects) {
      // The import matches a defect by vessel + item number: twice in one request is a mistake
      const key = `${s.imo}|${low(d.item)}`
      if (d.item && items.has(key))
        r.errors.push({ field: `${a}defects`, message: `Item ${d.item} is given twice` })
      items.add(key)
    }
    file.surveys.push(s)
  })
  const notes = body.notes === undefined ? [] : body.notes
  if (!Array.isArray(notes)) r.errors.push({ field: 'notes', message: 'notes must be a list' })
  else
    notes.slice(0, 50).forEach((o, i) => {
      const at = `notes[${i}]`
      if (!isObj(o) || (o.type !== 'Deadlines' && o.type !== 'Alerts') || !Array.isArray(o.lines)) {
        r.errors.push({ field: at, message: 'A note has type (Deadlines or Alerts), imo, lines' })
        return
      }
      unknownFields(r, o, ['type', 'imo', 'lines'], `${at}.`)
      const prefix = o.type === 'Deadlines' ? /^Deadline [A-Z]+\d+\b/ : /^Alert [A-Z]+\d+\b/
      const lines = o.lines.map((l) => String(l).trim()).filter(Boolean)
      if (lines.some((l) => l.length > 500 || !prefix.test(l)))
        r.errors.push({
          field: `${at}.lines`,
          message:
            o.type === 'Deadlines'
              ? 'Each line starts "Deadline T1" (500 characters at most)'
              : 'Each line starts "Alert A1" (500 characters at most)'
        })
      file.notes.push({ sheet: at, type: o.type, imo: str(r, o, 'imo', 20, `${at}.`), lines })
    })
  return file
}

async function checkSurvey(db: MySQLAdapter, body: Obj): Promise<CheckResult> {
  const r = emptyCheck()
  const file = readSurveyFile(r, body)
  const names = [...new Set(file.surveys.map((s) => s.vesselName || s.imo))]
  r.summary = `Survey${file.surveys.length > 1 ? 's' : ''} for ${names.join(', ')}`
  if (r.errors.length > 0) return r

  const pending = await pendingVessels(db)
  const waiting = (imo: string): boolean =>
    pending.some((p) => sameVessel(p, normalizeImo(imo), imo.trim()))

  const run = await db.importSurveyExcel(file, null, { dryRun: true, user: API_ACTOR })
  for (const [i, row] of run.surveys.entries()) {
    const s = file.surveys[i]
    if (row.action === 'skipped') {
      if (waiting(s.imo)) {
        r.waitsForVessel = true
        r.additions.push(`Survey ${s.code} of ${s.date} (${s.defects.length} defects)`)
        for (const d of s.defects) r.additions.push(`${d.item} ${d.status}: ${d.text}`)
      } else r.errors.push({ field: `surveys[${i}]`, message: row.reason || 'Cannot be saved' })
      continue
    }
    const head = `${row.vesselName}: survey ${row.code} of ${s.date}`
    if (row.action === 'created') {
      r.additions.push(`${head} (new)`)
      const vessel = await db.findVesselByNumber(normalizeImo(s.imo), s.imo.trim())
      if (vessel && s.date && (await db.hasCodelessSurvey(vessel.id, s.date)))
        r.warnings.push(
          `${row.vesselName} has a survey of ${s.date} without a code: approving adds a second one`
        )
    } else r.fields.push({ label: 'Already in the app', value: head })
    r.additions.push(...(row.added || []))
    r.changes.push(...(row.changes || []))
    if (row.newSurveyor) r.warnings.push(`New surveyor will be created: ${row.newSurveyor}`)
  }
  // The names as the app has them, now that the vessels are matched
  if (!r.waitsForVessel)
    r.summary = `Survey${run.surveys.length > 1 ? 's' : ''} for ${[...new Set(run.surveys.map((x) => x.vesselName || '?'))].join(', ')}`
  for (const [i, block] of file.notes.entries()) {
    const inFile = file.surveys.some((s) => s.imo === block.imo)
    const vessel = await db.findVesselByNumber(normalizeImo(block.imo), block.imo.trim())
    if (!vessel && !waiting(block.imo))
      r.errors.push({ field: `notes[${i}].imo`, message: `No vessel with IMO ${block.imo}` })
    else if (!inFile && vessel && (await db.getConditionSurveys(vessel.id)).length === 0)
      r.errors.push({
        field: `notes[${i}]`,
        message: `${vessel.name} has no survey to put the notes on`
      })
    // Lines of the same kind already on the survey are replaced
    else r.changes.push(...block.lines.map((l) => `Survey note (${block.type}): ${l}`))
  }
  if (r.errors.length === 0 && !r.waitsForVessel) r.resolved = { kind: 'survey', file }
  return r
}

// --- Vessel policy (the vessel's Policies tab; never a converted / issued policy) -----

const POLICY_FIELDS = [
  'imoNumber',
  'registryNumber',
  'policyType',
  'policyNumber',
  'condition',
  'status',
  'currency',
  'broker',
  'customerType',
  'notes',
  'values'
]

async function checkPolicy(db: MySQLAdapter, body: Obj, selfId?: string): Promise<CheckResult> {
  const r = emptyCheck()
  unknownFields(r, body, POLICY_FIELDS)
  const imo = normalizeImo(str(r, body, 'imoNumber', 20))
  const registry = str(r, body, 'registryNumber', 50)
  const typeText = str(r, body, 'policyType')
  const number = str(r, body, 'policyNumber', 100)
  const conditionText = str(r, body, 'condition')
  const status = low(str(r, body, 'status', 20)) || 'active'
  const currency = str(r, body, 'currency', 10).toUpperCase() || 'USD'
  const broker = str(r, body, 'broker')
  const customerType = low(str(r, body, 'customerType', 10))
  const notes = str(r, body, 'notes', 5000)
  const rawValues = body.values ?? {}

  if (!imo && !registry)
    r.errors.push({ field: 'imoNumber', message: 'Give the vessel: imoNumber or registryNumber' })
  if (status !== 'active' && status !== 'expired')
    r.errors.push({ field: 'status', message: 'status must be active or expired' })
  if (!/^[A-Z]{3}$/.test(currency))
    r.errors.push({ field: 'currency', message: 'currency is a 3-letter code (USD, EUR...)' })
  if (customerType && customerType !== 'broker' && customerType !== 'direct')
    r.errors.push({ field: 'customerType', message: 'customerType must be broker or direct' })
  if (!isObj(rawValues))
    r.errors.push({ field: 'values', message: 'values is an object: field name -> value' })

  const vessel = imo || registry ? await db.findVesselByNumber(imo, registry) : null
  if (!vessel && (imo || registry)) {
    if ((await pendingVessels(db)).some((p) => sameVessel(p, imo, registry)))
      r.waitsForVessel = true
    else
      r.errors.push({
        field: imo ? 'imoNumber' : 'registryNumber',
        message: `No vessel with ${imo ? 'IMO' : 'registry number'} ${numberText(imo, registry)}`
      })
  }
  const vesselName = vessel?.name || numberText(imo, registry)
  r.summary = `${typeText || 'Policy'} policy for ${vesselName}`

  const types = await db.getPolicyTypes()
  const type = types.find(
    (t) => low(t.name) === low(typeText) || (!!t.code && low(t.code) === low(typeText))
  )
  if (!type)
    r.errors.push({
      field: 'policyType',
      message: typeText
        ? `No policy type "${typeText}" (${[...new Set(types.map((t) => t.name))].join(', ')})`
        : 'Give the policy type'
    })

  let conditionId: string | undefined
  if (conditionText && type) {
    const conditions = await db.getPolicyTypeConditions(type.id)
    conditionId = conditions.find((c) => low(c.name) === low(conditionText))?.id
    if (!conditionId)
      r.errors.push({
        field: 'condition',
        message: `No condition "${conditionText}" for ${type.name} (${conditions.map((c) => c.name).join(', ')})`
      })
  }

  let brokerId: string | undefined
  if (broker) {
    const found = await db.findEntitiesByName(broker)
    if (found.length === 1) brokerId = found[0].id
    else
      r.errors.push({
        field: 'broker',
        message: found.length
          ? `The Directory has ${found.length} entries named "${broker}"`
          : `"${broker}" is not in the Directory (it is not created automatically)`
      })
  } else if (customerType)
    r.errors.push({ field: 'broker', message: 'customerType needs broker (the customer name)' })

  const values: PolicyValue[] = []
  const shown: { label: string; value: string }[] = []
  let start = ''
  let end = ''
  if (type && isObj(rawValues)) {
    const characteristics = await db.getPolicyTypeCharacteristics(type.id)
    for (const [name, raw] of Object.entries(rawValues)) {
      const c = characteristics.find((x) => low(x.name) === low(name))
      const field = `values.${name}`
      if (!c) {
        r.errors.push({
          field,
          message: `${type.name} has no field "${name}" (${characteristics.map((x) => x.name).join(', ')})`
        })
        continue
      }
      if (raw === null || raw === '') continue
      const value: PolicyValue = { characteristicId: c.id }
      if (values.some((v) => v.characteristicId === c.id))
        r.errors.push({ field, message: `${c.name} is given twice` })
      if (c.fieldType === 'date') {
        if (typeof raw !== 'string' || !isIsoDate(raw))
          r.errors.push({ field, message: `${c.name} must be a date as YYYY-MM-DD` })
        else {
          value.valueDate = raw
          if (/start|inception/i.test(c.name)) start = raw
          if (/end|expiry/i.test(c.name)) end = raw
        }
      } else if (c.fieldType === 'amount') {
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0)
          r.errors.push({ field, message: `${c.name} must be a number` })
        else value.valueAmount = raw
      } else if (c.fieldType === 'boolean') {
        if (typeof raw !== 'boolean')
          r.errors.push({ field, message: `${c.name} must be true or false` })
        else value.valueBoolean = raw
      } else {
        const text = typeof raw === 'string' ? raw.trim() : ''
        const option = c.selectOptions?.find((o) => low(o) === low(text))
        if (!text) r.errors.push({ field, message: `${c.name} must be text` })
        else if (c.fieldType === 'select' && c.selectOptions?.length && !option)
          r.errors.push({
            field,
            message: `${c.name} is one of: ${c.selectOptions.join(', ')}`
          })
        else value.valueText = option || text
      }
      values.push(value)
      shown.push({ label: c.name, value: String(raw) })
    }
    for (const c of characteristics)
      if (c.isRequired && !values.some((v) => v.characteristicId === c.id))
        r.warnings.push(`${c.name} is a required field and is not given`)
  }
  if (start && end && end < start)
    r.errors.push({ field: 'values', message: 'The end date is before the start date' })

  if (vessel && type) {
    if (!vessel.isActive) r.warnings.push(`${vessel.name} is inactive`)
    const policies = await db.getVesselDynamicPolicies(vessel.id)
    const ofType = policies.filter((p) => p.policyTypeId === type.id)
    if (number && ofType.some((p) => low(p.policyNumber || '') === low(number)))
      r.errors.push({
        field: 'policyNumber',
        message: `${vessel.name} already has ${type.name} policy ${number}`
      })
    const active = ofType.filter((p) => p.status === 'active')
    if (status === 'active' && active.length > 0)
      r.warnings.push(
        `${vessel.name} already has an active ${type.name} policy (${active.map((p) => p.policyNumber || 'no number').join(', ')})`
      )
    if (status === 'active') {
      const assureds = await db.getVesselAssureds(vessel.id)
      r.warnings.push(
        assureds.length
          ? `Assureds copied from the vessel: ${assureds.map((a) => `${a.entityName} (${a.role})`).join(', ')}`
          : `${vessel.name} has no assureds: the policy will have none`
      )
    }
  }
  const twin = (await db.listApiRequests()).some((x) => {
    if (x.kind !== 'policy' || x.status !== 'pending' || x.id === selfId || !number) return false
    const p = JSON.parse(x.payload) as Obj
    return (
      low(String(p.policyNumber ?? '')) === low(number) &&
      low(String(p.policyType ?? '')) === low(typeText) &&
      normalizeImo(String(p.imoNumber ?? '')) === imo &&
      low(String(p.registryNumber ?? '')) === low(registry)
    )
  })
  if (twin)
    r.errors.push({ field: 'policyNumber', message: 'This policy is already waiting for approval' })

  r.fields = [
    { label: 'Vessel', value: vesselName },
    { label: 'Policy type', value: type?.name || typeText },
    { label: 'Policy number', value: number || '(none)' },
    { label: 'Status', value: status },
    { label: 'Condition', value: conditionText },
    { label: 'Currency', value: currency },
    { label: 'Broker / customer', value: broker },
    ...shown,
    { label: 'Notes', value: notes }
  ].filter((f) => f.value)

  if (r.errors.length === 0 && !r.waitsForVessel && vessel && type)
    r.resolved = {
      kind: 'policy',
      vesselName: vessel.name,
      policy: {
        vesselId: vessel.id,
        policyTypeId: type.id,
        policyNumber: number || undefined,
        conditionId,
        status: status as 'active' | 'expired',
        currency,
        brokerEntityId: brokerId,
        customerEntityId: brokerId,
        customerType: (customerType as 'broker' | 'direct') || undefined,
        notes: notes || undefined
      },
      values
    }
  return r
}

// --- Both sides -----------------------------------------------------------------------

/** Checks a request against the data as it is now. `selfId` = the stored request itself. */
export async function checkRequest(
  db: MySQLAdapter,
  kind: ApiRequestKind,
  body: unknown,
  selfId?: string,
  disk?: FileDisk
): Promise<CheckResult> {
  if (!isObj(body))
    return { ...emptyCheck(), errors: [{ field: '', message: 'The body must be a JSON object' }] }
  if (kind === 'vessel') return checkVessel(db, body, selfId)
  if (kind === 'survey') return checkSurvey(db, body)
  if (kind === 'file')
    return checkFile(db, emptyCheck(), body as unknown as FilePayload, selfId, disk)
  if (kind === 'policy') return checkPolicy(db, body, selfId)
  if (kind === 'vesselEdit' || kind === 'surveyEdit' || kind === 'defectEdit')
    return checkEdit(db, emptyCheck(), kind as EditKind, body, selfId)
  if (kind === 'quotation') {
    const r = { ...emptyCheck(), fromSettings: [] as string[] }
    await checkQuotation(db, r, body, selfId)
    return r
  }
  return {
    ...emptyCheck(),
    errors: [{ field: '', message: 'This request is of a newer version: update the app' }]
  }
}

/** An audit line that fails after the save must not put the request back to pending */
const audit = async (
  db: MySQLAdapter,
  vesselId: string,
  field: string,
  value: string,
  by: string
): Promise<void> => {
  try {
    await db.addVesselAuditEntry(vesselId, field, null, value, by)
  } catch (err) {
    console.error('API approval audit entry failed:', (err as Error).name)
  }
}

/** Saves an approved request (in the app only). Returns what to write in the activity log. */
export async function applyRequest(
  db: MySQLAdapter,
  request: ApiRequestRow,
  check: CheckResult,
  approvedBy: string,
  extra: Partial<Vessel> = {},
  files?: { disk: FileDisk; folder?: string },
  nameChange?: { kind: 'rename' | 'typo'; date?: string },
  approverId = ''
): Promise<{
  action: 'CREATE' | 'UPDATE'
  module: string
  entityType: string
  name: string
  /** A quotation: the app then fills its standard subjectivities */
  quotation?: { id: string; typeCode: string }
}> {
  const resolved = check.resolved
  if (!resolved) throw new Error(check.errors[0]?.message || 'Approve the vessel first')
  const by = `${API_ACTOR} (approved by ${approvedBy})`

  if (resolved.kind === 'vessel') {
    // `extra` = the sanctions check the app ran on the name, as when a vessel is added by hand
    const saved = await db.addVessel({
      ...resolved.vessel,
      ofacStatus: extra.ofacStatus,
      ofacMatchFound: extra.ofacMatchFound,
      ofacCheckedAt: extra.ofacCheckedAt
    } as Parameters<MySQLAdapter['addVessel']>[0])
    await audit(db, saved.id, 'Vessel added', saved.name, by)
    return { action: 'CREATE', module: 'Vessels', entityType: 'vessel', name: saved.name }
  }

  if (resolved.kind === 'file') {
    if (!files) throw new Error('Files are filed from the app')
    const name = await fileSurveyFile(db, request, resolved, files.disk, by, files.folder)
    await audit(db, resolved.vesselId, 'Survey file added', name, by)
    return {
      action: 'UPDATE',
      module: 'Surveys',
      entityType: 'condition_survey',
      name: `${resolved.vesselName} ${resolved.payload.code}`
    }
  }

  if (
    resolved.kind === 'vesselEdit' ||
    resolved.kind === 'surveyEdit' ||
    resolved.kind === 'defectEdit'
  ) {
    await applyEdit(
      db,
      resolved,
      by,
      async (vesselId, field, from, to) => {
        try {
          await db.addVesselAuditEntry(vesselId, field, from, to, by)
        } catch (err) {
          console.error('API approval audit entry failed:', (err as Error).name)
        }
      },
      nameChange,
      extra
    )
    const vesselLevel = resolved.kind === 'vesselEdit'
    return {
      action: 'UPDATE',
      module: vesselLevel ? 'Vessels' : 'Surveys',
      entityType: vesselLevel
        ? 'vessel'
        : resolved.kind === 'defectEdit'
          ? 'defect'
          : 'condition_survey',
      name:
        resolved.kind === 'vesselEdit'
          ? resolved.newName || resolved.vesselName
          : `${resolved.vesselName} ${resolved.kind === 'defectEdit' ? resolved.item : resolved.label}`
    }
  }

  if (resolved.kind === 'quotation') {
    const made = await applyQuotation(db, resolved, approverId)
    return {
      action: 'CREATE',
      module: 'Quotations',
      entityType: 'quotation',
      name: made.reference,
      quotation: { id: made.id, typeCode: resolved.plan.typeCode }
    }
  }

  if (resolved.kind === 'policy') {
    await db.addVesselDynamicPolicy(resolved.policy, resolved.values)
    const label = resolved.policy.policyNumber || request.summary
    await audit(db, resolved.policy.vesselId, 'Policy added', label, by)
    return {
      action: 'CREATE',
      module: 'Policies',
      entityType: 'policy',
      name: resolved.vesselName
    }
  }

  const result = await db.importSurveyExcel(resolved.file, null, { dryRun: false, user: API_ACTOR })
  for (const [i, row] of result.surveys.entries()) {
    const imo = resolved.file.surveys[i].imo
    const vessel = await db.findVesselByNumber(normalizeImo(imo), imo.trim())
    if (vessel)
      await audit(
        db,
        vessel.id,
        `Survey ${row.code}`,
        `${row.action}: ${row.defectsAdded} defect(s) added, ${row.defectsUpdated} updated`,
        by
      )
  }
  return {
    action: result.surveys.some((s) => s.action === 'created') ? 'CREATE' : 'UPDATE',
    module: 'Surveys',
    entityType: 'condition_survey',
    name: result.surveys.map((s) => `${s.vesselName} ${s.code}`).join(', ')
  }
}
