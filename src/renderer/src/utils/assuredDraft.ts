import { docTypeApplies, type EntityType } from '../../../shared/entityTypes'
import type {
  AssuredRole,
  Entity,
  EntityAddress,
  EntityDocument,
  EntityDocumentType,
  PaperCandidate
} from '../../../shared/types'
import { sameRole } from '../../../shared/assuredAddress'
import { OfacService } from '../services/OfacService'
import { ok } from './ipc'
import {
  sameTypeItems,
  sameTypeState,
  sameTypeUndecided,
  type SameType,
  type SameTypeChoice
} from './sameType'

// An assured being entered (vessel page, Add vessel): company, role, address and papers together

export interface AssuredDraft {
  key: string
  name: string
  /** An existing company */
  entityId: string
  /** The company of another assured in the same form (not saved yet): its key */
  fromKey: string
  /** Another company with the same name as an existing one */
  separate: boolean
  type: EntityType
  identifier: string
  email: string
  phone: string
  role: string
  /** An address id, 'new', 'same' (the address of the fromKey assured) or '' = not chosen */
  address: string
  addressLabel: string
  addressText: string
  papers: PaperCandidate[]
  paperChoice: Record<string, SameTypeChoice>
  /** Files being read: they are not in `papers` yet */
  reading?: boolean
  /** What is saved already, so a second try goes on from there */
  saved: { entityId?: string; addressId?: string; linkId?: string; addressSet?: boolean }
  error?: string
}

export interface AssuredLists {
  entities: Entity[]
  roles: AssuredRole[]
  addresses: EntityAddress[]
  docTypes: EntityDocumentType[]
  docs: EntityDocument[]
}

export const newAssuredDraft = (): AssuredDraft => ({
  key: crypto.randomUUID(),
  name: '',
  entityId: '',
  fromKey: '',
  separate: false,
  type: 'company',
  identifier: '',
  email: '',
  phone: '',
  role: '',
  address: '',
  addressLabel: '',
  addressText: '',
  papers: [],
  paperChoice: {},
  saved: {}
})

export async function loadAssuredLists(): Promise<AssuredLists> {
  const list = <T>(x: T[]): T[] => (Array.isArray(x) ? x : [])
  const [entities, roles, addresses, docTypes, docs] = await Promise.all([
    window.api.getEntities(),
    window.api.getAssuredRoles(),
    window.api.getAllEntityAddresses(),
    window.api.getEntityDocumentTypes(),
    window.api.getEntityDocuments()
  ])
  return {
    entities: list(entities),
    roles: list(roles),
    addresses: list(addresses),
    docTypes: list(docTypes).filter((t) => t.isActive),
    docs: list(docs)
  }
}

/** Role suggestions for what is typed, the exact match first */
export function matchRoles(roles: AssuredRole[], typed: string): AssuredRole[] {
  const t = typed.trim().toLowerCase()
  if (!t) return roles
  const hits = roles.filter((r) => r.name.toLowerCase().includes(t))
  return [
    ...hits.filter((r) => r.name.toLowerCase() === t),
    ...hits.filter((r) => r.name.toLowerCase() !== t)
  ]
}

const tidy = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase()

/** Companies with exactly this name (case and spaces aside) */
export const sameNameEntities = (entities: Entity[], name: string): Entity[] =>
  tidy(name) ? entities.filter((e) => tidy(e.name) === tidy(name)) : []

/** The other assured of the form this one takes its company from */
export const sourceOf = (d: AssuredDraft, all: AssuredDraft[]): AssuredDraft | undefined =>
  d.fromKey ? all.find((x) => x.key === d.fromKey) : undefined

