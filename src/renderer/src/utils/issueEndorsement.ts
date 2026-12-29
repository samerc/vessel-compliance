import type {
  EndorsementTemplate,
  PolicyEndorsement,
  PolicyType,
  VesselAssured,
  VesselDynamicPolicy
} from '../../../shared/types'
import { addressForRole } from '../../../shared/assuredAddress'
import { careOfName } from '../../../shared/careOf'
import {
  DEFAULT_COVER_TITLES,
  DEFAULT_WORDINGS,
  endorsementNumberOf,
  headingAfter,
  insuredAfter,
  leadCase,
  type EndorsedCompany,
  type EndorsementDate,
  type EndorsementPage,
  type WordingCase
} from '../../../shared/endorsementPage'
import { localTodayISO } from '../../../shared/renewal'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import { sameAssured, type EndorsedField } from '../../../shared/scanEndorsement'
import { loadAssuredLists, type AssuredLists } from './assuredDraft'
import type { FiledEndorsement } from './endorsementChanges'
import { asArray, ok } from './ipc'
import { isCareOfRole } from './policyAssureds'
import { recordDate } from './scanPolicyForm'
import { loadVesselRecord, type VesselRecord } from './scanVessel'

// What the endorsement window needs of a vessel and its policies

/** The heading of a policy's endorsement, as the policy stands */
export type EndorsementHeading = Pick<
  EndorsementPage,
  | 'cover'
  | 'policyNumber'
  | 'vesselName'
  | 'insured'
  | 'insuredNote'
  | 'careOf'
  | 'from'
  | 'fromTime'
  | 'to'
  | 'toTime'
  | 'withAdvice'
  | 'city'
>

export interface EndorsablePolicy {
  record: VesselDynamicPolicy
  /** "Hull H26..." */
  label: string
  /** Every number the app knows: issued, listed and scanned */
  known: number[]
  endorsements: PolicyEndorsement[]
  /** Before any endorsement of the app is counted in */
  heading: EndorsementHeading
}

export interface EndorsementContext {
  vessel: VesselRecord
  lists: AssuredLists
  policies: EndorsablePolicy[]
  wordings: EndorsementTemplate[]
}

/** The vessel's own values before the change that is being endorsed */
export interface BeforeChange {
  name?: string
  /** Companies the vessel and its policies have changed already */
  ends?: EndorsedCompany[]
  starts?: EndorsedCompany[]
}

const NOTE =
  'For their respective rights and interests and/or respectively for accounts of whom it may concern.'

