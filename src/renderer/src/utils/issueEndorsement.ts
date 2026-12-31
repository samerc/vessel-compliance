import { isCancellation, isReinstatement } from '../../../shared/policyUndo'
import type {
  EndorsementTemplate,
  PolicyDocument,
  PolicyEndorsement,
  PolicyType,
  VesselAssured,
  VesselAssuredHistory,
  VesselDynamicPolicy
} from '../../../shared/types'
import { addressForRole } from '../../../shared/assuredAddress'
import { careOfName } from '../../../shared/careOf'
import {
  DEFAULT_COVER_TITLES,
  DEFAULT_WORDINGS,
  INSURED_VALUES,
  endorsementNumberOf,
  headingAfter,
  insuredAfter,
  changesAdvice,
  closingCase,
  leadCase,
  premiumCase,
  STAMPS_SETTING_KEY,
  stampsSetting,
  type EndorsedCompany,
  type EndorsementDate,
  type EndorsementPage,
  type EndorsementPremium,
  hasText,
  type TextSections,
  type InsuredValues,
  type WordingCase
} from '../../../shared/endorsementPage'
import { resolvePolicyDesign } from '../../../shared/policyDesign'
import { localTodayISO } from '../../../shared/renewal'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import { sameAssured, type EndorsedField } from '../../../shared/scanEndorsement'
import { loadAssuredLists, type AssuredLists } from './assuredDraft'
import type { FiledEndorsement } from './endorsementChanges'
import type { PremiumStart } from './endorsementPremium'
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
  | 'mergeRoles'
  | 'careOf'
  | 'from'
  | 'fromTime'
  | 'to'
  | 'toTime'
  | 'city'
> & {
  /** "And the relative Debit Advice", when the user chose it; else it follows what changes */
  withAdvice?: boolean
}

export interface EndorsablePolicy {
  record: VesselDynamicPolicy
  /** H, P, W... */
  code: string
  /** "Hull H26..." */
  label: string
  /** Every number the app knows: issued, listed and scanned */
  known: number[]
  /** A cancellation and what withdrew it: they do not apply to the policy any more */
  withdrawn: number[]
  endorsements: PolicyEndorsement[]
  /** Before any endorsement of the app is counted in */
  heading: EndorsementHeading
  premium: PremiumStart
}

export interface EndorsementContext {
  vessel: VesselRecord
  lists: AssuredLists
  policies: EndorsablePolicy[]
  wordings: EndorsementTemplate[]
  banks: { id: string; name: string; details: string }[]
  /** Cost of the stamps, in LL; 0 = not asked */
  stamps: number
}