/** Company picked, or a name typed: a name that exists already is that company */
export function withCompany(
  d: AssuredDraft,
  name: string,
  lists: AssuredLists,
  others: AssuredDraft[],
  picked?: { entityId?: string; fromKey?: string }
): AssuredDraft {
  const base = {
    ...d,
    name,
    entityId: '',
    fromKey: '',
    separate: false,
    address: '',
    papers: d.papers
  }
  const other =
    others.find((o) => o.key === picked?.fromKey) ||
    (picked
      ? undefined
      : others.find((o) => !o.entityId && !o.fromKey && tidy(o.name) === tidy(name) && tidy(name)))
  if (other)
    return { ...base, name: picked ? other.name : name, fromKey: other.key, type: other.type }
  const same = sameNameEntities(lists.entities, name)
  const hit = picked?.entityId
    ? lists.entities.find((e) => e.id === picked.entityId)
    : same.length === 1
      ? same[0]
      : undefined
  if (!hit) return base
  const own = lists.addresses.filter((a) => a.entityId === hit.id)
  return {
    ...base,
    name: picked ? hit.name : name,
    entityId: hit.id,
    type: hit.type,
    address: own.length === 1 ? own[0].id : ''
  }
}

/** The addresses to choose from: those on file, and the one typed for the other assured */
export function addressChoices(
  d: AssuredDraft,
  source: AssuredDraft | undefined,
  lists: AssuredLists
): { own: EntityAddress[]; fromSource: string; typing: boolean } {
  const id = d.entityId || source?.entityId
  const own = id ? lists.addresses.filter((a) => a.entityId === id) : []
  const fromSource =
    source && addressChoices(source, undefined, lists).typing ? source.addressText.trim() : ''
  return { own, fromSource, typing: d.address === 'new' || (own.length === 0 && !fromSource) }
}

/** One assured changed; those of the same new company follow its name */
export function updateAssureds(
  list: AssuredDraft[],
  key: string,
  update: (d: AssuredDraft) => AssuredDraft
): AssuredDraft[] {
  const next = list.map((x) => (x.key === key ? update(x) : x))
  const changed = next.find((x) => x.key === key)
  return next.map((x) =>
    changed && x.fromKey === key ? { ...x, name: changed.name, type: changed.type } : x
  )
}

/** One assured taken out. The first of those with the same new company takes the company over */
export function removeAssured(list: AssuredDraft[], key: string): AssuredDraft[] {
  const gone = list.find((x) => x.key === key)
  const rest = list.filter((x) => x.key !== key)
  const heir = rest.find((x) => x.fromKey === key)
  if (!gone || !heir) return rest
  const withAddress = (x: AssuredDraft): AssuredDraft =>
    x.address === 'same'
      ? { ...x, address: 'new', addressText: gone.addressText, addressLabel: gone.addressLabel }
      : x
  return rest.map((x) => {
    if (x.key === heir.key)
      return {
        ...withAddress(x),
        fromKey: '',
        entityId: gone.entityId,
        name: gone.name,
        separate: gone.separate,
        type: gone.type,
        identifier: gone.identifier,
        email: gone.email,
        phone: gone.phone,
        papers: gone.papers,
        paperChoice: gone.paperChoice
      }
    if (x.fromKey !== key) return x
    return { ...(heir.address === 'same' ? x : withAddress(x)), fromKey: heir.key }
  })
}

/** Paper types of a company / person */
export const typesFor = (lists: AssuredLists, type: string): EntityDocumentType[] =>
  lists.docTypes.filter((t) => docTypeApplies(t.entityScope, type))

/** Papers with one type each, and the choice where several have the same */
export function papersOf(
  d: AssuredDraft,
  lists: AssuredLists
): { same: SameType[]; untyped: PaperCandidate[]; ready: PaperCandidate[] } {
  const types = typesFor(lists, d.type)
  const good = d.papers.filter((p) => !p.error)
  const ready = good.filter((p) => types.some((t) => t.id === p.typeId))
  const same = types.flatMap((t): SameType[] => {
    const files = ready.filter((p) => p.typeId === t.id)
    if (files.length < 2) return []
    return [
      sameTypeState(
        t.id,
        t.name,
        t.name,
        files.map((p) => ({ path: p.path, name: p.name, expiry: '', reading: false })),
        d.paperChoice[t.id]
      )
    ]
  })
  return { same, untyped: good.filter((p) => !ready.includes(p)), ready }
}

/** Something was entered that is worth keeping when the form is closed */
export const draftStarted = (d: AssuredDraft): boolean =>
  !!(d.name.trim() || d.role.trim() || d.papers.length) && !d.saved.linkId

