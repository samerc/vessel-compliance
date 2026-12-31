import { imoWarning, normalizeImo, particularsProblem } from '../../../shared/vesselNumbers'
import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import {
  CreditCard,
  ArrowLeft,
  Eye,
  CheckCircle,
  AlertCircle,
  Upload,
  Trash2,
  Calendar,
  FileSpreadsheet,
  FileText,
  ToggleLeft,
  ToggleRight,
  Trash,
  Copy,
  ChevronDown,
  ClipboardCheck,
  FileCheck,
  ClipboardList,
  Download,
  Plus,
  X,
  Shield,
  RefreshCcw,
  ExternalLink,
  Users,
  MessageSquare,
  Search,
  Clock,
  ArrowRight,
  Hash,
  FolderSearch,
  FolderOpen,
  Mail,
  GitCommit,
  Edit3,
  Loader2,
  Receipt,
  History,
  ScanLine,
  MoreHorizontal,
  ArrowRightLeft,
  RotateCcw
} from 'lucide-react'
import {
  SIGNED_SCAN_SETTINGS_KEY,
  hasRealPolicyNumber,
  parseSignedScanSettings
} from '../../../shared/signedScan'
import type { SignedScanSaved, SignedScanSettings } from '../../../shared/signedScan'
import { useTheme } from '../contexts/ThemeContext'
import { OfacService } from '../services/OfacService'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import {
  Vessel,
  DocumentType,
  VesselDocument,
  DocumentHistoryEntry,
  VesselNameHistory,
  FlagState,
  VesselCustomDocType,
  PolicyType,
  VesselPolicy,
  VesselDynamicPolicy,
  VesselPolicyValue,
  VesselPolicyAssured,
  VesselNameChange,
  PolicyTypeCharacteristic,
  PolicyTypeCondition,
  Entity,
  ClassificationSociety,
  QuotationType,
  VesselType,
  VesselNote,
  DocumentTemplate
} from '../../../shared/types'
import { getFlagClass, countryNameToIso3 } from '../utils/countryCodeMap'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { resolveEffectivePolicyExpiry } from '../utils/policyUtils'
import { effectiveDocExpiry, getDocStatus, type DocStatus } from '../utils/docStatus'
import 'flag-icons/css/flag-icons.min.css'

import DocumentFiling, { DOCUMENTS_FILED_EVENT } from './DocumentFiling'
import DocumentDatesModal, { type DocumentDatesRequest } from './DocumentDatesModal'
import DocumentHistoryModal from './DocumentHistoryModal'
import AssuredManager from './AssuredManager'
import { askVesselFolder } from '../utils/vesselFolder'
import { PolicyAssuredList, PolicyAssuredsEditor } from './PolicyAssureds'
import PolicyEndorsements from './PolicyEndorsements'
import EndorsedFigures from './EndorsedFigures'
import BlueCardsReissue from './BlueCardsReissue'
import { localTodayISO } from '../../../shared/renewal'
import RecordBlueCards from './RecordBlueCards'
import WarDeclarations from './WarDeclarations'
import WarDeclarationWindow from './WarDeclarationWindow'
import { useWordCheckStates } from '../utils/useWordCheckStates'
import WordCheckLine from './WordCheckLine'
import { useWarDeclarations } from '../utils/useWarDeclarations'
import { recordDate } from '../utils/scanPolicyForm'
import { declarationOfPeriod, type WarDeclaration } from '../../../shared/warDeclaration'
import IssueEndorsement, { type EndorsementStart } from './IssueEndorsement'
import { RenameVesselModal, FormerNamesModal } from './VesselNameDialogs'
import VesselSoldModal from './VesselSoldModal'
import CancelVesselPolicy from './CancelVesselPolicy'
import ReinsurerNotices from './ReinsurerNotices'
import WaitingPolicies from './WaitingPolicies'
import PutBack from './PutBack'
import DeletedPolicies from './DeletedPolicies'
import { NOT_ACTIVE_YET, recordStart, shownPolicyStatus } from '../../../shared/policyStatus'
import { openCancellation, type DeletedPolicy } from '../../../shared/policyUndo'
import { creditInNotes, timeInNotes } from '../utils/cancellationChoice'
import { confirmDoubleCover } from '../utils/doubleCover'
import { beforeCancelled, invertedAssuredDates, vesselNameAt } from '../utils/policyAssureds'
import { useVesselTabStatus } from '../utils/useVesselTabStatus'
import VesselSummary from './VesselSummary'
import VesselSidePanel from './VesselSidePanel'
import ReactivateVesselsModal from './ReactivateVesselsModal'
import {
  TypeChip,
  SanctionsBadge,
  Modal,
  Field,
  EmptyState,
  Combobox,
  MultiSelect,
  DateInput,
  TableWrap,
  CopyButton,
  RecordNav,
  InlineEdit,
  type InlineValue
} from './ui'
import { addRegistryVessel } from '../utils/addRegistryVessel'
import ConditionSurveyManager from './ConditionSurveyManager'
import WarrantyManager from './WarrantyManager'
import ConfirmationModal from './ConfirmationModal'
import RemapFilePathsModal from './RemapFilePathsModal'
import VesselFoldersModal from './VesselFoldersModal'
import VesselQuotationsView from './VesselQuotationsView'
import ReceiptManager from './ReceiptManager'
import { ok, asArray } from '../utils/ipc'
import { askFor } from '../utils/askFor'
import { useUnsavedGuard, leaveThen } from '../utils/useUnsavedGuard'
import { confirmDialog } from './DialogHost'
import { POLICY_NUMBER_CODE_KEY, policyNumberCode } from '../../../shared/policyNumber'
import { addMonthsISO, parseRecordRate, shortPeriodDays } from '../../../shared/premium'
import { AnnualPremiumField, BeforeDiscountField } from './AnnualPremiumField'
import AcceptQuotation, { type AcceptedQuotation } from './AcceptQuotation'
import { displayDates } from '../../../shared/displayDates'
import { useMediaQuery } from '../utils/useMediaQuery'

/** Vessel update where null clears the column (updateVessel accepts it at runtime) */
type NullableVesselUpdate = { [K in keyof Vessel]?: Vessel[K] | null }

interface VesselDetailProps {
  vessel: Vessel
  onBack: () => void
  backLabel?: string
  initialSection?:
    'documents' | 'assureds' | 'surveys' | 'policies' | 'payments' | 'timeline' | 'quotations'
  /** Survey to open first on the Surveys tab */
  initialSurveyId?: string | null
  /** With initialSection 'policies': the policy to show */
  initialPolicyId?: string | null
  onNavigateToQuotation?: (quotationId: string) => void
}

