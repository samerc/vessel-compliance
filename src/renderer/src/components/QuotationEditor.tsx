import QuotationNumberDialog from './QuotationNumberDialog'
import { REGISTER_PROBLEM } from '../../../shared/requests'
import { hullClausesPerVesselOnly } from '../../../shared/premium'
import { useState, useEffect, useRef, useEffectEvent, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Shield,
  FileText,
  AlertTriangle,
  Download,
  LayoutList,
  ExternalLink,
  Loader2,
  Pencil
} from 'lucide-react'
import QuotationChanges from './QuotationChanges'
import QuotationVsPolicy, { PolicyDifferencesNote } from './QuotationVsPolicy'
import { LostQuotationModal, QuotationOutcomeBar } from './QuotationOutcome'
import { useQuotationOutcome } from '../utils/useQuotationOutcome'
import { useWarDeclarations } from '../utils/useWarDeclarations'
import { declarationFor } from '../../../shared/warDeclaration'
import ConvertVesselGate from './ConvertVesselGate'
import WarDeclarations from './WarDeclarations'
import {
  Quotation,
  Vessel,
  QuotationVessel,
  PISectionTexts,
  PISanctionsVersion,
  QuotationPIAlternative,
  PolicyContext
} from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { useTheme } from '../contexts/ThemeContext'
import { useAuth } from '../contexts/AuthContext'
import {
  Plus,
  ThumbsDown,
  Trash2,
  ChevronDown,
  GitBranch,
  GitCompare,
  RefreshCw,
  Lock,
  MoreHorizontal,
  Copy,
  History
} from 'lucide-react'
import { DEFAULT_SECTION_TEXTS } from './quotationSettingsConstants'
import InsuredTab from './quotation-tabs/InsuredTab'
import { fillDefaultSubjectivities } from './quotation-tabs/subjectivityDefaults'
import VesselTab from './quotation-tabs/VesselTab'
import LiabilityTab from './quotation-tabs/LiabilityTab'
import ConditionsTab from './quotation-tabs/ConditionsTab'
import PeriodTab from './quotation-tabs/PeriodTab'
import TradingTab from './quotation-tabs/TradingTab'
import WarrantiesTab from './quotation-tabs/WarrantiesTab'
import DeductiblesTab from './quotation-tabs/DeductiblesTab'
import ExclusionsTab from './quotation-tabs/ExclusionsTab'
import SanctionsTab from './quotation-tabs/SanctionsTab'
import SubjectivitiesTab from './quotation-tabs/SubjectivitiesTab'
import PremiumTab from './quotation-tabs/PremiumTab'
import InformationTab from './quotation-tabs/InformationTab'
import SurveyWarrantiesTab from './quotation-tabs/SurveyWarrantiesTab'
import NotesTab from './quotation-tabs/NotesTab'
import CustomSectionsTab from './quotation-tabs/CustomSectionsTab'
import SectionOrderModal from './quotation-tabs/SectionOrderModal'
import AgreedValueTab from './quotation-tabs/AgreedValueTab'
import SumInsuredTab from './quotation-tabs/SumInsuredTab'
import WarConditionsTab from './quotation-tabs/WarConditionsTab'
import WarTradingTab from './quotation-tabs/WarTradingTab'
import HullConditionsTab from './quotation-tabs/HullConditionsTab'
import InsuredValueTab from './quotation-tabs/InsuredValueTab'
import VoyageTab from './quotation-tabs/VoyageTab'
import SubjectMatterTab from './quotation-tabs/SubjectMatterTab'
import CargoClausesTab from './quotation-tabs/CargoClausesTab'
import {
  checkSettingsVersion,
  clearMasterDataCache,
  masterData
} from './quotation-tabs/masterDataCache'
import { getTabsForType, TAB_GROUPS, tabGroupOf, type EditorTab } from './quotation-tabs/editorTabs'
import EditApprovedQuotation from './EditApprovedQuotation'
import { Modal, Field, SaveStatus, Badge, TypeChip, Combobox, DateInput, RecordNav } from './ui'
import { ScreeningBadge } from './ScreeningPanel'
import { ReadOnlyContext } from '../contexts/ReadOnlyContext'
import { ok, asArray } from '../utils/ipc'
import { hullConditionsMissingAmount } from '../utils/hullConditionAmounts'
import { quotationMissing } from '../utils/quotationMissing'
import { quotedPremium } from '../../../shared/premium'
import { confirmDialog } from './DialogHost'
import { defaultTradingCountries, isPiLike, textsForType } from '../../../shared/quotationTypes'
import { formatDate } from '../utils/dateUtils'
import { useStickyBar } from '../utils/useStickyBar'

// A safeHandle IPC call resolved with { error, message } instead of the value
const hasIpcError = (r: unknown): boolean =>
  !!r && typeof r === 'object' && !!(r as { error?: unknown }).error
const ipcMessage = (r: unknown): string | undefined => {
  const m = r && typeof r === 'object' ? (r as { message?: unknown }).message : undefined
  return typeof m === 'string' ? m : undefined
}

// Quotation list rows (getQuotations) also carry the vessel count
type QuotationRowWithCount = Quotation & { vesselCount?: number }

const statusColors: Record<string, { bg: string; text: string }> = {
  draft: { bg: 'rgba(150, 150, 150, 0.15)', text: '#999' },
  sent: { bg: 'rgba(0, 150, 255, 0.15)', text: '#0096ff' },
  approved: { bg: 'rgba(0, 200, 100, 0.15)', text: '#00c864' },
  rejected: { bg: 'rgba(255, 77, 77, 0.15)', text: 'var(--danger)' },
  converted: { bg: 'rgba(180, 100, 255, 0.15)', text: '#b464ff' }
}

// Export checks shown as dots on the sections they concern
const warningTab = (w: string, code?: string): EditorTab | null => {
  if (w.startsWith('Sanctions: assured')) return 'insured'
  if (w.startsWith('Sanctions: vessel')) return 'vessel'
  if (w.startsWith('Premium')) return 'premium'
  if (w.startsWith('Limit of Liability')) return 'liability'
  if (w.startsWith('Agreed Insured Value')) return 'agreedValue'
  if (w.startsWith('Sum Insured')) return 'sumInsured'
  if (w.startsWith('Insured Value')) return 'insuredValue'
  if (w.startsWith('Increased Value')) return 'agreedValue'
  if (w.startsWith('Conditions'))
    return code === 'W' ? 'warConditions' : code === 'H' ? 'hullConditions' : 'conditions'
  if (w.startsWith('Warranties')) return 'warranties'
  if (w.startsWith('Deductibles')) return 'deductibles'
  if (w.startsWith('Period')) return 'period'
  if (w.startsWith('Sanctions clause')) return 'sanctions'
  return null
}

// The section last open per quotation (this app session)
const lastTabByQuotation = new Map<string, EditorTab>()

interface QuotationEditorProps {
  quotation: Quotation
  onBack: () => void
  onOpenQuotation?: (quotation: Quotation) => void
  onNavigateToPolicy?: (policyId: string) => void
  onNavigateToPolicySetup?: (quotationId: string) => void
  policyContext?: PolicyContext | null
  onReturnToPolicy?: (policyId: string) => void
  /** Only this section, without the header and the list of sections: the cover of a policy, in its
   *  editor (PolicyEditor) */
  section?: EditorTab
}

// The tab area of a read-only quotation: a plain block (no fieldset border / min-content width)
const READONLY_FIELDSET: React.CSSProperties = {
  border: 'none',
  margin: 0,
  padding: 0,
  minWidth: 0
}

// Read-only quotation: clicks on clickable rows / chips (not form controls, which the fieldset
// disables) do nothing; text selection still works (it uses mousedown, not click)
const blockReadOnlyClick = (e: React.SyntheticEvent): void => {
  if ((e.target as Element).closest?.('a[href], [data-readonly-ok]')) return
  e.preventDefault()
  e.stopPropagation()
}