/** A draft kept from before: a company deleted or merged since is looked for again by its name */
export const reopenDraft = (d: AssuredDraft, lists: AssuredLists): AssuredDraft => ({
  ...d,
  reading: false,
  error: undefined,
  ...(d.entityId &&
    !lists.entities.some((e) => e.id === d.entityId) && { entityId: '', address: '', saved: {} })
})

export interface AssuredRights {
  createCompany: boolean
  addRole: boolean
}

/** Why this assured cannot be saved yet ('' = it can) */
export function assuredProblem(
  d: AssuredDraft,
  lists: AssuredLists,
  others: AssuredDraft[],
  current: { entityId: string; role: string }[],
  can: AssuredRights
): string {
  if (!d.name.trim()) return 'Enter the company or person'
  const who = d.name.trim()
  if (!d.role.trim()) return `Enter the role of ${who}`
  if (d.reading) return `The papers of ${who} are still being read: wait a moment`
  if (d.saved.linkId) return paperProblem(d, lists)
  if (!d.entityId && !d.fromKey) {
    const same = sameNameEntities(lists.entities, d.name)
    if (same.length > 0 && !d.separate)
      return `${same.length} companies are named ${who}: pick one from the list`
    if (d.separate && !d.identifier.trim())
      return `Fill in the identifier of ${who}, to tell it from the other company with this name`
    if (!can.createCompany)
      return `${who} is not in the Directory: pick one from the list, or ask for it to be added (below the name)`
  }
  if (!can.addRole && !lists.roles.some((r) => sameRole(r.name, d.role)))
    return `"${d.role.trim()}" is not in the list of roles: pick one, or ask for it to be added (below the role)`
  if (d.entityId && current.some((c) => c.entityId === d.entityId && sameRole(c.role, d.role)))
    return `${who} is already ${d.role.trim()} on this vessel`
  const companyKey = (x: AssuredDraft): string => {
    const from = x.fromKey ? [d, ...others].find((o) => o.key === x.fromKey) : undefined
    return x.entityId || from?.entityId || x.fromKey || x.key
  }
  if (others.some((o) => companyKey(o) === companyKey(d) && sameRole(o.role, d.role)))
    return `${who} is entered twice as ${d.role.trim()}`
  if (
    !d.entityId &&
    !d.fromKey &&
    others.some(
      (o) =>
        !o.entityId &&
        !o.fromKey &&
        !o.saved.linkId &&
        tidy(o.name) === tidy(d.name) &&
        tidy(o.identifier) === tidy(d.identifier)
    )
  )
    return `${who} is entered twice as a new company: in one of them, pick it from the list`
  if (d.address === 'new' && !d.addressText.trim()) return `Enter the address of ${who}`
  return paperProblem(d, lists)
}

/** Why the assureds of a form cannot be saved yet ('' = they can) */
export function assuredsProblem(
  assureds: AssuredDraft[],
  lists: AssuredLists | null,
  rights: AssuredRights
): string {
  if (!lists) return ''
  for (const [i, d] of assureds.entries()) {
    const issue = assuredProblem(
      d,
      lists,
      assureds.filter((x) => x.key !== d.key),
      [],
      rights
    )
    if (issue) return `Assured ${i + 1}: ${issue}`
  }
  return ''
}

function paperProblem(d: AssuredDraft, lists: AssuredLists): string {
  const { same, untyped } = papersOf(d, lists)
  if (untyped.length > 0) return `Choose the type of ${untyped[0].name}`
  const open = same.find(sameTypeUndecided)
  return open ? `Several files of one type: choose what to do with ${open.title}` : ''
}

/**
 * Saves one assured step by step: role, company (with its sanctions check), address, link to the
 * vessel, papers. Returns the draft with what was saved and, when a step failed, its error: saving
 * it again goes on from there.
 */
