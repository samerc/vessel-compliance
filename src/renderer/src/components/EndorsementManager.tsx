import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Plus,
  Edit3,
  Trash2,
  Download,
  X,
  ChevronDown,
  ChevronRight,
  Loader2,
  PenTool,
  ScanLine,
  FileText,
  Check,
  DollarSign
} from 'lucide-react'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import { useSigner } from '../utils/useSigner'
import { Field, Combobox, useDragSort, DragHandle, moveInArray, DateInput } from './ui'
import { formatDate } from '../utils/dateUtils'
import RichTextEditor from './RichTextEditor'
import ConfirmationModal from './ConfirmationModal'
import type {
  PolicyEndorsement,
  EndorsementInstalment,
  EndorsementTemplate,
  PolicyDocInstalment,
  SanctionsScreening,
  ScreeningPartyInput
} from '../../../shared/types'
import { Modal } from './ui'
import { ScreeningPanel } from './ScreeningPanel'
import { ENDORSEMENT_PRESET_SECTIONS } from '../../../shared/types'
import {
  countDays,
  calcProRataPremium,
  distributeInstalments as distributeInstalmentsFn
} from '../utils/premiumCalc'
import { StrMoneyInput } from './quotation-tabs/shared'
import { confirmDialog } from './DialogHost'
import { localTodayISO } from '../../../shared/renewal'
import { openCancellation } from '../../../shared/policyUndo'
import { creditInNotes, timeInNotes } from '../utils/cancellationChoice'
import { openSignedScan } from '../utils/openSignedScan'
import IssueEndorsement, { type EndorsementStart } from './IssueEndorsement'

/** A new endorsement's date: today on this computer, kept inside the policy period (a policy
 *  that has not started yet takes effect from its inception) */
function defaultEffectiveDate(inception?: string, expiry?: string): string {
  const today = localTodayISO()
  const inc = (inception || '').slice(0, 10)
  const exp = (expiry || '').slice(0, 10)
  if (inc && today < inc) return inc
  if (exp && today > exp) return exp
  return today
}

/** Rich-text content with nothing to read (empty, or only empty paragraphs) */
function isBlankHtml(html: string): boolean {
  return (
    (html || '')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim() === ''
  )
}

interface EndorsementManagerProps {
  policyDocId: string
  vesselId: string
  policyNumber: string
  premiumCurrency?: string
  initialAddMode?: boolean
  initialContent?: string
  /** The policy has a draft number: gives it one, true = done */
  onAssignNumber?: () => Promise<boolean>
  onNumbered?: () => void
  /** Told how many endorsements the policy has (tab counts) */
  onCount?: (n: number) => void
}

interface EditState {
  id: string | null
  number: number
  effectiveDate: string
  affectsDebitAdvice: boolean
  isProRata: boolean
  annualPremium: string
  premiumAmount: string
  premiumCurrency: string
  commissionPercent: string
  sections: Array<{
    id?: string
    sectionKey: string
    sectionTitle: string
    content: string
    isEnabled: boolean
    isFullWidth: boolean
    orderIndex: number
  }>
  instalments: Array<{
    instalmentNumber: number
    dueDate: string
    premiumAmount: string
    commissionAmount: string
  }>
  /** New owners, managers... the endorsement names: screened before it is exported or signed */
  screenParties: ScreeningPartyInput[]
}

const PARTY_ROLES = ['Registered Owners', 'Managers', 'Operators', 'Co-Assured', 'Other']

const EMPTY_EDIT: EditState = {
  id: null,
  number: 1,
  // Set when the form opens (defaultEffectiveDate): a module-level date would stay at the day
  // the app was started
  effectiveDate: '',
  affectsDebitAdvice: false,
  isProRata: false,
  annualPremium: '',
  premiumAmount: '',
  premiumCurrency: 'USD',
  commissionPercent: '',
  sections: ENDORSEMENT_PRESET_SECTIONS.map((s, i) => ({
    sectionKey: s.key,
    sectionTitle: s.title,
    content: '',
    isEnabled: false,
    isFullWidth: false,
    orderIndex: i
  })),
  instalments: [],
  screenParties: []
}

/** Calculate pro-rata premium using shared DST-safe day counting */
function calcProRata(
  annual: number,
  effectiveDate: string,
  inceptionDate: string,
  expiryDate: string
): number {
  const totalPeriod = countDays(inceptionDate, expiryDate)
  const remainPeriod = countDays(effectiveDate, expiryDate)
  if (totalPeriod.days <= 0) return annual
  const result = calcProRataPremium(remainPeriod.days, annual, totalPeriod.days, 1, 0)
  return result.proRataPremium
}

interface EndorsementPageData {
  endorsements: PolicyEndorsement[]
  templates: EndorsementTemplate[]
  policyData: {
    inceptionDate: string
    expiryDate: string
    commissionPercent: number
    status?: string
  } | null
  policyInstalments: Array<{ instalmentNumber: number; dueDate: string }>
}

async function fetchEndorsementPageData(policyDocId: string): Promise<EndorsementPageData> {
  const [list, tmpls, policy, polInst] = await Promise.all([
    window.api.endorsementList(policyDocId),
    window.api.endorsementGetTemplates(),
    window.api.policyGetById(policyDocId),
    window.api.policyGetInstalments(policyDocId)
  ])
  return {
    endorsements: Array.isArray(list) ? list : [],
    templates: Array.isArray(tmpls) ? tmpls : [],
    policyData: policy
      ? {
          inceptionDate: policy.inceptionDate || '',
          expiryDate: policy.expiryDate || '',
          commissionPercent: Number(policy.commissionPercent) || 0,
          status: policy.status
        }
      : null,
    policyInstalments: Array.isArray(polInst)
      ? polInst.map((pi: PolicyDocInstalment) => ({
          instalmentNumber: pi.instalmentNumber,
          dueDate: pi.dueDate || ''
        }))
      : []
  }
}