export default function QuotationEditor({
  quotation,
  onBack,
  onOpenQuotation,
  onNavigateToPolicy: _onNavigateToPolicy,
  onNavigateToPolicySetup,
  policyContext,
  onReturnToPolicy,
  section
}: QuotationEditorProps): React.JSX.Element {
  const stickyBar = useStickyBar()
  const [openTab, setActiveTab] = useState<EditorTab>(() => {
    const last = lastTabByQuotation.get(quotation.id)
    const tabs = getTabsForType(quotation.quotationTypeCode, !!quotation.policyCover)
    return last && tabs.some((t) => t.key === last) ? last : tabs[0].key
  })
  const activeTab = section ?? openTab
  // The cover of one policy, not the quotation the client received (main/mysql/policyCover.ts)
  const isCover = !!quotation.policyCover
  const switchTab = (k: EditorTab): void => {
    setActiveTab(k)
    lastTabByQuotation.set(quotation.id, k)
  }
  // Export checks per section (warning dots), refreshed when the section changes
  const [tabWarnings, setTabWarnings] = useState<Partial<Record<EditorTab, string[]>>>({})
  const [q, setQ] = useState<Quotation>(quotation)
  // The currency last saved (the header box changes q.premiumCurrency while typing)
  const [savedCurrency, setSavedCurrency] = useState(quotation.premiumCurrency || 'USD')
  // policyTypes removed — type shown as badge, not editable
  const [vessels, setVessels] = useState<Vessel[]>([])
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [warPremium, setWarPremium] = useState<number>()
  const [vesselVersion, setVesselVersion] = useState(0)
  const [globalTexts, setGlobalTexts] = useState<PISectionTexts>(DEFAULT_SECTION_TEXTS)
  const [sanctionsVersions, setSanctionsVersions] = useState<PISanctionsVersion[]>([])
  const [showSectionOrder, setShowSectionOrder] = useState(false)
  const [revisions, setRevisions] = useState<Quotation[]>([])
  const [showRevisionHistory, setShowRevisionHistory] = useState(false)
  const [reachableSteps, setReachableSteps] = useState<
    import('../../../shared/types').WorkflowStep[]
  >([])
  const [allWorkflowSteps, setAllWorkflowSteps] = useState<
    import('../../../shared/types').WorkflowStep[]
  >([])
  const [showStepMenu, setShowStepMenu] = useState(false)
  const [showActionsMenu, setShowActionsMenu] = useState(false)
  const [comparing, setComparing] = useState(false)
  const { info: outcome, reload: reloadOutcome } = useQuotationOutcome(quotation.id)
  const [showLost, setShowLost] = useState(false)
  const [linkingVessels, setLinkingVessels] = useState(false)
  const declarations = useWarDeclarations(
    quotation.quotationTypeCode === 'W' ? qVessels.flatMap((v) => v.vesselId || []) : []
  )
  // Anchor positions of the step / actions menus, measured when the menu is opened
  const [stepMenuRect, setStepMenuRect] = useState<DOMRect | null>(null)
  const [actionsRect, setActionsRect] = useState<DOMRect | null>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const stepMenuRef = useRef<HTMLButtonElement>(null)
  const [stepComment, setStepComment] = useState('')
  const [showStepCommentModal, setShowStepCommentModal] = useState<string | null>(null)
  const [workflowLog, setWorkflowLog] = useState<
    import('../../../shared/types').QuotationWorkflowLog[]
  >([])
  const [showWorkflowLog, setShowWorkflowLog] = useState(false)
  const [piAlternatives, setPiAlternatives] = useState<QuotationPIAlternative[]>([])
  const [selectedPIAltId, setSelectedPIAltId] = useState<string | null>(null)
  const [showDraftExportModal, setShowDraftExportModal] = useState<'pdf' | 'word' | null>(null)
  const [exportWarnings, setExportWarnings] = useState<{
    warnings: string[]
    format: 'pdf' | 'word'
    action: 'direct' | 'approve' | 'draft'
  } | null>(null)
  const [showCopyFromQuotation, setShowCopyFromQuotation] = useState(false)
  const [deleteModal, setDeleteModal] = useState<{
    show: boolean
    revisionCount: number
    deleteMode: 'single' | 'all'
  } | null>(null)
  /** Bumped to make the open tab read the settings lists again (refreshIfSettingsChanged) */
  const [settingsNonce, setSettingsNonce] = useState(0)
  const [isLockedByOther, setIsLockedByOther] = useState(false)
  // Approving when the register of quotations cannot be used
  const [numberDialog, setNumberDialog] = useState<{
    error: string
    retry: (own?: string) => Promise<string | null>
  } | null>(null)
  const [lockedByName, setLockedByName] = useState<string | null>(null)
  const hasEdited = useRef(false)
  const { showSuccess, showError, showToast } = useToast()
  // Bumped after each background sanctions screening: the header badge reloads
  const [screeningVersion, setScreeningVersion] = useState(0)
  const [approving, setApproving] = useState(false)
  const approvingRef = useRef(false)
  const [moving, setMoving] = useState(false)
  const movingRef = useRef(false)
  const { theme } = useTheme()
  const { hasPermission, user } = useAuth()
  const isLight = theme === 'light' || theme === 'aurora'
  const currentStep = allWorkflowSteps.find((s) => s.id === q.workflowStepId)
  const stepCanEdit = currentStep ? currentStep.canEdit !== false : true
  const canExport = hasPermission('quotations:export')

  // Someone else has it open: looked at again until they close it, then it opens for editing with
  // what they saved (never with the copy read before)
  useEffect(() => {
    if (!isLockedByOther) return
    let alive = true
    const timer = setInterval(async () => {
      try {
        const got = await window.api.quotationLock(quotation.id)
        if (!alive || !got.success) return
        const now = await window.api.getQuotation(quotation.id)
        if (!alive || !now || hasIpcError(now)) return
        setQ(now)
        setVesselVersion((v) => v + 1)
        setSettingsNonce((n) => n + 1)
        setIsLockedByOther(false)
        setLockedByName(null)
        showSuccess('The quotation is free: you can edit it now')
      } catch {
        /* tried again */
      }
    }, 10_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [isLockedByOther, quotation.id, showSuccess])

  const askToClose = async (): Promise<void> => {
    try {
      const { asked } = await window.api.quotationSendCloseRequest(q.id)
      showSuccess(
        asked
          ? `${asked} was asked to close it. It opens for you as soon as they do.`
          : 'Nobody has it open any more: it opens for you in a moment.'
      )
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The message was not sent')
    }
  }

  // Lock quotation on mount, heartbeat while active, unlock on unmount
  const lastActivity = useRef(0)
  const heartbeatActive = useRef(true)
  useEffect(() => {
    let mounted = true
    lastActivity.current = Date.now()
    ;(async () => {
      try {
        const result = await window.api.quotationLock(quotation.id)
        if (!mounted) return
        if (!result.success) {
          setIsLockedByOther(true)
          setLockedByName(result.lockedByName || 'another user')
        }
      } catch {
        /* lock is best-effort: the server still enforces it on save */
      }
    })()

    // Heartbeat: ping every 2 min while user is active
    const HEARTBEAT_MS = 2 * 60 * 1000
    const IDLE_TIMEOUT_MS = 10 * 60 * 1000
    const heartbeatInterval = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle > IDLE_TIMEOUT_MS) {
        // User idle — stop heartbeating, let lock expire
        heartbeatActive.current = false
        return
      }
      heartbeatActive.current = true
      window.api.quotationHeartbeat(quotation.id).catch(() => {})
    }, HEARTBEAT_MS)

    // Track user activity
    const onActivity = (): void => {
      lastActivity.current = Date.now()
      // If was idle and came back, try to re-lock
      if (!heartbeatActive.current) {
        heartbeatActive.current = true
        window.api
          .quotationLock(quotation.id)
          .then((result) => {
            if (!mounted) return
            if (!result.success) {
              setIsLockedByOther(true)
              setLockedByName(result.lockedByName || 'another user')
            } else {
              setIsLockedByOther(false)
              setLockedByName(null)
            }
          })
          .catch(() => {})
      }
    }
    window.addEventListener('mousemove', onActivity)
    window.addEventListener('keydown', onActivity)

    return () => {
      mounted = false
      clearInterval(heartbeatInterval)
      window.removeEventListener('mousemove', onActivity)
      window.removeEventListener('keydown', onActivity)
      window.api.quotationUnlock(quotation.id).catch(() => {})
    }
  }, [quotation.id])

  const isApproved = q.status === 'approved' || q.status === 'exported' || q.status === 'converted'
  const canEdit = hasPermission('quotations:edit') && !isLockedByOther && stepCanEdit && !isApproved

  /** Locked by a draft export before the 2026-12-25 fix: sent, but still at the first step */
  const neverApproved = q.status === 'exported' && !!currentStep?.isInitial
  const backToDraft = async (): Promise<void> => {
    try {
      ok(await window.api.updateQuotation(q.id, { status: 'draft' }))
      setQ((prev) => ({ ...prev, status: 'draft' }))
      showSuccess('Back to draft: you can edit it again')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Could not set it back to draft')
    }
  }

  // Approved, then opened again: it keeps its number until the next approval
  const reopened =
    q.status === 'draft' && (q.referenceNumber || '').startsWith('Q/')
      ? workflowLog.find((e) => e.fromStepName?.toLowerCase() === 'approved')
      : undefined
  const approvedStep = reachableSteps.find((s) => s.name.toLowerCase() === 'approved')
  const approvedAgain = reopened && approvedStep
  // Approval asked by who cannot approve: the step Under Review, and back to Draft with a note
  const reviewStep = reachableSteps.find((s) => s.name.toLowerCase() === 'under review')
  const underReview = q.status === 'draft' && q.workflowStepName?.toLowerCase() === 'under review'
  const asked = underReview
    ? workflowLog.find((e) => e.toStepName?.toLowerCase() === 'under review')
    : undefined
  const sentBack =
    q.status === 'draft' &&
    !underReview &&
    workflowLog[0]?.fromStepName?.toLowerCase() === 'under review' &&
    workflowLog[0].comment
      ? workflowLog[0]
      : undefined
  const canAsk = q.status === 'draft' && !underReview && !!reviewStep && !approvedStep
  const [showEditApproved, setShowEditApproved] = useState(false)
  const draftStep = reachableSteps.find((s) => s.isInitial)
  /** Edit on an approved quotation: this one again, or a revision when it was sent */
  const editApproved = async (): Promise<void> => {
    const policies = asArray(await window.api.policyGetForQuotation(q.id).catch(() => []))
    // At Sent the client has it: a revision
    if (!draftStep || lockedByStep || policies.length || outcome?.outcome === 'accepted')
      await handleCreateRevision()
    // Never exported since its approval: the client cannot have it
    else if (q.status === 'approved') await reopenApproved()
    else {
      reloadOutcome()
      setShowEditApproved(true)
    }
  }
  const reopenApproved = async (): Promise<void> => {
    if (draftStep) await handleMoveToStep(draftStep.id, undefined, 'Open for editing, same number')
  }

  // The server fills a renewal's EMPTY previous premiums from the vessel's active policy when a
  // vessel is added or the quotation is switched to Renewal (fillRenewalPreviousPremiums): show
  // them, or the export prints a previous premium the Premium tab never showed (user 2026-12-15)
  const quotationId = quotation.id
  const refreshPreviousPremiums = useCallback(async (): Promise<void> => {
    const fresh = await window.api.getQuotation(quotationId).catch(() => null)
    if (!fresh || 'error' in fresh) return
    setQ((p) => ({
      ...p,
      previousPremiumAmount: fresh.previousPremiumAmount,
      previousIvPremiumAmount: fresh.previousIvPremiumAmount
    }))
  }, [quotationId])

  // Reload quotation vessels when vessel list changes
  useEffect(() => {
    if (vesselVersion === 0) return
    window.api
      .getQuotationVessels(quotationId)
      .then((qv) => {
        setQVessels(Array.isArray(qv) ? qv : [])
      })
      .catch(() => {})
    window.api
      .getQuotation(quotationId)
      .then((fresh) => {
        if (!fresh || 'error' in fresh) return
        setQ((p) => ({
          ...p,
          previousPremiumAmount: fresh.previousPremiumAmount,
          previousIvPremiumAmount: fresh.previousIvPremiumAmount
        }))
      })
      .catch(() => {})
  }, [vesselVersion, quotationId])

  // Track recent item view (once per quotation; label from the props at that time)
  const addRecentItem = useEffectEvent((): void => {
    if (isCover) return
    const label = quotation.referenceNumber || 'Quotation'
    const sublabel = quotation.quotationTypeName || undefined
    window.api
      .recentItemsAdd('quotation', quotation.id, label, sublabel)
      .then(() => {
        window.dispatchEvent(new Event('recent-item-added'))
      })
      .catch(() => {})
  })
  useEffect(() => {
    addRecentItem()
  }, [quotationId])

  const loadMasterData = async (): Promise<void> => {
    const [fullQ, , v, gt, sv, qv] = await Promise.all([
      window.api.getQuotation(quotation.id),
      window.api.getPolicyTypes(),
      window.api.getVessels(),
      masterData('piGetSectionTexts'),
      masterData('piGetSanctionsVersions'),
      window.api.getQuotationVessels(quotation.id)
    ])
    if (fullQ && hasIpcError(fullQ)) {
      // Keep the list row we were opened with rather than replacing it with an error object
      showError(ipcMessage(fullQ) || 'Failed to load the full quotation')
    } else if (fullQ) {
      // Set war defaults on first load (non-refundable 25%)
      if (fullQ.quotationTypeCode === 'W' && !fullQ.nonRefundableType && !fullQ.premiumAmount) {
        fullQ.nonRefundableType = 'percentage'
        fullQ.nonRefundablePercent = 25
        ok(
          await window.api.updateQuotation(fullQ.id, {
            nonRefundableType: 'percentage',
            nonRefundablePercent: 25
          })
        )
      }
      setQ(fullQ)
      setSavedCurrency(fullQ.premiumCurrency || 'USD')
      // Load revision history
      const groupId = fullQ.revisionGroupId || fullQ.id
      const revs = await window.api.getQuotationRevisions(groupId)
      setRevisions(Array.isArray(revs) ? revs : [])
      // Load workflow steps
      try {
        const [steps, allSteps] = await Promise.all([
          window.api.workflowGetReachableSteps(fullQ.id),
          window.api.workflowGetSteps()
        ])
        setReachableSteps(Array.isArray(steps) ? steps : [])
        setAllWorkflowSteps(Array.isArray(allSteps) ? allSteps : [])
      } catch {
        setReachableSteps([])
        setAllWorkflowSteps([])
      }
      // Load workflow log
      try {
        const log = await window.api.workflowGetQuotationLog(fullQ.id)
        setWorkflowLog(Array.isArray(log) ? log : [])
      } catch {
        setWorkflowLog([])
      }
      // Load PI alternatives
      if (isPiLike(fullQ.quotationTypeCode)) {
        const piAlts = await window.api.piGetQuotationAlternatives(fullQ.id)
        const safeAlts = Array.isArray(piAlts) ? piAlts : []
        setPiAlternatives(safeAlts)
        if (safeAlts.length >= 2 && !selectedPIAltId)
          setSelectedPIAltId(
            (safeAlts.find((a) => a.id === policyContext?.alternativeId) || safeAlts[0]).id
          )
      }
    }
    // policyTypes removed
    setVessels(Array.isArray(v) ? v : [])
    setQVessels(Array.isArray(qv) ? qv : [])
    if (gt && !hasIpcError(gt) && Object.keys(gt).length > 0)
      setGlobalTexts({ ...DEFAULT_SECTION_TEXTS, ...gt })
    setSanctionsVersions(Array.isArray(sv) ? sv : [])
  }

  // Settings lists cached by the tabs live for this editor session only
  useEffect(() => {
    // Baseline of the settings version: later tab switches compare against it
    void checkSettingsVersion()
    return clearMasterDataCache
  }, [])

  // Someone saved a settings list since the last check: the open tab is remounted (key) so it
  // re-reads its lists, and the editor's own settings lists are reloaded. The quotation itself
  // is not reloaded (that would drop edits in progress)
  const refreshIfSettingsChanged = async (): Promise<void> => {
    if (!(await checkSettingsVersion())) return
    setSettingsNonce((n) => n + 1)
    const [gt, sv] = await Promise.all([
      masterData('piGetSectionTexts'),
      masterData('piGetSanctionsVersions')
    ])
    if (gt && !hasIpcError(gt) && Object.keys(gt).length > 0)
      setGlobalTexts({ ...DEFAULT_SECTION_TEXTS, ...gt })
    if (Array.isArray(sv)) setSanctionsVersions(sv)
  }

  // Initial load, once on mount (loadMasterData sets state only after its first await)
  const loadMasterDataOnMount = useEffectEvent(loadMasterData)
  useEffect(() => {
    void (async () => {
      await loadMasterDataOnMount()
    })()
  }, [])

  const getEffectiveText = (key: keyof PISectionTexts): string => {
    return String(
      q.sectionTextsOverride?.[key] ??
        textsForType({ ...DEFAULT_SECTION_TEXTS, ...globalTexts }, q.quotationTypeCode)[key] ??
        ''
    )
  }

  const isLocked = q.isLocked === true
  // Locked by its workflow step (Sent), not because a later revision replaced it
  const lockedByStep =
    isLocked &&
    q.status !== 'converted' &&
    q.workflowStepName?.toLowerCase() !== 'converted' &&
    !revisions.some((r) => (r.revisionNumber || 0) > (q.revisionNumber || 0))

  const openDeleteModal = async (): Promise<void> => {
    const groupId = q.revisionGroupId || q.id
    let count = 1
    try {
      count = await window.api.getQuotationRevisionCount(groupId)
    } catch {
      /* fallback */
    }
    setDeleteModal({ show: true, revisionCount: count, deleteMode: 'single' })
  }

  const handleDeleteFromEditor = async (): Promise<void> => {
    if (!deleteModal) return
    try {
      if (deleteModal.deleteMode === 'all' && deleteModal.revisionCount > 1) {
        const groupId = q.revisionGroupId || q.id
        const result: unknown = await window.api.deleteQuotationGroup(groupId)
        if (hasIpcError(result)) {
          showError(ipcMessage(result) || 'Failed to delete')
          return
        }
        showSuccess('All revisions moved to recycle bin')
      } else {
        const result: unknown = await window.api.deleteQuotation(q.id)
        if (hasIpcError(result)) {
          showError(ipcMessage(result) || 'Failed to delete')
          return
        }
        showSuccess('Quotation moved to recycle bin')
      }
      setDeleteModal(null)
      onBack()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to delete quotation')
    }
  }

  const handleCreateRevision = async (): Promise<void> => {
    try {
      // A converted quotation: its unsigned policies follow the revision, so the change made
      // there reaches them; signed ones stay (they change by policy revision or endorsement)
      const policies = asArray(await window.api.policyGetForQuotation(q.id))
      const label = (p: (typeof policies)[number]): string =>
        `${p.policyNumber}${p.vesselName ? ` (${p.vesselName})` : ''}`
      const own = policies.filter((p) => !p.signedAt && p.ownCover)
      const unsigned = policies.filter((p) => !p.signedAt && !p.ownCover)
      const signed = policies.filter((p) => p.signedAt)
      if (policies.length > 0) {
        const parts: string[] = []
        if (unsigned.length)
          parts.push(
            `${unsigned.length === 1 ? 'This policy moves' : 'These policies move'} to the revision, so your changes reach ${unsigned.length === 1 ? 'it' : 'them'}: ${unsigned.map(label).join(', ')}.`
          )
        if (signed.length)
          parts.push(
            `Signed, ${signed.length === 1 ? 'stays' : 'stay'} on this quotation (change ${signed.length === 1 ? 'it' : 'them'} with a policy revision or an endorsement): ${signed.map(label).join(', ')}.`
          )
        if (own.length)
          parts.push(
            `${own.length === 1 ? 'Has its' : 'Have their'} own cover (Edit Policy), so the changes you make in the revision do not reach ${own.length === 1 ? 'it' : 'them'}: ${own.map(label).join(', ')}.`
          )
        const go = await confirmDialog(parts.join('\n\n'), {
          title: 'This quotation has policies',
          confirmLabel: 'Create revision',
          isDangerous: false
        })
        if (!go) return
      }
      const newRev = await window.api.createQuotationRevision(q.id, {
        movePolicies: unsigned.length + own.length > 0
      })
      if (hasIpcError(newRev)) {
        showError(ipcMessage(newRev) || 'Failed to create revision')
        return
      }
      showSuccess(
        newRev.movedPolicies
          ? `Revision R${newRev.revisionNumber} created, ${newRev.movedPolicies} polic${newRev.movedPolicies === 1 ? 'y' : 'ies'} moved to it`
          : `Revision R${newRev.revisionNumber} created`
      )
      // Load full quotation data and switch to it
      const fullRev = await window.api.getQuotation(newRev.id)
      if (fullRev && onOpenQuotation) onOpenQuotation(fullRev)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to create revision')
    }
  }

  /** A move that failed. When only the register was the problem, a window offers another way */
  const notMoved = (message: string, retry: (own?: string) => Promise<string | null>): string => {
    if (numberDialog) return message
    if (!message.startsWith(REGISTER_PROBLEM)) showError(message)
    else {
      setShowStepCommentModal(null)
      setShowDraftExportModal(null)
      setNumberDialog({ error: message, retry })
    }
    return message
  }

  const handleMoveToStep = async (
    stepId: string,
    comment?: string,
    done = 'Workflow step updated',
    own?: string
  ): Promise<string | null> => {
    // One move at a time: a double click on Confirm reserved two registry numbers
    if (movingRef.current) return 'Please wait'
    movingRef.current = true
    setMoving(true)
    try {
      const result = await window.api.workflowMoveQuotation(q.id, stepId, comment, own)
      if (hasIpcError(result) || result?.success === false)
        return notMoved(ipcMessage(result) || 'Failed to move', (n) =>
          handleMoveToStep(stepId, comment, done, n)
        )
      showSuccess(result.revisionId ? 'Revision created: change it here' : done)
      setShowStepMenu(false)
      setShowStepCommentModal(null)
      setStepComment('')
      if (result.revisionId && onOpenQuotation) {
        const revision = await window.api.getQuotation(result.revisionId)
        if (revision && !hasIpcError(revision)) onOpenQuotation(revision)
        return null
      }
      // Reload quotation to get updated step
      const fullQ = await window.api.getQuotation(q.id)
      if (fullQ && !hasIpcError(fullQ)) {
        setQ(fullQ)
        // Reload reachable steps
        const steps = await window.api.workflowGetReachableSteps(fullQ.id)
        setReachableSteps(Array.isArray(steps) ? steps : [])
        const log = await window.api.workflowGetQuotationLog(fullQ.id)
        setWorkflowLog(Array.isArray(log) ? log : [])
      }
      return null
    } catch (err) {
      const message = (err instanceof Error && err.message) || 'Failed to move to step'
      showError(message)
      return message
    } finally {
      movingRef.current = false
      setMoving(false)
    }
  }

  /** The move being confirmed, in plain words */
  const stepMove = ((): { title: string; confirm: string; done?: string; noteNeeded: boolean } => {
    const step = reachableSteps.find((s) => s.id === showStepCommentModal)
    if (step && step === approvedStep)
      return {
        title: `Approve ${q.referenceNumber || 'quotation'}`,
        confirm: 'Approve',
        done: 'Quotation approved',
        noteNeeded: false
      }
    if (step && step === reviewStep)
      return {
        title: 'Send for approval',
        confirm: 'Send',
        done: 'Sent for approval',
        noteNeeded: false
      }
    if (step?.isInitial && asked && asked.userId !== user?.id)
      return { title: 'Send back', confirm: 'Send back', done: 'Sent back', noteNeeded: true }
    return { title: `Move to ${step?.name ?? ''}`, confirm: 'Confirm', noteNeeded: false }
  })()

  const handleReloadFromSettings = async (): Promise<void> => {
    try {
      // Tabs re-read the settings lists on their next visit
      clearMasterDataCache()
      // Clear export snapshot
      if (q.exportSnapshot) {
        await window.api.clearExportSnapshot(q.id)
      }
      // Always reload excluded/DDQ countries from master list, filtered by quotation type
      const masterCountries = await window.api.piGetTradingExcludedCountries()
      if (Array.isArray(masterCountries) && masterCountries.length > 0) {
        const typeCode = q.quotationTypeCode || 'P'
        const own = await window.api
          .getSetting(`default_excluded_countries_${typeCode}`)
          .catch(() => null)
        await window.api.setQuotationExcludedCountries(
          q.id,
          defaultTradingCountries(masterCountries, typeCode, own)
        )
      }
      // Reload quotation to pick up fresh settings
      const fullQ = await window.api.getQuotation(q.id)
      if (fullQ && !hasIpcError(fullQ)) {
        setQ({ ...fullQ, exportSnapshot: undefined })
      }
      showSuccess('Reloaded texts and data from settings')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to reload from settings')
    }
  }

  const isDraft = q.status === 'draft'

  const validateBeforeExport = async (quotation: Quotation): Promise<string[]> => {
    const warnings: string[] = []
    const typeCode = quotation.quotationTypeCode

    // Premium — required for all types except cargo rate mode and war excess (auto-calculated from rates)
    if (
      (typeCode !== 'C' || quotation.premiumType !== 'rate') &&
      !(typeCode === 'W' && quotation.warExcessEnabled)
    ) {
      // Check if premium is set on quotation level OR on alternatives/vessels/value options
      let hasPremium = quotation.premiumAmount != null && quotation.premiumAmount !== 0
      if (!hasPremium && isPiLike(typeCode)) {
        // P&I alternatives may have per-alternative premiums
        try {
          const piAlts = await window.api.piGetQuotationAlternatives(quotation.id)
          if (Array.isArray(piAlts) && piAlts.length > 0 && piAlts.some((a) => a.premiumAmount))
            hasPremium = true
        } catch {
          /* best-effort check */
        }
      }
      if (!hasPremium && typeCode === 'H') {
        // Hull alternatives or value options may have premiums
        try {
          const hullAlts = await window.api.hullGetQuotationAlternatives(quotation.id)
          if (Array.isArray(hullAlts) && hullAlts.some((a) => a.premiumAmount)) hasPremium = true
          const valOpts = await window.api.hullGetAgreedValueOptions(quotation.id)
          if (Array.isArray(valOpts) && valOpts.some((o) => o.premiumAmount)) hasPremium = true
        } catch {
          /* best-effort check */
        }
      }
      if (!hasPremium) {
        // Check per-vessel premiums (including war excess section premiums)
        try {
          const qv = await window.api.getQuotationVessels(quotation.id)
          if (
            Array.isArray(qv) &&
            qv.some((v) => v.premiumAmount || v.warSection1Premium || v.warSection2Premium)
          )
            hasPremium = true
        } catch {
          /* best-effort check */
        }
      }
      if (!hasPremium && isPiLike(typeCode)) {
        // Check LOL alternative premiums
        try {
          const lolOpts = await window.api.lolGetOptions(quotation.id)
          if (Array.isArray(lolOpts) && lolOpts.some((o) => o.premiumAmount)) hasPremium = true
        } catch {
          /* best-effort check */
        }
      }
      if (!hasPremium) {
        warnings.push('Premium amount is not set')
      }
    }

    // P&I: Limit of Liability. Set by the main amount, LOL alternatives, the P&I alternatives'
    // own limits, or (fleet) every vessel's own amount: without a main amount only the vessels
    // left with no amount of their own are missing it
    if (
      isPiLike(typeCode) &&
      (quotation.limitOfLiabilityAmount == null || quotation.limitOfLiabilityAmount === 0)
    ) {
      try {
        const [lolOpts, alts, qvs] = await Promise.all([
          window.api.lolGetOptions(quotation.id),
          window.api.piGetQuotationAlternatives(quotation.id),
          window.api.getQuotationVessels(quotation.id)
        ])
        const hasOptions = Array.isArray(lolOpts) && lolOpts.length > 0
        const hasAltLimits = Array.isArray(alts) && alts.some((a) => a.lolAmount)
        const fleet = Array.isArray(qvs) ? qvs : []
        const own = quotation.limitOfLiabilityVesselAmounts || {}
        if (!hasOptions && !hasAltLimits) {
          const without = fleet.filter((v) => !own[v.id])
          if (fleet.length < 2 || without.length === fleet.length)
            warnings.push('Limit of Liability amount is not set')
          else if (without.length > 0)
            warnings.push(
              `Limit of Liability is not set for ${without
                .map((v) => (v.name || v.vesselLabel || '').toUpperCase())
                .join(', ')} (no main amount and no amount of its own)`
            )
        }
      } catch {
        warnings.push('Limit of Liability amount is not set')
      }
    }

    // Hull: Agreed Value + per-alternative premiums
    if (typeCode === 'H') {
      if (quotation.agreedValue == null || quotation.agreedValue === 0) {
        warnings.push('Agreed Insured Value is not set')
      }
      try {
        const hullAlts = await window.api.hullGetQuotationAlternatives(quotation.id)
        const safeAlts = Array.isArray(hullAlts) ? hullAlts : []
        // Vessels with only their own clause wording are priced per vessel, not per clause
        if (safeAlts.length > 1 && !hullClausesPerVesselOnly(safeAlts)) {
          for (const alt of safeAlts) {
            if (alt.premiumAmount == null || alt.premiumAmount === 0) {
              const label = alt.label || `Alternative ${safeAlts.indexOf(alt) + 1}`
              warnings.push(`Premium for ${label} is not set`)
            }
          }
        }
      } catch {
        /* ignore — hull alternatives check is best-effort */
      }
    }

    // War: Sum Insured (skip if war excess — per-vessel values used instead)
    if (
      typeCode === 'W' &&
      !quotation.warExcessEnabled &&
      (quotation.agreedValue == null || quotation.agreedValue === 0)
    ) {
      // Check per-vessel agreed values before warning
      let hasPerVesselValue = false
      try {
        const qv = await window.api.getQuotationVessels(quotation.id)
        if (Array.isArray(qv) && qv.some((v) => v.agreedValue != null && v.agreedValue > 0))
          hasPerVesselValue = true
      } catch {
        /* best-effort check */
      }
      if (!hasPerVesselValue) warnings.push('Sum Insured is not set')
    }

    // Cargo: Insured Value (when not rate mode)
    if (
      typeCode === 'C' &&
      quotation.premiumType !== 'rate' &&
      (quotation.insuredValueAmount == null || quotation.insuredValueAmount === 0)
    ) {
      warnings.push('Insured Value is not set')
    }

    // NCB / UPCC ticked with no wording: the quotation prints the heading alone and the policy
    // leaves the section out (no template starred in Settings, or the text was cleared)
    const noWording = (t?: string | null): boolean =>
      (t || '')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .trim() === ''
    if (quotation.ncbEnabled && noWording(quotation.ncbText))
      warnings.push('NCB is ticked but has no wording (Premium tab)')
    if (quotation.upccEnabled && noWording(quotation.upccText))
      warnings.push('UPCC is ticked but has no wording (Premium tab)')

    warnings.push(...(await quotationMissing(quotation).catch(() => [])))
    warnings.push(...(await sanctionsWarnings(quotation.id)))

    return warnings
  }

  /**
   * Sanctions screening of the quotation's vessels, assureds (typed ones by name) and customer.
   * Runs with the warning dots (on opening and on every section change): parties checked clear
   * in the last 30 days are not searched again, a new party is. The main process records the check of an approval.
   */
  const sanctionsWarnings = async (quotationId: string): Promise<string[]> => {
    try {
      const s = await window.api.screeningCreate({
        trigger: 'quotation',
        contextType: 'quotation',
        contextId: quotationId
      })
      setScreeningVersion((v) => v + 1)
      const fresh = s.parties.filter(
        (p) => !p.reused && (p.status === 'REVIEW' || p.status === 'MATCH')
      )
      if (fresh.length > 0)
        showToast(
          `Sanctions: ${fresh.map((p) => p.name).join(', ')} ${fresh.length === 1 ? 'has' : 'have'} a potential match: click the sanctions badge at the top to review it`,
          'warning'
        )
      const describe = (status: string): string | null =>
        status === 'MATCH'
          ? 'is a sanctions MATCH'
          : status === 'REVIEW'
            ? 'has a potential sanctions match to review'
            : status === 'ERROR'
              ? 'could not be checked (the sanctions lists are not loaded on this PC)'
              : status === 'NOT_SCREENED'
                ? 'has not been screened for sanctions'
                : null
      return s.parties.flatMap((p) => {
        const issue = describe(p.status)
        if (!issue) return []
        // The prefix sends the warning dot to the Vessel or Insured section
        return [
          p.role === 'Vessel'
            ? `Sanctions: vessel ${p.name} ${issue}`
            : `Sanctions: assured ${p.name} (${p.role}) ${issue}`
        ]
      })
    } catch {
      return []
    }
  }

  const noPeriod = !q.periodText?.trim()
  const noOwnSanctions = !q.sanctionsTextOverride?.trim()
  // Warning dots: the export checks, re-run shortly after the section or the key amounts change
  // (not for the cover of a policy: it has no dots, and the policy has its own checks)
  const embedded = !!section
  useEffect(() => {
    if (embedded) return
    let alive = true
    const t = setTimeout(async () => {
      const ws = await validateBeforeExport(q)
      if (!alive) return
      const byTab: Partial<Record<EditorTab, string[]>> = {}
      for (const w of ws) {
        const k = warningTab(w, q.quotationTypeCode)
        if (k) (byTab[k] ||= []).push(w)
      }
      setTabWarnings(byTab)
      // Both War sections are priced per vessel, on their own tab
      if (q.warExcessEnabled) {
        const [list, war] = await Promise.all([
          window.api.getQuotationVessels(q.id),
          masterData('warGetSettings')
        ]).catch(() => [null, null])
        if (alive && Array.isArray(list))
          setWarPremium(
            quotedPremium(q, list, { rate: war?.defaultRate, excessRate: war?.defaultExcessRate })
          )
      }
    }, 500)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // validateBeforeExport reads q; these are the fields it checks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    embedded,
    activeTab,
    q.premiumAmount,
    q.limitOfLiabilityAmount,
    q.limitOfLiabilityVesselAmounts,
    q.agreedValue,
    q.insuredValueAmount,
    q.ivEnabled,
    q.ivValue,
    q.ivPremiumAmount,
    noPeriod,
    q.sanctionsClauseVersion,
    noOwnSanctions,
    q.premiumRate,
    q.warExcessEnabled,
    q.warSection2Only,
    q.warExcessAmount,
    q.warExcessRate
  ])

  // The standard conditions and warranties are chosen when their section opens: its dot goes with
  // that save, not at the next change of section
  const filledOnOpen =
    ['conditions', 'hullConditions', 'warConditions', 'warranties'].includes(activeTab) &&
    !!tabWarnings[activeTab]
  useEffect(() => {
    if (!filledOnOpen) return
    let alive = true
    let t: ReturnType<typeof setTimeout>
    const onSaved = (): void => {
      clearTimeout(t)
      t = setTimeout(async () => {
        const left = await quotationMissing(q).catch(() => null)
        if (!alive || !left) return
        const here = left.filter((w) => warningTab(w, q.quotationTypeCode) === activeTab)
        setTabWarnings((prev) => ({ ...prev, [activeTab]: here.length ? here : undefined }))
      }, 300)
    }
    onSaved()
    window.addEventListener('vc-save-end', onSaved)
    return () => {
      alive = false
      clearTimeout(t)
      window.removeEventListener('vc-save-end', onSaved)
    }
  }, [filledOnOpen, activeTab, q])
  const askedPremium = q.warExcessEnabled ? warPremium : quotedPremium(q, [])

  const doExport = async (
    quotation: Quotation,
    _format: 'pdf' | 'word',
    successMsg: string
  ): Promise<void> => {
    const { exportQuotationToWord } = await import('../services/QuotationExportService')
    await exportQuotationToWord(quotation)
    // Mark as exported if approved. By the status, never by the number: a draft revision keeps
    // the real number (user 2026-12-25: exporting one as a draft approved and locked it)
    if (quotation.status === 'approved') {
      try {
        ok(await window.api.updateQuotation(quotation.id, { status: 'exported' }))
        setQ((prev) => ({ ...prev, status: 'exported' }))
      } catch {
        /* the export itself succeeded; the status update is best-effort */
      }
    }
    showSuccess(successMsg)
  }

  const runExportWithValidation = async (
    quotation: Quotation,
    format: 'pdf' | 'word',
    action: 'direct' | 'approve' | 'draft'
  ): Promise<boolean> => {
    // A draft exported without opening the Subjectivities tab gets its default subjectivities
    // now (worked out from the vessels' missing documents, as the tab does); an approved
    // quotation is never changed here
    if (quotation.status === 'draft') {
      try {
        await fillDefaultSubjectivities(quotation.id, quotation.quotationTypeCode)
      } catch {
        /* the export goes on; the subjectivities can still be added in the tab */
      }
    }
    const warnings = await validateBeforeExport(quotation)
    if (warnings.length > 0) {
      setExportWarnings({ warnings, format, action })
      return false
    }
    return true
  }

  const handleExportWithDraftCheck = async (format: 'pdf' | 'word'): Promise<void> => {
    // A blank amount would print as {amount}: nothing is approved or exported until it is filled
    if (q.quotationTypeCode === 'H') {
      const missing = await hullConditionsMissingAmount(q).catch(() => [])
      if (missing.length > 0) {
        showError(`Enter the amount in Conditions before exporting: ${missing.join(', ')}`)
        return
      }
    }
    const canApprove = hasPermission('quotations:approve')
    if (isDraft && canApprove) {
      // User can approve — show choice: draft or approve & export
      const ok = await runExportWithValidation(q, format, 'approve')
      if (ok) setShowDraftExportModal(format)
      return
    }
    if (isDraft && !canApprove) {
      // User cannot approve — export as draft with notification
      const ok = await runExportWithValidation(q, format, 'draft')
      if (!ok) return
      showSuccess('Exporting as draft — approval required for final version')
      await handleExportAsDraft(format)
      return
    }
    // Not a draft — export directly
    const ok = await runExportWithValidation(q, format, 'direct')
    if (!ok) return
    try {
      await doExport(q, format, `Exported to ${format === 'word' ? 'Word' : format.toUpperCase()}`)
    } catch (err) {
      showError((err instanceof Error && err.message) || `${format.toUpperCase()} export failed`)
    }
  }

  const handleApproveAndExport = async (
    format: 'pdf' | 'word',
    own?: string
  ): Promise<string | null> => {
    // One approval at a time: a double click must not assign two registry numbers
    if (approvingRef.current) return 'Please wait'
    approvingRef.current = true
    setApproving(true)
    try {
      // First move to Approved step
      const steps = await window.api.workflowGetReachableSteps(q.id)
      const approvedStep = (Array.isArray(steps) ? steps : []).find(
        (s) => s.name.toLowerCase() === 'approved'
      )
      if (approvedStep) {
        ok(await window.api.workflowMoveQuotation(q.id, approvedStep.id, undefined, own))
      } else {
        // No Approved step reachable — just assign number directly
        ok(await window.api.workflowAssignQuotationNumber(q.id, own))
      }
      // Reload quotation to get updated reference
      const fullQ = await window.api.getQuotation(q.id)
      if (fullQ && !hasIpcError(fullQ)) {
        setQ(fullQ)
        // Reload reachable steps
        const newSteps = await window.api.workflowGetReachableSteps(fullQ.id)
        setReachableSteps(Array.isArray(newSteps) ? newSteps : [])
        // Export with updated data
        await doExport(
          fullQ,
          format,
          `Approved and exported to ${format === 'word' ? 'Word' : format.toUpperCase()}`
        )
      }
    } catch (err) {
      const message = (err instanceof Error && err.message) || 'Failed to approve and export'
      setShowDraftExportModal(null)
      return notMoved(message, (n) => handleApproveAndExport(format, n))
    } finally {
      approvingRef.current = false
      setApproving(false)
    }
    setShowDraftExportModal(null)
    return null
  }

  const handleExportAsDraft = async (format: 'pdf' | 'word'): Promise<void> => {
    setShowDraftExportModal(null)
    try {
      await doExport(q, format, `${format.toUpperCase()} exported (as draft)`)
    } catch (err) {
      showError((err instanceof Error && err.message) || `${format.toUpperCase()} export failed`)
    }
  }

  const handleExportWarningProceed = async (): Promise<void> => {
    if (!exportWarnings) return
    const { format, action } = exportWarnings
    setExportWarnings(null)
    if (action === 'approve') {
      // User confirmed — show the draft export modal now
      setShowDraftExportModal(format)
    } else if (action === 'draft') {
      await handleExportAsDraft(format)
    } else {
      try {
        await doExport(
          q,
          format,
          `Exported to ${format === 'word' ? 'Word' : format.toUpperCase()}`
        )
      } catch (err) {
        showError((err instanceof Error && err.message) || `${format.toUpperCase()} export failed`)
      }
    }
  }

  // The quotation currency: every currency of the quotation still on the old one follows
  // (limit, values, deductibles, sub-limits, options, alternatives); others stay as set
  const changeCurrency = async (raw: string): Promise<void> => {
    if (isLocked || !canEdit) return
    const next = raw.trim().toUpperCase()
    if (!next || next === savedCurrency) {
      setQ((p) => ({ ...p, premiumCurrency: savedCurrency }))
      return
    }
    try {
      const res = await window.api.updateQuotationCurrency(q.id, savedCurrency, next)
      const fresh = await window.api.getQuotation(q.id)
      if (fresh && !hasIpcError(fresh)) setQ((p) => ({ ...p, ...fresh }))
      else setQ((p) => ({ ...p, premiumCurrency: next }))
      setSavedCurrency(next)
      hasEdited.current = true
      // Vessels, alternatives and the open tab hold their own copies: load them again
      setVesselVersion((v) => v + 1)
      if (isPiLike(q.quotationTypeCode)) {
        const alts = await window.api.piGetQuotationAlternatives(q.id)
        if (Array.isArray(alts)) setPiAlternatives(alts)
      }
      setSettingsNonce((n) => n + 1)
      showSuccess(
        `Currency changed to ${next}` +
          (res.changed
            ? `: ${res.changed} other amount${res.changed === 1 ? '' : 's'} followed`
            : '') +
          (res.kept ? `; ${res.kept} kept ${res.kept === 1 ? 'its' : 'their'} own currency` : '')
      )
    } catch (err) {
      setQ((p) => ({ ...p, premiumCurrency: savedCurrency }))
      showError((err instanceof Error && err.message) || 'Failed to change the currency')
    }
  }

  const updateField = async (field: string, value: unknown): Promise<void> => {
    if (isLocked || !canEdit) return
    try {
      ok(await window.api.updateQuotation(q.id, { [field]: value } as Partial<Quotation>))
      setQ((prev) => ({ ...prev, [field]: value }))
      hasEdited.current = true
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to update')
    }
  }

  // P&I Alternatives management
  const piAltColors = ['#00aac8', '#6464ff', '#ff64c8', '#ffb020', '#44cc88']
  const isPIType = isPiLike(q.quotationTypeCode)
  const piAltTabs: EditorTab[] = ['conditions', 'warranties', 'deductibles', 'exclusions']
  const showPIAltBar =
    isPIType && piAltTabs.includes(activeTab) && (!isCover || piAlternatives.length > 1)

  const handleAddPIAlternatives = async (): Promise<void> => {
    if (isLocked || !canEdit) return
    try {
      const a1 = await window.api.piAddQuotationAlternative(q.id, 'Alternative 1')
      const a2 = await window.api.piAddQuotationAlternative(q.id, 'Alternative 2')
      if (hasIpcError(a1) || hasIpcError(a2)) {
        showError('Failed to create alternatives')
        return
      }
      // Both start with the conditions selected so far; the rest stays on "All alternatives"
      await window.api.piMigrateSharedToAlternative(q.id, a1.id)
      await window.api.piCopyAlternativeClauses(q.id, a1.id, a2.id)
      setPiAlternatives([a1, a2])
      setSelectedPIAltId(a1.id)
      // The open tab reads the rows again: they changed under it
      setSettingsNonce((n) => n + 1)
      showSuccess('Alternatives created, both with the same conditions')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed')
    }
  }

  const handleAddPIAlternative = async (): Promise<void> => {
    if (isLocked) return
    try {
      const label = `Alternative ${piAlternatives.length + 1}`
      const a = await window.api.piAddQuotationAlternative(q.id, label)
      if (hasIpcError(a)) {
        showError(ipcMessage(a) ?? '')
        return
      }
      const from = piAlternatives.find((x) => x.id === selectedPIAltId) || piAlternatives[0]
      if (from) await window.api.piCopyAlternativeClauses(q.id, from.id, a.id)
      setPiAlternatives((prev) => [...prev, a])
      setSettingsNonce((n) => n + 1)
      if (from) showSuccess(`${label} added, with the conditions of ${from.label}`)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed')
    }
  }

  const handleRemoveLastPIAlternative = async (): Promise<void> => {
    if (isLocked || !canEdit || piAlternatives.length < 2) return
    const last = piAlternatives[piAlternatives.length - 1]
    const message =
      piAlternatives.length === 2
        ? `Remove the alternatives? The quotation goes back to a single cover with the conditions, warranties and deductibles of "${piAlternatives[0].label}". What belongs only to "${last.label}" is removed, and so are the premiums of both.`
        : `Remove "${last.label}" and its premium?`
    if (!(await confirmDialog(message, { title: 'Remove alternative', confirmLabel: 'Remove' })))
      return
    try {
      if (piAlternatives.length === 2) {
        // Remove both — exit alternatives mode
        await window.api.piRemoveAlternatives(q.id, piAlternatives[0].id)
        setPiAlternatives([])
        setSelectedPIAltId(null)
        showSuccess('Alternatives removed')
      } else {
        await window.api.piDeleteQuotationAlternative(last.id)
        setPiAlternatives((prev) => prev.slice(0, -1))
        if (selectedPIAltId === last.id) setSelectedPIAltId(piAlternatives[0].id)
        showSuccess('Alternative removed')
      }
      setSettingsNonce((n) => n + 1)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed')
    }
  }

  const _handleRenamePIAlternative = async (id: string, label: string): Promise<void> => {
    try {
      await window.api.piUpdateQuotationAlternative(id, { label })
      setPiAlternatives((prev) => prev.map((a) => (a.id === id ? { ...a, label } : a)))
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed')
    }
  }
  void _handleRenamePIAlternative

  // statusColors used for future status display
  void statusColors

  const handleBack = async (): Promise<void> => {
    // If draft quotation with no edits, created very recently, and has no vessels — delete it (abandoned creation)
    if (isDraft && !hasEdited.current) {
      const createdAt = q.createdAt ? new Date(q.createdAt).getTime() : 0
      const ageSeconds = (Date.now() - createdAt) / 1000
      if (ageSeconds < 60) {
        try {
          const vess = await window.api.getQuotationVessels(q.id)
          if (!Array.isArray(vess) || vess.length === 0) {
            ok(await window.api.deleteQuotation(q.id))
          }
        } catch {
          /* ignore */
        }
      }
    }
    onBack()
  }

  const sections = (
    <div style={{ flex: 1, minWidth: 0 }}>
      {/* P&I Alternatives Bar */}
      {showPIAltBar && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 16px',
            marginBottom: '8px',
            borderRadius: '10px',
            background: isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.04)',
            border: '1px solid var(--glass-border-color)',
            flexWrap: 'wrap'
          }}
        >
          {piAlternatives.length === 0 ? (
            <>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                No alternatives configured
              </span>
              {!isLocked && (
                <button
                  onClick={handleAddPIAlternatives}
                  className="btn-secondary"
                  style={{
                    fontSize: '0.78rem',
                    padding: '5px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <Plus size={13} /> Add Alternatives
                </button>
              )}
            </>
          ) : (
            <>
              {piAlternatives.map((alt, idx) => {
                const color = piAltColors[idx % piAltColors.length]
                const active = selectedPIAltId === alt.id
                return (
                  <button
                    key={alt.id}
                    onClick={() => setSelectedPIAltId(alt.id)}
                    style={{
                      padding: '5px 14px',
                      borderRadius: '6px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      border: active ? `1.5px solid ${color}` : '1px solid var(--input-border)',
                      background: active ? `${color}18` : 'transparent',
                      color: active ? color : 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: color,
                        flexShrink: 0
                      }}
                    />
                    {alt.label || `Alt ${idx + 1}`}
                    {isCover && alt.id === policyContext?.alternativeId && ' (this policy)'}
                  </button>
                )
              })}
              {!isLocked && !isCover && (
                <>
                  <button
                    onClick={handleAddPIAlternative}
                    className="btn-secondary"
                    style={{ padding: '5px 8px', fontSize: '0.78rem' }}
                    title="Add alternative"
                  >
                    <Plus size={14} />
                  </button>
                  <button
                    onClick={handleRemoveLastPIAlternative}
                    className="btn-secondary"
                    style={{ padding: '5px 8px', fontSize: '0.78rem', color: 'var(--danger)' }}
                    title="Remove last alternative"
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab Content */}
      {activeTab !== 'hullConditions' && (
        <div
          key={settingsNonce}
          className="glass-card"
          style={{ padding: '24px', minHeight: '300px', position: 'relative' }}
        >
          {qVessels.length >= 2 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px 12px',
                padding: '8px 14px',
                marginBottom: '2px',
                fontSize: '0.72rem',
                color: 'var(--text-secondary)'
              }}
            >
              {qVessels.map((v) => (
                <span key={v.id}>
                  <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                    {v.vesselLabel}
                  </span>{' '}
                  {(v.name || v.vesselLabel).toUpperCase()}
                </span>
              ))}
            </div>
          )}
          {/* Read-only: controls disabled, clickable rows blocked, text still readable and
              copyable (notes stay usable) */}
          <ReadOnlyContext.Provider value={!canEdit && activeTab !== 'notes'}>
            <fieldset
              disabled={!canEdit && activeTab !== 'notes'}
              data-why="This quotation is read-only: the line at the top says why and how to change it"
              style={READONLY_FIELDSET}
              onClickCapture={!canEdit && activeTab !== 'notes' ? blockReadOnlyClick : undefined}
              onDragStartCapture={
                !canEdit && activeTab !== 'notes' ? blockReadOnlyClick : undefined
              }
            >
              {activeTab === 'insured' && (
                <InsuredTab
                  key={vesselVersion}
                  quotation={q}
                  vessels={vessels}
                  showSuccess={showSuccess}
                  showError={showError}
                  updateField={updateField}
                />
              )}
              {activeTab === 'vessel' && (
                <VesselTab
                  quotation={q}
                  vessels={vessels}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                  onVesselsChanged={() => setVesselVersion((v) => v + 1)}
                  setQ={setQ}
                />
              )}
              {activeTab === 'agreedValue' && (
                <AgreedValueTab
                  quotation={q}
                  updateField={updateField}
                  setQ={setQ}
                  showSuccess={showSuccess}
                  showError={showError}
                />
              )}
              {activeTab === 'liability' && (
                <LiabilityTab
                  quotation={q}
                  updateField={updateField}
                  setQ={setQ}
                  showSuccess={showSuccess}
                  showError={showError}
                  getEffectiveText={getEffectiveText}
                />
              )}
              {activeTab === 'sumInsured' && (
                <SumInsuredTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'warConditions' && (
                <WarConditionsTab quotation={q} showError={showError} />
              )}
              {activeTab === 'conditions' && (
                <ConditionsTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  piAlternatives={piAlternatives}
                  selectedPIAltId={selectedPIAltId}
                />
              )}
              {activeTab === 'period' && (
                <PeriodTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'trading' && (
                <TradingTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  updateField={updateField}
                  setQ={setQ}
                  getEffectiveText={getEffectiveText}
                />
              )}
              {activeTab === 'warTrading' && (
                <WarTradingTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'warranties' && (
                <WarrantiesTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  updateField={updateField}
                  setQ={setQ}
                  getEffectiveText={getEffectiveText}
                  piAlternatives={piAlternatives}
                  selectedPIAltId={selectedPIAltId}
                />
              )}
              {activeTab === 'surveyWarranties' && (
                <SurveyWarrantiesTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  piAlternatives={piAlternatives}
                  qVessels={qVessels}
                />
              )}
              {activeTab === 'deductibles' && (
                <DeductiblesTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                  updateField={updateField}
                  setQ={setQ}
                  getEffectiveText={getEffectiveText}
                  piAlternatives={piAlternatives}
                  selectedPIAltId={selectedPIAltId}
                />
              )}
              {activeTab === 'exclusions' && (
                <ExclusionsTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  piAlternatives={piAlternatives}
                  selectedPIAltId={selectedPIAltId}
                />
              )}
              {activeTab === 'sanctions' && (
                <SanctionsTab
                  quotation={q}
                  updateField={updateField}
                  setQ={setQ}
                  sanctionsVersions={sanctionsVersions}
                />
              )}
              {activeTab === 'subjectivities' && (
                <SubjectivitiesTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                />
              )}
              {activeTab === 'premium' && (
                <PremiumTab
                  quotation={q}
                  updateField={updateField}
                  setQ={setQ}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                  getEffectiveText={getEffectiveText}
                />
              )}
              {activeTab === 'information' && (
                <InformationTab
                  quotation={q}
                  updateField={updateField}
                  setQ={setQ}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                />
              )}
              {activeTab === 'insuredValue' && (
                <InsuredValueTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'voyage' && (
                <VoyageTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'subjectMatter' && (
                <SubjectMatterTab quotation={q} updateField={updateField} setQ={setQ} />
              )}
              {activeTab === 'cargoConditions' && (
                <CargoClausesTab
                  quotation={q}
                  section="conditions"
                  updateField={updateField}
                  showSuccess={showSuccess}
                  showError={showError}
                />
              )}
              {activeTab === 'cargoSpecial' && (
                <CargoClausesTab
                  quotation={q}
                  section="special"
                  showSuccess={showSuccess}
                  showError={showError}
                />
              )}
              {activeTab === 'cargoLaw' && (
                <CargoClausesTab
                  quotation={q}
                  section="law"
                  showSuccess={showSuccess}
                  showError={showError}
                />
              )}
              {activeTab === 'customSections' && (
                <CustomSectionsTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                />
              )}
              {activeTab === 'notes' && (
                <NotesTab
                  quotation={q}
                  showSuccess={showSuccess}
                  showError={showError}
                  isLight={isLight}
                />
              )}
            </fieldset>
          </ReadOnlyContext.Provider>
        </div>
      )}

      {activeTab === 'hullConditions' && (
        <div key={settingsNonce} style={{ position: 'relative' }}>
          <ReadOnlyContext.Provider value={!canEdit}>
            <fieldset
              disabled={!canEdit}
              data-why="This quotation is read-only: the line at the top says why and how to change it"
              style={READONLY_FIELDSET}
              onClickCapture={!canEdit ? blockReadOnlyClick : undefined}
              onDragStartCapture={!canEdit ? blockReadOnlyClick : undefined}
            >
              <HullConditionsTab
                quotation={q}
                updateField={updateField}
                showSuccess={showSuccess}
                showError={showError}
              />
            </fieldset>
          </ReadOnlyContext.Provider>
        </div>
      )}
    </div>
  )
  if (section) return sections

  return (
    <div className="fade-in">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          flexWrap: 'wrap',
          marginBottom: '12px'
        }}
      >
        {policyContext ? (
          <button
            onClick={() =>
              onReturnToPolicy ? onReturnToPolicy(policyContext.policyId) : handleBack()
            }
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <ArrowLeft size={18} /> Return to Policy
          </button>
        ) : (
          <button
            onClick={handleBack}
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <ArrowLeft size={18} /> Back to Quotations
          </button>
        )}
        {q.quotationTypeName && (
          <h2 style={{ fontSize: '1.2rem', color: 'var(--accent-primary)', margin: 0 }}>
            {isCover
              ? `${q.quotationTypeName} cover of the policy`
              : `${q.quotationTypeName} Quotation`}
          </h2>
        )}
      </div>

      {/* Policy editing context banner */}
      {policyContext && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 18px',
            marginBottom: '12px',
            borderRadius: '10px',
            background: 'rgba(var(--accent-primary-rgb), 0.1)',
            border: '1px solid rgba(var(--accent-primary-rgb), 0.3)',
            color: 'var(--accent-primary)',
            fontSize: '0.85rem',
            fontWeight: 600
          }}
        >
          <FileText size={16} />
          {`Editing coverage for Policy ${policyContext.policyNumber || policyContext.policyId}`}
          <button
            onClick={() => (onReturnToPolicy ? onReturnToPolicy(policyContext.policyId) : onBack())}
            className="btn-primary"
            style={{
              marginLeft: 'auto',
              padding: '6px 16px',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            Done, back to the policy <ArrowLeft size={14} style={{ transform: 'rotate(180deg)' }} />
          </button>
        </div>
      )}

      {/* Renewal indicator banner */}
      {q.renewedFromPolicyId && !isCover && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 18px',
            marginBottom: '12px',
            borderRadius: '10px',
            background: 'rgba(0, 200, 100, 0.1)',
            border: '1px solid rgba(0, 200, 100, 0.3)',
            color: isLight ? '#008844' : '#00c864',
            fontSize: '0.85rem',
            fontWeight: 600
          }}
        >
          <RefreshCw size={16} /> Renewal of Policy{' '}
          {q.renewedFromPolicyNumber || q.renewedFromPolicyId}
          {_onNavigateToPolicy && (
            <button
              onClick={() => _onNavigateToPolicy(q.renewedFromPolicyId!)}
              className="btn-secondary"
              style={{
                marginLeft: 'auto',
                padding: '5px 14px',
                fontSize: '0.75rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              View Policy <ExternalLink size={12} />
            </button>
          )}
        </div>
      )}

      {!policyContext && (
        <QuotationOutcomeBar
          info={outcome}
          onEditLost={() => setShowLost(true)}
          onChanged={reloadOutcome}
        />
      )}
      {showLost && (
        <LostQuotationModal
          quotation={{
            id: q.id,
            reference: q.referenceNumber || '',
            lost: !!outcome?.lostAt,
            notes: outcome?.lostNotes || null
          }}
          onClose={() => setShowLost(false)}
          onSaved={() => {
            setShowLost(false)
            reloadOutcome()
          }}
        />
      )}

      {!policyContext && q.quotationTypeCode === 'W' && isApproved && declarations.list && (
        <WarDeclarations
          quotationId={q.id}
          rows={qVessels
            .map((v) => ({
              vessel: { id: v.vesselId || null, name: v.name || v.vesselLabel },
              declaration: v.vesselId
                ? declarationFor(declarations.list!, v.vesselId, q.revisionGroupId || q.id)
                : null
            }))
            .filter((r) =>
              // Its policy says it from there
              q.status === 'converted' ? r.declaration && !r.declaration.approvedOn : true
            )}
          onChanged={() => void declarations.reload()}
          onLinkVessel={() => setLinkingVessels(true)}
        />
      )}
      {linkingVessels && (
        <Modal title="War declaration" onClose={() => setLinkingVessels(false)} width={900}>
          <ConvertVesselGate
            vessels={qVessels.filter((v) => !v.vesselId)}
            onCancel={() => setLinkingVessels(false)}
            onResolved={() => {
              setLinkingVessels(false)
              void window.api
                .getQuotationVessels(q.id)
                .then((v) => Array.isArray(v) && setQVessels(v))
            }}
          />
        </Modal>
      )}

      {/* One read-only banner: the strongest reason wins */}
      {(() => {
        const olderRevision = revisions.some(
          (r) => (r.revisionNumber || 0) > (q.revisionNumber || 0)
        )
        const banner: { tone: string; icon: React.ReactNode; text: string } | null = isLockedByOther
          ? {
              tone: 'var(--warning)',
              icon: <Lock size={16} />,
              text: `This quotation is being edited by ${lockedByName}. You are viewing it read-only.`
            }
          : isLocked || q.status === 'converted'
            ? {
                tone: 'var(--warning)',
                icon: <Lock size={16} />,
                text:
                  q.status === 'converted' || q.workflowStepName?.toLowerCase() === 'converted'
                    ? 'This quotation has been converted to a policy (read-only).'
                    : olderRevision
                      ? 'This is an older revision (read-only). Changes are made on the latest one.'
                      : `This quotation is at the step ${q.workflowStepName || 'Sent'}, so it is read-only.`
              }
            : neverApproved
              ? {
                  tone: 'var(--warning)',
                  icon: <Lock size={16} />,
                  text: 'This quotation was exported as a draft and locked by mistake. It was never approved.'
                }
              : isApproved
                ? {
                    tone: 'var(--success)',
                    icon: <Shield size={16} />,
                    text: 'This quotation is approved and read-only.'
                  }
                : !stepCanEdit
                  ? {
                      tone: 'var(--info)',
                      icon: <Lock size={16} />,
                      text: `Editing is disabled at the "${currentStep?.name}" workflow step.`
                    }
                  : asked
                    ? {
                        tone: 'var(--warning)',
                        icon: <Shield size={16} />,
                        text: `Waiting for approval, asked by ${asked.username} on ${formatDate(asked.createdAt)}${asked.comment ? `: ${asked.comment}` : '.'}`
                      }
                    : sentBack
                      ? {
                          tone: 'var(--warning)',
                          icon: <Pencil size={16} />,
                          text: `Sent back by ${sentBack.username} on ${formatDate(sentBack.createdAt)}: ${sentBack.comment}`
                        }
                      : reopened
                        ? {
                            tone: 'var(--info)',
                            icon: <Pencil size={16} />,
                            text: `Reopened by ${reopened.username} on ${formatDate(reopened.createdAt)}. It keeps its number and has to be approved again.`
                          }
                        : null
        if (!banner) return null
        return (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 16px',
              marginBottom: '12px',
              borderRadius: '8px',
              background: `color-mix(in srgb, ${banner.tone} 12%, transparent)`,
              border: `1px solid color-mix(in srgb, ${banner.tone} 35%, transparent)`,
              color: banner.tone,
              fontSize: '0.85rem',
              fontWeight: 600
            }}
          >
            {banner.icon}
            {banner.text}
            {olderRevision && isLocked && !isLockedByOther && onOpenQuotation && (
              <button
                className="btn-secondary btn-sm"
                onClick={async () => {
                  const latest = revisions.reduce((a, b) =>
                    (b.revisionNumber || 0) > (a.revisionNumber || 0) ? b : a
                  )
                  const full = await window.api.getQuotation(latest.id)
                  if (full && !hasIpcError(full)) onOpenQuotation(full)
                  else showError('The latest revision could not be opened')
                }}
              >
                Open the latest
              </button>
            )}
            {isLockedByOther && (
              <button className="btn-secondary btn-sm" onClick={() => void askToClose()}>
                Ask them to close it
              </button>
            )}
            {lockedByStep && !isApproved && !isLockedByOther && draftStep && (
              <button
                className="btn-secondary btn-sm"
                onClick={() =>
                  void handleMoveToStep(
                    draftStep.id,
                    undefined,
                    'Back to draft: you can edit it again'
                  )
                }
              >
                Back to draft
              </button>
            )}
            {neverApproved && !isLocked && !isLockedByOther && hasPermission('quotations:edit') && (
              <button className="btn-secondary btn-sm" onClick={() => void backToDraft()}>
                Back to draft
              </button>
            )}
            {isApproved &&
              !neverApproved &&
              q.status !== 'converted' &&
              (!isLocked || lockedByStep) &&
              !isLockedByOther &&
              !policyContext &&
              hasPermission('quotations:edit') && (
                <button className="btn-secondary btn-sm" onClick={() => void editApproved()}>
                  <Pencil size={14} /> Edit
                </button>
              )}
            {(approvedAgain || (asked && approvedStep)) && !isLocked && !isLockedByOther && (
              <button
                className="btn-secondary btn-sm"
                onClick={() => approvedStep && setShowStepCommentModal(approvedStep.id)}
              >
                {asked ? 'Approve' : 'Approve again'}
              </button>
            )}
            {asked && draftStep && !isLocked && !isLockedByOther && (
              <button
                className="btn-secondary btn-sm"
                onClick={() =>
                  asked.userId === user?.id
                    ? void handleMoveToStep(
                        draftStep.id,
                        undefined,
                        'No longer waiting for approval'
                      )
                    : setShowStepCommentModal(draftStep.id)
                }
              >
                {asked.userId === user?.id ? 'Take back' : 'Send back'}
              </button>
            )}
          </div>
        )
      })()}

      {/* Header — Row 1: Identity + Badges + Actions */}
      <div
        ref={stickyBar}
        className="glass-card sticky-bar"
        style={{ padding: '10px 16px', marginBottom: '16px', overflow: 'visible' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '6px 12px',
            marginBottom: '8px'
          }}
        >
          {/* Reference number */}
          {!isCover && (
            <input
              type="text"
              value={q.referenceNumber || ''}
              onChange={(e) => setQ((prev) => ({ ...prev, referenceNumber: e.target.value }))}
              onBlur={(e) => updateField('referenceNumber', e.target.value)}
              placeholder="Reference"
              disabled={isLocked || !canEdit || !!reopened}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                width: `${Math.max(150, 36 + (q.referenceNumber || '').length * 10)}px`,
                fontSize: '1rem',
                fontWeight: 700
              }}
            />
          )}
          {!isCover && <RecordNav type="quotation" id={q.id} />}
          {/* Every save of the editor and its tabs: Saving... / Saved / Last change not saved */}
          {canEdit && !isLocked && <SaveStatus />}
          {/* Premium at a glance (quotation level; alternatives / vessels are on the Premium tab) */}
          {askedPremium && !isCover ? (
            <button
              type="button"
              className="badge badge-neutral"
              style={{ border: 'none', cursor: 'pointer' }}
              onClick={() => switchTab('premium')}
              title="Open the Premium section"
            >
              Premium {q.premiumCurrency || ''}{' '}
              {askedPremium.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </button>
          ) : null}
          {/* DRAFT badge */}
          {(q.referenceNumber || '').startsWith('DRAFT-') && q.workflowStepName !== 'Draft' && (
            <Badge tone="neutral">Draft</Badge>
          )}
          {/* Type badge (same chip as the quotation list) */}
          {q.quotationTypeName && (
            <TypeChip code={q.quotationTypeCode} name={q.quotationTypeName} />
          )}
          {/* Quotation name (e.g. the fleet name); empty = the vessel names */}
          {!isCover && (qVessels.length > 0 || q.title) && (
            <input
              type="text"
              className="inline-combo"
              value={q.title || ''}
              onChange={(e) => setQ((prev) => ({ ...prev, title: e.target.value }))}
              onBlur={(e) => updateField('title', e.target.value.trim() || null)}
              placeholder={qVessels.map((v) => v.name || v.vesselLabel).join(' / ')}
              title="Quotation name, e.g. the fleet name. Left empty, the vessel names are shown"
              aria-label="Quotation name"
              disabled={isLocked || !canEdit}
              style={{
                fontSize: '0.9rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                padding: '4px 8px',
                borderRadius: '6px',
                flex: '1 1 160px',
                minWidth: '120px',
                maxWidth: '360px',
                textOverflow: 'ellipsis'
              }}
            />
          )}
          {/* Sanctions status of the vessels, assureds and customer */}
          {!isCover && (
            <ScreeningBadge
              contextType="quotation"
              contextId={q.id}
              refreshKey={screeningVersion}
            />
          )}
          {/* Workflow step badge */}
          {q.workflowStepName && (
            <div style={{ position: 'relative' }}>
              <button
                ref={stepMenuRef}
                onClick={() => {
                  if (reachableSteps.length > 0) {
                    setStepMenuRect(stepMenuRef.current?.getBoundingClientRect() ?? null)
                    setShowStepMenu(!showStepMenu)
                  }
                }}
                style={{
                  padding: '4px 12px',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  background: (q.workflowStepColor || '#6b7280') + '22',
                  color: q.workflowStepColor || '#6b7280',
                  border: `1.5px solid ${q.workflowStepColor || '#6b7280'}`,
                  cursor: reachableSteps.length > 0 ? 'pointer' : 'default',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: q.workflowStepColor || '#6b7280'
                  }}
                />
                {q.workflowStepName}
                {reachableSteps.length > 0 && <ChevronDown size={12} />}
              </button>
              {showStepMenu &&
                createPortal(
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
                      onClick={() => setShowStepMenu(false)}
                    />
                    <div
                      style={{
                        position: 'fixed',
                        top: (stepMenuRect?.bottom || 0) + 4,
                        left: stepMenuRect?.left || 0,
                        zIndex: 9999,
                        backgroundColor: 'var(--bg-primary)',
                        border: `1px solid ${isLight ? '#d0d0d0' : 'rgba(255,255,255,0.1)'}`,
                        borderRadius: '10px',
                        padding: '6px',
                        minWidth: '220px',
                        boxShadow: isLight
                          ? '0 8px 24px rgba(0,0,0,0.15)'
                          : '0 8px 24px rgba(0,0,0,0.3)',
                        colorScheme: isLight ? 'light' : 'dark'
                      }}
                    >
                      <div
                        style={{
                          padding: '6px 10px',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: isLight ? '#777' : '#888',
                          textTransform: 'uppercase',
                          letterSpacing: '0.5px'
                        }}
                      >
                        Move to...
                      </div>
                      {reachableSteps.map((step) => (
                        <button
                          key={step.id}
                          onClick={() => {
                            setShowStepMenu(false)
                            setShowStepCommentModal(step.id)
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            width: '100%',
                            padding: '8px 12px',
                            border: 'none',
                            borderRadius: '6px',
                            backgroundColor: 'transparent',
                            color: isLight ? '#222' : '#e0e0e0',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            textAlign: 'left'
                          }}
                          className="hover-effect"
                        >
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              backgroundColor: step.color,
                              flexShrink: 0
                            }}
                          />
                          {step.name}
                          {step.isLockPoint && (
                            <Lock size={12} style={{ opacity: 0.4, marginLeft: 'auto' }} />
                          )}
                        </button>
                      ))}
                    </div>
                  </>,
                  document.body
                )}
            </div>
          )}
          {/* Workflow log toggle */}
          {workflowLog.length > 0 && (
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setShowWorkflowLog(!showWorkflowLog)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary)',
                  padding: '2px',
                  fontSize: '0.7rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px'
                }}
                title="Workflow history: who moved this quotation between steps, and when"
                className="btn-ghost btn-sm"
              >
                <History size={13} /> History ({workflowLog.length})
              </button>
              {showWorkflowLog && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    zIndex: 200,
                    marginTop: '4px',
                    padding: '10px',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--glass-border-color)',
                    borderRadius: '8px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.4)',
                    minWidth: '280px',
                    maxHeight: '200px',
                    overflowY: 'auto'
                  }}
                >
                  <div
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      marginBottom: '6px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px'
                    }}
                  >
                    Workflow History
                  </div>
                  {workflowLog.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        fontSize: '0.75rem',
                        padding: '4px 0',
                        borderBottom: '1px solid var(--table-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px'
                      }}
                    >
                      <div>
                        <span style={{ fontWeight: 600 }}>{entry.fromStepName || '—'}</span> →{' '}
                        <span style={{ fontWeight: 600 }}>{entry.toStepName}</span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)' }}>
                        {entry.username} · {formatDate(entry.createdAt)}
                        {entry.comment ? ` · "${entry.comment}"` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* Revision badge */}
          {revisions.length > 1 && (
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setShowRevisionHistory(!showRevisionHistory)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  background:
                    (q.revisionNumber || 0) > 0 ? 'rgba(180,100,255,0.15)' : 'rgba(0,200,100,0.15)',
                  color:
                    (q.revisionNumber || 0) > 0
                      ? isLight
                        ? '#7a3db8'
                        : '#b464ff'
                      : isLight
                        ? '#008c46'
                        : '#00c864',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                {(q.revisionNumber || 0) > 0 ? `R${q.revisionNumber}` : 'Original'}
                {isLocked && <Lock size={11} />}
                <ChevronDown size={12} />
              </button>
              {showRevisionHistory && (
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                    onClick={() => setShowRevisionHistory(false)}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: '4px',
                      zIndex: 100,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--glass-border-color)',
                      borderRadius: '10px',
                      padding: '6px',
                      minWidth: '260px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.3)'
                    }}
                  >
                    {revisions.map((rev) => (
                      <button
                        key={rev.id}
                        onClick={async () => {
                          setShowRevisionHistory(false)
                          if (rev.id !== q.id && onOpenQuotation) {
                            const fullRev = await window.api.getQuotation(rev.id)
                            if (fullRev) onOpenQuotation(fullRev)
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '10px 14px',
                          border: 'none',
                          borderRadius: '6px',
                          background:
                            rev.id === q.id
                              ? isLight
                                ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                : 'rgba(var(--accent-primary-rgb), 0.12)'
                              : 'transparent',
                          color: 'var(--text-primary)',
                          cursor: rev.id === q.id ? 'default' : 'pointer',
                          fontSize: '0.85rem',
                          textAlign: 'left'
                        }}
                        className={rev.id !== q.id ? 'hover-effect' : undefined}
                      >
                        <span style={{ fontWeight: 600, minWidth: '70px' }}>
                          {rev.revisionNumber === 0 ? 'Original' : `R${rev.revisionNumber}`}
                        </span>
                        <span
                          style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', flex: 1 }}
                        >
                          {rev.referenceNumber}
                        </span>
                        {rev.isLocked && <Lock size={13} style={{ opacity: 0.4 }} />}
                        {rev.id === q.id && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              color: 'var(--accent-primary)',
                              fontWeight: 700
                            }}
                          >
                            CURRENT
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {!isCover && (
            <>
              {/* New business or renewal: renewals show the previous premiums and get R in the
              registry number. Set by the Renewals page; can be changed until approval */}
              <select
                value={q.isRenewal ? 'renewal' : 'new'}
                onChange={(e) => {
                  const v = e.target.value === 'renewal'
                  setQ((p) => ({ ...p, isRenewal: v }))
                  void updateField('isRenewal', v).then(() => {
                    if (v) void refreshPreviousPremiums()
                  })
                  setSettingsNonce((n) => n + 1)
                }}
                disabled={isLocked || !canEdit || !!reopened}
                title={
                  reopened
                    ? 'Part of the number, which stays'
                    : 'New business or renewal (renewals show the previous premium fields)'
                }
                aria-label="New business or renewal"
                style={{
                  marginLeft: '8px',
                  padding: '4px 6px',
                  borderRadius: '6px',
                  fontSize: '0.8rem'
                }}
              >
                <option value="new">New business</option>
                <option value="renewal">Renewal</option>
              </select>
              {/* Date + Currency inline */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '8px' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Date:</span>
                <DateInput
                  value={q.quotationDate || ''}
                  onChange={(e) => {
                    setQ((prev) => ({ ...prev, quotationDate: e.target.value }))
                    updateField('quotationDate', e.target.value)
                  }}
                  disabled={isLocked || !canEdit}
                  style={{
                    padding: '4px 6px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--input-border)'
                  }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Currency:
                </span>
                <input
                  type="text"
                  value={q.premiumCurrency || 'USD'}
                  onChange={(e) => setQ((p) => ({ ...p, premiumCurrency: e.target.value }))}
                  onBlur={(e) => void changeCurrency(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                  title="The quotation currency: amounts still in the old currency follow it"
                  style={{
                    width: '50px',
                    padding: '4px 6px',
                    borderRadius: '6px',
                    fontSize: '0.8rem',
                    textTransform: 'uppercase'
                  }}
                  disabled={isLocked || !canEdit}
                />
              </div>
            </>
          )}
          {/* Spacer */}
          <div style={{ flex: 1 }} />
          {/* Main actions, visible; the rest stay in the Actions menu */}
          {(() => {
            const canConvert =
              !policyContext &&
              isApproved &&
              q.workflowStepName?.toLowerCase() !== 'converted' &&
              hasPermission('quotations:edit')
            const canCompare =
              hasPermission('quotations:edit') ||
              hasPermission('quotations:approve') ||
              hasPermission('policies:manage')
            return (
              <>
                {!policyContext && canAsk && canEdit && !isLocked && (
                  <button
                    onClick={() => reviewStep && setShowStepCommentModal(reviewStep.id)}
                    className="btn-secondary btn-sm"
                    title="Ask someone who can approve quotations"
                  >
                    <Shield size={15} /> Send for approval
                  </button>
                )}
                {!policyContext && canCompare && (
                  <button
                    onClick={() => setComparing(true)}
                    className="btn-secondary btn-sm"
                    title="What differs from the policy the vessel has now"
                  >
                    <GitCompare size={15} /> Compare with policy
                  </button>
                )}
                {!policyContext && canExport && (
                  <button
                    onClick={() => handleExportWithDraftCheck('word')}
                    className={`${canConvert ? 'btn-secondary' : 'btn-primary'} btn-sm`}
                    title="Export the quotation to Word"
                  >
                    <Download size={15} /> Export
                  </button>
                )}
                {canConvert && (
                  <button
                    onClick={() => {
                      if (onNavigateToPolicySetup) onNavigateToPolicySetup(q.id)
                    }}
                    className="btn-primary btn-sm"
                    title="Create the policy from this approved quotation"
                  >
                    <FileText size={15} /> Convert to Policy
                  </button>
                )}
              </>
            )
          })()}
          {/* Actions dropdown */}
          {!isCover && (
            <div style={{ position: 'relative' }} ref={actionsRef}>
              <button
                onClick={() => {
                  setActionsRect(actionsRef.current?.getBoundingClientRect() ?? null)
                  setShowActionsMenu(!showActionsMenu)
                }}
                className="btn-secondary btn-sm"
              >
                <MoreHorizontal size={16} /> Actions
              </button>
              {showActionsMenu &&
                createPortal(
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
                      onClick={() => setShowActionsMenu(false)}
                    />
                    <div
                      style={{
                        position: 'fixed',
                        top: (actionsRect?.bottom || 0) + 4,
                        right: window.innerWidth - (actionsRect?.right || 0),
                        zIndex: 9999,
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--glass-border-color)',
                        borderRadius: '10px',
                        padding: '6px',
                        minWidth: '200px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.3)'
                      }}
                    >
                      <button
                        onClick={() => {
                          setShowActionsMenu(false)
                          setShowSectionOrder(true)
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '8px 12px',
                          border: 'none',
                          borderRadius: '6px',
                          background: 'transparent',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                          textAlign: 'left'
                        }}
                        className="hover-effect"
                      >
                        <LayoutList size={15} /> Section Order
                      </button>
                      {!isLocked && canEdit && (
                        <button
                          onClick={() => {
                            setShowActionsMenu(false)
                            setShowCopyFromQuotation(true)
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            width: '100%',
                            padding: '8px 12px',
                            border: 'none',
                            borderRadius: '6px',
                            background: 'transparent',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            textAlign: 'left'
                          }}
                          className="hover-effect"
                        >
                          <Copy size={15} /> Copy from Quotation
                        </button>
                      )}
                      {!isLocked && canEdit && (
                        <button
                          onClick={async () => {
                            setShowActionsMenu(false)
                            await handleReloadFromSettings()
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            width: '100%',
                            padding: '8px 12px',
                            border: 'none',
                            borderRadius: '6px',
                            background: 'transparent',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            textAlign: 'left'
                          }}
                          className="hover-effect"
                        >
                          <RefreshCw size={15} /> Reload from Settings
                        </button>
                      )}
                      {!policyContext && !isLocked && hasPermission('quotations:edit') && (
                        <>
                          <div
                            style={{
                              height: '1px',
                              background: 'var(--glass-border-color)',
                              margin: '4px 0'
                            }}
                          />
                          <button
                            onClick={() => {
                              setShowActionsMenu(false)
                              handleCreateRevision()
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              width: '100%',
                              padding: '8px 12px',
                              border: 'none',
                              borderRadius: '6px',
                              background: 'transparent',
                              color: isLight ? '#7a3db8' : '#b464ff',
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                              textAlign: 'left'
                            }}
                            className="hover-effect"
                          >
                            <GitBranch size={15} /> Create Revision
                          </button>
                        </>
                      )}
                      {!policyContext &&
                        hasPermission('quotations:edit') &&
                        outcome &&
                        outcome.outcome !== 'accepted' && (
                          <button
                            onClick={() => {
                              setShowActionsMenu(false)
                              setShowLost(true)
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              width: '100%',
                              padding: '8px 12px',
                              border: 'none',
                              borderRadius: '6px',
                              background: 'transparent',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                              textAlign: 'left'
                            }}
                            className="hover-effect"
                          >
                            <ThumbsDown size={15} />{' '}
                            {outcome.lostAt ? 'Lost: notes or undo' : 'Mark as lost'}
                          </button>
                        )}
                      {!policyContext && hasPermission('quotations:delete') && (
                        <>
                          <div
                            style={{
                              height: '1px',
                              background: 'var(--glass-border-color)',
                              margin: '4px 0'
                            }}
                          />
                          <button
                            onClick={() => {
                              setShowActionsMenu(false)
                              openDeleteModal()
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              width: '100%',
                              padding: '8px 12px',
                              border: 'none',
                              borderRadius: '6px',
                              background: 'transparent',
                              color: 'var(--danger)',
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                              textAlign: 'left'
                            }}
                            className="hover-effect"
                          >
                            <Trash2 size={15} /> Delete Quotation
                          </button>
                        </>
                      )}
                    </div>
                  </>,
                  document.body
                )}
            </div>
          )}
        </div>
      </div>

      {/* Step comment modal. stepMove above says what the move is */}
      {numberDialog && (
        <QuotationNumberDialog
          error={numberDialog.error}
          current={q.referenceNumber?.startsWith('Q/') ? q.referenceNumber : null}
          prefix={`Q/${q.isRenewal ? 'R' : 'N'}/${q.quotationTypeCode || 'P'}/${String(new Date().getFullYear()).slice(-2)}/`}
          onTry={numberDialog.retry}
          onClose={() => setNumberDialog(null)}
        />
      )}
      {comparing && <QuotationVsPolicy quotationId={q.id} onClose={() => setComparing(false)} />}
      {showStepCommentModal && (
        <Modal
          title={stepMove.title}
          icon={<GitBranch size={18} />}
          onClose={() => {
            if (moving) return
            setShowStepCommentModal(null)
            setStepComment('')
          }}
          width={400}
          guard
          footer={
            <>
              <button
                className="btn-secondary"
                disabled={moving}
                onClick={() => {
                  setShowStepCommentModal(null)
                  setStepComment('')
                }}
              >
                Cancel
              </button>
              <button
                className="btn-primary"
                disabled={moving || (stepMove.noteNeeded && !stepComment.trim())}
                title={
                  stepMove.noteNeeded && !stepComment.trim() ? 'Type the comment first' : undefined
                }
                aria-busy={moving}
                onClick={() =>
                  handleMoveToStep(showStepCommentModal, stepComment || undefined, stepMove.done)
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                {moving && <Loader2 size={14} className="spin" />}
                {moving ? 'Working…' : stepMove.confirm}
              </button>
            </>
          }
        >
          {(showStepCommentModal === approvedStep?.id ||
            showStepCommentModal === reviewStep?.id) && (
            <>
              {Object.values(tabWarnings).some((w) => w?.length) && (
                <div style={{ marginBottom: 14, fontSize: '0.85rem', lineHeight: 1.6 }}>
                  <b style={{ color: 'var(--warning)' }}>Check before you go on</b>
                  <ul style={{ margin: '4px 0 0', padding: '0 0 0 20px', listStyle: 'disc' }}>
                    {Object.values(tabWarnings).flatMap((ws) =>
                      (ws || []).map((w) => <li key={w}>{w}</li>)
                    )}
                  </ul>
                </div>
              )}
              <QuotationChanges quotationId={q.id} />
              {q.isRenewal && <PolicyDifferencesNote quotationId={q.id} />}
            </>
          )}
          <Field label={stepMove.noteNeeded ? 'What has to be changed' : 'Comment'}>
            <textarea
              value={stepComment}
              onChange={(e) => setStepComment(e.target.value)}
              placeholder={stepMove.noteNeeded ? undefined : 'Add a comment (optional)...'}
              rows={3}
              style={{ resize: 'vertical' }}
            />
          </Field>
        </Modal>
      )}

      {showEditApproved && draftStep && (
        <EditApprovedQuotation
          reference={q.referenceNumber || ''}
          nextRevision={Math.max(0, ...revisions.map((r) => r.revisionNumber || 0)) + 1}
          sentOn={outcome?.sentOn || null}
          renewal={!!outcome?.renewal}
          onReopen={async () => {
            await reopenApproved()
            setShowEditApproved(false)
          }}
          onRevise={async () => {
            await handleCreateRevision()
            setShowEditApproved(false)
          }}
          onClose={() => setShowEditApproved(false)}
        />
      )}

      {/* Draft export confirmation modal */}
      {showDraftExportModal && (
        <Modal
          title="Quotation Not Approved"
          icon={<AlertTriangle size={18} />}
          onClose={() => !approving && setShowDraftExportModal(null)}
          width={440}
          guard
          footer={
            <>
              <button
                className="btn-secondary"
                disabled={approving}
                onClick={() => setShowDraftExportModal(null)}
              >
                Cancel
              </button>
              <button
                className="btn-secondary"
                disabled={approving}
                onClick={() => handleExportAsDraft(showDraftExportModal)}
              >
                Export as Draft
              </button>
              {hasPermission('quotations:approve') && (
                <button
                  className="btn-primary"
                  disabled={approving}
                  aria-busy={approving}
                  onClick={() => handleApproveAndExport(showDraftExportModal)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  {approving && <Loader2 size={14} className="spin" />}
                  {approving ? 'Approving…' : <>Approve &amp; Export</>}
                </button>
              )}
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: 0,
              lineHeight: 1.5
            }}
          >
            {(q.referenceNumber || '').startsWith('Q/')
              ? 'This quotation is a draft: it has to be approved before it goes to the client. It keeps its number.'
              : 'This quotation still has a draft reference number. Would you like to approve it first to assign an official number?'}
          </p>
          {hasPermission('quotations:approve') && (
            <>
              <QuotationChanges quotationId={q.id} />
              {q.isRenewal && <PolicyDifferencesNote quotationId={q.id} />}
            </>
          )}
        </Modal>
      )}

      {/* Export validation warnings modal */}
      {exportWarnings && (
        <Modal
          title={
            exportWarnings.warnings.some((w) => w.startsWith('Sanctions:'))
              ? 'Check Before Export'
              : 'Missing Required Fields'
          }
          icon={<AlertTriangle size={18} />}
          onClose={() => setExportWarnings(null)}
          width={460}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setExportWarnings(null)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={handleExportWarningProceed}>
                Export Anyway
              </button>
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: '0 0 12px',
              lineHeight: 1.5
            }}
          >
            {exportWarnings.warnings.some((w) => w.startsWith('Sanctions:'))
              ? 'Please check the following before exporting.'
              : 'The following is missing. The export may be incomplete.'}
          </p>
          <ul style={{ margin: 0, padding: '0 0 0 20px', listStyle: 'disc' }}>
            {exportWarnings.warnings.map((w, i) => (
              <li
                key={i}
                style={{ color: 'var(--text-primary)', fontSize: '0.85rem', lineHeight: 1.6 }}
              >
                {w}
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {deleteModal?.show &&
        (deleteModal.revisionCount <= 1 ? (
          <Modal
            title="Delete Quotation?"
            icon={<Trash2 size={18} />}
            onClose={() => setDeleteModal(null)}
            width={480}
            footer={
              <>
                <button onClick={() => setDeleteModal(null)} className="btn-secondary">
                  Cancel
                </button>
                <button onClick={handleDeleteFromEditor} className="btn-danger">
                  Delete
                </button>
              </>
            }
          >
            <p
              style={{
                margin: 0,
                fontSize: '0.88rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5
              }}
            >
              Delete quotation {q.referenceNumber || '(no ref)'}? This cannot be undone.
            </p>
          </Modal>
        ) : (
          <Modal
            title={
              <>
                Delete Quotation {q.referenceNumber || '(no ref)'}
                {(q.revisionNumber || 0) > 0 && (
                  <span
                    style={{
                      marginLeft: '6px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      background: 'rgba(180, 100, 255, 0.15)',
                      color: 'var(--violet)'
                    }}
                  >
                    R{q.revisionNumber}
                  </span>
                )}
              </>
            }
            icon={<Trash2 size={18} />}
            onClose={() => setDeleteModal(null)}
            width={480}
            guard
            footer={
              <>
                <button onClick={() => setDeleteModal(null)} className="btn-secondary">
                  Cancel
                </button>
                <button onClick={handleDeleteFromEditor} className="btn-danger">
                  Delete
                </button>
              </>
            }
          >
            <p
              style={{
                margin: '0 0 16px',
                fontSize: '0.88rem',
                color: 'var(--text-secondary)'
              }}
            >
              This quotation has {deleteModal.revisionCount} revision
              {deleteModal.revisionCount > 1 ? 's' : ''}. Choose how to delete:
            </p>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '12px 14px',
                borderRadius: '8px',
                cursor: 'pointer',
                marginBottom: '8px',
                border:
                  deleteModal.deleteMode === 'single'
                    ? '2px solid var(--accent-primary)'
                    : '1px solid var(--table-border)',
                background:
                  deleteModal.deleteMode === 'single' ? 'var(--row-selected)' : 'transparent'
              }}
              onClick={() =>
                setDeleteModal((prev) => (prev ? { ...prev, deleteMode: 'single' } : prev))
              }
            >
              <input
                type="radio"
                name="editorDeleteMode"
                checked={deleteModal.deleteMode === 'single'}
                onChange={() =>
                  setDeleteModal((prev) => (prev ? { ...prev, deleteMode: 'single' } : prev))
                }
                style={{ marginTop: '2px', accentColor: 'var(--accent-primary)' }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: '2px' }}>
                  Delete this revision only
                  {(q.revisionNumber || 0) > 0 && ` (R${q.revisionNumber})`}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {(q.revisionNumber || 0) === 0
                    ? 'This is the original. The next revision will become the base.'
                    : 'The previous revision will become the latest version.'}
                </div>
              </div>
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '12px 14px',
                borderRadius: '8px',
                cursor: 'pointer',
                border:
                  deleteModal.deleteMode === 'all'
                    ? '2px solid var(--danger)'
                    : '1px solid var(--table-border)',
                background:
                  deleteModal.deleteMode === 'all' ? 'rgba(255,77,77,0.06)' : 'transparent'
              }}
              onClick={() =>
                setDeleteModal((prev) => (prev ? { ...prev, deleteMode: 'all' } : prev))
              }
            >
              <input
                type="radio"
                name="editorDeleteMode"
                checked={deleteModal.deleteMode === 'all'}
                onChange={() =>
                  setDeleteModal((prev) => (prev ? { ...prev, deleteMode: 'all' } : prev))
                }
                style={{ marginTop: '2px', accentColor: 'var(--danger)' }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: '2px' }}>
                  Delete all revisions ({deleteModal.revisionCount})
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  This will permanently remove the entire quotation history.
                </div>
              </div>
            </label>
          </Modal>
        ))}

      {/* Sections: a grouped list on the left (like the policy wizard), content on the right */}
      <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
        <nav
          aria-label="Quotation sections"
          style={{
            width: '196px',
            flexShrink: 0,
            position: 'sticky',
            top: 'calc(var(--sticky-top, 0px) - var(--page-pad) + 12px)',
            maxHeight: 'calc(100vh - var(--sticky-top, 0px) - 24px)',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px'
          }}
        >
          {TAB_GROUPS.map((group) => {
            const items = getTabsForType(q.quotationTypeCode, isCover).filter(
              (t) => tabGroupOf(t.key) === group
            )
            if (items.length === 0) return null
            return (
              <div key={group} style={{ marginBottom: '10px' }}>
                <div
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary)',
                    padding: '4px 10px'
                  }}
                >
                  {group}
                </div>
                {items.map((t) => {
                  const Icon = t.icon
                  const active = activeTab === t.key
                  const warn = tabWarnings[t.key]
                  return (
                    <button
                      key={t.key}
                      aria-current={active ? 'page' : undefined}
                      title={warn ? warn.join('\n') : undefined}
                      onClick={() => {
                        switchTab(t.key)
                        void refreshIfSettingsChanged()
                      }}
                      style={{
                        width: '100%',
                        padding: '7px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '0.82rem',
                        fontWeight: active ? 600 : 400,
                        background: active ? 'var(--accent-tint)' : 'transparent',
                        color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        textAlign: 'left'
                      }}
                      className={active ? undefined : 'hover-effect'}
                    >
                      <Icon size={15} style={{ flexShrink: 0, opacity: active ? 1 : 0.7 }} />
                      <span style={{ flex: 1, minWidth: 0 }}>{t.label}</span>
                      {warn && (
                        <span
                          aria-label={`${warn.length} item${warn.length === 1 ? '' : 's'} to check`}
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: 'var(--warning)',
                            flexShrink: 0
                          }}
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>
        {sections}
      </div>

      {showSectionOrder && (
        <SectionOrderModal
          quotation={q}
          onClose={() => setShowSectionOrder(false)}
          onSave={(order) => {
            setQ((prev) => ({ ...prev, sectionOrder: order }))
            setShowSectionOrder(false)
          }}
          showSuccess={showSuccess}
          showError={showError}
          isLight={isLight}
        />
      )}

      {showCopyFromQuotation && (
        <CopyFromQuotationModal
          quotation={q}
          onClose={() => setShowCopyFromQuotation(false)}
          onCopied={async () => {
            setShowCopyFromQuotation(false)
            await loadMasterData()
            showSuccess('Sections copied successfully')
          }}
          showError={showError}
        />
      )}
    </div>
  )
}

function CopyFromQuotationModal({
  quotation,
  onClose,
  onCopied,
  showError
}: {
  quotation: Quotation
  onClose: () => void
  onCopied: () => void
  showError: (msg: string) => void
}): React.JSX.Element {
  const [allQuotations, setAllQuotations] = useState<QuotationRowWithCount[]>([])
  // While the source field has the focus it searches; otherwise it shows the chosen quotation
  const [searchText, setSearchText] = useState<string | null>(null)
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [selectedSections, setSelectedSections] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)

  const sectionOptions = [
    { key: 'insured', label: 'Insured (assureds + c/o broker)' },
    { key: 'vessels', label: 'Vessels' },
    { key: 'trading', label: 'Trading Warranty' },
    { key: 'warranties', label: 'Warranties' },
    { key: 'subjectivities', label: 'Subjectivities' },
    { key: 'premium', label: 'Premium & Instalments' },
    { key: 'period', label: 'Period' },
    { key: 'sanctions', label: 'Sanctions' }
  ]

  useEffect(() => {
    window.api
      .getQuotations()
      .then((rows) => {
        if (Array.isArray(rows)) {
          setAllQuotations(rows.filter((r) => r.id !== quotation.id))
        }
      })
      .catch(() => {})
  }, [quotation.id])

  const filterQuotations = (rows: QuotationRowWithCount[], text: string): QuotationRowWithCount[] =>
    rows.filter((q) => {
      if (!text) return true
      const s = text.toLowerCase()
      return (
        (q.referenceNumber || '').toLowerCase().includes(s) ||
        (q.vesselNames?.length ? q.vesselNames : [q.vesselName || '']).some((n) =>
          (n || '').toLowerCase().includes(s)
        ) ||
        (q.quotationTypeName || '').toLowerCase().includes(s)
      )
    })

  const selectedQuotation = allQuotations.find((q) => q.id === sourceId)
  const selectedLabel = selectedQuotation
    ? `${selectedQuotation.referenceNumber}${selectedQuotation.vesselName ? ` - ${selectedQuotation.vesselName}` : ''}`
    : ''

  const toggleSection = (key: string): void => {
    setSelectedSections((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleCopy = async (): Promise<void> => {
    if (!sourceId || selectedSections.size === 0) return
    setLoading(true)
    try {
      await window.api.copyQuotationSections(quotation.id, sourceId, Array.from(selectedSections))
      onCopied()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to copy sections')
    } finally {
      setLoading(false)
    }
  }

  const typeColor = (
    code?: string
  ): '#00aac8' | '#6464ff' | '#ff64c8' | '#ffb020' | '#44cc88' | '#ff8c00' | '#888' => {
    switch (code) {
      case 'P':
        return '#00aac8'
      case 'H':
        return '#6464ff'
      case 'W':
        return '#ff64c8'
      case 'F':
        return '#ffb020'
      case 'L':
        return '#44cc88'
      case 'C':
        return '#ff8c00'
      default:
        return '#888'
    }
  }

  return (
    <Modal
      title="Copy from Quotation"
      icon={<Copy size={18} />}
      onClose={onClose}
      width={520}
      guard
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            onClick={handleCopy}
            disabled={!sourceId || selectedSections.size === 0 || loading}
            title={
              !sourceId
                ? 'Choose the quotation to copy from first'
                : selectedSections.size === 0
                  ? 'Tick at least one section first'
                  : undefined
            }
          >
            <Copy size={14} />
            {loading
              ? 'Copying...'
              : `Copy ${selectedSections.size} Section${selectedSections.size !== 1 ? 's' : ''}`}
          </button>
        </>
      }
    >
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        {/* Source quotation selector */}
        <Field label="Source quotation">
          <Combobox
            aria-label="Source quotation"
            value={searchText ?? selectedLabel}
            onInputChange={setSearchText}
            onFocus={() => setSearchText('')}
            onBlur={() => setSearchText(null)}
            options={allQuotations}
            filter={filterQuotations}
            getKey={(fq) => fq.id}
            getLabel={(fq) => fq.referenceNumber}
            renderOption={(fq) => (
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontWeight: fq.id === sourceId ? 600 : undefined
                }}
              >
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    background: typeColor(fq.quotationTypeCode) + '22',
                    color: typeColor(fq.quotationTypeCode),
                    flexShrink: 0
                  }}
                >
                  {fq.quotationTypeCode}
                </span>
                <span style={{ fontWeight: 500 }}>{fq.referenceNumber}</span>
                {fq.vesselName && (
                  <span
                    style={{
                      color: 'var(--text-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    - {fq.vesselName}
                    {(fq.vesselCount || 0) > 1 ? ` +${(fq.vesselCount ?? 0) - 1}` : ''}
                  </span>
                )}
              </span>
            )}
            onSelect={(fq) => {
              setSourceId(fq.id)
              setSearchText(null)
            }}
            placeholder={selectedLabel || 'Search quotations...'}
            emptyText="No quotations found"
          />
        </Field>

        {/* Section checkboxes */}
        <Field label="Sections to copy">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            {sectionOptions.map((opt) => (
              <label
                key={opt.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: `1px solid ${selectedSections.has(opt.key) ? 'var(--accent)' : 'var(--input-border)'}`,
                  background: selectedSections.has(opt.key)
                    ? 'rgba(var(--accent-primary-rgb), 0.06)'
                    : 'transparent',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  transition: 'all 0.15s'
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedSections.has(opt.key)}
                  onChange={() => toggleSection(opt.key)}
                  style={{ accentColor: 'var(--accent)' }}
                />
                {opt.label}
              </label>
            ))}
          </div>
        </Field>
      </div>

      {/* Warning */}
      {selectedSections.size > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '8px',
            background: 'rgba(255,180,0,0.08)',
            border: '1px solid rgba(255,180,0,0.2)',
            marginTop: '16px',
            fontSize: '0.8rem',
            color: 'var(--warning)'
          }}
        >
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          This will replace existing data in the selected sections.
        </div>
      )}
    </Modal>
  )
}