export async function saveAssured(
  draft: AssuredDraft,
  vesselId: string,
  folder: string | null,
  lists: AssuredLists,
  source: AssuredDraft | undefined,
  onWarning: (text: string) => void,
  /** Since when it is on the vessel (yyyy-mm-dd) */
  fromDate?: string,
  /** False: in the Directory only (it goes on a policy, or is on the vessel already) */
  onVessel = true
): Promise<AssuredDraft> {
  const d: AssuredDraft = { ...draft, saved: { ...draft.saved }, error: undefined }
  const name = d.name.trim()
  try {
    if (!d.saved.linkId) {
      const role = d.role.trim()
      if (!lists.roles.some((r) => sameRole(r.name, role))) {
        // Another assured of this form may have added it a moment ago
        const now = await window.api.getAssuredRoles()
        if (!Array.isArray(now) || !now.some((r) => sameRole(r.name, role)))
          ok(await window.api.addAssuredRole({ name: role }))
      }
      if (!d.saved.entityId) {
        d.saved.entityId = d.entityId || source?.saved.entityId
        if (d.fromKey && !d.saved.entityId)
          throw new Error(`${name} has to be saved in its other role first`)
      }
      if (!d.saved.entityId) {
        const scan = await OfacService.checkNewRecord(name)
        if (scan.warning) onWarning(scan.warning)
        if (scan.result?.matchFound)
          onWarning(`Possible sanctions match for ${name}: check it in the Assured tab`)
        const created = ok(
          await window.api.addEntity({
            name,
            type: d.type,
            identifier: d.identifier.trim() || undefined,
            email: d.email.trim() || undefined,
            phone: d.phone.trim() || undefined,
            ...scan.fields
          })
        )
        d.saved.entityId = created.id
      }
      const entityId = d.saved.entityId
      if (!d.saved.addressId) {
        if (d.address === 'same') d.saved.addressId = source?.saved.addressId
        else if (d.address && d.address !== 'new') d.saved.addressId = d.address
        else if (d.addressText.trim() && addressChoices(d, source, lists).typing)
          d.saved.addressId = ok(
            await window.api.addEntityAddress({
              entityId,
              label: d.addressLabel.trim() || 'Main address',
              addressLine1: d.addressText.trim()
            })
          ).id
      }
      if (onVessel) {
        const link = ok(await window.api.addVesselAssured({ vesselId, entityId, role, fromDate }))
        d.saved.linkId = link.id
      }
    }
    if (d.saved.linkId && d.saved.addressId && !d.saved.addressSet) {
      await window.api.updateVesselAssuredAddress(d.saved.linkId, d.saved.addressId)
      d.saved.addressSet = true
    }
    const { same, ready } = papersOf(d, lists)
    if (ready.length > 0 && folder && d.saved.entityId) {
      const items = [
        ...ready
          .filter((p) => !same.some((s) => s.key === p.typeId))
          .map((p) => ({ path: p.path, documentTypeId: p.typeId as string, expiryDate: null })),
        ...same.flatMap((s) => sameTypeItems(s, s.key))
      ]
      const results = await window.api.fileEntityDocuments(
        vesselId,
        folder,
        d.saved.entityId,
        items
      )
      results.filter((r) => r.renameError).forEach((r) => onWarning(r.renameError as string))
      const failed = results.filter((r) => !r.ok)
      // A joined file answers for all its parts
      const failedPaths = new Set(
        items
          .filter((i) => failed.some((f) => f.path === i.path))
          .flatMap((i) => ('join' in i && i.join) || [i.path])
      )
      d.papers = d.papers.filter((p) => failedPaths.has(p.path))
      if (failed.length > 0)
        d.error = `${name} is added, but ${failed.length === 1 ? 'a paper was' : 'some papers were'} not filed: ${failed[0].error}`
    }
  } catch (e) {
    d.error = `${name}: ${(e instanceof Error && e.message) || 'not saved'}`
  }
  return d
}

/** Every assured of the form, those that others take their company from first */
export async function saveAssureds(
  drafts: AssuredDraft[],
  vesselId: string,
  folder: string | null,
  lists: AssuredLists,
  onWarning: (text: string) => void,
  fromDate?: string
): Promise<AssuredDraft[]> {
  const done = new Map(drafts.map((d) => [d.key, d]))
  for (const d of [...drafts.filter((x) => !x.fromKey), ...drafts.filter((x) => x.fromKey)])
    done.set(
      d.key,
      await saveAssured(d, vesselId, folder, lists, done.get(d.fromKey), onWarning, fromDate)
    )
  return drafts.map((d) => done.get(d.key) as AssuredDraft)
}