export default function EndorsementManager({
  policyDocId,
  policyNumber,
  vesselId,
  premiumCurrency,
  initialAddMode,
  initialContent,
  onAssignNumber,
  onNumbered,
  onCount
}: EndorsementManagerProps): React.JSX.Element {
  const { showSuccess, showError } = useToast()
  const { hasPermission } = useAuth()
  const canManage = hasPermission('policies:manage')
  const canSign = hasPermission('policies:sign')
  const { signer, canAsk, askToSign } = useSigner()

  const [endorsements, setEndorsements] = useState<PolicyEndorsement[]>([])
  const [loading, setLoading] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [policyData, setPolicyData] = useState<{
    inceptionDate: string
    expiryDate: string
    commissionPercent: number
    status?: string
  } | null>(null)
  const [policyInstalments, setPolicyInstalments] = useState<
    Array<{ instalmentNumber: number; dueDate: string }>
  >([])

  const [editState, setEditState] = useState<EditState>(EMPTY_EDIT)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState<string | null>(null)
  const [templates, setTemplates] = useState<EndorsementTemplate[]>([])
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  const [showInstalments, setShowInstalments] = useState(false)
  // Directory names offered when adding a party the endorsement names
  const [partyEntities, setPartyEntities] = useState<{ id: string; name: string }[]>([])
  const [deleteConfirm, setDeleteConfirm] = useState<{ show: boolean; id: string; number: number }>(
    { show: false, id: '', number: 0 }
  )

  const onCountRef = useRef(onCount)
  useEffect(() => {
    onCountRef.current = onCount
  })
  const applyData = useCallback((d: EndorsementPageData): void => {
    setEndorsements(d.endorsements)
    onCountRef.current?.(d.endorsements.length)
    setTemplates(d.templates)
    if (d.policyData) setPolicyData(d.policyData)
    setPolicyInstalments(d.policyInstalments)
  }, [])

  // After a change: the list stays on screen, or the window open over it would start again
  const loadData = useCallback(async (): Promise<void> => {
    try {
      applyData(await fetchEndorsementPageData(policyDocId))
    } catch {
      showError('Failed to load endorsements')
    }
  }, [policyDocId, showError, applyData])

  useEffect(() => {
    let alive = true
    const run = async (): Promise<void> => {
      setLoading(true)
      try {
        const d = await fetchEndorsementPageData(policyDocId)
        if (alive) applyData(d)
      } catch {
        if (alive) showError('Failed to load endorsements')
      }
      if (alive) setLoading(false)
    }
    void run()
    return () => {
      alive = false
    }
  }, [policyDocId, showError, applyData])

  /** The endorsement window, for this policy's record on the vessel */
  const [issuing, setIssuing] = useState<EndorsementStart | null>(null)
  /** Cancelled, its endorsement not written yet */
  const cancelled = policyData?.status === 'cancelled'
  const uncancelled =
    cancelled &&
    !openCancellation(
      endorsements.map((e) => ({
        number: e.endorsementNumber,
        subject: e.isCancellation ? 'Cancellation' : e.subject || ''
      }))
    )
  const openWindow = async (edit?: PolicyEndorsement): Promise<void> => {
    try {
      // The page is read again under its number, and the window opens in it
      if (onAssignNumber && !edit) {
        if (await onAssignNumber()) onNumbered?.()
        return
      }
      const records = await window.api.getVesselDynamicPolicies(vesselId)
      const record = (Array.isArray(records) ? records : []).find(
        (r) => r.policyDocumentId === policyDocId
      )
      if (record && !edit && uncancelled && record.status === 'cancelled')
        setIssuing({
          policyId: record.id,
          date: record.cancelledOn || undefined,
          cancel: {
            reason: record.cancelReason || '',
            time: timeInNotes(record.notes),
            returns: { [record.id]: creditInNotes(record.notes) }
          }
        })
      else if (record) setIssuing({ policyId: record.id, edit })
      else
        showError(
          'This policy has no record on the vessel page: use the form with premium and conditions'
        )
    } catch {
      showError('The endorsement could not be opened')
    }
  }
  const openFile = async (id: string): Promise<void> => {
    try {
      if (!(await window.api.endorsementOpenFile(id))) showError('The file is no longer there')
    } catch {
      showError('The file could not be opened')
    }
  }

  const handleAdd = async (): Promise<void> => {
    try {
      const number = await window.api.endorsementNextNumber(policyDocId)
      const newEdit = {
        ...EMPTY_EDIT,
        number,
        effectiveDate: defaultEffectiveDate(policyData?.inceptionDate, policyData?.expiryDate),
        premiumCurrency: premiumCurrency || 'USD',
        sections: ENDORSEMENT_PRESET_SECTIONS.map((s, i) => ({
          sectionKey: s.key,
          sectionTitle: s.title,
          content: initialContent || '',
          isEnabled: s.key === 'interest' && !!initialContent,
          isFullWidth: false,
          orderIndex: i
        }))
      }
      setEditState(newEdit)
      setIsEditing(true)
      setExpandedSections(initialContent ? new Set(['interest']) : new Set())
      setShowInstalments(false)
    } catch {
      showError('Failed to get endorsement number')
    }
  }

  // Handle initialAddMode (latest handleAdd via ref so the effect only re-runs on these deps).
  // Once per mount: the list reloads after each save, which must not open a new form again
  const handleAddRef = useRef<() => Promise<void>>(handleAdd)
  const initialAddDone = useRef(false)
  useEffect(() => {
    handleAddRef.current = initialContent ? handleAdd : () => openWindow()
  })
  useEffect(() => {
    if (initialAddMode && !loading && canManage && !initialAddDone.current) {
      initialAddDone.current = true
      void handleAddRef.current()
    }
  }, [initialAddMode, loading, canManage])

  const handleEdit = async (endorsement: PolicyEndorsement): Promise<void> => {
    if (endorsement.status === 'exported') {
      showError('Cannot edit an exported endorsement')
      return
    }
    try {
      const [sections, instalments] = await Promise.all([
        window.api.endorsementGetSections(endorsement.id),
        window.api.endorsementGetInstalments(endorsement.id)
      ])
      const sectionArr = Array.isArray(sections) ? sections : []
      // Merge preset sections with saved ones
      const merged = ENDORSEMENT_PRESET_SECTIONS.map((ps, i) => {
        const saved = sectionArr.find((s) => s.sectionKey === ps.key)
        return saved
          ? {
              id: saved.id,
              sectionKey: saved.sectionKey,
              sectionTitle: saved.sectionTitle,
              content: saved.content,
              isEnabled: !!saved.isEnabled,
              isFullWidth: !!saved.isFullWidth,
              orderIndex: saved.orderIndex
            }
          : {
              sectionKey: ps.key,
              sectionTitle: ps.title,
              content: '',
              isEnabled: false,
              isFullWidth: false,
              orderIndex: i
            }
      })
      // Add custom sections
      const customSections = sectionArr.filter((s) => s.sectionKey.startsWith('custom__'))
      for (const cs of customSections) {
        merged.push({
          id: cs.id,
          sectionKey: cs.sectionKey,
          sectionTitle: cs.sectionTitle,
          content: cs.content,
          isEnabled: !!cs.isEnabled,
          isFullWidth: !!cs.isFullWidth,
          orderIndex: cs.orderIndex
        })
      }
      merged.sort((a, b) => a.orderIndex - b.orderIndex)

      const instArr = (Array.isArray(instalments) ? instalments : []) as EndorsementInstalment[]
      setEditState({
        id: endorsement.id,
        number: endorsement.endorsementNumber,
        effectiveDate: endorsement.effectiveDate?.slice(0, 10) || '',
        affectsDebitAdvice: !!endorsement.affectsDebitAdvice,
        isProRata: !!endorsement.isProRata,
        annualPremium: endorsement.annualPremium != null ? String(endorsement.annualPremium) : '',
        premiumAmount: endorsement.premiumAmount != null ? String(endorsement.premiumAmount) : '',
        premiumCurrency: endorsement.premiumCurrency || premiumCurrency || 'USD',
        commissionPercent:
          endorsement.commissionPercent != null ? String(endorsement.commissionPercent) : '',
        sections: merged,
        instalments: instArr.map((inst) => ({
          instalmentNumber: inst.instalmentNumber,
          dueDate: inst.dueDate?.slice(0, 10) || '',
          premiumAmount: String(inst.premiumAmount),
          commissionAmount: String(inst.commissionAmount)
        })),
        screenParties: endorsement.screenParties || []
      })
      setIsEditing(true)
      setShowInstalments(instArr.length > 0)
      setExpandedSections(new Set(merged.filter((s) => s.isEnabled).map((s) => s.sectionKey)))
    } catch {
      showError('Failed to load endorsement data')
    }
  }

  const handleSave = async (): Promise<void> => {
    if (!(editState.number > 0)) {
      showError('Enter the endorsement number')
      return
    }
    if (!editState.effectiveDate) {
      showError('Effective date is required')
      return
    }
    const enabledSections = editState.sections.filter((s) => s.isEnabled)
    if (enabledSections.length === 0) {
      showError('At least one section must be enabled')
      return
    }
    // A ticked section with no text prints its heading alone on the endorsement
    const blank = enabledSections.filter((s) => isBlankHtml(s.content))
    if (blank.length > 0) {
      showError(
        `Write the text of ${blank.map((s) => s.sectionTitle).join(', ')} or untick ${blank.length > 1 ? 'them' : 'it'}`
      )
      return
    }
    // A date outside the policy period also skews the pro-rata premium and the DA period
    const inc = (policyData?.inceptionDate || '').slice(0, 10)
    const exp = (policyData?.expiryDate || '').slice(0, 10)
    const eff = editState.effectiveDate.slice(0, 10)
    if ((inc && eff < inc) || (exp && eff > exp)) {
      const ok = await confirmDialog(
        `The effective date ${formatDate(eff)} is outside the policy period (${formatDate(inc)} to ${formatDate(exp)}).\n\nSave the endorsement anyway?`,
        { title: 'Effective date', confirmLabel: 'Save anyway', isDangerous: false }
      )
      if (!ok) return
    }
    setSaving(true)
    try {
      let endorsementId = editState.id
      if (!endorsementId) {
        // Create new
        endorsementId = await window.api.endorsementCreate({
          policyDocId,
          endorsementNumber: editState.number,
          effectiveDate: editState.effectiveDate,
          affectsDebitAdvice: editState.affectsDebitAdvice,
          isProRata: editState.isProRata,
          annualPremium: editState.annualPremium ? parseFloat(editState.annualPremium) : null,
          premiumAmount: editState.premiumAmount ? parseFloat(editState.premiumAmount) : null,
          premiumCurrency: editState.premiumCurrency || null,
          commissionPercent: editState.commissionPercent
            ? parseFloat(editState.commissionPercent)
            : null
        })
      } else {
        // Update existing
        await window.api.endorsementUpdate(endorsementId, {
          effectiveDate: editState.effectiveDate,
          affectsDebitAdvice: editState.affectsDebitAdvice,
          isProRata: editState.isProRata,
          annualPremium: editState.annualPremium ? parseFloat(editState.annualPremium) : null,
          premiumAmount: editState.premiumAmount ? parseFloat(editState.premiumAmount) : null,
          premiumCurrency: editState.premiumCurrency || null,
          commissionPercent: editState.commissionPercent
            ? parseFloat(editState.commissionPercent)
            : null
        })
      }
      await window.api.endorsementUpdate(endorsementId, {
        screenParties: editState.screenParties
          .map((p) => ({ ...p, name: p.name.trim() }))
          .filter((p) => p.name)
      })
      // Save sections
      await window.api.endorsementSetSections(
        endorsementId,
        editState.sections.map((s, i) => ({
          id: s.id,
          sectionKey: s.sectionKey,
          sectionTitle: s.sectionTitle,
          content: s.content,
          isEnabled: s.isEnabled,
          isFullWidth: s.isFullWidth,
          orderIndex: i
        }))
      )
      // Save instalments
      if (showInstalments && editState.instalments.length > 0) {
        await window.api.endorsementSetInstalments(
          endorsementId,
          editState.instalments.map((inst, i) => ({
            instalmentNumber: i + 1,
            dueDate: inst.dueDate,
            premiumAmount: parseFloat(inst.premiumAmount) || 0,
            commissionAmount: parseFloat(inst.commissionAmount) || 0
          }))
        )
      } else {
        await window.api.endorsementSetInstalments(endorsementId, [])
      }
      showSuccess(editState.id ? 'Endorsement updated' : 'Endorsement created')
      setIsEditing(false)
      setEditState(EMPTY_EDIT)
      await loadData()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to save endorsement')
    }
    setSaving(false)
  }

  const handleDelete = async (id: string): Promise<void> => {
    try {
      await window.api.endorsementDelete(id)
      showSuccess('Endorsement deleted')
      await loadData()
    } catch {
      showError('Failed to delete endorsement')
    }
  }

  // An endorsement naming parties is screened before it is exported or signed: the action
  // goes ahead when every party is clear, or once a Compliance user overrides the block
  const [blocked, setBlocked] = useState<{
    screening: SanctionsScreening
    proceed: () => void
  } | null>(null)
  const [rescreening, setRescreening] = useState(false)
  const passesScreening = async (
    endorsement: PolicyEndorsement,
    proceed: () => void
  ): Promise<boolean> => {
    if (!endorsement.screenParties?.length) return true
    try {
      // A clear (or overridden) check made since the endorsement was last changed still counts
      const prev = await window.api.screeningList('endorsement', [endorsement.id])
      const last = Array.isArray(prev) ? prev[0] : undefined
      if (
        last &&
        (last.outcome === 'CLEAR' || (last.overrideAt && last.outcome !== 'MATCH')) &&
        new Date(last.createdAt) >= new Date(endorsement.updatedAt)
      )
        return true
      const s = await window.api.screeningCreate({
        trigger: 'endorsement',
        contextType: 'endorsement',
        contextId: endorsement.id
      })
      if (s.outcome === 'CLEAR') return true
      setBlocked({ screening: s, proceed })
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The sanctions check failed')
    }
    return false
  }

  const handleExport = async (endorsement: PolicyEndorsement): Promise<void> => {
    if (!(await passesScreening(endorsement, () => void handleExport(endorsement)))) return
    setExporting(endorsement.id)
    try {
      const { exportEndorsementDocx } = await import('../services/PolicyExportService')
      await exportEndorsementDocx(policyDocId, endorsement.id)
      // Mark as exported
      await window.api.endorsementUpdate(endorsement.id, {
        status: 'exported',
        exportedAt: new Date().toISOString()
      })
      showSuccess('Endorsement exported')
      await loadData()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Export failed')
    }
    setExporting(null)
  }

  const handleExportDA = async (endorsement: PolicyEndorsement): Promise<void> => {
    if (!(await passesScreening(endorsement, () => void handleExportDA(endorsement)))) return
    setExporting(endorsement.id + '_da')
    try {
      const { exportEndorsementDADocx } = await import('../services/PolicyExportService')
      await exportEndorsementDADocx(policyDocId, endorsement.id)
      showSuccess(`${Number(endorsement.premiumAmount) < 0 ? 'Credit' : 'Debit'} Advice exported`)
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'DA export failed')
    }
    setExporting(null)
  }

  const handleExportCA = async (endorsement: PolicyEndorsement): Promise<void> => {
    if (!(await passesScreening(endorsement, () => void handleExportCA(endorsement)))) return
    setExporting(endorsement.id + '_ca')
    try {
      const { exportEndorsementCADocx } = await import('../services/PolicyExportService')
      await exportEndorsementCADocx(policyDocId, endorsement.id)
      showSuccess('Commission advice exported')
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'CA export failed')
    }
    setExporting(null)
  }

  const handleSign = async (endorsement: PolicyEndorsement): Promise<void> => {
    if (!(await passesScreening(endorsement, () => void handleSign(endorsement)))) return
    try {
      await window.api.endorsementSign(endorsement.id)
      showSuccess('Endorsement signed')
      await loadData()
    } catch {
      showError('Failed to sign endorsement')
    }
  }

  const handleAskToSign = async (endorsement: PolicyEndorsement): Promise<void> => {
    try {
      if (
        await askToSign(
          `endorsement ${endorsement.endorsementNumber} of policy ${policyNumber}`,
          policyDocId
        )
      )
        showSuccess(signer ? `${signer.name} was asked to sign` : 'The request to sign was sent')
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The request was not sent')
    }
  }

  const toggleSection = (key: string): void => {
    setEditState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.sectionKey === key ? { ...s, isEnabled: !s.isEnabled } : s
      )
    }))
    setExpandedSections((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleFullWidth = (key: string): void => {
    setEditState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.sectionKey === key ? { ...s, isFullWidth: !s.isFullWidth } : s
      )
    }))
  }

  const addCustomSection = (): void => {
    const id = crypto.randomUUID?.() || Date.now().toString()
    const key = `custom__${id}`
    setEditState((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        {
          sectionKey: key,
          sectionTitle: 'Custom Section',
          content: '',
          isEnabled: true,
          isFullWidth: false,
          orderIndex: prev.sections.length
        }
      ]
    }))
    setExpandedSections((prev) => new Set([...prev, key]))
  }

  const removeSection = (key: string): void => {
    if (!key.startsWith('custom__')) return
    setEditState((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.sectionKey !== key)
    }))
  }

  // Moves section fromKey to where toKey is in the full list (only enabled sections are shown)
  const moveSection = (fromKey: string, toKey: string): void => {
    setEditState((prev) => {
      const from = prev.sections.findIndex((s) => s.sectionKey === fromKey)
      const to = prev.sections.findIndex((s) => s.sectionKey === toKey)
      if (from < 0 || to < 0 || from === to) return prev
      const arr = moveInArray(prev.sections, from, to)
      return { ...prev, sections: arr.map((s, i) => ({ ...s, orderIndex: i })) }
    })
  }
  // Drag a section editor by its handle (or Up / Down on it)
  const enabledSections = editState.sections.filter((s) => s.isEnabled)
  const sectionSort = useDragSort(enabledSections.length, (from, to) =>
    moveSection(enabledSections[from].sectionKey, enabledSections[to].sectionKey)
  )

  const updateSectionContent = (key: string, content: string): void => {
    setEditState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.sectionKey === key ? { ...s, content } : s))
    }))
  }

  const updateSectionTitle = (key: string, title: string): void => {
    setEditState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.sectionKey === key ? { ...s, sectionTitle: title } : s))
    }))
  }

  const applyTemplate = (sectionKey: string, template: EndorsementTemplate): void => {
    updateSectionContent(sectionKey, template.content)
  }

  const addInstalment = (): void => {
    setEditState((prev) => ({
      ...prev,
      instalments: [
        ...prev.instalments,
        {
          instalmentNumber: prev.instalments.length + 1,
          dueDate: '',
          premiumAmount: '',
          commissionAmount: ''
        }
      ]
    }))
  }

  const prefillInstalments = (): void => {
    if (policyInstalments.length === 0) {
      showError('No policy instalments found')
      return
    }
    setEditState((prev) => {
      const premAmt = parseFloat(prev.premiumAmount) || 0
      const commPct = parseFloat(prev.commissionPercent) || policyData?.commissionPercent || 0

      if (prev.isProRata && premAmt > 0 && parseFloat(prev.annualPremium) > 0) {
        // Pro-rata: distribute using bottom-fill algorithm
        const distributed = distributeInstalmentsFn(
          premAmt,
          parseFloat(prev.annualPremium),
          policyInstalments,
          commPct
        )
        return {
          ...prev,
          instalments: distributed.map((d) => ({
            ...d,
            premiumAmount: String(d.premiumAmount),
            commissionAmount: String(d.commissionAmount)
          }))
        }
      } else if (premAmt > 0) {
        // Non pro-rata: divide premium equally across all policy instalments
        const perInst = Math.round((premAmt / policyInstalments.length) * 100) / 100
        const firstAdj =
          Math.round((premAmt - perInst * (policyInstalments.length - 1)) * 100) / 100
        return {
          ...prev,
          instalments: policyInstalments.map((pi, i) => {
            const prem = i === 0 ? firstAdj : perInst
            const comm = Math.round(((prem * commPct) / 100) * 100) / 100
            return {
              instalmentNumber: i + 1,
              dueDate: pi.dueDate?.slice(0, 10) || '',
              premiumAmount: String(prem),
              commissionAmount: String(comm)
            }
          })
        }
      } else {
        // No premium — just bring dates
        return {
          ...prev,
          instalments: policyInstalments.map((pi, i) => ({
            instalmentNumber: i + 1,
            dueDate: pi.dueDate?.slice(0, 10) || '',
            premiumAmount: '',
            commissionAmount: ''
          }))
        }
      }
    })
    setShowInstalments(true)
  }

  const removeInstalment = (idx: number): void => {
    setEditState((prev) => ({
      ...prev,
      instalments: prev.instalments
        .filter((_, i) => i !== idx)
        .map((inst, i) => ({ ...inst, instalmentNumber: i + 1 }))
    }))
  }

  // --- Styles ---
  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '4px 12px',
    borderRadius: '14px',
    fontSize: '0.75rem',
    fontWeight: 600 as const,
    cursor: 'pointer' as const,
    border: active ? '1.5px solid var(--accent-primary)' : '1.5px solid var(--glass-border-color)',
    background: active ? 'rgba(var(--accent-primary-rgb), 0.1)' : 'transparent',
    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
    transition: 'all 0.15s'
  })

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '6px 10px',
    fontSize: '0.85rem',
    borderRadius: '6px',
    border: '1px solid var(--input-border)',
    background: 'transparent',
    color: 'var(--text-primary)',
    fontFamily: 'inherit'
  }

  const statusBadge = (status: string, signed: boolean): React.JSX.Element => {
    const s = signed ? 'signed' : status
    const colors: Record<string, { bg: string; color: string }> = {
      draft: { bg: 'rgba(150,150,150,0.15)', color: 'var(--text-secondary)' },
      exported: { bg: 'rgba(var(--accent-primary-rgb), 0.15)', color: 'var(--accent-primary)' },
      signed: { bg: 'rgba(76,175,80,0.15)', color: 'var(--success)' }
    }
    const c = colors[s] || colors.draft
    return (
      <span
        style={{
          padding: '2px 8px',
          borderRadius: '10px',
          fontSize: '0.7rem',
          fontWeight: 700,
          background: c.bg,
          color: c.color,
          textTransform: 'uppercase'
        }}
      >
        {s}
      </span>
    )
  }

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px',
          color: 'var(--text-secondary)'
        }}
      >
        <Loader2 size={20} className="spin" style={{ marginRight: '8px' }} /> Loading
        endorsements...
      </div>
    )
  }

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '0.72rem',
              color: 'var(--text-secondary)',
              fontWeight: 600,
              textTransform: 'uppercase'
            }}
          >
            {endorsements.length} Endorsement{endorsements.length !== 1 ? 's' : ''}
          </span>
        </div>
        {canManage && !isEditing && !cancelled && (
          <button
            className="btn-secondary btn-sm"
            style={{ marginLeft: 'auto', marginRight: 8 }}
            title="An endorsement that changes the premium, with its debit and credit advice"
            onClick={() => void handleAdd()}
          >
            With premium...
          </button>
        )}
        {canManage && !isEditing && (!cancelled || uncancelled) && (
          <button
            onClick={() => void openWindow()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: 'var(--accent-primary)',
              color: '#fff',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <Plus size={14} /> {uncancelled ? 'Cancellation endorsement' : 'Add Endorsement'}
          </button>
        )}
      </div>

      {/* Editor */}
      {isEditing && (
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--glass-border-color)',
            borderRadius: '10px',
            padding: '20px',
            marginBottom: '16px'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px'
            }}
          >
            <h4 style={{ margin: 0, fontSize: '0.95rem' }}>
              {editState.id ? `Endorsement No. ${editState.number}` : 'New Endorsement'}
            </h4>
            <button
              onClick={() => {
                setIsEditing(false)
                setEditState(EMPTY_EDIT)
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary)'
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* Top fields */}
          <div className="form-grid cols-3" style={{ marginBottom: '16px' }}>
            {!editState.id && (
              <Field label="Endorsement No.">
                <input
                  type="number"
                  min={1}
                  value={editState.number || ''}
                  onChange={(e) =>
                    setEditState((prev) => ({
                      ...prev,
                      number: Math.trunc(Number(e.target.value)) || 0
                    }))
                  }
                />
              </Field>
            )}
            <Field label="Effective date">
              <DateInput
                value={editState.effectiveDate}
                onChange={(e) => {
                  const newDate = e.target.value
                  setEditState((prev) => {
                    const updated = { ...prev, effectiveDate: newDate }
                    // Recalculate pro-rata if enabled
                    if (prev.isProRata && prev.annualPremium && policyData) {
                      const proRata = calcProRata(
                        parseFloat(prev.annualPremium),
                        newDate,
                        policyData.inceptionDate,
                        policyData.expiryDate
                      )
                      updated.premiumAmount = String(proRata)
                    }
                    return updated
                  })
                }}
              />
            </Field>
            <Field label={editState.isProRata ? 'Annual premium (p.a.)' : 'Premium amount'}>
              {editState.isProRata ? (
                <StrMoneyInput
                  value={editState.annualPremium}
                  onChange={(s) => {
                    const annual = s
                    setEditState((prev) => {
                      const updated = { ...prev, annualPremium: annual }
                      if (annual && policyData) {
                        const proRata = calcProRata(
                          parseFloat(annual),
                          prev.effectiveDate,
                          policyData.inceptionDate,
                          policyData.expiryDate
                        )
                        updated.premiumAmount = String(proRata)
                      }
                      return updated
                    })
                  }}
                  placeholder="0.00"
                />
              ) : (
                <StrMoneyInput
                  value={editState.premiumAmount}
                  onChange={(s) => setEditState((prev) => ({ ...prev, premiumAmount: s }))}
                  placeholder="0.00"
                />
              )}
            </Field>
            <Field label="Currency">
              <input
                value={editState.premiumCurrency}
                onChange={(e) =>
                  setEditState((prev) => ({ ...prev, premiumCurrency: e.target.value }))
                }
              />
            </Field>
          </div>

          {editState.isProRata && editState.premiumAmount && (
            <div
              style={{
                marginBottom: '12px',
                fontSize: '0.82rem',
                color: 'var(--accent-primary)',
                fontWeight: 600
              }}
            >
              Pro-rata premium: {editState.premiumCurrency}{' '}
              {parseFloat(editState.premiumAmount).toLocaleString('en-US', {
                minimumFractionDigits: 2
              })}
            </div>
          )}

          <div className="form-grid cols-3" style={{ marginBottom: '16px' }}>
            <Field label="Commission %">
              <input
                type="number"
                value={editState.commissionPercent}
                placeholder="0"
                onChange={(e) =>
                  setEditState((prev) => ({ ...prev, commissionPercent: e.target.value }))
                }
              />
            </Field>
            <div
              style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', paddingBottom: '4px' }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.82rem',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={editState.isProRata}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setEditState((prev) => {
                      const updated = { ...prev, isProRata: checked }
                      if (checked && prev.premiumAmount && !prev.annualPremium) {
                        // If switching to pro-rata with an existing premium, treat it as annual
                        updated.annualPremium = prev.premiumAmount
                        if (policyData) {
                          const proRata = calcProRata(
                            parseFloat(prev.premiumAmount),
                            prev.effectiveDate,
                            policyData.inceptionDate,
                            policyData.expiryDate
                          )
                          updated.premiumAmount = String(proRata)
                        }
                      } else if (!checked) {
                        updated.annualPremium = ''
                      }
                      return updated
                    })
                  }}
                />
                Pro-rata
              </label>
            </div>
            <div
              style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', paddingBottom: '4px' }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.82rem',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={editState.affectsDebitAdvice}
                  onChange={(e) =>
                    setEditState((prev) => ({ ...prev, affectsDebitAdvice: e.target.checked }))
                  }
                />
                Affects Debit Advice
              </label>
            </div>
          </div>

          {/* Section toggles */}
          <div style={{ marginBottom: '12px' }}>
            <div className="field-label" style={{ marginBottom: '6px' }}>
              Sections
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
              {editState.sections.map((s) => (
                <button
                  type="button"
                  key={s.sectionKey}
                  aria-pressed={s.isEnabled}
                  onClick={() => toggleSection(s.sectionKey)}
                  style={{ ...chipStyle(s.isEnabled), fontFamily: 'inherit' }}
                >
                  {s.sectionTitle}
                </button>
              ))}
              <button
                type="button"
                onClick={addCustomSection}
                style={{
                  ...chipStyle(false),
                  borderStyle: 'dashed',
                  fontFamily: 'inherit'
                }}
              >
                <Plus size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                Custom
              </button>
            </div>
          </div>

          {/* Section editors */}
          {enabledSections.map((s, sIdx) => {
            const isCustom = s.sectionKey.startsWith('custom__')
            const expanded = expandedSections.has(s.sectionKey)
            const sectionTemplates = templates.filter(
              (t) => t.sectionKey === s.sectionKey || t.sectionKey === 'general'
            )
            return (
              <div
                key={s.sectionKey}
                {...sectionSort.rowProps(sIdx)}
                style={{
                  border: '1px solid var(--glass-border-color)',
                  borderRadius: '8px',
                  marginBottom: '8px',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 12px',
                    background: 'var(--table-header-bg)',
                    cursor: 'pointer'
                  }}
                  onClick={() =>
                    setExpandedSections((prev) => {
                      const next = new Set(prev)
                      if (next.has(s.sectionKey)) next.delete(s.sectionKey)
                      else next.add(s.sectionKey)
                      return next
                    })
                  }
                >
                  {/* A click on the handle does not open / close the section */}
                  <span onClick={(e) => e.stopPropagation()}>
                    <DragHandle
                      {...sectionSort.handleProps(sIdx, `Move ${s.sectionTitle || 'section'}`)}
                    />
                  </span>
                  {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  {isCustom ? (
                    <input
                      value={s.sectionTitle}
                      onChange={(e) => updateSectionTitle(s.sectionKey, e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        ...inputStyle,
                        width: '200px',
                        padding: '2px 8px',
                        fontSize: '0.82rem',
                        fontWeight: 600
                      }}
                      placeholder="Section title"
                    />
                  ) : (
                    <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{s.sectionTitle}</span>
                  )}
                  <div
                    style={{
                      marginLeft: 'auto',
                      display: 'flex',
                      gap: '4px',
                      alignItems: 'center'
                    }}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleFullWidth(s.sectionKey)
                      }}
                      title={
                        s.isFullWidth
                          ? 'Two columns (title + content)'
                          : 'Full width (no title column)'
                      }
                      style={{
                        background: 'transparent',
                        border: `1px solid ${s.isFullWidth ? 'var(--accent-primary)' : 'var(--glass-border)'}`,
                        borderRadius: '4px',
                        cursor: 'pointer',
                        padding: '1px 6px',
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        color: s.isFullWidth ? 'var(--accent-primary)' : 'var(--text-secondary)'
                      }}
                    >
                      {s.isFullWidth ? 'FULL' : '2-COL'}
                    </button>
                    {isCustom && (
                      <button
                        title="Remove"
                        aria-label="Remove"
                        onClick={(e) => {
                          e.stopPropagation()
                          removeSection(s.sectionKey)
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--danger)',
                          padding: '2px'
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
                {expanded && (
                  <div style={{ padding: '12px' }}>
                    {sectionTemplates.length > 0 && (
                      <div style={{ marginBottom: '8px' }}>
                        <select
                          style={{ ...inputStyle, width: 'auto', fontSize: '0.75rem' }}
                          value=""
                          onChange={(e) => {
                            const tmpl = templates.find((t) => t.id === e.target.value)
                            if (tmpl) applyTemplate(s.sectionKey, tmpl)
                          }}
                        >
                          <option value="">Apply template...</option>
                          {sectionTemplates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <RichTextEditor
                      value={s.content}
                      onChange={(val) => updateSectionContent(s.sectionKey, val)}
                      minHeight={100}
                    />
                  </div>
                )}
              </div>
            )
          })}

          {/* Parties the endorsement names: screened before export / signing */}
          <div
            style={{
              marginTop: '16px',
              borderTop: '1px solid var(--glass-border-color)',
              paddingTop: '12px'
            }}
          >
            <div className="field-label">Parties named in this endorsement</div>
            <p style={{ margin: '4px 0 8px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              New owners, managers, operators or co-assureds. They are screened for sanctions before
              the endorsement is exported or signed, with the policy&apos;s own parties.
            </p>
            {editState.screenParties.map((p, i) => (
              <div key={i} style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
                <Combobox
                  value={p.name}
                  options={partyEntities}
                  getKey={(en) => en.id}
                  getLabel={(en) => en.name}
                  placeholder="Name (from the Directory or typed)"
                  aria-label="Party name"
                  // A typed name is kept on Enter; Down / Up highlight a Directory entry
                  autoHighlight={false}
                  style={{ flex: 2, minWidth: 0 }}
                  emptyText="Not in the Directory: the typed name is screened"
                  onSelect={(en) =>
                    setEditState((prev) => ({
                      ...prev,
                      screenParties: prev.screenParties.map((x, j) =>
                        j === i ? { ...x, kind: 'entity', id: en.id, name: en.name } : x
                      )
                    }))
                  }
                  onInputChange={(name) => {
                    const hit = partyEntities.find(
                      (en) => en.name.trim().toLowerCase() === name.trim().toLowerCase()
                    )
                    setEditState((prev) => ({
                      ...prev,
                      screenParties: prev.screenParties.map((x, j) =>
                        j === i
                          ? hit
                            ? { ...x, kind: 'entity', id: hit.id, name }
                            : { ...x, kind: 'name', id: null, name }
                          : x
                      )
                    }))
                  }}
                />
                <select
                  value={p.role}
                  aria-label="Role"
                  style={{ flex: 1, minWidth: 0 }}
                  onChange={(e) =>
                    setEditState((prev) => ({
                      ...prev,
                      screenParties: prev.screenParties.map((x, j) =>
                        j === i ? { ...x, role: e.target.value } : x
                      )
                    }))
                  }
                >
                  {PARTY_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-secondary"
                  title="Remove"
                  aria-label="Remove the party"
                  onClick={() =>
                    setEditState((prev) => ({
                      ...prev,
                      screenParties: prev.screenParties.filter((_, j) => j !== i)
                    }))
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                if (partyEntities.length === 0)
                  void window.api.getEntities().then((list) => {
                    if (Array.isArray(list))
                      setPartyEntities(list.map((e) => ({ id: e.id, name: e.name })))
                  })
                setEditState((prev) => ({
                  ...prev,
                  screenParties: [
                    ...prev.screenParties,
                    { kind: 'name', id: null, name: '', role: 'Registered Owners' }
                  ]
                }))
              }}
            >
              <Plus size={14} /> Add a party
            </button>
          </div>

          {/* Instalments */}
          <div
            style={{
              marginTop: '16px',
              borderTop: '1px solid var(--glass-border-color)',
              paddingTop: '12px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <label
                className="field-label"
                style={{ cursor: 'pointer' }}
                onClick={() => setShowInstalments(!showInstalments)}
              >
                {showInstalments ? (
                  <ChevronDown size={12} style={{ verticalAlign: 'middle' }} />
                ) : (
                  <ChevronRight size={12} style={{ verticalAlign: 'middle' }} />
                )}{' '}
                Instalments
              </label>
              {!showInstalments && (
                <button
                  onClick={prefillInstalments}
                  style={{
                    fontSize: '0.7rem',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--glass-border-color)',
                    background: 'transparent',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  Pre-fill from policy
                </button>
              )}
            </div>
            {showInstalments && (
              <div>
                {editState.instalments.map((inst, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '40px 1fr 1fr 1fr 30px',
                      gap: '8px',
                      marginBottom: '6px',
                      alignItems: 'center'
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)',
                        textAlign: 'center'
                      }}
                    >
                      #{i + 1}
                    </span>
                    <DateInput
                      value={inst.dueDate}
                      onChange={(e) =>
                        setEditState((prev) => ({
                          ...prev,
                          instalments: prev.instalments.map((x, j) =>
                            j === i ? { ...x, dueDate: e.target.value } : x
                          )
                        }))
                      }
                      style={{ ...inputStyle, fontSize: '0.78rem' }}
                    />
                    <StrMoneyInput
                      value={inst.premiumAmount}
                      onChange={(s) =>
                        setEditState((prev) => ({
                          ...prev,
                          instalments: prev.instalments.map((x, j) =>
                            j === i ? { ...x, premiumAmount: s } : x
                          )
                        }))
                      }
                      placeholder="Premium"
                      style={{ ...inputStyle, fontSize: '0.78rem' }}
                    />
                    <StrMoneyInput
                      value={inst.commissionAmount}
                      onChange={(s) =>
                        setEditState((prev) => ({
                          ...prev,
                          instalments: prev.instalments.map((x, j) =>
                            j === i ? { ...x, commissionAmount: s } : x
                          )
                        }))
                      }
                      placeholder="Commission"
                      style={{ ...inputStyle, fontSize: '0.78rem' }}
                    />
                    <button
                      title="Remove"
                      aria-label="Remove"
                      onClick={() => removeInstalment(i)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--danger)',
                        padding: '2px'
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={addInstalment}
                    style={{
                      fontSize: '0.75rem',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--glass-border-color)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    <Plus size={12} style={{ verticalAlign: 'middle' }} /> Add
                  </button>
                  <button
                    onClick={prefillInstalments}
                    style={{
                      fontSize: '0.75rem',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--glass-border-color)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    Pre-fill from policy
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Save / Cancel */}
          <div
            style={{ display: 'flex', gap: '8px', marginTop: '16px', justifyContent: 'flex-end' }}
          >
            <button
              onClick={() => {
                setIsEditing(false)
                setEditState(EMPTY_EDIT)
              }}
              style={{
                padding: '7px 16px',
                borderRadius: '8px',
                fontSize: '0.82rem',
                border: '1px solid var(--glass-border-color)',
                background: 'transparent',
                color: 'var(--text-primary)',
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              style={{
                padding: '7px 16px',
                borderRadius: '8px',
                fontSize: '0.82rem',
                fontWeight: 600,
                background: 'var(--accent-primary)',
                color: '#fff',
                border: 'none',
                cursor: 'pointer',
                opacity: saving ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
              {editState.id ? 'Update' : 'Create'}
            </button>
          </div>
        </div>
      )}

      {/* Endorsement list */}
      {endorsements.length === 0 && !isEditing ? (
        <div
          style={{
            textAlign: 'center',
            padding: '24px',
            color: 'var(--text-secondary)',
            fontSize: '0.85rem'
          }}
        >
          No endorsements yet
        </div>
      ) : (
        <div>
          {endorsements.map((end) => (
            <div
              key={end.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 14px',
                borderBottom: '1px solid var(--glass-border-color)',
                fontSize: '0.85rem'
              }}
            >
              <span style={{ fontWeight: 700, minWidth: '50px', color: 'var(--text-primary)' }}>
                No. {end.endorsementNumber}
              </span>
              {!!end.isCancellation && (
                <span
                  style={{
                    fontSize: '0.7rem',
                    padding: '1px 6px',
                    borderRadius: '8px',
                    fontWeight: 700,
                    background: 'rgba(255,77,77,0.15)',
                    color: 'var(--danger)',
                    textTransform: 'uppercase'
                  }}
                >
                  Cancellation
                </span>
              )}
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                {end.effectiveDate ? formatDate(end.effectiveDate) : '—'}
              </span>
              {end.subject && (
                <span style={{ minWidth: 0 }}>
                  {end.filePath ? (
                    <button
                      className="link-btn"
                      title="Open the Word file"
                      onClick={() => void openFile(end.id)}
                    >
                      {end.subject}
                    </button>
                  ) : (
                    end.subject
                  )}
                </span>
              )}
              {end.premiumAmount != null && Number(end.premiumAmount) !== 0 && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '2px 8px',
                    borderRadius: '8px',
                    background:
                      Number(end.premiumAmount) > 0
                        ? 'rgba(var(--accent-primary-rgb), 0.1)'
                        : 'rgba(255,77,77,0.1)',
                    color: Number(end.premiumAmount) > 0 ? 'var(--accent-primary)' : 'var(--danger)'
                  }}
                >
                  {end.premiumCurrency || 'USD'} {Number(end.premiumAmount).toLocaleString()}
                </span>
              )}
              {statusBadge(end.status, !!end.signedBy)}
              <div style={{ marginLeft: 'auto', display: 'flex', gap: '4px' }}>
                {canManage &&
                  (!end.isCancellation || !!end.page) &&
                  (end.page ? !end.signedAt : end.status === 'draft') && (
                    <button
                      onClick={() => void (end.page ? openWindow(end) : handleEdit(end))}
                      title="Edit"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-secondary)',
                        padding: '4px'
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                  )}
                {end.status !== 'earlier' && (
                  <button
                    onClick={() => handleExport(end)}
                    title="Export DOCX"
                    disabled={exporting === end.id}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--accent-primary)',
                      padding: '4px'
                    }}
                  >
                    {exporting === end.id ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <Download size={14} />
                    )}
                  </button>
                )}
                {!!Number(end.premiumAmount) && end.page?.premium?.advice !== false && (
                  <>
                    <button
                      onClick={() => handleExportDA(end)}
                      title={`Export ${Number(end.premiumAmount) < 0 ? 'Credit Advice (return premium)' : 'Debit Advice'}`}
                      disabled={exporting === end.id + '_da'}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: '#ffb020',
                        padding: '4px'
                      }}
                    >
                      {exporting === end.id + '_da' ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <DollarSign size={14} />
                      )}
                    </button>
                    {end.commissionPercent != null && Number(end.commissionPercent) > 0 && (
                      <button
                        onClick={() => handleExportCA(end)}
                        title={`Export ${Number(end.premiumAmount) < 0 ? 'Debit' : 'Credit'} Advice (commission)`}
                        disabled={exporting === end.id + '_ca'}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#6464ff',
                          padding: '4px'
                        }}
                      >
                        {exporting === end.id + '_ca' ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <FileText size={14} />
                        )}
                      </button>
                    )}
                  </>
                )}
                {canSign && !end.signedBy && end.status !== 'earlier' && (
                  <button
                    onClick={() => handleSign(end)}
                    title="Sign"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--success)',
                      padding: '4px'
                    }}
                  >
                    <PenTool size={14} />
                  </button>
                )}
                {canManage && canAsk && !end.signedBy && end.status !== 'earlier' && (
                  <button
                    onClick={() => void handleAskToSign(end)}
                    className="btn-ghost btn-sm"
                    title={`${signer?.name || 'Those who can sign'} will get a message that opens this policy`}
                  >
                    <PenTool size={14} /> Ask to sign...
                  </button>
                )}
                {canManage && !end.signedBy && end.status !== 'earlier' && (
                  <button
                    onClick={() => openSignedScan(() => void loadData())}
                    className="btn-ghost btn-sm"
                    title="Signed on paper: file its signed scan"
                  >
                    <ScanLine size={14} /> Signed by hand...
                  </button>
                )}
                {canManage &&
                  (!end.isCancellation || !!end.page) &&
                  (end.page ? !end.signedAt : end.status !== 'exported') && (
                    <button
                      onClick={() =>
                        setDeleteConfirm({ show: true, id: end.id, number: end.endorsementNumber })
                      }
                      title="Delete"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--danger)',
                        padding: '4px'
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
              </div>
            </div>
          ))}
        </div>
      )}

      {issuing && (
        <IssueEndorsement
          vesselId={vesselId}
          start={issuing}
          onChanged={() => void loadData()}
          onClose={() => setIssuing(null)}
        />
      )}

      {blocked && (
        <Modal
          title="Sanctions check"
          onClose={() => setBlocked(null)}
          width={760}
          guard
          footer={
            <>
              <button className="btn-secondary" onClick={() => setBlocked(null)}>
                Close
              </button>
              <button
                className="btn-primary"
                disabled={!blocked.screening.overrideAt && blocked.screening.outcome !== 'CLEAR'}
                title={
                  !blocked.screening.overrideAt && blocked.screening.outcome !== 'CLEAR'
                    ? blocked.screening.outcome === 'MATCH'
                      ? 'Confirmed sanctions match: this cannot go ahead'
                      : 'Give a reason to go ahead first'
                    : undefined
                }
                onClick={() => {
                  const go = blocked.proceed
                  setBlocked(null)
                  go()
                }}
              >
                Continue
              </button>
            </>
          }
        >
          <ScreeningPanel
            screening={blocked.screening}
            running={rescreening}
            blockingText="Exporting or signing this endorsement"
            onChange={(s) => setBlocked((b) => (b ? { ...b, screening: s } : b))}
            onRun={() => {
              const id = blocked.screening.contextId
              setRescreening(true)
              window.api
                .screeningCreate({
                  trigger: 'endorsement',
                  contextType: 'endorsement',
                  contextId: id
                })
                .then((s) => setBlocked((b) => (b ? { ...b, screening: s } : b)))
                .catch((err) =>
                  showError((err instanceof Error && err.message) || 'The sanctions check failed')
                )
                .finally(() => setRescreening(false))
            }}
          />
        </Modal>
      )}

      {deleteConfirm.show && (
        <ConfirmationModal
          title="Delete Endorsement"
          message={`Delete Endorsement No. ${deleteConfirm.number}? This cannot be undone.`}
          confirmLabel="Delete"
          isDangerous
          onConfirm={() => {
            handleDelete(deleteConfirm.id)
            setDeleteConfirm({ show: false, id: '', number: 0 })
          }}
          onCancel={() => setDeleteConfirm({ show: false, id: '', number: 0 })}
        />
      )}
    </div>
  )
}