const textOf = (html: string): string => {
  const box = document.createElement('div')
  box.innerHTML = html.replace(/<\/p>\s*<p[^>]*>|<br\s*\/?>/gi, '\n')
  return (box.textContent || '').trim()
}
const parsed = <T>(raw: unknown, fallback: T): T => {
  try {
    return typeof raw === 'string' && raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
/** "12:00" is written Noon, as on the policies */
const timeText = (time: string | null | undefined, zone: string): string =>
  `${time === '12:00' ? 'Noon' : time || '00:00'} ${zone}`.trim()

export async function loadEndorsementContext(
  vesselId: string,
  /** Listed also when it is not in force */
  policyId?: string
): Promise<EndorsementContext> {
  const [vessel, lists, links, all, types, templates, zones, settings, texts] = await Promise.all([
    loadVesselRecord(vesselId),
    loadAssuredLists(),
    window.api.getVesselAssureds(vesselId),
    window.api.getVesselDynamicPolicies(vesselId),
    window.api.getPolicyTypes(),
    window.api.endorsementGetTemplates(),
    window.api.getSetting('policy_timezones'),
    window.api.getSetting('policyExportSettings'),
    window.api.piGetSectionTexts()
  ])
  if (!vessel || !Array.isArray(links) || !Array.isArray(all) || !Array.isArray(templates))
    throw new Error('The vessel could not be loaded')
  const zone = parsed<string[]>(zones, [])[0] || 'Lebanon Local Standard Time'
  const titles = parsed<{ headerTitles?: Record<string, string> }>(settings, {}).headerTitles || {}
  const note = textOf(texts?.insuredFooter || '') || NOTE
  const code = (p: VesselDynamicPolicy): string =>
    asArray<PolicyType>(types).find((t) => t.id === p.policyTypeId)?.code || ''
  const addressOf = (entityId: string | null | undefined, role: string): string =>
    addressForRole(entityId, role, links, lists.addresses)?.addressLine1 || ''
  const vesselInsured = (links as VesselAssured[])
    .filter((a) => !isCareOfRole(a.role))
    .map((a) => ({
      name: a.entityName || lists.entities.find((e) => e.id === a.entityId)?.name || '',
      role: a.role,
      address: addressOf(a.entityId, a.role),
      entityId: a.entityId
    }))
  const broker = links.find((a) => isCareOfRole(a.role))?.entityName

  const policies = await Promise.all(
    (all as VesselDynamicPolicy[])
      .filter(
        (p) =>
          hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber || '') &&
          (p.status === 'active' || p.id === policyId)
      )
      .map(async (p): Promise<EndorsablePolicy> => {
        const [own, doc, printed] = await Promise.all([
          window.api.endorsementOfRecord(p.id),
          p.policyDocumentId ? window.api.policyGetById(p.policyDocumentId) : null,
          p.policyDocumentId ? window.api.policyGetAddresses(p.policyDocumentId) : []
        ])
        const endorsements = ok(own)
        const open = (p.assureds || []).filter((a) => !a.toDate)
        const onPolicy: EndorsedCompany[] = asArray(printed).map((a) => ({
          name: a.entityName || '',
          role: a.role || '',
          address: a.addressText || addressOf(a.entityId, a.role),
          entityId: a.entityId
        }))
        const recorded: EndorsedCompany[] = open.map((a) => ({
          name: a.entityName,
          role: a.role,
          address: addressOf(a.entityId, a.role),
          entityId: a.entityId
        }))
        const insured = onPolicy.length ? onPolicy : recorded.length ? recorded : vesselInsured
        const typeCode = code(p)
        const number = p.linkedPolicyNumber || p.policyNumber || ''
        return {
          record: p,
          label: `${p.policyTypeName || ''} ${number}`.trim(),
          known: [
            ...new Set([
              ...endorsements.map((e) => e.endorsementNumber),
              ...(p.endorsements || []).map((e) => endorsementNumberOf(e.number))
            ])
          ].filter(Boolean),
          endorsements,
          heading: {
            cover: titles[typeCode] || DEFAULT_COVER_TITLES[typeCode] || p.policyTypeName || '',
            policyNumber: number,
            vesselName: vessel.vessel.name,
            insured,
            insuredNote: note,
            careOf:
              (!doc?.hideBroker &&
                careOfName(
                  {
                    coName: p.customerType === 'direct' ? '' : p.customerName,
                    customerType: p.customerType
                  },
                  broker
                )) ||
              '',
            from: (doc?.inceptionDate || recordDate(p, 'inception')).slice(0, 10),
            fromTime: timeText(doc?.inceptionTime, doc?.timezone || zone),
            to: (doc?.expiryDate || recordDate(p, 'end')).slice(0, 10),
            toTime: timeText(doc?.expiryTime, doc?.timezone || zone),
            withAdvice: true,
            city: doc?.closingCity || 'Beirut'
          }
        }
      })
  )
  return {
    vessel,
    lists,
    policies,
    wordings: templates
      .filter((t) => t.sectionKey.startsWith('end_'))
      .sort((a, b) => a.orderIndex - b.orderIndex)
  }
}

/** The wordings of a case, the user's own order: the first is the default */
export const wordingsOf = (
  list: EndorsementTemplate[],
  kind: WordingCase
): { name: string; text: string }[] => {
  const own = list.filter((w) => w.sectionKey === kind)
  return own.length
    ? own.map((w) => ({ name: w.name, text: w.content }))
    : DEFAULT_WORDINGS.filter((w) => w.case === kind)
}

/** What the window holds of the change itself, the same for each policy */
export interface EndorsementDraft {
  dates: EndorsementDate[]
  fields: Partial<Record<EndorsedField, string>>
  ends: EndorsedCompany[]
  starts: EndorsedCompany[]
  /** Wordings the user chose or edited, with their {placeholders} */
  texts: Partial<Record<WordingCase, string>>
  paragraphs: string[]
  extra: string
  issuedOn: string
}

export const emptyDraft = (): EndorsementDraft => ({
  dates: [{ date: localTodayISO(), time: '', about: '' }],
  fields: {},
  ends: [],
  starts: [],
  texts: {},
  paragraphs: [],
  extra: '',
  issuedOn: localTodayISO()
})

/** The heading of endorsement `number`: what those before it changed is counted in */
export function headingFor(
  p: EndorsablePolicy,
  number: number,
  before?: BeforeChange
): EndorsementHeading {
  const pages = p.endorsements
    .filter((e) => e.status === 'exported' && e.endorsementNumber < number)
    .flatMap((e) => (e.page ? [e.page] : []))
  const now = p.heading.insured
  const has = (list: EndorsedCompany[], c: EndorsedCompany): boolean =>
    list.some((x) => sameAssured(x, c))
  // The companies as they were: those that came are out, those that left are back
  const insured = insuredAfter({
    insured: now,
    ends: (before?.starts || []).filter((c) => has(now, c)),
    starts: (before?.ends || []).filter((c) => !has(now, c))
  })
  return {
    ...p.heading,
    ...headingAfter({ vesselName: before?.name || p.heading.vesselName, insured }, pages)
  }
}

/** One policy's page: only the companies that are on it leave it */
export function pageFor(
  draft: EndorsementDraft,
  heading: EndorsementHeading,
  number: number,
  wordings: EndorsementTemplate[]
): EndorsementPage {
  const textFor = (kind: WordingCase): string =>
    draft.texts[kind] ?? wordingsOf(wordings, kind)[0]?.text ?? ''
  const page: EndorsementPage = {
    ...heading,
    dates: draft.dates.map((d) => ({ ...d, time: d.time.trim() || heading.fromTime })),
    fields: Object.fromEntries(Object.entries(draft.fields).filter(([, v]) => v?.trim())),
    ends: draft.ends.filter((e) => heading.insured.some((c) => sameAssured(c, e))),
    starts: draft.starts
      .filter((s) => s.name.trim() || s.role.trim())
      .map((s) => ({ ...s, name: s.name.trim(), role: s.role.trim() })),
    lead: '',
    classLine: draft.fields.classification?.trim() ? textFor('end_class') : '',
    paragraphs: draft.paragraphs.filter((t) => t.trim()),
    extra: draft.extra,
    closing: textFor('end_closing'),
    // Those the app does not have were issued too
    earlier: Array.from({ length: Math.max(0, Math.min(number, 1000) - 1) }, (_, i) => i + 1),
    issuedOn: draft.issuedOn
  }
  const kind = leadCase(page)
  return kind ? { ...page, lead: textFor(kind) } : page
}

/** An endorsement written in the window, opened again */
export function draftOf(page: EndorsementPage): EndorsementDraft {
  const kind = leadCase(page)
  return {
    dates: page.dates,
    fields: page.fields,
    ends: page.ends,
    starts: page.starts,
    texts: {
      ...(kind && page.lead && { [kind]: page.lead }),
      ...(page.classLine && { end_class: page.classLine }),
      ...(page.closing && { end_closing: page.closing })
    },
    paragraphs: page.paragraphs,
    extra: page.extra,
    issuedOn: page.issuedOn
  }
}

/** The issued endorsements as if they came from a scan: what the vessel's record gets of them */
export const filedOf = (
  policy: EndorsablePolicy,
  page: EndorsementPage,
  number: number,
  subject: string
): FiledEndorsement => ({
  policyId: policy.record.id,
  policyNumber: page.policyNumber,
  active: policy.record.status === 'active',
  number: String(number),
  subject,
  date: page.dates[0].date,
  page: 0,
  reading: {
    date: page.dates[0].date,
    dates: page.dates.filter((d) => d.about).map(({ date, about }) => ({ date, about })),
    fields: page.fields,
    companies: page.starts.length
      ? {
          mode: 'add',
          list: page.starts.map(({ name, role, address }) => ({ name, role, address }))
        }
      : null,
    removed: page.ends.map(({ name, role }) => ({ name, role })),
    subject,
    companiesUnsure: false,
    unclear: [],
    unclearFields: []
  }
})
