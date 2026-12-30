import { useEffect, useEffectEvent, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import {
  CalendarDays,
  Check,
  Clock,
  DollarSign,
  FileText,
  LayoutList,
  Plus,
  RotateCcw,
  Users,
  X
} from 'lucide-react'
import type {
  PolicyCoverInfo,
  PolicyDocAddress,
  PolicyDocInstalment,
  PolicyDocument,
  Quotation
} from '../../../shared/types'
import { instalmentProblem, periodProblem } from '../../../shared/policyChecks'
import { breakdownForNewPayable, splitInstalments } from '../../../shared/premium'
import { byCompany } from '../../../shared/assuredRoles'
import { policyCoverId } from '../../../shared/policyCover'
import { OFFICE_DESIGN, resolvePolicyDesign } from '../../../shared/policyDesign'
import { useToast } from '../contexts/ToastContext'
import { useTheme } from '../contexts/ThemeContext'
import { formatDate } from '../utils/dateUtils'
import { asArray, isIpcError, ok } from '../utils/ipc'
import {
  applyQuotationChanges,
  findQuotationChanges,
  type QuotationChanges
} from '../utils/policyQuotationSync'
import { breakdownText, formatAmount } from '../utils/policyAmounts'
import { DEFAULT_UPCC_TITLE } from '../utils/surveyWarrantyText'
import { confirmLeave, useUnsavedGuard } from '../utils/useUnsavedGuard'
import AddPolicyAssured from './AddPolicyAssured'
import ChangeCover from './ChangeCover'
import CopyInstalmentDatesModal from './CopyInstalmentDatesModal'
import QuotationEditor from './QuotationEditor'
import { getTabsForType, type EditorTab } from './quotation-tabs/editorTabs'
import SectionOrderModal from './quotation-tabs/SectionOrderModal'
import { Combobox, DateInput, Field, MoneyInput, SaveStatus, Spinner } from './ui'

type OwnSection = 'period' | 'insured' | 'premium' | 'documents'
/** Where the editor opens: one of the policy's own sections, or one of its cover */
export type PolicySection = OwnSection | `cover:${EditorTab}`

const OWN_SECTIONS: { key: OwnSection; label: string; icon: typeof Clock }[] = [
  { key: 'period', label: 'Period', icon: Clock },
  { key: 'insured', label: 'Insured', icon: Users },
  { key: 'premium', label: 'Premium', icon: DollarSign },
  { key: 'documents', label: 'Documents', icon: FileText }
]

const TIMEZONES = ['Lebanon Standard Time', 'Lebanon Local Standard Time', 'GMT', 'UTC']

type Policy = PolicyDocument & { premiumCurrency?: string }

interface InstalmentRow {
  instalmentNumber: number
  dueDate: string
  premiumAmount: number
  commissionAmount: number
  isNonRefundable: boolean
}

interface AddressRow {
  entityId: string
  entityName: string
  role: string
  addressText: string
}

/** What is typed in the policy's own sections */
interface Draft {
  inceptionDate: string
  inceptionTime: string
  expiryDate: string
  expiryTime: string
  timezone: string
  premiumAmount: number
  commissionPercent: number
  bankId: string
  cancelReplace: boolean
  cancelReplaceText: string
  hideBroker: boolean
  /** null = as in Document Design */
  mergeRoles: boolean | null
  subjectivityDays: number
  upccTitle: string
  sectionOrder: string[] | null
  instalments: InstalmentRow[]
  addresses: AddressRow[]
}

const draftOf = (
  policy: Policy,
  instalments: PolicyDocInstalment[],
  addresses: PolicyDocAddress[]
): Draft => ({
  inceptionDate: policy.inceptionDate || '',
  inceptionTime: policy.inceptionTime || '12:00',
  expiryDate: policy.expiryDate || '',
  expiryTime: policy.expiryTime || '12:00',
  timezone: policy.timezone || 'GMT',
  premiumAmount: policy.premiumAmount || 0,
  commissionPercent: policy.commissionPercent || 0,
  bankId: policy.bankId || '',
  cancelReplace: !!policy.cancelReplaceText,
  cancelReplaceText: policy.cancelReplaceText || '',
  hideBroker: !!policy.hideBroker,
  mergeRoles: policy.mergeRoles ?? null,
  subjectivityDays: policy.subjectivityDays ?? 7,
  upccTitle: policy.upccTitle || '',
  sectionOrder: policy.sectionOrder || null,
  instalments: instalments.map((i) => ({
    instalmentNumber: i.instalmentNumber,
    dueDate: i.dueDate || '',
    premiumAmount: i.premiumAmount || 0,
    commissionAmount: i.commissionAmount || 0,
    isNonRefundable: !!i.isNonRefundable
  })),
  addresses: addresses.map((a) => ({
    entityId: a.entityId || '',
    entityName: a.entityName || '',
    role: a.role || '',
    addressText: a.addressText || ''
  }))
})

/** The columns of the policy a draft stands for */
const columnsOf = (d: Draft): Record<string, unknown> => ({
  inceptionDate: d.inceptionDate,
  inceptionTime: d.inceptionTime,
  expiryDate: d.expiryDate,
  expiryTime: d.expiryTime,
  timezone: d.timezone,
  premiumAmount: d.premiumAmount,
  commissionPercent: d.commissionPercent || null,
  bankId: d.bankId || null,
  cancelReplaceText: d.cancelReplace ? d.cancelReplaceText : null,
  hideBroker: d.hideBroker,
  mergeRoles: d.mergeRoles,
  subjectivityDays: d.subjectivityDays,
  upccTitle: d.upccTitle.trim() || null,
  sectionOrder: d.sectionOrder
})

const PERIOD_KEYS = ['inceptionDate', 'inceptionTime', 'expiryDate', 'expiryTime']
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
/** On the policy only once it has a name: the documents print it */
const filled = (a: AddressRow): boolean => !!(a.entityId || a.entityName.trim())
const namesBad = (d: Draft): string | null =>
  d.addresses.some((a) => !filled(a) && (a.role.trim() || a.addressText.trim()))
    ? 'Choose the name of the new insured'
    : null

const periodBad = (d: Draft): string | null =>
  !d.inceptionDate || !d.expiryDate
    ? 'The inception and expiry dates are required'
    : periodProblem(d, formatDate)
const datesBad = (d: Draft): string | null => {
  const missing = d.instalments.filter((i) => !i.dueDate).map((i) => i.instalmentNumber)
  return missing.length ? `Fill in the due date of instalment ${missing.join(', ')}` : null
}

/** The last copy being dropped: the policy may be opened again meanwhile */
let dropping: Promise<void> = Promise.resolve()

const coverChangesOf = async (policyId: string): Promise<string | null> => {
  try {
    const review = ok(await window.api.policyGetReview(policyId))
    return review ? JSON.stringify(review.coverChanges) : null
  } catch {
    return null
  }
}

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** Still being typed in: saved when the field is left */
const typing = (root: HTMLElement | null): boolean => {
  const el = document.activeElement
  return (
    !!root?.contains(el) &&
    (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(el.type)))
  )
}

