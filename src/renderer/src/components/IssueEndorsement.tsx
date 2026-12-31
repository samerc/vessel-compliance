import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, FileText, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PolicyEndorsement, SanctionsScreening } from '../../../shared/types'
import {
  advicesOf,
  asWording,
  BALANCE_WORDING,
  closingCase,
  ENDORSED_FIELDS,
  INSURED_VALUES,
  TEXT_SECTIONS,
  hasText,
  type TextSectionKey,
  endorsementBody,
  endorsementProblem,
  endorsementSubject,
  leadCase,
  missingNumbers,
  nextEndorsementNumber,
  premiumCase,
  stampsOf,
  valuesOfCase,
  wordingValues,
  WORDING_CASES,
  type EndorsedCompany,
  type EndorsementPage,
  type EndorsementPremium,
  type EndorsementToSave,
  type EndorsementWritten,
  type WordingCase
} from '../../../shared/endorsementPage'
import { addressForRole } from '../../../shared/assuredAddress'
import { isUnpaid } from '../../../shared/cancellation'
import { sameAssured, type EndorsedField } from '../../../shared/scanEndorsement'
import type { VesselParticulars } from '../../../shared/vesselParticulars'
import { EMPTY_VESSEL_PARTICULARS } from '../../../shared/vesselParticulars'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import KeptNote from './KeptNote'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { planEndorsements, type EndorsementPlan } from '../utils/endorsementChanges'
import {
  daysLeft,
  newPremium,
  premiumDraftOf,
  premiumOf,
  type PremiumDraft
} from '../utils/endorsementPremium'
import { paidOnRecord, type CancelReturn } from '../utils/cancellationChoice'
import { asArray, ok } from '../utils/ipc'
import {
  draftOf,
  emptyDraft,
  filedOf,
  headingFor,
  loadEndorsementContext,
  pageFor,
  premiumWording,
  wordingsOf,
  type BeforeChange,
  type EndorsablePolicy,
  type EndorsementContext,
  type EndorsementDraft,
  type EndorsementHeading,
  writtenHeading
} from '../utils/issueEndorsement'
import { promptDialog } from './DialogHost'
import BlueCardsReissue from './BlueCardsReissue'
import EndorsementChanges from './EndorsementChanges'
import EndorsementPremiumForm from './EndorsementPremiumForm'
import EndorsementTop from './EndorsementTop'
import { PageViewer } from './PdfPages'
import PolicyRecordFix from './PolicyRecordFix'
import RichTextEditor from './RichTextEditor'
import { ScreeningPanel } from './ScreeningPanel'
import { Combobox, DateInput, Field, Modal, MoneyInput, Spinner } from './ui'
import { VesselParticularsFields } from './VesselParticulars'
import type { CardRecord } from '../utils/blueCardSource'
import { usePolicyFolder } from './usePolicyFolder'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** What the window opens with */
export interface EndorsementStart {
  /** The policy it is opened from: only this one is ticked */
  policyId?: string
  /** Or these */
  policyIds?: string[]
  /** Changes made on the vessel already */
  fields?: Partial<Record<EndorsedField, string>>
  ends?: EndorsedCompany[]
  starts?: EndorsedCompany[]
  /** Their effective date */
  date?: string
  before?: BeforeChange
  /** The policies were cancelled: it says so, with what goes back of each (by record) */
  cancel?: { reason: string; time?: string; returns: Record<string, CancelReturn | null> }
  /** Their cancellation was sent and is withdrawn: what was credited is charged again (by record) */
  reinstate?: { time?: string; charges: Record<string, CancelReturn | null> }
  /** An endorsement written in the window, to change it */
  edit?: PolicyEndorsement
}

const PREVIEW = 'Preparing the page...'

type CardsToReplace = { policyId?: string; record?: CardRecord; date: string }

interface Row {
  policy: EndorsablePolicy
  on: boolean
  /** The row it was saved as */
  id: string | null
  number: number
  /** Typed over the heading */
  heading: Partial<EndorsementHeading>
  /** Subject and date of earlier ones the app does not have */
  earlier: Record<number, { subject: string; date: string }>
  premium: PremiumDraft | null
  /** Its Word files are written */
  done: EndorsementWritten | null
}

/** What was typed, without the policies themselves: they are read again */
interface KeptEndorsement {
  /** What the window opened with then */
  fresh: string
  draft: EndorsementDraft
  subject: string | null
  open: string[]
  rows: (Pick<Row, 'on' | 'id' | 'number' | 'heading' | 'earlier' | 'premium'> & {
    record: string
  })[]
}

const CHIPS: { key: EndorsedField; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'flag', label: 'Flag' },
  { key: 'classification', label: 'Class' },
  { key: 'builtYear', label: 'Year built' },
  { key: 'grossTonnage', label: 'Tonnage' },
  { key: 'callSign', label: 'Call sign' }
]

const premiumCaseOf = (p: EndorsementPage): WordingCase =>
  premiumCase(!!p.premium?.isReturn, !!p.cancel)
/** "Noon Lebanon Local Standard Time", in the words of the policy's own time */
const timeLike = (time: string, policyTime: string): string =>
  `${time === '12:00' ? 'Noon' : time} ${policyTime.split(' ').slice(1).join(' ')}`.trim()

const inQuotes = (s: string): string => (s.length > 40 ? `${s.slice(0, 40)}...` : s)

/**
 * An endorsement for one or more policies of a vessel, whether the app made them or not: what
 * changes, in the office's words, as a Word file in the folder of the policy.
 */
