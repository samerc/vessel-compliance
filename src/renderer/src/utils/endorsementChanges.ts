import type { VesselAssured, VesselDynamicPolicy, VesselPolicyAssured } from '../../../shared/types'
import {
  changesVessel,
  companyChanges,
  dateOfChange,
  sameAssured,
  type EndorsementReading
} from '../../../shared/scanEndorsement'
import type { ScannedAssured, ScannedVessel } from '../../../shared/scanVessel'
import type { VesselParticulars } from '../../../shared/vesselParticulars'
import {
  assuredDraftsOf,
  letters,
  loadVesselRecord,
  particularsOf,
  type VesselRecord
} from './scanVessel'
import { loadAssuredLists, type AssuredDraft, type AssuredLists } from './assuredDraft'
import { formatDate } from './dateUtils'
import { dayBefore, isCareOfRole } from './policyAssureds'

// Signed endorsements of a scan against the vessel's record: what they change of the vessel, of
// its assureds and of the policies they belong to. The user confirms before anything is written.

/** An endorsement just filed */
export interface FiledEndorsement {
  policyId: string
  policyNumber: string
  /** The policy record is in force */
  active: boolean
  number: string
  subject: string
  /** Effective date as the user left it, '' = none */
  date: string
  /** Its first page in the scan, 0-based */
  page: number
  reading: EndorsementReading
}

export interface CompanyRow {
  entityId: string | null
  name: string
  role: string
}

export interface EndorsementPlan {
  record: VesselRecord
  endorsements: FiledEndorsement[]
  /** What the vessel's record gets; '' = to complete, it was not read for certain */
  fill: Partial<VesselParticulars>
  /** The assureds of the vessel and of the endorsed policies */
  current: CompanyRow[]
  /** Those of `current` that end */
  ends: CompanyRow[]
  /** On the vessel already, not on a policy: added there */
  toPolicies: CompanyRow[]
  /** New on the vessel */
  drafts: AssuredDraft[]
  /** The endorsed policies with recorded assureds: they change with the vessel */
  policyNumbers: string[]
  /** Something changes the companies */
  companies: boolean
  lists: AssuredLists | null
  /** Start of the changes of name and companies */
  date: string
  unclear: string[]
  /** Why it is not offered by itself */
  caution: string
}

const TOPICS: [keyof VesselParticulars, RegExp][] = [
  ['name', /\bname\b/i],
  ['flag', /\bflag\b/i],
  ['classification', /\bclass\b/i]
]
const same = (key: keyof VesselParticulars, a: string, b: string): boolean =>
  key === 'grossTonnage' ? Number(a) === Number(b) : letters(a) === letters(b)
const COMPANIES = /insured|assured|owner|manager|operator|charterer/i

const rowOf = (a: VesselAssured | VesselPolicyAssured): CompanyRow => ({
  entityId: a.entityId || null,
  name: a.entityName || '',
  role: a.role
})
const unique = <T extends CompanyRow>(rows: T[]): T[] =>
  rows.filter((r, i) => rows.findIndex((x) => sameAssured(x, r)) === i)
const openRows = (p: VesselDynamicPolicy): VesselPolicyAssured[] =>
  (p.assureds || []).filter((a) => !a.toDate)

/** What the endorsements, oldest first, make of a list of companies */
function applied(now: CompanyRow[], list: FiledEndorsement[]): (CompanyRow | ScannedAssured)[] {
  return list.reduce<(CompanyRow | ScannedAssured)[]>((rows, e) => {
    const { ends, starts } = companyChanges(e.reading, rows)
    return [...rows.filter((r) => !ends.includes(r)), ...starts]
  }, now)
}

