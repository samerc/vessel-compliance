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
  /** The companies of `drafts` as printed */
  starts: ScannedAssured[]
  /** What each endorsed policy's own endorsements change of its assureds */
  byPolicy: Record<string, { ends: CompanyRow[]; starts: ScannedAssured[] }>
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

const isNew = (r: CompanyRow | ScannedAssured): r is ScannedAssured => 'address' in r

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

  const changing = endorsements.filter(
    (e) => e.reading.companies || e.reading.removed.length || e.reading.companiesUnsure
  )
  const ids = new Set(changing.map((e) => e.policyId))
  // A policy without recorded assureds stays so
  const policies = (allPolicies as VesselDynamicPolicy[]).filter(
    (p) => ids.has(p.id) && openRows(p).length > 0
  )
  const onVessel = links.filter((a) => !isCareOfRole(a.role)).map(rowOf)
  const current = unique([...onVessel, ...policies.flatMap((p) => openRows(p).map(rowOf))])
  const unsure = changing.some((e) => e.reading.companiesUnsure)
  const byPolicy: EndorsementPlan['byPolicy'] = {}
  const toPolicies: CompanyRow[] = []
  let ends: CompanyRow[] = []
  let starts: ScannedAssured[] = []
  let lists: AssuredLists | null = null
  if (may.companies && changing.length) {
    if (unsure) unclear.push('The companies were not read for certain.')
    // Per place: a policy follows its own endorsement only, and the vessel may have a company
    // already that the policy lacks (another one's endorsement came earlier)
    for (const p of policies) {
      const now = openRows(p).map(rowOf)
      const after = applied(
        now,
        changing.filter((e) => e.policyId === p.id)
      )
      byPolicy[p.id] = {
        ends: unsure ? [] : now.filter((r) => !after.includes(r)),
        starts: after.filter(isNew)
      }
      for (const s of byPolicy[p.id].starts) {
        const there = onVessel.find((r) => sameAssured(r, s))
        if (there && !toPolicies.some((r) => sameAssured(r, there))) toPolicies.push(there)
      }
    }
    // On the vessel a list of insured replaces only the roles it names: it does not name a company
    // of another cover (a mortgagee of the Hull). One that was on the endorsed policy ends too
    const after = applied(
      onVessel,
      changing.map((e) =>
        e.reading.companies?.mode === 'all'
          ? {
              ...e,
              reading: { ...e.reading, companies: { ...e.reading.companies, mode: 'roles' } }
            }
          : e
      )
    )
    const ofPolicies = Object.values(byPolicy)
    starts = [...after.filter(isNew), ...ofPolicies.flatMap((c) => c.starts)].filter(
      (s, n, all) =>
        !onVessel.some((r) => sameAssured(r, s)) && all.findIndex((x) => sameAssured(x, s)) === n
    )
    const ended = [
      ...onVessel.filter((r) => !after.includes(r)),
      ...ofPolicies.flatMap((c) => c.ends)
    ]
    if (!unsure) ends = current.filter((r) => ended.some((x) => sameAssured(x, r)))
    lists = await loadAssuredLists()
  }
  const drafts =
    lists && starts.length ? assuredDraftsOf(starts, lists, record.lists.flags, may.addresses) : []
  const companies =
    ends.length > 0 || drafts.length > 0 || toPolicies.length > 0 || (may.companies && unsure)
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
        l.state !== 'draft' &&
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
    starts,
    byPolicy,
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

/**
 * What the user's choice makes of one policy: only what its own endorsements change. A company
 * ticked by hand (no endorsement of the scan ends it) ends on all of them.
 */
export function choiceFor(
  plan: EndorsementPlan,
  policyId: string,
  ends: CompanyRow[],
  /** Each with the company as printed, which the user may have corrected */
  starts: { row: CompanyRow; printed: { name: string; role: string } }[]
): { ends: CompanyRow[]; starts: CompanyRow[] } {
  const own = plan.byPolicy[policyId]
  if (!own) return { ends: [], starts: [] }
  const all = Object.values(plan.byPolicy).flatMap((c) => c.ends)
  const has = (
    list: { name: string; role: string }[],
    r: { name: string; role: string }
  ): boolean => list.some((x) => sameAssured(x, r))
  return {
    ends: ends.filter((r) => has(own.ends, r) || !has(all, r)),
    starts: starts.filter((s) => has(own.starts, s.printed)).map((s) => s.row)
  }
}

/** Why the changes of companies cannot be saved on this date ('' = they can) */
export function endDateProblem(
  date: string,
  policies: { policy: VesselDynamicPolicy; ends: CompanyRow[] }[]
): string {
  for (const { policy: p, ends } of policies)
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