/** The vessel's own values before the change that is being endorsed */
export interface BeforeChange {
  name?: string
  /** The day it changed, when the policy was cancelled later */
  day?: string
  fields?: Partial<Record<EndorsedField, string>>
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

/** The policy's NCB: from its quotation, else as it is written on the vessel */
function ncbOf(p: VesselDynamicPolicy, doc: PolicyDocument | null): number | null {
  if (doc?.premiumBreakdown) return doc.premiumBreakdown.ncbPercent || null
  const v = p.values?.find((x) => /^ncb$/i.test((x.characteristicName || '').trim()))
  const n = parseFloat(String(v?.valueText || '').replace(',', '.'))
  // Some are kept as 0.05
  const pct = n > 0 && n < 1 ? Math.round(n * 10000) / 100 : n
  return pct > 0 && pct < 100 ? pct : null
}

/** How a signed policy was printed; undefined before it is signed */
const signedMerge = (doc: {
  signedAt?: string | null
  exportSnapshot?: string | null
}): boolean | undefined =>
  doc.signedAt && doc.exportSnapshot
    ? !!parsed<{ frozen?: { exportSettings?: { design?: { mergeRoles?: boolean } } } }>(
        doc.exportSnapshot,
        {}
      ).frozen?.exportSettings?.design?.mergeRoles
    : undefined

export async function loadEndorsementContext(
  vesselId: string,
  /** Listed also when they are not in force */
  policyIds: string[] = [],
  /** The day it was cancelled: its companies are those of that day */
  cancelledOn?: string
): Promise<EndorsementContext> {
  const [vessel, lists, links, all, types, templates, zones, settings, texts, banks, stamps, left] =
    await Promise.all([
      loadVesselRecord(vesselId),
      loadAssuredLists(),
      window.api.getVesselAssureds(vesselId),
      window.api.getVesselDynamicPolicies(vesselId),
      window.api.getPolicyTypes(),
      window.api.endorsementGetTemplates(),
      window.api.getSetting('policy_timezones'),
      window.api.getSetting('policyExportSettings'),
      window.api.piGetSectionTexts(),
      window.api.bankGetAll(),
      window.api.getSetting(STAMPS_SETTING_KEY),
      cancelledOn ? window.api.getVesselAssuredHistory(vesselId) : []
    ])
  if (!vessel || !Array.isArray(links) || !Array.isArray(all) || !Array.isArray(templates))
    throw new Error('The vessel could not be loaded')
  const zone = parsed<string[]>(zones, [])[0] || 'Lebanon Local Standard Time'
  const titles = parsed<{ headerTitles?: Record<string, string> }>(settings, {}).headerTitles || {}
  const design = resolvePolicyDesign(parsed<{ design?: unknown }>(settings, {}).design)
  const note = textOf(texts?.insuredFooter || '') || NOTE
  const code = (p: VesselDynamicPolicy): string =>
    asArray<PolicyType>(types).find((t) => t.id === p.policyTypeId)?.code || ''
  const addressOf = (entityId: string | null | undefined, role: string): string =>
    addressForRole(entityId, role, links, lists.addresses)?.addressLine1 || ''
  // Of the day it was cancelled: after a sale the vessel has its new companies
  const onVessel = cancelledOn
    ? [
        ...(links as VesselAssured[]).filter((a) => (a.fromDate || '') < cancelledOn),
        ...asArray<VesselAssuredHistory>(left).filter(
          (a) => (a.toDate || '') >= cancelledOn && (a.fromDate || '') < cancelledOn
        )
      ]
    : (links as VesselAssured[])
  const vesselInsured = onVessel
    .filter((a) => !isCareOfRole(a.role))
    .map((a) => ({
      name: a.entityName || lists.entities.find((e) => e.id === a.entityId)?.name || '',
      role: a.role,
      address: addressOf(a.entityId, a.role),
      entityId: a.entityId
    }))
  const broker = links.find((a) => isCareOfRole(a.role))?.entityName
  // Owners first, then the managers: in the order of the roles, as a policy prints them
  const roleOrder = new Map(lists.roles.map((r, i) => [r.name.toLowerCase(), r.order ?? i]))
  const rank = (c: EndorsedCompany): number => roleOrder.get(c.role.toLowerCase()) ?? 999

  const bankList = asArray<EndorsementContext['banks'][number]>(banks)
  /** The policy's own; else the only one there is for the currency */
  const bankFor = (
    id: string | null | undefined,
    currency: string | null | undefined
  ): EndorsementContext['banks'][number] | undefined => {
    const own = bankList.find((b) => b.id === id)
    const same = bankList.filter((b) => new RegExp(`\\b${currency || 'USD'}\\b`).test(b.name))
    return own || (same.length === 1 ? same[0] : undefined)
  }
  const brokerOf = (p: VesselDynamicPolicy): EndorsementPremium['broker'] => {
    const e = lists.entities.find((x) => x.id === p.customerEntityId)
    const a = lists.addresses.find((x) => x.entityId === p.customerEntityId)
    return {
      name: e?.name || p.customerName || '',
      address: [
        a?.addressLine1,
        [a?.city, a?.country].filter(Boolean).join(', '),
        e?.phone && `Phone: ${e.phone}`
      ]
        .filter(Boolean)
        .join('\n')
    }
  }

  const policies = await Promise.all(
    (all as VesselDynamicPolicy[])
      .filter(
        (p) =>
          hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber || '') &&
          (p.status === 'active' || policyIds.includes(p.id))
      )
      .map(async (p): Promise<EndorsablePolicy> => {
        const isBroker = p.customerType === 'broker' && !!p.customerEntityId
        const [own, doc, printed, usual, due] = await Promise.all([
          window.api.endorsementOfRecord(p.id),
          p.policyDocumentId ? window.api.policyGetById(p.policyDocumentId) : null,
          p.policyDocumentId ? window.api.policyGetAddresses(p.policyDocumentId) : [],
          isBroker ? window.api.commissionResolve(p.customerEntityId || null, p.policyTypeId) : 0,
          p.policyDocumentId ? window.api.policyGetInstalments(p.policyDocumentId) : []
        ])
        const endorsements = ok(own)
        // A policy of the app: its endorsements name the broker it printed, not the one of the
        // vessel's record (which may have been typed before it)
        const quoted = doc
          ? ok(await window.api.getQuotation(doc.coverQuotationId || doc.quotationId))
          : null
        const open = (p.assureds || []).filter(
          (a) =>
            !a.toDate || (cancelledOn && a.toDate >= cancelledOn && (a.fromDate || '') < a.toDate)
        )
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
        const insured = [
          ...(onPolicy.length ? onPolicy : recorded.length ? recorded : vesselInsured)
        ].sort((a, b) => rank(a) - rank(b))
        const typeCode = code(p)
        const number = p.linkedPolicyNumber || p.policyNumber || ''
        return {
          record: p,
          code: typeCode,
          label: `${p.policyTypeName || ''} ${number}`.trim(),
          known: [
            ...new Set([
              ...endorsements.map((e) => e.endorsementNumber),
              ...(p.endorsements || []).map((e) => endorsementNumberOf(e.number))
            ])
          ].filter(Boolean),
          withdrawn: (p.endorsements || [])
            .filter((e) => isCancellation(e.subject) || isReinstatement(e.subject))
            .map((e) => endorsementNumberOf(e.number)),
          endorsements,
          heading: {
            cover: titles[typeCode] || DEFAULT_COVER_TITLES[typeCode] || p.policyTypeName || '',
            policyNumber: number,
            vesselName: vessel.vessel.name,
            insured,
            insuredNote: note,
            // As the policy prints them; the office's Word policies have a line for each role
            mergeRoles: !!doc && (doc.mergeRoles ?? signedMerge(doc) ?? design.mergeRoles),
            careOf:
              (!doc?.hideBroker &&
                (quoted
                  ? careOfName(quoted, onPolicy.find((a) => /broker/i.test(a.role))?.name)
                  : careOfName(
                      {
                        coName: p.customerType === 'direct' ? '' : p.customerName,
                        customerType: p.customerType
                      },
                      broker
                    ))) ||
              '',
            from: (doc?.inceptionDate || recordDate(p, 'inception')).slice(0, 10),
            fromTime: timeText(doc?.inceptionTime, doc?.timezone || zone),
            to: (doc?.expiryDate || recordDate(p, 'end')).slice(0, 10),
            toTime: timeText(doc?.expiryTime, doc?.timezone || zone),
            city: doc?.closingCity || 'Beirut'
          },
          premium: {
            currency: p.currency || 'USD',
            // One of the app without commission has none
            commission: doc
              ? Number(doc.commissionPercent) || 0
              : typeof usual === 'number'
                ? usual
                : 0,
            broker: isBroker ? brokerOf(p) : null,
            direct: p.customerType === 'direct',
            ncb: ncbOf(p, doc),
            dueDates: asArray(due)
              .map((i) => (i.dueDate || '').slice(0, 10))
              .sort(),
            bankId: bankFor(doc?.bankId, p.currency)?.id || null,
            bank: bankFor(doc?.bankId, p.currency)?.details || ''
          }
        }
      })
  )
  return {
    vessel,
    lists,
    policies,
    banks: bankList,
    stamps: stampsSetting(typeof stamps === 'string' ? stamps : null),
    wordings: [...templates].sort((a, b) => a.orderIndex - b.orderIndex)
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

/** The premium's wording: one that names the payment dates or the advice only when there are some */
export const premiumWording = (
  draft: Pick<EndorsementDraft, 'texts' | 'cancel'>,
  wordings: EndorsementTemplate[],
  p: { isReturn: boolean; advice: boolean }
): string => {
  const kind = premiumCase(p.isReturn, draft.cancel)
  const list = wordingsOf(wordings, kind)
  const dated = (t: string): boolean => /\{payable\}|debit advice/i.test(t)
  const chosen = draft.texts[kind]
  if (chosen && (p.advice || !dated(chosen))) return chosen
  return (p.isReturn || p.advice ? list[0] : list.find((w) => !dated(w.text)))?.text || ''
}

/** What the window holds of the change itself, the same for each policy */
export interface EndorsementDraft {
  dates: EndorsementDate[]
  fields: Partial<Record<EndorsedField, string>>
  /** New insured values: each policy takes those of its type */
  values: InsuredValues
  /** New conditions, warranties, deductibles (HTML); not in work kept before 2026-12-31 */
  sections?: TextSections
  ends: EndorsedCompany[]
  starts: EndorsedCompany[]
  /** Wordings the user chose or edited, with their {placeholders} */
  texts: Partial<Record<WordingCase, string>>
  paragraphs: string[]
  extra: string
  issuedOn: string
  /** Cost of the stamps, in LL; null = no Debit Advice for it */
  stamps: number | null
  /** It cancels the policies */
  cancel: boolean
  /** It withdraws their cancellation */
  reinstate: boolean
}

export const emptyDraft = (): EndorsementDraft => ({
  dates: [{ date: localTodayISO(), time: '', about: '' }],
  fields: {},
  values: {},
  ends: [],
  starts: [],
  texts: {},
  paragraphs: [],
  extra: '',
  issuedOn: localTodayISO(),
  stamps: null,
  cancel: false,
  reinstate: false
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
  wordings: EndorsementTemplate[],
  premium: EndorsementPremium | null,
  policy: Pick<EndorsablePolicy, 'code' | 'premium' | 'withdrawn'>,
  /** The vessel before the change */
  was: Partial<Record<EndorsedField, string>>
): EndorsementPage {
  const textFor = (kind: WordingCase): string =>
    draft.texts[kind] ?? wordingsOf(wordings, kind)[0]?.text ?? ''
  const page: EndorsementPage = {
    ...heading,
    withAdvice: false,
    dates: draft.dates.map((d) => ({ ...d, time: d.time.trim() || heading.fromTime })),
    fields: Object.fromEntries(Object.entries(draft.fields).filter(([, v]) => v?.trim())),
    // The same as the new one = the vessel was changed first: not known any more
    was: Object.fromEntries(
      Object.entries(draft.fields).flatMap(([k, v]) => {
        const old = was[k as EndorsedField]?.trim()
        return v?.trim() && old && old.toLowerCase() !== v.trim().toLowerCase() ? [[k, old]] : []
      })
    ),
    values: Object.fromEntries(
      INSURED_VALUES.filter((v) => v.code === policy.code && draft.values[v.key]).map((v) => [
        v.key,
        draft.values[v.key]
      ])
    ),
    sections: Object.fromEntries(
      Object.entries(draft.sections || {}).filter(([, html]) => hasText(html))
    ),
    currency: policy.premium.currency,
    ends: draft.ends.filter((e) => heading.insured.some((c) => sameAssured(c, e))),
    starts: draft.starts
      .filter((s) => s.name.trim() || s.role.trim())
      .map((s) => ({ ...s, name: s.name.trim(), role: s.role.trim() })),
    lead: '',
    classLine: draft.fields.classification?.trim() ? textFor('end_class') : '',
    paragraphs: draft.paragraphs.filter((t) => t.trim()),
    extra: draft.extra,
    closing: textFor(closingCase({ cancel: draft.cancel ? 'cover' : null })),
    // Those the app does not have were issued too
    earlier: Array.from(
      { length: Math.max(0, Math.min(number, 1000) - 1) },
      (_, i) => i + 1
    ).filter((n) => !policy.withdrawn.includes(n)),
    issuedOn: draft.issuedOn,
    premium,
    stamps: draft.stamps,
    ...(draft.cancel && { cancel: policy.code === 'P' ? 'cards' : 'cover' }),
    ...(draft.reinstate && { reinstate: true })
  }
  page.withAdvice = heading.withAdvice ?? changesAdvice(page)
  const kind = leadCase(page)
  return kind ? { ...page, lead: textFor(kind) } : page
}

/** The heading an endorsement was written with; the line on the Debit Advice only when chosen */
export function writtenHeading(
  page: EndorsementPage | null | undefined
): Partial<EndorsementHeading> {
  if (!page) return {}
  const { withAdvice, ...heading } = page
  return withAdvice === changesAdvice(page) ? heading : { ...heading, withAdvice }
}

/** An endorsement written in the window, opened again */
export function draftOf(page: EndorsementPage): EndorsementDraft {
  const kind = leadCase(page)
  return {
    dates: page.dates,
    fields: page.fields,
    values: page.values || {},
    sections: page.sections || {},
    ends: page.ends,
    starts: page.starts,
    texts: {
      ...(kind && page.lead && { [kind]: page.lead }),
      ...(page.classLine && { end_class: page.classLine }),
      ...(page.closing && { [closingCase(page)]: page.closing }),
      ...(page.premium?.text && {
        [premiumCase(page.premium.isReturn, !!page.cancel)]: page.premium.text
      })
    },
    paragraphs: page.paragraphs,
    extra: page.extra,
    issuedOn: page.issuedOn,
    stamps: page.stamps || null,
    cancel: !!page.cancel,
    reinstate: !!page.reinstate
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