/** Null = they change nothing the user may change, or the vessel has it all */
export async function planEndorsements(
  vesselId: string,
  filed: FiledEndorsement[],
  may: { particulars: boolean; companies: boolean; addresses: boolean }
): Promise<EndorsementPlan | null> {
  const endorsements = filed
    .filter((e) => changesVessel(e.reading))
    .sort((a, b) => a.date.localeCompare(b.date))
  if (!endorsements.length) return null
  const [record, links, allPolicies] = await Promise.all([
    loadVesselRecord(vesselId),
    window.api.getVesselAssureds(vesselId),
    window.api.getVesselDynamicPolicies(vesselId)
  ])
  if (!record || !Array.isArray(links) || !Array.isArray(allPolicies))
    throw new Error('The vessel could not be loaded')

  const fill: Partial<VesselParticulars> = {}
  const unclear: string[] = []
  if (may.particulars)
    for (const { reading } of endorsements) {
      const f = reading.fields
      const read = particularsOf(
        {
          name: f.name || '',
          flag: f.flag || '',
          classText: f.classification || '',
          builtYear: f.builtYear || '',
          grossTonnage: f.grossTonnage || '',
          callSign: f.callSign || ''
        } as ScannedVessel,
        record.lists
      )
      for (const k of reading.unclearFields) fill[k] = ''
      for (const [k, v] of Object.entries(read) as [keyof VesselParticulars, string][])
        if (same(k, v, record.now[k])) delete fill[k]
        else fill[k] = v
      unclear.push(...reading.unclear.filter((u) => !/companies/.test(u)))
    }

  const ids = new Set(endorsements.map((e) => e.policyId))
  // A policy without recorded assureds stays so
  const policies = (allPolicies as VesselDynamicPolicy[]).filter(
    (p) => ids.has(p.id) && openRows(p).length > 0
  )
  const onVessel = links.filter((a) => !isCareOfRole(a.role)).map(rowOf)
  const current = unique([...onVessel, ...policies.flatMap((p) => openRows(p).map(rowOf))])
  const changing = endorsements.filter((e) => e.reading.companies || e.reading.removed.length)
  let ends: CompanyRow[] = []
  let starts: ScannedAssured[] = []
  let lists: AssuredLists | null = null
  const toPolicies: CompanyRow[] = []
  if (may.companies && changing.length) {
    if (changing.some((e) => e.reading.companiesUnsure))
      unclear.push('The companies were not read for certain.')
    const after = applied(current, changing)
    ends = current.filter((r) => !after.includes(r))
    // Per place: the vessel may have a company that a policy lacks (its endorsement came earlier)
    const lacking = (now: CompanyRow[]): ScannedAssured[] =>
      applied(now, changing).filter((r): r is ScannedAssured => 'address' in r)
    starts = lacking(onVessel)
    for (const p of policies)
      for (const s of lacking(openRows(p).map(rowOf))) {
        const there = onVessel.find((r) => sameAssured(r, s))
        if (there && !toPolicies.some((r) => sameAssured(r, there))) toPolicies.push(there)
      }
    if (changing.some((e) => e.reading.companiesUnsure)) ends = []
    lists = await loadAssuredLists()
  }
  const drafts =
    lists && starts.length ? assuredDraftsOf(starts, lists, record.lists.flags, may.addresses) : []
  const companies =
    ends.length > 0 ||
    drafts.length > 0 ||
    toPolicies.length > 0 ||
    (may.companies && changing.some((e) => e.reading.companiesUnsure))
  if (!Object.keys(fill).length && !companies) return null

  const lead =
    endorsements.find(
      (e) => (fill.name !== undefined && e.reading.fields.name) || changing.includes(e)
    ) || endorsements[0]
  const own = dateOfChange(lead.reading, /name|insured|owner|manager|operator/i)
  const later = (allPolicies as VesselDynamicPolicy[])
    .flatMap((p) =>
      (p.endorsements || []).map((e) => ({ ...e, policyId: p.id, of: p.policyNumber }))
    )
    .find(
      (l) =>
        !filed.some((e) => e.policyId === l.policyId && e.number === l.number) &&
        endorsements.some((e) => e.date && l.date > e.date) &&
        (TOPICS.some(([k, re]) => fill[k] !== undefined && re.test(l.subject)) ||
          (companies && COMPANIES.test(l.subject)))
    )
  const ended = endorsements.find((e) => !e.active)
  return {
    record,
    endorsements,
    fill,
    current,
    ends,
    toPolicies,
    drafts,
    policyNumbers: policies.map((p) => p.policyNumber || ''),
    companies,
    lists,
    // The user's own correction of the date counts
    date: lead.date === lead.reading.date ? own || lead.date : lead.date,
    unclear: [...new Set(unclear)],
    caution: later
      ? `A later endorsement, No. ${later.number} ${later.subject} of ${later.of} from ${formatDate(later.date)}, is already filed: this one may be out of date.`
      : ended
        ? `Policy ${ended.policyNumber} is not in force: the vessel may have changed since.`
        : ''
  }
}

/** Why the changes of companies cannot be saved on this date ('' = they can) */
export function endDateProblem(
  date: string,
  ends: CompanyRow[],
  policies: VesselDynamicPolicy[]
): string {
  for (const p of policies)
    for (const a of openRows(p))
      if (a.fromDate && a.fromDate >= date && ends.some((e) => sameAssured(e, rowOf(a))))
        return `${a.entityName} starts on policy ${p.policyNumber} on ${formatDate(a.fromDate)}: the date must be later`
  return ''
}

/** The assureds of an endorsed policy after the change; null = nothing changes */
export function policyAssuredsAfter(
  policy: VesselDynamicPolicy,
  date: string,
  ends: CompanyRow[],
  starts: CompanyRow[]
): VesselPolicyAssured[] | null {
  const rows = policy.assureds || []
  if (!openRows(policy).length) return null
  let changed = false
  const next = rows.map((a) => {
    if (a.toDate || !ends.some((e) => sameAssured(e, rowOf(a)))) return a
    changed = true
    return { ...a, toDate: dayBefore(date) }
  })
  for (const s of starts)
    if (!next.some((a) => !a.toDate && sameAssured(rowOf(a), s))) {
      changed = true
      next.push({
        id: '',
        policyId: policy.id,
        entityId: s.entityId,
        entityName: s.name,
        role: s.role,
        fromDate: date,
        toDate: null
      })
    }
  return changed ? next : null
}