/** Another company of the Directory in place of this one. What is typed only searches: the name
 *  on the policy changes when a company is picked */
function CompanyPick({
  name,
  entities,
  onPick
}: {
  name: string
  entities: { id: string; name: string }[]
  onPick: (e: { id: string; name: string }) => void
}): React.JSX.Element {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <Combobox
      value={typed ?? name}
      onInputChange={setTyped}
      options={entities}
      getKey={(x) => x.id}
      getLabel={(x) => x.name}
      onSelect={(x) => {
        setTyped(null)
        onPick(x)
      }}
      onBlur={() => setTyped(null)}
      placeholder="Search a company..."
      emptyText="Not in the Directory. Use Add insured for a new company"
    />
  )
}

function Panel({
  title,
  action,
  children
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="glass-card" style={{ padding: '24px', marginBottom: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
        <h3 style={{ fontSize: '1rem', margin: 0 }}>{title}</h3>
        {action}
      </div>
      {children}
    </div>
  )
}

/**
 * Everything of a policy that is not signed, in one place (user 2026-12-30): its own details and
 * its cover. The cover sections are those of the quotation editor on the policy's own copy
 * (main/mysql/policyCover.ts), made when the first of them is opened. Everything is saved as each
 * field is left.
 */
export default function PolicyEditor({
  policy: opened,
  instalments,
  addresses,
  start,
  cover,
  banks,
  entities,
  onDone,
  onResetCover,
  onReviseQuotation
}: {
  policy: Policy
  instalments: PolicyDocInstalment[]
  addresses: PolicyDocAddress[]
  start: PolicySection
  /** Who shares the cover; null when it cannot be changed (rights) */
  cover: PolicyCoverInfo | null
  banks: { id: string; name: string }[]
  entities: { id: string; name: string }[]
  onDone: () => void
  onResetCover: () => void
  onReviseQuotation?: () => void
}): React.JSX.Element {
  const { showSuccess, showError, showUndo } = useToast()
  const { theme } = useTheme()
  const isLight = theme === 'light' || theme === 'aurora'
  const [policy, setPolicy] = useState(opened)
  const [draft, setDraft] = useState<Draft>(() => draftOf(opened, instalments, addresses))
  const [failed, setFailed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const set = (patch: Partial<Draft>): void => setDraft((d) => ({ ...d, ...patch }))

  // ---- Saving ----
  const latest = useRef(draft)
  const saved = useRef(draft)
  const firstAddresses = useRef(draft.addresses)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  // Saves under way: of this form, and of everything here (the cover sections save by themselves)
  const mine = useRef(0)
  const pending = useRef(0)
  const coverTouched = useRef(false)
  // The copy of the cover was made here: what the policy had chosen before, and how it differed
  // from the quotation when it was made
  const madeHere = useRef<{
    subjectivities: string[] | null
    surveys: PolicyDocument['surveyWarrantyTexts']
    changes: Promise<string | null>
  } | null>(null)
  useEffect(() => {
    const begin = (): void => {
      pending.current++
      if (mine.current === 0) coverTouched.current = true
    }
    const end = (): void => {
      pending.current = Math.max(0, pending.current - 1)
    }
    window.addEventListener('vc-save-start', begin)
    window.addEventListener('vc-save-end', end)
    window.addEventListener('vc-save-error', end)
    return () => {
      window.removeEventListener('vc-save-start', begin)
      window.removeEventListener('vc-save-end', end)
      window.removeEventListener('vc-save-error', end)
    }
  }, [])
  const [offer, setOffer] = useState<QuotationChanges | null>(null)
  const offered = useRef<QuotationChanges | null>(null)
  useEffect(() => {
    latest.current = draft
  }, [draft])
  useEffect(() => {
    offered.current = offer
  }, [offer])

  const writeNow = async (): Promise<boolean> => {
    const now = latest.current
    const old = saved.current
    const before = columnsOf(old)
    const fields = Object.fromEntries(
      Object.entries(columnsOf(now)).filter(
        ([k, v]) => !same(v, before[k]) && !(PERIOD_KEYS.includes(k) && periodBad(now))
      )
    )
    const newInstalments = !same(now.instalments, old.instalments) && !datesBad(now)
    const newAddresses = !same(now.addresses.filter(filled), old.addresses.filter(filled))
    if (!Object.keys(fields).length && !newInstalments && !newAddresses) return true
    const id = opened.id
    mine.current++
    try {
      // The next export is made again from what is saved here
      ok(await window.api.policyUpdate(id, { ...fields, exportSnapshot: null }))
      if (newInstalments) ok(await window.api.policySetInstalments(id, now.instalments))
      if (newAddresses) ok(await window.api.policySetAddresses(id, now.addresses.filter(filled)))
      const kept = periodBad(now)
        ? Object.fromEntries(PERIOD_KEYS.map((k) => [k, old[k as keyof Draft]]))
        : {}
      saved.current = {
        ...now,
        ...kept,
        instalments: newInstalments ? now.instalments : old.instalments
      }
      setFailed(false)
      const fresh = ok(await window.api.policyGetById(id))
      // A premium typed here answers the one the cover asked for
      if ('premiumAmount' in fields && offered.current && fresh) {
        await applyQuotationChanges(fresh, [], offered.current, [], true)
        setOffer(null)
      }
      if (fresh) setPolicy(fresh)
      return true
    } catch (e) {
      setFailed(true)
      showError(messageOf(e, 'The change was not saved'))
      return false
    } finally {
      mine.current--
    }
  }
  const save = (): Promise<boolean> => {
    const run = queue.current.then(writeNow)
    queue.current = run
    return run
  }

  const saveIfIdle = useEffectEvent(() => {
    if (!typing(root.current)) void save()
  })
  useEffect(() => {
    const timer = setTimeout(() => saveIfIdle(), 400)
    return () => clearTimeout(timer)
  }, [draft])
  const onBlur = (e: FocusEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      setTimeout(() => void save(), 60)
  }

  /** New addresses also go to the Directory, once: not each wording on the way */
  const addressesToDirectory = async (): Promise<void> => {
    const old = firstAddresses.current
    const now = saved.current.addresses
    firstAddresses.current = now
    for (const a of now) {
      const text = a.addressText.trim()
      if (!a.entityId || !text || old.some((o) => same(o, a))) continue
      try {
        const known = asArray(await window.api.getEntityAddresses(a.entityId))
        if (!known.some((k) => k.addressLine1?.trim() === text))
          await window.api.addEntityAddress({
            entityId: a.entityId,
            label: a.role || 'Policy Address',
            addressLine1: a.addressText
          })
      } catch {
        // The policy has it: the Directory is a convenience
      }
    }
  }
  /** What is done once, on closing: a copy of the cover that was only looked at goes away again */
  const finish = async (): Promise<void> => {
    await addressesToDirectory()
    const made = madeHere.current
    madeHere.current = null
    if (!made) return
    const drop = async (): Promise<void> => {
      // The field just left in a cover section is still being saved
      await new Promise((r) => setTimeout(r, 150))
      for (let i = 0; i < 100 && pending.current > 0; i++)
        await new Promise((r) => setTimeout(r, 50))
      const asMade = await made.changes
      if (coverTouched.current || asMade === null) return
      if ((await coverChangesOf(opened.id)) !== asMade) return
      await window.api.policyResetCover(opened.id)
      // What the policy had chosen of its quotation comes back with it
      if (made.subjectivities || made.surveys)
        ok(
          await window.api.policyUpdate(opened.id, {
            selectedSubjectivityIds: made.subjectivities,
            surveyWarrantyTexts: made.surveys
          })
        )
    }
    dropping = drop().catch(() => {})
    await dropping
  }
  const leave = useEffectEvent(() => {
    void save().then(finish)
  })
  useEffect(() => () => leave(), [])

  const badPeriod = periodBad(draft)
  const badDates = datesBad(draft)
  const badNames = namesBad(draft)
  useUnsavedGuard(
    !!badPeriod || !!badDates || !!badNames || failed,
    `${badPeriod || badDates || badNames || 'The last change could not be saved'}. Leave without this change?`
  )

  // ---- Cover ----
  const [coverQ, setCoverQ] = useState<Quotation | null>(null)
  const [asking, setAsking] = useState<PolicySection | null>(null)
  const [opening, setOpening] = useState(false)
  const busyOpening = useRef(false)
  const [section, setSection] = useState<PolicySection>(
    start.startsWith('cover:') ? 'period' : start
  )
  const openCover = async (withIds: string[], then: PolicySection): Promise<void> => {
    if (busyOpening.current) return
    busyOpening.current = true
    setOpening(true)
    try {
      await save()
      await dropping
      const before = ok(await window.api.policyGetById(policy.id)) || policy
      const coverId = await window.api.policyChangeCover(policy.id, withIds)
      const [q, fresh] = await Promise.all([
        window.api.getQuotation(coverId),
        window.api.policyGetById(policy.id)
      ])
      if (!q || isIpcError(q) || !fresh || isIpcError(fresh))
        throw new Error('The cover could not be read')
      madeHere.current =
        before.coverQuotationId || withIds.length > 0
          ? null
          : {
              subjectivities: before.selectedSubjectivityIds,
              surveys: before.surveyWarrantyTexts,
              changes: coverChangesOf(policy.id)
            }
      coverTouched.current = false
      setPolicy(fresh)
      setCoverQ(q)
      setAsking(null)
      setSection(then)
    } catch (e) {
      showError(messageOf(e, 'The cover could not be opened'))
    } finally {
      busyOpening.current = false
      setOpening(false)
    }
  }
  const go = (to: PolicySection): void => {
    void save()
    // Its own cover already: the discounts show at once beside the premium
    const needsCover = to.startsWith('cover:') || (to === 'premium' && !!policy.coverQuotationId)
    if (coverQ || !cover || !needsCover) setSection(to)
    else if (cover.peers.length > 0 && to !== 'premium') setAsking(to)
    else if (cover.peers.length > 0) setSection(to)
    else void openCover([], to)
  }
  const openAtStart = useEffectEvent(() => go(start))
  useEffect(() => {
    const timer = setTimeout(() => openAtStart(), 0)
    return () => clearTimeout(timer)
  }, [])

  // ---- The premium after a change of the cover (a discount, a sum insured...) ----
  const coverId = coverQ?.id
  const lookAtPremium = useEffectEvent(async (): Promise<void> => {
    await queue.current
    try {
      const [p, i, a] = await Promise.all([
        window.api.policyGetById(opened.id),
        window.api.policyGetInstalments(opened.id),
        window.api.policyGetAddresses(opened.id)
      ])
      if (!p || isIpcError(p)) return
      const found = await findQuotationChanges(p, asArray(i), asArray(a))
      setOffer(found?.changes.some((c) => c.key === 'premium') ? found : null)
    } catch {
      // The policy page checks it again
    }
  })
  useEffect(() => {
    if (!coverId) return
    let timer = setTimeout(() => void lookAtPremium(), 0)
    const onSaved = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => void lookAtPremium(), 500)
    }
    window.addEventListener('vc-save-end', onSaved)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('vc-save-end', onSaved)
    }
  }, [coverId])
  const premiumOffer = offer?.changes.find((c) => c.key === 'premium')
  const [answering, setAnswering] = useState(false)
  const answerOffer = async (take: boolean): Promise<void> => {
    if (!offer || answering) return
    setAnswering(true)
    try {
      await save()
      const read = async (): Promise<[Policy, PolicyDocInstalment[], PolicyDocAddress[]]> => {
        const [p, i, a] = await Promise.all([
          window.api.policyGetById(opened.id),
          window.api.policyGetInstalments(opened.id),
          window.api.policyGetAddresses(opened.id)
        ])
        if (!p || isIpcError(p)) throw new Error('The policy could not be read')
        return [p, asArray(i), asArray(a)]
      }
      const [p, i] = await read()
      await applyQuotationChanges(p, i, offer, take ? ['premium'] : [], true)
      setOffer(null)
      const [np, ni, na] = await read()
      const next = draftOf(np, ni, na)
      saved.current = {
        ...saved.current,
        premiumAmount: next.premiumAmount,
        instalments: next.instalments
      }
      if (take) set({ premiumAmount: next.premiumAmount, instalments: next.instalments })
      setPolicy(np)
    } catch (e) {
      showError(messageOf(e, 'The premium was not changed'))
    } finally {
      setAnswering(false)
    }
  }

  const done = async (): Promise<void> => {
    if (leaving) return
    setLeaving(true)
    try {
      if (!(await save())) return
      if (!(await confirmLeave())) return
      await finish()
      onDone()
    } catch (e) {
      showError(messageOf(e, 'The policy could not be closed'))
    } finally {
      setLeaving(false)
    }
  }

  // ---- The policy's own sections ----
  const currency = policy.premiumCurrency
  const withAmounts = (
    premium: number,
    commission: number,
    rows: InstalmentRow[]
  ): InstalmentRow[] => {
    if (rows.length === 0) return rows
    // The remainder goes into the first one: the documents print their sum
    const amounts = splitInstalments(premium, rows.length)
    return rows.map((r, i) => ({
      ...r,
      premiumAmount: amounts[i],
      commissionAmount: Math.round(amounts[i] * commission) / 100
    }))
  }
  const setInstalment = (idx: number, patch: Partial<InstalmentRow>): void =>
    setDraft((d) => ({
      ...d,
      instalments: d.instalments.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    }))
  const setAddress = (idx: number, patch: Partial<AddressRow>): void =>
    setDraft((d) => ({
      ...d,
      addresses: d.addresses.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    }))
  const removed = (what: string, back: Partial<Draft>): void =>
    showUndo(`${what} removed`, async () => set(back))
  // A company is added with the form of the policy page: it can be new to the Directory too
  const [adding, setAdding] = useState(false)
  const added = async (name: string): Promise<void> => {
    setAdding(false)
    try {
      const rows = ok(await window.api.policyGetAddresses(policy.id))
      const next = draftOf(policy, [], asArray(rows)).addresses
      saved.current = { ...saved.current, addresses: next }
      set({ addresses: next })
      showSuccess(`${name} added to the policy`)
    } catch (e) {
      showError(messageOf(e, 'The insured of the policy could not be read'))
    }
  }
  const [copyDates, setCopyDates] = useState(false)
  // Document Design's own choice, until this policy has one
  const [mergeByDefault, setMergeByDefault] = useState(OFFICE_DESIGN.mergeRoles)
  useEffect(() => {
    void (async () => {
      try {
        const raw = ok(await window.api.getSetting('policyExportSettings'))
        if (raw) setMergeByDefault(resolvePolicyDesign(JSON.parse(raw).design).mergeRoles)
      } catch {
        /* the office's own */
      }
    })()
  }, [])
  const [ordering, setOrdering] = useState(false)

  const periodPanel = (
    <Panel title="Period">
      <div className="form-grid cols-2">
        <Field label="Inception date">
          <DateInput
            value={draft.inceptionDate}
            onChange={(e) => set({ inceptionDate: e.target.value })}
          />
        </Field>
        <Field label="Inception time">
          <input
            type="time"
            value={draft.inceptionTime}
            onChange={(e) => set({ inceptionTime: e.target.value })}
          />
        </Field>
        <Field label="Expiry date">
          <DateInput
            value={draft.expiryDate}
            onChange={(e) => set({ expiryDate: e.target.value })}
          />
        </Field>
        <Field label="Expiry time">
          <input
            type="time"
            value={draft.expiryTime}
            onChange={(e) => set({ expiryTime: e.target.value })}
          />
        </Field>
        <Field label="Timezone" span="all">
          <select value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })}>
            {[...new Set([...TIMEZONES, draft.timezone])].filter(Boolean).map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {badPeriod && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          Not saved: {badPeriod}
        </p>
      )}
    </Panel>
  )

  const severalRoles = byCompany(
    draft.addresses
      .filter(filled)
      .map((a) => ({ name: a.entityName, role: a.role, address: a.addressText }))
  ).some((c) => c.roles.length > 1)
  const insuredPanel = (
    <Panel
      title="Insured"
      action={
        <button
          className="btn-secondary btn-sm"
          onClick={() => void save().then((done) => done && setAdding(true))}
        >
          <Plus size={13} /> Add insured
        </button>
      }
    >
      {draft.addresses.length === 0 && <p className="muted">No insured on the policy.</p>}
      {severalRoles && (
        <label className="end-check" style={{ marginBottom: '10px' }}>
          <input
            type="checkbox"
            checked={draft.mergeRoles ?? mergeByDefault}
            onChange={(e) => set({ mergeRoles: e.target.checked })}
          />
          <span>Print a company with several roles once, with its roles together</span>
        </label>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {draft.addresses.map((a, idx) => (
          <div
            key={idx}
            style={{
              padding: '14px',
              borderRadius: '8px',
              border: '1px solid var(--glass-border-color)'
            }}
          >
            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
              <div className="form-grid cols-2" style={{ flex: 1 }}>
                <Field label="Name">
                  <CompanyPick
                    name={a.entityName}
                    entities={entities}
                    onPick={(x) => setAddress(idx, { entityId: x.id, entityName: x.name })}
                  />
                </Field>
                <Field label="Role">
                  <input
                    value={a.role}
                    onChange={(e) => setAddress(idx, { role: e.target.value })}
                    placeholder="e.g. Registered Owners, Managers..."
                  />
                </Field>
              </div>
              <button
                className="btn-ghost btn-sm"
                style={{ color: 'var(--danger)' }}
                title="Remove from the policy"
                aria-label={`Remove ${a.entityName || 'this insured'}`}
                onClick={() => {
                  set({ addresses: draft.addresses.filter((_, i) => i !== idx) })
                  if (filled(a)) removed(a.entityName || 'Insured', { addresses: draft.addresses })
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ marginTop: '10px' }}>
              <Field label="Address">
                <textarea
                  value={a.addressText}
                  onChange={(e) => setAddress(idx, { addressText: e.target.value })}
                  rows={2}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </Field>
            </div>
          </div>
        ))}
      </div>
      {badNames && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          Not saved: {badNames}
        </p>
      )}
    </Panel>
  )

  const uneven =
    draft.instalments.length > 0 && !badDates
      ? instalmentProblem(
          draft.instalments.map((i) => ({ dueDate: i.dueDate, amount: i.premiumAmount })),
          draft,
          Number(draft.premiumAmount) || null,
          formatDate
        )
      : null
  const discounts =
    policy.premiumBreakdown && draft.premiumAmount > 0
      ? breakdownText(
          breakdownForNewPayable(policy.premiumBreakdown, draft.premiumAmount),
          currency
        )
      : null
  const premiumPanel = (
    <Panel title="Premium">
      <div className="form-grid cols-3" style={{ marginBottom: '20px' }}>
        <Field
          label={`Premium amount (${currency || 'USD'})`}
          hint={discounts ? `Payable: ${discounts}` : undefined}
        >
          <MoneyInput
            value={draft.premiumAmount}
            onChange={(v) =>
              setDraft((d) => ({
                ...d,
                premiumAmount: v || 0,
                instalments:
                  (v || 0) === d.premiumAmount
                    ? d.instalments
                    : withAmounts(v || 0, d.commissionPercent, d.instalments)
              }))
            }
          />
        </Field>
        <Field label="Commission %">
          <MoneyInput
            value={draft.commissionPercent}
            onChange={(v) =>
              setDraft((d) => ({
                ...d,
                commissionPercent: v || 0,
                instalments:
                  (v || 0) === d.commissionPercent
                    ? d.instalments
                    : d.instalments.map((r) => ({
                        ...r,
                        commissionAmount: Math.round(r.premiumAmount * (v || 0)) / 100
                      }))
              }))
            }
          />
        </Field>
        <Field label="Bank">
          <select value={draft.bankId} onChange={(e) => set({ bankId: e.target.value })}>
            <option value="">No bank selected</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
        <span className="field-label">Instalments</span>
        <button
          className="btn-secondary btn-sm"
          onClick={() =>
            set({
              instalments: [
                ...draft.instalments,
                {
                  instalmentNumber: draft.instalments.length + 1,
                  dueDate: '',
                  premiumAmount: 0,
                  commissionAmount: 0,
                  isNonRefundable: false
                }
              ]
            })
          }
        >
          <Plus size={12} /> Add
        </button>
        <button
          className="btn-secondary btn-sm"
          onClick={() => setCopyDates(true)}
          title="Take the number of instalments and their due dates from another policy"
        >
          <CalendarDays size={12} /> Copy dates from a policy
        </button>
        <span className="muted" style={{ fontSize: '0.78rem' }}>
          A new premium is split again over them
        </span>
      </div>
      {copyDates && (
        <CopyInstalmentDatesModal
          excludePolicyId={policy.id}
          inceptionDate={draft.inceptionDate || undefined}
          onClose={() => setCopyDates(false)}
          onApply={(dates) => {
            set({
              instalments: withAmounts(
                draft.premiumAmount,
                draft.commissionPercent,
                dates.map((dueDate, i) => ({
                  instalmentNumber: i + 1,
                  dueDate,
                  premiumAmount: 0,
                  commissionAmount: 0,
                  isNonRefundable: draft.instalments[i]?.isNonRefundable ?? false
                }))
              )
            })
            setCopyDates(false)
          }}
        />
      )}
      {draft.instalments.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Due date</th>
                <th style={{ textAlign: 'right' }}>Premium</th>
                <th style={{ textAlign: 'right' }}>Commission</th>
                <th style={{ textAlign: 'center' }} title="Non-refundable">
                  NR
                </th>
                <th style={{ width: '40px' }} />
              </tr>
            </thead>
            <tbody>
              {draft.instalments.map((r, idx) => (
                <tr key={idx}>
                  <td>{r.instalmentNumber}</td>
                  <td>
                    <DateInput
                      aria-label={`Due date of instalment ${r.instalmentNumber}`}
                      value={r.dueDate}
                      onChange={(e) => setInstalment(idx, { dueDate: e.target.value })}
                    />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <MoneyInput
                      aria-label={`Premium of instalment ${r.instalmentNumber}`}
                      value={r.premiumAmount}
                      onChange={(v) => setInstalment(idx, { premiumAmount: v || 0 })}
                      style={{ width: '120px', textAlign: 'right' }}
                    />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <MoneyInput
                      aria-label={`Commission of instalment ${r.instalmentNumber}`}
                      value={r.commissionAmount}
                      onChange={(v) => setInstalment(idx, { commissionAmount: v || 0 })}
                      style={{ width: '120px', textAlign: 'right' }}
                    />
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      aria-label={`Instalment ${r.instalmentNumber} is non-refundable`}
                      checked={r.isNonRefundable}
                      onChange={(e) => setInstalment(idx, { isNonRefundable: e.target.checked })}
                    />
                  </td>
                  <td>
                    <button
                      className="btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      title="Remove instalment"
                      aria-label={`Remove instalment ${r.instalmentNumber}`}
                      onClick={() => {
                        set({
                          instalments: draft.instalments
                            .filter((_, i) => i !== idx)
                            .map((x, i) => ({ ...x, instalmentNumber: i + 1 }))
                        })
                        removed(`Instalment ${r.instalmentNumber}`, {
                          instalments: draft.instalments
                        })
                      }}
                    >
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {badDates && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          Not saved: {badDates}
        </p>
      )}
      {uneven && <p style={{ color: 'var(--warning)' }}>{uneven}</p>}
    </Panel>
  )

  const daysField = (
    <Field
      label="Subjectivities to be complied with within (days)"
      hint='0 prints "prior inception"'
    >
      <input
        type="number"
        min={0}
        style={{ maxWidth: '120px' }}
        value={draft.subjectivityDays}
        onChange={(e) => set({ subjectivityDays: Math.max(0, parseInt(e.target.value, 10) || 0) })}
      />
    </Field>
  )
  const documentsPanel = (
    <Panel title="Documents">
      <div className="form-grid" style={{ gridTemplateColumns: '1fr', gap: '18px' }}>
        <div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={draft.cancelReplace}
              onChange={(e) => set({ cancelReplace: e.target.checked })}
            />
            Cancel and replace
          </label>
          {draft.cancelReplace && (
            <textarea
              aria-label="Cancel and replace text"
              value={draft.cancelReplaceText}
              onChange={(e) => set({ cancelReplaceText: e.target.value })}
              rows={2}
              style={{ width: '100%', resize: 'vertical', marginTop: '8px' }}
            />
          )}
        </div>
        <div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={draft.hideBroker}
              onChange={(e) => set({ hideBroker: e.target.checked })}
            />
            Do not mention the broker
          </label>
          <p className="muted" style={{ margin: '4px 0 0 24px', fontSize: '0.78rem' }}>
            On the policy and the debit advice. The credit advice always shows the broker.
          </p>
        </div>
        <Field label="Name of the UPCC section" hint="Empty = the quotation's name">
          <input
            value={draft.upccTitle}
            onChange={(e) => set({ upccTitle: e.target.value })}
            placeholder={coverQ?.upccTitle || DEFAULT_UPCC_TITLE}
          />
        </Field>
        {/* Without the right to change the cover there is no Subjectivities section */}
        {!cover && daysField}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="btn-secondary" onClick={() => setOrdering(true)}>
            <LayoutList size={14} /> Order of the sections
          </button>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            {draft.sectionOrder ? 'Its own order' : 'The usual order'}
          </span>
          {draft.sectionOrder && (
            <button className="btn-ghost btn-sm" onClick={() => set({ sectionOrder: null })}>
              Use the usual order
            </button>
          )}
        </div>
      </div>
      {ordering && (
        <SectionOrderModal
          quotation={
            {
              id: policyCoverId(policy),
              quotationTypeCode: policy.quotationTypeCode || 'P',
              sectionOrder: draft.sectionOrder ?? undefined
            } as Quotation
          }
          docLabel="policy"
          isLight={isLight}
          showSuccess={showSuccess}
          showError={showError}
          // The defaults are the policy settings', not the quotation's
          defaultsLoader={async (tc) => {
            try {
              const raw = await window.api.getSetting(`policy_section_order_defaults_${tc}`)
              return raw ? JSON.parse(raw) : []
            } catch {
              return []
            }
          }}
          persist={async (order) => set({ sectionOrder: order })}
          onClose={() => setOrdering(false)}
          onSave={() => setOrdering(false)}
        />
      )}
    </Panel>
  )

  // ---- The screen ----
  const coverTabs = getTabsForType(policy.quotationTypeCode || 'P', true).filter(
    (t) => t.key !== 'premium'
  )
  const coverTab = section.startsWith('cover:')
    ? (section.slice(6) as EditorTab)
    : section === 'premium'
      ? 'premium'
      : null
  const [lastCoverTab, setLastCoverTab] = useState<EditorTab>('conditions')
  if (coverTab && coverTab !== lastCoverTab) setLastCoverTab(coverTab)

  const navItem = (key: PolicySection, label: string, Icon: typeof Clock): React.JSX.Element => {
    const active = section === key
    return (
      <button
        key={key}
        aria-current={active ? 'page' : undefined}
        className={`policy-editor-item${active ? ' active' : ' hover-effect'}`}
        disabled={opening}
        onClick={() => go(key)}
      >
        <Icon size={15} /> {label}
      </button>
    )
  }

  return (
    <div className="policy-editor" ref={root}>
      <nav aria-label="Policy sections">
        <button className="btn-primary" disabled={leaving} onClick={() => void done()}>
          {leaving ? <Spinner size={14} /> : <Check size={14} />} Done
        </button>
        <div style={{ minHeight: '20px', padding: '0 10px' }}>
          <SaveStatus />
        </div>
        <div className="policy-editor-group">Policy</div>
        {OWN_SECTIONS.map((s) => navItem(s.key, s.label, s.icon))}
        {cover && (
          <>
            <div className="policy-editor-group">Cover</div>
            {coverTabs.map((t) => navItem(`cover:${t.key}`, t.label, t.icon))}
            <div style={{ marginTop: '10px', display: 'grid', justifyItems: 'start' }}>
              {policy.coverQuotationId ? (
                <button
                  className="btn-ghost btn-sm"
                  title="Drop the changes made to the cover of this policy"
                  onClick={() => void save().then(onResetCover)}
                >
                  <RotateCcw size={13} /> Back to the quotation
                </button>
              ) : (
                onReviseQuotation && (
                  <button
                    className="btn-ghost btn-sm"
                    title="When the client has to receive a new quotation"
                    onClick={() => void save().then(onReviseQuotation)}
                  >
                    Revise the quotation
                  </button>
                )
              )}
            </div>
          </>
        )}
      </nav>

      <div style={{ flex: 1, minWidth: 0 }}>
        {premiumOffer && (
          <div className="glass-card policy-editor-offer" role="status">
            <span style={{ flex: '1 1 260px' }}>
              With the cover as it is now the premium is <b>{premiumOffer.quotationValue}</b>. The
              policy has {premiumOffer.policyValue}.
            </span>
            <button
              className="btn-primary btn-sm"
              disabled={answering}
              onClick={() => void answerOffer(true)}
            >
              Use {premiumOffer.quotationValue}
            </button>
            <button
              className="btn-secondary btn-sm"
              disabled={answering}
              onClick={() => void answerOffer(false)}
            >
              Keep {formatAmount(draft.premiumAmount, currency)}
            </button>
          </div>
        )}
        <div onBlur={onBlur}>
          {section === 'period' && periodPanel}
          {section === 'insured' && insuredPanel}
          {section === 'premium' && premiumPanel}
          {section === 'documents' && documentsPanel}
          {section === 'cover:subjectivities' && <Panel title="Time to comply">{daysField}</Panel>}
        </div>
        {opening && (
          <div className="glass-card policy-editor-wait">
            <Spinner size={22} label="Opening the cover..." />
          </div>
        )}
        {!opening && section === 'premium' && cover && !coverQ && (
          <Panel title="Discounts and premium wordings">
            <p className="muted" style={{ marginTop: 0 }}>
              No claims bonus, UPCC, other discounts, non-refundable terms and the wordings printed
              with the premium.
            </p>
            <button
              className="btn-secondary"
              onClick={() =>
                cover.peers.length > 0 ? setAsking('premium') : void openCover([], 'premium')
              }
            >
              Change them
            </button>
          </Panel>
        )}
        {coverQ && (
          <div
            style={{ display: coverTab ? undefined : 'none' }}
            onInput={() => (coverTouched.current = true)}
            onKeyDown={() => (coverTouched.current = true)}
          >
            <QuotationEditor
              key={coverQ.id}
              quotation={coverQ}
              section={coverTab || lastCoverTab}
              onBack={() => undefined}
              policyContext={{
                policyId: policy.id,
                policyNumber: policy.policyNumber,
                vesselName: policy.vesselName,
                alternativeId: policy.selectedAlternativeId || null
              }}
            />
          </div>
        )}
      </div>
      {adding && (
        <AddPolicyAssured
          policy={policy}
          addresses={draft.addresses.filter(filled) as PolicyDocAddress[]}
          onAdded={(name) => void added(name)}
          onClose={() => setAdding(false)}
        />
      )}
      {asking && cover && (
        <ChangeCover
          cover={cover}
          onOpen={(withIds) => openCover(withIds, asking)}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  )
}