export default function IssueEndorsement({
  vesselId,
  start,
  onChanged,
  onClose
}: {
  vesselId: string
  start: EndorsementStart
  /** Endorsements were saved, or the vessel was updated with them */
  onChanged: () => void
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const { hasPermission, user } = useAuth()
  const [ctx, setCtx] = useState<EndorsementContext | null>(null)
  const [draft, setDraft] = useState<EndorsementDraft>(emptyDraft)
  const [rows, setRows] = useState<Row[]>([])
  const [before, setBefore] = useState<BeforeChange>()
  const [open, setOpen] = useState<Set<string>>(new Set())
  /** null = as the app words it */
  const [subject, setSubject] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [preview, setPreview] = useState<{ pdf: PDFDocumentProxy; page: number } | null>(null)
  const [blocked, setBlocked] = useState<SanctionsScreening | null>(null)
  const [plan, setPlan] = useState<EndorsementPlan | null>(null)
  const [updating, setUpdating] = useState(false)
  /** The policies whose blue cards name what changed, one after the other */
  const [cards, setCards] = useState<CardsToReplace[]>([])
  const [renewing, setRenewing] = useState(false)
  const dirty = useRef(false)
  const editing = !!start.edit
  // Closed before it was saved: it comes back
  const workKey = keptKey(
    'endorsement',
    user?.id,
    [
      vesselId,
      start.edit?.id || (start.cancel ? 'cancel' : start.reinstate ? 'reinstate' : 'new'),
      start.policyId || ''
    ].join(':')
  )
  const fresh = useRef('')
  const [kept, setKept] = useState<{ at: number; work: KeptEndorsement; used: boolean } | null>(
    null
  )
  const [round, setRound] = useState(0)
  /** The policy being changed, over this window */
  const [fixing, setFixing] = useState<EndorsablePolicy | null>(null)
  const applyKept = (work: KeptEndorsement): void => {
    dirty.current = true
    setDraft(work.draft)
    setSubject(work.subject)
    setOpen(new Set(work.open))
    setRows((l) =>
      l.map((r) => {
        const k = work.rows.find((x) => x.record === r.policy.record.id)
        if (!k) return r
        // Saved already (its Word file was not made): the same one goes on, not a second one
        const same = !!k.id && r.policy.endorsements.some((e) => e.id === k.id)
        return {
          ...r,
          id: same ? k.id : r.id,
          on: k.on,
          heading: k.heading,
          earlier: k.earlier,
          premium: k.premium,
          // Its number may be taken since
          number: same || !r.policy.known.includes(k.number) ? k.number : r.number
        }
      })
    )
  }

  useEffect(() => {
    let live = true
    loadEndorsementContext(
      vesselId,
      [start.policyId || '', ...(start.policyIds || [])].filter(Boolean),
      start.cancel && (start.before?.day || start.date)
    )
      .then(async (c) => {
        if (!live) return
        const { edit } = start
        const mine = edit
          ? c.policies.filter((p) => p.endorsements.some((e) => e.id === edit.id))
          : start.cancel || start.reinstate
            ? c.policies.filter((p) =>
                [start.policyId, ...(start.policyIds || [])].includes(p.record.id)
              )
            : c.policies
        const opened = start.policyId
        if (!mine.length || (opened && !mine.some((p) => p.record.id === opened))) {
          showError(
            edit
              ? 'The policy of this endorsement was not found'
              : opened
                ? 'Give the policy its number first: the endorsement refers to it'
                : 'The vessel has no policy in force with a number'
          )
          onClose()
          return
        }
        const records = new Map(
          start.cancel || edit?.page?.cancel
            ? await Promise.all(
                mine
                  .filter((p) => !p.record.policyDocumentId)
                  .map(async (p) => [p.record.id, await paidOnRecord(p.record.id)] as const)
              )
            : []
        )
        if (!live) return
        setCtx(c)
        // A company that left already comes back in the heading, with its address
        setBefore(start.before && { ...start.before, ends: start.before.ends?.map(addressed(c)) })
        const back = (p: EndorsablePolicy): CancelReturn | null | undefined =>
          (start.cancel?.returns || start.reinstate?.charges)?.[p.record.id]
        const credit = (p: EndorsablePolicy): PremiumDraft | null => {
          const b = back(p)
          // Withdrawn: charged again as a whole
          const d = creditOf(p, start.reinstate && b ? { ...b, instalments: [], of: undefined } : b)
          return d && start.reinstate
            ? {
                ...d,
                isReturn: false,
                payments: d.payments.map((x) => ({ ...x, date: x.date || start.date || '' }))
              }
            : d
        }
        setRows(
          mine.map((policy) => ({
            policy: {
              ...policy,
              premium: {
                ...policy.premium,
                paid: back(policy)?.paid ?? records.get(policy.record.id)?.paid,
                // Of the policy itself, else read from its scan
                dueDates:
                  [back(policy)?.dueDates, policy.premium.dueDates].find((l) => l?.length) ||
                  records.get(policy.record.id)?.dueDates ||
                  []
              }
            },
            on: edit
              ? true
              : start.policyIds
                ? start.policyIds.includes(policy.record.id)
                : !start.policyId || policy.record.id === start.policyId,
            id: edit?.id || null,
            number: edit?.endorsementNumber || nextEndorsementNumber(policy.known),
            // The heading stays as it was written: the vessel may have changed since
            heading: writtenHeading(edit?.page),
            earlier: {},
            premium: edit?.page?.premium
              ? premiumDraftOf(
                  edit.page.premium,
                  daysLeft(edit.page.from, edit.page.dates[0].date, edit.page.to)
                )
              : credit(policy),
            done: null
          }))
        )
        const base = edit?.page ? draftOf(edit.page) : { ...emptyDraft(), stamps: c.stamps || null }
        // A policy that has not started yet: from its first day
        const from = mine.find((p) => p.record.id === opened)?.heading.from
        if (!edit && from && base.dates[0].date < from)
          base.dates = [{ ...base.dates[0], date: from }]
        const d: EndorsementDraft = {
          ...base,
          ...(start.fields && { fields: start.fields }),
          ...(start.ends && { ends: start.ends.map(addressed(c)) }),
          ...(start.starts && { starts: start.starts.map(addressed(c)) }),
          ...(start.date && {
            dates: [
              {
                ...base.dates[0],
                date: start.date,
                ...((start.cancel || start.reinstate)?.time && {
                  time: timeLike(
                    (start.cancel || start.reinstate)?.time || '',
                    mine[0].heading.fromTime
                  )
                })
              }
            ]
          }),
          ...(start.cancel && { cancel: true }),
          ...(start.reinstate && { reinstate: true })
        }
        // The balance of the premium is still claimed
        if (start.cancel && isUnpaid(start.cancel.reason)) {
          const own = wordingsOf(c.wordings, 'end_cancel_closing')
          const text = own.find((w) => w.name === BALANCE_WORDING)?.text
          if (text) d.texts = { ...d.texts, end_cancel_closing: text }
        }
        setDraft(d)
        // The usual subject keeps following the changes; one typed by hand stays
        setSubject(
          edit?.page && edit.subject === endorsementSubject(edit.page)
            ? null
            : edit?.subject || null
        )
        fresh.current = JSON.stringify([
          d,
          start,
          mine.map((x) => [x.record.id, x.known, x.heading])
        ])
        setOpen(
          new Set([
            ...Object.keys(d.fields).filter((k) => d.fields[k as EndorsedField]),
            ...(d.ends.length || d.starts.length ? ['companies'] : []),
            ...(d.paragraphs.length || d.extra ? ['text'] : []),
            ...(Object.keys(d.values).length ? ['values'] : []),
            ...TEXT_SECTIONS.flatMap((s) => (d.sections?.[s.key] ? [s.key] : [])),
            ...(edit?.page?.premium || mine.some((p) => credit(p)) ? ['premium'] : [])
          ])
        )
        const found = readKept<KeptEndorsement>(workKey)
        const same = found?.value.fresh === fresh.current
        setKept(found && { at: found.at, work: found.value, used: same })
        if (found && same) applyKept(found.value)
      })
      .catch((e) => {
        if (!live) return
        showError(messageOf(e, 'The vessel could not be loaded'))
        onClose()
      })
    return () => {
      live = false
    }
    // Loaded once per opening, and when started again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vesselId, round])
  useEffect(() => {
    if (!dirty.current || rows.some((r) => r.done)) return
    keepWork<KeptEndorsement>(workKey, {
      fresh: fresh.current,
      draft,
      subject,
      open: [...open],
      rows: rows.map(({ policy, on, id, number, heading, earlier, premium }) => ({
        record: policy.record.id,
        id,
        on,
        number,
        heading,
        earlier,
        premium
      }))
    })
  }, [draft, subject, open, rows, workKey])
  const startAgain = (): void => {
    forgetWork(workKey)
    dirty.current = false
    if (kept?.used) setRound((n) => n + 1)
    setKept(null)
  }

  /** The policies as they are now: what was typed here stays */
  const reread = async (): Promise<void> => {
    const c = await loadEndorsementContext(
      vesselId,
      [start.policyId || '', ...(start.policyIds || [])].filter(Boolean),
      start.cancel && (start.before?.day || start.date)
    )
    const next = rows.map((r): Row => {
      const now = c.policies.find((p) => p.record.id === r.policy.record.id)
      if (!now) return r
      const old = r.policy.heading
      const names = (l: EndorsedCompany[]): string =>
        JSON.stringify(l.map((x) => [x.name, x.role]).sort())
      // What this page prints by itself follows what was changed on the policy
      const heading = { ...r.heading }
      for (const k of ['from', 'to', 'careOf'] as const)
        if (heading[k] !== undefined && now.heading[k] !== old[k]) heading[k] = now.heading[k]
      if (heading.insured)
        heading.insured =
          names(now.heading.insured) !== names(old.insured)
            ? now.heading.insured
            : heading.insured.map((x) =>
                x.address
                  ? x
                  : {
                      ...x,
                      address: now.heading.insured.find((n) => sameAssured(n, x))?.address || ''
                    }
              )
      return {
        ...r,
        heading,
        policy: {
          ...now,
          premium: {
            ...now.premium,
            dueDates: r.policy.premium.dueDates,
            paid: r.policy.premium.paid
          }
        }
      }
    })
    const [d, opened] = JSON.parse(fresh.current || '[]') as unknown[]
    fresh.current = JSON.stringify([
      d,
      opened,
      next.map((x) => [x.policy.record.id, x.policy.known, x.policy.heading])
    ])
    setCtx(c)
    setRows(next)
  }
  /** A policy filled in on the vessel is changed over this window; one of the app on its page */
  const changePolicy = (r: Row): void => {
    const { record } = r.policy
    if (!record.policyDocumentId || !record.linkedPolicyStatus) return setFixing(r.policy)
    if (dirty.current)
      showToast('What you entered is kept: open the endorsement again to go on', 'info')
    onClose()
    window.dispatchEvent(
      new CustomEvent('app-open-record', {
        detail: {
          type: 'policy',
          id: record.policyDocumentId,
          edit: 'period',
          fromVessel: vesselId
        }
      })
    )
  }

  const wordings = useMemo(() => ctx?.wordings || [], [ctx])
  const headingOf = (r: Row): EndorsementHeading => ({
    ...(editing ? r.policy.heading : headingFor(r.policy, r.number, before)),
    ...r.heading
  })
  const daysOf = (r: Row): ReturnType<typeof daysLeft> => {
    const h = headingOf(r)
    return daysLeft(h.from, draft.dates[0].date, h.to)
  }
  const premiumFor = (r: Row): EndorsementPremium | null =>
    r.premium &&
    premiumOf(
      r.premium,
      daysOf(r),
      premiumWording(draft, wordings, r.premium),
      r.policy.premium.dueDates
    )
  // The vessel before the change; one opened again keeps what it was written with
  const was = { ...ctx?.vessel.now, ...before?.fields, ...start.edit?.page?.was }
  const pageOf = (r: Row): EndorsementPage =>
    pageFor(draft, headingOf(r), r.number, wordings, premiumFor(r), r.policy, was)
  const active = rows.filter((r) => r.on)
  const pages = active.map(pageOf)
  // No advice for a premium: the one for the stamps can be made
  const unpaid = active.filter((_, i) => !advicesOf(pages[i].premium).premium)
  const unsigned = active.filter(
    (r) => r.policy.record.linkedPolicyStatus === 'active' && !r.policy.record.linkedPolicySigned
  )
  const autoSubject = pages[0] ? endorsementSubject({ ...pages[0], ends: draft.ends }) : ''
  const finalSubject = (subject ?? autoSubject).trim()

  // The folder of the first policy ticked: they share the vessel's
  const lead = active[0]?.policy.record.id || ''
  const place = usePolicyFolder(lead, ctx?.vessel.vessel)

  const change = (patch: Partial<EndorsementDraft>): void => {
    dirty.current = true
    setRows((l) => (l.some((r) => r.done) ? l.map((r) => ({ ...r, done: null })) : l))
    setDraft((d) => ({ ...d, ...patch }))
  }
  const patchRow = (id: string, patch: Partial<Row>): void => {
    dirty.current = true
    setRows((l) => l.map((r) => (r.policy.record.id === id ? { ...r, done: null, ...patch } : r)))
  }
  const setPremiums = (of: (r: Row) => PremiumDraft | null): void => {
    dirty.current = true
    setRows((l) => l.map((r) => ({ ...r, done: null, premium: of(r) })))
  }
  const premiumStart = (r: Row): PremiumDraft => ({
    ...newPremium(r.policy.premium),
    // Payable from the day it takes effect, until another date is given
    ...(draft.cancel
      ? { isReturn: true }
      : { payments: [{ date: draft.dates[0].date, amount: null }] })
  })
  const setSection = (key: TextSectionKey, html: string): void =>
    change({ sections: { ...draft.sections, [key]: html } })
  const toggle = (key: string): void => {
    const next = new Set(open)
    if (next.delete(key)) {
      if (key === 'companies') change({ ends: [], starts: [] })
      else if (key === 'text') change({ paragraphs: [], extra: '' })
      else if (key === 'values') change({ values: {} })
      else if (TEXT_SECTIONS.some((s) => s.key === key)) setSection(key as TextSectionKey, '')
      else if (key === 'premium') setPremiums(() => null)
      else change({ fields: { ...draft.fields, [key]: '' } })
    } else {
      next.add(key)
      if (key === 'companies' && !draft.ends.length && !draft.starts.length) change({ starts: [] })
      if (key === 'premium') setPremiums((r) => (r.on ? premiumStart(r) : null))
    }
    setOpen(next)
  }

  const problemOf = (): string => {
    if (!active.length) return 'Tick the policy to endorse'
    for (const k of CHIPS)
      if (open.has(k.key) && !draft.fields[k.key]?.trim())
        return `Enter the new ${k.label.toLowerCase()}, or click ${k.label} again to take it out`
    if (open.has('values') && !Object.values(draft.values).some(Boolean))
      return 'Enter the new insured value, or click Insured value again to take it out'
    for (const s of TEXT_SECTIONS)
      if (open.has(s.key) && !hasText(draft.sections?.[s.key]))
        return `Write the new ${s.label.toLowerCase()}, or click ${s.label} again to take them out`
    if (open.has('premium') && !active.some((r) => r.premium))
      return 'Enter the premium, or click Premium again to take it out'
    for (const [i, page] of pages.entries()) {
      const r = active[i]
      if (!(r.number > 0)) return `Enter the endorsement number of ${r.policy.label}`
      // Its own, when it was saved before
      const own = r.policy.endorsements.find((e) => e.id === r.id)?.endorsementNumber
      if (r.policy.known.includes(r.number) && r.number !== own)
        return `${r.policy.label} already has an endorsement No. ${r.number}`
      const half = Object.entries(r.earlier).find(([, e]) => !!e.subject.trim() !== !!e.date)
      if (half) return `Endorsement No. ${half[0]} needs its subject and its date, or neither`
      const problem = endorsementProblem(page)
      if (problem) return active.length > 1 ? `${r.policy.label}: ${problem}` : problem
      // The company is on another policy only
      if (draft.ends.length && !page.ends.length && !leadCase(page) && !page.extra)
        return `None of the ticked companies is on ${r.policy.label}: untick the policy`
    }
    if (!finalSubject) return 'Enter the subject: it is in the name of the file'
    return ''
  }

  /** Rows of the database, for what was saved */
  const save = async (): Promise<Row[]> => {
    // One whose Word file is made stays as it is: saved again it would be a draft
    const unmade = active.flatMap((r, i) => (r.done ? [] : [{ r, page: pages[i] }]))
    const list = unmade.map(({ r, page }): EndorsementToSave => ({
      id: r.id,
      vesselPolicyId: r.policy.record.id,
      number: r.number,
      subject: finalSubject,
      page,
      earlier: missingNumbers(r.number, r.policy.known).flatMap((n) => {
        const e = r.earlier[n]
        return e?.subject.trim() && e.date
          ? [{ number: n, subject: e.subject.trim(), date: e.date }]
          : []
      })
    }))
    const ids = list.length ? await window.api.endorsementSaveAll(list) : []
    dirty.current = false
    forgetWork(workKey)
    const saved = active.map((r) => {
      const at = unmade.findIndex((o) => o.r === r)
      if (at < 0) return r
      return {
        ...r,
        id: ids[at],
        // The earlier ones are rows now: they are not sent twice
        earlier: {},
        policy: {
          ...r.policy,
          known: [...new Set([...r.policy.known, ...list[at].earlier.map((e) => e.number)])]
        }
      }
    })
    setRows((l) => l.map((r) => saved.find((s) => s.policy.record.id === r.policy.record.id) || r))
    onChanged()
    return saved
  }

  const saveDraft = async (): Promise<void> => {
    const problem = problemOf()
    if (problem) {
      showError(problem)
      return
    }
    setBusy('Saving...')
    try {
      await save()
      showSuccess('Draft saved: it is in the endorsements of the policy')
      onClose()
    } catch (e) {
      showError(messageOf(e, 'The endorsement was not saved'))
    } finally {
      setBusy('')
    }
  }

  /** The parties named are checked before their Word file is made; null = nothing stops it */
  const hitOf = async (id: string, page: EndorsementPage): Promise<SanctionsScreening | null> => {
    if (!page.starts.length && !page.fields.name) return null
    const last = asArray<SanctionsScreening>(await window.api.screeningList('endorsement', [id]))[0]
    const row = await window.api.endorsementGet(id)
    const passes = (s: SanctionsScreening): boolean =>
      s.outcome === 'CLEAR' || (!!s.overrideAt && s.outcome !== 'MATCH')
    if (last && row && passes(last) && new Date(last.createdAt) >= new Date(row.updatedAt))
      return null
    const s = await window.api.screeningCreate({
      trigger: 'endorsement',
      contextType: 'endorsement',
      contextId: id
    })
    return passes(s) ? null : s
  }

  /** The active blue cards print the flag, the name and the owner: they are replaced then */
  const cardsOf = async (saved: Row[]): Promise<CardsToReplace[]> => {
    if (!hasPermission('policies:manage')) return []
    const found: CardsToReplace[] = []
    for (const [i, r] of saved.entries()) {
      const { fields, starts, ends, dates } = pages[i]
      const { id, policyDocumentId } = r.policy.record
      const owner = [...starts, ...ends].some((c) => /owner/i.test(c.role))
      if (r.policy.code !== 'P' || !(fields.flag || fields.name || owner)) continue
      // Those of a policy typed in Word are looked for in its folder, in the window
      const list = policyDocumentId
        ? asArray(await window.api.policyGetBlueCards(policyDocumentId))
        : null
      if (list && !list.some((c) => c.status === 'active')) continue
      const about = fields.flag ? /flag/i : fields.name ? /name/i : /owner/i
      found.push({
        ...(policyDocumentId ? { policyId: policyDocumentId } : { record: { id, vesselId } }),
        date: (dates.find((d) => about.test(d.about)) || dates[0]).date
      })
    }
    return found
  }

  const create = async (): Promise<void> => {
    const problem = problemOf() || place.problem
    if (problem) {
      showError(problem)
      return
    }
    setBlocked(null)
    try {
      setBusy('Saving...')
      const saved = await save()
      const { endorsementWordFiles } = await import('../services/PolicyExportService')
      for (const [i, r] of saved.entries()) {
        // Written before a check stopped the others
        if (r.done) continue
        const id = String(r.id)
        setBusy('Sanctions check...')
        const hit = await hitOf(id, pages[i])
        if (hit) {
          setBlocked(hit)
          return
        }
        setBusy(`Writing endorsement No. ${r.number}...`)
        const written = await window.api.endorsementWriteFile(
          id,
          await endorsementWordFiles(pages[i], r.number),
          place.chosen,
          place.when
        )
        const done = r.policy.record.id
        setRows((l) => l.map((x) => (x.policy.record.id === done ? { ...x, done: written } : x)))
      }
      onChanged()
      setCards(await cardsOf(saved).catch(() => []))
      // The vessel's record gets what they change, when it does not have it yet
      setPlan(
        await planEndorsements(
          vesselId,
          saved.map((r, i) => filedOf(r.policy, pages[i], r.number, finalSubject)),
          {
            particulars: hasPermission('vessels:edit'),
            companies: hasPermission('assureds:manage'),
            addresses: hasPermission('entities:edit')
          }
        ).catch(() => null)
      )
    } catch (e) {
      showError(messageOf(e, 'The endorsement was not made'))
    } finally {
      setBusy('')
    }
  }

  const showPreview = async (r: Row): Promise<void> => {
    const problem = problemOf()
    if (problem) {
      showError(problem)
      return
    }
    setBusy(PREVIEW)
    try {
      const { previewEndorsement } = await import('../services/PolicyExportService')
      const data = await previewEndorsement(pageOf(r), r.number)
      setPreview({ pdf: await pdfjs.getDocument({ data }).promise, page: 0 })
    } catch (e) {
      showError(messageOf(e, 'The page could not be shown'))
    } finally {
      setBusy('')
    }
  }

  const close = (): void => {
    if (busy) return
    if (dirty.current)
      showToast('Not saved yet, but kept on this PC: open it again to go on with it', 'info')
    onClose()
  }

  const saveWording = async (kind: WordingCase | TextSectionKey, text: string): Promise<void> => {
    const name = (await promptDialog('Name of this wording'))?.trim()
    if (!name) return
    try {
      await window.api.endorsementAddTemplate({ name, sectionKey: kind, content: text })
      const list = asArray(await window.api.endorsementGetTemplates())
      setCtx((c) => c && { ...c, wordings: list })
      showSuccess(`Wording "${name}" saved`)
    } catch (e) {
      showError(messageOf(e, 'The wording was not saved'))
    }
  }

  const openFile = async (id: string, title: string): Promise<void> => {
    try {
      if (!ok(await window.api.endorsementOpenFile(id, title)))
        showError('The file is no longer there')
    } catch (e) {
      showError(messageOf(e, 'The file could not be opened'))
    }
  }

  const nextCards = (): void => {
    if (cards.length > 1) setCards((l) => l.slice(1))
    else onClose()
  }
  if (renewing && cards.length)
    return (
      <BlueCardsReissue
        key={cards[0].policyId || cards[0].record?.id}
        {...cards[0]}
        before={{
          name: was.name,
          flag: was.flag,
          callSign: was.callSign,
          grossTonnage: was.grossTonnage
        }}
        onDone={() => {
          onChanged()
          nextCards()
        }}
        onClose={nextCards}
      />
    )

  if (updating && plan)
    return (
      <EndorsementChanges
        plan={plan}
        onSaved={onChanged}
        onClose={(done) => {
          setUpdating(false)
          if (!done) return
          // The new cards print the vessel as it is now
          if (cards.length) setRenewing(true)
          else onClose()
        }}
      />
    )

  const written = rows.filter((r) => r.done)
  if (written.length && written.length === active.length && !busy)
    return (
      <Modal
        title={written.length > 1 ? 'Endorsements ready' : 'Endorsement ready'}
        icon={<FileText size={18} />}
        onClose={onClose}
        width={620}
        footer={
          <>
            <button
              className={plan || cards.length ? 'btn-secondary' : 'btn-primary'}
              onClick={onClose}
            >
              Close
            </button>
            {plan && (
              <button className="btn-primary" onClick={() => setUpdating(true)}>
                Update the vessel...
              </button>
            )}
            {!plan && cards.length > 0 && (
              <button className="btn-primary" onClick={() => setRenewing(true)}>
                New blue cards...
              </button>
            )}
          </>
        }
      >
        <p style={{ marginTop: 0 }}>Print, sign and scan as usual. The Word files are saved:</p>
        <ul className="end-done">
          {written.flatMap((r) =>
            (r.done || []).map((f) => (
              <li key={f.path}>
                <span title={f.path}>{f.path.split(/[\\/]/).pop()}</span>
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => void openFile(String(r.id), f.title)}
                >
                  <FileText size={14} /> Open
                </button>
              </li>
            ))
          )}
        </ul>
        {pages.some((p) => stampsOf(p)) && (
          <p className="muted">
            The last page of the endorsement is the Debit Advice for the stamps, for the office
            only: leave it out when you print or send.
          </p>
        )}
        {plan && (
          <p className="muted" style={{ marginBottom: 0 }}>
            The vessel&apos;s record does not have these changes yet.
            {cards.length > 0 && ' The new blue cards come after it.'}
          </p>
        )}
        {!plan && cards.length > 0 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            The blue cards still show the vessel as it was: new ones cancel and replace them.
          </p>
        )}
      </Modal>
    )

  const now = ctx?.vessel.now
  const valueKinds = INSURED_VALUES.filter((v) => active.some((r) => r.policy.code === v.code))
  const closing = closingCase({ cancel: draft.cancel ? 'cover' : null })
  const usedCases: WordingCase[] = [
    ...new Set<WordingCase>([
      ...pages.flatMap((p) => leadCase(p) || []),
      ...(draft.fields.classification?.trim() ? (['end_class'] as const) : []),
      ...pages.flatMap((p) => (p.premium ? [premiumCaseOf(p)] : [])),
      closing
    ])
  ]
  const wordingField = (kind: WordingCase): React.JSX.Element | null => {
    // The closing of the policy with endorsements before it, so their numbers follow an edit
    const page =
      kind === closing
        ? pages.find((p) => p.earlier.length) || pages[0]
        : pages.find((p) => leadCase(p) === kind || (p.premium && premiumCaseOf(p) === kind)) ||
          pages[0]
    if (!page) return null
    const values = wordingValues(page)
    const filled = (t: string): string => t.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m)
    // Two that read the same here are one choice: nothing would change below
    const list = wordingsOf(wordings, kind).filter(
      (w, i, all) => all.findIndex((x) => filled(x.text) === filled(w.text)) === i
    )
    const ofPremium = page.premium && premiumCaseOf(page) === kind ? page.premium.text : null
    const text = ofPremium ?? draft.texts[kind] ?? list[0]?.text ?? ''
    const shown = filled(text)
    const known = list.findIndex((w) => filled(w.text) === shown)
    const setText = (t: string): void => change({ texts: { ...draft.texts, [kind]: t } })
    const label = WORDING_CASES.find((c) => c.key === kind)?.label || ''
    return (
      <div className="end-wording" key={kind}>
        <div className="end-wording-top">
          <label htmlFor={`w-${kind}`}>{label}</label>
          <select
            hidden={known === 0 && list.length === 1}
            aria-label={`Wording: ${label}`}
            value={known}
            onChange={(e) => {
              const w = list[Number(e.target.value)]
              if (w) setText(w.text)
            }}
          >
            {known < 0 && <option value={-1}>Edited here</option>}
            {list.map((w, i) => (
              <option key={`${w.name}-${i}`} value={i}>
                {w.name}
              </option>
            ))}
          </select>
          {known < 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => void saveWording(kind, text)}
            >
              <Save size={14} /> Save this wording
            </button>
          )}
        </div>
        <textarea
          id={`w-${kind}`}
          rows={2}
          value={shown}
          onChange={(e) => setText(asWording(e.target.value, valuesOfCase(kind, values)))}
        />
      </div>
    )
  }

  // Every company of the ticked policies, once
  const companies = active
    .flatMap((r) => headingOf(r).insured)
    .filter((c, i, all) => all.findIndex((x) => sameAssured(x, c)) === i)
  const setStart = (i: number, patch: Partial<EndorsedCompany>): void =>
    change({ starts: draft.starts.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const addressFor = (entityId: string | null | undefined, role: string): string =>
    addressForRole(entityId, role, [], ctx?.lists.addresses || [])?.addressLine1 || ''
  const paragraphs = wordingsOf(wordings, 'end_paragraph')
  const onlyFields = CHIPS.filter((c) => open.has(c.key)).map((c) => c.key)
  const particulars: VesselParticulars = { ...EMPTY_VESSEL_PARTICULARS, ...draft.fields }
  const body = pages[0] && endorsementBody(pages[0])

  return (
    <>
      <Modal
        title={`${editing ? 'Change' : 'New'} ${draft.cancel ? 'cancellation endorsement' : draft.reinstate ? 'reinstatement endorsement' : 'endorsement'}${ctx ? `: ${ctx.vessel.vessel.name}` : ''}`}
        icon={<FileText size={18} />}
        onClose={close}
        width={880}
        footer={
          <>
            <button
              className="btn-ghost"
              style={{ marginRight: 'auto' }}
              disabled={!!busy || !active.length}
              title={!active.length ? 'Choose what changes first' : undefined}
              onClick={() => void showPreview(active[0])}
            >
              {busy === PREVIEW ? <Loader2 size={16} className="spin" /> : <Eye size={16} />}{' '}
              {busy === PREVIEW ? busy : 'See the page'}
            </button>
            <button className="btn-secondary" onClick={close}>
              Close
            </button>
            <button
              className="btn-secondary"
              disabled={!!busy || !ctx}
              title={!ctx ? 'Still loading, wait a moment' : undefined}
              onClick={saveDraft}
            >
              Save draft
            </button>
            <button
              className="btn-primary"
              disabled={!!busy || !ctx}
              title={!ctx ? 'Still loading, wait a moment' : undefined}
              onClick={() => void create()}
            >
              {busy && busy !== PREVIEW ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <FileText size={16} />
              )}{' '}
              {busy === PREVIEW ? 'Create Word' : busy || 'Create Word'}
            </button>
          </>
        }
      >
        {!ctx ? (
          <Spinner />
        ) : (
          <fieldset disabled={!!busy} className="plain-fieldset">
            {kept && (
              <KeptNote
                at={kept.at}
                used={kept.used}
                onUse={() => {
                  applyKept(kept.work)
                  setKept({ ...kept, used: true })
                }}
                onAgain={startAgain}
              />
            )}
            <div className="form-section">
              <h4 className="form-section-title">Policies</h4>
              {rows.map((r) => {
                const id = r.policy.record.id
                const missing = r.on ? missingNumbers(r.number, r.policy.known) : []
                return (
                  <div key={id} className="end-policy">
                    <label className="end-policy-name">
                      <input
                        type="checkbox"
                        checked={r.on}
                        disabled={editing}
                        onChange={(e) =>
                          patchRow(id, {
                            on: e.target.checked,
                            premium:
                              e.target.checked && open.has('premium')
                                ? r.premium || premiumStart(r)
                                : r.premium
                          })
                        }
                      />
                      <span>
                        {r.policy.label}
                        {r.policy.record.status !== 'active' && (
                          <span className="muted"> ({r.policy.record.status})</span>
                        )}
                      </span>
                    </label>
                    {r.on && (
                      <label className="end-number">
                        Endorsement No.
                        <input
                          type="number"
                          min={1}
                          max={999}
                          aria-label={`Endorsement number of ${r.policy.label}`}
                          value={r.number || ''}
                          onChange={(e) =>
                            patchRow(id, { number: Math.trunc(Number(e.target.value)) || 0 })
                          }
                        />
                      </label>
                    )}
                    {missing.length > 0 && (
                      <div className="end-missing">
                        <span className="muted">
                          Not in the app yet. Fill what you know, or leave it empty:
                        </span>
                        {missing.map((n) => {
                          const e = r.earlier[n] || { subject: '', date: '' }
                          const set = (p: Partial<typeof e>): void =>
                            patchRow(id, { earlier: { ...r.earlier, [n]: { ...e, ...p } } })
                          return (
                            <div key={n} className="end-missing-row">
                              <span>No. {n}</span>
                              <input
                                aria-label={`Subject of endorsement ${n}`}
                                placeholder="Subject, e.g. Flag & Class"
                                value={e.subject}
                                onChange={(x) => set({ subject: x.target.value })}
                              />
                              <DateInput
                                aria-label={`Date of endorsement ${n}`}
                                value={e.date}
                                onChange={(x) => set({ date: x.target.value })}
                              />
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
              {unsigned.length > 0 && (
                <p className="muted" style={{ margin: '8px 0 0' }}>
                  {unsigned.map((r) => r.policy.label).join(', ')}: not signed yet. Printed again,
                  it still shows the vessel as it was before this endorsement.
                </p>
              )}
            </div>

            <div className="form-section">
              <h4 className="form-section-title">
                {draft.cancel
                  ? 'With the cancellation'
                  : draft.reinstate
                    ? 'The policy is in force again'
                    : 'What changes'}
              </h4>
              <div className="end-chips">
                {[
                  ...(draft.cancel || draft.reinstate
                    ? []
                    : [
                        ...CHIPS,
                        { key: 'companies', label: 'Owners, managers...' },
                        ...(valueKinds.length ? [{ key: 'values', label: 'Insured value' }] : []),
                        ...TEXT_SECTIONS
                      ]),
                  { key: 'premium', label: draft.cancel ? 'Credit premium' : 'Premium' },
                  { key: 'text', label: 'Other text' }
                ].map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    className={`chip${open.has(c.key) ? ' active' : ''}`}
                    aria-pressed={open.has(c.key)}
                    onClick={() => toggle(c.key)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {draft.cancel && !open.has('premium') && (
                <p className="muted" style={{ margin: '8px 0 0' }}>
                  No premium goes back: the endorsement only cancels the policy.
                </p>
              )}
              {onlyFields.length > 0 && (
                <div className="form-grid">
                  <VesselParticularsFields
                    value={particulars}
                    onChange={(p) => change({ fields: { ...draft.fields, ...p } })}
                    lists={ctx.vessel.lists}
                    hints={Object.fromEntries(
                      onlyFields.map((k) => [
                        k,
                        now?.[k] &&
                        now[k].toLowerCase() === (draft.fields[k] || '').trim().toLowerCase()
                          ? 'On the vessel already'
                          : `On the vessel now: ${now?.[k] || 'empty'}`
                      ])
                    )}
                    only={onlyFields}
                  />
                </div>
              )}
              {open.has('values') && (
                <div className="form-grid cols-3">
                  {valueKinds.map((v) => (
                    <Field
                      key={v.key}
                      label={`New ${v.label.replace(/^(?!H&M)./, (c) => c.toLowerCase())}`}
                    >
                      <MoneyInput
                        aria-label={`New ${v.label}`}
                        value={draft.values[v.key] ?? null}
                        onChange={(n) =>
                          change({ values: { ...draft.values, [v.key]: n || undefined } })
                        }
                      />
                    </Field>
                  ))}
                </div>
              )}
              {open.has('companies') && (
                <>
                  {companies.length > 0 && (
                    <div className="end-companies">
                      <b>Tick the companies that leave</b>
                      {companies.map((c) => (
                        <label key={`${c.name}|${c.role}`}>
                          <input
                            type="checkbox"
                            checked={draft.ends.some((x) => sameAssured(x, c))}
                            onChange={(e) =>
                              change({
                                ends: e.target.checked
                                  ? [...draft.ends, c]
                                  : draft.ends.filter((x) => !sameAssured(x, c))
                              })
                            }
                          />
                          <span>
                            {c.name} <span className="muted">({c.role})</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  {draft.starts.map((s, i) => (
                    <div key={i} className="end-new">
                      <Field label="New company" required>
                        <Combobox
                          value={s.name}
                          options={ctx.lists.entities}
                          getKey={(e) => e.id}
                          getLabel={(e) => e.name}
                          aria-label="New company"
                          placeholder="From the Directory, or a new name"
                          emptyText="Not in the Directory yet"
                          autoHighlight={false}
                          onSelect={(e) =>
                            setStart(i, {
                              name: e.name,
                              entityId: e.id,
                              address: addressFor(e.id, s.role) || s.address
                            })
                          }
                          onInputChange={(name) => {
                            const e = ctx.lists.entities.find(
                              (x) => x.name.trim().toLowerCase() === name.trim().toLowerCase()
                            )
                            setStart(i, {
                              name,
                              entityId: e?.id || null,
                              ...(e && !s.address && { address: addressFor(e.id, s.role) })
                            })
                          }}
                        />
                      </Field>
                      <Field label="Role" required>
                        <select
                          aria-label="Role of the new company"
                          value={s.role}
                          onChange={(e) => setStart(i, { role: e.target.value })}
                        >
                          <option value="">Choose...</option>
                          {[
                            ...new Set([
                              ...ctx.lists.roles.map((r) => r.name),
                              ...(s.role ? [s.role] : [])
                            ])
                          ].map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Address">
                        <textarea
                          rows={2}
                          value={s.address}
                          onChange={(e) => setStart(i, { address: e.target.value })}
                        />
                      </Field>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        title="Take it out"
                        aria-label={`Take out ${s.name || 'the new company'}`}
                        onClick={() => change({ starts: draft.starts.filter((_, j) => j !== i) })}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() =>
                      change({
                        starts: [
                          ...draft.starts,
                          {
                            name: '',
                            // The place left free is most often the one it takes
                            role:
                              draft.ends.find((e) => !draft.starts.some((s) => s.role === e.role))
                                ?.role || '',
                            address: '',
                            entityId: null
                          }
                        ]
                      })
                    }
                  >
                    <Plus size={14} /> Add a new company
                  </button>
                </>
              )}
              {TEXT_SECTIONS.filter((s) => open.has(s.key)).map((s) => {
                const own = draft.sections?.[s.key] || ''
                const saved = ctx.wordings.filter(
                  (w) => w.sectionKey === s.key || w.sectionKey === 'general'
                )
                return (
                  <div key={s.key} className="end-wording">
                    <div className="end-wording-top">
                      <label>New {s.label.toLowerCase()}</label>
                      {saved.length > 0 && (
                        <select
                          aria-label={`Saved texts: ${s.label}`}
                          value=""
                          onChange={(e) => {
                            const w = saved.find((x) => x.id === e.target.value)
                            if (w) setSection(s.key, hasText(own) ? own + w.content : w.content)
                          }}
                        >
                          <option value="">Add a saved text...</option>
                          {saved.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {hasText(own) && !saved.some((w) => w.content === own) && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => void saveWording(s.key, own)}
                        >
                          <Save size={14} /> Save this text
                        </button>
                      )}
                    </div>
                    <RichTextEditor
                      value={own}
                      onChange={(html) => setSection(s.key, html)}
                      minHeight={90}
                    />
                    {active.length > 1 && (
                      <p className="muted" style={{ margin: '4px 0 0' }}>
                        It goes on {active.map((r) => r.policy.label).join(' and ')}. For one of
                        them only, make a separate endorsement.
                      </p>
                    )}
                  </div>
                )
              })}
              {open.has('text') && (
                <div style={{ marginTop: 14 }}>
                  {paragraphs.map((w) => {
                    const on = draft.paragraphs.includes(w.text)
                    return (
                      <label key={w.name} className="end-check" title={w.text}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            change({
                              paragraphs: on
                                ? draft.paragraphs.filter((t) => t !== w.text)
                                : [...draft.paragraphs, w.text]
                            })
                          }
                        />
                        <span>{w.name}</span>
                      </label>
                    )
                  })}
                  {draft.paragraphs
                    .filter((t) => !paragraphs.some((w) => w.text === t))
                    .map((t) => (
                      <label key={t} className="end-check">
                        <input
                          type="checkbox"
                          checked
                          onChange={() =>
                            change({ paragraphs: draft.paragraphs.filter((x) => x !== t) })
                          }
                        />
                        <span>{inQuotes(t)}</span>
                      </label>
                    ))}
                  <RichTextEditor
                    value={draft.extra}
                    onChange={(extra) => change({ extra })}
                    minHeight={90}
                  />
                </div>
              )}
            </div>

            <div className="form-section">
              <h4 className="form-section-title">Effective date</h4>
              {draft.dates.map((d, i) => {
                const set = (p: Partial<typeof d>): void => {
                  change({ dates: draft.dates.map((x, j) => (j === i ? { ...x, ...p } : x)) })
                  const day = p.date
                  if (!i && day)
                    setRows((l) => l.map((r) => ({ ...r, premium: moved(r.premium, d.date, day) })))
                }
                return (
                  <div key={i} className="end-date">
                    <DateInput
                      aria-label="Effective date"
                      value={d.date}
                      onChange={(e) => set({ date: e.target.value })}
                    />
                    <input
                      aria-label="Time"
                      placeholder={pages[0]?.fromTime || 'Time'}
                      title="Empty: the time the policy starts"
                      value={d.time}
                      onChange={(e) => set({ time: e.target.value })}
                    />
                    {draft.dates.length > 1 && (
                      <>
                        <input
                          aria-label="What this date is for"
                          placeholder="e.g. Flag change"
                          value={d.about}
                          onChange={(e) => set({ about: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          title="Take this date out"
                          aria-label="Take this date out"
                          onClick={() => {
                            const dates = draft.dates.filter((_, j) => j !== i)
                            change({
                              dates: dates.length > 1 ? dates : [{ ...dates[0], about: '' }]
                            })
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                )
              })}
              <button
                type="button"
                className="link-btn"
                hidden={draft.cancel || draft.reinstate}
                onClick={() => {
                  // Each change with a date of its own, named as the office does
                  const names = endorsementSubjects(draft, pages[0])
                  change({
                    dates: [
                      ...draft.dates.map((d, i) => ({
                        ...d,
                        about: d.about || (names[i] ? `${names[i]} change` : '')
                      })),
                      {
                        ...draft.dates[0],
                        about: names[draft.dates.length]
                          ? `${names[draft.dates.length]} change`
                          : ''
                      }
                    ]
                  })
                }}
              >
                Another date for one of the changes
              </button>
              {datesOutside(draft, active, headingOf).map((t) => (
                <p key={t} className="scan-warning" role="alert">
                  {t}
                </p>
              ))}
            </div>

            {open.has('premium') && active.length > 0 && (
              <div className="form-section">
                <h4 className="form-section-title">Premium</h4>
                {active.map((r) => {
                  const id = r.policy.record.id
                  const result = premiumFor(r)
                  return r.premium && result ? (
                    <EndorsementPremiumForm
                      key={id}
                      label={r.policy.label}
                      value={r.premium}
                      result={result}
                      cancels={draft.cancel}
                      days={daysOf(r)}
                      banks={ctx.banks}
                      direct={r.policy.premium.direct}
                      ncb={r.policy.premium.ncb}
                      dueDates={r.policy.premium.dueDates}
                      paid={r.policy.premium.paid}
                      onChange={(premium) => patchRow(id, { premium })}
                      onRemove={() =>
                        active.filter((x) => x.premium).length > 1
                          ? patchRow(id, { premium: null })
                          : toggle('premium')
                      }
                    />
                  ) : (
                    <button
                      key={id}
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => patchRow(id, { premium: premiumStart(r) })}
                    >
                      <Plus size={14} /> Premium of {r.policy.label}
                    </button>
                  )
                })}
              </div>
            )}

            {body && (
              <div className="form-section">
                <h4 className="form-section-title">Wording</h4>
                {usedCases.map(wordingField)}
              </div>
            )}

            <div className="form-section">
              <h4 className="form-section-title">File</h4>
              <Field label="Subject" hint="In the name of the file and in the list of the policy">
                <input
                  value={subject ?? autoSubject}
                  maxLength={200}
                  onChange={(e) => {
                    dirty.current = true
                    setSubject(e.target.value)
                  }}
                />
              </Field>
              {(ctx.stamps > 0 || !!draft.stamps) && unpaid.length > 0 && (
                <label className="end-check">
                  <input
                    type="checkbox"
                    checked={!!draft.stamps}
                    onChange={(e) =>
                      change({
                        stamps: e.target.checked ? start.edit?.page?.stamps || ctx.stamps : null
                      })
                    }
                  />
                  <span>
                    Add the Debit Advice for the cost of stamps (LL{' '}
                    {(draft.stamps || ctx.stamps).toLocaleString('en-US')}) as the last page
                    {unpaid.length < active.length &&
                      ` of ${unpaid.map((r) => r.policy.label).join(' and ')}`}
                  </span>
                </label>
              )}
              {place.block}
            </div>

            <div style={{ maxWidth: 260, margin: '12px 0' }}>
              <Field label="Drawn up on">
                <DateInput
                  value={draft.issuedOn}
                  onChange={(e) => change({ issuedOn: e.target.value })}
                />
              </Field>
            </div>
            {active.map((r) => {
              const { record } = r.policy
              // Choices of this page, not something else than the policy
              const rest = Object.keys(r.heading).filter(
                (k) => k !== 'withAdvice' && k !== 'mergeRoles'
              )
              return (
                <EndorsementTop
                  key={`${record.id}${kept?.used ? '-kept' : ''}${round}`}
                  label={r.policy.label}
                  heading={{ ...headingOf(r), withAdvice: pageOf(r).withAdvice }}
                  own={!editing && rest.length > 0}
                  written={editing}
                  signed={record.linkedPolicyStatus === 'active' && !!record.linkedPolicySigned}
                  onSet={(patch) => patchRow(record.id, { heading: { ...r.heading, ...patch } })}
                  onReset={() =>
                    patchRow(record.id, {
                      heading: {
                        ...writtenHeading(start.edit?.page),
                        ...(r.heading.withAdvice !== undefined && {
                          withAdvice: r.heading.withAdvice
                        }),
                        ...(r.heading.mergeRoles !== undefined && {
                          mergeRoles: r.heading.mergeRoles
                        })
                      }
                    })
                  }
                  onChangePolicy={() => changePolicy(r)}
                  onAddress={reread}
                  onSee={active.length > 1 ? () => void showPreview(r) : undefined}
                />
              )
            })}
          </fieldset>
        )}
      </Modal>
      {fixing && ctx && (
        <PolicyRecordFix
          record={fixing.record}
          label={fixing.label}
          vesselName={ctx.vessel.vessel.name}
          entities={ctx.lists.entities}
          onSaved={reread}
          onClose={() => setFixing(null)}
        />
      )}
      {preview && (
        <PageViewer
          title="Endorsement"
          doc={preview.pdf}
          page={preview.page}
          onPage={(page) => setPreview((p) => p && { ...p, page })}
          onClose={() => {
            void preview.pdf.loadingTask.destroy()
            setPreview(null)
          }}
        />
      )}
      {blocked && (
        <Modal
          title="Sanctions check"
          width={760}
          guard
          onClose={() => setBlocked(null)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setBlocked(null)}>
                Close
              </button>
              <button
                className="btn-primary"
                disabled={blocked.outcome !== 'CLEAR' && !blocked.overrideAt}
                title={
                  blocked.outcome !== 'CLEAR' && !blocked.overrideAt
                    ? blocked.outcome === 'MATCH'
                      ? 'Confirmed sanctions match: this cannot go ahead'
                      : 'Give a reason to go ahead first'
                    : undefined
                }
                onClick={() => void create()}
              >
                Continue
              </button>
            </>
          }
        >
          <p style={{ marginTop: 0 }}>
            The endorsement is saved as a draft. Its Word file is made once this check passes.
          </p>
          <ScreeningPanel
            screening={blocked}
            running={!!busy}
            blockingText="Making this endorsement"
            onChange={setBlocked}
            onRun={() => {
              setBusy('Sanctions check...')
              window.api
                .screeningCreate({
                  trigger: 'endorsement',
                  contextType: 'endorsement',
                  contextId: blocked.contextId
                })
                .then(setBlocked)
                .catch((e) => showError(messageOf(e, 'The sanctions check failed')))
                .finally(() => setBusy(''))
            }}
          />
        </Modal>
      )}
    </>
  )
}

/** The premium of a cancellation as it was worked out; null = nothing goes back */
const creditOf = (
  p: EndorsablePolicy,
  back: CancelReturn | null | undefined
): PremiumDraft | null =>
  back && back.amount > 0
    ? {
        ...newPremium(p.premium),
        isReturn: true,
        amount: back.amount,
        ...(back.commission != null && { commission: back.commission }),
        ...(back.instalments.length > 0 && { payments: back.instalments }),
        of: back.of
      }
    : null

/** The payment that is due on the effective date follows it */
const moved = (p: PremiumDraft | null, from: string, to: string): PremiumDraft | null =>
  p && !p.isReturn
    ? { ...p, payments: p.payments.map((x) => (x.date === from ? { ...x, date: to } : x)) }
    : p

/** A company of the Directory with its address, when none is given */
const addressed =
  (c: EndorsementContext) =>
  (x: EndorsedCompany): EndorsedCompany => ({
    ...x,
    address:
      x.address || addressForRole(x.entityId, x.role, [], c.lists.addresses)?.addressLine1 || ''
  })

/** "Managers", "Flag", "Class": the changes one by one, for their own dates */
function endorsementSubjects(draft: EndorsementDraft, page: EndorsementPage | undefined): string[] {
  const roles = page ? endorsementSubject({ ...page, fields: {} }) : ''
  return [
    ...(roles ? [roles] : []),
    ...ENDORSED_FIELDS.filter((f) => draft.fields[f.key]?.trim()).map((f) => f.subject)
  ]
}

function datesOutside(
  draft: EndorsementDraft,
  rows: Row[],
  headingOf: (r: Row) => EndorsementHeading
): string[] {
  return rows.flatMap((r) => {
    const { from, to } = headingOf(r)
    return draft.dates.some((d) => d.date && ((from && d.date < from) || (to && d.date > to)))
      ? [
          `The effective date is outside the period of ${r.policy.label} (${formatDate(from)} to ${formatDate(to)}).`
        ]
      : []
  })
}