export default function VesselDetail({
  vessel: vesselProp,
  onBack,
  backLabel = 'Back to Vessels',
  initialSection,
  initialSurveyId,
  initialPolicyId,
  onNavigateToQuotation
}: VesselDetailProps): React.JSX.Element {
  // Local copy: saves update it instead of mutating the parent's vessel object
  const [vessel, setVessel] = useState<Vessel>(vesselProp)
  const [prevVesselProp, setPrevVesselProp] = useState<Vessel>(vesselProp)
  if (vesselProp !== prevVesselProp) {
    setPrevVesselProp(vesselProp)
    setVessel(vesselProp)
  }
  const [docTypes, setDocTypes] = useState<DocumentType[]>([])
  const [vesselDocs, setVesselDocs] = useState<VesselDocument[]>([])
  // Earlier files per document type
  const [docHistory, setDocHistory] = useState<DocumentHistoryEntry[]>([])
  const [docHistoryFor, setDocHistoryFor] = useState<{ id: string; name: string } | null>(null)
  useEffect(() => {
    let live = true
    window.api
      .docHistoryList('vessel', [vessel.id])
      .then((rows) => {
        if (live) setDocHistory(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [vessel.id, vesselDocs])
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [fileStatus, setFileStatus] = useState<Record<string, boolean>>({})
  const vesselActive = vessel.isActive
  const [activating, setActivating] = useState(false)
  const [showFolders, setShowFolders] = useState(false)
  const [showRemapModal, setShowRemapModal] = useState(false)
  const [remapEntityIds, setRemapEntityIds] = useState<string[]>([])

  // Confirmation modal state
  const [confirmation, setConfirmation] = useState<{
    show: boolean
    title: string
    message: string
    onConfirm: () => void
    isDangerous?: boolean
  }>({ show: false, title: '', message: '', onConfirm: () => {} })
  const { theme } = useTheme()
  const { user, hasPermission } = useAuth()
  const { showSuccess, showError, showToast } = useToast()
  const isLight = theme === 'light' || theme === 'aurora'

  /** The endorsement window, opened with what was just changed on the vessel */
  const [endorse, setEndorse] = useState<EndorsementStart | null>(null)

  // Track recent item view
  useEffect(() => {
    window.api
      .recentItemsAdd(
        'vessel',
        vesselProp.id,
        vesselProp.name,
        vesselProp.imoNumber ? 'IMO: ' + vesselProp.imoNumber : undefined
      )
      .then(() => {
        window.dispatchEvent(new Event('recent-item-added'))
      })
      .catch(() => {})
  }, [vesselProp.id, vesselProp.name, vesselProp.imoNumber])

  const handleExportAllPolicies = async (): Promise<void> => {
    try {
      const policies = await window.api.getVesselDynamicPolicies(vessel.id)
      if (!Array.isArray(policies) || policies.length === 0) {
        showError('No policies found for this vessel')
        return
      }
      const allChars = await window.api.getPolicyTypeCharacteristics()
      const rows: Record<string, string>[] = []
      for (const p of policies) {
        const chars = Array.isArray(allChars)
          ? allChars.filter((c) => c.policyTypeId === p.policyTypeId)
          : []
        const inceptionChar = chars.find(
          (c) => /inception|start/i.test(c.name) && c.fieldType === 'date'
        )
        const expiryChar = chars.find((c) => /expiry|end/i.test(c.name) && c.fieldType === 'date')
        const premiumChar = chars.find(
          (c) =>
            /premium|amount/i.test(c.name) && (c.fieldType === 'amount' || c.fieldType === 'text')
        )
        const deductibleChar = chars.find((c) => /deductible|excess/i.test(c.name))
        const vals = Array.isArray(p.values) ? p.values : []
        const getVal = (charId?: string): string => {
          if (!charId) return ''
          const v = vals.find((v) => v.characteristicId === charId)
          if (!v) return ''
          return (
            v.valueDate || (v.valueAmount != null ? String(v.valueAmount) : '') || v.valueText || ''
          )
        }
        rows.push({
          'Policy Type': p.policyTypeName || '',
          'Policy Number': p.policyNumber || '',
          Status: p.status,
          Inception: getVal(inceptionChar?.id),
          Expiry: getVal(expiryChar?.id),
          Premium: getVal(premiumChar?.id),
          'Annual Premium': p.annualPremium ? String(p.annualPremium) : '',
          'Premium Before Discount': p.premiumBeforeDiscount ? String(p.premiumBeforeDiscount) : '',
          Currency: p.currency || '',
          'Customer/Broker': p.customerName || p.brokerName || '',
          Deductible: getVal(deductibleChar?.id),
          Condition: p.conditionName || '',
          Notes: p.notes || ''
        })
      }
      const XLSX = (await import('xlsx-js-style')).default
      const wb = XLSX.utils.book_new()
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = Object.keys(rows[0]).map(() => ({ wch: 18 }))
      XLSX.utils.book_append_sheet(wb, ws, 'Policies')
      XLSX.writeFile(wb, `${vessel.name.replace(/[^a-zA-Z0-9]/g, '_')}_Policies.xlsx`)
      showSuccess('Policies exported to Excel')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to export policies')
    }
  }

  const handleDragOver = (e: React.DragEvent, id: string): void => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy'
    }
    if (dragOverId !== id) {
      setDragOverId(id)
    }
  }

  const handleDragEnter = (e: React.DragEvent, id: string): void => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy'
    }
    setDragOverId(id)
  }

  const handleDragLeave = (e: React.DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverId(null)
  }

  const handleDrop = async (e: React.DragEvent, docTypeId: string): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverId(null)

    const file = e.dataTransfer.files[0]
    if (!file) return
    try {
      // An Outlook attachment has no file on disk: it is saved to a temp folder first
      const filePath =
        window.api.getFilePath(file) ||
        (await window.api.docFilingStage(file.name, new Uint8Array(await file.arrayBuffer())))
      await linkUpload(docTypeId, filePath)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The document was not linked')
    }
  }

  const handleClickUpload = async (docTypeId: string): Promise<void> => {
    try {
      const filePath = await window.api.dialogOpenFileAny()
      if (filePath) await linkUpload(docTypeId, filePath)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The document was not linked')
    }
  }

  // One file: moved to the vessel's documents folder, renamed and linked, as when filing several
  const linkUpload = async (docTypeId: string, filePath: string): Promise<void> => {
    const validation = await window.api.fileTypesValidateFile(filePath)
    if (!validation.valid) {
      showError(`File rejected: ${validation.reason}`)
      return
    }
    const folder = await askVesselFolder(vessel)
    if (!folder) return
    const [result] = await window.api.docFilingFile(vessel.id, folder, [
      { path: filePath, documentTypeId: docTypeId, expiryDate: null }
    ])
    if (!result?.ok) {
      showError(result?.error || 'The document was not linked')
      return
    }
    if (result.renameError) showToast(result.renameError, 'warning')
    await loadDocuments()
    askDocDates(docTypeId, result.filePath)
  }

  const handleToggleRequired = async (docTypeId: string): Promise<void> => {
    const existing = vesselDocs.find((d) => d.documentTypeId === docTypeId)
    const docType = docTypes.find((t) => t.id === docTypeId)

    if (existing) {
      const updated = { ...existing, required: !existing.required }
      await window.api.upsertVesselDocument(updated)
    } else {
      const newDoc: VesselDocument = {
        vesselId: vessel.id,
        documentTypeId: docTypeId,
        filePath: '',
        sent: false,
        required: docType ? !docType.required : true,
        uploadedDate: new Date().toISOString(),
        uploadedBy: user?.username || 'System'
      }
      await window.api.upsertVesselDocument(newDoc)
    }
    loadDocuments()
  }

  const handleUpdateExpiry = async (
    docTypeId: string,
    expiryDate: string,
    doc?: VesselDocument
  ): Promise<void> => {
    await saveDocExpiry(vessel.id, docTypeId, expiryDate, doc)
    loadDocuments()
  }

  const handleDeleteDoc = async (doc: VesselDocument): Promise<void> => {
    setConfirmation({
      show: true,
      title: 'Unlink File?',
      message:
        'Are you sure you want to unlink this file? The document record will remain but the file path will be cleared.',
      onConfirm: async () => {
        const updated = { ...doc, filePath: '' }
        await window.api.upsertVesselDocument(updated)
        loadDocuments()
        setConfirmation((prev) => ({ ...prev, show: false }))
      }
    })
  }

  const handleDeleteDocById = async (doc: VesselDocument): Promise<void> => {
    setConfirmation({
      show: true,
      title: 'Remove Document?',
      message: 'Are you sure you want to remove this document entry?',
      isDangerous: true,
      onConfirm: async () => {
        await window.api.deleteVesselDocumentById(doc.id!)
        loadDocuments()
        setConfirmation((prev) => ({ ...prev, show: false }))
      }
    })
  }

  const openFile = async (path: string): Promise<void> => {
    if (!path) return
    console.log('[OpenFile]', path)
    // fsOpen may resolve to an error object or a shell error string despite its void typing
    const res: unknown = await window.api.fsOpen(path)
    if (res && typeof res === 'object' && 'error' in res && res.error) {
      showError(
        ('message' in res && typeof res.message === 'string' && res.message) ||
          `Cannot open: ${path}`
      )
    } else if (typeof res === 'string' && res) {
      showError(`Failed to open: ${res}`)
    }
  }

  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState(vessel.name)
  const [editImo, setEditImo] = useState(vessel.imoNumber)
  const [editRegistry, setEditRegistry] = useState(vessel.registryNumber || '')
  const [editingExpiry, setEditingExpiry] = useState<Record<string, string>>({})
  const [editingReceived, setEditingReceived] = useState<Record<string, string>>({})
  // Asked after a file is linked or replaced (table view): its received and expiry dates
  const [docDatesRequest, setDocDatesRequest] = useState<DocumentDatesRequest | null>(null)
  const askDocDates = (docTypeId: string, filePath?: string): void => {
    const type = docTypes.find((t) => t.id === docTypeId)
    const piEndDate = resolveEffectivePolicyExpiry(dynamicPolicies || []) || undefined
    // Annual documents expire with the policy: no date to ask (received = today already)
    if (type?.annualRenewal && piEndDate) {
      showSuccess(`${type.name} linked - expires with the policy on ${formatDate(piEndDate)}`)
      return
    }
    setDocDatesRequest({
      vesselId: vessel.id,
      documentTypeId: docTypeId,
      documentName:
        type?.name || customDocTypes.find((c) => c.id === docTypeId)?.name || 'The document',
      annualRenewal: !!type?.annualRenewal,
      piEndDate,
      filePath
    })
  }
  // Inline date edits of the table view: confirmed with a toast, failures reported
  const saveDocExpiry = async (
    vesselId: string,
    docTypeId: string,
    val: string | null,
    doc?: VesselDocument
  ): Promise<void> => {
    // Leaving the field without a change saves nothing
    if ((doc?.expiryDate?.split('T')[0] || null) === val) return
    try {
      await window.api.updateVesselDocumentExpiry(vesselId, docTypeId, val, doc?.id)
      showSuccess(val ? `Expiry date saved (${formatDate(val)})` : 'Expiry date cleared')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the expiry date')
    }
  }
  const saveDocReceived = async (
    vesselId: string,
    docTypeId: string,
    val: string,
    doc?: VesselDocument
  ): Promise<void> => {
    if (doc?.receivedDate?.split('T')[0] === val) return
    try {
      await window.api.updateVesselDocumentReceivedDate(vesselId, docTypeId, val, doc?.id)
      showSuccess(`Received date saved (${formatDate(val)})`)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the received date')
    }
  }
  const [detailView, setDetailView] = useState<
    'documents' | 'assureds' | 'surveys' | 'policies' | 'payments' | 'timeline' | 'quotations'
  >(
    (initialSection as string | undefined) === 'history'
      ? 'timeline'
      : initialSection || 'documents'
  )
  // A new initialSection from outside switches the tab (store-previous-prop pattern)
  const [prevInitialSection, setPrevInitialSection] = useState(initialSection)
  if (initialSection !== prevInitialSection) {
    setPrevInitialSection(initialSection)
    if (initialSection) setDetailView(initialSection)
  }
  const [dynamicPolicies, setDynamicPolicies] = useState<VesselDynamicPolicy[]>([])
  /** The vessel whose documents and policies are read: the summary waits for them */
  const [summaryFor, setSummaryFor] = useState<string | null>(null)
  // auditLog removed — merged into Activity (timeline) tab
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [showActionsMenu, setShowActionsMenu] = useState(false)
  // "New quotation" for this vessel: the type menu and its types (loaded when first opened)
  const [showNewQuoteMenu, setShowNewQuoteMenu] = useState(false)
  // Notes & activity panel beside the tabs; hidden/shown choice remembered on this computer
  // An assured's slide-in panel is open: the notes side panel steps aside to give it room
  const [assuredPanelOpen, setAssuredPanelOpen] = useState(false)
  // No room for it on a small window: the notes open from the Notes button instead
  const notesBeside = useMediaQuery('(min-width: 1440px)')
  const [notesPanelOn, setShowSidePanel] = useState(() => {
    try {
      return localStorage.getItem('vessel_side_panel') !== '0'
    } catch {
      return true
    }
  })
  const copyVesselDetails = (): void => {
    const vt = vessel.vesselTypeId
      ? vesselTypes.find((t) => t.id === vessel.vesselTypeId)
      : vesselTypes.find((t) => t.name === vessel.vesselType)
    const typeName = vt?.name || vessel.vesselType || ''
    const currentFlag = flagStates.find((f) => f.id === selectedFlagStateId)
    const flagName = currentFlag?.name || ''
    const built = vessel.rebuiltYear
      ? `${vessel.builtYear} / Rebuilt ${vessel.rebuiltYear}`
      : vessel.builtYear || ''
    const gt = vessel.grossTonnage ? vessel.grossTonnage.toLocaleString('en-US') : ''
    const text = `M/V ${vessel.name}, Type ${typeName}, Flag ${flagName}, Built ${built}, GT ${gt}, IMO ${vessel.imoNumber || ''}`
    navigator.clipboard.writeText(text)
    showSuccess('Vessel details copied')
  }
  const showSidePanel = notesPanelOn && notesBeside
  const toggleSidePanel = (): void => {
    setShowSidePanel((v) => {
      try {
        localStorage.setItem('vessel_side_panel', v ? '0' : '1')
      } catch {
        // per-viewer convenience only
      }
      return !v
    })
  }
  const [quoteTypes, setQuoteTypes] = useState<QuotationType[]>([])
  const [creatingQuote, setCreatingQuote] = useState(false)
  const [showTemplateGenerate, setShowTemplateGenerate] = useState(false)
  const [nameHistory, setNameHistory] = useState<VesselNameHistory[]>([])
  const [askRename, setAskRename] = useState(false)
  const [showFormerNames, setShowFormerNames] = useState(false)
  const [showSold, setShowSold] = useState(false)
  /** The last sale recorded here, when this user can undo it */
  const [lastSale, setLastSale] = useState<{ id: string; on: string } | null>(null)
  const [undoSale, setUndoSale] = useState<string | null>(null)
  // Bumped after a sale: the Assured tab reads the assureds again
  const [assuredKey, setAssuredKey] = useState(0)
  const [showNotesModal, setShowNotesModal] = useState(false)
  const [vesselNotesList, setVesselNotesList] = useState<VesselNote[]>([])
  const [vesselNotesLoading, setVesselNotesLoading] = useState(false)
  const [newVesselNoteText, setNewVesselNoteText] = useState('')
  const [vesselNotesSaving, setVesselNotesSaving] = useState(false)
  const [replyingToNoteId, setReplyingToNoteId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [mentionUsers, setMentionUsers] = useState<{ id: string; username: string }[]>([])
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  // Keyboard-highlighted row of the @mention list
  const [mentionActive, setMentionActive] = useState(0)
  const [mentionTarget, setMentionTarget] = useState<'new' | 'reply'>('new')
  const [vesselNoteCount, setVesselNoteCount] = useState(0)
  const [flagStates, setFlagStates] = useState<FlagState[]>([])
  const [selectedFlagStateId, setSelectedFlagStateId] = useState(vessel.flagStateId || '')
  const [showAddFlagModal, setShowAddFlagModal] = useState(false)
  const [newFlagName, setNewFlagName] = useState('')
  const [newFlagIso3, setNewFlagIso3] = useState('')
  const [newFlagAddress, setNewFlagAddress] = useState('')
  const [newFlagEmail, setNewFlagEmail] = useState('')
  const [editBuiltYear, setEditBuiltYear] = useState(vessel.builtYear?.toString() || '')
  const [editRebuiltYear, setEditRebuiltYear] = useState(vessel.rebuiltYear?.toString() || '')
  const [showRebuiltYear, setShowRebuiltYear] = useState(!!vessel.rebuiltYear)
  const [editGrossTonnage, setEditGrossTonnage] = useState(vessel.grossTonnage?.toString() || '')
  const [editVesselType, setEditVesselType] = useState(vessel.vesselTypeId || '')
  const [showAddVesselType, setShowAddVesselType] = useState(false)
  const [newVesselTypeName, setNewVesselTypeName] = useState('')
  const [showAddClass, setShowAddClass] = useState(false)
  const [newClassName, setNewClassName] = useState('')
  const [newClassAbbr, setNewClassAbbr] = useState('')
  const [vesselClassificationIds, setVesselClassificationIds] = useState<Set<string>>(new Set())
  const [classConfirm, setClassConfirm] = useState<{
    show: boolean
    newId: string
    newName: string
  } | null>(null)
  const [flagDropdownOpen, setFlagDropdownOpen] = useState(false)
  const [flagSearch, setFlagSearch] = useState('')
  const [editCallSign, setEditCallSign] = useState(vessel.callSign || '')
  // Leaving the page while editing with changed details asks first
  const particularsDirty =
    isEditing &&
    (editName !== (vessel.name || '') ||
      editImo !== (vessel.imoNumber || '') ||
      editRegistry !== (vessel.registryNumber || '') ||
      editBuiltYear !== (vessel.builtYear?.toString() || '') ||
      editRebuiltYear !== (vessel.rebuiltYear?.toString() || '') ||
      editGrossTonnage !== (vessel.grossTonnage?.toString() || '') ||
      (editVesselType !== (vessel.vesselTypeId || '') &&
        editVesselType !== (vessel.vesselType || '')) ||
      editCallSign !== (vessel.callSign || '') ||
      selectedFlagStateId !== (vessel.flagStateId || ''))
  useUnsavedGuard(particularsDirty)
  const [classSocieties, setClassSocieties] = useState<ClassificationSociety[]>([])
  const [vesselTypes, setVesselTypes] = useState<VesselType[]>([])
  const [customDocTypes, setCustomDocTypes] = useState<VesselCustomDocType[]>([])
  // The "drop several files" bar: hidden until the user opens it (remembered per PC)
  const [showFiling, setShowFiling] = useState(() => {
    try {
      return localStorage.getItem('vessel_doc_filing_open') === '1'
    } catch {
      return false
    }
  })
  const toggleFiling = (): void => {
    const next = !showFiling
    setShowFiling(next)
    try {
      localStorage.setItem('vessel_doc_filing_open', next ? '1' : '0')
    } catch {
      /* only a preference */
    }
  }
  const [showAddCustomDoc, setShowAddCustomDoc] = useState(false)
  // Table view: show only documents with this status ('attention' = missing/expired/expiring)
  const [docTableFilter, setDocTableFilter] = useState<
    'all' | 'attention' | 'missing' | 'expired' | 'expiring' | 'compliant'
  >('all')
  const docTypeStatus = (t: DocumentType): DocStatus => {
    const doc = vesselDocs.find((d) => d.documentTypeId === t.id)
    const required = doc ? doc.required : t.required || false
    return getDocStatus({
      hasFile: !!doc?.filePath && fileStatus[t.id] !== false,
      expiryDate: effectiveDocExpiry(
        t.annualRenewal,
        doc?.expiryDate,
        resolveEffectivePolicyExpiry(dynamicPolicies || []) || vessel.policyExpiryDate
      ),
      required,
      annualRenewal: t.annualRenewal,
      receivedDate: doc?.receivedDate
    })
  }
  // A custom document is always required and follows its own date
  const customDocStatus = (t: VesselCustomDocType): DocStatus => {
    const doc = vesselDocs.find((d) => d.documentTypeId === t.id)
    return getDocStatus({
      hasFile: !!doc?.filePath && fileStatus[t.id] !== false,
      expiryDate: doc?.expiryDate,
      required: true
    })
  }
  // One count for the Documents tab and the filter buttons
  const docStatuses = [...docTypes.map(docTypeStatus), ...customDocTypes.map(customDocStatus)]
  const docCounts = {
    missing: docStatuses.filter((x) => x === 'missing').length,
    expired: docStatuses.filter((x) => x === 'expired').length,
    expiring: docStatuses.filter((x) => x === 'expiring').length
  }
  const { status: tabStatus, surveys: surveyFacts } = useVesselTabStatus(
    vessel.id,
    docCounts,
    dynamicPolicies
  )
  const docStatusMatches = (f: typeof docTableFilter, st: DocStatus): boolean =>
    f === 'all' ||
    (f === 'attention' ? st === 'missing' || st === 'expired' || st === 'expiring' : st === f)
  const [newCustomDocName, setNewCustomDocName] = useState('')
  const [showPoliciesModal, setShowPoliciesModal] = useState(false)

  // Seed classification IDs from legacy text field if junction table is empty OR has stale IDs
  // (stale = IDs exist in junction but don't match any current classSociety record).
  // Runs when the society list or the legacy text changes (adjust-state-during-render pattern).
  const [classSeedSource, setClassSeedSource] = useState<{
    list: ClassificationSociety[]
    text: string | undefined
  } | null>(null)
  if (
    !classSeedSource ||
    classSeedSource.list !== classSocieties ||
    classSeedSource.text !== vessel.classificationSociety
  ) {
    setClassSeedSource({ list: classSocieties, text: vessel.classificationSociety })
    if (classSocieties.length > 0) {
      const validIds = classSocieties.filter((cs) => vesselClassificationIds.has(cs.id))
      if (validIds.length === 0 && vessel.classificationSociety) {
        const text = vessel.classificationSociety.trim().toLowerCase()
        const matched = classSocieties.find(
          (cs) =>
            cs.name.toLowerCase() === text ||
            (cs.abbreviation && cs.abbreviation.toLowerCase() === text)
        )
        if (matched) setVesselClassificationIds(new Set([matched.id]))
      }
    }
  }
  const [allPolicyTypes, setAllPolicyTypes] = useState<PolicyType[]>([])
  const [vesselPolicies, setVesselPolicies] = useState<VesselPolicy[]>([])
  const [assignedPolicyTypeIds, setAssignedPolicyTypeIds] = useState<Set<string>>(new Set())

  // Reference lists (document / vessel / policy types, flags, class societies) load once per
  // page; edits on the page add to them locally. Everything about this vessel reloads in one
  // parallel round after each edit.
  const referenceLoad = useRef<Promise<DocumentType[]> | null>(null)
  const ensureReference = useCallback((): Promise<DocumentType[]> => {
    if (!referenceLoad.current) {
      referenceLoad.current = (async () => {
        const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)
        const [types, fs, cs, vt, pt] = await Promise.all([
          settle(window.api.getDocumentTypes()),
          settle(window.api.getFlagStates()),
          settle(window.api.getClassificationSocieties()),
          settle(window.api.getVesselTypes()),
          settle(window.api.getPolicyTypes())
        ])
        setFlagStates(asArray(fs))
        setClassSocieties(
          [...asArray<ClassificationSociety>(cs)].sort((a, b) => a.name.localeCompare(b.name))
        )
        setVesselTypes(asArray(vt))
        setAllPolicyTypes(asArray(pt))
        return asArray<DocumentType>(types)
      })()
    }
    return referenceLoad.current
  }, [])

  // Documents, custom types and the files-on-disk check: what the Documents tab changes
  const loadDocuments = useCallback(async (): Promise<void> => {
    const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)
    const [types, docsRaw, customRaw] = await Promise.all([
      ensureReference(),
      settle(window.api.getVesselDocuments(vessel.id)),
      settle(window.api.getVesselCustomDocTypes(vessel.id))
    ])
    const docs = asArray<VesselDocument>(docsRaw)

    // Custom sort: Required first, then by the 'order' defined in Admin.
    const sortedTypes = [...types].sort((a, b) => {
      const docA = docs.find((d) => d.documentTypeId === a.id)
      const docB = docs.find((d) => d.documentTypeId === b.id)
      const isReqA = docA ? docA.required : a.required
      const isReqB = docB ? docB.required : b.required

      if (isReqA !== isReqB) {
        return isReqA ? -1 : 1 // Required comes first
      }
      return a.order - b.order // Then by defined order
    })

    setDocTypes(sortedTypes)
    setVesselDocs(docs)
    setCustomDocTypes(asArray(customRaw))

    // Files on disk: checked after the documents show (a slow share must not hold the page)
    const withFile = docs.filter((d) => d.filePath)
    if (withFile.length === 0) {
      setFileStatus({})
      return
    }
    try {
      const exists = await window.api.fsExistsMany(withFile.map((d) => d.filePath!))
      const status: Record<string, boolean> = {}
      if (Array.isArray(exists))
        withFile.forEach((d, i) => {
          status[d.documentTypeId] = exists[i]
        })
      setFileStatus(status)
    } catch {
      /* unknown = shown as present */
    }
  }, [vessel.id, ensureReference])

  // Documents filed from anywhere in the app for this vessel: reload them
  useEffect(() => {
    const onFiled = (e: Event): void => {
      const ids = (e as CustomEvent<string[]>).detail
      if (Array.isArray(ids) && ids.includes(vessel.id)) void loadDocuments()
    }
    window.addEventListener(DOCUMENTS_FILED_EVENT, onFiled)
    return () => window.removeEventListener(DOCUMENTS_FILED_EVENT, onFiled)
  }, [vessel.id, loadDocuments])

  const loadData = useCallback(async (): Promise<void> => {
    const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)
    const [, history, vcs, vp, dp, notes] = await Promise.all([
      loadDocuments(),
      settle(window.api.getVesselNameHistory(vessel.id)),
      settle(window.api.getVesselClassifications(vessel.id)),
      settle(window.api.getVesselPolicies(vessel.id)),
      settle(window.api.getVesselDynamicPolicies(vessel.id)),
      settle(window.api.getVesselNotes(vessel.id))
    ])
    setNameHistory(asArray(history))
    setVesselClassificationIds(
      new Set(
        asArray<{ classificationSocietyId: string }>(vcs).map((vc) => vc.classificationSocietyId)
      )
    )
    const vesselPols = asArray<VesselPolicy>(vp)
    setVesselPolicies(vesselPols)
    setAssignedPolicyTypeIds(new Set(vesselPols.map((p) => p.policyTypeId)))
    setDynamicPolicies(asArray(dp))
    setSummaryFor(Array.isArray(dp) ? vessel.id : null)
    setVesselNoteCount(asArray(notes).length)
  }, [vessel.id, loadDocuments, setVesselClassificationIds])

  const loadDynamicPolicies = useCallback(async (): Promise<void> => {
    try {
      const dp = await window.api.getVesselDynamicPolicies(vessel.id)
      setDynamicPolicies(Array.isArray(dp) ? dp : [])
    } catch {
      /* ignore */
    }
  }, [vessel.id])

  /** Name and active / inactive follow a sale, and the cancellation of its last policy */
  const refreshVessel = useCallback(async (): Promise<void> => {
    const list = await window.api.getVessels([vessel.id]).catch(() => [])
    const fresh = asArray<Vessel>(list).find((v) => v.id === vessel.id)
    if (!fresh) return
    setVessel((v) => ({ ...v, name: fresh.name, isActive: fresh.isActive }))
    // A name being typed stays, unless the vessel was renamed
    if (fresh.name !== vessel.name) setEditName(fresh.name)
  }, [vessel.id, vessel.name])

  const afterSale = (): void => {
    setAssuredKey((k) => k + 1)
    void loadDynamicPolicies()
    void refreshVessel()
    void window.api
      .getVesselNameHistory(vessel.id)
      .then((h) => setNameHistory(asArray<VesselNameHistory>(h)))
  }
  useEffect(() => {
    let live = true
    window.api
      .policyUndoLastSale(vessel.id)
      .then((s) => {
        if (live) setLastSale(s && s.id ? s : null)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [vessel.id, dynamicPolicies])

  useEffect(() => {
    void loadData()
    // vesselProp: reload whenever the parent hands in a vessel object (as before)
  }, [loadData, vesselProp])

  useEffect(() => {
    if (initialSection !== 'policies' && initialSection !== 'surveys') return
    let alive = true
    window.api
      .getVesselDynamicPolicies(vessel.id)
      .then((dp) => {
        if (alive) setDynamicPolicies(Array.isArray(dp) ? dp : [])
      })
      .catch(() => {
        /* ignore */
      })
    return () => {
      alive = false
    }
  }, [initialSection, vessel.id])

  const handleTogglePolicy = async (policyTypeId: string): Promise<void> => {
    try {
      if (assignedPolicyTypeIds.has(policyTypeId)) {
        // Remove
        const vp = vesselPolicies.find((p) => p.policyTypeId === policyTypeId)
        if (vp) {
          await window.api.deleteVesselPolicy(vp.id)
          setVesselPolicies((prev) => prev.filter((p) => p.id !== vp.id))
          setAssignedPolicyTypeIds((prev) => {
            const n = new Set(prev)
            n.delete(policyTypeId)
            return n
          })
        }
      } else {
        // Add
        const vp = await window.api.addVesselPolicy(vessel.id, policyTypeId)
        setVesselPolicies((prev) => [...prev, vp])
        setAssignedPolicyTypeIds((prev) => new Set([...prev, policyTypeId]))
      }
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to update policies')
    }
  }

  const handleAddVesselType = async (): Promise<void> => {
    if (!newVesselTypeName.trim()) return
    try {
      const created = await window.api.addVesselType({
        name: newVesselTypeName.trim(),
        order: vesselTypes.length
      })
      setVesselTypes((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
      setEditVesselType(created.id)
      setShowAddVesselType(false)
      setNewVesselTypeName('')
      showSuccess('Vessel type added')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add vessel type')
    }
  }

  const cancelAddClass = (): void => {
    setShowAddClass(false)
    setNewClassName('')
    setNewClassAbbr('')
  }

  const handleAddClassSociety = async (): Promise<void> => {
    if (!newClassName.trim()) return
    try {
      const created = await window.api.addClassificationSociety({
        name: newClassName.trim(),
        abbreviation: newClassAbbr.trim() || undefined,
        isIacs: false
        // The adapter fills order and accepts a missing abbreviation; the shared type requires both
      } as Omit<ClassificationSociety, 'id'>)
      setClassSocieties((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
      setVesselClassificationIds((prev) => new Set(prev).add(created.id))
      setShowAddClass(false)
      setNewClassName('')
      setNewClassAbbr('')
      showSuccess('Classification society added')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add classification society')
    }
  }

  const handleAddFlag = async (): Promise<void> => {
    if (!newFlagName.trim() || !newFlagIso3.trim()) return
    try {
      const created = ok(
        await window.api.addFlagState({
          name: newFlagName.trim(),
          iso3Code: newFlagIso3.trim().toUpperCase(),
          address: newFlagAddress.trim() || undefined,
          email: newFlagEmail.trim() || undefined
        })
      )
      setFlagStates((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
      setSelectedFlagStateId(created.id)
      setVessel((v) => ({ ...v, flagStateId: created.id }))
      await window.api.updateVessel(vessel.id, { flagStateId: created.id })
      setShowAddFlagModal(false)
      setNewFlagName('')
      setNewFlagIso3('')
      setNewFlagAddress('')
      setNewFlagEmail('')
      showSuccess('Flag state created and assigned')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to create flag state')
    }
  }

  const handleAddCustomDocType = async (): Promise<void> => {
    const name = newCustomDocName.trim()
    if (!name) return
    const same = [...docTypes, ...customDocTypes].find(
      (t) => t.name.trim().toLowerCase() === name.toLowerCase()
    )
    if (same) {
      showError(`"${same.name}" is already in the list`)
      return
    }
    await window.api.addVesselCustomDocType({
      vesselId: vessel.id,
      name: newCustomDocName.trim(),
      order: customDocTypes.length
    })
    setNewCustomDocName('')
    setShowAddCustomDoc(false)
    showSuccess('Custom document type added')
    loadDocuments()
  }

  const handleDeleteCustomDocType = async (customType: VesselCustomDocType): Promise<void> => {
    setConfirmation({
      show: true,
      title: 'Remove Custom Document Type?',
      message: `Are you sure you want to remove "${customType.name}"? Any linked file will also be removed.`,
      isDangerous: true,
      onConfirm: async () => {
        // Delete any vessel document linked to this custom type
        const linkedDoc = vesselDocs.find((d) => d.documentTypeId === customType.id)
        if (linkedDoc?.id) {
          await window.api.deleteVesselDocumentById(linkedDoc.id)
        }
        await window.api.deleteVesselCustomDocType(customType.id)
        showSuccess('Custom document type removed')
        loadDocuments()
        setConfirmation((prev) => ({ ...prev, show: false }))
      }
    })
  }

  // Details were filled or changed from a scan. An open edit keeps what the user typed and takes
  // the rest
  const refreshParticulars = async (): Promise<void> => {
    const [all, links, history] = await Promise.all([
      window.api.getVessels([vessel.id]),
      window.api.getVesselClassifications(vessel.id),
      window.api.getVesselNameHistory(vessel.id)
    ])
    const fresh = asArray<Vessel>(all).find((v) => v.id === vessel.id)
    setAssuredKey((k) => k + 1)
    if (!fresh) return
    setVessel(fresh)
    const or =
      (key: keyof Vessel) =>
      (typed: string): string =>
        isEditing && typed && typed !== String(vessel[key] || '') ? typed : String(fresh[key] || '')
    setEditName(or('name'))
    setEditImo(or('imoNumber'))
    setEditRegistry(or('registryNumber'))
    setEditBuiltYear(or('builtYear'))
    setEditRebuiltYear(or('rebuiltYear'))
    setEditGrossTonnage(or('grossTonnage'))
    setEditVesselType(or('vesselTypeId'))
    setEditCallSign(or('callSign'))
    setSelectedFlagStateId(or('flagStateId'))
    const before = (vessel.classificationSociety || '').split(' / ').sort().join()
    setVesselClassificationIds((ids) => {
      const typed = classSocieties
        .filter((cs) => ids.has(cs.id))
        .map((cs) => cs.abbreviation || cs.name)
      return isEditing && typed.length && typed.sort().join() !== before
        ? ids
        : new Set(asArray(links).map((l) => l.classificationSocietyId))
    })
    setNameHistory(asArray(history))
  }

  // Cancel editing the particulars: back to the stored values
  const cancelEdit = async (): Promise<void> => {
    setIsEditing(false)
    setEditName(vessel.name)
    setEditImo(vessel.imoNumber)
    setEditRegistry(vessel.registryNumber || '')
    setEditBuiltYear(vessel.builtYear?.toString() || '')
    setEditRebuiltYear(vessel.rebuiltYear?.toString() || '')
    setShowRebuiltYear(!!vessel.rebuiltYear)
    setEditGrossTonnage(vessel.grossTonnage?.toString() || '')
    setEditVesselType(vessel.vesselTypeId || '')
    setEditCallSign(vessel.callSign || '')
    setSelectedFlagStateId(vessel.flagStateId || '')
    const vcs = await window.api.getVesselClassifications(vessel.id)
    setVesselClassificationIds(new Set((vcs || []).map((vc) => vc.classificationSocietyId)))
  }
  const requestCancelEdit = async (): Promise<void> => {
    if (
      particularsDirty &&
      !(await confirmDialog('Discard your changes to the vessel details?', {
        title: 'Unsaved changes',
        confirmLabel: 'Discard'
      }))
    )
      return
    await cancelEdit()
  }

  // While editing: Ctrl+S saves, Esc cancels (not while a dialog or dropdown handles Esc)
  useEffect(() => {
    if (!isEditing) return
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void handleSaveVessel()
      } else if (
        e.key === 'Escape' &&
        !document.querySelector('[role=dialog]') &&
        !flagDropdownOpen
      ) {
        void requestCancelEdit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const handleSaveVessel = async (): Promise<void> => {
    const problem = !editName.trim()
      ? 'Enter the vessel name'
      : particularsProblem({
          built: editBuiltYear,
          rebuilt: editRebuiltYear,
          grossTonnage: editGrossTonnage
        })
    if (problem) {
      showError(problem)
      return
    }
    // A changed name: renamed, or a typo?
    if (editName.trim() !== (vessel.name || '').trim()) setAskRename(true)
    else await saveVesselDetails()
  }

  const saveVesselDetails = async (nameChange?: VesselNameChange): Promise<void> => {
    // Capture old values before save for endorsement trigger check
    const oldValues: Record<string, string> = {
      name: vessel.name || '',
      flagStateId: vessel.flagStateId || '',
      classificationSociety: vessel.classificationSociety || ''
    }
    // The class is the linked societies only; the text column is a copy the server rebuilds
    // from the links (no link = no class)
    const classText =
      vesselClassificationIds.size > 0
        ? classSocieties
            .filter((cs) => vesselClassificationIds.has(cs.id))
            .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
            .map((cs) => cs.abbreviation || cs.name)
            .join(' / ')
        : null
    await window.api.updateVessel(
      vessel.id,
      {
        name: editName.trim(),
        imoNumber: normalizeImo(editImo),
        registryNumber: editRegistry.trim() || null,
        builtYear: editBuiltYear ? parseInt(editBuiltYear) : null,
        rebuiltYear: editRebuiltYear ? parseInt(editRebuiltYear) : null,
        grossTonnage: editGrossTonnage ? parseFloat(editGrossTonnage) : null,
        vesselTypeId: editVesselType || null,
        classificationSociety: classText,
        callSign: editCallSign || null,
        flagStateId: selectedFlagStateId || null
        // null clears a column; Partial<Vessel> has no null for these fields
      } satisfies NullableVesselUpdate as Partial<Vessel>,
      nameChange
    )
    setVessel((v) => ({
      ...v,
      name: editName.trim(),
      imoNumber: normalizeImo(editImo),
      registryNumber: editRegistry.trim() || undefined,
      builtYear: editBuiltYear ? parseInt(editBuiltYear) : undefined,
      rebuiltYear: editRebuiltYear ? parseInt(editRebuiltYear) : undefined,
      grossTonnage: editGrossTonnage ? parseFloat(editGrossTonnage) : undefined,
      vesselTypeId: editVesselType || undefined,
      vesselType: vesselTypes.find((vt) => vt.id === editVesselType)?.name || undefined,
      classificationSociety: classText || undefined,
      callSign: editCallSign || undefined,
      flagStateId: selectedFlagStateId || undefined
    }))
    await window.api.setVesselClassifications(vessel.id, [...vesselClassificationIds])
    setIsEditing(false)
    showSuccess('Vessel details updated')
    // Reload to refresh name history
    const history = await window.api.getVesselNameHistory(vessel.id)
    setNameHistory(Array.isArray(history) ? history : [])

    // A policy in force follows the change with an endorsement: offered, not opened by itself
    try {
      if (nameChange?.kind === 'typo' || !hasPermission('policies:manage')) return
      const triggers = asArray(await window.api.endorsementGetTriggerFields())
        .filter((f) => f.isActive)
        .map((f) => f.fieldKey)
      const societies = classSocieties.filter((cs) => vesselClassificationIds.has(cs.id))
      const fields: EndorsementStart['fields'] = {
        ...(triggers.includes('name') && nameChange && { name: editName.trim().toUpperCase() }),
        ...(triggers.includes('flagStateId') &&
          (selectedFlagStateId || '') !== oldValues.flagStateId && {
            flag: (flagStates || []).find((f) => f.id === selectedFlagStateId)?.name || ''
          }),
        ...(triggers.includes('classificationSociety') &&
          (classText || '') !== oldValues.classificationSociety && {
            classification: societies
              .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
              .map((cs) => cs.name)
              .join(' / ')
          })
      }
      const changed = Object.entries(fields).filter(([, v]) => v)
      const inForce = dynamicPolicies.filter(
        (p) =>
          p.status === 'active' && hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber || '')
      )
      if (!changed.length || !inForce.length) return
      const start: EndorsementStart = {
        fields: Object.fromEntries(changed),
        date: nameChange?.date,
        before: {
          name: oldValues.name,
          fields: {
            name: oldValues.name,
            flag: (flagStates || []).find((f) => f.id === oldValues.flagStateId)?.name || '',
            classification: oldValues.classificationSociety
          }
        }
      }
      if (
        await confirmDialog(
          `${inForce.map((p) => `${p.policyTypeName || ''} ${p.policyNumber}`.trim()).join(', ')}: in force. Issue an endorsement for this change?`,
          { title: 'Endorsement', confirmLabel: 'Issue an endorsement', isDangerous: false }
        )
      )
        setEndorse(start)
    } catch {
      /* the offer is best-effort */
    }
  }

  const handleToggleVesselActive = async (): Promise<void> => {
    if (!vesselActive) {
      // Its inactive policies come back only when ticked
      if (dynamicPolicies.some((p) => p.status === 'inactive')) setActivating(true)
      else await applyVesselActive(true, [])
      return
    }
    // The vessel's active policies end with it
    const follow = dynamicPolicies.filter((p) => p.status === 'active')
    if (follow.length > 0) {
      const list = follow
        .map((p) => [p.policyTypeName, p.policyNumber].filter(Boolean).join(' '))
        .join(', ')
      const ok = await confirmDialog(`This also makes its active policies inactive: ${list}.`, {
        title: `Set ${vessel.name} inactive?`,
        confirmLabel: 'Set inactive'
      })
      if (!ok) return
    }
    await applyVesselActive(false)
  }

  const applyVesselActive = async (newStatus: boolean, policyIds?: string[]): Promise<void> => {
    await window.api.bulkSetVesselStatus([vessel.id], newStatus, policyIds)
    setVessel((v) => ({ ...v, isActive: newStatus }))
    showSuccess(`Vessel is now ${newStatus ? 'ACTIVE' : 'INACTIVE'}`)
    // Refresh policies so cascade changes (active ↔ inactive) are reflected immediately
    loadDynamicPolicies()
  }

  const handleAskDelete = async (): Promise<void> => {
    try {
      if (
        await askFor({
          what: `delete vessel ${vessel.name}`,
          linkType: 'vessel',
          linkId: vessel.id
        })
      )
        showSuccess('The administrators were asked')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The request was not sent')
    }
  }
  const handleDeleteVessel = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    const confirmMsg =
      'Are you sure you want to delete this vessel? \n\nThis will also delete all its documents and linked assureds that are not associated with other vessels. \n\nTHIS ACTION CANNOT BE UNDONE.'

    setConfirmation({
      show: true,
      title: 'Delete Vessel?',
      message: confirmMsg,
      isDangerous: true,
      onConfirm: async () => {
        const result = await window.api.deleteVessel(vessel.id)
        if (result.success) {
          showSuccess('Vessel deleted successfully')
          window.dispatchEvent(new Event('recent-item-added'))
          onBack()
        } else {
          showError(result.message || 'Failed to delete vessel')
        }
        setConfirmation((prev) => ({ ...prev, show: false }))
      }
    })
  }

  const openNewQuoteMenu = async (): Promise<void> => {
    setShowNewQuoteMenu((v) => !v)
    if (quoteTypes.length === 0) {
      const qt = await window.api.getQuotationTypes().catch(() => [])
      setQuoteTypes(Array.isArray(qt) ? qt : [])
    }
  }

  // Creates a draft quotation of the chosen type with this vessel (and its assureds) already in
  const handleNewQuotation = async (quotationTypeId: string): Promise<void> => {
    setShowNewQuoteMenu(false)
    setCreatingQuote(true)
    try {
      const created = ok(
        await window.api.addQuotation({
          quotationDate: new Date().toISOString().split('T')[0],
          quotationTypeId,
          status: 'draft'
        })
      )
      const full = ok(await window.api.getQuotation(created.id))
      if (!full) throw new Error('The new quotation could not be loaded')
      const assureds = await addRegistryVessel(full, vessel, 'V1', 0, classSocieties)
      showSuccess(
        `Quotation created for ${vessel.name}${assureds > 0 ? `, ${assureds} assured(s) loaded` : ''}`
      )
      onNavigateToQuotation?.(created.id)
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to create quotation')
    } finally {
      setCreatingQuote(false)
    }
  }

  const handleOpenVesselNotes = async (): Promise<void> => {
    setShowNotesModal(true)
    setVesselNotesList([])
    setNewVesselNoteText('')
    setReplyingToNoteId(null)
    setReplyText('')
    setVesselNotesLoading(true)
    try {
      const [data, users] = await Promise.all([
        window.api.getVesselNotes(vessel.id),
        window.api.notificationsGetUsernames().catch(() => [])
      ])
      const list = Array.isArray(data) ? data : []
      setVesselNotesList(list)
      setVesselNoteCount(list.length)
      setMentionUsers(Array.isArray(users) ? users : [])
    } finally {
      setVesselNotesLoading(false)
    }
  }

  const handleAddVesselNote = async (): Promise<void> => {
    if (!newVesselNoteText.trim()) return
    setVesselNotesSaving(true)
    try {
      const note = await window.api.addVesselNote(vessel.id, newVesselNoteText.trim())
      setVesselNotesList((prev) => {
        const next = [...prev, note]
        setVesselNoteCount(next.length)
        return next
      })
      setNewVesselNoteText('')
    } finally {
      setVesselNotesSaving(false)
    }
  }

  const handleDeleteVesselNote = async (noteId: string): Promise<void> => {
    await window.api.deleteVesselNote(noteId)
    setVesselNotesList((prev) => {
      const next = prev.filter((n) => n.id !== noteId && n.parentNoteId !== noteId)
      setVesselNoteCount(next.length)
      return next
    })
  }

  const handleAddReply = async (parentId: string): Promise<void> => {
    if (!replyText.trim()) return
    setVesselNotesSaving(true)
    try {
      const note = await window.api.addVesselNote(vessel.id, replyText.trim(), parentId)
      setVesselNotesList((prev) => [...prev, note])
      setReplyText('')
      setReplyingToNoteId(null)
    } finally {
      setVesselNotesSaving(false)
    }
  }

  const handleMentionCheck = (text: string, target: 'new' | 'reply'): void => {
    if (target === 'new') setNewVesselNoteText(text)
    else setReplyText(text)
    setMentionTarget(target)
    const cursorEl = document.activeElement as HTMLTextAreaElement
    const cursorPos = cursorEl?.selectionStart || 0
    const textBefore = text.slice(0, cursorPos)
    const atMatch = textBefore.match(/@(\w*)$/)
    if (atMatch) setMentionQuery(atMatch[1].toLowerCase())
    else setMentionQuery(null)
    setMentionActive(0)
  }

  const insertMention = (username: string): void => {
    const getter = mentionTarget === 'new' ? newVesselNoteText : replyText
    const setter = mentionTarget === 'new' ? setNewVesselNoteText : setReplyText
    const cursorEl = document.activeElement as HTMLTextAreaElement
    const cursorPos = cursorEl?.selectionStart || getter.length
    const textBefore = getter.slice(0, cursorPos)
    const atMatch = textBefore.match(/@(\w*)$/)
    if (atMatch) {
      const before = textBefore.slice(0, textBefore.length - atMatch[0].length)
      const after = getter.slice(cursorPos)
      setter(before + '@' + username + ' ' + after)
    }
    setMentionQuery(null)
  }

  const filteredMentionUsers =
    mentionQuery !== null
      ? mentionUsers
          .filter((u) => u.username.toLowerCase().includes(mentionQuery) && u.id !== user?.id)
          .slice(0, 6)
      : []

  // Down / Up / Enter / Tab / Escape in a note box while its @mention list is open. true = handled
  const mentionKeyDown = (e: React.KeyboardEvent): boolean => {
    if (mentionQuery === null || filteredMentionUsers.length === 0) return false
    const last = filteredMentionUsers.length - 1
    const at = Math.min(mentionActive, last)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setMentionActive(e.key === 'ArrowDown' ? Math.min(at + 1, last) : Math.max(at - 1, 0))
    } else if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') {
      e.preventDefault()
      insertMention(filteredMentionUsers[at].username)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setMentionQuery(null)
    } else return false
    return true
  }

  const renderMentionDropdown = (): React.JSX.Element | null => {
    if (mentionQuery === null || filteredMentionUsers.length === 0) return null
    return (
      <div
        role="listbox"
        style={{
          // Opens downward: the note box sits at the top of the scrolling dialog body
          position: 'absolute',
          top: '100%',
          marginTop: '2px',
          left: 0,
          zIndex: 200,
          background: 'var(--bg-primary)',
          border: '1px solid var(--glass-border-color)',
          borderRadius: '6px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          maxHeight: '150px',
          overflowY: 'auto',
          minWidth: '160px'
        }}
      >
        {filteredMentionUsers.map((u, i) => (
          <div
            key={u.id}
            role="option"
            aria-selected={i === Math.min(mentionActive, filteredMentionUsers.length - 1)}
            // Keeps the note box focused (and its cursor) while clicking
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertMention(u.username)}
            style={{
              padding: '6px 12px',
              cursor: 'pointer',
              fontSize: '0.82rem',
              background:
                i === Math.min(mentionActive, filteredMentionUsers.length - 1)
                  ? 'rgba(var(--accent-primary-rgb), 0.12)'
                  : undefined
            }}
            className="hover-effect"
          >
            @{u.username}
          </div>
        ))}
      </div>
    )
  }

  const highlightMentions = (text: string): (string | React.JSX.Element)[] => {
    const parts = text.split(/(@\w+)/g)
    return parts.map((part, i) =>
      part.startsWith('@') ? (
        <span key={i} style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>
          {part}
        </span>
      ) : (
        part
      )
    )
  }

  // Group notes into threads
  const parentVesselNotes = vesselNotesList.filter((n) => !n.parentNoteId)
  const vesselRepliesMap = new Map<string, VesselNote[]>()
  for (const n of vesselNotesList) {
    if (n.parentNoteId) {
      const existing = vesselRepliesMap.get(n.parentNoteId) || []
      existing.push(n)
      vesselRepliesMap.set(n.parentNoteId, existing)
    }
  }

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
        <button
          onClick={() => leaveThen(onBack)}
          className="btn-secondary"
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <ArrowLeft size={18} /> {backLabel}
        </button>
        <RecordNav type="vessel" id={vessel.id} section={detailView} />
      </div>

      {/* Record header: name, key facts, actions, then one tile per related area */}
      <header
        style={{
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '16px 18px',
          padding: '22px 24px',
          background: 'var(--bg-card)',
          border: '1px solid var(--glass-border-color)',
          borderRadius: 'var(--radius-card)'
        }}
      >
        <div>
          {isEditing ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value.toUpperCase())}
                style={{ fontSize: '2.5rem', width: '100%', textTransform: 'uppercase' }}
                aria-label="Vessel name"
              />
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">IMO</span>
                  <input
                    type="text"
                    value={editImo}
                    onChange={(e) => setEditImo(e.target.value)}
                    style={{ padding: '4px 8px', borderRadius: '4px', width: '160px' }}
                    aria-label="IMO number"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Registry No.</span>
                  <input
                    type="text"
                    value={editRegistry}
                    onChange={(e) => setEditRegistry(e.target.value.toUpperCase())}
                    style={{ padding: '4px 8px', borderRadius: '4px', width: '160px' }}
                    aria-label="Registry number"
                    title="Flag registry / official number, for a vessel without an IMO number"
                  />
                </div>
              </div>
              {(imoWarning(editImo) || (!editImo.trim() && !editRegistry.trim())) && (
                <span style={{ fontSize: '0.8rem', color: 'var(--warning)' }}>
                  {imoWarning(editImo) || 'Fill in the IMO number or the registry number.'}
                </span>
              )}
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Built</span>
                  <input
                    type="number"
                    value={editBuiltYear}
                    onChange={(e) => setEditBuiltYear(e.target.value)}
                    style={{ padding: '4px 8px', borderRadius: '4px', width: '80px' }}
                    aria-label="Built year"
                  />
                  {showRebuiltYear ? (
                    <>
                      <span className="field-label">Rebuilt</span>
                      <input
                        type="number"
                        value={editRebuiltYear}
                        onChange={(e) => setEditRebuiltYear(e.target.value)}
                        style={{ padding: '4px 8px', borderRadius: '4px', width: '80px' }}
                        aria-label="Rebuilt year"
                      />
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowRebuiltYear(true)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--accent-primary)',
                        cursor: 'pointer',
                        fontSize: '0.78rem',
                        padding: '2px 4px'
                      }}
                    >
                      + Rebuilt Year
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">GT</span>
                  <input
                    type="number"
                    value={editGrossTonnage}
                    onChange={(e) => setEditGrossTonnage(e.target.value)}
                    style={{ padding: '4px 8px', borderRadius: '4px', width: '100px' }}
                    aria-label="Gross tonnage"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Type</span>
                  {showAddVesselType ? (
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                      <input
                        value={newVesselTypeName}
                        onChange={(e) => setNewVesselTypeName(e.target.value)}
                        placeholder="Type name"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddVesselType()
                          if (e.key === 'Escape') setShowAddVesselType(false)
                        }}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '4px',
                          width: '120px',
                          fontSize: '0.85rem'
                        }}
                      />
                      <button
                        onClick={handleAddVesselType}
                        disabled={!newVesselTypeName.trim()}
                        title={!newVesselTypeName.trim() ? 'Type a name first' : undefined}
                        className="btn-primary"
                        style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                      >
                        Add
                      </button>
                      <button
                        title="Cancel"
                        aria-label="Cancel"
                        onClick={() => {
                          setShowAddVesselType(false)
                          setNewVesselTypeName('')
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--text-secondary)',
                          padding: '2px'
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <select
                        value={editVesselType}
                        onChange={(e) => setEditVesselType(e.target.value)}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '4px',
                          fontSize: '0.85rem',
                          background: 'var(--input-bg)',
                          color: 'var(--input-text)',
                          border: '1px solid var(--input-border)',
                          width: '160px'
                        }}
                        aria-label="Vessel type"
                      >
                        <option value="">No type</option>
                        {vesselTypes.map((vt) => (
                          <option key={vt.id} value={vt.id}>
                            {vt.description ? `${vt.name} – ${vt.description}` : vt.name}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => setShowAddVesselType(true)}
                        style={{
                          background: 'none',
                          border: '1px dashed var(--input-border)',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          color: 'var(--accent-primary)',
                          padding: '3px 6px',
                          fontSize: '0.78rem',
                          display: 'flex',
                          alignItems: 'center'
                        }}
                        title="Add new vessel type"
                      >
                        <Plus size={12} />
                      </button>
                    </>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Class</span>
                  <MultiSelect
                    aria-label="Class"
                    placeholder="None"
                    style={{ minWidth: '220px' }}
                    options={classSocieties}
                    getKey={(cs) => cs.id}
                    getLabel={(cs) => cs.abbreviation || cs.name}
                    getDetail={(cs) => (cs.abbreviation ? cs.name : null)}
                    selected={[...vesselClassificationIds]}
                    onChange={(ids) => setVesselClassificationIds(new Set(ids))}
                    onToggle={(cs, tick) => {
                      if (!tick) {
                        // Unchecking: always allowed
                        setVesselClassificationIds((prev) => {
                          const next = new Set(prev)
                          next.delete(cs.id)
                          return next
                        })
                      } else if (vesselClassificationIds.size > 0) {
                        // Adding when one exists: ask replace or add
                        setClassConfirm({
                          show: true,
                          newId: cs.id,
                          newName: cs.abbreviation || cs.name
                        })
                      } else {
                        setVesselClassificationIds((prev) => new Set(prev).add(cs.id))
                      }
                    }}
                    summary={(ticked) =>
                      [...ticked]
                        .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
                        .map((cs) => cs.abbreviation || cs.name)
                        .join(', ')
                    }
                    emptyText="No classification societies defined"
                    footer={
                      showAddClass ? (
                        <div
                          style={{
                            display: 'flex',
                            gap: '4px',
                            alignItems: 'center',
                            flexWrap: 'wrap'
                          }}
                        >
                          <input
                            value={newClassName}
                            onChange={(e) => setNewClassName(e.target.value)}
                            placeholder="Name"
                            aria-label="New classification society name"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddClassSociety()
                              if (e.key === 'Escape') {
                                e.stopPropagation()
                                cancelAddClass()
                              }
                            }}
                            style={{ padding: '3px 6px', width: '110px', fontSize: '0.78rem' }}
                          />
                          <input
                            value={newClassAbbr}
                            onChange={(e) => setNewClassAbbr(e.target.value)}
                            placeholder="Abbr"
                            aria-label="New classification society abbr"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddClassSociety()
                              if (e.key === 'Escape') {
                                e.stopPropagation()
                                cancelAddClass()
                              }
                            }}
                            style={{ padding: '3px 6px', width: '60px', fontSize: '0.78rem' }}
                          />
                          <button
                            type="button"
                            onClick={handleAddClassSociety}
                            disabled={!newClassName.trim()}
                            title={!newClassName.trim() ? 'Type a name first' : undefined}
                            className="btn-primary btn-sm"
                          >
                            Add
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-icon btn-sm"
                            onClick={cancelAddClass}
                            aria-label="Cancel new classification society"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowAddClass(true)}
                          style={{ width: '100%', justifyContent: 'flex-start' }}
                        >
                          <Plus size={11} /> Add new
                        </button>
                      )
                    }
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Call Sign</span>
                  <input
                    type="text"
                    value={editCallSign}
                    onChange={(e) => setEditCallSign(e.target.value.toUpperCase())}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      width: '100px',
                      textTransform: 'uppercase'
                    }}
                    aria-label="Call sign"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="field-label">Flag</span>
                  {/* Shows the vessel's flag; focused, it searches (Down / Up / Enter) */}
                  <Combobox
                    aria-label="Flag"
                    style={{ minWidth: '180px' }}
                    inputStyle={{ padding: '4px 10px', fontSize: '0.85rem' }}
                    listMinWidth={220}
                    value={
                      flagDropdownOpen
                        ? flagSearch
                        : selectedFlagStateId
                          ? flagStates.find((f) => f.id === selectedFlagStateId)?.name || 'Unknown'
                          : ''
                    }
                    onInputChange={(t) => {
                      setFlagSearch(t)
                      setFlagDropdownOpen(true)
                    }}
                    onFocus={() => {
                      setFlagDropdownOpen(true)
                      setFlagSearch('')
                    }}
                    onBlur={() => {
                      setFlagDropdownOpen(false)
                      setFlagSearch('')
                    }}
                    options={[
                      { id: '', name: 'No flag', iso3Code: '' } as FlagState,
                      ...flagStates
                    ]}
                    filter={(opts, q) => {
                      const t = q.trim().toLowerCase()
                      if (!t) return opts
                      return opts.filter(
                        (fs) =>
                          fs.id &&
                          (fs.name.toLowerCase().includes(t) ||
                            fs.iso3Code.toLowerCase().includes(t))
                      )
                    }}
                    getKey={(fs) => fs.id || 'none'}
                    getLabel={(fs) => fs.name}
                    renderOption={(fs) =>
                      fs.id ? (
                        <span style={{ fontWeight: selectedFlagStateId === fs.id ? 600 : 400 }}>
                          {fs.name} <span className="combo-detail">({fs.iso3Code})</span>
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>No flag</span>
                      )
                    }
                    onSelect={(fs) => {
                      setSelectedFlagStateId(fs.id)
                      setFlagDropdownOpen(false)
                      setFlagSearch('')
                    }}
                    placeholder={flagDropdownOpen ? 'Search flags…' : 'No flag'}
                  />
                  <button
                    onClick={() => setShowAddFlagModal(true)}
                    title="Add new flag state"
                    style={{
                      background: 'none',
                      border: '1px solid var(--glass-border-color)',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      padding: '2px 6px',
                      color: 'var(--text-secondary)',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <h1
                  style={{
                    fontSize: '1.65rem',
                    fontWeight: 600,
                    margin: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px'
                  }}
                >
                  {vessel.name}
                  {(() => {
                    const currentFlag = flagStates.find((f) => f.id === selectedFlagStateId)
                    const flagCls = currentFlag ? getFlagClass(currentFlag.iso3Code) : ''
                    return flagCls ? (
                      <span
                        className={flagCls}
                        title={`${currentFlag!.name} (${currentFlag!.iso3Code})`}
                        style={{ fontSize: '1.3rem', cursor: 'help' }}
                      ></span>
                    ) : null
                  })()}
                </h1>
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: vesselActive
                      ? 'color-mix(in srgb, var(--success) 15%, transparent)'
                      : 'color-mix(in srgb, var(--text-secondary) 15%, transparent)',
                    color: vesselActive ? 'var(--success)' : 'var(--text-secondary)'
                  }}
                >
                  {vesselActive ? 'Active' : 'Inactive'}
                </span>
                <SanctionsBadge status={vessel.ofacStatus} checkedAt={vessel.ofacCheckedAt} />
              </div>
              {/* Key facts, each with its label */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '6px 18px',
                  marginTop: '10px',
                  fontSize: '0.88rem',
                  color: 'var(--text-secondary)'
                }}
              >
                {(() => {
                  const strong = (v: React.ReactNode): React.JSX.Element => (
                    <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{v}</strong>
                  )
                  const flag = flagStates.find((f) => f.id === selectedFlagStateId)
                  const vt = vessel.vesselTypeId
                    ? vesselTypes.find((t) => t.id === vessel.vesselTypeId)
                    : vesselTypes.find((t) => t.name === vessel.vesselType)
                  const typeName = vt?.description
                    ? `${vt.name} (${vt.description})`
                    : vt?.name || vessel.vesselType
                  const cls =
                    vesselClassificationIds.size > 0
                      ? classSocieties
                          .filter((cs) => vesselClassificationIds.has(cs.id))
                          .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
                          .map((cs) => cs.abbreviation || cs.name)
                          .join(' / ')
                      : vessel.classificationSociety
                  return (
                    <>
                      {flag && <span>Flag {strong(flag.name)}</span>}
                      <span>
                        {vessel.imoNumber || !vessel.registryNumber ? 'IMO' : 'Reg. No.'}{' '}
                        <span className="mono" style={{ color: 'var(--text-primary)' }}>
                          {vessel.imoNumber || vessel.registryNumber || '-'}
                        </span>
                        {(vessel.imoNumber || vessel.registryNumber) && (
                          <CopyButton
                            text={vessel.imoNumber || vessel.registryNumber || ''}
                            what={vessel.imoNumber ? 'IMO number' : 'registry number'}
                          />
                        )}
                      </span>
                      {vessel.imoNumber && vessel.registryNumber && (
                        <span>
                          Reg. No.{' '}
                          <span className="mono" style={{ color: 'var(--text-primary)' }}>
                            {vessel.registryNumber}
                          </span>
                        </span>
                      )}
                      {typeName && <span>{strong(typeName)}</span>}
                      {vessel.builtYear && (
                        <span>
                          Built {strong(vessel.builtYear)}
                          {vessel.rebuiltYear && <> / Rebuilt {strong(vessel.rebuiltYear)}</>}
                        </span>
                      )}
                      {vessel.grossTonnage && (
                        <span>GT {strong(vessel.grossTonnage.toLocaleString('en-US'))}</span>
                      )}
                      {cls && <span>Class {strong(cls)}</span>}
                      {vessel.callSign && <span>Call sign {strong(vessel.callSign)}</span>}
                    </>
                  )
                })()}
              </div>
              {nameHistory.length > 0 && (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
                  Former name{nameHistory.length > 1 ? 's' : ''}:{' '}
                  {nameHistory.map((h, i) => (
                    <span key={h.id}>
                      <em>{h.previousName}</em>
                      <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>
                        {' '}
                        ({formatDate(h.changedAt)})
                      </span>
                      {i < nameHistory.length - 1 ? ', ' : ''}
                    </span>
                  ))}
                  {hasPermission('vessels:edit') && (
                    <>
                      {' · '}
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        style={{ padding: 0, color: 'var(--accent-primary)' }}
                        onClick={() => setShowFormerNames(true)}
                      >
                        Manage
                      </button>
                    </>
                  )}
                </p>
              )}
            </>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {isEditing ? (
            <>
              <button
                onClick={handleSaveVessel}
                className="btn-primary"
                title="Save (Ctrl+S)"
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <CheckCircle size={18} /> Save Changes
              </button>
              <button
                onClick={() => void requestCancelEdit()}
                title="Cancel (Esc)"
                className="btn-secondary"
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              {hasPermission('vessels:edit') && (
                <button
                  onClick={() => setIsEditing(true)}
                  className="btn-secondary"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    fontSize: '0.82rem'
                  }}
                >
                  Edit Details
                </button>
              )}
              {/* The notes side panel already shows the notes (and opens them all): this
                  button is for when the panel is hidden */}
              {!showSidePanel && (
                <button
                  onClick={handleOpenVesselNotes}
                  className="btn-secondary"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    fontSize: '0.82rem',
                    position: 'relative'
                  }}
                >
                  <MessageSquare size={16} /> Notes
                  {vesselNoteCount > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        top: '-6px',
                        right: '-6px',
                        background: 'var(--accent-primary)',
                        color: '#fff',
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        minWidth: '16px',
                        height: '16px',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0 4px'
                      }}
                    >
                      {vesselNoteCount}
                    </span>
                  )}
                </button>
              )}
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  className="btn-secondary"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    fontSize: '0.82rem'
                  }}
                >
                  <Download size={16} /> Export <ChevronDown size={14} />
                </button>
                {showExportMenu && (
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                      onClick={() => setShowExportMenu(false)}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        right: 0,
                        marginTop: '4px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--glass-border-color)',
                        borderRadius: '8px',
                        boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
                        zIndex: 100,
                        minWidth: '160px',
                        overflow: 'hidden'
                      }}
                    >
                      <button
                        onClick={async () => {
                          setShowExportMenu(false)
                          const { ReportService } = await import('../services/ReportService')
                          await ReportService.exportVesselToExcel(vessel, docTypes, vesselDocs)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 16px',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: 'transparent',
                          border: 'none',
                          borderBottom: '1px solid var(--glass-border-color)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        <FileSpreadsheet size={16} /> Excel Report
                      </button>
                      <button
                        onClick={async () => {
                          setShowExportMenu(false)
                          const { ReportService } = await import('../services/ReportService')
                          await ReportService.exportVesselToPDF(vessel, docTypes, vesselDocs)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 16px',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: 'transparent',
                          border: 'none',
                          borderBottom: '1px solid var(--glass-border-color)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        <FileText size={16} /> PDF Report
                      </button>
                      <button
                        onClick={() => {
                          setShowExportMenu(false)
                          setShowTemplateGenerate(true)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 16px',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: 'transparent',
                          border: 'none',
                          borderTop: '1px solid var(--glass-border-color)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        <FileText size={16} /> From Template
                      </button>
                      <button
                        onClick={() => {
                          setShowExportMenu(false)
                          handleExportAllPolicies()
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 16px',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: 'transparent',
                          border: 'none',
                          borderTop: '1px solid var(--glass-border-color)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        <FileSpreadsheet size={16} /> All Policies (Excel)
                      </button>
                      <button
                        onClick={async () => {
                          setShowExportMenu(false)
                          try {
                            // Build missing/expired/expiring documents list
                            const lines: string[] = []
                            lines.push(`${vessel.name} — Outstanding Documents`)
                            lines.push('')

                            // Resolve effective policy expiry for annual docs
                            const { resolveEffectivePolicyExpiry } =
                              await import('../utils/policyUtils')
                            const effectiveExpiry = resolveEffectivePolicyExpiry(dynamicPolicies)
                            // Annual docs received within grace period of P&I expiry are treated as compliant
                            const graceSetting = await window.api.getSetting('annual_grace_days')
                            const graceDays = graceSetting ? parseInt(graceSetting) || 90 : 90
                            const shortCycle = (
                              expiry: string | null | undefined,
                              received: string | null | undefined
                            ): boolean => {
                              if (!expiry || !received) return false
                              const e = new Date(expiry + 'T00:00:00')
                              const r = new Date(received.split('T')[0] + 'T00:00:00')
                              const days = Math.floor((e.getTime() - r.getTime()) / 86400000)
                              return days >= 0 && days < graceDays
                            }
                            const today = new Date()
                            today.setHours(0, 0, 0, 0)
                            const threshold = new Date(today)
                            threshold.setDate(today.getDate() + 30)

                            // Vessel documents
                            const customDocTypes = await window.api.getVesselCustomDocTypes(
                              vessel.id
                            )
                            const allDocTypes = [
                              ...docTypes,
                              ...(Array.isArray(customDocTypes) ? customDocTypes : []).map((c) => ({
                                id: c.id,
                                name: c.name,
                                required: true,
                                annualRenewal: false
                              }))
                            ]
                            const issues: string[] = []
                            for (const dt of allDocTypes) {
                              if (!dt.required) continue // skip optional documents
                              const doc = vesselDocs.find((d) => d.documentTypeId === dt.id)
                              if (!doc?.filePath) {
                                issues.push(`${dt.name} — MISSING`)
                                continue
                              }
                              // Check expiry
                              let expiryDate = doc.expiryDate || null
                              if (dt.annualRenewal && effectiveExpiry) {
                                expiryDate = effectiveExpiry
                              }
                              if (expiryDate) {
                                // Short-cycle check
                                // Skip annual docs that were recently received (short-cycle: received within 60 days of expiry)
                                const docReceived =
                                  doc.receivedDate || doc.uploadedDate?.split('T')[0]
                                if (
                                  dt.annualRenewal &&
                                  docReceived &&
                                  shortCycle(expiryDate, docReceived)
                                ) {
                                  continue // compliant via short-cycle
                                }
                                const exp = new Date(expiryDate + 'T00:00:00')
                                if (exp < today) {
                                  issues.push(`${dt.name} — EXPIRED (${formatDate(expiryDate)})`)
                                } else if (exp <= threshold) {
                                  issues.push(
                                    `${dt.name} — EXPIRING SOON (${formatDate(expiryDate)})`
                                  )
                                }
                              }
                            }
                            if (issues.length > 0) {
                              lines.push('Vessel Documents:')
                              for (const issue of issues) lines.push(`  - ${issue}`)
                              lines.push('')
                            }

                            // Entity documents
                            const assureds = await window.api.getVesselAssureds(vessel.id)
                            const entities = await window.api.getEntities()
                            const safeAssureds = Array.isArray(assureds) ? assureds : []
                            const safeEntities = Array.isArray(entities) ? entities : []
                            const edTypesRaw = await window.api.getEntityDocumentTypes()
                            const edDocsRaw = await window.api.getEntityDocuments()
                            const activeEdTypes = (
                              Array.isArray(edTypesRaw) ? edTypesRaw : []
                            ).filter((t) => t.isActive && t.isRequired)
                            const allEdDocs = Array.isArray(edDocsRaw) ? edDocsRaw : []
                            for (const va of safeAssureds) {
                              const entity = safeEntities.find((e) => e.id === va.entityId)
                              if (!entity) continue
                              const missing: string[] = []
                              for (const edt of activeEdTypes.filter(
                                (t) => t.entityScope === 'both' || t.entityScope === entity.type
                              )) {
                                if (
                                  !allEdDocs.some(
                                    (d) =>
                                      d.entityId === entity.id &&
                                      d.documentTypeId === edt.id &&
                                      d.filePath
                                  )
                                ) {
                                  missing.push(edt.name)
                                }
                              }
                              if (missing.length > 0) {
                                lines.push(`${entity.name}${va.role ? ` (${va.role})` : ''}:`)
                                for (const m of missing) lines.push(`  - ${m}`)
                                lines.push('')
                              }
                            }

                            if (issues.length === 0 && lines.length <= 2) {
                              showSuccess('No outstanding documents')
                              return
                            }

                            await navigator.clipboard.writeText(lines.join('\n'))
                            showSuccess('Missing documents list copied to clipboard')
                          } catch (err) {
                            showError((err instanceof Error && err.message) || 'Failed to copy')
                          }
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 16px',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: 'transparent',
                          border: 'none',
                          borderTop: '1px solid var(--glass-border-color)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        <Copy size={16} /> Copy Missing Documents
                      </button>
                    </div>
                  </>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setShowActionsMenu(!showActionsMenu)}
                  className="btn-secondary"
                  aria-expanded={showActionsMenu}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    fontSize: '0.82rem'
                  }}
                >
                  <MoreHorizontal size={16} /> Actions
                </button>
                {showActionsMenu && (
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                      onClick={() => setShowActionsMenu(false)}
                    />
                    <div className="drop-menu" onClick={() => setShowActionsMenu(false)}>
                      <button onClick={copyVesselDetails}>
                        <Copy size={16} /> Copy details
                      </button>
                      {hasPermission('vessels:edit') && hasPermission('assureds:manage') && (
                        <button
                          onClick={() => setShowSold(true)}
                          title="Record a sale: date, new name, new owners, and what happens on the policies"
                        >
                          <ArrowRightLeft size={16} /> Vessel sold
                        </button>
                      )}
                      {lastSale &&
                        hasPermission('vessels:edit') &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() => setUndoSale(lastSale.id)}
                            title="Recorded by mistake: the name, the owners and the policies go back"
                          >
                            <RotateCcw size={16} /> Undo the sale recorded on{' '}
                            {formatDate(lastSale.on)}
                          </button>
                        )}
                      <button onClick={handleToggleVesselActive}>
                        {vesselActive ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
                        {vesselActive ? 'Set inactive' : 'Set active'}
                      </button>
                      {user?.role === 'admin' ? (
                        <button onClick={handleDeleteVessel} className="danger">
                          <Trash size={16} /> Delete vessel
                        </button>
                      ) : (
                        <button
                          title="Only an administrator deletes a vessel: they get your message"
                          onClick={() => void handleAskDelete()}
                        >
                          <Trash size={16} /> Ask to delete it...
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
              {hasPermission('quotations:create') && onNavigateToQuotation && (
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={openNewQuoteMenu}
                    disabled={creatingQuote}
                    className="btn-primary"
                    aria-expanded={showNewQuoteMenu}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 14px',
                      fontSize: '0.82rem'
                    }}
                  >
                    {creatingQuote ? <Loader2 size={15} className="spinner" /> : <Plus size={15} />}
                    New quotation
                  </button>
                  {showNewQuoteMenu && (
                    <>
                      <div
                        style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                        onClick={() => setShowNewQuoteMenu(false)}
                      />
                      <div
                        role="menu"
                        style={{
                          position: 'absolute',
                          top: '100%',
                          right: 0,
                          marginTop: '4px',
                          zIndex: 100,
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--glass-border-color)',
                          borderRadius: '10px',
                          padding: '6px',
                          minWidth: '180px',
                          boxShadow: 'var(--shadow-lg)'
                        }}
                      >
                        {quoteTypes.length === 0 && (
                          <div style={{ padding: '8px 12px', color: 'var(--text-secondary)' }}>
                            Loading…
                          </div>
                        )}
                        {quoteTypes.map((qt) => (
                          <button
                            key={qt.id}
                            role="menuitem"
                            onClick={() => handleNewQuotation(qt.id)}
                            className="hover-effect"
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
                              fontSize: '0.85rem',
                              textAlign: 'left'
                            }}
                          >
                            <TypeChip code={qt.code} name={qt.name} />
                            {qt.name}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {!isEditing && summaryFor === vessel.id && surveyFacts && (
          <VesselSummary
            policies={dynamicPolicies}
            docs={docCounts}
            {...surveyFacts}
            onOpen={setDetailView}
          />
        )}
      </header>

      {/* Tabs and their content, with the notes panel beside them */}
      <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Section navigation tabs */}
          <div
            role="tablist"
            aria-label="Vessel sections"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '4px',
              borderBottom: '1px solid var(--glass-border-color)',
              marginBottom: '16px',
              alignItems: 'center'
            }}
          >
            {(
              [
                'documents',
                'assureds',
                'surveys',
                'quotations',
                'policies',
                'payments',
                'timeline'
              ] as const
            ).map((view) => (
              <button
                key={view}
                role="tab"
                aria-selected={detailView === view}
                onClick={() => {
                  setDetailView(view)
                  if (view === 'policies' || view === 'surveys') loadDynamicPolicies()
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 14px',
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 0,
                  borderBottom:
                    detailView === view
                      ? '2px solid var(--accent-primary)'
                      : '2px solid transparent',
                  marginBottom: '-1px',
                  color: detailView === view ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: detailView === view ? 600 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  transition: 'var(--transition)'
                }}
              >
                {view === 'documents' && <FileText size={16} />}
                {view === 'assureds' && <Users size={16} />}
                {view === 'surveys' && <ClipboardList size={16} />}
                {view === 'policies' && <Shield size={16} />}
                {view === 'quotations' && <Hash size={16} />}
                {view === 'payments' && <Receipt size={16} />}
                {view === 'timeline' && <Clock size={16} />}
                {view === 'assureds'
                  ? 'Assured'
                  : view === 'timeline'
                    ? 'Activity'
                    : view.charAt(0).toUpperCase() + view.slice(1)}
                {(() => {
                  const st = view in tabStatus ? tabStatus[view as keyof typeof tabStatus] : null
                  return st ? (
                    <span
                      className="tab-count"
                      title={st.title}
                      style={
                        st.color
                          ? {
                              color: st.color,
                              background: `color-mix(in srgb, ${st.color} 15%, transparent)`
                            }
                          : undefined
                      }
                    >
                      {st.count}
                    </span>
                  ) : null
                })()}
              </button>
            ))}
            {detailView === 'documents' && (
              <div
                style={{ marginLeft: 'auto', display: 'flex', gap: '8px', alignItems: 'center' }}
              >
                {hasPermission('documents:upload') && (
                  <button
                    onClick={toggleFiling}
                    aria-pressed={showFiling}
                    title={
                      showFiling
                        ? 'Hide the bar for filing several files at once'
                        : 'File several files at once (drop them or choose them)'
                    }
                    style={{
                      marginBottom: '2px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 12px',
                      background: showFiling
                        ? 'rgba(var(--accent-primary-rgb), 0.1)'
                        : 'var(--bg-card)',
                      border: showFiling
                        ? '1px solid var(--accent-primary)'
                        : '1px solid var(--glass-border-color)',
                      borderRadius: '8px',
                      color: showFiling ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Upload size={15} />
                    File documents
                  </button>
                )}
                <button
                  onClick={async () => {
                    // Load associated entity IDs for combined remap
                    try {
                      const assureds = await window.api.getVesselAssureds(vessel.id)
                      const eIds = (Array.isArray(assureds) ? assureds : [])
                        .map((a) => a.entityId)
                        .filter(Boolean)
                      setRemapEntityIds([...new Set(eIds)])
                    } catch {
                      setRemapEntityIds([])
                    }
                    setShowRemapModal(true)
                  }}
                  title="Remap file paths for this vessel and its entities"
                  style={{
                    marginBottom: '2px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border-color)',
                    borderRadius: '8px',
                    color: 'var(--text-secondary)',
                    fontSize: '0.8rem',
                    cursor: 'pointer'
                  }}
                >
                  <FolderSearch size={15} />
                  Remap Files
                </button>
              </div>
            )}
            {(detailView === 'documents' || detailView === 'policies') && (
              <button
                onClick={() => setShowFolders(true)}
                title="The folders where this vessel's documents and policies are filed"
                style={{
                  marginLeft: detailView === 'documents' ? 0 : 'auto',
                  marginBottom: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border-color)',
                  borderRadius: '8px',
                  color: 'var(--text-secondary)',
                  fontSize: '0.8rem',
                  cursor: 'pointer'
                }}
              >
                <FolderOpen size={15} />
                Folders
              </button>
            )}
            {notesBeside && (
              <button
                onClick={toggleSidePanel}
                aria-pressed={showSidePanel}
                title={showSidePanel ? 'Hide the notes' : 'Show the notes beside the page'}
                style={{
                  marginLeft: detailView === 'documents' || detailView === 'policies' ? 0 : 'auto',
                  marginBottom: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--glass-border-color)',
                  borderRadius: '8px',
                  color: 'var(--text-secondary)',
                  fontSize: '0.8rem',
                  cursor: 'pointer'
                }}
              >
                <MessageSquare size={15} />
                {showSidePanel ? 'Hide notes' : 'Show notes'}
              </button>
            )}
          </div>

          {docDatesRequest && (
            <DocumentDatesModal
              request={docDatesRequest}
              onClose={() => setDocDatesRequest(null)}
              onSaved={loadDocuments}
            />
          )}
          {docHistoryFor && (
            <DocumentHistoryModal
              documentName={docHistoryFor.name}
              entries={docHistory.filter((h) => h.documentTypeId === docHistoryFor.id)}
              canRestore={hasPermission('documents:upload')}
              onClose={() => setDocHistoryFor(null)}
              onRestored={loadDocuments}
            />
          )}
          {detailView === 'documents' && showFiling && hasPermission('documents:upload') && (
            <DocumentFiling vessel={vessel} onFiled={loadDocuments} />
          )}
          {detailView === 'documents' && (
            <>
              {/* Status filter (same rule as the Compliance Center) */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
                {(
                  [
                    ['all', 'All'],
                    ['attention', 'Needs attention'],
                    ['missing', 'Missing'],
                    ['expired', 'Expired'],
                    ['expiring', 'Expiring'],
                    ['compliant', 'Compliant']
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    className={docTableFilter === key ? 'chip active' : 'chip'}
                    aria-pressed={docTableFilter === key}
                    onClick={() => setDocTableFilter(key)}
                  >
                    {label}
                    {key !== 'all' && (
                      <span className="chip-count">
                        {docStatuses.filter((x) => docStatusMatches(key, x)).length}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <TableWrap>
                <table className="data-table data-table-tight">
                  <caption className="sr-only">Document compliance</caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          Document Name
                          <button
                            onClick={() => setShowAddCustomDoc(!showAddCustomDoc)}
                            style={{
                              background: 'var(--accent-tint)',
                              border: '1px solid rgba(var(--accent-primary-rgb), 0.3)',
                              borderRadius: '6px',
                              padding: '3px 8px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              color: 'var(--accent-primary)',
                              fontSize: '0.75rem',
                              fontWeight: '600'
                            }}
                            title="Add custom document type"
                          >
                            <Plus size={14} />
                            Custom
                          </button>
                        </div>
                      </th>
                      <th data-drop="1" scope="col">
                        Requirement
                      </th>
                      <th scope="col">File Status</th>
                      <th data-drop="2" scope="col" style={{ minWidth: '126px' }}>
                        Date of Receipt
                      </th>
                      <th scope="col" style={{ minWidth: '126px' }}>
                        Expiry Date
                      </th>
                      <th scope="col" style={{ textAlign: 'right' }}>
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {docTypes.map((type) => {
                      const docsForType = vesselDocs.filter((d) => d.documentTypeId === type.id)
                      const doc = docsForType[0]
                      const extraDocs = docsForType.slice(1)
                      const isRequired = doc ? doc.required : type.required || false
                      if (!docStatusMatches(docTableFilter, docTypeStatus(type))) return null

                      const renderDocRow = (
                        rowDoc: VesselDocument | undefined,
                        rowType: DocumentType,
                        isExtra: boolean,
                        key: string
                      ): React.JSX.Element => {
                        const rowHasFile = !!rowDoc?.filePath
                        // A copy has its own row: typed dates are kept and saved per row
                        const rowKey = rowDoc?.id || rowType.id
                        const rowExists = fileStatus[rowType.id]
                        // Determine left border color based on document status
                        const getRowBorderColor = (): string => {
                          if (isExtra) return 'transparent'
                          if (isRequired && (!rowHasFile || !rowExists)) return 'var(--danger)' // missing
                          if (rowDoc?.expiryDate) {
                            const exp = new Date(rowDoc.expiryDate)
                            const now = new Date()
                            if (exp < now) return 'var(--danger)' // expired
                            const soon = new Date()
                            soon.setDate(soon.getDate() + 30)
                            if (exp < soon) return 'var(--warning)' // expiring soon
                          }
                          return 'transparent' // compliant
                        }

                        return (
                          <tr
                            key={key}
                            style={{
                              borderLeft: `4px solid ${getRowBorderColor()}`,
                              background:
                                dragOverId === rowType.id
                                  ? 'rgba(var(--accent-primary-rgb), 0.2)'
                                  : isRequired && !rowHasFile && !isExtra
                                    ? 'rgba(255, 77, 77, 0.1)'
                                    : 'transparent',
                              outline:
                                dragOverId === rowType.id
                                  ? '2px dashed var(--accent-primary)'
                                  : 'none',
                              outlineOffset: '-2px',
                              transition: 'all 0.2s ease',
                              cursor: dragOverId === rowType.id ? 'copy' : 'default'
                            }}
                            onDragOver={(e) => handleDragOver(e, rowType.id)}
                            onDragEnter={(e) => handleDragEnter(e, rowType.id)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) => handleDrop(e, rowType.id)}
                          >
                            <td>
                              <div
                                style={{
                                  fontWeight: isExtra ? '400' : '600',
                                  paddingLeft: isExtra ? '20px' : '0',
                                  color: isExtra ? 'var(--text-secondary)' : 'inherit',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  flexWrap: 'wrap'
                                }}
                              >
                                {isExtra ? `${rowType.name} (copy)` : rowType.name}
                                {rowHasFile && (
                                  <DocExpiryBadge
                                    expiryDate={rowDoc?.expiryDate}
                                    isLight={isLight}
                                  />
                                )}
                              </div>
                            </td>
                            <td>
                              {!isExtra && (
                                <button
                                  onClick={() => handleToggleRequired(rowType.id)}
                                  style={{
                                    background: isRequired
                                      ? 'rgba(128, 128, 128, 0.1)'
                                      : 'transparent',
                                    border: '1px solid var(--table-border)',
                                    padding: '4px 8px',
                                    borderRadius: '20px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    color: 'var(--text-secondary)',
                                    fontSize: '0.75rem',
                                    cursor: 'pointer'
                                  }}
                                  title="Toggle Mandatory"
                                >
                                  {isRequired ? 'Mandatory' : 'Optional'}
                                </button>
                              )}
                            </td>
                            <td>
                              {rowHasFile ? (
                                isExtra || rowExists ? (
                                  <div
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      padding: '4px 10px',
                                      borderRadius: '6px',
                                      fontSize: '0.75rem',
                                      fontWeight: '600',
                                      background: isLight
                                        ? 'rgba(0, 140, 70, 0.12)'
                                        : 'rgba(0, 255, 136, 0.1)',
                                      border: isLight
                                        ? '1px solid rgba(0, 140, 70, 0.35)'
                                        : '1px solid rgba(0, 255, 136, 0.3)',
                                      color: 'var(--success)',
                                      textTransform: 'uppercase'
                                    }}
                                  >
                                    <CheckCircle size={14} />
                                    LINKED
                                  </div>
                                ) : (
                                  <div
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      padding: '4px 10px',
                                      borderRadius: '6px',
                                      fontSize: '0.75rem',
                                      fontWeight: '600',
                                      background: isLight
                                        ? 'rgba(200, 0, 0, 0.12)'
                                        : 'rgba(255, 77, 77, 0.1)',
                                      border: isLight
                                        ? '1px solid rgba(200, 0, 0, 0.35)'
                                        : '1px solid rgba(255, 77, 77, 0.3)',
                                      color: 'var(--danger)',
                                      textTransform: 'uppercase'
                                    }}
                                  >
                                    <AlertCircle size={14} />
                                    MISSING
                                  </div>
                                )
                              ) : hasPermission('documents:upload') ? (
                                <button
                                  onClick={() => handleClickUpload(rowType.id)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '4px 10px',
                                    borderRadius: '6px',
                                    fontSize: '0.75rem',
                                    fontWeight: '500',
                                    background: 'rgba(var(--accent-primary-rgb), 0.05)',
                                    border: '1px dashed rgba(var(--accent-primary-rgb), 0.3)',
                                    color: 'var(--accent-primary)',
                                    textTransform: 'uppercase',
                                    cursor: 'pointer'
                                  }}
                                  title="Click to browse or drag a file here"
                                >
                                  <Upload size={14} />
                                  UPLOAD FILE
                                </button>
                              ) : null}
                            </td>
                            <td>
                              {rowHasFile ? (
                                <DateInput
                                  title="Click to change received date"
                                  value={
                                    editingReceived[rowKey] !== undefined
                                      ? editingReceived[rowKey]
                                      : rowDoc?.receivedDate?.split('T')[0] || ''
                                  }
                                  onFocus={() =>
                                    setEditingReceived((prev) => ({
                                      ...prev,
                                      [rowKey]: rowDoc?.receivedDate?.split('T')[0] || ''
                                    }))
                                  }
                                  onChange={(e) =>
                                    setEditingReceived((prev) => ({
                                      ...prev,
                                      [rowKey]: e.target.value
                                    }))
                                  }
                                  onBlur={async (e) => {
                                    const val = e.target.value
                                    setEditingReceived((prev) => {
                                      const n = { ...prev }
                                      delete n[rowKey]
                                      return n
                                    })
                                    if (val) {
                                      await saveDocReceived(vessel.id, rowType.id, val, rowDoc)
                                      loadDocuments()
                                    }
                                  }}
                                  min="1900-01-01"
                                  max="2100-12-31"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.85rem',
                                    background: 'var(--input-bg)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--input-border)',
                                    colorScheme: isLight ? ('light' as const) : ('dark' as const)
                                  }}
                                />
                              ) : (
                                <span
                                  style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}
                                >
                                  -
                                </span>
                              )}
                            </td>
                            <td>
                              {rowType.annualRenewal ? (
                                rowHasFile ? (
                                  (() => {
                                    const piExpiry =
                                      resolveEffectivePolicyExpiry(dynamicPolicies) ||
                                      vessel.policyExpiryDate
                                    return piExpiry ? (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '6px'
                                        }}
                                      >
                                        <Calendar size={14} color="var(--text-secondary)" />
                                        <span
                                          style={{
                                            fontSize: '0.85rem',
                                            color: 'var(--text-secondary)'
                                          }}
                                        >
                                          Expires with P&I ·{' '}
                                          <span
                                            style={{
                                              color: 'var(--text-primary)',
                                              fontWeight: '500'
                                            }}
                                          >
                                            {formatDate(piExpiry)}
                                          </span>
                                        </span>
                                      </div>
                                    ) : rowDoc?.expiryDate ? (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '6px'
                                        }}
                                      >
                                        <DateInput
                                          value={
                                            editingExpiry[rowKey] !== undefined
                                              ? editingExpiry[rowKey]
                                              : rowDoc.expiryDate || ''
                                          }
                                          onFocus={() =>
                                            setEditingExpiry((prev) => ({
                                              ...prev,
                                              [rowKey]: rowDoc.expiryDate || ''
                                            }))
                                          }
                                          onChange={(e) =>
                                            setEditingExpiry((prev) => ({
                                              ...prev,
                                              [rowKey]: e.target.value
                                            }))
                                          }
                                          onBlur={async (e) => {
                                            const val = e.target.value
                                            setEditingExpiry((prev) => {
                                              const n = { ...prev }
                                              delete n[rowKey]
                                              return n
                                            })
                                            await saveDocExpiry(
                                              vessel.id,
                                              rowType.id,
                                              val || null,
                                              rowDoc
                                            )
                                            loadDocuments()
                                          }}
                                          min="1900-01-01"
                                          max="2100-12-31"
                                          style={{
                                            padding: '4px 8px',
                                            borderRadius: '4px',
                                            fontSize: '0.85rem',
                                            background: 'var(--input-bg)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--input-border)',
                                            colorScheme: isLight
                                              ? ('light' as const)
                                              : ('dark' as const)
                                          }}
                                        />
                                      </div>
                                    ) : (
                                      <span
                                        style={{
                                          fontSize: '0.75rem',
                                          color: 'var(--text-secondary)',
                                          fontStyle: 'italic'
                                        }}
                                      >
                                        Annual — P&I date not set
                                      </span>
                                    )
                                  })()
                                ) : (
                                  <span
                                    style={{
                                      fontSize: '0.75rem',
                                      color: 'var(--text-secondary)',
                                      fontStyle: 'italic'
                                    }}
                                  >
                                    Annual (P&I)
                                  </span>
                                )
                              ) : !rowHasFile ? (
                                <span
                                  style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}
                                >
                                  -
                                </span>
                              ) : !rowDoc?.expiryDate || rowDoc.expiryDate === '0000-00-00' ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <DateInput
                                    placeholder="Set expiry"
                                    value={
                                      editingExpiry[rowKey] !== undefined
                                        ? editingExpiry[rowKey]
                                        : ''
                                    }
                                    onFocus={() =>
                                      setEditingExpiry((prev) => ({ ...prev, [rowKey]: '' }))
                                    }
                                    onChange={(e) =>
                                      setEditingExpiry((prev) => ({
                                        ...prev,
                                        [rowKey]: e.target.value
                                      }))
                                    }
                                    onBlur={async (e) => {
                                      const val = e.target.value
                                      setEditingExpiry((prev) => {
                                        const n = { ...prev }
                                        delete n[rowKey]
                                        return n
                                      })
                                      if (val) {
                                        await handleUpdateExpiry(rowType.id, val, rowDoc)
                                      }
                                    }}
                                    min="1900-01-01"
                                    max="2100-12-31"
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: '4px',
                                      fontSize: '0.85rem',
                                      background: 'var(--input-bg)',
                                      color: 'var(--text-primary)',
                                      border: '1px solid var(--input-border)',
                                      colorScheme: isLight ? ('light' as const) : ('dark' as const)
                                    }}
                                    aria-label={`Expiry date for ${rowType.name}`}
                                  />
                                </div>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <DateInput
                                    value={
                                      editingExpiry[rowKey] !== undefined
                                        ? editingExpiry[rowKey]
                                        : rowDoc?.expiryDate || ''
                                    }
                                    onFocus={() =>
                                      setEditingExpiry((prev) => ({
                                        ...prev,
                                        [rowKey]: rowDoc?.expiryDate || ''
                                      }))
                                    }
                                    onChange={(e) =>
                                      setEditingExpiry((prev) => ({
                                        ...prev,
                                        [rowKey]: e.target.value
                                      }))
                                    }
                                    onBlur={async (e) => {
                                      const val = e.target.value
                                      setEditingExpiry((prev) => {
                                        const n = { ...prev }
                                        delete n[rowKey]
                                        return n
                                      })
                                      await saveDocExpiry(
                                        vessel.id,
                                        rowType.id,
                                        val || null,
                                        rowDoc
                                      )
                                      loadDocuments()
                                    }}
                                    min="1900-01-01"
                                    max="2100-12-31"
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: '4px',
                                      fontSize: '0.85rem',
                                      background: 'var(--input-bg)',
                                      color: 'var(--text-primary)',
                                      border: '1px solid var(--input-border)',
                                      colorScheme: isLight ? ('light' as const) : ('dark' as const)
                                    }}
                                    aria-label={`Expiry date for ${rowType.name}`}
                                  />
                                  <button
                                    title="Clear expiry date"
                                    onClick={async () => {
                                      await saveDocExpiry(vessel.id, rowType.id, null, rowDoc)
                                      loadDocuments()
                                    }}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      width: '18px',
                                      height: '18px',
                                      padding: 0,
                                      borderRadius: '50%',
                                      border: 'none',
                                      background: 'transparent',
                                      color: 'var(--text-secondary)',
                                      cursor: 'pointer',
                                      flexShrink: 0
                                    }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div
                                style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}
                              >
                                {!isExtra &&
                                  docHistory.some((h) => h.documentTypeId === rowType.id) && (
                                    <button
                                      onClick={() =>
                                        setDocHistoryFor({ id: rowType.id, name: rowType.name })
                                      }
                                      className="btn-secondary"
                                      style={{ padding: '6px' }}
                                      title="Earlier files of this document"
                                      aria-label="Earlier files"
                                    >
                                      <History size={18} />
                                    </button>
                                  )}
                                {rowHasFile && (
                                  <>
                                    <button
                                      onClick={() => openFile(rowDoc!.filePath)}
                                      className="btn-secondary"
                                      style={{ padding: '6px' }}
                                      title="View File"
                                      aria-label="View file"
                                    >
                                      <Eye size={18} />
                                    </button>
                                    {!isExtra && hasPermission('documents:upload') && (
                                      <button
                                        onClick={() => handleClickUpload(rowType.id)}
                                        className="btn-secondary"
                                        style={{ padding: '6px' }}
                                        title="Replace with a newer file"
                                        aria-label="Replace file"
                                      >
                                        <Upload size={18} />
                                      </button>
                                    )}
                                    <button
                                      onClick={() =>
                                        window.api.shellShowItemInFolder(rowDoc!.filePath)
                                      }
                                      className="btn-secondary"
                                      style={{ padding: '6px' }}
                                      title="Open file location"
                                      aria-label="Open file location"
                                    >
                                      <FolderOpen size={18} />
                                    </button>
                                    {isExtra ? (
                                      <button
                                        onClick={() => handleDeleteDocById(rowDoc!)}
                                        className="btn-secondary"
                                        style={{ padding: '6px', color: 'var(--danger)' }}
                                        title="Remove Document"
                                        aria-label="Remove document"
                                      >
                                        <Trash2 size={18} />
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => handleDeleteDoc(rowDoc!)}
                                        className="btn-secondary"
                                        style={{ padding: '6px', color: 'var(--danger)' }}
                                        title="Unlink File"
                                        aria-label="Unlink file"
                                      >
                                        <Trash2 size={18} />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      }

                      return [
                        renderDocRow(doc, type, false, type.id),
                        ...extraDocs.map((ed) => renderDocRow(ed, type, true, ed.id!))
                      ]
                    })}
                    {customDocTypes.map((customType) => {
                      if (!docStatusMatches(docTableFilter, customDocStatus(customType)))
                        return null
                      const doc = vesselDocs.find((d) => d.documentTypeId === customType.id)
                      const rowHasFile = !!doc?.filePath
                      const rowExists = fileStatus[customType.id]

                      return (
                        <tr
                          key={customType.id}
                          style={{
                            background:
                              dragOverId === customType.id
                                ? 'rgba(var(--accent-primary-rgb), 0.2)'
                                : !rowHasFile
                                  ? 'rgba(255, 77, 77, 0.05)'
                                  : 'transparent',
                            outline:
                              dragOverId === customType.id
                                ? '2px dashed var(--accent-primary)'
                                : 'none',
                            outlineOffset: '-2px',
                            transition: 'all 0.2s ease',
                            cursor: dragOverId === customType.id ? 'copy' : 'default'
                          }}
                          onDragOver={(e) => handleDragOver(e, customType.id)}
                          onDragEnter={(e) => handleDragEnter(e, customType.id)}
                          onDragLeave={handleDragLeave}
                          onDrop={(e) => handleDrop(e, customType.id)}
                        >
                          <td>
                            <div
                              style={{
                                fontWeight: '600',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              {customType.name}
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  background: isLight
                                    ? 'rgba(59, 130, 246, 0.1)'
                                    : 'rgba(59, 130, 246, 0.2)',
                                  color: 'var(--info)',
                                  fontWeight: '500'
                                }}
                              >
                                Custom
                              </span>
                              {rowHasFile && (
                                <DocExpiryBadge expiryDate={doc?.expiryDate} isLight={isLight} />
                              )}
                            </div>
                          </td>
                          <td>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              CUSTOM
                            </span>
                          </td>
                          <td>
                            {rowHasFile ? (
                              rowExists ? (
                                <div
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '4px 10px',
                                    borderRadius: '6px',
                                    fontSize: '0.75rem',
                                    fontWeight: '600',
                                    background: isLight
                                      ? 'rgba(0, 140, 70, 0.12)'
                                      : 'rgba(0, 255, 136, 0.1)',
                                    border: isLight
                                      ? '1px solid rgba(0, 140, 70, 0.35)'
                                      : '1px solid rgba(0, 255, 136, 0.3)',
                                    color: 'var(--success)',
                                    textTransform: 'uppercase'
                                  }}
                                >
                                  <CheckCircle size={14} />
                                  LINKED
                                </div>
                              ) : (
                                <div
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '4px 10px',
                                    borderRadius: '6px',
                                    fontSize: '0.75rem',
                                    fontWeight: '600',
                                    background: isLight
                                      ? 'rgba(200, 0, 0, 0.12)'
                                      : 'rgba(255, 77, 77, 0.1)',
                                    border: isLight
                                      ? '1px solid rgba(200, 0, 0, 0.35)'
                                      : '1px solid rgba(255, 77, 77, 0.3)',
                                    color: 'var(--danger)',
                                    textTransform: 'uppercase'
                                  }}
                                >
                                  <AlertCircle size={14} />
                                  MISSING
                                </div>
                              )
                            ) : hasPermission('documents:upload') ? (
                              <button
                                onClick={() => handleClickUpload(customType.id)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  fontSize: '0.75rem',
                                  fontWeight: '500',
                                  background: 'rgba(var(--accent-primary-rgb), 0.05)',
                                  border: '1px dashed rgba(var(--accent-primary-rgb), 0.3)',
                                  color: 'var(--accent-primary)',
                                  textTransform: 'uppercase',
                                  cursor: 'pointer'
                                }}
                                title="Click to browse or drag a file here"
                              >
                                <Upload size={14} />
                                UPLOAD FILE
                              </button>
                            ) : null}
                          </td>
                          <td>
                            {rowHasFile ? (
                              <DateInput
                                title="Click to change received date"
                                value={
                                  editingReceived[customType.id] !== undefined
                                    ? editingReceived[customType.id]
                                    : doc?.receivedDate?.split('T')[0] || ''
                                }
                                onFocus={() =>
                                  setEditingReceived((prev) => ({
                                    ...prev,
                                    [customType.id]: doc?.receivedDate?.split('T')[0] || ''
                                  }))
                                }
                                onChange={(e) =>
                                  setEditingReceived((prev) => ({
                                    ...prev,
                                    [customType.id]: e.target.value
                                  }))
                                }
                                onBlur={async (e) => {
                                  const val = e.target.value
                                  setEditingReceived((prev) => {
                                    const n = { ...prev }
                                    delete n[customType.id]
                                    return n
                                  })
                                  if (val) {
                                    await saveDocReceived(vessel.id, customType.id, val, doc)
                                    loadDocuments()
                                  }
                                }}
                                min="1900-01-01"
                                max="2100-12-31"
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '4px',
                                  fontSize: '0.85rem',
                                  background: 'var(--input-bg)',
                                  color: 'var(--text-primary)',
                                  border: '1px solid var(--input-border)',
                                  colorScheme: isLight ? ('light' as const) : ('dark' as const)
                                }}
                              />
                            ) : (
                              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                -
                              </span>
                            )}
                          </td>
                          <td>
                            {!rowHasFile ? (
                              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                -
                              </span>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <DateInput
                                  value={
                                    editingExpiry[customType.id] !== undefined
                                      ? editingExpiry[customType.id]
                                      : doc?.expiryDate || ''
                                  }
                                  onFocus={() =>
                                    setEditingExpiry((prev) => ({
                                      ...prev,
                                      [customType.id]: doc?.expiryDate || ''
                                    }))
                                  }
                                  onChange={(e) =>
                                    setEditingExpiry((prev) => ({
                                      ...prev,
                                      [customType.id]: e.target.value
                                    }))
                                  }
                                  onBlur={async (e) => {
                                    const val = e.target.value
                                    setEditingExpiry((prev) => {
                                      const n = { ...prev }
                                      delete n[customType.id]
                                      return n
                                    })
                                    await saveDocExpiry(vessel.id, customType.id, val || null, doc)
                                    loadDocuments()
                                  }}
                                  min="1900-01-01"
                                  max="2100-12-31"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.85rem',
                                    background: 'var(--input-bg)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--input-border)',
                                    colorScheme: isLight ? ('light' as const) : ('dark' as const)
                                  }}
                                  aria-label={`Expiry date for ${customType.name}`}
                                />
                                {doc?.expiryDate && doc.expiryDate !== '0000-00-00' && (
                                  <button
                                    title="Clear expiry date"
                                    onClick={async () => {
                                      await saveDocExpiry(vessel.id, customType.id, null, doc)
                                      loadDocuments()
                                    }}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      width: '18px',
                                      height: '18px',
                                      padding: 0,
                                      borderRadius: '50%',
                                      border: 'none',
                                      background: 'transparent',
                                      color: 'var(--text-secondary)',
                                      cursor: 'pointer',
                                      flexShrink: 0
                                    }}
                                  >
                                    <X size={12} />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div
                              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}
                            >
                              {docHistory.some((h) => h.documentTypeId === customType.id) && (
                                <button
                                  onClick={() =>
                                    setDocHistoryFor({ id: customType.id, name: customType.name })
                                  }
                                  className="btn-secondary"
                                  style={{ padding: '6px' }}
                                  title="Earlier files of this document"
                                  aria-label="Earlier files"
                                >
                                  <History size={18} />
                                </button>
                              )}
                              {rowHasFile && (
                                <>
                                  <button
                                    onClick={() => openFile(doc!.filePath)}
                                    className="btn-secondary"
                                    style={{ padding: '6px' }}
                                    title="View File"
                                    aria-label="View file"
                                  >
                                    <Eye size={18} />
                                  </button>
                                  {hasPermission('documents:upload') && (
                                    <button
                                      onClick={() => handleClickUpload(customType.id)}
                                      className="btn-secondary"
                                      style={{ padding: '6px' }}
                                      title="Replace with a newer file"
                                      aria-label="Replace file"
                                    >
                                      <Upload size={18} />
                                    </button>
                                  )}
                                  <button
                                    onClick={() => window.api.shellShowItemInFolder(doc!.filePath)}
                                    className="btn-secondary"
                                    style={{ padding: '6px' }}
                                    title="Open file location"
                                    aria-label="Open file location"
                                  >
                                    <FolderOpen size={18} />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteDoc(doc!)}
                                    className="btn-secondary"
                                    style={{ padding: '6px', color: 'var(--danger)' }}
                                    title="Unlink File"
                                    aria-label="Unlink file"
                                  >
                                    <Trash2 size={18} />
                                  </button>
                                </>
                              )}
                              <button
                                onClick={() => handleDeleteCustomDocType(customType)}
                                className="btn-secondary"
                                style={{ padding: '6px', color: 'var(--danger)' }}
                                title="Remove custom document type"
                                aria-label="Remove custom document type"
                              >
                                <X size={18} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {showAddCustomDoc && (
                      <tr
                        style={{
                          background: isLight
                            ? 'rgba(59, 130, 246, 0.05)'
                            : 'rgba(59, 130, 246, 0.1)'
                        }}
                      >
                        <td colSpan={6}>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault()
                              handleAddCustomDocType()
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '12px' }}
                          >
                            <input
                              type="text"
                              value={newCustomDocName}
                              onChange={(e) => setNewCustomDocName(e.target.value)}
                              placeholder="Custom document type name..."
                              style={{
                                flex: 1,
                                padding: '6px 12px',
                                borderRadius: '6px',
                                fontSize: '0.85rem'
                              }}
                              autoFocus
                              aria-label="Custom document type name"
                            />
                            <button
                              type="submit"
                              className="btn-primary"
                              style={{ padding: '6px 16px', fontSize: '0.85rem' }}
                              disabled={!newCustomDocName.trim()}
                              title={!newCustomDocName.trim() ? 'Type a name first' : undefined}
                            >
                              Add
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '6px 12px', fontSize: '0.85rem' }}
                              onClick={() => {
                                setShowAddCustomDoc(false)
                                setNewCustomDocName('')
                              }}
                            >
                              Cancel
                            </button>
                          </form>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </TableWrap>
            </>
          )}

          {detailView === 'assureds' && (
            <AssuredManager
              key={assuredKey}
              vessel={vessel}
              onPanelOpenChange={setAssuredPanelOpen}
            />
          )}

          {detailView === 'surveys' && (
            <ConditionSurveyManager vessel={vessel} initialSurveyId={initialSurveyId} />
          )}

          {askRename && (
            <RenameVesselModal
              from={vessel.name}
              to={editName}
              onCancel={() => setAskRename(false)}
              onConfirm={(change) => {
                setAskRename(false)
                void saveVesselDetails(change)
              }}
            />
          )}
          {showFormerNames && (
            <FormerNamesModal
              history={nameHistory}
              onError={showError}
              onClose={() => setShowFormerNames(false)}
              onChanged={() => {
                window.api
                  .getVesselNameHistory(vessel.id)
                  .then((h) => {
                    const list = asArray<VesselNameHistory>(h)
                    setNameHistory(list)
                    if (list.length === 0) setShowFormerNames(false)
                  })
                  .catch(() => {})
              }}
            />
          )}
          {undoSale && (
            <PutBack
              target={{ logId: undoSale }}
              onClose={() => setUndoSale(null)}
              onDone={() => {
                setUndoSale(null)
                afterSale()
              }}
            />
          )}
          {showSold && (
            <VesselSoldModal
              vesselId={vessel.id}
              vesselName={vessel.name}
              onClose={() => setShowSold(false)}
              onError={showError}
              onDone={(next) => {
                setShowSold(false)
                showSuccess('Sale recorded')
                if (next) setEndorse(next)
                afterSale()
              }}
            />
          )}
          {detailView === 'policies' && (
            <>
              <DynamicPoliciesView
                vesselId={vessel.id}
                showPolicyId={initialPolicyId}
                vesselName={vessel.name}
                imoNumber={vessel.imoNumber || null}
                nameHistory={nameHistory}
                dynamicPolicies={dynamicPolicies}
                isLight={isLight}
                onReload={() => {
                  void loadDynamicPolicies()
                  void refreshVessel()
                }}
                onEndorse={setEndorse}
                onVesselChanged={() => void refreshParticulars()}
                showSuccess={showSuccess}
                showError={showError}
              />

              {/* Section divider between policies and warranties */}
              <div
                style={{
                  margin: '32px 0 24px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                <div style={{ height: '1px', flex: 1, background: 'var(--glass-border-color)' }} />
                <span
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    letterSpacing: '1px',
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Survey Warranties
                </span>
                <div style={{ height: '1px', flex: 1, background: 'var(--glass-border-color)' }} />
              </div>

              <WarrantyManager
                vesselId={vessel.id}
                dynamicPolicies={dynamicPolicies}
                isLight={isLight}
              />
            </>
          )}

          {detailView === 'payments' && (
            <ReceiptManager vesselId={vessel.id} vesselName={vessel.name} embedded />
          )}

          {detailView === 'timeline' && <VesselTimeline vesselId={vessel.id} isLight={isLight} />}

          {detailView === 'quotations' && (
            <VesselQuotationsView
              vessel={vessel}
              onNavigateToQuotation={(qId) => {
                if (onNavigateToQuotation) onNavigateToQuotation(qId)
              }}
            />
          )}
        </div>
        {showSidePanel && !(detailView === 'assureds' && assuredPanelOpen) && (
          <VesselSidePanel
            vesselId={vessel.id}
            noteCount={vesselNoteCount}
            canAdd={hasPermission('vessels:edit')}
            onNoteAdded={() => setVesselNoteCount((c) => c + 1)}
            onOpenAllNotes={handleOpenVesselNotes}
          />
        )}
      </div>

      {activating && (
        <ReactivateVesselsModal
          vesselIds={[vessel.id]}
          title={`Set ${vessel.name} active?`}
          onClose={() => setActivating(false)}
          onConfirm={(ids) => applyVesselActive(true, ids)}
        />
      )}
      {confirmation.show && (
        <ConfirmationModal
          title={confirmation.title}
          message={confirmation.message}
          isDangerous={confirmation.isDangerous}
          onConfirm={confirmation.onConfirm}
          onCancel={() => setConfirmation((prev) => ({ ...prev, show: false }))}
        />
      )}

      {endorse && (
        <IssueEndorsement
          vesselId={vessel.id}
          start={endorse}
          onChanged={() => {
            loadDynamicPolicies()
            void refreshParticulars()
          }}
          onClose={() => setEndorse(null)}
        />
      )}

      {showFolders && <VesselFoldersModal vessel={vessel} onClose={() => setShowFolders(false)} />}
      {showRemapModal && (
        <RemapFilePathsModal
          vesselId={vessel.id}
          vesselName={vessel.name}
          includeEntityIds={remapEntityIds}
          onClose={() => {
            setShowRemapModal(false)
            setRemapEntityIds([])
          }}
        />
      )}

      {showAddFlagModal && (
        <Modal
          title="Add Flag State"
          onClose={() => setShowAddFlagModal(false)}
          width={420}
          guard
          footer={
            <>
              <button onClick={() => setShowAddFlagModal(false)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={handleAddFlag}
                disabled={!newFlagName.trim() || !newFlagIso3.trim()}
                title={
                  !newFlagName.trim() || !newFlagIso3.trim()
                    ? 'Type the name and the three-letter code first'
                    : undefined
                }
                className="btn-primary"
              >
                Add Flag State
              </button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Country" required span="all">
              <select
                value={newFlagIso3}
                onChange={(e) => {
                  const iso3 = e.target.value
                  setNewFlagIso3(iso3)
                  const country = countryNameToIso3.find((c) => c.iso3 === iso3)
                  setNewFlagName(country ? country.name : '')
                }}
                autoFocus
              >
                <option value="">Select a country...</option>
                {countryNameToIso3.map((c) => (
                  <option key={c.iso3} value={c.iso3}>
                    {c.name} ({c.iso3})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Address" span="all">
              <input
                value={newFlagAddress}
                onChange={(e) => setNewFlagAddress(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <Field label="Email" span="all">
              <input
                value={newFlagEmail}
                onChange={(e) => setNewFlagEmail(e.target.value)}
                placeholder="Optional"
              />
            </Field>
          </div>
        </Modal>
      )}

      {showPoliciesModal && (
        <Modal
          title="Assign Policy Types"
          onClose={() => setShowPoliciesModal(false)}
          width={400}
          footer={
            <button onClick={() => setShowPoliciesModal(false)} className="btn-secondary">
              Done
            </button>
          }
        >
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Toggle policy types for this vessel. Used by the Dynamic Address Book.
          </p>
          {allPolicyTypes.map((pt) => (
            <label
              key={pt.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px',
                borderRadius: '8px',
                cursor: 'pointer',
                marginBottom: '4px',
                background: assignedPolicyTypeIds.has(pt.id) ? 'var(--row-selected)' : 'transparent'
              }}
            >
              <input
                type="checkbox"
                checked={assignedPolicyTypeIds.has(pt.id)}
                onChange={() => handleTogglePolicy(pt.id)}
                style={{ accentColor: 'var(--accent-primary)' }}
              />
              <span>{pt.name}</span>
            </label>
          ))}
        </Modal>
      )}

      {showNotesModal && (
        <Modal
          title="Vessel Notes"
          icon={<MessageSquare size={18} />}
          onClose={() => setShowNotesModal(false)}
          width={520}
          guard
        >
          <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {vessel.name}
          </p>

          {/* New note input */}
          <div style={{ flexShrink: 0, marginBottom: '16px', position: 'relative' }}>
            <div style={{ position: 'relative' }}>
              <textarea
                value={newVesselNoteText}
                onChange={(e) => handleMentionCheck(e.target.value, 'new')}
                onKeyDown={(e) => {
                  if (mentionKeyDown(e)) return
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAddVesselNote()
                }}
                rows={3}
                placeholder="Add a note... (use @ to mention, Ctrl+Enter to submit)"
                style={{ width: '100%', resize: 'none', boxSizing: 'border-box' }}
              />
              {mentionTarget === 'new' && renderMentionDropdown()}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                onClick={handleAddVesselNote}
                disabled={vesselNotesSaving || !newVesselNoteText.trim()}
                title={!newVesselNoteText.trim() ? 'Type the note first' : undefined}
                className="btn-primary"
                style={{ padding: '6px 16px', fontSize: '0.85rem' }}
              >
                {vesselNotesSaving ? 'Saving...' : 'Add Note'}
              </button>
            </div>
          </div>

          {/* Notes thread */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {vesselNotesLoading ? (
              <p
                style={{
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  textAlign: 'center',
                  padding: '16px'
                }}
              >
                Loading...
              </p>
            ) : parentVesselNotes.length === 0 ? (
              <p
                style={{
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  textAlign: 'center',
                  padding: '16px',
                  fontStyle: 'italic'
                }}
              >
                No notes yet for this vessel.
              </p>
            ) : (
              parentVesselNotes.map((n) => (
                <div key={n.id}>
                  {/* Parent note */}
                  <div
                    style={{
                      background: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      borderLeft: '3px solid var(--accent-primary)'
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '6px'
                      }}
                    >
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          background: 'var(--accent-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.7rem',
                          fontWeight: '700',
                          color: '#fff',
                          flexShrink: 0
                        }}
                      >
                        {(n.createdByUsername || '?').charAt(0).toUpperCase()}
                      </div>
                      <span style={{ fontWeight: '600', fontSize: '0.85rem' }}>
                        {n.createdByUsername || 'Unknown'}
                      </span>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-secondary)',
                          marginLeft: 'auto'
                        }}
                      >
                        {formatDateTime(n.createdAt)}
                      </span>
                      <button
                        onClick={() => setReplyingToNoteId(replyingToNoteId === n.id ? null : n.id)}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--accent-primary)',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          padding: '2px 6px'
                        }}
                      >
                        Reply
                      </button>
                      {n.createdByUserId === user?.id && (
                        <button
                          onClick={() => handleDeleteVesselNote(n.id)}
                          title="Delete"
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--danger)',
                            display: 'flex',
                            padding: '2px',
                            flexShrink: 0
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.88rem',
                        whiteSpace: 'pre-wrap',
                        lineHeight: '1.5'
                      }}
                    >
                      {highlightMentions(n.note)}
                    </p>
                  </div>

                  {/* Replies */}
                  {(vesselRepliesMap.get(n.id) || []).map((reply) => (
                    <div
                      key={reply.id}
                      style={{
                        marginLeft: '24px',
                        marginTop: '6px',
                        background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                        borderRadius: '8px',
                        padding: '10px 12px',
                        borderLeft: '2px solid var(--glass-border-color)'
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          marginBottom: '4px'
                        }}
                      >
                        <div
                          style={{
                            width: '22px',
                            height: '22px',
                            borderRadius: '50%',
                            background: 'var(--accent-secondary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.7rem',
                            fontWeight: '700',
                            color: '#fff',
                            flexShrink: 0
                          }}
                        >
                          {(reply.createdByUsername || '?').charAt(0).toUpperCase()}
                        </div>
                        <span style={{ fontWeight: '600', fontSize: '0.82rem' }}>
                          {reply.createdByUsername || 'Unknown'}
                        </span>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            color: 'var(--text-secondary)',
                            marginLeft: 'auto'
                          }}
                        >
                          {formatDateTime(reply.createdAt)}
                        </span>
                        {reply.createdByUserId === user?.id && (
                          <button
                            onClick={() => handleDeleteVesselNote(reply.id)}
                            title="Delete"
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              color: 'var(--danger)',
                              display: 'flex',
                              padding: '2px',
                              flexShrink: 0
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      <p
                        style={{
                          margin: 0,
                          fontSize: '0.84rem',
                          whiteSpace: 'pre-wrap',
                          lineHeight: '1.4'
                        }}
                      >
                        {highlightMentions(reply.note)}
                      </p>
                    </div>
                  ))}

                  {/* Reply input */}
                  {replyingToNoteId === n.id && (
                    <div style={{ marginLeft: '24px', marginTop: '6px', position: 'relative' }}>
                      <div style={{ position: 'relative' }}>
                        <textarea
                          value={replyText}
                          onChange={(e) => handleMentionCheck(e.target.value, 'reply')}
                          onKeyDown={(e) => {
                            if (mentionKeyDown(e)) return
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAddReply(n.id)
                          }}
                          rows={2}
                          placeholder="Reply... (@ to mention)"
                          autoFocus
                          style={{
                            width: '100%',
                            padding: '8px',
                            borderRadius: '6px',
                            resize: 'none',
                            fontSize: '0.85rem',
                            background: 'var(--input-bg)',
                            color: 'var(--input-text)',
                            border: '1px solid var(--input-border)',
                            boxSizing: 'border-box'
                          }}
                        />
                        {mentionTarget === 'reply' && renderMentionDropdown()}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                        <button
                          onClick={() => handleAddReply(n.id)}
                          disabled={vesselNotesSaving || !replyText.trim()}
                          title={!replyText.trim() ? 'Type the reply first' : undefined}
                          className="btn-primary"
                          style={{ padding: '4px 12px', fontSize: '0.8rem' }}
                        >
                          Reply
                        </button>
                        <button
                          onClick={() => {
                            setReplyingToNoteId(null)
                            setReplyText('')
                          }}
                          className="btn-secondary"
                          style={{ padding: '4px 12px', fontSize: '0.8rem' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {/* Template Generation Modal */}
      {showTemplateGenerate && (
        <VesselTemplateGenerateModal
          vesselId={vessel.id}
          vesselName={vessel.name}
          onClose={() => setShowTemplateGenerate(false)}
          showSuccess={showSuccess}
          showError={showError}
        />
      )}

      {/* Classification replace/add modal */}
      {classConfirm?.show && (
        <Modal
          title="Change Classification"
          onClose={() => setClassConfirm(null)}
          width={400}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setClassConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn-secondary"
                onClick={() => {
                  setVesselClassificationIds((prev) => new Set(prev).add(classConfirm.newId))
                  setClassConfirm(null)
                }}
              >
                Add Alongside
              </button>
              <button
                className="btn-primary"
                onClick={() => {
                  setVesselClassificationIds(new Set([classConfirm.newId]))
                  setClassConfirm(null)
                }}
              >
                Replace
              </button>
            </>
          }
        >
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
            This vessel already has a classification assigned. Do you want to replace it with{' '}
            <strong>{classConfirm.newName}</strong> or add it alongside?
          </p>
        </Modal>
      )}
    </div>
  )
}

// ==================== Dynamic Policies View ====================

/** Visible EXPIRED / EXPIRING SOON badge for a document row (same thresholds as the row's
 *  left border: past = expired, within 30 days = expiring soon). Null when fine or no date. */
function DocExpiryBadge({
  expiryDate,
  isLight
}: {
  expiryDate?: string | null
  isLight: boolean
}): React.JSX.Element | null {
  if (!expiryDate || expiryDate === '0000-00-00') return null
  const exp = new Date(expiryDate)
  if (isNaN(exp.getTime())) return null
  const now = new Date()
  const soon = new Date()
  soon.setDate(soon.getDate() + 30)
  const expired = exp < now
  if (!expired && exp >= soon) return null
  const color = expired ? 'var(--danger)' : 'var(--warning)'
  const bg = expired
    ? isLight
      ? 'rgba(200,0,0,0.1)'
      : 'rgba(255,77,77,0.14)'
    : isLight
      ? 'rgba(180,83,9,0.1)'
      : 'rgba(230,168,0,0.14)'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '6px',
        fontSize: '0.7rem',
        fontWeight: 700,
        letterSpacing: '0.3px',
        textTransform: 'uppercase',
        color,
        background: bg,
        border: `1px solid ${color}`,
        whiteSpace: 'nowrap'
      }}
    >
      <AlertCircle size={11} />
      {expired ? 'Expired' : 'Expiring Soon'}
    </span>
  )
}

function formatCurrency(value?: number, currency?: string): string {
  if (value == null) return '-'
  const sym = currency === 'EUR' ? '\u20AC' : currency === 'GBP' ? '\u00A3' : '$'
  return `${sym}${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

/** One characteristic value in the policy add/edit form (shape depends on the field type) */
// Loaded when opened: it brings the PDF reader
const SignedScanModal = lazy(() => import('./SignedScanModal'))
const SignedScanEmail = lazy(() => import('./SignedScanEmail'))
const WordPolicyCheck = lazy(() => import('./WordPolicyCheck'))

type PolicyFormValue = string | number | boolean | null | undefined

function DynamicPoliciesView({
  vesselId,
  showPolicyId,
  vesselName,
  imoNumber,
  nameHistory,
  dynamicPolicies,
  onReload,
  onEndorse,
  onVesselChanged,
  showSuccess,
  showError
}: {
  vesselId: string
  /** Opened for this policy: its type is picked and it is scrolled to */
  showPolicyId?: string | null
  vesselName: string
  imoNumber: string | null
  nameHistory: VesselNameHistory[]
  dynamicPolicies: VesselDynamicPolicy[]
  isLight: boolean
  onReload: () => void
  onEndorse: (start: EndorsementStart) => void
  /** Details were added to the vessel from a scan */
  onVesselChanged: () => void
  showSuccess: (msg: string) => void
  showError: (msg: string) => void
}): React.JSX.Element {
  const [policyTypes, setPolicyTypes] = useState<PolicyType[]>([])
  const [characteristics, setCharacteristics] = useState<PolicyTypeCharacteristic[]>([])
  const [conditions, setConditions] = useState<PolicyTypeCondition[]>([])
  const [entities, setEntities] = useState<Entity[]>([])
  const [activeTypeTab, setActiveTypeTab] = useState<string>('current')
  /** The policy whose blue cards are issued */
  const [cardsFor, setCardsFor] = useState<string | null>(null)
  // Once, when the policies are there (adjust state during render)
  const [shownPolicyId, setShownPolicyId] = useState<string | null>(null)
  const policyToShow =
    showPolicyId && showPolicyId !== shownPolicyId
      ? dynamicPolicies.find((p) => p.id === showPolicyId)
      : undefined
  if (policyToShow) {
    setShownPolicyId(policyToShow.id)
    setActiveTypeTab(policyToShow.status === 'active' ? 'current' : policyToShow.policyTypeId)
  }
  useEffect(() => {
    if (shownPolicyId)
      document
        .getElementById(`vessel-policy-${shownPolicyId}`)
        ?.scrollIntoView({ block: 'nearest' })
  }, [shownPolicyId])
  const [collapsedPolicies, setCollapsedPolicies] = useState<Set<string>>(new Set())
  const { hasPermission } = useAuth()
  /** Vessel policy whose signed scan is being filed; 'new' = the scan adds the policies */
  const [scanPolicyId, setScanPolicyId] = useState<string | null>(null)
  /** The Word policy to check, '' = the last saved */
  const [checkingWord, setCheckingWord] = useState<string | null>(null)
  const wordChecks = useWordCheckStates(vesselId, hasPermission('policies:manage'))
  const [declaring, setDeclaring] = useState(false)
  const declarations = useWarDeclarations([vesselId])
  // Approved, and its policy has its number: said on the policy, not above the list
  const declarationOf = (p: VesselDynamicPolicy): WarDeclaration | null => {
    if (
      policyTypes.find((t) => t.id === p.policyTypeId)?.code !== 'W' ||
      !hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber)
    )
      return null
    const d = declarationOfPeriod(declarations.list || [], {
      from: recordDate(p, 'inception'),
      to: recordDate(p, 'end'),
      cancelled: p.status === 'cancelled'
    })
    return d?.approvedOn ? d : null
  }
  const onPolicies = new Set(dynamicPolicies.map((p) => declarationOf(p)?.id))
  const [mailScan, setMailScan] = useState<{
    id: string
    saved: SignedScanSaved
    settings: SignedScanSettings
  } | null>(null)
  const [showAddModal, setShowAddModal] = useState(false)
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null)
  /** Policy being cancelled in its window */
  const [cancelPolicyId, setCancelPolicyId] = useState<string | null>(null)
  /** Cancelled policy being put back in force */
  const [putBackId, setPutBackId] = useState<string | null>(null)

  // Add/edit form state
  const [formTypeId, setFormTypeId] = useState('')
  const [formNumber, setFormNumber] = useState('')
  const [formConditionId, setFormConditionId] = useState('')
  const [formStatus, setFormStatus] = useState<'active' | 'expired' | 'cancelled' | 'inactive'>(
    'active'
  )
  const [formCurrency, setFormCurrency] = useState('USD')
  const [formBrokerId, setFormBrokerId] = useState('')
  const [formCustomerType, setFormCustomerType] = useState<'broker' | 'direct' | ''>('')
  const [brokerSearch, setBrokerSearch] = useState('')
  const [brokerDropdownOpen, setBrokerDropdownOpen] = useState(false)
  const [creatingBroker, setCreatingBroker] = useState(false)

  // A broker / customer not in the Directory yet: create it here (sanctions-checked, as the
  // Directory does) and pick it, without leaving the policy form
  const createBroker = async (name: string): Promise<string | null> => {
    setCreatingBroker(true)
    try {
      const scan = await OfacService.checkNewRecord(name)
      if (scan.warning) showError(scan.warning)
      const created = await window.api.addEntity({ name, type: 'company', ...scan.fields })
      setEntities((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
      if (scan.result?.matchFound)
        showError(
          `${name} was added to the Directory, but the sanctions check found possible matches: review it in the Directory`
        )
      else showSuccess(`${name} added to the Directory`)
      return created.id
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to create the broker')
      return null
    } finally {
      setCreatingBroker(false)
    }
  }
  const [formNotes, setFormNotes] = useState('')
  const [formAnnual, setFormAnnual] = useState<number | null>(null)
  const [formBefore, setFormBefore] = useState<number | null>(null)
  const [formValues, setFormValues] = useState<Record<string, PolicyFormValue>>({})
  const [formAssureds, setFormAssureds] = useState<VesselPolicyAssured[]>([])
  /** The quotation this policy accepts */
  const [formAccepts, setFormAccepts] = useState<AcceptedQuotation>(undefined)

  // Confirmation modal state
  const [confirmation, setConfirmation] = useState<{
    show: boolean
    title: string
    message: string
    onConfirm: () => void
    isDangerous?: boolean
  }>({ show: false, title: '', message: '', onConfirm: () => {} })

  useEffect(() => {
    const loadMeta = async (): Promise<void> => {
      try {
        const [pt, allChars, allConds, ent] = await Promise.all([
          window.api.getPolicyTypes(),
          window.api.getPolicyTypeCharacteristics(),
          window.api.getPolicyTypeConditions(),
          window.api.getEntities()
        ])
        setPolicyTypes(Array.isArray(pt) ? pt : [])
        setCharacteristics(Array.isArray(allChars) ? allChars : [])
        setConditions(Array.isArray(allConds) ? allConds : [])
        setEntities(Array.isArray(ent) ? ent : [])
      } catch {
        /* ignore */
      }
    }
    void loadMeta()
  }, [])

  const toggleCollapse = (id: string): void => {
    setCollapsedPolicies((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // The policy (Policies page) a record follows, if any
  const linkedOf = (p: VesselDynamicPolicy | undefined): VesselDynamicPolicy | null =>
    p && p.policyDocumentId && p.linkedPolicyStatus ? p : null
  const editingPolicy = dynamicPolicies.find((x) => x.id === editingPolicyId)
  /** The form sets a running policy to Cancelled: its window opens once the rest is saved */
  const formCancels =
    !!editingPolicy && formStatus === 'cancelled' && editingPolicy.status !== 'cancelled'
  /** The record of a policy made in the app shows what the policy says: only the rest is typed */
  const typedHere = (p: VesselDynamicPolicy, v: VesselPolicyValue): boolean =>
    !linkedOf(p) ||
    (p.linkedPolicySigned
      ? /^\s*(our share|(h&m|iv) premium)\s*$/i.test(v.characteristicName || '')
      : !!p.typedFields?.includes(v.characteristicId))
  const periodOf = (p: VesselDynamicPolicy): { inc?: string; end?: string } => ({
    inc: p.values?.find(
      (v) => v.fieldType === 'date' && /inception|start/i.test(v.characteristicName || '')
    )?.valueDate,
    end: p.values?.find(
      (v) => v.fieldType === 'date' && /end|expir/i.test(v.characteristicName || '')
    )?.valueDate
  })
  /** `edit`: straight in the editor of the policy, at that part. Back returns to this vessel */
  const openLinkedPolicy = (p: VesselDynamicPolicy, edit?: 'period' | 'insured'): void => {
    if (!p.policyDocumentId) return
    window.dispatchEvent(
      new CustomEvent('app-open-record', {
        detail: { type: 'policy', id: p.policyDocumentId, edit, fromVessel: vesselId }
      })
    )
  }

  // Filter policies
  const filtered = dynamicPolicies.filter((p) => {
    if (activeTypeTab === 'current') return p.status === 'active'
    return p.policyTypeId === activeTypeTab
  })

  // Group by policy type
  const groupedByType = new Map<string, VesselDynamicPolicy[]>()
  for (const p of filtered) {
    const key = p.policyTypeName || p.policyTypeId
    if (!groupedByType.has(key)) groupedByType.set(key, [])
    groupedByType.get(key)!.push(p)
  }

  const openAddModal = (): void => {
    setEditingPolicyId(null)
    setFormTypeId(policyTypes[0]?.id || '')
    setFormNumber('')
    setFormConditionId('')
    setFormStatus('active')
    setFormCurrency('USD')
    setFormBrokerId('')
    setFormCustomerType('')
    setFormNotes('')
    setFormAnnual(null)
    setFormBefore(null)
    setFormValues({})
    setFormAccepts(undefined)

    setShowAddModal(true)
  }

  /** `changed`: a value typed on the card that needs the rest of the form */
  const openEditModal = (
    p: VesselDynamicPolicy,
    changed?: { field: string; value: InlineValue }
  ): void => {
    setEditingPolicyId(p.id)
    setFormTypeId(p.policyTypeId)
    // Strip the warning suffix if present so it doesn't persist after edit
    const rawNumber = p.policyNumber || ''
    setFormNumber(rawNumber.replace(' (RENEWED - PLEASE VERIFY)', ''))
    setFormConditionId(p.conditionId || '')
    setFormStatus(p.status)
    setFormCurrency(p.currency)
    setFormBrokerId(p.customerEntityId || p.brokerEntityId || '')
    setFormCustomerType(p.customerType || (p.brokerEntityId ? 'broker' : ''))
    setFormNotes(p.notes || '')
    setFormAnnual(p.annualPremium ?? null)
    setFormBefore(p.premiumBeforeDiscount ?? null)
    const vals: Record<string, PolicyFormValue> = {}
    if (p.values) {
      for (const v of p.values) {
        if (v.fieldType === 'amount') vals[v.characteristicId] = v.valueAmount
        else if (v.fieldType === 'date') vals[v.characteristicId] = v.valueDate
        else if (v.fieldType === 'boolean') vals[v.characteristicId] = v.valueBoolean
        else vals[v.characteristicId] = v.valueText
      }
    }
    if (changed) vals[changed.field] = changed.value ?? undefined
    setFormValues(vals)
    setFormAssureds(p.assureds || [])
    setFormAccepts(undefined)

    setShowAddModal(true)
  }

  const cleanNumber = (p: VesselDynamicPolicy): string =>
    (
      p.policyNumber ||
      p.values?.find(
        (v) => /policy\s*(no\.?|num(ber)?)/i.test(v.characteristicName || '') && v.valueText
      )?.valueText ||
      ''
    ).replace(' (RENEWED - PLEASE VERIFY)', '')

  /** The policy in one line, for an email or a message */
  const policyLine = (p: VesselDynamicPolicy): string => {
    const { inc, end } = periodOf(p)
    const number = cleanNumber(p)
    return [
      `M/V ${vesselNameAt(inc, nameHistory, vesselName)}`,
      imoNumber && `IMO ${imoNumber}`,
      p.policyTypeName,
      (inc || end) && `${formatDate(inc) || '?'} to ${formatDate(end) || '?'}`,
      number && `Policy ${number}`
    ]
      .filter(Boolean)
      .join(', ')
  }

  const typeNameOf = (id: string): string => policyTypes.find((t) => t.id === id)?.name || ''

  const { showUndo } = useToast()
  /** One value changed on the card; true when the field can close */
  const saveField = async (
    p: VesselDynamicPolicy,
    field: string,
    label: string,
    from: InlineValue,
    to: InlineValue
  ): Promise<boolean> => {
    const v = p.values?.find((x) => x.characteristicId === field)
    if (v) {
      const name = v.characteristicName || ''
      const isRate = /^\s*(ncb|upcc)\s*$/i.test(name) && v.fieldType !== 'amount'
      const isDate = v.fieldType === 'date'
      const { inc, end } = periodOf(p)
      const short = shortPeriodDays(
        String((/inception|start/i.test(name) && isDate ? to : inc) || ''),
        String((/end|expir/i.test(name) && isDate ? to : end) || '')
      )
      const affects = isDate || isRate || /premium/i.test(name)
      // The yearly premium and the one before the discount follow these: the form asks for them
      if (
        affects &&
        !linkedOf(p) &&
        (p.annualPremium ||
          p.premiumBeforeDiscount ||
          (isDate && short > 0) ||
          (isRate && parseRecordRate(to ?? undefined).pct))
      ) {
        openEditModal(p, { field, value: to })
        return true
      }
    }
    try {
      const dates = {
        from: recordDate(p, 'inception'),
        to: recordDate(p, 'end')
      }
      const day = String(to || '')
      if (v?.fieldType === 'date' && p.status === 'active') {
        if (/inception|start/i.test(label)) dates.from = day
        else if (/end|expir/i.test(label)) dates.to = day
        if (
          !(await confirmDoubleCover(vesselId, vesselName, typeNameOf(p.policyTypeId), {
            ...dates,
            typeId: p.policyTypeId,
            exceptId: p.id
          }))
        )
          return false
      }
      await window.api.setVesselPolicyField(p.id, field, from, to)
      onReload()
      showUndo(`${label} changed`, async () => {
        await window.api.setVesselPolicyField(p.id, field, to, from, true)
        onReload()
      })
      return true
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not save the change')
      return false
    }
  }

  const openSignedScan = (id: string, number: string | undefined): void => {
    if (hasRealPolicyNumber(number)) setScanPolicyId(id)
    else showError('Enter the policy number first: the signed files are named by it')
  }

  const openSignedFiles = (id: string): void => {
    void window.api
      .scanOpenFolder(id)
      .then(ok)
      .catch((e) => showError((e instanceof Error && e.message) || 'Could not open the folder'))
  }
  const openSignedEmail = async (id: string): Promise<void> => {
    try {
      const [saved, raw] = await Promise.all([
        window.api.scanSaved(id).then(ok),
        window.api.getSetting(SIGNED_SCAN_SETTINGS_KEY)
      ])
      setMailScan({
        id,
        saved,
        settings: parseSignedScanSettings(typeof raw === 'string' ? raw : null)
      })
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not read the signed files')
    }
  }

  const typeCharsForForm = characteristics.filter((c) => c.policyTypeId === formTypeId)
  // A period shorter than a year: the premium is the pro-rata one, the yearly one is asked too
  // With an NCB / UPCC, the premium before the discount as well
  const formShort = ((): {
    days: number
    charged: number | null
    ncb: number | null
    upcc: number | null
  } => {
    const rate = (name: string): number | null => {
      const c = typeCharsForForm.find(
        (x) => x.name.trim().toUpperCase() === name && x.fieldType !== 'amount'
      )
      return c && prem ? parseRecordRate(formValues[c.id]).pct : null
    }
    const dateOf = (re: RegExp): string => {
      const c = typeCharsForForm.find((x) => x.fieldType === 'date' && re.test(x.name))
      return c ? String(formValues[c.id] || '') : ''
    }
    const prem = typeCharsForForm.find(
      (c) => c.fieldType === 'amount' && /premium/i.test(c.name) && !/^iv\b/i.test(c.name)
    )
    return {
      days: prem ? shortPeriodDays(dateOf(/inception|start/i), dateOf(/end|expir/i)) : 0,
      charged: prem ? Number(formValues[prem.id]) || null : null,
      ncb: rate('NCB'),
      upcc: rate('UPCC')
    }
  })()

  // The policy is saved already: a failed link is only said
  const saveAccepted = async (id: string): Promise<void> => {
    if (formAccepts === undefined) return
    try {
      await window.api.policySetAcceptedQuotation(id, formAccepts?.id ?? null)
    } catch (err) {
      showError(
        `The policy is saved, but the quotation was not marked as accepted: ${(err instanceof Error && err.message) || 'unknown error'}`
      )
    }
  }

  const handleSavePolicy = async (thenScan = false): Promise<void> => {
    if (!formTypeId) return
    if (thenScan && !hasRealPolicyNumber(formNumber)) {
      showError('Enter the policy number first: the signed files are named by it')
      return
    }
    const inverted = invertedAssuredDates(formAssureds)
    if (inverted) {
      showError(`${inverted.entityName}: the To date cannot be before the From date`)
      return
    }
    const dateIn = (re: RegExp): string => {
      const c = typeCharsForForm.find((x) => x.fieldType === 'date' && re.test(x.name))
      return c ? String(formValues[c.id] || '').slice(0, 10) : ''
    }
    const was = dynamicPolicies.find((x) => x.id === editingPolicyId)
    const period = { from: dateIn(/inception|start/i), to: dateIn(/end|expir/i) }
    // One already there is not said again for another change of the policy
    const sameCover =
      was?.status === 'active' &&
      recordDate(was, 'inception') === period.from &&
      recordDate(was, 'end') === period.to
    try {
      if (
        formStatus === 'active' &&
        !formCancels &&
        !sameCover &&
        !(await confirmDoubleCover(vesselId, vesselName, typeNameOf(formTypeId), {
          ...period,
          typeId: formTypeId,
          exceptId: editingPolicyId
        }))
      )
        return
      const typeChars = characteristics.filter((c) => c.policyTypeId === formTypeId)
      if (editingPolicyId) {
        ok(
          await window.api.updateVesselDynamicPolicy(editingPolicyId, {
            policyNumber: formNumber,
            conditionId: formConditionId || undefined,
            status: formCancels ? undefined : formStatus,
            currency: formCurrency,
            brokerEntityId: formBrokerId || undefined,
            customerEntityId: formBrokerId || undefined,
            customerType: formCustomerType || undefined,
            notes: formNotes,
            annualPremium: formShort.days ? formAnnual : null,
            premiumBeforeDiscount: formShort.ncb || formShort.upcc ? formBefore : null
          })
        )
        const vals = typeChars.map((c) => ({
          characteristicId: c.id,
          valueText:
            c.fieldType === 'text' || c.fieldType === 'select'
              ? (formValues[c.id] as string) || ''
              : undefined,
          valueAmount:
            c.fieldType === 'amount'
              ? parseFloat(formValues[c.id] as string) || undefined
              : undefined,
          valueDate: c.fieldType === 'date' ? (formValues[c.id] as string) || undefined : undefined,
          valueBoolean:
            c.fieldType === 'boolean' ? (formValues[c.id] as boolean) || false : undefined
        }))
        ok(await window.api.setVesselDynamicPolicyValues(editingPolicyId, vals))
        const before = dynamicPolicies.find((x) => x.id === editingPolicyId)?.assureds || []
        if (JSON.stringify(before) !== JSON.stringify(formAssureds))
          await window.api.setVesselPolicyAssureds(editingPolicyId, formAssureds)
        await saveAccepted(editingPolicyId)
        if (formCancels) setCancelPolicyId(editingPolicyId)
        showSuccess(formCancels ? 'Changes saved' : 'Policy updated')
      } else {
        const newId = await window.api.addVesselDynamicPolicy({
          vesselId,
          policyTypeId: formTypeId,
          policyNumber: formNumber,
          conditionId: formConditionId || undefined,
          status: formStatus,
          currency: formCurrency,
          brokerEntityId: formBrokerId || undefined,
          customerEntityId: formBrokerId || undefined,
          customerType: formCustomerType || undefined,
          notes: formNotes,
          annualPremium: formShort.days ? formAnnual : null,
          premiumBeforeDiscount: formShort.ncb || formShort.upcc ? formBefore : null
        })
        const vals = typeChars.map((c) => ({
          characteristicId: c.id,
          valueText:
            c.fieldType === 'text' || c.fieldType === 'select'
              ? (formValues[c.id] as string) || ''
              : undefined,
          valueAmount:
            c.fieldType === 'amount'
              ? parseFloat(formValues[c.id] as string) || undefined
              : undefined,
          valueDate: c.fieldType === 'date' ? (formValues[c.id] as string) || undefined : undefined,
          valueBoolean:
            c.fieldType === 'boolean' ? (formValues[c.id] as boolean) || false : undefined
        }))
        await window.api.setVesselDynamicPolicyValues(newId, vals)
        await saveAccepted(newId)
        showSuccess('Policy added')
        if (thenScan) setScanPolicyId(newId)
      }
      setShowAddModal(false)
      onReload()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save policy')
    }
  }

  const handleDeletePolicy = (id: string): void => {
    const linked = linkedOf(dynamicPolicies.find((x) => x.id === id))
    setConfirmation({
      show: true,
      title: 'Delete Policy',
      message: linked
        ? `This record follows policy ${linked.linkedPolicyNumber || ''}. Deleting it here does not delete the policy, and the policy no longer updates this vessel. To undo a conversion, delete the policy on its page instead. Delete this record anyway?`
        : 'Delete this policy? It can be restored from Deleted, beside the types of policy.',
      isDangerous: true,
      onConfirm: async () => {
        setConfirmation((prev) => ({ ...prev, show: false }))
        await window.api.deleteVesselDynamicPolicy(id)
        onReload()
        const [last] = asArray<DeletedPolicy>(await window.api.policyUndoDeleted(vesselId))
        if (!last) return showSuccess('Policy deleted')
        showUndo('Policy deleted', async () => {
          await window.api.policyUndoRestoreDeleted(last.id)
          onReload()
        })
      }
    })
  }

  const handleRenewPolicy = (p: VesselDynamicPolicy): void => {
    const linked = linkedOf(p)
    setConfirmation({
      show: true,
      title: 'Renew Policy',
      message: linked
        ? `This record follows policy ${linked.linkedPolicyNumber || ''}. A renewal is usually made from a renewal quotation (Renewals page): converting it adds next year's record by itself. Copy this record one year on by hand anyway?`
        : 'Renew this policy? A new copy will be created with incremented dates.',
      onConfirm: async () => {
        setConfirmation((prev) => ({ ...prev, show: false }))
        try {
          // Next year's may be there already
          const next = [recordDate(p, 'inception'), recordDate(p, 'end')].map((d) =>
            d ? addMonthsISO(d, 12) : ''
          )
          if (
            next[0] &&
            !(await confirmDoubleCover(vesselId, vesselName, typeNameOf(p.policyTypeId), {
              from: next[0],
              to: next[1],
              typeId: p.policyTypeId,
              exceptId: p.id
            }))
          )
            return
          // 1. Conditionally expire old policy
          // Find expiry date characteristic (only from THIS policy type's characteristics)
          const policyTypeChars = characteristics.filter((c) => c.policyTypeId === p.policyTypeId)
          const expiryChar = policyTypeChars.find(
            (c) =>
              c.name.toLowerCase().includes('expiry') ||
              c.name.toLowerCase().includes('expiration') ||
              c.name.toLowerCase().includes('end date')
          )
          let shouldExpire = false

          if (expiryChar && p.values) {
            const expiryVal = p.values.find((v) => v.characteristicId === expiryChar.id)
            if (expiryVal && expiryVal.valueDate) {
              const now = new Date()
              const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
              if (expiryVal.valueDate <= todayStr) {
                shouldExpire = true
              }
            }
          }

          if (shouldExpire) {
            ok(await window.api.updateVesselDynamicPolicy(p.id, { status: 'expired' }))
          }

          // 2. Roll every policy date forward by exactly 1 calendar year.
          // Each date keeps its own day/month — inception must NOT be set to the old
          // expiry (e.g. 03/07/2025–02/07/2026 renews to 03/07/2026–02/07/2027).
          const policyTypeCharsAll = characteristics.filter(
            (c) => c.policyTypeId === p.policyTypeId
          )
          // 29 Feb becomes 28 Feb (a plain year + 1 made an invalid date)
          const addOneYear = (iso: string): string =>
            /^\d{4}-\d{2}-\d{2}/.test(iso) ? addMonthsISO(iso.slice(0, 10), 12) : iso

          // A policy shorter than a year with its yearly premium: the renewal is a full year from
          // its end, at the yearly premium
          const period = periodOf(p)
          const yearly =
            p.annualPremium && shortPeriodDays(period.inc, period.end)
              ? Number(p.annualPremium)
              : null
          const oldEnd = String(period.end || '').slice(0, 10)
          const isIv = (name?: string): boolean => /^iv\b/i.test(name || '')
          const charged = Number(
            p.values?.find(
              (v) =>
                v.fieldType === 'amount' &&
                /premium/i.test(v.characteristicName || '') &&
                !isIv(v.characteristicName)
            )?.valueAmount
          )
          const renewedAmount = (v: NonNullable<typeof p.values>[number]): number | undefined => {
            if (!yearly || !v.valueAmount || !/premium/i.test(v.characteristicName || ''))
              return v.valueAmount
            if (!isIv(v.characteristicName)) return yearly
            return charged
              ? Math.round(((Number(v.valueAmount) * yearly) / charged) * 100) / 100
              : v.valueAmount
          }

          // New inception = existing inception + 1 year
          const inceptionChar = policyTypeCharsAll.find((c) => {
            const n = c.name.toLowerCase()
            return (
              n.includes('inception') ||
              n.includes('start') ||
              (n.includes('from') && n.includes('date'))
            )
          })
          let newInception: string | null = null
          if (inceptionChar && p.values) {
            const iv = p.values.find((v) => v.characteristicId === inceptionChar.id)
            if (iv?.valueDate) newInception = yearly ? oldEnd : addOneYear(iv.valueDate)
          }

          // New policy number: type letter + the code of the year it is issued in, not the year it
          // starts (user 2026-12-30: 2621 until 31/12, 2721 from 01/01)
          const policyType = policyTypes.find((pt) => pt.id === p.policyTypeId)
          const typeCode = policyType?.name?.charAt(0)?.toUpperCase() || 'P'
          let newPolicyNumber = typeCode
          if (newInception) {
            const pattern = await window.api.getSetting(POLICY_NUMBER_CODE_KEY).catch(() => null)
            newPolicyNumber += policyNumberCode(
              typeof pattern === 'string' ? pattern : null,
              new Date().getFullYear()
            )
          }

          // 3. Create new policy
          const newId = await window.api.addVesselDynamicPolicy({
            vesselId: p.vesselId,
            policyTypeId: p.policyTypeId,
            policyNumber: newPolicyNumber + ' (RENEWED - PLEASE VERIFY)',
            conditionId: p.conditionId,
            status: 'active',
            currency: p.currency,
            brokerEntityId: p.brokerEntityId,
            customerEntityId: p.customerEntityId,
            customerType: p.customerType,
            notes: p.notes,
            premiumBeforeDiscount: p.premiumBeforeDiscount
          })

          // 4. Copy values — every date field keeps its day/month and advances 1 year
          if (p.values) {
            const newVals = p.values.map((v) => {
              let valDate = v.valueDate
              if (v.fieldType === 'date') {
                valDate = v.valueDate ? addOneYear(v.valueDate) : undefined
                if (yearly && v.characteristicId === inceptionChar?.id) valDate = oldEnd
              }
              return {
                characteristicId: v.characteristicId,
                valueText: v.valueText,
                valueAmount: renewedAmount(v),
                valueDate: valDate,
                valueBoolean: v.valueBoolean
              }
            })
            ok(await window.api.setVesselDynamicPolicyValues(newId, newVals))
          }

          // 4. Reload and notify
          onReload()
          showSuccess('Policy renewed. Please review and edit the new policy details.')
        } catch (err) {
          showError((err instanceof Error && err.message) || 'Failed to renew policy')
        }
      }
    })
  }

  const startField = characteristics.find(
    (c) =>
      c.policyTypeId === formTypeId && c.fieldType === 'date' && /inception|start/i.test(c.name)
  )
  const formStart = startField ? String(formValues[startField.id] || '') || null : null
  const typeCondsForForm = conditions.filter((c) => c.policyTypeId === formTypeId)

  const statusColors: Record<string, { bg: string; color: string }> = {
    active: { bg: 'rgba(0, 200, 100, 0.1)', color: 'var(--success)' },
    [NOT_ACTIVE_YET]: { bg: 'rgba(100, 100, 255, 0.12)', color: 'var(--accent-primary)' },
    expired: { bg: 'rgba(128, 128, 128, 0.1)', color: 'var(--text-secondary)' },
    cancelled: { bg: 'rgba(255, 77, 77, 0.1)', color: 'var(--danger)' },
    inactive: {
      bg: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
      color: 'var(--text-secondary)'
    }
  }

  return (
    <div>
      <ReinsurerNotices vesselId={vesselId} version={dynamicPolicies} />
      <WaitingPolicies
        records={dynamicPolicies}
        onCancel={(p) => setCancelPolicyId(p.id)}
        onChanged={onReload}
      />
      {/* Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '16px',
          flexWrap: 'wrap'
        }}
      >
        <button
          onClick={openAddModal}
          className="btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
        >
          <Plus size={16} /> Add Policy
        </button>
        {hasPermission('policies:manage') && (
          <button
            onClick={() => setScanPolicyId('new')}
            disabled={!policyTypes.length}
            className="btn-secondary"
            title={
              !policyTypes.length
                ? 'Still loading, wait a moment'
                : 'Open the signed scan of one or several policies: the app reads it, fills the policies and files the documents'
            }
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
          >
            <ScanLine size={16} /> Add from scan
          </button>
        )}
        {hasPermission('policies:manage') && (
          <button
            onClick={() => setCheckingWord('')}
            className="btn-secondary"
            title="Before you print a policy written in Word: the app reads it from the vessel's folder and compares it with the quotation, the vessel and its own advices"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
          >
            <ClipboardCheck size={16} /> Check before signing
          </button>
        )}
        {hasPermission('policies:manage') && (
          <button
            onClick={() => setDeclaring(true)}
            className="btn-secondary"
            title="The declaration of a war policy for the reinsurer, in Word"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
          >
            <FileCheck size={16} /> War declaration
          </button>
        )}
      </div>

      {wordChecks.states
        .filter((s) => s.state !== 'ok')
        .map((s) => (
          <WordCheckLine key={s.number} state={s} onCheck={() => setCheckingWord(s.number)} />
        ))}
      <WarDeclarations
        rows={(declarations.list || [])
          .filter(
            (d) =>
              d.status === 'active' && d.content.toDate >= localTodayISO() && !onPolicies.has(d.id)
          )
          .map((d) => ({ vessel: { id: vesselId, name: vesselName }, declaration: d }))}
        onChanged={() => void declarations.reload()}
      />
      {declaring && (
        <WarDeclarationWindow
          vessel={{ id: vesselId, name: vesselName }}
          onClose={() => setDeclaring(false)}
          onDone={() => {
            setDeclaring(false)
            void declarations.reload()
          }}
        />
      )}

      {/* Type tabs: Current + per-type */}
      <div style={{ display: 'flex', gap: '4px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <button
          onClick={() => setActiveTypeTab('current')}
          className={activeTypeTab === 'current' ? 'chip active' : 'chip'}
          aria-pressed={activeTypeTab === 'current'}
        >
          Current
          <span className="chip-count">
            {dynamicPolicies.filter((p) => p.status === 'active').length}
          </span>
        </button>
        {policyTypes.map((pt) => {
          const n = dynamicPolicies.filter((p) => p.policyTypeId === pt.id).length
          return (
            <button
              key={pt.id}
              onClick={() => setActiveTypeTab(pt.id)}
              className={activeTypeTab === pt.id ? 'chip active' : 'chip'}
              aria-pressed={activeTypeTab === pt.id}
              style={n === 0 && activeTypeTab !== pt.id ? { opacity: 0.6 } : undefined}
            >
              {pt.name}
              {n > 0 && <span className="chip-count">{n}</span>}
            </button>
          )
        })}
        {hasPermission('policies:manage') && (
          <DeletedPolicies vesselId={vesselId} version={dynamicPolicies} onRestored={onReload} />
        )}
      </div>

      {/* Dynamic policies */}
      {filtered.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {filtered.map((p) => {
            const isCollapsed = collapsedPolicies.has(p.id)
            const shownStatus = shownPolicyStatus(p.status, recordStart(p))
            const sc = statusColors[shownStatus] || statusColors.active
            return (
              <div
                key={p.id}
                id={`vessel-policy-${p.id}`}
                className="glass-card"
                style={{ padding: 0, overflow: 'hidden' }}
              >
                {/* Header */}
                <div
                  onClick={() => toggleCollapse(p.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 16px',
                    cursor: 'pointer',
                    background: isCollapsed
                      ? 'transparent'
                      : 'rgba(var(--accent-primary-rgb), 0.03)'
                  }}
                >
                  <ChevronDown
                    size={16}
                    style={{
                      transform: isCollapsed ? 'rotate(-90deg)' : 'none',
                      transition: 'transform 0.2s',
                      color: 'var(--text-secondary)'
                    }}
                  />
                  <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>{p.policyTypeName}</span>
                  {(() => {
                    // The vessel's name when this policy started
                    const inception = p.values?.find(
                      (v) =>
                        v.fieldType === 'date' &&
                        /inception|start/i.test(v.characteristicName || '')
                    )?.valueDate
                    const nameThen = vesselNameAt(inception, nameHistory, vesselName)
                    return nameThen !== vesselName ? (
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {nameThen} (now {vesselName})
                      </span>
                    ) : null
                  })()}
                  {(() => {
                    const headerNum = cleanNumber(p)
                    return headerNum ? (
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        #{headerNum} <CopyButton text={headerNum} what="policy number" />
                      </span>
                    ) : null
                  })()}
                  {(() => {
                    const { inc, end } = periodOf(p)
                    return inc || end ? (
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        {formatDate(inc) || '?'} – {formatDate(end) || '?'}
                      </span>
                    ) : null
                  })()}
                  {linkedOf(p) && (
                    <span
                      title={`Follows policy ${p.linkedPolicyNumber || ''} (Policies page)`}
                      style={{
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        background: 'rgba(var(--accent-primary-rgb), 0.1)',
                        color: 'var(--accent-primary)',
                        fontWeight: 600
                      }}
                    >
                      {p.linkedPolicySigned
                        ? 'Signed policy'
                        : hasRealPolicyNumber(p.linkedPolicyNumber)
                          ? 'Not signed'
                          : 'Draft policy'}
                    </span>
                  )}
                  {p.status === 'active' && p.renewedByPolicyId && (
                    <span
                      title="Renewed by this policy. The record stays current until its end date, then closes by itself."
                      style={{
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        background: 'rgba(34, 197, 94, 0.12)',
                        color: 'var(--success)',
                        fontWeight: 600
                      }}
                    >
                      Renewed{p.renewedByPolicyNumber ? `: ${p.renewedByPolicyNumber}` : ''}
                    </span>
                  )}
                  {p.conditionName && (
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        background: 'rgba(var(--accent-primary-rgb), 0.1)',
                        color: 'var(--accent-primary)'
                      }}
                    >
                      {p.conditionName}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: '0.7rem',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      background: sc.bg,
                      color: sc.color,
                      fontWeight: '600',
                      textTransform: 'uppercase'
                    }}
                    title={
                      shownStatus === NOT_ACTIVE_YET
                        ? `It starts on ${formatDate(recordStart(p))}`
                        : undefined
                    }
                  >
                    {shownStatus}
                  </span>
                  {p.status === 'cancelled' && (p.cancelledOn || p.cancelReason) && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {[p.cancelledOn && `from ${formatDate(p.cancelledOn)}`, p.cancelReason]
                        .filter(Boolean)
                        .join(': ')}
                    </span>
                  )}
                  {p.policyNumber && p.policyNumber.includes('RENEWED') && (
                    <span
                      style={{
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        background: 'var(--danger)',
                        color: '#fff',
                        fontWeight: 'bold',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <AlertCircle size={10} /> NEEDS EDITING
                    </span>
                  )}
                  {(p.customerName || p.brokerName) && (
                    <span
                      style={{
                        fontSize: '0.8rem',
                        color: 'var(--text-secondary)',
                        marginLeft: 'auto'
                      }}
                    >
                      {p.customerType === 'direct' ? '' : 'via '}
                      {p.customerName || p.brokerName}
                      {p.customerType ? ` (${p.customerType})` : ''}
                    </span>
                  )}
                </div>
                {/* Body */}
                {!isCollapsed && (
                  <div
                    style={{ padding: '0 16px 16px', borderTop: '1px solid var(--table-border)' }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                        gap: '8px',
                        paddingTop: '12px'
                      }}
                    >
                      <div style={{ fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                          Policy number
                        </span>
                        <div style={{ fontWeight: '500' }}>
                          {hasPermission('policies:manage') && !linkedOf(p) ? (
                            <InlineEdit
                              kind="text"
                              label="Policy number"
                              value={(p.policyNumber || '').replace(
                                ' (RENEWED - PLEASE VERIFY)',
                                ''
                              )}
                              onSave={(to) =>
                                saveField(
                                  p,
                                  'policyNumber',
                                  'Policy number',
                                  p.policyNumber || null,
                                  to
                                )
                              }
                            >
                              {(p.policyNumber || '-').replace(' (RENEWED - PLEASE VERIFY)', '')}
                            </InlineEdit>
                          ) : (
                            cleanNumber(p) || '-'
                          )}
                        </div>
                      </div>
                      {p.values &&
                        p.values.map((v) => {
                          const name = v.characteristicName || ''
                          const kind =
                            v.fieldType === 'amount' ||
                            v.fieldType === 'date' ||
                            v.fieldType === 'text'
                              ? v.fieldType
                              : null
                          const value: InlineValue =
                            kind === 'amount'
                              ? v.valueAmount == null
                                ? null
                                : Number(v.valueAmount)
                              : kind === 'date'
                                ? (v.valueDate || '').slice(0, 10)
                                : v.valueText || ''
                          const shown =
                            v.fieldType === 'amount'
                              ? formatCurrency(v.valueAmount, p.currency)
                              : v.fieldType === 'boolean'
                                ? v.valueBoolean
                                  ? 'Yes'
                                  : 'No'
                                : v.fieldType === 'date'
                                  ? formatDate(v.valueDate) || '-'
                                  : v.valueText || '-'
                          return (
                            <div key={v.id} style={{ fontSize: '0.85rem' }}>
                              <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                                {name}
                              </span>
                              <div style={{ fontWeight: '500' }}>
                                {kind && hasPermission('policies:manage') && typedHere(p, v) ? (
                                  <InlineEdit
                                    kind={kind}
                                    label={name}
                                    value={value}
                                    onSave={(to) =>
                                      saveField(p, v.characteristicId, name, value, to)
                                    }
                                  >
                                    {shown}
                                  </InlineEdit>
                                ) : (
                                  shown
                                )}
                              </div>
                            </div>
                          )
                        })}
                      <EndorsedFigures
                        effects={(p.endorsements || []).flatMap((e) => e.effect || [])}
                        premium={null}
                        labelStyle={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}
                        valueStyle={{ fontWeight: 500, fontSize: '0.85rem' }}
                      />
                      {!!p.annualPremium && (
                        <div style={{ fontSize: '0.85rem' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                            Annual premium
                          </span>
                          <div style={{ fontWeight: '500' }}>
                            {formatCurrency(p.annualPremium, p.currency)}
                          </div>
                        </div>
                      )}
                      {!!p.premiumBeforeDiscount && (
                        <div style={{ fontSize: '0.85rem' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                            {p.annualPremium
                              ? 'Annual premium before discount'
                              : 'Premium before discount'}
                          </span>
                          <div style={{ fontWeight: '500' }}>
                            {formatCurrency(p.premiumBeforeDiscount, p.currency)}
                          </div>
                        </div>
                      )}
                      <div style={{ fontSize: '0.85rem' }}>
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                          Currency
                        </span>
                        <div style={{ fontWeight: '500' }}>{p.currency}</div>
                      </div>
                    </div>
                    {p.notes && (
                      <p
                        style={{
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          marginTop: '8px',
                          fontStyle: 'italic',
                          whiteSpace: 'pre-line'
                        }}
                      >
                        {p.notes}
                      </p>
                    )}
                    {declarationOf(p) && (
                      <WarDeclarations
                        plain
                        rows={[
                          {
                            vessel: { id: vesselId, name: vesselName },
                            declaration: declarationOf(p),
                            start: recordDate(p, 'inception') || undefined,
                            end: recordDate(p, 'end') || undefined
                          }
                        ]}
                        onChanged={() => void declarations.reload()}
                      />
                    )}
                    <PolicyAssuredList
                      assureds={p.assureds}
                      onAdd={() =>
                        linkedOf(p) ? openLinkedPolicy(p, 'insured') : openEditModal(p)
                      }
                    />
                    <PolicyEndorsements
                      policy={p}
                      onChanged={onReload}
                      onEdit={(edit) => onEndorse({ policyId: p.id, edit })}
                    />
                    <RecordBlueCards policy={p} onChanged={onReload} />
                    <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                      {linkedOf(p) && (
                        <button
                          onClick={() => openLinkedPolicy(p)}
                          className="btn-secondary"
                          title={`Open policy ${p.linkedPolicyNumber || ''}`}
                          style={{
                            fontSize: '0.8rem',
                            padding: '4px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <ExternalLink size={14} /> Open policy
                        </button>
                      )}
                      {(!linkedOf(p) ||
                        // The app's policy is signed on its page; its endorsements can come back
                        // signed by hand
                        p.endorsements?.some((e) => e.state === 'issued' || e.state === 'draft')) &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() =>
                              openSignedScan(p.id, p.linkedPolicyNumber || p.policyNumber)
                            }
                            className="btn-secondary"
                            title="Split the signed scan (policy, advices, blue cards, endorsements), name the files and save them in the policy folder"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <ScanLine size={14} /> Signed scan
                          </button>
                        )}
                      {p.signedFolder && hasPermission('policies:manage') && (
                        <>
                          <button
                            onClick={() => openSignedFiles(p.id)}
                            className="btn-secondary"
                            title="Open the folder of the signed files"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <FolderOpen size={14} /> Files
                          </button>
                          <button
                            onClick={() => void openSignedEmail(p.id)}
                            className="btn-secondary"
                            title="Prepare the email with the signed files"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <Mail size={14} /> Email
                          </button>
                        </>
                      )}
                      {hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber) &&
                        p.status !== 'cancelled' &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() => onEndorse({ policyId: p.id })}
                            className="btn-secondary"
                            title="Write an endorsement of this policy as a Word file"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <FileText size={14} /> Endorsement
                          </button>
                        )}
                      {p.status === 'cancelled' &&
                        hasRealPolicyNumber(p.linkedPolicyNumber || p.policyNumber) &&
                        // Put back without its paper and cancelled again: a new one is needed
                        (!openCancellation(p.endorsements || []) ||
                          (/^Put back in force from /m.test(p.notes || '') &&
                            openCancellation(p.endorsements || [])?.date !== p.cancelledOn)) &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() =>
                              onEndorse({
                                policyId: p.id,
                                date: p.cancelledOn || undefined,
                                // Renamed that day by its sale: the page shows the name before
                                before: p.cancelledOn
                                  ? beforeCancelled(
                                      p.cancelledOn,
                                      p.waitingSince,
                                      nameHistory,
                                      vesselName
                                    )
                                  : undefined,
                                cancel: {
                                  reason: p.cancelReason || '',
                                  time: timeInNotes(p.notes),
                                  returns: { [p.id]: creditInNotes(p.notes) }
                                }
                              })
                            }
                            className="btn-secondary"
                            title="Write the endorsement that cancels this policy as a Word file"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <FileText size={14} /> Cancellation endorsement
                          </button>
                        )}
                      {p.status === 'cancelled' && hasPermission('policies:manage') && (
                        <button
                          onClick={() => setPutBackId(p.id)}
                          className="btn-secondary"
                          title="Cancelled by mistake, or the cancellation is withdrawn"
                          style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                        >
                          <RotateCcw size={14} /> Put back in force
                        </button>
                      )}
                      {/* Put back after its cancellation was sent, the paper not written yet */}
                      {p.status === 'active' &&
                        openCancellation(p.endorsements || []) &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() =>
                              onEndorse({
                                policyId: p.id,
                                date: openCancellation(p.endorsements || [])?.date || undefined,
                                reinstate: {
                                  time: timeInNotes(p.notes),
                                  charges: { [p.id]: creditInNotes(p.notes) }
                                }
                              })
                            }
                            className="btn-secondary"
                            title="Write the endorsement that withdraws the cancellation as a Word file"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <FileText size={14} /> Reinstatement endorsement
                          </button>
                        )}
                      {/* An app policy has them on its own page */}
                      {!linkedOf(p) &&
                        !p.policyDocumentId &&
                        p.status !== 'cancelled' &&
                        policyTypes.find((t) => t.id === p.policyTypeId)?.code === 'P' &&
                        hasRealPolicyNumber(p.policyNumber) &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() => setCardsFor(p.id)}
                            className="btn-secondary"
                            title="Issue the blue cards as Word files, or cancel and replace them"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            <CreditCard size={14} /> Blue cards
                          </button>
                        )}
                      <CopyButton
                        text={policyLine(p)}
                        what="vessel, cover, period and number in one line"
                        label="Copy line"
                      />
                      {/* A policy made in the app is edited on its own page */}
                      {linkedOf(p) ? (
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() => openLinkedPolicy(p, 'period')}
                            className="btn-secondary"
                            title="Edit the policy on its page"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            Edit policy
                          </button>
                        )
                      ) : (
                        <button
                          onClick={() => openEditModal(p)}
                          className="btn-secondary"
                          style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                        >
                          Edit
                        </button>
                      )}
                      <button
                        onClick={() => handleRenewPolicy(p)}
                        className="btn-primary"
                        style={{
                          fontSize: '0.8rem',
                          padding: '4px 12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <RefreshCcw size={14} /> Renew
                      </button>
                      {p.status === 'active' &&
                        linkedOf(p)?.linkedPolicyStatus !== 'active' &&
                        hasPermission('policies:manage') && (
                          <button
                            onClick={() => setCancelPolicyId(p.id)}
                            className="btn-secondary"
                            title="Cancel the policy from a date, with or without its return premium"
                            style={{ fontSize: '0.8rem', padding: '4px 12px' }}
                          >
                            Cancel policy
                          </button>
                        )}
                      <button
                        onClick={() => handleDeletePolicy(p.id)}
                        style={{
                          background: 'rgba(255,77,77,0.12)',
                          border: '1px solid rgba(255,77,77,0.35)',
                          color: 'var(--danger)',
                          borderRadius: '8px',
                          fontSize: '0.8rem',
                          padding: '4px 12px',
                          cursor: 'pointer'
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div>
          <EmptyState
            icon={<ClipboardList size={40} />}
            title={dynamicPolicies.length > 0 ? 'No matching policies' : 'No policies yet'}
            text={
              dynamicPolicies.length > 0
                ? 'Try switching to a different type tab.'
                : 'Add a policy to start tracking insurance coverage.'
            }
          />
        </div>
      )}

      {putBackId && (
        <PutBack
          target={{ recordId: putBackId }}
          onClose={() => setPutBackId(null)}
          onDone={() => {
            setPutBackId(null)
            onReload()
          }}
        />
      )}

      {cancelPolicyId && (
        <CancelVesselPolicy
          policyId={cancelPolicyId}
          vesselId={vesselId}
          vesselName={vesselName}
          onClose={() => setCancelPolicyId(null)}
          onDone={() => {
            setCancelPolicyId(null)
            onReload()
          }}
          onUndone={onReload}
        />
      )}

      {/* Add/Edit Modal */}
      {showAddModal && (
        <Modal
          title={editingPolicyId ? 'Edit Policy' : 'Add Policy'}
          onClose={() => setShowAddModal(false)}
          width={editingPolicyId ? 860 : 600}
          guard
          footer={
            <>
              <button onClick={() => setShowAddModal(false)} className="btn-secondary">
                Cancel
              </button>
              {!editingPolicyId && hasPermission('policies:manage') && (
                <button
                  onClick={() => void handleSavePolicy(true)}
                  className="btn-secondary"
                  title="Add the policy, then split and file its signed scan"
                >
                  <ScanLine size={16} /> Add and open signed scan
                </button>
              )}
              <button onClick={() => void handleSavePolicy()} className="btn-primary">
                {formCancels
                  ? 'Save and cancel policy'
                  : `${editingPolicyId ? 'Update' : 'Add'} Policy`}
              </button>
            </>
          }
        >
          <div>
            <div className="form-grid cols-2">
              {!editingPolicyId && (
                <Field label="Policy type" span="all">
                  <select
                    name="policyType"
                    value={formTypeId}
                    onChange={(e) => {
                      setFormTypeId(e.target.value)
                      setFormConditionId('')
                      setFormValues({})
                    }}
                  >
                    {policyTypes.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Policy number">
                <input
                  type="text"
                  value={formNumber}
                  onChange={(e) => setFormNumber(e.target.value)}
                />
              </Field>
              <Field label="Status">
                <select
                  value={formStatus}
                  disabled={editingPolicy?.status === 'cancelled'}
                  onChange={(e) => setFormStatus(e.target.value as typeof formStatus)}
                >
                  <option value="active">Active</option>
                  <option value="expired">Expired</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="inactive">Inactive</option>
                </select>
                {editingPolicy?.status === 'cancelled' && (
                  <span className="field-hint">
                    To undo the cancellation, use Put back in force on the policy.
                  </span>
                )}
                {formCancels && (
                  <span className="field-hint">
                    The cancellation window opens after this: date, reason and return premium.
                  </span>
                )}
              </Field>
              <Field label="Currency">
                <select value={formCurrency} onChange={(e) => setFormCurrency(e.target.value)}>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </Field>
              {typeCondsForForm.length > 0 && (
                <Field label="Condition">
                  <select
                    value={formConditionId}
                    onChange={(e) => setFormConditionId(e.target.value)}
                  >
                    <option value="">None</option>
                    {typeCondsForForm.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Customer / broker">
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                  {(['broker', 'direct'] as const).map((ct) => (
                    <button
                      key={ct}
                      type="button"
                      onClick={() => setFormCustomerType(ct)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: '6px',
                        fontSize: '0.82rem',
                        fontWeight: formCustomerType === ct ? 600 : 400,
                        border:
                          formCustomerType === ct
                            ? '1.5px solid var(--accent-primary)'
                            : '1px solid var(--input-border)',
                        background: formCustomerType === ct ? 'var(--accent-tint)' : 'transparent',
                        color:
                          formCustomerType === ct
                            ? 'var(--accent-primary)'
                            : 'var(--text-secondary)',
                        cursor: 'pointer',
                        textTransform: 'capitalize'
                      }}
                    >
                      {ct}
                    </button>
                  ))}
                </div>
                <Combobox
                  aria-label={formCustomerType === 'direct' ? 'Customer' : 'Broker'}
                  placeholder={
                    formCustomerType === 'direct' ? 'Search customer...' : 'Search broker...'
                  }
                  // While the field has the focus it shows the search, otherwise the pick
                  value={
                    brokerDropdownOpen
                      ? brokerSearch
                      : entities.find((e) => e.id === formBrokerId)?.name || ''
                  }
                  onInputChange={(t) => {
                    setBrokerSearch(t)
                    setBrokerDropdownOpen(true)
                  }}
                  onFocus={() => {
                    setBrokerDropdownOpen(true)
                    setBrokerSearch('')
                  }}
                  onBlur={() => setBrokerDropdownOpen(false)}
                  options={[{ id: '', name: 'None' } as Entity, ...entities]}
                  filter={(opts, q) => {
                    const t = q.trim().toLowerCase()
                    return t ? opts.filter((e) => e.id && e.name.toLowerCase().includes(t)) : opts
                  }}
                  getKey={(e) => e.id || 'none'}
                  getLabel={(e) => e.name}
                  renderOption={(e) =>
                    e.id ? (
                      <span
                        style={{
                          color: e.id === formBrokerId ? 'var(--accent-primary)' : undefined,
                          fontWeight: e.id === formBrokerId ? 600 : 400
                        }}
                      >
                        {e.name}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                        None
                      </span>
                    )
                  }
                  onSelect={(e) => {
                    setFormBrokerId(e.id)
                    if (!e.id) setFormCustomerType('')
                    else if (!formCustomerType) setFormCustomerType('broker')
                    setBrokerDropdownOpen(false)
                    setBrokerSearch('')
                  }}
                  footer={(q, close) => {
                    const name = q.trim()
                    if (
                      !name ||
                      entities.some((e) => e.name.trim().toLowerCase() === name.toLowerCase())
                    )
                      return null
                    return (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ width: '100%', justifyContent: 'flex-start' }}
                        disabled={creatingBroker}
                        onClick={() => {
                          close()
                          void createBroker(name).then((id) => {
                            if (!id) return
                            setFormBrokerId(id)
                            if (!formCustomerType) setFormCustomerType('broker')
                            setBrokerSearch('')
                            setBrokerDropdownOpen(false)
                          })
                        }}
                      >
                        <Plus size={13} /> Create “{name}” as a new{' '}
                        {formCustomerType === 'direct' ? 'customer' : 'broker'}
                      </button>
                    )
                  }}
                />
              </Field>
            </div>

            {/* Dynamic characteristic fields */}
            {typeCharsForForm.length > 0 && (
              <div className="form-section" style={{ marginTop: '16px' }}>
                <h4 className="form-section-title">Characteristics</h4>
                <div className="form-grid cols-2">
                  {typeCharsForForm.map((c) => (
                    <Field key={c.id} label={c.name} required={c.isRequired}>
                      {c.fieldType === 'text' && (
                        <input
                          type="text"
                          name={`policy_${c.id}`}
                          value={(formValues[c.id] as string | number) || ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                        />
                      )}
                      {c.fieldType === 'date' && (
                        <DateInput
                          value={String(formValues[c.id] || '')}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          min="1900-01-01"
                          max="2100-12-31"
                        />
                      )}
                      {c.fieldType === 'amount' && (
                        <input
                          type="number"
                          step="0.01"
                          value={(formValues[c.id] as string | number) || ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                        />
                      )}
                      {c.fieldType === 'boolean' && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginTop: '4px'
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={!!formValues[c.id]}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [c.id]: e.target.checked }))
                            }
                          />{' '}
                          Yes
                        </label>
                      )}
                      {c.fieldType === 'select' && c.selectOptions && (
                        <select
                          value={(formValues[c.id] as string | number) || ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                        >
                          <option value="">Select...</option>
                          {c.selectOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}
                    </Field>
                  ))}
                  {formShort.days > 0 && (
                    <AnnualPremiumField
                      days={formShort.days}
                      charged={formShort.charged}
                      value={formAnnual}
                      discounted={!!(formShort.ncb || formShort.upcc)}
                      onChange={setFormAnnual}
                    />
                  )}
                  {!!(formShort.ncb || formShort.upcc) && (
                    <BeforeDiscountField
                      short={formShort.days > 0}
                      payable={formShort.days ? formAnnual : formShort.charged}
                      ncb={formShort.ncb}
                      upcc={formShort.upcc}
                      value={formBefore}
                      onChange={setFormBefore}
                    />
                  )}
                </div>
              </div>
            )}

            <AcceptQuotation
              vesselId={vesselId}
              policyTypeId={formTypeId}
              start={formStart}
              policyId={editingPolicyId}
              preselect={
                !editingPolicyId ||
                !hasRealPolicyNumber(
                  dynamicPolicies.find((x) => x.id === editingPolicyId)?.policyNumber
                )
              }
              value={formAccepts}
              onChange={setFormAccepts}
            />

            <div className="form-grid" style={{ marginTop: '14px' }}>
              <Field label="Notes" span="all">
                <textarea
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  rows={2}
                  style={{ resize: 'vertical' }}
                />
              </Field>
            </div>

            {editingPolicyId ? (
              <PolicyAssuredsEditor
                vesselId={vesselId}
                policyId={editingPolicyId}
                rows={formAssureds}
                onChange={setFormAssureds}
                entities={entities}
              />
            ) : (
              <div
                style={{ marginTop: '14px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}
              >
                {formStatus === 'active'
                  ? "The vessel's current assureds are copied to this policy when you add it. You can change them afterwards."
                  : 'A policy that is not active starts with no assured. You can add them afterwards.'}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Confirmation Modal */}
      {confirmation.show && (
        <ConfirmationModal
          title={confirmation.title}
          message={confirmation.message}
          isDangerous={confirmation.isDangerous}
          onConfirm={confirmation.onConfirm}
          onCancel={() => setConfirmation((prev) => ({ ...prev, show: false }))}
        />
      )}
      {cardsFor && (
        <BlueCardsReissue
          key={cardsFor}
          record={{ id: cardsFor, vesselId }}
          onClose={() => setCardsFor(null)}
          onDone={() => {
            setCardsFor(null)
            onReload()
            onVesselChanged()
          }}
        />
      )}
      {scanPolicyId && (
        <Suspense fallback={null}>
          <SignedScanModal
            key={scanPolicyId}
            vessel={{
              id: vesselId,
              name: vesselName,
              imo: imoNumber,
              former: nameHistory.map((h) => h.previousName)
            }}
            vesselPolicyId={scanPolicyId === 'new' ? undefined : scanPolicyId}
            records={dynamicPolicies}
            policyTypes={policyTypes}
            characteristics={characteristics}
            conditions={conditions}
            entities={entities}
            onCreateCustomer={createBroker}
            onClose={() => setScanPolicyId(null)}
            onSaved={() => {
              onReload()
              void wordChecks.reload()
            }}
            onVesselChanged={onVesselChanged}
          />
        </Suspense>
      )}
      {checkingWord !== null && (
        <Suspense fallback={null}>
          <WordPolicyCheck
            vessel={{ id: vesselId, name: vesselName }}
            number={checkingWord}
            onClose={() => {
              setCheckingWord(null)
              void wordChecks.reload()
            }}
          />
        </Suspense>
      )}
      {mailScan && (
        <Suspense fallback={null}>
          <SignedScanEmail
            vesselPolicyId={mailScan.id}
            {...mailScan.saved}
            settings={mailScan.settings}
            onClose={() => setMailScan(null)}
          />
        </Suspense>
      )}
    </div>
  )
}

// ==================== Vessel Template Generate Modal ====================
function VesselTemplateGenerateModal({
  vesselId,
  vesselName,
  onClose,
  showSuccess,
  showError
}: {
  vesselId: string
  vesselName: string
  onClose: () => void
  showSuccess: (msg: string) => void
  showError: (msg: string) => void
}): React.JSX.Element {
  const [templates, setTemplates] = useState<DocumentTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState<string | null>(null)

  useEffect(() => {
    window.api
      .docTemplateGetAll()
      .then((result) => {
        if (Array.isArray(result)) setTemplates(result)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const handleGenerate = async (templateId: string): Promise<void> => {
    try {
      setGenerating(templateId)
      const tpl = templates.find((t) => t.id === templateId)
      if (!tpl?.body) {
        showError('Template has no body content')
        return
      }
      const { buildTemplateContext, resolveTemplatePlaceholders, generateTemplateDocx } =
        await import('../services/DocumentTemplateExportService')
      const ctx = await buildTemplateContext({ vesselId })
      const resolvedHtml = resolveTemplatePlaceholders(tpl.body, ctx)
      const fileName = `${tpl.name.replace(/\s+/g, '_')}_${vesselName.replace(/\s+/g, '_')}`
      await generateTemplateDocx(resolvedHtml, fileName)
      showSuccess('Document generated')
      onClose()
    } catch {
      showError('Failed to generate document')
    } finally {
      setGenerating(null)
    }
  }

  return (
    <Modal
      title="Generate from Template"
      icon={<FileText size={18} />}
      onClose={onClose}
      width={440}
      guard
    >
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
        Select a template to generate a document pre-filled with data for{' '}
        <strong>{vesselName}</strong>.
      </p>
      <div>
        {loading ? (
          <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '20px' }}>
            Loading...
          </div>
        ) : templates.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '20px' }}>
            No templates available. Upload templates in Document Templates page.
          </div>
        ) : (
          templates.map((t) => (
            <div
              key={t.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: '8px',
                marginBottom: '4px',
                border: '1px solid var(--input-border)',
                background: 'var(--input-bg)'
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: '0.88rem' }}>{t.name}</div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    gap: '6px',
                    alignItems: 'center',
                    marginTop: '2px'
                  }}
                >
                  <span
                    style={{
                      padding: '1px 5px',
                      borderRadius: '3px',
                      fontSize: '0.7rem',
                      background: 'var(--accent-tint)',
                      color: 'var(--accent-primary)'
                    }}
                  >
                    {t.category}
                  </span>
                  {t.placeholders && t.placeholders.length > 0 && (
                    <span>
                      {t.placeholders.length} placeholder{t.placeholders.length !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>
              <button
                className="btn-primary"
                onClick={() => handleGenerate(t.id)}
                disabled={generating !== null}
                style={{
                  padding: '5px 12px',
                  fontSize: '0.8rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                {generating === t.id ? (
                  'Generating...'
                ) : (
                  <>
                    <Download size={13} /> Generate
                  </>
                )}
              </button>
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}

// ==================== Vessel Activity (formerly Timeline + History) ====================

/** Format audit values: add thousand separators if the value is a plain number */
function formatAuditValue(val: string | null | undefined): string {
  if (!val) return ''
  const num = Number(val)
  if (!isNaN(num) && String(num) === val.trim()) return num.toLocaleString()
  return displayDates(val)
}

interface TimelineEvent {
  date: string
  type: 'audit' | 'document' | 'policy' | 'survey' | 'warranty' | 'sanctions'
  title: string
  subtitle?: string
  oldValue?: string | null
  newValue?: string | null
  changedBy?: string
  iconType: string
  color: string
}

interface MergedEvent {
  date: string
  type: string
  title: string
  count: number
  items: TimelineEvent[]
  icon: string
  color: string
}

const TIMELINE_PAGE_SIZE = 50

const TIMELINE_TYPE_META: Record<string, { label: string; color: string }> = {
  audit: { label: 'Changes', color: '#6495ed' },
  document: { label: 'Documents', color: '#00aac8' },
  policy: { label: 'Policies', color: '#9370db' },
  survey: { label: 'Surveys', color: '#22c55e' },
  warranty: { label: 'Warranties', color: '#f59e0b' },
  sanctions: { label: 'Sanctions', color: '#ef4444' }
}

function VesselTimeline({
  vesselId,
  isLight
}: {
  vesselId: string
  isLight: boolean
}): React.JSX.Element {
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [visibleCount, setVisibleCount] = useState(TIMELINE_PAGE_SIZE)
  const [typeFilter, setTypeFilter] = useState<string>('all')
  // Local YYYY-MM-DD (NOT UTC) so the range matches the server-local audit timestamps
  const localDateKey = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [dateFrom, setDateFrom] = useState<string>(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear() - 1)
    return localDateKey(d)
  })
  const [dateTo, setDateTo] = useState<string>(() => localDateKey(new Date()))
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())
  const [activitySearch, setActivitySearch] = useState('')

  // A different vessel restarts the timeline (store-previous-prop pattern)
  const [prevVesselId, setPrevVesselId] = useState(vesselId)
  if (vesselId !== prevVesselId) {
    setPrevVesselId(vesselId)
    setLoading(true)
    setVisibleCount(TIMELINE_PAGE_SIZE)
  }

  useEffect(() => {
    let cancelled = false

    const load = async (): Promise<void> => {
      const allEvents: TimelineEvent[] = []

      try {
        const [auditLog, docs, policies, surveys, warranties, sanctionsResults] = await Promise.all(
          [
            window.api.getVesselAuditLog(vesselId).catch(() => []),
            window.api.getVesselDocuments(vesselId).catch(() => []),
            window.api.getVesselDynamicPolicies(vesselId).catch(() => []),
            window.api.getConditionSurveys(vesselId).catch(() => []),
            window.api.surveyWarrantyGetByVessel(vesselId).catch(() => []),
            window.api.complianceGetCheckResults().catch(() => [])
          ]
        )

        // Audit log entries
        if (Array.isArray(auditLog)) {
          for (const entry of auditLog) {
            const isAssured = entry.fieldName?.toLowerCase().includes('assured')
            // Already says what happened ("Former Name Removed"): no "changed" after it
            const isEvent = isAssured || /\b(removed|linked)$/i.test(entry.fieldName || '')
            allEvents.push({
              date: entry.changedAt || '',
              type: 'audit',
              title: isEvent ? entry.fieldName : `${entry.fieldName} changed`,
              subtitle: isEvent
                ? displayDates(entry.newValue || entry.oldValue) || undefined
                : entry.oldValue && entry.newValue
                  ? `${entry.oldValue} → ${entry.newValue}`
                  : entry.newValue
                    ? `Set to ${entry.newValue}`
                    : undefined,
              oldValue: entry.oldValue,
              newValue: entry.newValue,
              changedBy: entry.changedBy,
              iconType: isAssured ? 'assured' : 'audit',
              color: isAssured ? '#c084fc' : '#6495ed'
            })
          }
        }

        // Document uploads
        const allDocTypes = await window.api.getDocumentTypes().catch((): DocumentType[] => [])
        const customTypes = await window.api
          .getVesselCustomDocTypes(vesselId)
          .catch((): VesselCustomDocType[] => [])
        const docTypeMap = new Map(
          [...allDocTypes, ...asArray<VesselCustomDocType>(customTypes)].map(
            (dt) => [dt.id, dt.name] as const
          )
        )
        if (Array.isArray(docs)) {
          for (const doc of docs) {
            if (doc.uploadedDate) {
              const docTypeName = docTypeMap.get(doc.documentTypeId) || 'Document'
              // Its "... linked" entry of the same day says the same: shown once
              const same = allEvents.findIndex(
                (ev) =>
                  ev.type === 'audit' &&
                  ev.title === `${docTypeName} linked` &&
                  ev.date.slice(0, 10) === doc.uploadedDate!.slice(0, 10)
              )
              if (same >= 0) allEvents.splice(same, 1)
              allEvents.push({
                date: doc.uploadedDate,
                type: 'document',
                title: `${docTypeName} uploaded`,
                subtitle: doc.uploadedBy ? `by ${doc.uploadedBy}` : undefined,
                iconType: 'document',
                color: '#00aac8'
              })
            }
          }
        }

        // Policies
        if (Array.isArray(policies)) {
          for (const p of policies) {
            if (p.createdAt) {
              allEvents.push({
                date: p.createdAt,
                type: 'policy',
                title: `Policy created`,
                subtitle: p.policyNumber || undefined,
                iconType: 'policy',
                color: '#9370db'
              })
            }
          }
        }

        // Surveys
        if (Array.isArray(surveys)) {
          for (const s of surveys) {
            if (s.surveyDate) {
              allEvents.push({
                date: s.surveyDate,
                type: 'survey',
                title: `Survey: ${s.surveyType || 'Condition'}`,
                subtitle: s.location || undefined,
                iconType: 'survey',
                color: '#22c55e'
              })
            }
          }
        }

        // Warranties
        if (Array.isArray(warranties)) {
          for (const w of warranties) {
            if (w.createdAt) {
              const statusLabel =
                w.status === 'completed' ? 'Completed' : w.status === 'waived' ? 'Waived' : 'Open'
              allEvents.push({
                date: w.createdAt,
                type: 'warranty',
                title: `Warranty: ${w.description || 'Created'}`,
                subtitle: statusLabel,
                iconType: 'warranty',
                color: '#f59e0b'
              })
            }
          }
        }

        // Sanctions check results for this vessel
        if (Array.isArray(sanctionsResults)) {
          const vesselResults = sanctionsResults.filter(
            (r) => r.entityType === 'vessel' && r.entityId === vesselId
          )
          for (const r of vesselResults) {
            const isPending = r.status === 'pending_review'
            allEvents.push({
              date: r.createdAt || '',
              type: 'sanctions',
              title: `Sanctions check: ${r.entityName || 'Unknown'}`,
              subtitle: `Score: ${r.matchScore || 0}%`,
              iconType: 'sanctions',
              color: isPending ? 'var(--danger)' : '#22c55e'
            })
          }
        }
      } catch {
        /* ignore */
      }

      // Sort by date descending
      allEvents.sort((a, b) => {
        const da = new Date(a.date).getTime() || 0
        const db = new Date(b.date).getTime() || 0
        return db - da
      })

      if (!cancelled) {
        setEvents(allEvents)
        setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [vesselId])

  // Compute type counts for filter chips
  const typeCounts: Record<string, number> = {}
  for (const ev of events) {
    typeCounts[ev.type] = (typeCounts[ev.type] || 0) + 1
  }

  // Filter by type, date range, and search
  const filteredEvents = events.filter((ev) => {
    if (typeFilter !== 'all' && ev.type !== typeFilter) return false
    if (ev.date) {
      // Date strings come back space-separated ("2026-06-22 06:46:11"), not ISO with 'T',
      // so take the first 10 chars (YYYY-MM-DD) rather than split on 'T'.
      const evDate = String(ev.date).slice(0, 10)
      if (dateFrom && evDate < dateFrom) return false
      if (dateTo && evDate > dateTo) return false
    }
    if (activitySearch.trim()) {
      const q = activitySearch.toLowerCase()
      const searchable = [ev.title, ev.subtitle, ev.oldValue, ev.newValue, ev.changedBy]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!searchable.includes(q)) return false
    }
    return true
  })

  const visibleEvents = filteredEvents.slice(0, visibleCount)

  // Group by month+year, then merge same-day events of same type
  const MONTH_LABELS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ]

  const monthGroups: { label: string; key: string; merged: MergedEvent[] }[] = []
  let curMonthKey = ''
  for (const ev of visibleEvents) {
    const d = ev.date ? new Date(ev.date) : null
    const mKey = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : 'unknown'
    const mLabel = d ? `${MONTH_LABELS[d.getMonth()]} ${d.getFullYear()}` : 'Unknown'
    if (mKey !== curMonthKey) {
      curMonthKey = mKey
      monthGroups.push({ label: mLabel, key: mKey, merged: [] })
    }
    const dateStr = ev.date
      ? ev.date.includes('T')
        ? ev.date.split('T')[0]
        : ev.date.substring(0, 10)
      : ''
    const groupKey = `${dateStr}|${ev.type}`
    const currentGroup = monthGroups[monthGroups.length - 1]
    const existing = currentGroup.merged.find((m) => `${m.date}|${m.type}` === groupKey)
    if (existing) {
      existing.count++
      existing.items.push(ev)
      if (ev.type === 'document') {
        existing.title = `${existing.count} documents uploaded`
      } else if (ev.type === 'audit') {
        existing.title = `${existing.count} field changes`
      } else if (ev.type === 'policy') {
        existing.title = `${existing.count} policies created`
      } else if (ev.type === 'survey') {
        existing.title = `${existing.count} surveys`
      } else if (ev.type === 'warranty') {
        existing.title = `${existing.count} warranties`
      } else if (ev.type === 'sanctions') {
        existing.title = `${existing.count} sanctions checks`
      }
    } else {
      currentGroup.merged.push({
        date: dateStr,
        type: ev.type,
        title: ev.title,
        count: 1,
        items: [ev],
        icon: ev.iconType,
        color: ev.color
      })
    }
  }

  const toggleExpanded = (key: string): void => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const getIcon = (iconType: string): React.JSX.Element => {
    switch (iconType) {
      case 'audit':
        return <Edit3 size={14} />
      case 'assured':
        return <Users size={14} />
      case 'document':
        return <FileText size={14} />
      case 'policy':
        return <Shield size={14} />
      case 'survey':
        return <ClipboardList size={14} />
      case 'warranty':
        return <AlertCircle size={14} />
      case 'sanctions':
        return <Search size={14} />
      default:
        return <GitCommit size={14} />
    }
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
        <Loader2 size={24} className="spin" style={{ marginBottom: '12px' }} />
        <div>Loading timeline...</div>
      </div>
    )
  }

  if (events.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
        No timeline events found for this vessel.
      </div>
    )
  }

  return (
    <div className="fade-in" style={{ maxWidth: '800px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
        <GitCommit size={20} color="var(--accent-primary)" />
        <span style={{ fontWeight: 600, fontSize: '1.1rem' }}>Activity</span>
        <span
          style={{
            padding: '2px 10px',
            borderRadius: '12px',
            background: 'rgba(var(--accent-primary-rgb), 0.1)',
            color: 'var(--accent-primary)',
            fontSize: '0.78rem',
            fontWeight: 600
          }}
        >
          {filteredEvents.length}
        </span>
        <div style={{ position: 'relative', marginLeft: 'auto' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)'
            }}
          />
          <input
            type="text"
            value={activitySearch}
            onChange={(e) => {
              setActivitySearch(e.target.value)
              setVisibleCount(TIMELINE_PAGE_SIZE)
            }}
            placeholder="Search activity..."
            style={{
              padding: '5px 10px 5px 28px',
              borderRadius: '8px',
              border: '1px solid var(--input-border)',
              background: 'var(--input-bg, transparent)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
              width: '200px'
            }}
          />
        </div>
      </div>

      {/* Filter chips */}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '12px', flexWrap: 'wrap' }}>
        <button
          onClick={() => {
            setTypeFilter('all')
            setVisibleCount(TIMELINE_PAGE_SIZE)
          }}
          style={{
            padding: '4px 12px',
            borderRadius: '14px',
            border:
              typeFilter === 'all'
                ? '1.5px solid var(--accent-primary)'
                : '1px solid var(--glass-border-color)',
            background:
              typeFilter === 'all' ? 'rgba(var(--accent-primary-rgb), 0.12)' : 'transparent',
            color: typeFilter === 'all' ? 'var(--accent-primary)' : 'var(--text-secondary)',
            fontSize: '0.78rem',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '5px'
          }}
        >
          All <span style={{ opacity: 0.7 }}>{events.length}</span>
        </button>
        {Object.entries(TIMELINE_TYPE_META).map(([key, meta]) => {
          const cnt = typeCounts[key] || 0
          if (cnt === 0) return null
          const isActive = typeFilter === key
          return (
            <button
              key={key}
              onClick={() => {
                setTypeFilter(key)
                setVisibleCount(TIMELINE_PAGE_SIZE)
              }}
              style={{
                padding: '4px 12px',
                borderRadius: '14px',
                border: isActive
                  ? `1.5px solid ${meta.color}`
                  : '1px solid var(--glass-border-color)',
                background: isActive ? `${meta.color}18` : 'transparent',
                color: isActive ? meta.color : 'var(--text-secondary)',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              {meta.label} <span style={{ opacity: 0.7 }}>{cnt}</span>
            </button>
          )
        })}
      </div>

      {/* Date range filter */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', alignItems: 'center' }}>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
          From
        </span>
        <DateInput
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value)
            setVisibleCount(TIMELINE_PAGE_SIZE)
          }}
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            fontSize: '0.82rem',
            background: 'var(--input-bg)',
            color: 'var(--text-primary)',
            border: '1px solid var(--input-border)',
            colorScheme: isLight ? 'light' : 'dark'
          }}
        />
        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
          To
        </span>
        <DateInput
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value)
            setVisibleCount(TIMELINE_PAGE_SIZE)
          }}
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            fontSize: '0.82rem',
            background: 'var(--input-bg)',
            color: 'var(--text-primary)',
            border: '1px solid var(--input-border)',
            colorScheme: isLight ? 'light' : 'dark'
          }}
        />
      </div>

      <div style={{ position: 'relative', paddingLeft: '32px' }}>
        {/* Vertical line */}
        <div
          style={{
            position: 'absolute',
            left: '11px',
            top: '0',
            bottom: '0',
            width: '2px',
            background: isLight
              ? 'rgba(var(--accent-primary-rgb), 0.2)'
              : 'rgba(var(--accent-primary-rgb), 0.15)'
          }}
        />

        {monthGroups.map((group) => (
          <div key={group.key}>
            {/* Month header — sticky */}
            <div
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 2,
                marginBottom: '16px',
                marginTop: '8px',
                marginLeft: '-32px',
                paddingLeft: '32px'
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: '0',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '24px',
                  height: '24px',
                  borderRadius: '50%',
                  background: 'var(--accent-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Calendar size={12} color="#fff" />
              </div>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: '1rem',
                  color: 'var(--text-primary)',
                  background: isLight ? '#f4f6fb' : '#14172a',
                  padding: '4px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--glass-border-color)'
                }}
              >
                {group.label}
              </span>
            </div>

            {group.merged.map((me, idx) => {
              const expandKey = `${group.key}-${me.date}-${me.type}`
              const isExpanded = expandedKeys.has(expandKey)
              const isMerged = me.count > 1
              return (
                <div key={`${group.key}-${idx}`}>
                  <div
                    style={{
                      position: 'relative',
                      marginBottom: '12px',
                      padding: '10px 16px',
                      background: 'color-mix(in srgb, var(--text-primary) 2%, transparent)',
                      borderRadius: '8px',
                      borderLeft: `3px solid ${me.color}`,
                      transition: 'background 0.15s',
                      cursor: isMerged ? 'pointer' : 'default'
                    }}
                    onClick={isMerged ? () => toggleExpanded(expandKey) : undefined}
                  >
                    {/* Dot on the line */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '-37px',
                        top: '14px',
                        width: '12px',
                        height: '12px',
                        borderRadius: '50%',
                        background: me.color,
                        border: `2px solid ${isLight ? '#f4f6fb' : '#14172a'}`
                      }}
                    />

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '2px'
                      }}
                    >
                      <span style={{ color: me.color, display: 'flex', alignItems: 'center' }}>
                        {getIcon(me.icon)}
                      </span>
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: '0.88rem',
                          color: 'var(--text-primary)'
                        }}
                      >
                        {me.title}
                      </span>
                      {isMerged && (
                        <span
                          style={{
                            padding: '1px 8px',
                            borderRadius: '10px',
                            background: `${me.color}20`,
                            color: me.color,
                            fontSize: '0.7rem',
                            fontWeight: 700
                          }}
                        >
                          {me.count}
                        </span>
                      )}
                      {isMerged && (
                        <ChevronDown
                          size={14}
                          style={{
                            color: 'var(--text-secondary)',
                            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 0.15s'
                          }}
                        />
                      )}
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: '0.75rem',
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Clock size={11} />
                        {me.date ? formatDate(me.date) : 'Unknown'}
                      </span>
                    </div>
                    {!isMerged &&
                    me.type === 'audit' &&
                    (me.items[0]?.oldValue || me.items[0]?.newValue) ? (
                      <div
                        style={{
                          fontSize: '0.8rem',
                          paddingLeft: '22px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        {me.items[0].oldValue && (
                          <span
                            style={{
                              textDecoration: 'line-through',
                              color: 'var(--text-secondary)',
                              opacity: 0.7
                            }}
                          >
                            {formatAuditValue(me.items[0].oldValue)}
                          </span>
                        )}
                        {me.items[0].oldValue && me.items[0].newValue && (
                          <ArrowRight size={10} style={{ color: 'var(--text-secondary)' }} />
                        )}
                        {me.items[0].newValue && (
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {formatAuditValue(me.items[0].newValue)}
                          </span>
                        )}
                        {me.items[0].changedBy && (
                          <span
                            style={{
                              marginLeft: 'auto',
                              fontSize: '0.72rem',
                              color: 'var(--text-secondary)'
                            }}
                          >
                            by {me.items[0].changedBy}
                          </span>
                        )}
                      </div>
                    ) : !isMerged && me.items[0]?.subtitle ? (
                      <div
                        style={{
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          paddingLeft: '22px'
                        }}
                      >
                        {me.items[0].subtitle}
                      </div>
                    ) : null}
                  </div>

                  {/* Expanded items */}
                  {isMerged && isExpanded && (
                    <div
                      style={{
                        marginLeft: '20px',
                        marginBottom: '12px',
                        borderLeft: `2px solid ${me.color}30`,
                        paddingLeft: '12px'
                      }}
                    >
                      {me.items.map((ev, eIdx) => (
                        <div
                          key={eIdx}
                          style={{
                            padding: '6px 12px',
                            marginBottom: '4px',
                            background: isLight ? 'rgba(0,0,0,0.015)' : 'rgba(255,255,255,0.015)',
                            borderRadius: '6px',
                            fontSize: '0.82rem'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span
                              style={{ color: ev.color, display: 'flex', alignItems: 'center' }}
                            >
                              {getIcon(ev.iconType)}
                            </span>
                            <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                              {ev.title}
                            </span>
                            {ev.changedBy && (
                              <span
                                style={{
                                  marginLeft: 'auto',
                                  fontSize: '0.72rem',
                                  color: 'var(--text-secondary)'
                                }}
                              >
                                by {ev.changedBy}
                              </span>
                            )}
                          </div>
                          {ev.type === 'audit' && (ev.oldValue || ev.newValue) ? (
                            <div
                              style={{
                                fontSize: '0.78rem',
                                paddingLeft: '20px',
                                marginTop: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              {ev.oldValue && (
                                <span
                                  style={{
                                    textDecoration: 'line-through',
                                    color: 'var(--text-secondary)',
                                    opacity: 0.7
                                  }}
                                >
                                  {formatAuditValue(ev.oldValue)}
                                </span>
                              )}
                              {ev.oldValue && ev.newValue && (
                                <ArrowRight size={10} style={{ color: 'var(--text-secondary)' }} />
                              )}
                              {ev.newValue && (
                                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                  {formatAuditValue(ev.newValue)}
                                </span>
                              )}
                            </div>
                          ) : ev.subtitle ? (
                            <div
                              style={{
                                fontSize: '0.76rem',
                                color: 'var(--text-secondary)',
                                paddingLeft: '20px'
                              }}
                            >
                              {ev.subtitle}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {visibleCount < filteredEvents.length && (
        <div style={{ textAlign: 'center', marginTop: '16px' }}>
          <button
            onClick={() => setVisibleCount((prev) => prev + TIMELINE_PAGE_SIZE)}
            className="btn-secondary"
            style={{ padding: '8px 24px', fontSize: '0.85rem' }}
          >
            Load more ({filteredEvents.length - visibleCount} remaining)
          </button>
        </div>
      )}
    </div>
  )
}
