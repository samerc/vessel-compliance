import {
  applyMovedFiles,
  checkMovedFiles,
  ignoreMissing,
  lookInFolder,
  movesOf,
  noteFiles,
  officeRoot,
  rememberAll,
  undoMove,
  type Corrected
} from './mysql/movedFiles'
import type { PathForms } from './movedFiles'
import type { FileOwner, MovedFilesCheck, MoveSuggestion } from '../shared/movedFiles'
import { countWithoutClient, policiesWithoutClient, stillOpen } from './mysql/policyClients'
import type { PolicyClientChange } from '../shared/policyClients'
import { docTypeApplies, type EntityType } from '../shared/entityTypes'
import { app, shell, BrowserWindow, ipcMain, screen, Menu, utilityProcess, dialog } from 'electron'
import { joinFiles } from './services/JoinFilesService'
import { canPreview } from '../shared/documentFiling'
import { API_ACTOR, applyRequest, checkRequest, type CheckResult } from './api/requests'
import { heldFile, type FileDisk, type FilePayload } from './api/files'
import type {
  ApiRequestItem,
  ApiRequestRow,
  VesselFolderKind,
  VesselFolderIdeas,
  VesselFolderQuestion,
  VesselFolders,
  AnalyticsFilters,
  AssuredRole,
  ClassificationSociety,
  ComplianceResultQueryParams,
  ConditionSurvey,
  DABQueryCriteria,
  DocumentType,
  Entity,
  PolicyEndorsement,
  EntityAddress,
  EntityDocumentType,
  RenewalRequest,
  EntityQueryParams,
  EntityUBO,
  Fleet,
  InstalmentDefaults,
  PIClause,
  PIDeductible,
  PISubLimitTemplate,
  PIWarranty,
  PolicyTypeCharacteristic,
  PolicyTypeCondition,
  Quotation,
  ReportConfig,
  SicEntityInput,
  SicLetterPage,
  SurveyAttachment,
  SurveyDefect,
  Surveyor,
  SurveyorQueryParams,
  TradingExcludedCountry,
  Vessel,
  VesselAssured,
  VesselPolicyAssured,
  RemoveAssuredOptions,
  VesselNameChange,
  VesselSale,
  PolicyStatusChange,
  PolicyWaiting,
  SurveyImportFile,
  VesselClassification,
  VesselCustomDocType,
  VesselDocument,
  VesselDynamicPolicy,
  VesselPolicyValue,
  VesselQueryParams,
  VesselType,
  WikiImportFile,
  PolicyBlueCardInput,
  WikiSettings,
  WikiTopicInput,
  ScreeningContextType,
  ScreeningPartyInput,
  ScreeningTrigger,
  DocFilingAnalysis,
  DocFilingCandidate,
  PaperCandidate,
  DocFilingItem,
  DocFilingResult,
  DocFilingPlace,
  DocFilingVesselInfo,
  SettingsItemKind,
  HomeTodo,
  HomeTodoItem
} from '../shared/types'
import type { ReportSpec } from '../shared/reportData'
import { BLUE_CARD_TYPES, blueCardPrefix, type BlueCardVessel } from '../shared/blueCards'
import { join, dirname, resolve, normalize, extname, basename, parse, sep } from 'path'
import { cleanCompanyName, documentFileBase, renameToDocumentName } from './documentNaming'
import {
  guessDocumentType,
  guessVessel,
  type MatchableType,
  type VesselGuess
} from './documentMatching'
import { tmpdir } from 'os'
import { createHash, randomUUID } from 'crypto'
import {
  existsSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync
} from 'fs'
import {
  access as fsAccess,
  readdir,
  copyFile,
  rename as fsRename,
  unlink as fsUnlink,
  open as fsOpen,
  writeFile as fsWriteFile,
  mkdir as fsMkdir,
  rm as fsRm,
  stat as fsStat
} from 'fs/promises'
import { localTodayISO } from '../shared/renewal'
import { displayDates } from '../shared/displayDates'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { db } from './mysql/adapter'
import { RenewalEngine } from './mysql/renewal'
import {
  getQuotationOutcome,
  quotationCandidates,
  setAcceptedQuotation,
  setQuotationLost
} from './mysql/quotationOutcome'
import { findRecordTarget } from './mysql/recordTarget'
import { keepApprovedContent, quotationChanges } from './mysql/quotationChanges'
import {
  assertPolicyReviewed,
  dropPolicyCover,
  getPolicyCover,
  getPolicyReview,
  markPolicyReviewed,
  skipPolicyReview,
  openPolicyCover
} from './mysql/policyCover'
import { clearUnsentDate } from './mysql/quotationSent'
import {
  approvalsTodo,
  draftCounts,
  lateWarranties,
  quotationsTodo,
  renewalsTodo,
  startedVessels,
  surveysTodo,
  unsignedTodo
} from './mysql/homeTodo'
import { finishedNumbers, uncheckedTodo, withChecks } from './mysql/wordChecks'
import {
  noticeEndorsement,
  noticesTodo,
  openNotices,
  setNoticeTold
} from './mysql/reinsurerNotices'
import {
  deletedPolicies,
  lastSale,
  loggedDeletion,
  loggedOnVessel,
  restoreDeleted,
  undoNow,
  undoPreview
} from './mysql/policyUndo'
import type { UndoTarget } from '../shared/policyUndo'
import {
  clearWaiting,
  labelsOf,
  markWaiting,
  takeNoteOut,
  waitingTodo
} from './mysql/waitingPolicies'
import {
  brokerCandidates,
  brokerMistakes,
  brokerPapersTodo,
  entityVessels,
  listBrokers,
  setBrokers,
  setCustomerTypes
} from './mysql/brokers'
import type { CustomerTypeChange } from '../shared/brokers'
import { auth } from './auth'
import { complianceScheduler } from './services/ComplianceScheduler'
import { FileManagerService } from './services/FileManagerService'
import { DailyAlertScheduler } from './services/DailyAlertScheduler'
import { updateService } from './services/UpdateService'
import { formatDateForMySQL } from './mysql/utils'
import { assignRegistryNumber, updateRegistryRow } from './services/QuotationRegistryService'
import { checkPolicyRegister, takePolicyNumber } from './services/PolicyRegistryService'
import { POLICY_NUMBER_CODE_KEY, policyNumberCode } from '../shared/policyNumber'
import type { PolicyNumberOptions, PolicyRegisterCheck } from '../shared/policyNumber'
import { hotUpdateService } from './services/HotUpdateService'
import { sanctionsService } from './sanctions/SanctionsService'
import { searchSanctions, stopSanctionsSearchProcess } from './sanctions/searchProcess'
import type { SanctionsEntity } from './sanctions/SanctionsDatabase'
import { normalizeText } from './sanctions/normalize'
import type { ParsedDefect } from './workers/defectParser'
import {
  KEEP_REGISTER_ROW,
  QUOTATION_NUMBER,
  REGISTER_PROBLEM,
  type HelpRequest,
  type DocumentSigner,
  SIGNER_KEY
} from '../shared/requests'
import { findYearFolder, prepareYearFolder, writeIntoFolder, exportFolderFor } from './policyFolder'
import {
  documentYears,
  documentsPlaceFor,
  ensureDocumentsFolder,
  inDocumentsOfAnyYear,
  pickedDocumentsFolder,
  policyBaseFolder,
  vesselFolderOf,
  yearsToAsk
} from './documentsFolder'
import {
  clientFolders,
  commonRoot,
  findVesselFolders,
  isVesselFolderName,
  relatedClientFolders,
  vesselFolderAbove
} from './vesselFolders'
import {
  assertPagesCovered,
  buildParts,
  joinScan,
  listScans,
  pdfPageCount,
  resolveSignedFolder,
  holdsPolicyNumber,
  scanPath,
  writeParts,
  type BuiltPart
} from './services/SignedScanService'
import { openOutlookMail } from './services/OutlookService'
import {
  DEFAULT_SIGNED_SCAN_SETTINGS,
  SIGNED_SCAN_SETTINGS_KEY,
  hasRealPolicyNumber,
  parseSignedScanInfo,
  signedScanFields,
  parseSignedScanSettings,
  signedScanFileName,
  vesselFileName,
  vesselFolderName,
  orderTcs,
  tcTypeTitle,
  typesForCover
} from '../shared/signedScan'
import type {
  SignedScanInfo,
  ScanAddedFile,
  ScanFile,
  ScanJoined,
  SignedScanFill,
  SignedScanNewPolicy,
  SignedScanPolicyRequest,
  SignedScanRequest,
  SignedScanSaved,
  SignedScanSaveResult,
  SignedScanSettings,
  SignedScanTarget,
  SignedScanWhen
} from '../shared/signedScan'
import { plainNumber } from '../shared/scanPolicies'
import {
  advicesOf,
  endorsementProblem,
  type AdviceFile,
  type EndorsementFiles,
  type EndorsementFolder,
  type EndorsementToSave,
  type EndorsementWritten
} from '../shared/endorsementPage'
import { checkStateOf, CHECKS_SINCE, isDraftNumber, isPolicyPaper } from '../shared/wordPolicy'
import type {
  WordCheckState,
  WordPaper,
  WordPolicyCheckToSave,
  WordPolicyFolder
} from '../shared/wordPolicy'
import {
  declarationProblem,
  type DeclarationToIssue,
  type WarDeclaration
} from '../shared/warDeclaration'
import { ADDRESS_MAX, addressesIn, type AddressReading } from '../shared/policyAddresses'
import { vesselsToReadAddresses } from './mysql/addressGaps'
import { foldersToSet, searchVesselFolders } from './vesselFolderFill'
import { folderAnswers, listWordPapers, readWordPapers, readWordTexts } from './wordPolicies'
import {
  findExpiryDate,
  findScannedExpiry,
  mentionsExpiry,
  type FoundExpiry
} from '../shared/expiryDate'
import { forkWorker } from './workerProcess'
import { screenParties, screeningAllows, screeningStatus } from './services/partyScreening'
import Store from 'electron-store'
import { createPool, type RowDataPacket } from 'mysql2/promise'
import * as bcrypt from 'bcryptjs'
// Static: a dynamic import() ignores NODE_PATH and fails when running from the hot-update cache
import JSZip from 'jszip'

/** Message from the defect-import utility process (workers/parser.ts) */
type DefectParseResult = { success: boolean; defects?: ParsedDefect[]; error?: string }

/**
 * Runs one request in the file reader (src/main/workers/parser.ts): a separate utility PROCESS,
 * not a worker thread - pdf.js inside a worker thread of the main process crashed the whole app
 * (native crash) on repeated PDF imports. If it dies only that request fails.
 */
function runFileReader<T extends { success: boolean; error?: string }>(
  message: {
    filePath: string
    mode?: 'defects' | 'text' | 'render'
    limit?: number
    page?: number
    width?: number
    outPath?: string
  },
  serviceName: string,
  timeoutMs = 60000
): Promise<T> {
  return new Promise<T>((resolve) => {
    const child = forkWorker('parser.js', serviceName)
    let stderr = ''
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-2000)
    })
    let done = false
    const finish = (r: T): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(r)
      // let it exit on its own; kill only if it lingers
      setTimeout(() => {
        try {
          child.kill()
        } catch {
          /* already gone */
        }
      }, 15000).unref()
    }
    const timer = setTimeout(
      () => finish({ success: false, error: 'Reading the file timed out' } as T),
      timeoutMs
    )
    child.on('message', (message: unknown) => finish(message as T))
    child.on('exit', (code) => {
      if (!done) {
        console.error(`[${serviceName}] parser process exited`, code, stderr)
        finish({
          success: false,
          error: `The file reader stopped unexpectedly (code ${code})`
        } as T)
      }
    })
    child.postMessage(message)
  })
}

// ── File Path Resolution (local ↔ network) ────────────────────────────────────
let filePathLocal = '' // e.g. C:\folder1
let filePathNetwork = '' // e.g. \\192.168.10.1\folder1
let isRemoteUser = false // true when db host is not localhost

function initFilePathSettings(): void {
  // Determine if this is a remote user from the db config
  try {
    const cfgPath = db.getConfigPath?.() || ''
    if (cfgPath && existsSync(cfgPath)) {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'))
      const host = (cfg.host || '').toLowerCase()
      isRemoteUser = host !== 'localhost' && host !== '127.0.0.1' && host !== '::1'
    }
  } catch {
    /* default to local */
  }
}

async function loadFilePathSettings(): Promise<void> {
  try {
    const raw = await db.getSetting('filePathSettings')
    if (raw) {
      const parsed = JSON.parse(raw)
      filePathLocal = (parsed.localPath || '').replace(/[\\/]+$/, '')
      filePathNetwork = (parsed.networkPath || '').replace(/[\\/]+$/, '')
    }
  } catch {
    /* ignore */
  }
}

/** Resolve a DB path for the current user (local→network for remote users) */
function resolveFilePath(dbPath: string): string {
  if (!dbPath || !filePathLocal || !filePathNetwork || !isRemoteUser) return dbPath
  const normalLocal = normalize(filePathLocal).toLowerCase()
  const normalDbPath = normalize(dbPath).toLowerCase()
  if (normalDbPath.startsWith(normalLocal)) {
    return filePathNetwork + dbPath.substring(filePathLocal.length)
  }
  return dbPath
}

/** Canonicalize a user-selected path to the DB form (network→local for remote users) */
function canonicalizeFilePath(userPath: string): string {
  if (!userPath || !filePathLocal || !filePathNetwork) return userPath
  // Resolve to absolute path first to prevent ../ traversal
  const resolved = resolve(normalize(userPath))
  const normalNetwork = normalize(filePathNetwork).toLowerCase()
  const normalResolved = resolved.toLowerCase()
  if (normalResolved.startsWith(normalNetwork)) {
    return filePathLocal + resolved.substring(normalize(filePathNetwork).length)
  }
  const normalLocal = normalize(filePathLocal).toLowerCase()
  if (normalResolved.startsWith(normalLocal)) return resolved
  return resolved
}

/** Check if a file path is on the shared folder (local or network) */
function isSharedPath(userPath: string): boolean {
  if (!filePathLocal && !filePathNetwork) return true // no settings = allow all
  const normalPath = normalize(userPath).toLowerCase()
  if (filePathLocal && normalPath.startsWith(normalize(filePathLocal).toLowerCase())) return true
  if (filePathNetwork && normalPath.startsWith(normalize(filePathNetwork).toLowerCase()))
    return true
  return false
}

/** Assign quotation number via registry Excel (if configured) or DB fallback */
async function assignQuotationNumberViaRegistry(
  quotationId: string,
  own?: string
): Promise<string> {
  const registryPath = await db.getSetting('quotationRegistryPath')
  if (!registryPath) {
    // No registry configured — use DB-based numbering
    return db.assignQuotationNumber(quotationId)
  }

  // Registry serials come from the Excel file (read last serial, append row): serialise across
  // users so two approvals cannot take the same number
  return db.withNamedLock('vc_quotation_registry', () =>
    assignRegistryNumberLocked(quotationId, registryPath, own)
  )
}

async function assignRegistryNumberLocked(
  quotationId: string,
  registryPath: string,
  /** The register cannot be used: a number the user took there by hand, or KEEP_REGISTER_ROW */
  own?: string
): Promise<string> {
  const resolvedPath = resolveFilePath(registryPath)

  // Load quotation data for registry entry
  const q = await db.getQuotation(quotationId)
  if (!q) throw new Error('Quotation not found')
  // If already approved/exported with a real number, don't reassign
  if (q.status !== 'draft' && q.referenceNumber && !q.referenceNumber.startsWith('DRAFT-'))
    return q.referenceNumber
  // Revisions already have a reference with /RN suffix — keep it, don't assign a new number
  if (q.referenceNumber && /[/-]R\d+$/.test(q.referenceNumber)) {
    await db.updateQuotation(quotationId, { status: 'approved' })
    return q.referenceNumber
  }

  const numbered = !!q.referenceNumber?.startsWith('Q/')
  if (own && numbered) return q.referenceNumber!
  if (own) {
    const number = own.trim().toUpperCase()
    const [, yy, serial] = QUOTATION_NUMBER.exec(number) || []
    if (!serial) throw new Error('A quotation number is like Q/N/P/26/2100')
    if (number.split('/')[2] !== (q.quotationTypeCode || 'P'))
      throw new Error(`This quotation is of the type ${q.quotationTypeCode}: ${number} is not`)
    const by = await db.quotationSerialUsedBy(quotationId, yy, Number(serial))
    if (by) throw new Error(`The number ${Number(serial)} is already used (${by})`)
    await db.updateQuotation(quotationId, { referenceNumber: number })
    return number
  }

  // Get vessels, assureds, customer info
  const vessels = await db.getQuotationVessels(quotationId)
  const vesselNames = vessels.map((v) => v.name || v.vesselLabel).filter(Boolean)
  const vesselIMOs = vessels.map((v) => v.imoNumber).filter(Boolean)
  const vesselTypes = vessels.map((v) => v.vesselType).filter(Boolean)

  // Get customer/broker name
  let broker = ''
  if (q.customerEntityId) {
    try {
      const entities = await db.getEntities()
      const entity = entities.find((e) => e.id === q.customerEntityId)
      broker = entity?.name || ''
    } catch {
      /* broker name is optional in the registry row */
    }
  }

  // Get managers from assureds
  let managers = ''
  try {
    const assureds = await db.getQuotationAssureds(quotationId)
    const mgr = (Array.isArray(assureds) ? assureds : []).find((a: { role?: string | null }) =>
      a.role?.toLowerCase().includes('manager')
    )
    managers = mgr?.name || (Array.isArray(assureds) && assureds.length > 0 ? assureds[0].name : '')
  } catch {
    /* managers are optional in the registry row */
  }

  try {
    const row = {
      managers,
      vessel: vesselNames.join(' / '),
      imo: vesselIMOs.join(' / '),
      vesselType: vesselTypes[0] || '',
      broker
    }
    // Approved before and opened again to be edited: same number, its row brought up to date
    if (numbered && q.referenceNumber) {
      if (!(await db.isQuotationNumberShared(quotationId, q.referenceNumber)))
        await updateRegistryRow(resolvedPath, q.referenceNumber, row)
      return q.referenceNumber
    }
    const result = await assignRegistryNumber(
      resolvedPath,
      { isRenewal: q.isRenewal || false, typeCode: q.quotationTypeCode || 'P', ...row },
      await db.getMaxRegistrySerial()
    )

    // Update quotation with the assigned reference
    await db.updateQuotation(quotationId, { referenceNumber: result.reference })
    // Also update the DB counter to stay in sync
    await db.setSetting('real_quotation_seq', String(result.serial))

    return result.reference
  } catch (err) {
    throw new Error(`${REGISTER_PROBLEM}: ${errorMessage(err)}`, { cause: err })
  }
}

const POLICY_REGISTRY_KEY = 'policyRegistryPath'
/** The code after the letter, of the year the policy is issued in */
const policyCodeNow = async (): Promise<string> =>
  policyNumberCode(await db.getSetting(POLICY_NUMBER_CODE_KEY), new Date().getFullYear())
/** Numbers whose row is in the register but that could not be saved on their policy: the next try
 *  uses them instead of taking one more */
const takenNumbers = new Map<string, string>()

/** The number of a policy: `own` = typed by the user, else the next one of the register, its row
 *  filled. One user at a time */
function givePolicyNumber(policyId: string, own?: string): Promise<string> {
  return db.withNamedLock('vc_policy_number', async () => {
    const p = await db.getPolicyToNumber(policyId)
    if (!p) return (await db.getPolicyDocumentById(policyId))!.policyNumber
    let number = String(own || '')
      .trim()
      .toUpperCase()
    if (number) {
      if (!/^[A-Z]\d{8}$/.test(number))
        throw new Error('A policy number is a letter and 8 digits, like P26210001')
      // Only the letter of another cover is refused: some covers also use R or Y
      const other = (await db.getPolicyTypes()).find((t) => t.code === number[0])
      if (other && other.code !== p.letter)
        throw new Error(
          `${number} is a number for ${other.name}: this policy takes one that starts with ${p.letter}`
        )
      const by = await db.policyNumberUsedBy(number, policyId)
      if (by) throw new Error(`${number} is already used (${by})`)
    } else {
      const path = await db.getSetting(POLICY_REGISTRY_KEY)
      if (!path)
        throw new Error('The register of policies is not set yet (Policy Settings, Policy Numbers)')
      try {
        number =
          takenNumbers.get(policyId) ||
          (await takePolicyNumber(
            resolveFilePath(path),
            p.letter,
            await policyCodeNow(),
            await db.getUsedPolicyNumbers(),
            { ...p.row, date: new Date() }
          ))
      } catch (err) {
        throw new Error(`No number was taken: ${errorMessage(err)}`, { cause: err })
      }
      takenNumbers.set(policyId, number)
    }
    await db.setPolicyNumber(policyId, p.draft, number)
    takenNumbers.delete(policyId)
    return number
  })
}

// Force hardware acceleration even over Remote Desktop (RDP)
// RDP disables GPU by default, causing fuzzy SVG/text rendering
// Dates written with the default format read dd/mm/yyyy
app.commandLine.appendSwitch('lang', 'en-GB')
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('force-device-scale-factor', '1')

// Global error handlers - prevent silent crashes
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason)
})

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error)
})

const store = new Store()

// Security: Track dialog-selected config files to prevent path injection
const allowedConfigPaths = new Set<string>()

// Security: Track session IDs by window
const windowSessions = new Map<number, string>()

// Resolves once the startup database connection attempt (and schema setup) is over. A
// remembered login can only be checked against the database, so auth:getSession waits for
// this instead of showing the login screen while a slower (network) connection is opening.
let markDbStartupDone: () => void = () => {}
const dbStartupDone = new Promise<void>((resolve) => {
  markDbStartupDone = resolve
})

// Security: Prevent concurrent setup operations
let setupInProgress = false

// Security: Helper to check if request is from an admin
function isAdminRequest(event: Electron.IpcMainInvokeEvent): boolean {
  const webContents = event.sender
  const windowId = BrowserWindow.fromWebContents(webContents)?.id
  if (!windowId) return false

  const sessionId = windowSessions.get(windowId)
  return auth.isAdmin(sessionId)
}

// Security: Allow setup operations during initial setup or for admins
function isSetupAllowed(event: Electron.IpcMainInvokeEvent): boolean {
  // Allow during initial setup (no database connection)
  if (!db.isConnected()) return true

  // Otherwise, require admin authentication
  return isAdminRequest(event)
}

// Security: Require a valid session, returns the user or throws
function requireSession(
  event: Electron.IpcMainInvokeEvent
): Omit<import('../shared/types').User, 'passwordHash'> {
  const webContents = event.sender
  const windowId = BrowserWindow.fromWebContents(webContents)?.id
  if (!windowId) throw new Error('Authentication required')

  const sessionId = windowSessions.get(windowId)
  const user = auth.getCurrentUser(sessionId)
  if (!user) throw new Error('Authentication required')
  return user
}

// Permission cache: userId → Set<permissionKey>, refreshed at most every 60 s so permission
// changes made by another admin (or on another machine) take effect without a restart
const PERMISSION_CACHE_TTL = 60 * 1000
const permissionCache = new Map<string, Set<string>>()
const permissionCacheAt = new Map<string, number>()

async function loadUserPermissions(userId: string): Promise<Set<string>> {
  const perms = await db.resolveUserPermissions(userId)
  const set = new Set(perms)
  permissionCache.set(userId, set)
  permissionCacheAt.set(userId, Date.now())
  return set
}

async function requirePermission(
  event: Electron.IpcMainInvokeEvent,
  ...keys: string[]
): Promise<Omit<import('../shared/types').User, 'passwordHash'>> {
  const user = requireSession(event)
  // Admin role always passes (backward compat during migration)
  if (user.role === 'admin') return user
  let perms = permissionCache.get(user.id)
  if (!perms || Date.now() - (permissionCacheAt.get(user.id) || 0) > PERMISSION_CACHE_TTL) {
    perms = await loadUserPermissions(user.id)
  }
  for (const key of keys) {
    if (perms.has(key)) return user
  }
  throw new Error(`Permission required: ${keys.join(' or ')}`)
}

function invalidatePermissionCache(userId?: string): void {
  if (userId) permissionCache.delete(userId)
  else permissionCache.clear()
}

/**
 * A confirmed sanctioned vessel / entity (SANCTIONED or MATCH) keeps that status on an
 * ordinary update (a re-check finding nothing, an edit): only a user allowed to clear hits
 * lowers it. Otherwise the status fields are dropped from `updates`, the rest is saved.
 */
async function keepConfirmedSanctions(
  event: Electron.IpcMainInvokeEvent,
  table: 'vessels' | 'entities',
  id: string,
  updates: { ofacStatus?: string | null; ofacMatchFound?: boolean | null }
): Promise<void> {
  if (updates.ofacStatus === undefined && updates.ofacMatchFound === undefined) return
  const confirmed = (s: unknown): boolean => s === 'SANCTIONED' || s === 'MATCH'
  const [rows] = await db.pool!.query<RowDataPacket[]>(
    `SELECT ofac_status FROM ${table} WHERE id = ?`,
    [id]
  )
  if (!confirmed(rows[0]?.ofac_status) || confirmed(updates.ofacStatus)) return
  try {
    await requirePermission(event, 'compliance:clear')
  } catch {
    delete updates.ofacStatus
    delete updates.ofacMatchFound
  }
}

/**
 * Links a file (or unlinks: empty path) to a vessel document: the file is renamed first
 * (nameLinkedDocument), the earlier file goes to the document's history, activity + audit logged
 */
async function linkVesselDocument(
  user: { id: string; username: string },
  input: VesselDocument & { docTypeId?: string },
  earlier = false
): Promise<{ filePath?: string; renameError?: string }> {
  const named = await nameLinkedDocument(
    'vessel',
    input.vesselId,
    input.documentTypeId || input.docTypeId || '',
    input.filePath || '',
    earlier
  )
  const doc = { ...input, filePath: input.filePath ? named.filePath : input.filePath }
  const { previous, changed } = await db.upsertVesselDocument(doc, user.username)
  const [vDocRows] = await db.pool!.query<RowDataPacket[]>(
    'SELECT name FROM vessels WHERE id = ?',
    [doc.vesselId]
  )
  const vDocName = vDocRows[0]?.name || doc.vesselId
  const [dtRows] = await db.pool!.query<RowDataPacket[]>(
    'SELECT name FROM document_types WHERE id = ? UNION SELECT name FROM vessel_custom_doc_types WHERE id = ?',
    [doc.documentTypeId || doc.docTypeId, doc.documentTypeId || doc.docTypeId]
  )
  const docTypeName = dtRows[0]?.name || 'document'
  db.logActivity({
    userId: user.id,
    username: user.username,
    action: 'UPLOAD',
    module: 'Documents',
    entityType: 'vessel_document',
    entityId: doc.vesselId,
    entityName: vDocName,
    details: `Uploaded ${docTypeName} for vessel ${vDocName}`
  }).catch(() => {})
  // The earlier file stays in the document's history; the Activity tab shows the change
  if (changed)
    await db
      .addVesselAuditEntry(
        doc.vesselId,
        previous ? `${docTypeName} file` : `${docTypeName} linked`,
        previous ? basename(previous) : null,
        doc.filePath ? basename(doc.filePath) : 'unlinked',
        user.username
      )
      .catch(() => {})
  return { filePath: doc.filePath, renameError: named.renameError }
}

/** Is the file linked to any document (current or earlier)? Then it is neither renamed nor moved */
async function isLinkedFile(filePath: string): Promise<boolean> {
  const paths = [filePath, canonicalizeFilePath(filePath)]
  const [linked] = await db.pool!.query<RowDataPacket[]>(
    `SELECT 1 FROM vessel_documents WHERE file_path IN (?)
     UNION ALL SELECT 1 FROM entity_documents WHERE file_path IN (?)
     UNION ALL SELECT 1 FROM document_history WHERE file_path IN (?) LIMIT 1`,
    [paths, paths, paths]
  )
  return linked.length > 0
}

/** Where a vessel's documents go today; `picked` = a folder the user chose just now */
async function documentsPlace(
  vesselId: string | null,
  kept: string | null,
  picked?: string
): Promise<DocFilingPlace> {
  const covers = vesselId ? await db.getActiveCovers(vesselId) : []
  const today = localTodayISO()
  if (picked) {
    const p = pickedDocumentsFolder(picked, documentYears(covers, today).year, resolveFilePath)
    if (!p.followsYear) return { folder: p.folder, choice: null }
    kept = p.folder
  }
  return kept
    ? documentsPlaceFor(kept, covers, today, resolveFilePath)
    : { folder: null, choice: null }
}

/** The vessel's own folder, picked for one kind of paper, is the other's too when it has none */
async function shareVesselFolder(vesselId: string, documentsFolder: string): Promise<void> {
  const base = vesselFolderOf(documentsFolder)
  if (!base) return
  const { name, policies } = await db.getVesselFolders(vesselId)
  if (!policies && isVesselFolderName(basename(base), name))
    await db.setVesselPolicyFolder(vesselId, canonicalizeFilePath(base))
}

/**
 * Files documents in the vessel folder (the first one is remembered for the vessel, later ones
 * are for that filing only): each file is moved there (or several joined into one PDF), then
 * linked by `link`, which gets its new path
 */
async function fileDocuments(
  vesselId: string,
  folder: string,
  items: DocFilingItem[],
  link: (
    item: DocFilingItem,
    filePath: string
  ) => Promise<{ filePath?: string; renameError?: string }>
): Promise<DocFilingResult[]> {
  const dir = resolveFilePath(folder)
  ensureDocumentsFolder(dir)
  const { folder: kept } = await db.getVesselDocumentsFolder(vesselId)
  if (!kept) {
    await db.setVesselDocumentsFolder(vesselId, canonicalizeFilePath(folder))
    await shareVesselFolder(vesselId, folder)
  }
  // Filed as usual (no other folder chosen): a file already in another year's folder stays there
  const usual = kept ? (await documentsPlace(vesselId, kept)).folder : null
  const anyYear =
    !!usual && normalize(resolveFilePath(usual)).toLowerCase() === normalize(dir).toLowerCase()
  const results: DocFilingResult[] = []
  const olderFailed = new Map<string, string>()
  for (const item of Array.isArray(items) ? items : []) {
    let joined = ''
    try {
      // The current file waits for its older ones: filed alone later, an older one would
      // take its place
      const older = olderFailed.get(item.documentTypeId)
      if (older) throw new Error(`Not filed because ${older} failed: try again, or Skip that one`)
      // Several files as one: the PDF is made in the vessel folder, the originals are not touched
      if (item.join && item.join.length > 1) {
        const bytes = await joinFiles(item.join.map((p) => resolveFilePath(p)))
        const stem = basename(item.path, extname(item.path))
        joined = join(dir, `${stem}.pdf`)
        for (let n = 2; existsSync(joined); n++) joined = join(dir, `${stem} (${n}).pdf`)
        await fsWriteFile(joined, bytes)
      }
      const source = joined || resolveFilePath(item.path)
      if (!existsSync(source)) throw new Error('The file is no longer there')
      // Moved into the vessel folder; renamed when linked. A file already there (or in a folder
      // below it) stays, and so does one linked elsewhere: moving it would break that link
      const root =
        normalize(dir)
          .replace(/[\\/]+$/, '')
          .toLowerCase() + sep
      const stays =
        !!joined ||
        normalize(source).toLowerCase().startsWith(root) ||
        (anyYear && inDocumentsOfAnyYear(source, dir)) ||
        (await isLinkedFile(item.path))
      let target = source
      if (!stays) {
        const ext = extname(source)
        const stem = basename(source, ext)
        target = join(dir, basename(source))
        for (let n = 2; existsSync(target); n++) target = join(dir, `${stem} (${n})${ext}`)
        try {
          await fsRename(source, target)
        } catch {
          // Another drive, or the source cannot be removed (read-only): copy, then try to remove
          await copyFile(source, target)
          await fsUnlink(source).catch(() => {})
        }
      }
      const linked = await link(
        item,
        stays && !joined ? canonicalizeFilePath(item.path) : join(folder, basename(target))
      )
      results.push({ path: item.path, ok: true, ...linked })
    } catch (err) {
      if (joined) await fsUnlink(joined).catch(() => {})
      if (item.earlier && !olderFailed.has(item.documentTypeId))
        olderFailed.set(item.documentTypeId, basename(item.path))
      results.push({ path: item.path, ok: false, error: errorMessage(err) })
    }
  }
  return results
}

/** An empty or damaged file is refused before it is linked ('' = fine) */
async function fileProblem(filePath: string): Promise<string> {
  let file: Awaited<ReturnType<typeof fsOpen>> | undefined
  try {
    file = await fsOpen(resolveFilePath(filePath), 'r')
    const head = Buffer.alloc(1024)
    const { bytesRead } = await file.read(head, 0, 1024, 0)
    if (bytesRead === 0) return 'The file is empty (0 bytes)'
    if (extname(filePath).toLowerCase() === '.pdf' && !head.includes('%PDF'))
      return 'This is not a readable PDF: the file is damaged'
    return ''
  } catch {
    return '' // gone or locked: the upload itself says so
  } finally {
    await file?.close().catch(() => {})
  }
}

/**
 * A file being linked to a vessel / entity document is renamed in place first:
 * `BARON - COR - 2026-10-31.pdf` (entity names without Ltd / SA / SARL...; the type's short code,
 * else its name; the upload date). A file the app already links anywhere (another document, the
 * history) keeps its name, so no other link breaks. A failed rename (file open, read-only) links
 * the file under its own name and says why.
 */
async function nameLinkedDocument(
  ownerType: 'vessel' | 'entity',
  ownerId: string,
  docTypeId: string,
  filePath: string,
  /** An older version filed with the current one, which gets the plain name */
  earlier = false
): Promise<{ filePath: string; renameError?: string }> {
  if (!filePath) return { filePath }
  const onDisk = resolveFilePath(filePath)
  if (!existsSync(onDisk)) return { filePath }
  if (await isLinkedFile(filePath)) return { filePath }
  let owner: string
  let code: string
  if (ownerType === 'vessel') {
    const [[v]] = await db.pool!.query<RowDataPacket[]>('SELECT name FROM vessels WHERE id = ?', [
      ownerId
    ])
    owner = String(v?.name || '').toUpperCase()
    const [[t]] = await db.pool!.query<RowDataPacket[]>(
      `SELECT short_code AS code, name FROM document_types WHERE id = ?
       UNION ALL SELECT NULL AS code, name FROM vessel_custom_doc_types WHERE id = ?`,
      [docTypeId, docTypeId]
    )
    code = String(t?.code || t?.name || '')
  } else {
    const [[e]] = await db.pool!.query<RowDataPacket[]>('SELECT name FROM entities WHERE id = ?', [
      ownerId
    ])
    owner = cleanCompanyName(String(e?.name || ''))
    const [[t]] = await db.pool!.query<RowDataPacket[]>(
      'SELECT short_code AS code, name FROM entity_document_types WHERE id = ?',
      [docTypeId]
    )
    code = String(t?.code || t?.name || '')
  }
  if (!owner || !code) return { filePath }
  try {
    const renamed = await renameToDocumentName(
      onDisk,
      documentFileBase(owner, code) + (earlier ? ' earlier' : '')
    )
    // Same folder form as given (network path for a remote user, local otherwise)
    return { filePath: join(dirname(filePath), basename(renamed)) }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return {
      filePath,
      renameError:
        code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
          ? `${basename(filePath)} was linked but not renamed: it is open in another program or the folder is read-only`
          : `${basename(filePath)} was linked but not renamed: ${(err as Error).message || code}`
    }
  }
}

/** `message` of a thrown value (an Error or an error-like object), if it has one. */
function errorMessage(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'message' in err) {
    const { message } = err as { message: unknown }
    return typeof message === 'string' ? message : undefined
  }
  return undefined
}

/** A problem of Windows with a file, in plain words ("ENOENT: no such file or directory, open...") */
function fileErrorText(err: unknown): string | undefined {
  const { code, path: at } = (err || {}) as { code?: unknown; path?: unknown }
  if (typeof code !== 'string' || typeof at !== 'string' || !at) return undefined
  if (code === 'ENOENT' || code === 'ENOTDIR')
    return `Not found: ${at}. It was moved or renamed, or the network drive is not connected`
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
    return `Could not use ${at}. Close it if it is open, and check that you may write in this folder`
  if (code === 'ENOSPC') return `The disk is full: ${at} could not be saved`
  return undefined
}

// Safe IPC handler wrapper - catches errors and returns them as values
// The renderer sends the arguments declared for this channel in src/preload/index.ts: each handler
// annotates them (they are not validated at runtime).
// Saves of the settings lists the quotation editor caches (clauses, warranties, texts...).
// Each one bumps app_settings.quotation_settings_version, so an editor open on another PC
// re-reads its lists on the next tab switch. Per-quotation channels of the same prefixes
// are left out: they change one quotation, not the settings.
const SETTINGS_LIST_PREFIXES = new Set([
  'pi',
  'hull',
  'war',
  'cargo',
  'premium',
  'surveyWarrantyTemplate',
  'surveyWarrantyTemplateSet',
  'entityDocTypes'
])
const SETTINGS_SAVE_RE =
  /^(add|create|update|delete|remove|set|save|reorder|toggle|import|replace|reset|upsert)/
const isSettingsListSave = (channel: string): boolean => {
  if (channel === 'settings:set') return true
  const i = channel.indexOf(':')
  if (i < 0) return false
  const prefix = channel.slice(0, i)
  const name = channel.slice(i + 1)
  if (!SETTINGS_SAVE_RE.test(name)) return false
  if (prefix === 'db')
    return /(DocumentType|ClassificationSociet|VesselType|QuotationType|PISubjectivit)/.test(name)
  return (
    SETTINGS_LIST_PREFIXES.has(prefix) && !/Quotation|AgreedValueOption|AltVesselPremium/.test(name)
  )
}

function safeHandle<Args extends unknown[]>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => unknown
): void {
  const bumpsSettings = isSettingsListSave(channel)
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      const result = await handler(event, ...(args as Args))
      if (bumpsSettings && !(result && typeof result === 'object' && 'error' in result)) {
        try {
          await db.bumpSettingsVersion()
        } catch {
          /* open editors then see the change on reopen, as before */
        }
      }
      return result
    } catch (error) {
      console.error(`IPC handler error[${channel}]: `, errorMessage(error) || error)
      // Sanitize error messages — don't expose SQL details or stack traces to renderer
      const msg = fileErrorText(error) || errorMessage(error) || 'An unexpected error occurred'
      const safeMsg = msg.includes('ER_') || msg.includes('SQL') ? 'A database error occurred' : msg
      return { error: true, message: safeMsg }
    }
  })
}

// Security: Validate database configuration structure
interface DbConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
  sanctionsApiKey?: string
}

function isValidDbConfig(obj: unknown): obj is DbConfig {
  if (typeof obj !== 'object' || obj === null) return false
  const c = obj as Record<string, unknown>
  return (
    typeof c.host === 'string' &&
    c.host.length > 0 &&
    typeof c.port === 'number' &&
    c.port > 0 &&
    c.port < 65536 &&
    typeof c.user === 'string' &&
    c.user.length > 0 &&
    typeof c.password === 'string' &&
    typeof c.database === 'string' &&
    c.database.length > 0
  )
}

const getConfigPath = (): string | null => {
  // 1. Portable Mode: Check next to executable or in project root (dev)
  const portablePath = is.dev
    ? join(process.cwd(), 'db-config.json')
    : join(dirname(process.execPath), 'db-config.json')

  if (existsSync(portablePath)) {
    console.log('Using portable config at:', portablePath)
    return portablePath
  }

  // 2. Local Memory: Check electron-store
  const configDir = store.get('dbConfigDir') as string
  return configDir ? join(configDir, 'db-config.json') : null
}

// Load the local sanctions lists (shared config dir, not per-user appData). Building the search
// index takes about a second, so it runs once the window is visible; checks wait on whenReady().
let sanctionsInitStarted = false
function initSanctionsService(): void {
  if (sanctionsInitStarted) return
  sanctionsInitStarted = true
  try {
    const sanctionsConfigPath = getConfigPath()
    const sanctionsDir = sanctionsConfigPath
      ? dirname(sanctionsConfigPath)
      : app.getPath('userData')
    sanctionsService.initialize(sanctionsDir)
    console.log('Sanctions service initialized at:', sanctionsDir)
  } catch (err) {
    console.error('Failed to initialize sanctions service:', err)
  }
}

function createWindow(): void {
  const windowState = store.get('windowState', {
    width: 1200,
    height: 850,
    x: undefined,
    y: undefined
  }) as { width: number; height: number; x?: number; y?: number }

  // Validate stored position against connected displays to avoid off-screen window
  let validX: number | undefined
  let validY: number | undefined
  if (windowState.x !== undefined && windowState.y !== undefined) {
    const displays = screen.getAllDisplays()
    const isOnScreen = displays.some((d) => {
      const { x, y, width, height } = d.bounds
      return (
        windowState.x! >= x &&
        windowState.y! >= y &&
        windowState.x! < x + width &&
        windowState.y! < y + height
      )
    })
    if (isOnScreen) {
      validX = windowState.x
      validY = windowState.y
    }
  }

  // Never larger than the screen it opens on (a size saved on a bigger monitor), and never
  // smaller than what the pages are laid out for
  const area = (
    validX !== undefined && validY !== undefined
      ? screen.getDisplayMatching({ ...windowState, x: validX, y: validY })
      : screen.getPrimaryDisplay()
  ).workAreaSize

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: Math.min(windowState.width, area.width + 16),
    height: Math.min(windowState.height, area.height + 16),
    minWidth: Math.min(800, area.width),
    minHeight: Math.min(560, area.height),
    x: validX,
    y: validY,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The preload only uses contextBridge/ipcRenderer/webUtils, so it runs sandboxed
      sandbox: true,
      contextIsolation: true
    }
  })

  // Save window state on change (debounced to avoid excessive writes)
  let saveStateTimeout: ReturnType<typeof setTimeout> | null = null

  const saveState = (): void => {
    if (saveStateTimeout) clearTimeout(saveStateTimeout)
    saveStateTimeout = setTimeout(async () => {
      try {
        if (mainWindow.isDestroyed()) return
        const bounds = mainWindow.getBounds()
        store.set('windowState', bounds)

        const windowId = mainWindow.id
        const sessionId = windowSessions.get(windowId)
        const user = auth.getCurrentUser(sessionId)
        if (user) {
          await db.updateUserWindowPreferences(
            user.id,
            bounds.width,
            bounds.height,
            bounds.x,
            bounds.y
          )
        }
      } catch (error) {
        console.error('Failed to save window state:', error)
      }
    }, 500)
  }

  mainWindow.on('resize', saveState)
  mainWindow.on('move', saveState)

  mainWindow.on('ready-to-show', async () => {
    // If stored position was off-screen, center the window
    if (validX === undefined) {
      mainWindow.center()
    }
    // Show at once: the renderer shows its loading state until app:db-status arrives, instead
    // of the app staying invisible while the database and update checks run
    mainWindow.show()
    initSanctionsService()
    try {
      // Check DB Connection
      const configPath = getConfigPath()
      if (configPath) {
        db.setConfigPath(configPath)
      }
      const connected = await db.connect()

      if (!connected) {
        markDbStartupDone()
        mainWindow.webContents.send('app:db-status', { connected: false })
      } else {
        // Schema init is non-fatal: if it fails the app still opens as connected
        try {
          await db.initSchema()
          await auth.createInitialAdmin()
        } catch (schemaError) {
          console.error('Schema init error (non-fatal):', schemaError)
        }
        markDbStartupDone()
        // Load file path resolution settings
        initFilePathSettings()
        await loadFilePathSettings()

        // Hot-update: check + auto-apply on startup, then periodic checks
        try {
          const startupResult = await hotUpdateService.checkAndStage()
          if (startupResult.updated) {
            // Update downloaded — restart to load it
            app.relaunch()
            app.exit(0)
            return
          }
          // Start periodic checks for updates deployed while the app is running
          hotUpdateService.startPeriodicCheck((version) => {
            if (!mainWindow.isDestroyed())
              mainWindow.webContents.send('hotUpdate:available', version)
          })
        } catch {
          // Hot-update is non-fatal
        }

        // Cleanup old activity log entries based on retention setting (in the background)
        void (async () => {
          try {
            const retentionDays = await db.getActivityLogRetention()
            if (retentionDays > 0) {
              const deleted = await db.cleanupActivityLog(retentionDays)
              if (deleted > 0)
                console.log(
                  `Activity log cleanup: removed ${deleted} entries older than ${retentionDays} days`
                )
            }
          } catch (cleanupErr) {
            console.error('Activity log cleanup error (non-fatal):', cleanupErr)
          }
        })()
        // Verify restored sessions against the DB (user_sessions row + fresh user/role)
        await auth.validateRestoredSessions().catch(() => {})
        // Update last_login for auto-restored sessions (no password re-entry on startup)
        const restoredSession = auth.getFirstSession()
        if (restoredSession) {
          db.updateUserLastLogin(restoredSession.user.id).catch(() => {})
        }
        if (!mainWindow.isDestroyed())
          mainWindow.webContents.send('app:db-status', { connected: true })
      }
    } catch (error) {
      console.error('Startup error:', error)
      if (!mainWindow.isDestroyed())
        mainWindow.webContents.send('app:db-status', { connected: false })
    } finally {
      markDbStartupDone()
      if (!mainWindow.isDestroyed()) mainWindow.show()
    }
  })

  // Right-click context menu: corrections for a word underlined in red, then Cut/Copy/Paste
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const web = mainWindow.webContents
    const word = params.isEditable ? params.misspelledWord : ''
    const spelling: Electron.MenuItemConstructorOptions[] = word
      ? [
          ...(params.dictionarySuggestions.length
            ? params.dictionarySuggestions.map((s) => ({
                label: s,
                click: () => web.replaceMisspelling(s)
              }))
            : [{ label: 'No suggestions', enabled: false }]),
          { type: 'separator' },
          {
            label: `Add "${word}" to the dictionary`,
            click: () => void web.session.addWordToSpellCheckerDictionary(word)
          },
          { type: 'separator' }
        ]
      : []
    const menu = Menu.buildFromTemplate([
      ...spelling,
      { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { label: 'Select All', role: 'selectAll', enabled: params.editFlags.canSelectAll }
    ])
    menu.popup()
  })

  // Never let the app window navigate away from the app itself (a dropped file, a stray link
  // or injected markup must not load a foreign page with access to the preload API).
  mainWindow.webContents.on('will-navigate', (navEvent, url) => {
    const current = mainWindow.webContents.getURL()
    const sameApp = (() => {
      try {
        const a = new URL(url),
          b = new URL(current)
        return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname
      } catch {
        return false
      }
    })()
    if (!sameApp) {
      navEvent.preventDefault()
      console.warn('Blocked navigation to', url)
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    try {
      const parsed = new URL(details.url)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(details.url)
      } else {
        console.warn('Blocked openExternal with non-http(s) scheme:', parsed.protocol)
      }
    } catch {
      console.warn('Blocked openExternal with invalid URL:', details.url)
    }
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
// One copy per user: a second one would run its own hot-update staging, sanctions database
// writes and schedulers next to the first. A second launch brings the open window forward.
// Packaged builds only (development runs a test copy next to the user's own).
if (app.isPackaged && !app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
    // Enable Ctrl+Shift+F12 in production for admin debugging (less discoverable than Ctrl+Shift+I)
    if (!is.dev) {
      window.webContents.on('before-input-event', (event, input) => {
        if (input.control && input.shift && input.key === 'F12') {
          window.webContents.toggleDevTools()
          event.preventDefault()
        }
      })
    }
  })

  // Update Handlers
  safeHandle('update:checkForUpdates', async (event) => {
    requireSession(event)
    await updateService.checkForUpdates(true)
  })

  safeHandle('update:quitAndInstall', (event) => {
    requireSession(event)
    updateService.quitAndInstall()
  })

  safeHandle('update:getCurrentVersion', () => {
    return updateService.getCurrentVersion()
  })

  safeHandle('update:getChangelogs', async () => {
    return await updateService.getChangelogs()
  })

  // Auth Handlers (no session required - these create/destroy sessions)
  safeHandle('auth:login', async (event, { username, password }) => {
    const result = await auth.login(username, password)
    if (result.success && result.sessionId) {
      const webContents = event.sender
      const window = BrowserWindow.fromWebContents(webContents)
      const windowId = window?.id
      if (windowId) {
        windowSessions.set(windowId, result.sessionId)
      }

      const user = result.user
      if (user && window && user.windowWidth && user.windowHeight) {
        const bounds: { width: number; height: number; x?: number; y?: number } = {
          width: user.windowWidth,
          height: user.windowHeight
        }
        // Only restore position if it falls within a currently connected display.
        // If the saved position is off-screen (e.g. secondary monitor disconnected),
        // resize to the saved dimensions and center on the primary display.
        let positionValid = false
        if (
          user.windowX !== null &&
          user.windowX !== undefined &&
          user.windowY !== null &&
          user.windowY !== undefined
        ) {
          const displays = screen.getAllDisplays()
          positionValid = displays.some((d) => {
            const { x, y, width, height } = d.bounds
            return (
              user.windowX! >= x &&
              user.windowY! >= y &&
              user.windowX! < x + width &&
              user.windowY! < y + height
            )
          })
          if (positionValid) {
            bounds.x = user.windowX
            bounds.y = user.windowY
          }
        }
        // A size saved on a bigger monitor: never larger than the screen it opens on
        const area = (
          positionValid
            ? screen.getDisplayMatching({ x: 0, y: 0, ...bounds })
            : screen.getPrimaryDisplay()
        ).workAreaSize
        bounds.width = Math.min(bounds.width, area.width + 16)
        bounds.height = Math.min(bounds.height, area.height + 16)
        window.setBounds(bounds)
        if (!positionValid) {
          window.center()
        }
      }
    }
    if (result.success && result.user) {
      db.logActivity({
        userId: result.user.id,
        username: result.user.username,
        action: 'LOGIN',
        module: 'Auth',
        details: 'User logged in'
      }).catch(() => {})
    }
    return result
  })

  safeHandle('auth:getSession', async (event) => {
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (!windowId) return null

    // Check if we have a session for this window
    let sessionId = windowSessions.get(windowId)

    // If not, try to restore from persistent storage (verified against the DB first)
    if (!sessionId) {
      // The check needs the database: wait for the startup connection (at most 30 s)
      await Promise.race([dbStartupDone, new Promise((r) => setTimeout(r, 30000))])
      await auth.validateRestoredSessions().catch(() => {})
      const restoredSession = auth.getFirstSession()
      if (restoredSession) {
        console.log(`[IPC] Restoring session ${restoredSession.sessionId} for window ${windowId}`)
        windowSessions.set(windowId, restoredSession.sessionId)
        sessionId = restoredSession.sessionId
      } else {
        console.log(`[IPC] No session found to restore for window ${windowId}`)
      }
    }

    return auth.getCurrentUser(sessionId)
  })

  safeHandle('auth:changePassword', async (event, { currentPassword, newPassword }) => {
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (!windowId) return { success: false, message: 'No active session' }

    const sessionId = windowSessions.get(windowId)
    const user = auth.getCurrentUser(sessionId)

    if (!user) {
      return { success: false, message: 'Not authenticated' }
    }

    return await auth.changePassword(user.id, currentPassword, newPassword)
  })

  safeHandle(
    'auth:resetPassword',
    async (
      event,
      {
        username,
        password,
        mustChange
      }: { username: string; password?: string; mustChange?: boolean }
    ) => {
      const user = await requirePermission(event, 'admin:users')
      // Same rule as deleting / changing the role of an administrator
      const [targetRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT id, role FROM users WHERE username = ?',
        [username]
      )
      if (targetRows[0]?.role === 'admin' && user.role !== 'admin')
        throw new Error("Only an administrator can reset an administrator's password")
      const result = await auth.resetPassword(username, {
        password: typeof password === 'string' ? password : undefined,
        mustChange: mustChange === true
      })
      if (result.success)
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Users',
          entityType: 'user',
          entityId: targetRows[0]?.id,
          entityName: username,
          details: `Reset the password of ${username}${mustChange ? ' (new password at next login)' : ''}`
        }).catch(() => {})
      return result
    }
  )

  safeHandle('auth:logout', async (event) => {
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (windowId) {
      const sessionId = windowSessions.get(windowId)
      if (sessionId) {
        auth.logout(sessionId)
        windowSessions.delete(windowId)
      }
    }
  })

  // Force Password Reset Handlers
  safeHandle('auth:isPasswordResetRequired', async (event) => {
    const user = requireSession(event)
    return db.isPasswordResetRequired(user.id)
  })

  safeHandle('auth:forceResetPassword', async (event, newPassword: string) => {
    const user = requireSession(event)
    if (!newPassword || newPassword.length < 6)
      throw new Error('Password must be at least 6 characters')
    if (newPassword === 'admin123')
      throw new Error('Please choose a password other than the default one')
    const hash = await bcrypt.hash(newPassword, 10)
    await db.updateUserPassword(user.id, hash)
    return { success: true }
  })

  safeHandle('admin:forcePasswordResetAll', async (event) => {
    await requirePermission(event, 'admin:users')
    await db.forcePasswordResetAll()
    return { success: true }
  })
  safeHandle('admin:forcePasswordResetUsers', async (event, userIds: string[]) => {
    await requirePermission(event, 'admin:users')
    await db.forcePasswordResetUsers(userIds)
    return { success: true }
  })

  // Theme Handlers (user-specific, session required)
  safeHandle('theme:get', async (event) => {
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (!windowId) return 'dark'

    const sessionId = windowSessions.get(windowId)
    const user = auth.getCurrentUser(sessionId)
    return user?.themePreference || 'dark'
  })

  safeHandle('theme:set', async (event, theme: 'light' | 'dark') => {
    const user = requireSession(event)
    await db.updateUserTheme(user.id, theme)
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (windowId) {
      const sessionId = windowSessions.get(windowId)
      const session = auth.getSessionData(sessionId)
      if (session) {
        session.user.themePreference = theme
      }
    }
  })

  // Accent colour (user-specific): '#RRGGBB', or null for the default blue
  safeHandle('accent:get', async (event) => {
    const windowId = BrowserWindow.fromWebContents(event.sender)?.id
    if (!windowId) return null
    const user = auth.getCurrentUser(windowSessions.get(windowId))
    return user?.accentColor || null
  })

  safeHandle('accent:set', async (event, color: string | null) => {
    const user = requireSession(event)
    const value = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null
    await db.updateUserAccentColor(user.id, value)
    const windowId = BrowserWindow.fromWebContents(event.sender)?.id
    if (windowId) {
      const session = auth.getSessionData(windowSessions.get(windowId))
      if (session) session.user.accentColor = value
    }
  })

  // Window Preferences Handlers (user-specific, session required)
  safeHandle('window:getPreferences', async (event) => {
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (!windowId) return null

    const sessionId = windowSessions.get(windowId)
    const user = auth.getCurrentUser(sessionId)
    if (user && user.windowWidth && user.windowHeight) {
      return {
        width: user.windowWidth,
        height: user.windowHeight,
        x: user.windowX,
        y: user.windowY
      }
    }
    return null
  })

  safeHandle('window:savePreferences', async (event) => {
    const user = requireSession(event)
    const webContents = event.sender
    const window = BrowserWindow.fromWebContents(webContents)
    if (!window) return

    const bounds = window.getBounds()
    await db.updateUserWindowPreferences(user.id, bounds.width, bounds.height, bounds.x, bounds.y)
  })

  // File Type Settings Handlers
  safeHandle('fileTypes:getSettings', async (event) => {
    await requirePermission(event, 'admin:settings')
    return await db.getFileTypeSettings()
  })

  safeHandle(
    'fileTypes:setSettings',
    async (event, settings: { allowedExtensions: string[]; blockedExtensions: string[] }) => {
      await requirePermission(event, 'admin:settings')
      const normalizeExtensions = (exts: string[]): string[] => {
        return exts.map((ext) => {
          ext = ext.toLowerCase().trim()
          return ext.startsWith('.') ? ext : `.${ext}`
        })
      }

      const normalized = {
        allowedExtensions: normalizeExtensions(settings.allowedExtensions),
        blockedExtensions: normalizeExtensions(settings.blockedExtensions)
      }

      await db.setFileTypeSettings(normalized)
      return normalized
    }
  )

  safeHandle('fileTypes:validateFile', async (event, filePath: string) => {
    requireSession(event)
    // Block remote users from uploading files outside the shared folder
    if (isRemoteUser && filePathLocal && filePathNetwork && !isSharedPath(filePath)) {
      return {
        valid: false,
        reason: `Files must be located in the shared folder (${filePathNetwork})`
      }
    }
    const result: { valid: boolean; reason?: string; canonicalPath?: string } =
      await db.validateFileExtension(filePath)
    const unreadable = result.valid ? await fileProblem(filePath) : ''
    if (unreadable) return { valid: false, reason: unreadable }
    // Return canonical path alongside validation so drag-drop uploads use DB-canonical paths
    if (result.valid) result.canonicalPath = canonicalizeFilePath(filePath)
    return result
  })

  ipcMain.handle('setup:selectDirectory', async (event) => {
    // Security: Allow during initial setup or for admins only
    if (!isSetupAllowed(event)) {
      console.error('Unauthorized attempt to select database directory')
      return null
    }

    const result = await dialog.showOpenDialog({
      properties: ['openDirectory']
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('setup:saveConfig', async (event, { config, directory }) => {
    // Security: Allow during initial setup or for admins only
    if (!isSetupAllowed(event)) {
      console.error('Unauthorized attempt to save database configuration')
      return { success: false, message: 'Unauthorized: Admin access required' }
    }

    // Security: Prevent concurrent setup operations
    if (setupInProgress) {
      return { success: false, message: 'Setup operation already in progress' }
    }

    setupInProgress = true

    try {
      // Security: Validate config structure
      if (!isValidDbConfig(config)) {
        return { success: false, message: 'Invalid configuration format' }
      }

      // Security: Validate directory path
      if (typeof directory !== 'string' || !directory) {
        return { success: false, message: 'Invalid directory path' }
      }

      // Security: Test connection BEFORE saving to disk
      const testPool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database,
        waitForConnections: true,
        connectionLimit: 1,
        connectTimeout: 10000
      })

      try {
        // Test the connection
        const connection = await testPool.getConnection()
        connection.release()
        await testPool.end()
      } catch (error) {
        await testPool.end().catch(() => {})
        console.error('Database connection test failed:', error)
        return { success: false, message: 'Could not connect to database with provided settings' }
      }

      // Connection successful - NOW save to disk and update state
      const configPath = join(directory, 'db-config.json')

      if (!existsSync(directory)) {
        mkdirSync(directory, { recursive: true })
      }

      writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 })

      store.set('dbConfigDir', directory)
      db.setConfigPath(configPath)

      // Connect with main adapter
      const connected = await db.connect()
      if (connected) {
        await db.initSchema()
        await auth.createInitialAdmin()
        initFilePathSettings()
        await loadFilePathSettings()
        return { success: true }
      } else {
        // Rollback: delete created file and state
        try {
          unlinkSync(configPath)
        } catch {
          /* config file may not have been written */
        }
        store.delete('dbConfigDir')
        return { success: false, message: 'Database connection failed' }
      }
    } catch (error) {
      // Security: Sanitize error messages
      console.error('Config save error:', error)
      return { success: false, message: 'Failed to save configuration' }
    } finally {
      setupInProgress = false
    }
  })

  safeHandle('setup:checkConnection', async () => {
    return await db.connect()
  })

  safeHandle('setup:getConfigPath', () => {
    return getConfigPath()
  })

  // Read-only look at a db-config.json picked in Settings > Database, so the admin can confirm
  // the host and database before the app switches to it (no password returned)
  ipcMain.handle(
    'setup:previewConfig',
    async (event, target: { filePath?: string; directory?: string }) => {
      if (!isAdminRequest(event)) return { error: true, message: 'Admin access required' }
      const describe = (
        p: string | null
      ): { host: string; port: number; database: string } | null => {
        try {
          if (!p || !existsSync(p) || statSync(p).size > 1024 * 1024) return null
          const c = JSON.parse(readFileSync(p, 'utf-8'))
          if (!isValidDbConfig(c)) return null
          return { host: c.host, port: c.port, database: c.database }
        } catch {
          return null
        }
      }
      let p: string | null = null
      if (typeof target?.filePath === 'string' && allowedConfigPaths.has(target.filePath))
        p = target.filePath
      else if (typeof target?.directory === 'string' && target.directory)
        p = join(target.directory, 'db-config.json')
      const next = describe(p)
      if (!next) return { error: true, message: 'No valid db-config.json found there' }
      return { next, current: describe(getConfigPath()) }
    }
  )

  ipcMain.handle('setup:loadConfigFromDir', async (event, directory: string) => {
    // Security: Only admins can change database configuration
    if (!isAdminRequest(event)) {
      console.error('Unauthorized attempt to load database configuration from directory')
      return { success: false, message: 'Unauthorized: Admin access required' }
    }

    // Security: Prevent concurrent setup operations
    if (setupInProgress) {
      return { success: false, message: 'Setup operation already in progress' }
    }

    setupInProgress = true

    try {
      // Security: Validate directory input
      if (typeof directory !== 'string' || !directory) {
        return { success: false, message: 'Invalid directory path' }
      }

      const configPath = join(directory, 'db-config.json')

      if (!existsSync(configPath)) {
        return { success: false, message: 'No db-config.json found in this directory' }
      }

      // Security: Check file size
      try {
        const stats = statSync(configPath)
        if (stats.size > 1024 * 1024) {
          return { success: false, message: 'Configuration file is too large' }
        }
        if (stats.size === 0) {
          return { success: false, message: 'Configuration file is empty' }
        }
      } catch (error) {
        console.error('Error reading file stats:', error)
        return { success: false, message: 'Cannot read configuration file' }
      }

      // Parse and validate configuration
      let config: DbConfig
      try {
        const content = readFileSync(configPath, 'utf-8')
        const parsed = JSON.parse(content)

        // Security: Validate configuration schema
        if (!isValidDbConfig(parsed)) {
          return { success: false, message: 'Invalid configuration file format' }
        }

        config = parsed
      } catch (error) {
        console.error('JSON parse error:', error)
        return { success: false, message: 'Invalid JSON configuration file' }
      }

      // Security: Test connection BEFORE saving state
      const testPool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database,
        waitForConnections: true,
        connectionLimit: 1,
        connectTimeout: 10000
      })

      try {
        const connection = await testPool.getConnection()
        connection.release()
        await testPool.end()
      } catch (error) {
        await testPool.end().catch(() => {})
        console.error('Database connection test failed:', error)
        return { success: false, message: 'Could not connect to database with provided settings' }
      }

      // Connection successful - NOW update state
      store.set('dbConfigDir', directory)
      db.setConfigPath(configPath)

      const connected = await db.connect()
      if (connected) {
        await db.initSchema()
        await auth.createInitialAdmin()

        // Notify windows of connection status
        BrowserWindow.getAllWindows().forEach((win) => {
          win.webContents.send('app:db-status', { connected: true })
        })

        return { success: true }
      } else {
        // Rollback state changes
        store.delete('dbConfigDir')
        return { success: false, message: 'Database connection failed' }
      }
    } catch (error) {
      // Security: Sanitize error messages
      console.error('Config load error:', error)
      return { success: false, message: 'Failed to load configuration' }
    } finally {
      setupInProgress = false
    }
  })

  ipcMain.handle('setup:selectConfigFile', async (event) => {
    // Security: Allow during initial setup or for admins only
    if (!isSetupAllowed(event)) {
      console.error('Unauthorized attempt to select database config file')
      return null
    }

    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'JSON Config Files', extensions: ['json'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })

    if (!result.canceled && result.filePaths[0]) {
      const selectedPath = result.filePaths[0]
      // Security: Track this path as allowed for subsequent loading
      allowedConfigPaths.add(selectedPath)
      // Auto-expire after 5 minutes to prevent stale paths
      setTimeout(() => allowedConfigPaths.delete(selectedPath), 5 * 60 * 1000)
      return selectedPath
    }

    return null
  })

  ipcMain.handle('setup:loadConfigFromFile', async (event, filePath: string) => {
    // Security: Allow during initial setup or for admins only
    if (!isSetupAllowed(event)) {
      console.error('Unauthorized attempt to load database configuration from file')
      return { success: false, message: 'Unauthorized: Admin access required' }
    }

    // Security: Prevent concurrent setup operations
    if (setupInProgress) {
      return { success: false, message: 'Setup operation already in progress' }
    }

    setupInProgress = true

    try {
      // Security: Validate input is a string
      if (typeof filePath !== 'string' || !filePath) {
        return { success: false, message: 'Invalid file path' }
      }

      // Security: Validate path was selected via dialog
      if (!allowedConfigPaths.has(filePath)) {
        console.error('Attempted to load config from unauthorized path:', filePath)
        return { success: false, message: 'Unauthorized file path' }
      }

      // Security: Remove from allowed set (one-time use)
      allowedConfigPaths.delete(filePath)

      // Security: Validate path doesn't contain traversal
      const normalizedPath = normalize(filePath)
      const resolvedPath = resolve(filePath)
      if (normalizedPath !== filePath && resolvedPath !== filePath) {
        console.error('Path traversal attempt detected:', filePath)
        return { success: false, message: 'Invalid file path' }
      }

      // Security: Validate file extension
      const ext = extname(filePath).toLowerCase()
      if (ext !== '.json') {
        return { success: false, message: 'Configuration file must be a .json file' }
      }

      // Check file exists
      if (!existsSync(filePath)) {
        return { success: false, message: 'Configuration file not found' }
      }

      // Security: Check file size (limit to 1MB)
      try {
        const stats = statSync(filePath)
        if (stats.size > 1024 * 1024) {
          return { success: false, message: 'Configuration file is too large' }
        }
        if (stats.size === 0) {
          return { success: false, message: 'Configuration file is empty' }
        }
      } catch (error) {
        console.error('Error reading file stats:', error)
        return { success: false, message: 'Cannot read configuration file' }
      }

      // Parse and validate JSON structure
      let config: DbConfig
      try {
        const content = readFileSync(filePath, 'utf-8')
        const parsed = JSON.parse(content)

        // Security: Validate configuration schema
        if (!isValidDbConfig(parsed)) {
          return { success: false, message: 'Invalid configuration file format' }
        }

        config = parsed
      } catch (error) {
        console.error('JSON parse error:', error)
        return { success: false, message: 'Invalid JSON configuration file' }
      }

      // Security: Test connection BEFORE saving state
      // This prevents corrupting the stored config on failed connections
      const testPool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database,
        waitForConnections: true,
        connectionLimit: 1,
        connectTimeout: 10000
      })

      try {
        // Test the connection
        const connection = await testPool.getConnection()
        connection.release()
        await testPool.end()
      } catch (error) {
        await testPool.end().catch(() => {})
        console.error('Database connection test failed:', error)
        return { success: false, message: 'Could not connect to database with provided settings' }
      }

      // Connection successful - NOW update persistent state
      const directory = dirname(filePath)
      store.set('dbConfigDir', directory)
      db.setConfigPath(filePath)

      // Connect with main adapter
      const connected = await db.connect()
      if (connected) {
        await db.initSchema()
        await auth.createInitialAdmin()

        // Notify windows of connection status
        BrowserWindow.getAllWindows().forEach((win) => {
          win.webContents.send('app:db-status', { connected: true })
        })

        return { success: true }
      } else {
        // Rollback state changes
        store.delete('dbConfigDir')
        return { success: false, message: 'Database connection failed' }
      }
    } catch (error) {
      // Security: Sanitize error messages - don't expose internal details
      console.error('Config load error:', error)
      return { success: false, message: 'Failed to load configuration' }
    } finally {
      setupInProgress = false
    }
  })

  // Database IPC Handlers - Read operations require session, deletes require admin
  safeHandle('db:getDocumentTypes', (event) => {
    requireSession(event)
    return db.getDocumentTypes()
  })
  safeHandle('db:addDocumentType', async (event, docType: Omit<DocumentType, 'id'>) => {
    await requirePermission(event, 'admin:settings')
    return db.addDocumentType(docType)
  })
  safeHandle('db:updateDocumentType', async (event, id: string, updates: Partial<DocumentType>) => {
    await requirePermission(event, 'admin:settings')
    return db.updateDocumentType(id, updates)
  })
  safeHandle('db:deleteDocumentType', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteDocumentType(id)
  })

  safeHandle('db:getVesselCustomDocTypes', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselCustomDocTypes(vesselId)
  })
  safeHandle(
    'db:addVesselCustomDocType',
    async (event, docType: Omit<VesselCustomDocType, 'id'>) => {
      await requirePermission(event, 'documents:upload')
      return db.addVesselCustomDocType(docType)
    }
  )
  safeHandle('db:deleteVesselCustomDocType', async (event, id: string) => {
    await requirePermission(event, 'documents:delete')
    return db.deleteVesselCustomDocType(id)
  })

  safeHandle('db:getFleets', (event) => {
    requireSession(event)
    return db.getFleets()
  })
  safeHandle('db:addFleet', async (event, fleet: Omit<Fleet, 'id'>) => {
    const user = await requirePermission(event, 'fleets:manage')
    const result = await db.addFleet(fleet)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Fleets',
      entityType: 'fleet',
      entityName: fleet.name,
      details: `Created fleet ${fleet.name}`
    }).catch(() => {})
    return result
  })
  safeHandle('db:deleteFleet', async (event, id: string) => {
    const user = await requirePermission(event, 'fleets:manage')
    const [fleetRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT name FROM fleets WHERE id = ?',
      [id]
    )
    const fleetName = fleetRows[0]?.name || id
    const result = await db.deleteFleet(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Fleets',
      entityType: 'fleet',
      entityId: id,
      entityName: fleetName,
      details: `Deleted fleet ${fleetName}`
    }).catch(() => {})
    return result
  })

  safeHandle('db:getVessels', (event, ids?: unknown) => {
    requireSession(event)
    // Only these vessels when a list of ids is given (exports), else all
    const only = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null
    return db.getVessels(only)
  })
  safeHandle('db:getVesselsPaginated', (event, params: VesselQueryParams) => {
    requireSession(event)
    return db.getVesselsPaginated(params)
  })
  safeHandle(
    'db:addVessel',
    async (event, vessel: Parameters<typeof db.addVessel>[0] & { id?: string }) => {
      const user = await requirePermission(event, 'vessels:create')
      try {
        const result = await db.addVessel(vessel)
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'CREATE',
          module: 'Vessels',
          entityType: 'vessel',
          entityId: result?.id || vessel.id,
          entityName: vessel.name,
          details: `Created vessel ${vessel.name}`
        }).catch(() => {})
        return { success: true, data: result }
      } catch (error) {
        return { success: false, message: errorMessage(error) }
      }
    }
  )
  safeHandle(
    'db:updateVessel',
    async (
      event,
      id: string,
      updates: Partial<Vessel> & { is_active?: boolean },
      nameChange?: VesselNameChange
    ) => {
      const user = await requirePermission(event, 'vessels:edit')
      const [vRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM vessels WHERE id = ?',
        [id]
      )
      const vessel = vRows[0]
      const vesselName = updates.name || vessel?.name || id
      await keepConfirmedSanctions(event, 'vessels', id, updates)
      const result = await db.updateVessel(id, updates, user.username, nameChange)
      const changedFields = Object.keys(updates).filter((k) => updates[k] !== undefined)
      const changeSummary = changedFields
        .map((k) => {
          if (k === 'isActive' || k === 'is_active') return updates[k] ? 'Activated' : 'Deactivated'
          if (k === 'name') return `Name → ${updates[k]}`
          if (k === 'flagStateId') return 'Flag state changed'
          if (k === 'customerId') return updates[k] ? 'Customer assigned' : 'Customer removed'
          return `${k} changed`
        })
        .join(', ')
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Vessels',
        entityType: 'vessel',
        entityId: id,
        entityName: vesselName,
        details: changeSummary || `Updated ${vesselName}`
      }).catch(() => {})
      // Notify on vessel active status change
      if (updates.isActive !== undefined || updates.is_active !== undefined) {
        const isNowActive = updates.isActive ?? updates.is_active
        const action = isNowActive ? 'activated' : 'deactivated'
        db.notifyGroupsForEvent(
          'vessel_status_change',
          `Vessel ${vesselName} ${action}`,
          undefined,
          'vessel',
          id,
          user.id
        ).catch(() => {})
      }
      return result
    }
  )
  safeHandle('db:deleteVesselNameHistory', async (event, id: string) => {
    const user = await requirePermission(event, 'vessels:edit')
    const r = await db.deleteVesselNameHistory(id)
    if (r)
      db.addVesselAuditEntry(r.vesselId, 'Former Name Removed', r.name, null, user.username).catch(
        () => {}
      )
  })
  safeHandle('db:setVesselNameHistoryDate', async (event, id: string, date: string) => {
    await requirePermission(event, 'vessels:edit')
    return db.setVesselNameHistoryDate(id, date)
  })
  safeHandle('db:getVesselSalePolicies', async (event, vesselId: string) => {
    await requirePermission(event, 'vessels:edit')
    return db.getVesselSalePolicies(vesselId)
  })
  safeHandle('db:applyVesselSale', async (event, vesselId: string, sale: VesselSale) => {
    const user = await requirePermission(event, 'vessels:edit')
    await requirePermission(event, 'assureds:manage')
    const [vRows] = await db.pool!.query<RowDataPacket[]>('SELECT name FROM vessels WHERE id = ?', [
      vesselId
    ])
    const [gone] = sale.endAssuredIds.length
      ? await db.pool!.query<RowDataPacket[]>(
          'SELECT va.role, e.name FROM vessel_assureds va JOIN entities e ON e.id = va.entity_id WHERE va.id IN (?)',
          [sale.endAssuredIds]
        )
      : [[] as RowDataPacket[]]
    const [come] = sale.newAssureds.length
      ? await db.pool!.query<RowDataPacket[]>('SELECT id, name FROM entities WHERE id IN (?)', [
          sale.newAssureds.map((a) => a.entityId)
        ])
      : [[] as RowDataPacket[]]
    // Cancelling policies needs the same right as Cancel Policy
    if (sale.cancellations?.some((c) => c.policyDocId))
      await requirePermission(event, 'policies:manage')
    await loggedOnVessel(db.pool!, 'sale', vesselId, 'Sale of the vessel', user, () =>
      db.applyVesselSale(vesselId, sale, user.username, user.id)
    )
    for (const c of sale.cancellations || []) {
      db.addVesselAuditEntry(
        vesselId,
        'Policy Cancelled',
        null,
        `${c.label}: ${c.note}`,
        user.username
      ).catch(() => {})
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Policies',
        entityType: 'policy',
        entityId: c.policyDocId || c.vesselPolicyId || vesselId,
        entityName: c.label,
        details: `Cancelled (vessel sold) effective ${c.effectiveDate}${c.issueAdvice ? ', with DA/CA' : ', no DA/CA'}`
      }).catch(() => {})
    }
    for (const g of gone)
      db.addVesselAuditEntry(
        vesselId,
        'Assured Removed',
        `${g.name} (${g.role}), ended ${sale.date}`,
        null,
        user.username
      ).catch(() => {})
    for (const a of sale.newAssureds)
      db.addVesselAuditEntry(
        vesselId,
        'Assured Added',
        null,
        `${come.find((c) => c.id === a.entityId)?.name || a.entityId} (${a.role}), from ${sale.date}`,
        user.username
      ).catch(() => {})
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Vessels',
      entityType: 'vessel',
      entityId: vesselId,
      entityName: sale.newName || vRows[0]?.name || vesselId,
      details: `Recorded the sale of ${vRows[0]?.name || vesselId} on ${sale.date}`
    }).catch(() => {})
  })
  safeHandle('db:setQuotationVesselLink', async (event, qvId: string, vesselId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.setQuotationVesselLink(qvId, vesselId)
  })
  safeHandle(
    'db:createVesselFromQuotationVessel',
    async (event, qvId: string, imoNumber: string) => {
      const user = await requirePermission(event, 'vessels:create')
      const id = await db.createVesselFromQuotationVessel(qvId, imoNumber, user.username)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Vessels',
        entityType: 'vessel',
        entityId: id,
        entityName: imoNumber,
        details: `Created the vessel record ${imoNumber} from a quotation`
      }).catch(() => {})
      return id
    }
  )
  safeHandle('db:getLossRecordLookup', (event, policyNumbers: string[]) => {
    requireSession(event)
    return db.getLossRecordLookup(policyNumbers)
  })
  safeHandle('db:getVesselNameHistory', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselNameHistory(vesselId)
  })
  safeHandle('db:deleteVessel', async (event, id: string) => {
    // Deleting a vessel is restricted to administrators (role), not just the vessels:delete permission
    const user = requireSession(event)
    if (user.role !== 'admin') throw new Error('Only an administrator can delete a vessel')
    const [vRows] = await db.pool!.query<RowDataPacket[]>('SELECT name FROM vessels WHERE id = ?', [
      id
    ])
    const vessel = vRows[0]
    const vesselName = vessel?.name || id
    await db.deleteVessel(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Vessels',
      entityType: 'vessel',
      entityId: id,
      entityName: vesselName,
      details: `Deleted vessel ${vesselName}`
    }).catch(() => {})
    return { success: true }
  })

  safeHandle('db:getVesselDocuments', (event, vesselId: string | undefined) => {
    requireSession(event)
    return db.getVesselDocuments(vesselId)
  })
  safeHandle(
    'db:upsertVesselDocument',
    async (event, input: VesselDocument & { docTypeId?: string }) => {
      const user = await requirePermission(event, 'documents:upload')
      return linkVesselDocument(user, input)
    }
  )

  // ── Filing several documents at once (dropped on a vessel's documents page) ──
  // A dragged Outlook attachment has no file on disk: it is saved to a temp folder first
  safeHandle('docFiling:stage', async (event, name: string, data: Uint8Array) => {
    await requirePermission(event, 'documents:upload', 'entities:edit')
    if (!(data instanceof Uint8Array) || data.byteLength > 100 * 1024 * 1024)
      throw new Error('The file is too large to file')
    const dir = join(tmpdir(), 'vc-filing', randomUUID())
    await fsMkdir(dir, { recursive: true })
    const safe =
      basename(String(name || 'file'))
        .replace(/[<>:"/\\|?*]/g, ' ')
        .trim() || 'file'
    const path = join(dir, safe)
    await fsWriteFile(path, Buffer.from(data))
    return path
  })

  // Folder, custom types and linked files of a vessel, for the filing window
  const filingVesselInfo = async (vesselId: string): Promise<DocFilingVesselInfo> => {
    const [place, custom, docs] = await Promise.all([
      db.getVesselDocumentsFolder(vesselId),
      db.getVesselCustomDocTypes(vesselId),
      db.getVesselDocuments(vesselId)
    ])
    const [[v]] = await db.pool!.query<RowDataPacket[]>('SELECT name FROM vessels WHERE id = ?', [
      vesselId
    ])
    return {
      ...(await documentsPlace(vesselId, place.folder)),
      suggestedFolder: place.folder
        ? null
        : vesselFolderFrom(place.candidates, String(v?.name || '')) ||
          place.candidates.find((dir) => existsSync(resolveFilePath(dir))) ||
          null,
      customTypes: (Array.isArray(custom) ? custom : []).map((t) => ({ id: t.id, name: t.name })),
      current: docs
        .filter((d) => d.filePath)
        .map((d) => ({ documentTypeId: d.documentTypeId, fileName: basename(String(d.filePath)) }))
    }
  }

  // The text of a PDF / Word file, '' when it has none
  const readText = async (path: string): Promise<string> => {
    const ext = extname(path).toLowerCase()
    if (ext !== '.pdf' && ext !== '.docx') return ''
    const size = await fsStat(resolveFilePath(path)).then(
      (st) => st.size,
      () => 0
    )
    if (size <= 0 || size >= 30 * 1024 * 1024) return ''
    const read = await runFileReader<{ success: boolean; text?: string; error?: string }>(
      { filePath: resolveFilePath(path), mode: 'text' },
      'Document filing',
      20000
    )
    return read.success ? read.text || '' : ''
  }

  safeHandle('docFiling:vesselInfo', async (event, vesselId: string) => {
    await requirePermission(event, 'documents:upload', 'entities:edit')
    return filingVesselInfo(vesselId)
  })

  // Each file's document type and, when it was not dropped on a vessel's page, its vessel
  safeHandle(
    'docFiling:analyze',
    async (event, vesselId: string | null, paths: string[]): Promise<DocFilingAnalysis> => {
      await requirePermission(event, 'documents:upload')
      const docTypes = await db.getDocumentTypes()
      const vessels = vesselId ? [] : await db.getVessels()
      const customByVessel = new Map<string, { id: string; name: string }[]>()
      const typesFor = async (vid: string | null): Promise<MatchableType[]> => {
        const base = docTypes.map((t) => ({ id: t.id, name: t.name, shortCode: t.shortCode }))
        if (!vid) return base
        if (!customByVessel.has(vid)) {
          const custom = await db.getVesselCustomDocTypes(vid)
          customByVessel.set(
            vid,
            (Array.isArray(custom) ? custom : []).map((t) => ({ id: t.id, name: t.name }))
          )
        }
        return [...base, ...(customByVessel.get(vid) || [])]
      }
      const files: DocFilingCandidate[] = []
      for (const path of (Array.isArray(paths) ? paths : []).slice(0, 50)) {
        const name = basename(path)
        const allowed = await db.validateFileExtension(path)
        const unreadable = allowed.valid ? await fileProblem(path) : ''
        if (!allowed.valid || unreadable) {
          files.push({
            path,
            name,
            typeId: null,
            source: null,
            vesselId,
            vesselSource: vesselId ? 'given' : null,
            error: allowed.reason || unreadable
          })
          continue
        }
        // The text is read only when the name does not say it all (a second per file)
        let vessel: VesselGuess = vesselId
          ? { vesselId, source: null }
          : guessVessel(name, '', vessels)
        let type = guessDocumentType(name, '', await typesFor(vessel.vesselId))
        if (!type.typeId || !vessel.vesselId) {
          const text = await readText(path)
          if (text) {
            if (!vessel.vesselId) vessel = guessVessel(name, text, vessels)
            if (!type.typeId) type = guessDocumentType(name, text, await typesFor(vessel.vesselId))
          }
        }
        files.push({
          path,
          name,
          ...type,
          vesselId: vessel.vesselId,
          vesselSource: vesselId ? 'given' : vessel.source,
          vesselMatched: vessel.matched
        })
      }
      const info: Record<string, DocFilingVesselInfo> = {}
      for (const vid of new Set(files.map((f) => f.vesselId).filter(Boolean) as string[]))
        info[vid] = await filingVesselInfo(vid)
      return { files, vessels: info }
    }
  )

  // The expiry date written in a file, when it is clear (null otherwise). Asked after the dates or
  // filing window is open, so a slow file never holds it up. A scan (a PDF without text, a photo)
  // goes through the letter reader, one file at a time: a second one waiting there could time out
  // and stop it.
  let expiryScans: Promise<unknown> = Promise.resolve()
  safeHandle(
    'docFiling:readExpiry',
    async (event, path: string): Promise<(FoundExpiry & { scan: boolean }) | null> => {
      await requirePermission(event, 'documents:upload')
      const file = resolveFilePath(String(path || ''))
      const ext = extname(file).toLowerCase()
      const photo = ['.jpg', '.jpeg', '.png'].includes(ext)
      if (!photo && ext !== '.pdf' && ext !== '.docx') return null
      const size = await fsStat(file).then(
        (st) => st.size,
        () => 0
      )
      if (size <= 0 || size >= 30 * 1024 * 1024) return null
      if (!photo) {
        const read = await runFileReader<{ success: boolean; text?: string; error?: string }>(
          { filePath: file, mode: 'text', limit: 20000 },
          'Document expiry',
          20000
        )
        const text = (read.success && read.text) || ''
        const hit = findExpiryDate(text)
        if (hit) return { ...hit, scan: false }
        // Read as a picture when it is a scan (no letters, or only a stamp's), or when it speaks of
        // an expiry whose date is elsewhere in the text (form fields, tables)
        const written = (text.match(/\p{L}/gu) || []).length >= 80
        if (ext === '.docx' || (written && !mentionsExpiry(text))) return null
      }
      const scan = expiryScans.then(async () => {
        // The page as displayed: turned the right way, all its pictures and form fields together.
        // OCR now and then takes one digit for another, so a date counts only when two readings at
        // different sizes agree on it (a third one decides when only one of them saw a date)
        const dir = join(tmpdir(), 'vc-expiry', randomUUID())
        await fsMkdir(dir, { recursive: true })
        let pages = 1
        const readPage = async (page: number, width: number): Promise<string> => {
          const outPath = join(dir, `${page}-${width}.png`)
          const shot = await runFileReader<{
            success: boolean
            pageCount?: number
            error?: string
          }>({ filePath: file, mode: 'render', page, width, outPath }, 'Document expiry', 30000)
          if (!shot.success) throw new Error(shot.error || 'Page not drawn')
          pages = shot.pageCount || 1
          const r = await sicOcrRequest({ filePath: outPath, page: 0, rotation: 0 })
          return r.lines.map((l) => l.text).join('\n')
        }
        try {
          for (let page = 1; page <= Math.min(pages, 3); page++) {
            const first = await readPage(page, 1654)
            if (!mentionsExpiry(first)) continue
            const a = findScannedExpiry(first)
            const b = findScannedExpiry(await readPage(page, 2100))
            if (a && b && a.date !== b.date) return null
            const hit = a || b
            if (!hit) continue
            if ((a && b) || findScannedExpiry(await readPage(page, 1850))?.date === hit.date)
              return { ...hit, scan: true }
            return null
          }
        } finally {
          await fsRm(dir, { recursive: true, force: true }).catch(() => {})
        }
        return null
      })
      expiryScans = scan.catch(() => null)
      try {
        return await scan
      } catch (e) {
        console.error('[documents] expiry not read from the scan:', e)
        return null
      }
    }
  )

  // The folder a picked one stands for; no vessel yet = a vessel being added
  safeHandle(
    'docFiling:place',
    async (event, vesselId: string | null, picked: string): Promise<DocFilingPlace> => {
      await requirePermission(event, 'documents:upload', 'entities:edit')
      if (typeof picked !== 'string' || !picked.trim()) throw new Error('Choose a folder')
      return documentsPlace(vesselId, null, picked)
    }
  )
  // A file shown in the filing window before it is filed
  safeHandle('docFiling:read', async (event, path: string) => {
    await requirePermission(event, 'documents:upload', 'entities:edit')
    if (typeof path !== 'string' || !canPreview(path)) throw new Error('No preview of this file')
    const file = resolveFilePath(path)
    const { size } = await fsStat(file)
    if (size > 100 * 1024 * 1024) throw new Error('The file is too large to show')
    return new Uint8Array(readFileSync(file))
  })

  safeHandle(
    'docFiling:file',
    async (
      event,
      vesselId: string,
      folder: string,
      items: DocFilingItem[]
    ): Promise<DocFilingResult[]> => {
      const user = await requirePermission(event, 'documents:upload')
      if (typeof folder !== 'string' || !folder) throw new Error('Choose the vessel folder')
      const [docTypes, current] = await Promise.all([
        db.getDocumentTypes(),
        db.getVesselDocuments(vesselId)
      ])
      return fileDocuments(vesselId, folder, items, (item, filePath) => {
        const existing = current.find((d) => d.documentTypeId === item.documentTypeId)
        const type = docTypes.find((t) => t.id === item.documentTypeId)
        return linkVesselDocument(
          user,
          {
            id: existing?.id,
            vesselId,
            documentTypeId: item.documentTypeId,
            filePath,
            sent: existing?.sent || false,
            required: existing ? existing.required : type ? type.required : true,
            expiryDate: item.expiryDate || undefined,
            receivedDate: localTodayISO(),
            uploadedDate: new Date().toISOString(),
            uploadedBy: user.username
          },
          !!item.earlier
        )
      })
    }
  )

  // The type of each company / person paper, from its name, then its text
  safeHandle(
    'entityDocs:analyze',
    async (event, scope: EntityType, paths: string[]): Promise<PaperCandidate[]> => {
      await requirePermission(event, 'entities:edit')
      const types = (await db.getEntityDocumentTypes())
        .filter((t) => t.isActive && docTypeApplies(t.entityScope, scope))
        .map((t) => ({ id: t.id, name: t.name, shortCode: t.shortCode }))
      const found: PaperCandidate[] = []
      for (const path of (Array.isArray(paths) ? paths : []).slice(0, 30)) {
        const name = basename(path)
        const allowed = await db.validateFileExtension(path)
        const error = allowed.valid ? await fileProblem(path) : allowed.reason || 'Not accepted'
        let guess = guessDocumentType(name, '', types)
        if (!error && !guess.typeId) guess = guessDocumentType(name, await readText(path), types)
        found.push(
          error ? { path, name, typeId: null, error } : { path, name, typeId: guess.typeId }
        )
      }
      return found
    }
  )

  // The papers of a vessel's assureds: kept in the vessel folder like its own documents. A paper
  // already linked (from another vessel's folder) stays where it is
  safeHandle(
    'entityDocs:file',
    async (
      event,
      vesselId: string,
      folder: string,
      entityId: string,
      items: DocFilingItem[]
    ): Promise<DocFilingResult[]> => {
      const user = await requirePermission(event, 'entities:edit')
      if (typeof folder !== 'string' || !folder) throw new Error('Choose the vessel folder')
      return fileDocuments(vesselId, folder, items, async (item, filePath) => {
        const named = await nameLinkedDocument(
          'entity',
          entityId,
          item.documentTypeId,
          filePath,
          !!item.earlier
        )
        await db.upsertEntityDocument(
          { entityId, documentTypeId: item.documentTypeId, filePath: named.filePath },
          user.username
        )
        return named
      })
    }
  )
  safeHandle(
    'db:updateVesselDocumentExpiry',
    async (
      event,
      vesselId: string,
      docTypeId: string,
      expiryDate: string | null,
      docId?: string
    ) => {
      const user = await requirePermission(event, 'documents:upload')
      const result = await db.updateVesselDocumentExpiry(vesselId, docTypeId, expiryDate, docId)
      try {
        const [vRows] = await db.pool!.query<RowDataPacket[]>(
          'SELECT name FROM vessels WHERE id = ?',
          [vesselId]
        )
        const vesselName = vRows[0]?.name || vesselId
        const [dtRows] = await db.pool!.query<RowDataPacket[]>(
          'SELECT name FROM document_types WHERE id = ? UNION SELECT name FROM vessel_custom_doc_types WHERE id = ?',
          [docTypeId, docTypeId]
        )
        const docTypeName = dtRows[0]?.name || 'document'
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Documents',
          entityType: 'vessel_document',
          entityId: vesselId,
          entityName: vesselName,
          details: `${docTypeName} expiry ${expiryDate ? 'set to ' + expiryDate : 'cleared'} for ${vesselName}`
        }).catch(() => {})
        db.addVesselAuditEntry(
          vesselId,
          'Document Expiry',
          null,
          `${docTypeName}: ${expiryDate || 'cleared'}`,
          user.username
        ).catch(() => {})
      } catch {
        /* do not block */
      }
      return result
    }
  )
  safeHandle(
    'db:updateVesselDocumentReceivedDate',
    async (event, vesselId: string, docTypeId: string, receivedDate: string, docId?: string) => {
      await requirePermission(event, 'documents:upload')
      return db.updateVesselDocumentReceivedDate(vesselId, docTypeId, receivedDate, docId)
    }
  )
  safeHandle('db:duplicateVesselDocument', async (event, docId: string, uploadedBy: string) => {
    await requirePermission(event, 'documents:upload')
    return db.duplicateVesselDocument(docId, uploadedBy)
  })
  safeHandle('db:deleteVesselDocumentById', async (event, docId: string) => {
    const user = await requirePermission(event, 'documents:delete')
    return db.deleteVesselDocumentById(docId, user.username)
  })

  // Document history: earlier files of a vessel / entity document (links only)
  safeHandle('docHistory:list', (event, ownerType: 'vessel' | 'entity', ownerIds: string[]) => {
    requireSession(event)
    if (ownerType !== 'vessel' && ownerType !== 'entity') return []
    return db.getDocumentHistory(ownerType, Array.isArray(ownerIds) ? ownerIds : [])
  })
  safeHandle('docHistory:restore', async (event, historyId: string) => {
    const [hRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT owner_type FROM document_history WHERE id = ?',
      [historyId]
    )
    const user = await requirePermission(
      event,
      hRows[0]?.owner_type === 'entity' ? 'entities:edit' : 'documents:upload'
    )
    const restored = await db.restoreDocumentVersion(historyId, user.username)
    if (restored.ownerType === 'vessel')
      db.addVesselAuditEntry(
        restored.ownerId,
        'Document file restored',
        null,
        basename(restored.filePath),
        user.username
      ).catch(() => {})
    return restored
  })

  // Entity IPC Handlers
  safeHandle('db:getEntities', (event) => {
    requireSession(event)
    return db.getEntities()
  })
  safeHandle('db:getEntitiesPaginated', (event, params: EntityQueryParams) => {
    requireSession(event)
    return db.getEntitiesPaginated(params)
  })
  safeHandle('entities:getStats', (event) => {
    requireSession(event)
    return db.getEntityDirectoryStats()
  })
  // Brokers of the Directory and what is placed through them (mysql/brokers.ts)
  safeHandle('brokers:list', async (event) => {
    await requirePermission(event, 'entities:view')
    return listBrokers(db.pool!)
  })
  safeHandle('brokers:candidates', (event) => {
    requireSession(event)
    return brokerCandidates(db.pool!)
  })
  safeHandle('brokers:vesselsOf', async (event, entityId: string) => {
    await requirePermission(event, 'entities:view')
    return entityVessels(db.pool!, String(entityId))
  })
  safeHandle('brokers:mistakes', async (event) => {
    await requirePermission(event, 'entities:view')
    return brokerMistakes(db.pool!)
  })
  safeHandle('brokers:set', async (event, ids: string[], on: boolean) => {
    const user = await requirePermission(event, 'entities:edit')
    const changed = await setBrokers(db.pool!, (Array.isArray(ids) ? ids : []).map(String), !!on)
    for (const e of changed)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Entities',
        entityType: 'entity',
        entityId: e.id,
        entityName: e.name,
        details: on ? 'type: company → broker' : 'type: broker → company'
      }).catch(() => {})
    return changed.length
  })
  // Active policies entered without a broker or client (mysql/policyClients.ts)
  safeHandle('policyClients:missing', async (event) => {
    await requirePermission(event, 'policies:manage')
    return policiesWithoutClient(db.pool!)
  })
  safeHandle('policyClients:set', async (event, changes: PolicyClientChange[]) => {
    const user = await requirePermission(event, 'policies:manage')
    const list = await stillOpen(db.pool!, Array.isArray(changes) ? changes : [])
    for (const { policyId, client, vesselId, label, was } of list) {
      await db.updateVesselDynamicPolicy(policyId, {
        brokerEntityId: client?.type === 'broker' ? client.entityId : '',
        customerEntityId: client?.entityId || '',
        // '' clears it
        customerType: (client?.type || '') as VesselDynamicPolicy['customerType']
      })
      const text =
        client && `${client.name} (${client.type === 'broker' ? 'broker' : 'direct client'})`
      db.addVesselAuditEntry(
        vesselId,
        'Policy customer',
        was,
        `${label}: ${text || 'none'}`,
        user.username
      ).catch(() => {})
    }
    return list.map((c) => c.policyId)
  })
  // "Broker" or the client itself, on policies and undecided quotations
  safeHandle('brokers:setCustomerType', async (event, changes: CustomerTypeChange[]) => {
    const list = (Array.isArray(changes) ? changes : []).filter(
      (c) => c.customerType === 'broker' || c.customerType === 'direct'
    )
    const user = requireSession(event)
    if (list.some((c) => c.kind === 'policy')) await requirePermission(event, 'policies:manage')
    if (list.some((c) => c.kind === 'quotation')) await requirePermission(event, 'quotations:edit')
    const { before, policyIds } = await setCustomerTypes(db.pool!, list)
    for (const p of await labelsOf(db.pool!, policyIds)) {
      const was = before.find((c) => c.id === p.id)?.customerType
      db.addVesselAuditEntry(
        p.vesselId,
        'Policy customer',
        was === 'broker' ? 'Broker' : 'Direct client',
        `${p.label}: ${was === 'broker' ? 'direct client' : 'broker'}`,
        user.username
      ).catch(() => {})
    }
    return before
  })
  safeHandle('entities:deleteUnused', async (event) => {
    const user = await requirePermission(event, 'entities:delete')
    const names = await db.deleteUnusedEntities()
    if (names.length > 0)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'DELETE',
        module: 'Entities',
        entityType: 'entity',
        details:
          `Deleted ${names.length} unused entit${names.length === 1 ? 'y' : 'ies'}: ${names.join(', ')}`.slice(
            0,
            2000
          )
      }).catch(() => {})
    return { deleted: names.length }
  })
  safeHandle('entities:getHistory', (event, entityId: string) => {
    requireSession(event)
    return db.getEntityHistory(entityId)
  })

  // Entity notes (Directory panel); @mentions notify like vessel notes
  safeHandle('entityNotes:get', (event, entityId: string) => {
    requireSession(event)
    return db.getEntityNotes(entityId)
  })
  safeHandle('entityNotes:add', async (event, entityId: string, note: string) => {
    const user = await requirePermission(event, 'entities:edit')
    const result = await db.addEntityNote(entityId, note, user.id, user.username)
    try {
      const mentions = note.match(/@(\w+)/g)
      if (mentions) {
        const usernames = [...new Set(mentions.map((m) => m.slice(1)))]
        for (const mu of await db.getUsersByUsername(usernames)) {
          if (mu.id === user.id) continue
          await db.notifyUser(
            mu.id,
            'note_mention',
            `${user.username} mentioned you in a note on an entity`,
            note,
            'entity',
            entityId
          )
        }
      }
    } catch (err) {
      console.error('Entity note notification error:', err)
    }
    return result
  })
  safeHandle('entityNotes:delete', async (event, noteId: string) => {
    const user = await requirePermission(event, 'entities:edit')
    return db.deleteEntityNote(noteId, user.id)
  })
  // Wiki: everyone signed in reads and writes; comments only when switched on (wiki_settings)
  safeHandle('wiki:list', (event) => {
    requireSession(event)
    return db.getWikiTopics(false)
  })
  safeHandle('wiki:listDeleted', (event) => {
    requireSession(event)
    return db.getWikiTopics(true)
  })
  safeHandle('wiki:search', (event, query: string) => {
    requireSession(event)
    return db.searchWikiTopics(String(query || ''))
  })
  safeHandle('wiki:get', (event, id: string) => {
    requireSession(event)
    return db.getWikiTopic(id)
  })
  safeHandle('wiki:saveTopic', async (event, input: WikiTopicInput) => {
    const user = requireSession(event)
    const res = await db.saveWikiTopic(input, user)
    if (!res.conflict)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: input.id ? 'UPDATE' : 'CREATE',
        module: 'Wiki',
        entityType: 'wiki',
        entityId: res.topic.id,
        entityName: res.topic.title,
        details: `${input.id ? 'Updated' : 'Created'} wiki topic ${res.topic.title}`
      }).catch(() => {})
    return res
  })
  safeHandle('wiki:deleteTopic', async (event, id: string) => {
    const user = requireSession(event)
    const topic = await db.getWikiTopic(id)
    await db.deleteWikiTopic(id, user.username)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Wiki',
      entityType: 'wiki',
      entityId: id,
      entityName: topic?.title,
      details: `Deleted wiki topic ${topic?.title || id}`
    }).catch(() => {})
  })
  safeHandle('wiki:restoreTopic', async (event, id: string) => {
    const user = requireSession(event)
    await db.restoreWikiTopic(id)
    const topic = await db.getWikiTopic(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Wiki',
      entityType: 'wiki',
      entityId: id,
      entityName: topic?.title,
      details: `Restored wiki topic ${topic?.title || id}`
    }).catch(() => {})
    return topic
  })
  safeHandle('wiki:versions', (event, topicId: string) => {
    requireSession(event)
    return db.getWikiVersions(topicId)
  })
  safeHandle('wiki:restoreVersion', async (event, versionId: string) => {
    const user = requireSession(event)
    return db.restoreWikiVersion(versionId, user)
  })
  safeHandle('wiki:attachments', (event, topicId: string) => {
    requireSession(event)
    return db.getWikiAttachments(topicId)
  })
  // Files are linked where they are (never copied); no paths = pick them
  safeHandle('wiki:addAttachments', async (event, topicId: string, paths?: string[]) => {
    const user = requireSession(event)
    let list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p) : []
    if (list.length === 0) {
      const picked = await dialog.showOpenDialog({
        title: 'Attach files (they stay where they are)',
        properties: ['openFile', 'multiSelections']
      })
      if (picked.canceled || picked.filePaths.length === 0) return db.getWikiAttachments(topicId)
      list = picked.filePaths
    }
    if (isRemoteUser && filePathLocal && filePathNetwork) {
      const outside = list.find((p) => !isSharedPath(p))
      if (outside)
        throw new Error(`Files must be located in the shared folder (${filePathNetwork})`)
    }
    const files = list.map((p) => ({ filePath: canonicalizeFilePath(p), fileName: basename(p) }))
    return db.addWikiAttachments(topicId, files, user.username)
  })
  safeHandle('wiki:removeAttachment', (event, id: string) => {
    requireSession(event)
    return db.removeWikiAttachment(id)
  })
  safeHandle('wiki:comments', (event, topicId: string) => {
    requireSession(event)
    return db.getWikiComments(topicId)
  })
  safeHandle(
    'wiki:addComment',
    async (event, topicId: string, body: string, parentId?: string | null) => {
      const user = requireSession(event)
      if (!(await db.getWikiSettings()).commentsEnabled)
        throw new Error('Comments are switched off in the wiki')
      const comment = await db.addWikiComment(topicId, body, parentId || null, user)
      // A reply notifies the comment's author, an @username that user (once each)
      try {
        const topic = await db.getWikiTopic(topicId)
        const title = topic?.title || 'a wiki topic'
        const notified = new Set<string>([user.id])
        if (parentId) {
          const parent = await db.getWikiComment(parentId)
          if (parent?.userId && !notified.has(parent.userId)) {
            notified.add(parent.userId)
            await db.notifyUser(
              parent.userId,
              'note_reply',
              `${user.username} replied to your comment on "${title}"`,
              comment.body,
              'wiki',
              topicId
            )
          }
        }
        const mentions = comment.body.match(/@(\w+)/g)
        if (mentions) {
          const usernames = [...new Set(mentions.map((m) => m.slice(1)))]
          for (const mu of await db.getUsersByUsername(usernames)) {
            if (notified.has(mu.id)) continue
            notified.add(mu.id)
            await db.notifyUser(
              mu.id,
              'note_mention',
              `${user.username} mentioned you in a comment on "${title}"`,
              comment.body,
              'wiki',
              topicId
            )
          }
        }
      } catch (err) {
        console.error('Wiki comment notification error:', err)
      }
      return comment
    }
  )
  safeHandle('wiki:deleteComment', async (event, id: string) => {
    const user = requireSession(event)
    const isAdmin = await requirePermission(event, 'admin:settings').then(
      () => true,
      () => false
    )
    return db.deleteWikiComment(id, user.id, isAdmin)
  })
  safeHandle('wiki:getSettings', (event) => {
    requireSession(event)
    return db.getWikiSettings()
  })
  safeHandle('wiki:setSettings', async (event, settings: WikiSettings) => {
    const user = await requirePermission(event, 'admin:settings')
    return db.setWikiSettings(settings, user.username)
  })
  // Word (.docx) / text files picked for import, converted to the editor's HTML (not saved yet)
  safeHandle('wiki:readImportFiles', async (event): Promise<WikiImportFile[]> => {
    requireSession(event)
    const picked = await dialog.showOpenDialog({
      title: 'Import into the wiki',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Word or text', extensions: ['docx', 'txt', 'doc'] }]
    })
    if (picked.canceled) return []
    const { readWikiImportFile } = await import('./wikiImport')
    const out: WikiImportFile[] = []
    for (const p of picked.filePaths.slice(0, 100)) out.push(await readWikiImportFile(p))
    return out
  })
  safeHandle('wiki:importTopics', async (event, items: WikiTopicInput[]) => {
    const user = requireSession(event)
    let created = 0
    for (const item of (Array.isArray(items) ? items : []).slice(0, 100)) {
      const res = await db.saveWikiTopic({ ...item, id: undefined, force: true }, user)
      if (!res.conflict) created++
    }
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Wiki',
      entityType: 'wiki',
      details: `Imported ${created} wiki topic(s)`
    }).catch(() => {})
    return { created }
  })
  safeHandle('db:addEntity', async (event, entity: Omit<Entity, 'id'> & { id?: string }) => {
    const user = await requirePermission(event, 'entities:create')
    const result = await db.addEntity(entity)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Entities',
      entityType: 'entity',
      entityId: result?.id || entity.id,
      entityName: entity.name,
      details: `Created entity ${entity.name}`
    }).catch(() => {})
    db.notifyGroupsForEvent(
      'entity_change',
      `New entity: ${entity.name}`,
      'Entity created',
      'entity',
      result?.id || entity.id,
      user.id
    ).catch(() => {})
    return result
  })
  safeHandle('db:updateEntity', async (event, id: string, updates: Partial<Entity>) => {
    const user = await requirePermission(event, 'entities:edit')
    const [eRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT name, email, phone, type, identifier FROM entities WHERE id = ?',
      [id]
    )
    const old = eRows[0] || {}
    const entityName = updates.name || old.name || id
    const docFields = [
      'passportFilePath',
      'certificateOfIncorporationPath',
      'articlesOfAssociationPath',
      'kycFilePath'
    ]
    const hasDocChange = docFields.some((f) => updates[f] !== undefined)
    await keepConfirmedSanctions(event, 'entities', id, updates)
    await db.updateEntity(id, updates)
    const changes: string[] = []
    if (updates.name && updates.name !== old.name)
      changes.push(`name: ${old.name} → ${updates.name}`)
    // Old -> new values, so the entity's history reads on its own
    const shown = (v: unknown): string => (v == null || v === '' ? '(empty)' : String(v))
    for (const f of ['email', 'phone', 'identifier'] as const) {
      if (updates[f] !== undefined && (updates[f] || null) !== (old[f] || null))
        changes.push(`${f}: ${shown(old[f])} → ${shown(updates[f])}`)
    }
    if (updates.type && updates.type !== old.type)
      changes.push(`type: ${old.type} → ${updates.type}`)
    const nonDocFields = Object.keys(updates).filter(
      (k) =>
        updates[k] !== undefined &&
        !docFields.includes(k) &&
        !['name', 'email', 'phone', 'type', 'identifier'].includes(k)
    )
    if (nonDocFields.length > 0) changes.push(...nonDocFields.map((k) => `${k} changed`))
    const summary =
      changes.length > 0
        ? changes.join(', ')
        : hasDocChange
          ? 'Documents updated'
          : `Updated ${entityName}`
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Entities',
      entityType: 'entity',
      entityId: id,
      entityName: entityName,
      details: summary
    }).catch(() => {})
  })
  safeHandle('db:deleteEntity', async (event, id: string) => {
    const user = await requirePermission(event, 'entities:delete')
    const [eDelRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT name FROM entities WHERE id = ?',
      [id]
    )
    const entityName = eDelRows[0]?.name || id
    db.notifyGroupsForEvent(
      'entity_change',
      `Entity deleted: ${entityName}`,
      undefined,
      'entity',
      id,
      user.id
    ).catch(() => {})
    const result = await db.deleteEntity(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Entities',
      entityType: 'entity',
      entityId: id,
      entityName: entityName,
      details: `Deleted entity ${entityName}`
    }).catch(() => {})
    return result
  })
  safeHandle(
    'db:mergeEntities',
    async (event, sourceId: string, targetId: string, keepName: string | undefined) => {
      await requirePermission(event, 'entities:edit')
      return db.mergeEntities(sourceId, targetId, keepName)
    }
  )
  safeHandle('maintenance:syncSettings', async (event) => {
    await requirePermission(event, 'admin:settings')
    return db.syncAssuredRoles()
  })

  // Entity Document Types
  safeHandle('entityDocTypes:getAll', (event) => {
    requireSession(event)
    return db.getEntityDocumentTypes()
  })
  safeHandle('entityDocTypes:add', async (event, dt: Omit<EntityDocumentType, 'id'>) => {
    await requirePermission(event, 'admin:settings')
    return db.addEntityDocumentType(dt)
  })
  safeHandle(
    'entityDocTypes:update',
    async (event, id: string, updates: Partial<EntityDocumentType>) => {
      await requirePermission(event, 'admin:settings')
      return db.updateEntityDocumentType(id, updates)
    }
  )
  safeHandle('entityDocTypes:delete', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteEntityDocumentType(id)
  })

  // Entity Documents
  safeHandle('entityDocs:getByEntity', (event, entityId: string | undefined) => {
    requireSession(event)
    return db.getEntityDocuments(entityId)
  })
  safeHandle('entityDocs:getAll', (event) => {
    requireSession(event)
    return db.getEntityDocuments()
  })
  safeHandle(
    'entityDocs:upsert',
    async (event, input: Parameters<typeof db.upsertEntityDocument>[0]) => {
      const user = await requirePermission(event, 'entities:edit')
      const named = await nameLinkedDocument(
        'entity',
        input.entityId,
        input.documentTypeId,
        input.filePath || ''
      )
      const saved = await db.upsertEntityDocument(
        { ...input, filePath: input.filePath ? named.filePath : input.filePath },
        user.username
      )
      return { ...saved, renameError: named.renameError }
    }
  )
  safeHandle(
    'entityDocs:updateExpiry',
    async (event, entityId: string, documentTypeId: string, expiryDate: string | null) => {
      await requirePermission(event, 'entities:edit')
      return db.updateEntityDocumentExpiry(entityId, documentTypeId, expiryDate)
    }
  )
  safeHandle('entityDocs:delete', async (event, entityId: string, documentTypeId: string) => {
    const user = await requirePermission(event, 'entities:edit')
    return db.deleteEntityDocument(entityId, documentTypeId, user.username)
  })

  safeHandle('db:getAssuredRoles', (event) => {
    requireSession(event)
    return db.getAssuredRoles()
  })
  safeHandle('db:addAssuredRole', async (event, role: Omit<AssuredRole, 'id'>) => {
    await requirePermission(event, 'admin:settings')
    return db.addAssuredRole(role)
  })
  safeHandle('db:updateAssuredRole', async (event, id: string, updates: Partial<AssuredRole>) => {
    await requirePermission(event, 'admin:settings')
    return db.updateAssuredRole(id, updates)
  })
  safeHandle('db:deleteAssuredRole', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteAssuredRole(id)
  })
  safeHandle('db:reorderAssuredRoles', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderAssuredRoles(orderedIds)
  })
  safeHandle('db:getVesselsByRole', (event, roleName: string) => {
    requireSession(event)
    return db.getVesselsByRole(roleName)
  })

  // Flag States
  safeHandle('db:getFlagStates', (event) => {
    requireSession(event)
    return db.getFlagStates()
  })
  safeHandle('db:addFlagState', async (event, flagState: Parameters<typeof db.addFlagState>[0]) => {
    await requirePermission(event, 'admin:settings')
    return db.addFlagState(flagState)
  })
  safeHandle(
    'db:updateFlagState',
    async (event, id: string, updates: Parameters<typeof db.updateFlagState>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateFlagState(id, updates)
    }
  )
  safeHandle('db:deleteFlagState', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteFlagState(id)
  })
  safeHandle('db:getVesselsByFlagState', (event, flagStateId: string) => {
    requireSession(event)
    return db.getVesselsByFlagState(flagStateId)
  })

  // Flag State Ports
  safeHandle('flagState:getPorts', (event, flagStateId: string) => {
    requireSession(event)
    return db.getFlagStatePorts(flagStateId)
  })
  safeHandle(
    'flagState:addPort',
    async (event, flagStateId: string, name: string, isDefault: boolean) => {
      await requirePermission(event, 'admin:settings')
      return db.addFlagStatePort(flagStateId, name, isDefault)
    }
  )
  safeHandle(
    'flagState:updatePort',
    async (event, id: string, name: string, isDefault: boolean) => {
      await requirePermission(event, 'admin:settings')
      return db.updateFlagStatePort(id, name, isDefault)
    }
  )
  safeHandle('flagState:deletePort', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteFlagStatePort(id)
  })

  // Policy Types
  safeHandle('db:getPolicyTypes', (event) => {
    requireSession(event)
    return db.getPolicyTypes()
  })
  safeHandle('db:addPolicyType', async (event, name: string, code: string | undefined) => {
    await requirePermission(event, 'admin:settings')
    return db.addPolicyType(name, code)
  })
  safeHandle(
    'db:updatePolicyType',
    async (event, id: string, updates: Parameters<typeof db.updatePolicyType>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updatePolicyType(id, updates)
    }
  )
  safeHandle('db:deletePolicyType', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deletePolicyType(id)
  })
  safeHandle('db:reorderPolicyTypes', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderPolicyTypes(orderedIds)
  })

  // Vessel Policies
  safeHandle('db:getVesselPolicies', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselPolicies(vesselId)
  })
  safeHandle('db:addVesselPolicy', async (event, vesselId: string, policyTypeId: string) => {
    await requirePermission(event, 'policies:manage')
    return db.addVesselPolicy(vesselId, policyTypeId)
  })
  safeHandle('db:deleteVesselPolicy', async (event, id: string) => {
    await requirePermission(event, 'policies:manage')
    return db.deleteVesselPolicy(id)
  })

  // Dynamic Address Book
  safeHandle('db:queryDAB', (event, criteria: DABQueryCriteria) => {
    requireSession(event)
    return db.queryDAB(criteria)
  })

  safeHandle('db:getVesselAssureds', (event, vesselId: string | undefined) => {
    requireSession(event)
    return db.getVesselAssureds(vesselId)
  })
  safeHandle('db:addVesselAssured', async (event, assured: Omit<VesselAssured, 'id'>) => {
    const user = await requirePermission(event, 'assureds:manage')
    const result = await db.addVesselAssured(assured)
    try {
      const [vRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM vessels WHERE id = ?',
        [assured.vesselId]
      )
      const vesselName = vRows[0]?.name || assured.vesselId
      const [entRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM entities WHERE id = ?',
        [assured.entityId]
      )
      const entityName = entRows[0]?.name || assured.entityId
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Assureds',
        entityType: 'vessel_assured',
        entityId: assured.vesselId,
        entityName: vesselName,
        details: `Added ${entityName} as ${assured.role || 'assured'} on ${vesselName}`
      }).catch(() => {})
      db.addVesselAuditEntry(
        assured.vesselId,
        'Assured Added',
        null,
        `${entityName} (${assured.role || 'assured'})`,
        user.username
      ).catch(() => {})
    } catch {
      /* do not block */
    }
    return result
  })
  safeHandle('db:deleteVesselAssured', async (event, id: string) => {
    const user = await requirePermission(event, 'assureds:manage')
    let vesselId = ''
    let vesselName = ''
    let entityName = ''
    let role = ''
    try {
      const [rows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT va.vessel_id, va.role, e.name AS entity_name, v.name AS vessel_name FROM vessel_assureds va LEFT JOIN entities e ON e.id = va.entity_id LEFT JOIN vessels v ON v.id = va.vessel_id WHERE va.id = ?',
        [id]
      )
      const row = rows[0]
      vesselId = row?.vessel_id || ''
      vesselName = row?.vessel_name || ''
      entityName = row?.entity_name || ''
      role = row?.role || ''
    } catch {
      /* do not block */
    }
    const result = await db.deleteVesselAssured(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Assureds',
      entityType: 'vessel_assured',
      entityName: vesselName,
      details: `Removed ${entityName}${role ? ' (' + role + ')' : ''} from ${vesselName}`
    }).catch(() => {})
    if (vesselId)
      db.addVesselAuditEntry(
        vesselId,
        'Assured Removed',
        `${entityName} (${role || 'assured'})`,
        null,
        user.username
      ).catch(() => {})
    return result
  })
  safeHandle('db:getVesselAssuredHistory', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselAssuredHistory(vesselId)
  })
  safeHandle(
    'db:removeVesselAssuredWithHistory',
    async (event, id: string, opts: RemoveAssuredOptions) => {
      const user = await requirePermission(event, 'assureds:manage')
      const r = await db.removeVesselAssuredWithHistory(id, opts, user.username)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Assureds',
        entityType: 'vessel_assured',
        entityId: r.vesselId,
        entityName: r.vesselName,
        details:
          `Ended ${r.entityName} (${r.role}) on ${r.vesselName} at ${opts.endDate}` +
          (r.replacementName ? `, replaced by ${r.replacementName}` : '')
      }).catch(() => {})
      db.addVesselAuditEntry(
        r.vesselId,
        'Assured Removed',
        `${r.entityName} (${r.role}), ended ${opts.endDate}`,
        null,
        user.username
      ).catch(() => {})
      if (r.replacementName)
        db.addVesselAuditEntry(
          r.vesselId,
          'Assured Added',
          null,
          `${r.replacementName} (${r.role}), from ${opts.endDate}`,
          user.username
        ).catch(() => {})
    }
  )
  safeHandle(
    'db:addVesselAssuredToPolicies',
    async (
      event,
      policyIds: string[],
      a: { entityId: string; role: string; fromDate?: string | null }
    ) => {
      await requirePermission(event, 'assureds:manage')
      return db.addVesselAssuredToPolicies(policyIds, a)
    }
  )
  safeHandle(
    'db:setVesselPolicyAssureds',
    async (event, policyId: string, rows: VesselPolicyAssured[]) => {
      const user = await requirePermission(event, 'policies:manage')
      const r = await db.setVesselPolicyAssureds(policyId, rows)
      if (r && r.before !== r.after)
        db.addVesselAuditEntry(
          r.vesselId,
          `Policy ${r.policyNumber} Assured`,
          r.before || null,
          r.after || null,
          user.username
        ).catch(() => {})
    }
  )
  safeHandle('db:updateVesselAssuredRole', async (event, id: string, role: string) => {
    const user = await requirePermission(event, 'assureds:manage')
    try {
      const [rows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT va.vessel_id, va.role, e.name AS entity_name FROM vessel_assureds va LEFT JOIN entities e ON e.id = va.entity_id WHERE va.id = ?',
        [id]
      )
      const row = rows[0]
      if (row && row.role !== role) {
        db.addVesselAuditEntry(
          row.vessel_id,
          'Assured Role',
          `${row.entity_name} (${row.role || 'none'})`,
          `${row.entity_name} (${role || 'none'})`,
          user.username
        ).catch(() => {})
      }
    } catch {
      /* do not block */
    }
    return db.updateVesselAssuredRole(id, role)
  })

  safeHandle('db:getEntityUBOs', (event, assuredEntityId: string | undefined) => {
    requireSession(event)
    return db.getEntityUBOs(assuredEntityId)
  })
  safeHandle('db:addEntityUBO', async (event, ubo: EntityUBO) => {
    await requirePermission(event, 'entities:edit')
    return db.addEntityUBO(ubo)
  })
  safeHandle('db:deleteEntityUBO', async (event, ubo: EntityUBO) => {
    await requirePermission(event, 'entities:edit')
    return db.deleteEntityUBO(ubo)
  })

  // Entity Addresses
  safeHandle('entityAddress:getByEntity', (event, entityId: string | undefined) => {
    requireSession(event)
    return db.getEntityAddresses(entityId)
  })
  safeHandle('entityAddress:getAll', (event) => {
    requireSession(event)
    return db.getEntityAddresses()
  })
  safeHandle('entityAddress:add', async (event, addr: Omit<EntityAddress, 'id'>) => {
    await requirePermission(event, 'entities:addresses')
    return db.addEntityAddress(addr)
  })
  safeHandle(
    'entityAddress:update',
    async (event, id: string, updates: Partial<Omit<EntityAddress, 'id' | 'entityId'>>) => {
      await requirePermission(event, 'entities:addresses')
      return db.updateEntityAddress(id, updates)
    }
  )
  safeHandle('entityAddress:delete', async (event, id: string) => {
    await requirePermission(event, 'entities:addresses')
    return db.deleteEntityAddress(id)
  })
  safeHandle('vesselAssured:updateAddress', async (event, id: string, addressId: string | null) => {
    await requirePermission(event, 'assureds:manage')
    return db.updateVesselAssuredAddress(id, addressId)
  })

  // RBAC: User Groups & Permissions
  safeHandle('rbac:getGroups', (event) => {
    requireSession(event)
    return db.getUserGroups()
  })
  safeHandle('rbac:addGroup', async (event, name: string, description: string | undefined) => {
    const user = await requirePermission(event, 'admin:groups')
    const result = await db.addUserGroup(name, description)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE_GROUP',
      module: 'RBAC',
      entityType: 'user_group',
      entityName: name,
      details: `Created permission group ${name}`
    }).catch(() => {})
    return result
  })
  safeHandle(
    'rbac:updateGroup',
    async (event, id: string, name: string, description: string | undefined) => {
      await requirePermission(event, 'admin:groups')
      return db.updateUserGroup(id, name, description)
    }
  )
  safeHandle('rbac:deleteGroup', async (event, id: string) => {
    const user = await requirePermission(event, 'admin:groups')
    const [grpRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT name FROM user_groups WHERE id = ?',
      [id]
    )
    const groupName = grpRows[0]?.name || id
    const result = await db.deleteUserGroup(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE_GROUP',
      module: 'RBAC',
      entityType: 'user_group',
      entityId: id,
      entityName: groupName,
      details: `Deleted permission group ${groupName}`
    }).catch(() => {})
    return result
  })
  safeHandle('rbac:getGroupPermissions', (event, groupId: string) => {
    requireSession(event)
    return db.getGroupPermissions(groupId)
  })
  safeHandle('rbac:setGroupPermissions', async (event, groupId: string, keys: string[]) => {
    await requirePermission(event, 'admin:groups')
    invalidatePermissionCache()
    return db.setGroupPermissions(groupId, keys)
  })
  safeHandle('rbac:getUserGroupIds', (event, userId: string) => {
    requireSession(event)
    return db.getUserGroupIds(userId)
  })
  safeHandle('rbac:setUserGroups', async (event, userId: string, groupIds: string[]) => {
    await requirePermission(event, 'admin:users', 'admin:groups')
    invalidatePermissionCache(userId)
    return db.setUserGroups(userId, groupIds)
  })
  safeHandle('rbac:getUserPermissionOverrides', (event, userId: string) => {
    requireSession(event)
    return db.getUserPermissionOverrides(userId)
  })
  safeHandle(
    'rbac:setUserPermissionOverrides',
    async (
      event,
      userId: string,
      overrides: Parameters<typeof db.setUserPermissionOverrides>[1]
    ) => {
      await requirePermission(event, 'admin:users', 'admin:groups')
      invalidatePermissionCache(userId)
      return db.setUserPermissionOverrides(userId, overrides)
    }
  )
  safeHandle('rbac:resolveUserPermissions', async (event, userId: string) => {
    requireSession(event)
    return db.resolveUserPermissions(userId)
  })
  safeHandle('rbac:getMyPermissions', async (event) => {
    const user = requireSession(event)
    return db.resolveUserPermissions(user.id)
  })

  // Surveyors
  safeHandle('db:getSurveyors', (event) => {
    requireSession(event)
    return db.getSurveyors()
  })
  safeHandle('db:getSurveyorsPaginated', (event, params: SurveyorQueryParams) => {
    requireSession(event)
    return db.getSurveyorsPaginated(params)
  })
  safeHandle(
    'db:addSurveyor',
    async (event, surveyor: Omit<Surveyor, 'id'> & { name?: string }) => {
      const user = await requirePermission(event, 'surveys:manage')
      const result = await db.addSurveyor(surveyor)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Surveyors',
        entityType: 'surveyor',
        entityName: surveyor.companyName || surveyor.name,
        details: `Created surveyor ${surveyor.companyName || surveyor.name || ''}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle(
    'db:updateSurveyor',
    async (event, id: string, updates: Partial<Surveyor> & { name?: string }) => {
      const user = await requirePermission(event, 'surveys:manage')
      const result = await db.updateSurveyor(id, updates)
      const surveyorName = updates.companyName || updates.name || id
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Surveyors',
        entityType: 'surveyor',
        entityId: id,
        entityName: surveyorName,
        details: `Updated surveyor ${surveyorName}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle('db:deleteSurveyor', async (event, id: string) => {
    const user = await requirePermission(event, 'surveys:manage')
    const [survRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT company_name FROM surveyors WHERE id = ?',
      [id]
    )
    const surveyorName = survRows[0]?.company_name || id
    const result = await db.deleteSurveyor(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Surveyors',
      entityType: 'surveyor',
      entityId: id,
      entityName: surveyorName,
      details: `Deleted surveyor ${surveyorName}`
    }).catch(() => {})
    return result
  })

  // Condition Surveys
  safeHandle('db:getConditionSurveys', (event, vesselId: string | undefined) => {
    requireSession(event)
    return db.getConditionSurveys(vesselId)
  })
  // --- API requests (main/api): what Claude sent, saved only when a user approves it ---
  // The shared folder as the survey files of the API need it (api/files.ts)
  const apiDisk: FileDisk = {
    local: (stored) => normalize(resolveFilePath(stored)),
    stored: (local) => canonicalizeFilePath(local),
    policyFolders: (vesselFolder, policyNumber) => {
      const found: string[] = []
      const root = normalize(resolveFilePath(vesselFolder))
      try {
        for (const e of readdirSync(root, { withFileTypes: true }))
          if (e.isDirectory() && /^(19|20)\d\d(-\d+)?$/.test(e.name))
            if (
              holdsPolicyNumber(join(root, e.name), policyNumber) ||
              holdsPolicyNumber(join(root, e.name, 'PDF'), policyNumber)
            )
              found.push(join(vesselFolder, e.name))
      } catch {
        /* offline or gone: the approver chooses */
      }
      return found
    }
  }
  const checkStored = async (
    request: ApiRequestRow
  ): Promise<{ check: CheckResult; checkHash: string }> => {
    const check = await checkRequest(
      db,
      request.kind,
      JSON.parse(request.payload),
      request.id,
      apiDisk
    )
    const shown = [
      check.errors,
      check.fields,
      check.additions,
      check.changes,
      check.warnings,
      check.fromSettings
    ]
    return {
      check,
      checkHash: createHash('sha1')
        .update(JSON.stringify([...shown, check.waitsForVessel, check.waitsForSurvey]))
        .digest('hex')
    }
  }
  // How many wait for approval, for the Home page (the list itself checks each one again)
  safeHandle('apiRequests:waiting', async (event) => {
    await requirePermission(event, 'api:review')
    return db.countWaitingApiRequests()
  })
  safeHandle('apiRequests:list', async (event) => {
    await requirePermission(event, 'api:review')
    const items: ApiRequestItem[] = []
    for (const request of await db.listApiRequests()) {
      if (request.status !== 'pending') {
        items.push(request)
        continue
      }
      const { check, checkHash } = await checkStored(request)
      const { errors, fields, additions, changes, warnings, fromSettings } = check
      const { waitsForVessel, waitsForSurvey, needsFolder } = check
      const waits = { waitsForVessel, waitsForSurvey, needsFolder }
      const newName =
        check.resolved?.kind === 'vesselEdit' ? check.resolved.newName || undefined : undefined
      items.push({
        ...request,
        check: { errors, fields, additions, changes, warnings, fromSettings, ...waits, newName },
        checkHash
      })
    }
    return items
  })
  safeHandle(
    'apiRequests:approve',
    async (
      event,
      id: string,
      checkHash: string,
      sanctions: Partial<Vessel> | undefined,
      folder?: string,
      nameChange?: VesselNameChange
    ) => {
      const user = await requirePermission(event, 'api:review')
      const request = await db.getApiRequest(id)
      if (!request || request.status !== 'pending') throw new Error('Already decided')
      // Approving creates it in the approver's name
      if (request.kind === 'quotation') await requirePermission(event, 'quotations:create')
      const fresh = await checkStored(request)
      if (fresh.checkHash !== checkHash)
        throw new Error('The data has changed since you opened this: look at it again')
      if (!fresh.check.resolved)
        throw new Error(fresh.check.errors[0]?.message || 'Approve the vessel first')
      // Claimed first: a second click or another PC cannot save it twice
      if (!(await db.setApiRequestStatus(id, ['pending'], 'applying', user.username)))
        throw new Error('Already decided')
      let done: Awaited<ReturnType<typeof applyRequest>>
      try {
        // Claimed, then looked at: taken back before this point = nothing is saved
        if (await db.isApiRequestWithdrawn(id)) throw new Error('It was withdrawn')
        done = await applyRequest(
          db,
          request,
          fresh.check,
          user.username,
          sanctions,
          { disk: apiDisk, folder: folder ? canonicalizeFilePath(String(folder)) : undefined },
          nameChange && {
            kind: nameChange.kind === 'typo' ? 'typo' : 'rename',
            date: /^\d{4}-\d{2}-\d{2}$/.test(nameChange.date || '') ? nameChange.date : undefined
          },
          user.id
        )
      } catch (err) {
        await db.setApiRequestStatus(
          id,
          ['applying'],
          'pending',
          user.username,
          `Approval failed: ${errorMessage(err) || 'unknown error'}`
        )
        throw err
      }
      await db.setApiRequestStatus(id, ['applying'], 'approved', user.username)
      db.logActivity({
        userId: user.id,
        username: API_ACTOR,
        action: done.action,
        module: done.module,
        entityType: done.entityType,
        entityId: done.quotation?.id,
        entityName: done.name,
        details: `${request.summary} (sent by ${API_ACTOR}, approved by ${user.username})`
      }).catch(() => {})
      return { quotation: done.quotation, reference: done.quotation && done.name }
    }
  )
  safeHandle('apiRequests:reject', async (event, id: string, note: string) => {
    const user = await requirePermission(event, 'api:review')
    const request = await db.getApiRequest(id)
    if (request?.status === 'withdrawn') throw new Error('It was withdrawn')
    // 'applying' too: an approval cut off half way (app closed) can only be closed by hand
    if (
      !(await db.setApiRequestStatus(
        id,
        ['pending', 'applying'],
        'rejected',
        user.username,
        String(note || '').slice(0, 1000) || null
      ))
    )
      throw new Error('Already decided')
    // A rejected file leaves the holding folder (only one the API itself wrote there)
    if (request?.kind === 'file') {
      try {
        const held = await heldFile(JSON.parse(request.payload) as FilePayload, apiDisk)
        if (held) unlinkSync(held)
      } catch (err) {
        console.error('Held API file not removed:', (err as NodeJS.ErrnoException).code)
      }
    }
    return true
  })
  safeHandle('apiRequests:openFile', async (event, id: string) => {
    await requirePermission(event, 'api:review')
    const request = await db.getApiRequest(id)
    if (request?.kind !== 'file') throw new Error('No file to open')
    const payload = JSON.parse(request.payload) as FilePayload
    const held = await heldFile(payload, apiDisk)
    if (!held) throw new Error('The file sent is gone or was changed')
    // A copy is opened: Word or a PDF viewer keeps the file locked, or saves over it, and the
    // held one must still be movable and unchanged when approving
    const dir = join(app.getPath('temp'), 'vc-api-open', basename(held, extname(held)))
    mkdirSync(dir, { recursive: true })
    const copy = join(dir, `Claude file${extname(held)}`)
    // Already open from before: the copy there is the same file
    await copyFile(held, copy).catch((e) => {
      if (!existsSync(copy)) throw e
    })
    const err = await shell.openPath(copy)
    if (err) throw new Error(err)
    return true
  })
  safeHandle('apiRequests:chooseFolder', async (event) => {
    await requirePermission(event, 'api:review')
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    if (!isSharedPath(result.filePaths[0])) throw new Error('Choose a folder on the shared folder')
    return result.filePaths[0]
  })
  safeHandle(
    'db:importSurveyExcel',
    async (event, file: SurveyImportFile, excelPath: string | null, dryRun: boolean) => {
      const user = await requirePermission(event, 'surveys:manage')
      const folder = excelPath ? dirname(excelPath) : null
      const result = await db.importSurveyExcel(file, folder, { dryRun, user: user.username })
      if (!dryRun)
        for (const s of result.surveys.filter((x) => x.action !== 'skipped'))
          db.logActivity({
            userId: user.id,
            username: user.username,
            action: s.action === 'created' ? 'CREATE' : 'UPDATE',
            module: 'Surveys',
            entityType: 'condition_survey',
            entityId: s.code,
            entityName: `${s.vesselName} ${s.code}`,
            details: `Imported from Excel: ${s.defectsAdded} defect(s) added, ${s.defectsUpdated} updated`
          }).catch(() => {})
      return result
    }
  )
  safeHandle(
    'db:addConditionSurvey',
    async (event, survey: Omit<ConditionSurvey, 'id'> & { id?: string }) => {
      const user = await requirePermission(event, 'surveys:manage')
      const result = await db.addConditionSurvey(survey)
      const [vSurvRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM vessels WHERE id = ?',
        [survey.vesselId]
      )
      const vSurvName = vSurvRows[0]?.name || survey.vesselId
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Surveys',
        entityType: 'survey',
        entityId: result?.id || survey.id,
        entityName: vSurvName,
        details: `Created condition survey for vessel ${vSurvName}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle(
    'db:updateConditionSurvey',
    async (event, id: string, updates: Partial<ConditionSurvey>) => {
      await requirePermission(event, 'surveys:manage')
      return db.updateConditionSurvey(id, updates)
    }
  )
  safeHandle('db:deleteConditionSurvey', async (event, id: string) => {
    const user = await requirePermission(event, 'surveys:manage')
    const [survDelRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT cs.id, v.name AS vesselName FROM condition_surveys cs LEFT JOIN vessels v ON cs.vessel_id = v.id WHERE cs.id = ?',
      [id]
    )
    const survVesselName = survDelRows[0]?.vesselName || id
    const result = await db.deleteConditionSurvey(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Surveys',
      entityType: 'survey',
      entityId: id,
      entityName: survVesselName,
      details: `Deleted condition survey for vessel ${survVesselName}`
    }).catch(() => {})
    return result
  })

  // Condition Survey Types
  safeHandle('db:getConditionSurveyTypes', async (event) => {
    requireSession(event)
    return db.getConditionSurveyTypes()
  })

  safeHandle('db:addConditionSurveyType', async (event, name: string) => {
    await requirePermission(event, 'admin:settings')
    return db.addConditionSurveyType(name)
  })

  safeHandle('db:renameConditionSurveyType', async (event, id: string, name: string) => {
    await requirePermission(event, 'admin:settings')
    return db.renameConditionSurveyType(id, String(name || ''))
  })
  safeHandle('db:reorderConditionSurveyTypes', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderConditionSurveyTypes(Array.isArray(ids) ? ids : [])
  })
  safeHandle('db:deleteConditionSurveyType', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteConditionSurveyType(id)
  })
  safeHandle('db:getSurveyDefects', (event, surveyId: string | undefined) => {
    requireSession(event)
    return db.getSurveyDefects(surveyId)
  })
  safeHandle('db:addSurveyDefect', async (event, defect: Omit<SurveyDefect, 'id'>) => {
    const user = await requirePermission(event, 'surveys:defects')
    const result = await db.addSurveyDefect(defect)
    const [svRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT v.name FROM condition_surveys cs JOIN vessels v ON v.id = cs.vessel_id WHERE cs.id = ?',
      [defect.surveyId]
    )
    const vesselName = svRows[0]?.name || defect.surveyId
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE_DEFECT',
      module: 'Surveys',
      entityType: 'defect',
      entityName: vesselName,
      details: `Added defect to survey on vessel ${vesselName}`
    }).catch(() => {})
    return result
  })
  safeHandle('db:updateSurveyDefect', async (event, id: string, updates: Partial<SurveyDefect>) => {
    await requirePermission(event, 'surveys:defects')
    return db.updateSurveyDefect(id, updates)
  })
  safeHandle('db:deleteSurveyDefect', async (event, id: string) => {
    await requirePermission(event, 'surveys:defects')
    return db.deleteSurveyDefect(id)
  })
  safeHandle(
    'db:closeDefect',
    async (event, id: string, _closedBy: unknown, closureNotes: string | undefined) => {
      const user = await requirePermission(event, 'surveys:defects')
      // "Closed by" is the signed-in user, not a value supplied by the renderer
      const result = await db.closeDefect(id, user.username, closureNotes)
      const [dfRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT v.name FROM survey_defects sd JOIN condition_surveys cs ON cs.id = sd.survey_id JOIN vessels v ON v.id = cs.vessel_id WHERE sd.id = ?',
        [id]
      )
      const vesselName = dfRows[0]?.name || id
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CLOSE_DEFECT',
        module: 'Surveys',
        entityType: 'defect',
        entityId: id,
        entityName: vesselName,
        details: `Closed defect on vessel ${vesselName}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle('db:reopenDefect', async (event, id: string, reopenReason?: string) => {
    await requirePermission(event, 'surveys:defects')
    return db.reopenDefect(id, reopenReason)
  })
  safeHandle('db:getSurveyAttachments', (event, surveyId: string | undefined) => {
    requireSession(event)
    return db.getSurveyAttachments(surveyId)
  })
  safeHandle('db:addSurveyAttachment', async (event, attachment: Omit<SurveyAttachment, 'id'>) => {
    await requirePermission(event, 'surveys:manage')
    return db.addSurveyAttachment(attachment)
  })
  safeHandle('db:deleteSurveyAttachment', async (event, id: string) => {
    await requirePermission(event, 'surveys:manage')
    return db.deleteSurveyAttachment(id)
  })

  // Defect attachments
  safeHandle('defect:getAttachments', (event, defectId: string) => {
    requireSession(event)
    return db.getDefectAttachments(defectId)
  })
  safeHandle(
    'defect:addAttachment',
    async (event, data: Parameters<typeof db.addDefectAttachment>[0]) => {
      await requirePermission(event, 'surveys:defects')
      return db.addDefectAttachment(data)
    }
  )
  safeHandle('defect:deleteAttachment', async (event, id: string) => {
    await requirePermission(event, 'surveys:defects')
    return db.deleteDefectAttachment(id)
  })
  safeHandle('db:getOpenDefectsByVessel', (event) => {
    requireSession(event)
    return db.getOpenDefectsByVessel()
  })
  safeHandle('db:getSurveyHistory', (event, vesselId: string) => {
    requireSession(event)
    return db.getSurveyHistory(vesselId)
  })
  safeHandle('db:closeSurvey', async (event, surveyId: string) => {
    const user = await requirePermission(event, 'surveys:manage')
    // Same "closed by" value as a single defect close (the username), from the session
    return db.closeSurvey(surveyId, user.username)
  })
  safeHandle(
    'db:updateConditionSurveyEndorsement',
    async (event, surveyId: string, issued: boolean) => {
      await requirePermission(event, 'surveys:manage')
      return db.updateConditionSurveyEndorsement(surveyId, issued)
    }
  )

  safeHandle('compliance:getDataValidation', (event) => {
    requireSession(event)
    return db.getDataValidationResults()
  })
  safeHandle('compliance:dismissDataQuality', async (event, ruleId: string, itemId: string) => {
    const user = await requirePermission(event, 'vessels:edit')
    return db.dismissDataQualityItem(String(ruleId), String(itemId), user.username)
  })
  safeHandle('compliance:restoreDataQuality', async (event, ruleId: string) => {
    await requirePermission(event, 'vessels:edit')
    return db.restoreDataQualityItems(String(ruleId))
  })

  // Custom Validation Rules
  safeHandle('validationRules:getAll', (event) => {
    requireSession(event)
    return db.getCustomValidationRules()
  })
  safeHandle(
    'validationRules:add',
    async (event, rule: Parameters<typeof db.addCustomValidationRule>[0]) => {
      await requirePermission(event, 'admin:settings')
      return db.addCustomValidationRule(rule)
    }
  )
  safeHandle(
    'validationRules:update',
    async (event, id: string, updates: Parameters<typeof db.updateCustomValidationRule>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateCustomValidationRule(id, updates)
    }
  )
  safeHandle('validationRules:delete', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteCustomValidationRule(id)
  })
  safeHandle('validationRules:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderCustomValidationRules(ids)
  })
  safeHandle('validationRules:run', (event) => {
    requireSession(event)
    return db.runCustomValidationRules()
  })

  // Survey Warranties
  safeHandle('survey_warranty:getByVessel', (event, vesselId: string) => {
    requireSession(event)
    return db.getSurveyWarrantiesByVessel(vesselId)
  })
  safeHandle('survey_warranty:getAll', (event) => {
    requireSession(event)
    return db.getAllSurveyWarranties()
  })
  safeHandle('survey_warranty:getDueToday', (event) => {
    requireSession(event)
    return db.getSurveyWarrantiesDueToday()
  })
  safeHandle('survey_warranty:getEndorsementsDue', (event) => {
    requireSession(event)
    return db.getEndorsementsDue()
  })
  safeHandle('survey_warranty:getUnsentEndorsements', (event) => {
    requireSession(event)
    return db.getUnsentEndorsements()
  })
  safeHandle(
    'survey_warranty:create',
    async (event, data: Parameters<typeof db.createSurveyWarranty>[0]) => {
      await requirePermission(event, 'surveys:manage')
      return db.createSurveyWarranty(data)
    }
  )
  safeHandle(
    'survey_warranty:update',
    async (event, id: string, data: Parameters<typeof db.updateSurveyWarranty>[1]) => {
      await requirePermission(event, 'surveys:manage')
      return db.updateSurveyWarranty(id, data)
    }
  )
  safeHandle('survey_warranty:delete', async (event, id: string) => {
    await requirePermission(event, 'surveys:manage')
    return db.deleteSurveyWarranty(id)
  })
  safeHandle(
    'survey_warranty:logReminder',
    async (event, data: Parameters<typeof db.logWarrantyReminder>[0]) => {
      await requirePermission(event, 'surveys:manage')
      return db.logWarrantyReminder(data)
    }
  )
  safeHandle('survey_warranty:getReminders', (event, warrantyId: string) => {
    requireSession(event)
    return db.getWarrantyReminders(warrantyId)
  })
  safeHandle('survey_warranty:waive', async (event, id: string, reason: string) => {
    await requirePermission(event, 'surveys:manage')
    return db.waiverSurveyWarranty(id, reason)
  })
  safeHandle(
    'survey_warranty:completeWithSurvey',
    async (event, warrantyId: string, completionNotes: string | null, userId: string) => {
      await requirePermission(event, 'surveys:manage')
      return db.completeWarrantyAndSurvey(warrantyId, completionNotes, userId)
    }
  )

  // File Path Remap
  safeHandle('vessel:getFilePaths', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselFilePaths(vesselId)
  })

  safeHandle(
    'vessel:remapFilePaths',
    async (event, remaps: Parameters<typeof db.remapVesselFilePaths>[0]) => {
      await requirePermission(event, 'vessels:edit')
      if (!Array.isArray(remaps)) throw new Error('Invalid remaps payload')
      return db.remapVesselFilePaths(remaps)
    }
  )

  safeHandle('entity:getFilePaths', (event, entityId: string) => {
    requireSession(event)
    return db.getEntityFilePaths(entityId)
  })

  safeHandle(
    'entity:remapFilePaths',
    async (event, remaps: Parameters<typeof db.remapEntityFilePaths>[0]) => {
      await requirePermission(event, 'entities:edit')
      if (!Array.isArray(remaps)) throw new Error('Invalid remaps payload')
      return db.remapEntityFilePaths(remaps)
    }
  )

  safeHandle('dialog:openFolder', async (event, defaultPath?: string) => {
    requireSession(event)
    const start =
      typeof defaultPath === 'string' && defaultPath && existsSync(resolveFilePath(defaultPath))
        ? resolveFilePath(defaultPath)
        : undefined
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      ...(start ? { defaultPath: start } : {})
    })
    return result.canceled ? null : result.filePaths[0]
  })

  safeHandle('dialog:locateFile', async (event) => {
    requireSession(event)
    const result = await dialog.showOpenDialog({ properties: ['openFile'] })
    return result.canceled ? null : result.filePaths[0]
  })

  // File path resolution IPC
  safeHandle('filePath:canonicalize', (event, filePath: string) => {
    requireSession(event)
    if (!filePath) return filePath
    if (isRemoteUser && filePathLocal && filePathNetwork && !isSharedPath(filePath)) {
      throw new Error(`Files must be located in the shared folder (${filePathNetwork})`)
    }
    return canonicalizeFilePath(filePath)
  })

  safeHandle('filePath:resolve', (event, filePath: string) => {
    requireSession(event)
    return resolveFilePath(filePath)
  })

  safeHandle('filePath:getSettings', (event) => {
    requireSession(event)
    return { localPath: filePathLocal, networkPath: filePathNetwork, isRemoteUser }
  })

  safeHandle(
    'filePath:setSettings',
    async (event, settings: { localPath: string; networkPath: string }) => {
      await requirePermission(event, 'admin:settings')
      filePathLocal = (settings.localPath || '').replace(/[\\/]+$/, '')
      filePathNetwork = (settings.networkPath || '').replace(/[\\/]+$/, '')
      await db.setSetting(
        'filePathSettings',
        JSON.stringify({ localPath: filePathLocal, networkPath: filePathNetwork })
      )
      initFilePathSettings()
      return { success: true }
    }
  )

  // ── Hot-Update (GitHub-based) ─────────────────────────────────────────────────
  safeHandle('hotUpdate:getInfo', async (event) => {
    requireSession(event)
    return hotUpdateService.getInfo()
  })

  safeHandle('hotUpdate:check', async (event) => {
    requireSession(event)
    return hotUpdateService.checkAndStage()
  })

  safeHandle('hotUpdate:clearCache', async (event) => {
    await requirePermission(event, 'admin:settings')
    hotUpdateService.clearCache()
    return { success: true }
  })

  safeHandle('hotUpdate:restart', (event) => {
    requireSession(event)
    app.relaunch()
    app.exit(0)
  })

  // Prints a page built by the renderer (a calculator's result, ...) through the Windows print
  // dialog: the page loads in a hidden window, so the app window itself is never printed.
  // Scripts are off in that window; the page is plain HTML and CSS
  safeHandle('print:html', async (event, html: string, title?: string) => {
    requireSession(event)
    if (typeof html !== 'string' || !html) return { printed: false }
    const win = new BrowserWindow({
      show: false,
      parent: BrowserWindow.fromWebContents(event.sender) ?? undefined,
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true }
    })
    try {
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
      if (title) win.setTitle(String(title))
      const printed = await new Promise<boolean>((res) =>
        win.webContents.print({ silent: false, printBackground: true }, (ok) => res(ok))
      )
      return { printed }
    } finally {
      win.destroy()
    }
  })

  safeHandle('shell:showItemInFolder', (event, filePath: string) => {
    requireSession(event)
    if (typeof filePath !== 'string' || !filePath) return
    const target = normalize(resolveFilePath(filePath))
    if (existsSync(target)) {
      shell.showItemInFolder(target)
      return
    }
    // The file was moved or deleted: open the nearest folder of its path that still exists
    let dir = dirname(target)
    while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir)
    if (existsSync(dir)) shell.openPath(dir)
  })

  // War Breach Records
  safeHandle(
    'warBreach:save',
    async (event, record: Parameters<typeof db.saveWarBreachRecord>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.saveWarBreachRecord(record)
    }
  )
  safeHandle('warBreach:getAll', (event) => {
    requireSession(event)
    return db.getWarBreachRecords()
  })
  safeHandle('warBreach:delete', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteWarBreachRecord(id)
  })

  // ── Sanctions Report Checks (ad-hoc named screening reports) ──
  safeHandle(
    'sanctionsReport:save',
    async (event, data: Parameters<typeof db.createSanctionsReportCheck>[0]) => {
      requireSession(event)
      return db.createSanctionsReportCheck(data)
    }
  )
  safeHandle('sanctionsReport:list', (event) => {
    requireSession(event)
    return db.getSanctionsReportChecks()
  })

  // ── Receipts ──
  safeHandle('receipt:list', async (event) => {
    await requirePermission(event, 'policies:view')
    return db.getReceipts()
  })
  safeHandle('receipt:summaries', async (event, keys: string[]) => {
    await requirePermission(event, 'policies:view')
    return db.getReceiptSummaries(Array.isArray(keys) ? keys : [])
  })
  safeHandle('receipt:listByVessel', async (event, vesselId: string) => {
    await requirePermission(event, 'policies:view')
    return db.getReceiptsByVessel(vesselId)
  })
  safeHandle('receipt:get', async (event, id: string) => {
    await requirePermission(event, 'policies:view')
    return db.getReceipt(id)
  })
  safeHandle('receipt:nextNumber', async (event, year?: number) => {
    await requirePermission(event, 'policies:view')
    return db.getNextReceiptNumber(year)
  })
  safeHandle('receipt:create', async (event, data: Parameters<typeof db.createReceipt>[0]) => {
    const user = await requirePermission(event, 'policies:view', 'policies:manage')
    return db.createReceipt(data, user.id)
  })
  safeHandle(
    'receipt:update',
    async (event, id: string, data: Parameters<typeof db.updateReceipt>[1]) => {
      await requirePermission(event, 'policies:view', 'policies:manage')
      return db.updateReceipt(id, data)
    }
  )
  safeHandle('receipt:delete', async (event, id: string) => {
    await requirePermission(event, 'policies:manage')
    await db.deleteReceipt(id)
    return { success: true }
  })
  safeHandle('receipt:getSettings', (event) => {
    requireSession(event)
    return db.getReceiptSettings()
  })
  safeHandle(
    'receipt:setSettings',
    async (event, settings: Parameters<typeof db.setReceiptSettings>[0]) => {
      const user = await requirePermission(event, 'policies:manage', 'admin:settings')
      await db.setReceiptSettings(settings, user.id)
      return { success: true }
    }
  )

  // ── Analytics Presets ──
  safeHandle('analytics:getPresets', (event) => {
    const user = requireSession(event)
    return db.getAnalyticsPresets(user.id)
  })
  safeHandle('analytics:addPreset', async (event, name: string, filters: AnalyticsFilters) => {
    const user = await requirePermission(event, 'analytics:presets')
    return db.addAnalyticsPreset({ userId: user.id, name, filters })
  })
  safeHandle(
    'analytics:updatePreset',
    async (event, id: string, name: string, filters: AnalyticsFilters) => {
      await requirePermission(event, 'analytics:presets')
      return db.updateAnalyticsPreset(id, name, filters)
    }
  )
  safeHandle('analytics:deletePreset', async (event, id: string) => {
    await requirePermission(event, 'analytics:presets')
    return db.deleteAnalyticsPreset(id)
  })
  safeHandle('analytics:getData', async (event, filters: AnalyticsFilters) => {
    await requirePermission(event, 'analytics:view')
    return db.getAnalyticsData(filters)
  })

  // File System IPC Handlers (session required, path validation)
  // Async: a sync existsSync on a slow/unreachable network share blocks the whole main process
  const fileExistsAsync = async (filePath: unknown): Promise<boolean> => {
    if (typeof filePath !== 'string' || !filePath) return false
    try {
      await fsAccess(normalize(resolveFilePath(filePath)))
      return true
    } catch {
      return false
    }
  }
  // Remap dialog: where files with these names are now. Searched in a folder and its subfolders
  // (5 levels, 20,000 entries at most), nearest first; paths come back in the stored form
  safeHandle('fs:findFilesByName', async (event, folder: string, names: string[]) => {
    requireSession(event)
    const found: Record<string, string> = {}
    if (typeof folder !== 'string' || !folder.trim() || !Array.isArray(names)) return found
    const wanted = new Set(
      names.filter((n) => typeof n === 'string' && n).map((n) => n.toLowerCase())
    )
    const queue: [string, number][] = [[normalize(resolveFilePath(folder.trim())), 0]]
    let seen = 0
    while (queue.length && seen < 20000 && Object.keys(found).length < wanted.size) {
      const [dir, depth] = queue.shift()!
      let items: import('fs').Dirent[]
      try {
        items = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const it of items) {
        seen++
        const p = join(dir, it.name)
        if (it.isDirectory()) {
          if (depth < 5) queue.push([p, depth + 1])
        } else {
          const k = it.name.toLowerCase()
          if (wanted.has(k) && !found[k]) found[k] = canonicalizeFilePath(p)
        }
      }
    }
    return found
  })
  safeHandle('fs:exists', async (event, filePath: string) => {
    requireSession(event)
    return fileExistsAsync(filePath)
  })
  // Many paths in one round-trip, checked in parallel (document lists)
  // For the "file missing" badges: only a file the share says is gone counts as missing. A share
  // that is down or slow (timeout, unreachable, access denied) is "unknown" and shown as present,
  // instead of flagging every document as missing.
  const fileMissingAsync = async (filePath: unknown): Promise<boolean> => {
    if (typeof filePath !== 'string' || !filePath) return true
    try {
      await fsAccess(normalize(resolveFilePath(filePath)))
      return false
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      return code === 'ENOENT' || code === 'ENOTDIR'
    }
  }
  safeHandle('fs:existsMany', async (event, filePaths: string[]) => {
    requireSession(event)
    if (!Array.isArray(filePaths)) return []
    const missing = await Promise.all(filePaths.slice(0, 5000).map(fileMissingAsync))
    const there = filePaths.filter((p, i) => missing[i] === false && typeof p === 'string')
    // A file just added is among them: its ID is needed should it move
    void pathForms()
      .then((forms) => forms && noteFiles(db.pool!, there, forms))
      .catch((e) => console.error('[MovedFiles] IDs not saved:', errorMessage(e)))
    return missing.map((m) => !m)
  })

  // ==================== Files moved outside the app (mysql/movedFiles.ts) ====================
  let usualRoot: string | null | undefined
  const pathForms = async (): Promise<PathForms | null> => {
    if (!db.pool) return null
    if (!filePathLocal && usualRoot === undefined) usualRoot = await officeRoot(db.pool, '')
    const root = filePathLocal || usualRoot
    return root
      ? { root, local: (p) => normalize(resolveFilePath(p)), stored: canonicalizeFilePath }
      : null
  }
  const fileOwner = (o: FileOwner): FileOwner => {
    if (!o || typeof o.id !== 'string' || !['vessel', 'entity'].includes(o.kind))
      throw new Error('Nothing to look at')
    return { kind: o.kind, id: o.id }
  }
  /** Told in the history of each vessel, and once in the activity log */
  const noteMove = (
    { move, vesselIds }: Corrected,
    user: { id: string; username: string },
    undone = false,
    byItself = false
  ): void => {
    const [from, to] = undone ? [move.to, move.from] : [move.from, move.to]
    const what = move.isDir ? 'Folder' : 'File'
    for (const id of vesselIds)
      db.addVesselAuditEntry(
        id,
        undone ? `${what} move undone` : `${what} moved`,
        from,
        to,
        byItself ? 'system' : user.username
      ).catch(() => {})
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Documents',
      details: undone
        ? `Undid: ${what.toLowerCase()} ${move.from} is now ${move.to} (${move.count} saved paths)`
        : `${what} ${from} is now ${to}: ${move.count} saved paths corrected${byItself ? ' by the app' : ''}`
    }).catch(() => {})
  }
  const movedChecks = new Map<string, Promise<MovedFilesCheck>>()
  safeHandle('movedFiles:check', async (event, o: FileOwner, again?: boolean) => {
    const user = requireSession(event)
    const owner = fileOwner(o)
    const forms = await pathForms()
    if (!forms) return { moved: [], suggestions: [], missing: [] }
    const key = `${owner.kind}:${owner.id}:${!!again}`
    const run =
      movedChecks.get(key) ||
      checkMovedFiles(db.pool!, owner, forms, user.username, !!again)
        .then(({ result, corrected }) => {
          for (const c of corrected) noteMove(c, user, false, true)
          return result
        })
        .finally(() => movedChecks.delete(key))
    movedChecks.set(key, run)
    return run
  })
  const formsNow = async (): Promise<PathForms> => {
    const forms = await pathForms()
    if (!forms)
      throw new Error('The folder of the office is not known yet: see File Paths in Settings')
    return forms
  }
  safeHandle('movedFiles:lookIn', async (event, o: FileOwner, paths: string[], folder: string) => {
    await requirePermission(event, 'documents:upload')
    if (typeof folder !== 'string' || !folder.trim()) throw new Error('Choose a folder')
    const list = (Array.isArray(paths) ? paths : []).map(String)
    return lookInFolder(db.pool!, fileOwner(o), list, folder.trim(), await formsNow())
  })
  safeHandle('movedFiles:apply', async (event, o: FileOwner, suggestion: MoveSuggestion) => {
    const user = await requirePermission(event, 'documents:upload')
    if (!Array.isArray(suggestion?.items) || !suggestion.to) throw new Error('Nothing to change')
    const forms = await formsNow()
    const done = await applyMovedFiles(db.pool!, fileOwner(o), suggestion, forms, user.username)
    if (done) noteMove(done, user)
    return done?.move || null
  })
  safeHandle('movedFiles:dismiss', async (event, o: FileOwner, paths: string[]) => {
    await requirePermission(event, 'documents:upload')
    const list = (Array.isArray(paths) ? paths : []).map(String)
    await ignoreMissing(db.pool!, fileOwner(o), list, await formsNow())
  })
  safeHandle('movedFiles:list', async (event, o: FileOwner) => {
    requireSession(event)
    return movesOf(db.pool!, fileOwner(o))
  })
  safeHandle('movedFiles:restore', async (event, id: string) => {
    const user = await requirePermission(event, 'documents:upload')
    const undone = await undoMove(db.pool!, String(id), user.username)
    if (!undone) throw new Error('Somebody else put it back already')
    noteMove(undone, user, true)
  })
  // Once after the update, by one PC: the IDs of everything in the records, so that what moves
  // from now on is found. Not while the app starts
  void dbStartupDone.then(() => {
    setTimeout(async () => {
      try {
        if (!db.pool || (await db.getSetting('file_ids_saved'))) return
        const forms = await pathForms()
        const release = forms && (await db.tryNamedLock('vc_file_ids'))
        if (!forms || !release) return
        try {
          if (await rememberAll(db.pool, forms))
            await db.setSetting('file_ids_saved', new Date().toISOString())
        } finally {
          await release()
        }
      } catch (e) {
        console.error('[MovedFiles] first pass:', errorMessage(e))
      }
    }, 60_000)
  })

  safeHandle('fs:open', async (event, filePath: string) => {
    requireSession(event)
    if (typeof filePath !== 'string' || !filePath) {
      throw new Error('Invalid file path')
    }
    const resolved = resolveFilePath(filePath)
    const normalized = normalize(resolved)
    console.log('[fs:open]', { filePath, resolved, normalized, exists: existsSync(normalized) })
    if (!existsSync(normalized)) {
      throw new Error(`File not found: ${normalized}`)
    }
    const validation = await db.validateFileExtension(normalized)
    if (!validation.valid) {
      throw new Error(validation.reason || 'File type not allowed')
    }
    const result = await shell.openPath(normalized)
    if (result) console.log('[fs:open] shell.openPath error:', result)
    return result
  })

  // General file picker (for document uploads)
  safeHandle('dialog:openImageFile', async (event) => {
    requireSession(event)
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = result.filePaths[0]
    const fileName = basename(filePath)
    return { filePath, fileName }
  })

  safeHandle('dialog:openFileAny', async (event) => {
    requireSession(event)
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'All Files', extensions: ['*'] }]
    })
    if (result.canceled) return null
    const filePath = result.filePaths[0]
    if (isRemoteUser && filePathLocal && filePathNetwork && !isSharedPath(filePath)) {
      throw new Error(`Files must be located in the shared folder (${filePathNetwork})`)
    }
    return canonicalizeFilePath(filePath)
  })

  // Excel Import Handlers (session required)
  safeHandle('dialog:openFile', async (event) => {
    requireSession(event)
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'Excel Files', extensions: ['xlsx', 'xls'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    return result.canceled ? null : result.filePaths[0]
  })

  safeHandle('excel:import', async (event, filePath: string) => {
    requireSession(event)
    if (
      typeof filePath !== 'string' ||
      !['.xlsx', '.xls', '.xlsm', '.csv'].includes(extname(filePath).toLowerCase())
    ) {
      throw new Error('Please select an Excel file')
    }
    const { ExcelImporter } = await import('./excelImporter')
    const importer = new ExcelImporter()
    return await importer.importFromExcel(filePath)
  })

  // Word Import Handlers (session required)
  safeHandle('dialog:openFileWord', async (event) => {
    requireSession(event)
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'Word Documents', extensions: ['docx', 'doc'] },
        { name: 'PDF Documents', extensions: ['pdf'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    return result.canceled ? null : result.filePaths[0]
  })

  // SIC letter OCR runs in its own utility process, kept alive between pages (the OCR engine
  // takes a few seconds to start) and closed after a few idle minutes. Loaded from the ASAR so
  // tesseract.js / pdf-parse resolve from the installed node_modules.
  let sicOcrChild: Electron.UtilityProcess | null = null
  let sicOcrSeq = 0
  let sicOcrIdle: NodeJS.Timeout | null = null
  const sicOcrPending = new Map<
    number,
    { resolve: (v: SicLetterPage) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >()
  const sicOcrLangPath = (): string =>
    app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'tessdata')
      : join(app.getAppPath(), 'resources', 'tessdata')
  const sicOcrStop = (): void => {
    if (sicOcrIdle) clearTimeout(sicOcrIdle)
    sicOcrIdle = null
    try {
      sicOcrChild?.kill()
    } catch {
      /* already gone */
    }
    sicOcrChild = null
  }
  const sicOcrRequest = (req: {
    filePath: string
    page: number
    rotation: number
  }): Promise<SicLetterPage> => {
    if (!sicOcrChild) {
      const asarPath = join(app.getAppPath(), 'out', 'main', 'sicOcr.js')
      const child = utilityProcess.fork(
        existsSync(asarPath) ? asarPath : join(__dirname, 'sicOcr.js'),
        [],
        {
          serviceName: 'SIC letter reader',
          stdio: 'pipe'
        }
      )
      let stderr = ''
      child.stderr?.on('data', (d: Buffer) => {
        stderr = (stderr + d.toString()).slice(-2000)
      })
      child.on(
        'message',
        (m: { id: number; success: boolean; result?: SicLetterPage; error?: string }) => {
          const p = sicOcrPending.get(m?.id)
          if (!p) return
          sicOcrPending.delete(m.id)
          clearTimeout(p.timer)
          if (m.success && m.result) p.resolve(m.result)
          else p.reject(new Error(m.error || 'Could not read the letter'))
        }
      )
      child.on('exit', (code) => {
        if (sicOcrChild === child) sicOcrChild = null
        if (sicOcrPending.size) console.error('[sic letter] reader process exited', code, stderr)
        for (const [id, p] of sicOcrPending) {
          clearTimeout(p.timer)
          p.reject(new Error(`The letter reader stopped unexpectedly (code ${code})`))
          sicOcrPending.delete(id)
        }
      })
      sicOcrChild = child
    }
    if (sicOcrIdle) clearTimeout(sicOcrIdle)
    sicOcrIdle = setTimeout(sicOcrStop, 5 * 60 * 1000)
    sicOcrIdle.unref()
    const id = ++sicOcrSeq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        sicOcrPending.delete(id)
        reject(new Error('Reading the page timed out'))
        sicOcrStop()
      }, 120000)
      sicOcrPending.set(id, { resolve, reject, timer })
      sicOcrChild!.postMessage({ id, ...req, langPath: sicOcrLangPath() })
    })
  }
  app.on('before-quit', sicOcrStop)

  // Pages of a signed scan: several at a time, in a process closed after an idle minute
  let pageReader: Electron.UtilityProcess | null = null
  let pageReaderIdle: NodeJS.Timeout | null = null
  let pageReaderSeq = 0
  const pageReaderPending = new Map<
    number,
    { resolve: (text: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >()
  const pageReaderStop = (): void => {
    if (pageReaderIdle) clearTimeout(pageReaderIdle)
    pageReaderIdle = null
    const child = pageReader
    pageReader = null
    for (const p of pageReaderPending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error('The page reader stopped'))
    }
    pageReaderPending.clear()
    try {
      child?.kill()
    } catch {
      /* already gone */
    }
  }
  const readScannedPage = (image: Uint8Array): Promise<string> => {
    if (!pageReader) {
      const child = forkWorker('pageReader.js', 'Scan page reader')
      child.stderr?.on('data', (d: Buffer) => console.error('[page reader]', d.toString()))
      child.on('message', (m: { id: number; text?: string; error?: string }) => {
        const p = pageReaderPending.get(m?.id)
        if (!p) return
        pageReaderPending.delete(m.id)
        clearTimeout(p.timer)
        if (typeof m.text === 'string') p.resolve(m.text)
        else p.reject(new Error(m.error || 'Could not read the page'))
      })
      child.on('exit', () => {
        if (pageReader === child) pageReaderStop()
      })
      pageReader = child
    }
    if (pageReaderIdle) clearTimeout(pageReaderIdle)
    pageReaderIdle = setTimeout(pageReaderStop, 60 * 1000)
    pageReaderIdle.unref()
    const id = ++pageReaderSeq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(pageReaderStop, 55 * 1000)
      pageReaderPending.set(id, { resolve, reject, timer })
      pageReader!.postMessage({ id, image, langPath: sicOcrLangPath() })
    })
  }
  app.on('before-quit', pageReaderStop)
  app.on('before-quit', stopSanctionsSearchProcess)
  safeHandle('word:importDefects', async (event, surveyId: string, filePath: string) => {
    requireSession(event)
    if (typeof filePath !== 'string' || !filePath) throw new Error('Invalid file path')
    const parsed = await runFileReader<DefectParseResult>({ filePath }, 'Survey defect import')
    if (!parsed.success) return { success: false, message: parsed.error, count: 0 }

    // Import defects into database, skipping ones already on this survey (re-import of the
    // same file must not duplicate them)
    const norm = (t: unknown): string =>
      String(t ?? '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
    const existing = new Set(
      (await db.getSurveyDefects(surveyId)).map(
        (d) => `${norm(d.defectNumber)}|${norm(d.description)}`
      )
    )
    let importCount = 0
    let skipped = 0
    for (const defect of parsed.defects || []) {
      const key = `${norm(defect.number)}|${norm(defect.description)}`
      if (existing.has(key)) {
        skipped++
        continue
      }
      existing.add(key)
      await db.addSurveyDefect({
        surveyId,
        defectNumber: defect.number,
        description: defect.description,
        severity: defect.severity as SurveyDefect['severity'],
        status: 'OPEN',
        dueDate: defect.dueDate,
        dueEvent: defect.dueEvent
      })
      importCount++
    }
    return { success: true, count: importCount, skipped }
  })

  // User Management (admin only)
  // Granting, revoking or deleting the ADMIN role needs a real admin: the admin:users
  // permission alone must not let a user promote themselves or anyone else to admin.
  const assertValidRole = (role: unknown): 'admin' | 'user' => {
    if (role !== 'admin' && role !== 'user') throw new Error('Invalid role')
    return role
  }
  const countAdmins = async (): Promise<number> => {
    const [rows] = await db.pool!.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"
    )
    return Number(rows[0]?.n || 0)
  }

  safeHandle('auth:createUser', async (event, { username, password, role }) => {
    const user = await requirePermission(event, 'admin:users')
    const newRole = assertValidRole(role)
    if (newRole === 'admin' && user.role !== 'admin')
      throw new Error('Only an administrator can create administrator accounts')
    const result = await auth.createUser(username, password, newRole)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Users',
      entityType: 'user',
      entityName: username,
      details: `Created user ${username} with role ${role}`
    }).catch(() => {})
    return result
  })

  safeHandle('db:getUsers', async (event) => {
    await requirePermission(event, 'admin:users')
    return db.getUsers()
  })

  safeHandle('db:deleteUser', async (event, id: string) => {
    const user = await requirePermission(event, 'admin:users')
    const [userRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT username, role FROM users WHERE id = ?',
      [id]
    )
    const targetUsername = userRows[0]?.username || id
    const targetRole = userRows[0]?.role
    if (id === user.id) throw new Error('You cannot delete your own account')
    if (targetRole === 'admin') {
      if (user.role !== 'admin')
        throw new Error('Only an administrator can delete an administrator account')
      if ((await countAdmins()) <= 1) throw new Error('Cannot delete the last administrator')
    }
    const result = await db.deleteUser(id)
    await db.deleteUserSessionsForUser(id).catch(() => {})
    await auth.refreshUser(id).catch(() => {})
    invalidatePermissionCache(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Users',
      entityType: 'user',
      entityId: id,
      entityName: targetUsername,
      details: `Deleted user ${targetUsername}`
    }).catch(() => {})
    return result
  })

  safeHandle(
    'db:updateUser',
    async (event, userId: string, updates: Parameters<typeof db.updateUser>[1]) => {
      await requirePermission(event, 'admin:users')
      await db.updateUser(userId, updates)
      return { success: true }
    }
  )

  safeHandle('db:updateUserRole', async (event, userId: string, role: 'admin' | 'user') => {
    const user = await requirePermission(event, 'admin:users')
    const newRole = assertValidRole(role)
    const [roleRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT username, role FROM users WHERE id = ?',
      [userId]
    )
    const target = roleRows[0]
    const targetUsername = target?.username || userId
    const oldRole = target?.role || 'unknown'
    if ((newRole === 'admin' || oldRole === 'admin') && user.role !== 'admin') {
      throw new Error('Only an administrator can grant or remove the administrator role')
    }
    if (oldRole === 'admin' && newRole !== 'admin' && (await countAdmins()) <= 1) {
      throw new Error('Cannot remove the last administrator')
    }
    const result = await db.updateUserRole(userId, newRole)
    // Live sessions + permission cache pick up the new role immediately
    await auth.refreshUser(userId).catch(() => {})
    invalidatePermissionCache(userId)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Users',
      entityType: 'user',
      entityId: userId,
      entityName: targetUsername,
      details: `Changed role of ${targetUsername} from ${oldRole} to ${role}`
    }).catch(() => {})
    return result
  })

  safeHandle('users:updateSanctionsThreshold', async (event, threshold: number) => {
    const user = requireSession(event)
    await db.updateUserSanctionsThreshold(user.id, threshold)
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (windowId) {
      const sessionId = windowSessions.get(windowId)
      const session = auth.getSessionData(sessionId)
      if (session) {
        session.user.sanctionsThreshold = threshold
      }
    }
  })

  safeHandle(
    'users:updateSidebarState',
    async (event, sidebarCollapsed: boolean, collapsedGroups: string) => {
      const user = requireSession(event)
      await db.updateUserSidebarState(user.id, sidebarCollapsed, collapsedGroups)
      const webContents = event.sender
      const windowId = BrowserWindow.fromWebContents(webContents)?.id
      if (windowId) {
        const sessionId = windowSessions.get(windowId)
        const session = auth.getSessionData(sessionId)
        if (session) {
          session.user.sidebarCollapsed = sidebarCollapsed
          session.user.collapsedGroups = collapsedGroups
        }
      }
    }
  )

  safeHandle('users:updateAppVersion', async (event, version: string) => {
    const user = requireSession(event)
    await db.updateUserAppVersion(user.id, version)
    const webContents = event.sender
    const windowId = BrowserWindow.fromWebContents(webContents)?.id
    if (windowId) {
      const sessionId = windowSessions.get(windowId)
      const session = auth.getSessionData(sessionId)
      if (session) {
        session.user.lastAppVersion = version
      }
    }
  })

  // OFAC/Sanctions Check Handler — uses local SanctionsService (no external API)
  safeHandle(
    'ofac:checkSanctions',
    async (event, name: string, threshold?: number, sources?: string[]) => {
      requireSession(event)
      try {
        const compSettings = await db.getComplianceScheduleSettings()
        const effectiveThreshold = threshold ?? (compSettings.threshold || 85) / 100
        const autoMarkCleanOnCheck = compSettings.autoMarkCleanOnCheck ?? true

        // The lists load right after the window shows: a check started earlier waits for them
        await sanctionsService.whenReady()
        // An empty or unopened list finds nothing: report an error, never CLEARED
        const problem = sanctionsService.screeningProblem(sources)
        if (problem) {
          return {
            status: 'ERROR',
            matchFound: false,
            timestamp: formatDateForMySQL(new Date()),
            matches: [],
            error: problem,
            autoMarkCleanOnCheck
          }
        }

        const data = await searchSanctions(name, {
          threshold: effectiveThreshold,
          sources: sources?.map((s) => s.toUpperCase()),
          limit: 20,
          mode: 'both',
          // Only matches >= effectiveThreshold are returned below, so the fast prefilter is exact
          minScore: effectiveThreshold
        })

        const matches = data.results
          .map((result) => ({
            // Unique per person: entries from one SIC letter share their source_id (the letter reference)
            id: `${result.entity.source}:${result.entity.source_id || ''}:${result.entity.name}`,
            target_type: result.entity.entity_type || 'unknown',
            source: result.entity.source || 'unknown',
            source_id: result.entity.source_id || '',
            names: [result.entity.name, ...(result.entity.aliases || [])].filter(Boolean),
            positions: result.entity.programs || [],
            remarks: result.entity.addresses?.join(', ') || null,
            listed_on: result.entity.listed_date || null,
            created_at: formatDateForMySQL(new Date()),
            score: result.score,
            imo_number: result.entity.vessel_imo || undefined,
            date_of_birth: result.entity.date_of_birth || null,
            nationality: result.entity.nationality || null,
            matched_on: result.matched_on
          }))
          .filter((match) => (match.score || 0) >= effectiveThreshold)

        const matchFound = matches.length > 0
        return {
          status: matchFound ? 'POTENTIAL_MATCH' : 'CLEARED',
          matchFound,
          timestamp: formatDateForMySQL(new Date()),
          matches,
          autoMarkCleanOnCheck
        }
      } catch (error) {
        console.error('Sanctions check failed:', error)
        return {
          status: 'ERROR',
          matchFound: false,
          timestamp: formatDateForMySQL(new Date()),
          matches: [],
          error: (error instanceof Error && error.message) || 'The sanctions check failed',
          autoMarkCleanOnCheck: true
        }
      }
    }
  )

  // Sanctions data management handlers
  safeHandle('sanctions:getStatus', async (event) => {
    requireSession(event)
    const st = sanctionsService.getStatus()
    console.log('[IPC] sanctions:getStatus result:', JSON.stringify(st))
    return st
  })

  safeHandle('sanctions:refresh', async (event, source?: string) => {
    // Refreshing sanctions lists is available to any authenticated user
    requireSession(event)
    if (source) {
      return await sanctionsService.refreshSource(source)
    }
    return await sanctionsService.refreshAll()
  })

  safeHandle('sanctions:refreshSource', async (event, source: string) => {
    await requirePermission(event, 'admin:settings')
    console.log(`[IPC] sanctions:refreshSource called with source=${source}`)
    const result = await sanctionsService.refreshSource(source)
    console.log(`[IPC] sanctions:refreshSource result:`, JSON.stringify(result).substring(0, 200))
    return result
  })

  // SIC List CRUD Handlers
  safeHandle('sic:getEntities', async (event) => {
    requireSession(event)
    return sanctionsService.getSicEntities()
  })

  safeHandle('sic:getEntity', async (event, id: number) => {
    requireSession(event)
    return sanctionsService.getSicEntity(id)
  })

  safeHandle('sic:addEntity', async (event, entity: SicEntityInput) => {
    await requirePermission(event, 'compliance:review', 'admin:settings')
    const e = {
      source: 'SIC' as const,
      source_id: entity.sourceId || null,
      entity_type: entity.entityType || 'individual',
      name: entity.name,
      name_normalized: normalizeText(entity.name),
      aliases: entity.aliases || [],
      date_of_birth: entity.dateOfBirth || null,
      nationality: entity.nationality || null,
      addresses: [],
      identifications: [],
      programs: [],
      vessel_imo: null,
      remarks: entity.remarks || null,
      listed_date: entity.listedDate || null,
      mother_name: entity.motherName || null,
      father_name: entity.fatherName || null
    }
    const id = sanctionsService.addSicEntity(e)
    return { id }
  })

  safeHandle('sic:updateEntity', async (event, id: number, entity: Partial<SicEntityInput>) => {
    await requirePermission(event, 'compliance:review', 'admin:settings')
    const updates: Partial<SanctionsEntity> = {}
    if (entity.name !== undefined) {
      updates.name = entity.name
      updates.name_normalized = normalizeText(entity.name)
    }
    if (entity.sourceId !== undefined) updates.source_id = entity.sourceId
    if (entity.entityType !== undefined) updates.entity_type = entity.entityType
    if (entity.aliases !== undefined) updates.aliases = entity.aliases
    if (entity.dateOfBirth !== undefined) updates.date_of_birth = entity.dateOfBirth
    if (entity.nationality !== undefined) updates.nationality = entity.nationality
    if (entity.remarks !== undefined) updates.remarks = entity.remarks
    if (entity.listedDate !== undefined) updates.listed_date = entity.listedDate
    if (entity.motherName !== undefined) updates.mother_name = entity.motherName
    if (entity.fatherName !== undefined) updates.father_name = entity.fatherName
    sanctionsService.updateSicEntity(id, updates)
    return { success: true }
  })

  safeHandle('sic:deleteEntity', async (event, id: number) => {
    await requirePermission(event, 'compliance:review', 'admin:settings')
    sanctionsService.deleteSicEntity(id)
    return { success: true }
  })

  safeHandle('sic:getRemarkTemplates', async (event) => {
    requireSession(event)
    const raw = await db.getSetting('sic_remark_templates')
    if (raw) return JSON.parse(raw)
    const defaults = [
      {
        label: 'Freeze life insurance',
        text: 'Notification of Decision - To kindly freeze the amounts related to life insurance contracts linked to capital accumulation and the related investment units belonging to the person, and to refrain from cancelling the policies related thereto for the purpose of recovering the insurance premiums, where applicable.'
      },
      {
        label: 'Freeze life insurance (persons listed)',
        text: 'Notification of Decision - To kindly freeze the amounts related to life insurance contracts linked to capital accumulation and the related investment units belonging to the persons listed below, and to refrain from cancelling the policies related thereto for the purpose of recovering the insurance premiums, where applicable.'
      },
      {
        label: 'Circulate identity',
        text: 'Notification of Decision - To circulate identity photo and driving license to all banks, financial institutions, electronic payment service providers, insurance companies and category A money exchange companies operating in Lebanon.'
      }
    ]
    await db.setSetting('sic_remark_templates', JSON.stringify(defaults))
    return defaults
  })

  safeHandle(
    'sic:setRemarkTemplates',
    async (event, templates: { label: string; text: string }[]) => {
      await requirePermission(event, 'compliance:review', 'admin:settings')
      await db.setSetting('sic_remark_templates', JSON.stringify(templates))
      return { success: true }
    }
  )

  safeHandle('sic:import', async (event, filePath: string) => {
    await requirePermission(event, 'admin:settings')
    return sanctionsService.importSicFromFile(filePath)
  })

  // Several entries at once (SIC letter import): one permission check, same fields as sic:addEntity
  safeHandle('sic:addEntities', async (event, entities: SicEntityInput[]) => {
    await requirePermission(event, 'compliance:review', 'admin:settings')
    if (!Array.isArray(entities)) throw new Error('Invalid entries')
    const ids: number[] = []
    for (const entity of entities) {
      if (!entity || typeof entity.name !== 'string' || !entity.name.trim()) continue
      ids.push(
        sanctionsService.addSicEntity({
          source: 'SIC' as const,
          source_id: entity.sourceId || null,
          entity_type: entity.entityType || 'individual',
          name: entity.name.trim(),
          name_normalized: normalizeText(entity.name),
          aliases: Array.isArray(entity.aliases)
            ? entity.aliases.filter((a) => typeof a === 'string' && a.trim())
            : [],
          date_of_birth: entity.dateOfBirth || null,
          nationality: entity.nationality || null,
          addresses: [],
          identifications: [],
          programs: [],
          vessel_imo: null,
          remarks: entity.remarks || null,
          listed_date: entity.listedDate || null,
          mother_name: entity.motherName || null,
          father_name: entity.fatherName || null
        })
      )
    }
    return { count: ids.length, ids }
  })

  // Arabic -> English name spellings learned from saved letter imports (shared by all users)
  safeHandle('sic:getNameSpellings', async (event) => {
    requireSession(event)
    const raw = await db.getSetting('sic_name_spellings')
    try {
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })

  safeHandle('sic:learnNameSpellings', async (event, pairs: Record<string, string>) => {
    await requirePermission(event, 'compliance:review', 'admin:settings')
    if (!pairs || typeof pairs !== 'object') return { success: true }
    const raw = await db.getSetting('sic_name_spellings')
    let current: Record<string, string> = {}
    try {
      current = raw ? JSON.parse(raw) : {}
    } catch {
      /* start over */
    }
    for (const [ar, en] of Object.entries(pairs)) {
      if (
        typeof ar === 'string' &&
        typeof en === 'string' &&
        ar.trim() &&
        en.trim() &&
        ar.length <= 60 &&
        en.length <= 60
      ) {
        current[ar.trim()] = en.trim()
      }
    }
    await db.setSetting('sic_name_spellings', JSON.stringify(current))
    return { success: true }
  })

  safeHandle('sicLetter:pick', async (event) => {
    requireSession(event)
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win!, {
      title: 'Open SIC letters',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Scanned letters', extensions: ['pdf', 'png', 'jpg', 'jpeg'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    return result.canceled ? [] : result.filePaths
  })

  // Reads one page of a scanned SIC letter: the page image + the OCR lines with their positions
  safeHandle(
    'sicLetter:readPage',
    async (event, filePath: string, page: number, rotation: number) => {
      await requirePermission(event, 'compliance:review', 'admin:settings')
      if (
        typeof filePath !== 'string' ||
        !/\.(pdf|png|jpe?g)$/i.test(filePath) ||
        !existsSync(filePath)
      ) {
        throw new Error('Choose a PDF or image file')
      }
      return sicOcrRequest({ filePath, page: Number(page) || 0, rotation: Number(rotation) || 0 })
    }
  )

  // Compliance Schedule Handlers
  safeHandle('compliance:getScheduleSettings', async (event) => {
    await requirePermission(event, 'admin:settings')
    return await db.getComplianceScheduleSettings()
  })

  safeHandle(
    'compliance:setScheduleSettings',
    async (event, settings: Parameters<typeof db.setComplianceScheduleSettings>[0]) => {
      const user = await requirePermission(event, 'admin:settings')
      const nextRunAt = complianceScheduler.calculateNextRunTime(
        settings.dayOfWeek,
        settings.timeOfDay
      )
      settings.nextRunAt = nextRunAt
      await db.setComplianceScheduleSettings(settings)
      complianceScheduler.start()
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Settings',
        entityType: 'compliance_schedule',
        entityName: 'Compliance Schedule',
        details: `Updated compliance schedule: ${settings.enabled ? 'enabled' : 'disabled'}, threshold ${settings.threshold}%`
      }).catch(() => {})
      return { success: true }
    }
  )

  safeHandle('compliance:getCheckLogs', async (event) => {
    requireSession(event)
    return await db.getComplianceCheckLogs()
  })

  safeHandle('compliance:getCheckResults', async (event, logId?: string, status?: string) => {
    requireSession(event)
    return await db.getComplianceCheckResults(logId, status)
  })
  safeHandle(
    'compliance:getCheckResultsPaginated',
    (event, params: ComplianceResultQueryParams) => {
      requireSession(event)
      return db.getComplianceCheckResultsPaginated(params)
    }
  )

  safeHandle('compliance:getPendingResults', async (event) => {
    requireSession(event)
    return await db.getPendingComplianceResults()
  })

  safeHandle('compliance:markResultReviewed', async (event, resultId: string) => {
    const user = await requirePermission(event, 'compliance:clear')
    await db.markComplianceResultReviewed(resultId, user.username)
  })

  safeHandle(
    'compliance:decideSubject',
    async (
      event,
      data: {
        subjectType: 'entity' | 'vessel' | 'name'
        subjectId: string
        decision: 'sanctioned' | 'cleared'
        note?: string | null
        matches?: { source?: string; source_id?: string; names?: string[] }[]
      }
    ) => {
      // Clearing lifts a sanctions block: its own permission (Settings > User Management)
      const user = await requirePermission(event, 'compliance:clear')
      if (!data || !['entity', 'vessel', 'name'].includes(data.subjectType) || !data.subjectId)
        throw new Error('Invalid subject')
      if (data.decision !== 'sanctioned' && data.decision !== 'cleared')
        throw new Error('Invalid decision')
      const note = typeof data.note === 'string' ? data.note.slice(0, 2000) : null
      const matches = Array.isArray(data.matches) ? data.matches.slice(0, 200) : []
      const res = await db.decideSanctionsSubject(
        data.subjectType,
        data.subjectId,
        data.decision,
        user.username,
        note,
        matches
      )
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'DECIDE',
        module: 'Compliance',
        entityType: data.subjectType,
        entityId: data.subjectId,
        details: `Sanctions ${data.decision}${note ? `: ${note}` : ''}`
      }).catch(() => {})
      return res
    }
  )

  // ── Party screening: sanctions at quotation, conversion, endorsement and receipt ──
  // Parties come from the database; the converter adds the insureds edited in it, an
  // endorsement editor the parties it names that are not saved yet
  safeHandle(
    'screening:create',
    async (
      event,
      req: {
        trigger: ScreeningTrigger
        contextType: ScreeningContextType
        contextId: string
        vesselIds?: string[]
        extraParties?: ScreeningPartyInput[]
      }
    ) => {
      const user = requireSession(event)
      const triggers: ScreeningTrigger[] = [
        'quotation',
        'approval',
        'conversion',
        'endorsement',
        'receipt',
        'manual'
      ]
      if (!req || !triggers.includes(req.trigger) || !req.contextId)
        throw new Error('Invalid screening request')
      const extra: ScreeningPartyInput[] = (Array.isArray(req.extraParties) ? req.extraParties : [])
        .slice(0, 200)
        .filter((p) => p && typeof p.name === 'string' && p.name.trim())
        .map((p) => ({
          kind: p.kind,
          id: p.id || null,
          name: p.name.slice(0, 255),
          role: String(p.role || '').slice(0, 100)
        }))
      let input: ScreeningPartyInput[]
      let label: string
      if (req.contextType === 'quotation') {
        const r = await db.getQuotationScreeningParties(
          req.contextId,
          Array.isArray(req.vesselIds) ? req.vesselIds : undefined
        )
        input = r.parties
        label = r.label
      } else if (req.contextType === 'policy') {
        const r = await db.getPolicyScreeningParties(req.contextId)
        input = r.parties
        label = r.label
      } else if (req.contextType === 'record') {
        const r = await db.getRecordScreeningParties(req.contextId)
        input = r.parties
        label = r.label
      } else if (req.contextType === 'endorsement') {
        const e = await db.getEndorsement(req.contextId)
        if (!e) throw new Error('Endorsement not found')
        const r = e.vesselPolicyId
          ? await db.getRecordScreeningParties(e.vesselPolicyId)
          : await db.getPolicyScreeningParties(String(e.policyDocId))
        input = [...r.parties, ...(e.screenParties || [])]
        label = `${r.label} endorsement ${e.endorsementNumber}`
      } else if (req.contextType === 'receipt') {
        const rc = await db.getReceipt(req.contextId)
        if (!rc) throw new Error('Receipt not found')
        input = []
        if ((rc.payerName || '').trim())
          input = [
            {
              kind: rc.payerEntityId ? 'entity' : 'name',
              id: rc.payerEntityId || null,
              name: rc.payerName,
              role: 'Payer'
            }
          ]
        label = `Receipt ${rc.receiptNumber}`
      } else throw new Error('Invalid screening context')
      const screening = await screenParties({
        input: [...input, ...extra],
        trigger: req.trigger,
        contextType: req.contextType,
        contextId: req.contextId,
        contextLabel: label,
        user: user.username
      })
      if (screening.outcome !== 'CLEAR')
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'SCREEN',
          module: 'Compliance',
          entityType: req.contextType,
          entityId: req.contextId,
          entityName: label,
          details: `Sanctions screening (${req.trigger}): ${screening.outcome}`
        }).catch(() => {})
      return screening
    }
  )

  safeHandle(
    'screening:getStatus',
    async (event, contextType: 'quotation' | 'policy', contextId: string) => {
      requireSession(event)
      if (contextType !== 'quotation' && contextType !== 'policy')
        throw new Error('Invalid screening context')
      return screeningStatus(contextType, contextId)
    }
  )

  safeHandle(
    'screening:list',
    async (event, contextType: ScreeningContextType, contextIds: string[]) => {
      requireSession(event)
      return db.getScreenings(contextType, Array.isArray(contextIds) ? contextIds : [], 50)
    }
  )

  safeHandle('screening:get', async (event, id: string) => {
    requireSession(event)
    return db.getScreening(id)
  })

  // A block (conversion, endorsement) may be overridden by the admin / Compliance group, with
  // a reason; the override shows on the screening and in the activity log
  safeHandle('screening:setOverride', async (event, id: string, reason: string) => {
    // Whoever does the step (user 2026-12-30: only a match blocks); the reason is kept
    const user = await requirePermission(
      event,
      'quotations:edit',
      'policies:manage',
      'policies:sign'
    )
    const why = typeof reason === 'string' ? reason.trim().slice(0, 2000) : ''
    if (why.length < 5) throw new Error('Give the reason for going ahead')
    const s = await db.getScreening(id)
    if (!s) throw new Error('Screening not found')
    if (s.outcome === 'CLEAR') return s
    if (s.outcome === 'MATCH')
      throw new Error(
        'A party is confirmed sanctioned. This cannot be overridden: the decision must first be reversed in the Compliance Center'
      )
    const res = await db.overrideScreening(id, user.fullName || user.username, why)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'OVERRIDE',
      module: 'Compliance',
      entityType: s.contextType,
      entityId: s.contextId,
      entityName: s.contextLabel || '',
      details: `Went ahead with an open sanctions check (${s.trigger}, ${s.outcome}): ${why}`
    }).catch(() => {})
    // Compliance still has to decide the hits
    if (s.outcome === 'REVIEW')
      db.notifyGroupsForEvent(
        'compliance_match',
        `Sanctions hits still to review: ${s.contextLabel || s.trigger}`,
        `${user.fullName || user.username} went ahead: ${why.slice(0, 300)}`
      ).catch(() => {})
    return res
  })

  safeHandle(
    'compliance:decideResult',
    async (
      event,
      resultId: string | string[],
      decision: 'sanctioned' | 'cleared',
      note?: string | null
    ) => {
      const user = await requirePermission(event, 'compliance:clear')
      const ids = (Array.isArray(resultId) ? resultId : [resultId])
        .filter((x) => typeof x === 'string' && x)
        .slice(0, 1000)
      if (!ids.length) throw new Error('No match to decide')
      if (decision !== 'sanctioned' && decision !== 'cleared') throw new Error('Invalid decision')
      await db.decideComplianceResults(
        ids,
        decision,
        user.username,
        typeof note === 'string' ? note.slice(0, 2000) : null
      )
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'DECIDE',
        module: 'Compliance',
        entityType: 'compliance_result',
        entityId: ids[0],
        details: `Marked compliance result as ${decision}${typeof note === 'string' && note.trim() ? `: ${note.trim().slice(0, 200)}` : ''}`
      }).catch(() => {})
      return { success: true }
    }
  )

  safeHandle('compliance:runManualCheck', async (event) => {
    const user = await requirePermission(event, 'admin:settings')
    await complianceScheduler.runComplianceCheck()
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'RUN_CHECK',
      module: 'Compliance',
      details: 'Triggered manual compliance check'
    }).catch(() => {})
    return { success: true }
  })

  // P&I Clauses
  safeHandle('pi:getClauses', (event) => {
    requireSession(event)
    return db.getPIClauses()
  })
  safeHandle('pi:addClause', async (event, clause: Omit<PIClause, 'id'>) => {
    await requirePermission(event, 'quotations:settings')
    return db.addPIClause(clause)
  })
  safeHandle(
    'pi:setItemTypeScope',
    async (event, kind: Parameters<typeof db.setPIItemTypeScope>[0], id: string, scope: string) => {
      await requirePermission(event, 'quotations:settings')
      return db.setPIItemTypeScope(kind, id, scope)
    }
  )
  // Settings items in use: hidden instead of deleted, usage counts for the settings lists
  safeHandle('settingsItems:usage', async (event, kind: SettingsItemKind) => {
    await requirePermission(event, 'quotations:settings')
    return db.getSettingsItemUsage(kind)
  })
  safeHandle(
    'settingsItems:setHidden',
    async (event, kind: SettingsItemKind, id: string, hidden: boolean) => {
      await requirePermission(event, 'quotations:settings')
      return db.setSettingsItemHidden(kind, id, !!hidden)
    }
  )
  safeHandle('pi:updateClause', async (event, id: string, updates: Partial<PIClause>) => {
    await requirePermission(event, 'quotations:settings')
    return db.updatePIClause(await db.settingsItemEditTarget('pi_clause', id, updates), updates)
  })
  safeHandle('pi:deleteClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('pi_clause', id)
    return db.deletePIClause(id)
  })
  safeHandle('pi:reorderClauses', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIClauses(orderedIds)
  })

  // P&I Clause Sets
  safeHandle('pi:getClauseSets', (event) => {
    requireSession(event)
    return db.getPIClauseSets()
  })
  safeHandle(
    'pi:addClauseSet',
    async (
      event,
      name: string,
      clauseIds: string[],
      descOverrides: Record<string, string> | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPIClauseSet(name, clauseIds, descOverrides)
    }
  )
  safeHandle(
    'pi:updateClauseSet',
    async (
      event,
      id: string,
      name: string,
      clauseIds: string[],
      descOverrides: Record<string, string> | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePIClauseSet(id, name, clauseIds, descOverrides)
    }
  )
  safeHandle('pi:deleteClauseSet', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePIClauseSet(id)
  })

  // Hull Agreed Value Texts
  safeHandle('hull:getAgreedValueTexts', (event) => {
    requireSession(event)
    return db.getHullAgreedValueTexts()
  })
  safeHandle(
    'hull:addAgreedValueText',
    async (event, text: string, defaultSelected: boolean, section: string | undefined) => {
      await requirePermission(event, 'quotations:settings')
      return db.addHullAgreedValueText(text, defaultSelected, section)
    }
  )
  safeHandle(
    'hull:updateAgreedValueText',
    async (event, id: string, updates: Parameters<typeof db.updateHullAgreedValueText>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateHullAgreedValueText(id, updates)
    }
  )
  safeHandle('hull:deleteAgreedValueText', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteHullAgreedValueText(id)
  })
  safeHandle('hull:reorderAgreedValueTexts', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderHullAgreedValueTexts(ids)
  })

  // Hull Clauses
  safeHandle('hull:getClauses', (event) => {
    requireSession(event)
    return db.getHullClauses()
  })
  safeHandle(
    'hull:addClause',
    async (
      event,
      name: string,
      code: string,
      description: string | undefined,
      conditionSection: string | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.addHullClause(name, code, description, conditionSection)
    }
  )
  safeHandle(
    'hull:updateClause',
    async (event, id: string, updates: Parameters<typeof db.updateHullClause>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateHullClause(
        await db.settingsItemEditTarget('hull_clause', id, updates),
        updates
      )
    }
  )
  safeHandle('hull:deleteClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('hull_clause', id)
    return db.deleteHullClause(id)
  })
  safeHandle('hull:reorderClauses', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderHullClauses(ids)
  })

  // Hull Clause Conditions
  safeHandle('hull:getClauseConditions', (event, hullClauseId: string | undefined) => {
    requireSession(event)
    return db.getHullClauseConditions(hullClauseId)
  })
  safeHandle(
    'hull:addClauseCondition',
    async (
      event,
      hullClauseId: string,
      conditionNumber: string,
      text: string,
      defaultSelected: boolean,
      conditionSection: string | undefined,
      hasAmount: boolean | undefined,
      amountPlaceholder: string | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.addHullClauseCondition(
        hullClauseId,
        conditionNumber,
        text,
        defaultSelected,
        conditionSection,
        hasAmount,
        amountPlaceholder
      )
    }
  )
  safeHandle(
    'hull:updateClauseCondition',
    async (event, id: string, updates: Parameters<typeof db.updateHullClauseCondition>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateHullClauseCondition(
        await db.settingsItemEditTarget('hull_condition', id, updates),
        updates
      )
    }
  )
  safeHandle('hull:deleteClauseCondition', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('hull_condition', id)
    return db.deleteHullClauseCondition(id)
  })
  safeHandle('hull:reorderClauseConditions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderHullClauseConditions(ids)
  })

  // Hull Additional Conditions
  safeHandle('hull:getAdditionalConditions', (event) => {
    requireSession(event)
    return db.getHullAdditionalConditions()
  })
  safeHandle(
    'hull:addAdditionalCondition',
    async (
      event,
      title: string | null,
      text: string,
      defaultSelected: boolean,
      hullClauseIds: string[] | undefined,
      hasAmount: boolean | undefined,
      amountPlaceholder: string | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.addHullAdditionalCondition(
        title,
        text,
        defaultSelected,
        hullClauseIds,
        hasAmount,
        amountPlaceholder
      )
    }
  )
  safeHandle(
    'hull:updateAdditionalCondition',
    async (event, id: string, updates: Parameters<typeof db.updateHullAdditionalCondition>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateHullAdditionalCondition(
        await db.settingsItemEditTarget('hull_additional_condition', id, updates),
        updates
      )
    }
  )
  safeHandle('hull:deleteAdditionalCondition', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('hull_additional_condition', id)
    return db.deleteHullAdditionalCondition(id)
  })
  safeHandle('hull:reorderAdditionalConditions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderHullAdditionalConditions(ids)
  })

  // Quotation Hull Data
  safeHandle('hull:getQuotationAgreedValueItems', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationAgreedValueItems(qId)
  })
  safeHandle(
    'hull:setQuotationAgreedValueItems',
    async (event, qId: string, items: Parameters<typeof db.setQuotationAgreedValueItems>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationAgreedValueItems(qId, items)
    }
  )
  // P&I Alternatives
  safeHandle('pi:getQuotationAlternatives', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationPIAlternatives(qId)
  })
  safeHandle(
    'pi:addQuotationAlternative',
    async (event, qId: string, label: string | undefined) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationPIAlternative(qId, label)
    }
  )
  safeHandle('pi:migrateSharedToAlternative', async (event, qId: string, altId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.piMigrateSharedToAlternative(qId, altId)
  })
  safeHandle(
    'pi:copyAlternativeClauses',
    async (event, qId: string, fromId: string, toId: string) => {
      await requirePermission(event, 'quotations:edit')
      return db.piCopyAlternativeClauses(qId, fromId, toId)
    }
  )
  safeHandle('pi:removeAlternatives', async (event, qId: string, keepId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.piEndAlternatives(qId, keepId)
  })
  safeHandle(
    'pi:updateQuotationAlternative',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationPIAlternative>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationPIAlternative(id, updates)
    }
  )
  safeHandle('pi:deleteQuotationAlternative', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationPIAlternative(id)
  })
  safeHandle('pi:reorderQuotationAlternatives', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationPIAlternatives(ids)
  })
  safeHandle(
    'quotation:updateItemAlternativeId',
    async (event, table: string, id: string, alternativeId: string | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationItemAlternativeId(table, id, alternativeId)
    }
  )
  safeHandle(
    'quotation:copySections',
    async (event, targetId: string, sourceId: string, sections: string[]) => {
      await requirePermission(event, 'quotations:edit')
      return db.copyQuotationSections(targetId, sourceId, sections)
    }
  )

  // Agreed Value Options
  safeHandle('hull:getAgreedValueOptions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationAgreedValueOptions(qId)
  })
  safeHandle(
    'hull:addAgreedValueOption',
    async (
      event,
      qId: string,
      amount: number,
      currency: string | undefined,
      label: string | undefined
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationAgreedValueOption(qId, amount, currency, label)
    }
  )
  safeHandle(
    'hull:updateAgreedValueOption',
    async (
      event,
      id: string,
      updates: Parameters<typeof db.updateQuotationAgreedValueOption>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationAgreedValueOption(id, updates)
    }
  )
  safeHandle('hull:deleteAgreedValueOption', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationAgreedValueOption(id)
  })
  safeHandle('hull:reorderAgreedValueOptions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationAgreedValueOptions(ids)
  })

  // LOL Options
  safeHandle('lol:getOptions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationLolOptions(qId)
  })
  safeHandle(
    'lol:addOption',
    async (
      event,
      qId: string,
      amount: number,
      currency: string | undefined,
      label: string | undefined
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationLolOption(qId, amount, currency, label)
    }
  )
  safeHandle(
    'lol:updateOption',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationLolOption>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationLolOption(id, updates)
    }
  )
  safeHandle('lol:deleteOption', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationLolOption(id)
  })

  // Hull Alternatives
  safeHandle('hull:getQuotationAlternatives', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationHullAlternatives(qId)
  })
  safeHandle(
    'hull:addQuotationAlternative',
    async (
      event,
      qId: string,
      hullClauseId: string | null | undefined,
      label: string | undefined,
      vesselScopeId: string | null | undefined
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationHullAlternative(qId, hullClauseId, label, vesselScopeId)
    }
  )
  safeHandle(
    'hull:updateQuotationAlternative',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationHullAlternative>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationHullAlternative(id, updates)
    }
  )
  safeHandle('hull:deleteQuotationAlternative', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationHullAlternative(id)
  })
  safeHandle('hull:reorderQuotationAlternatives', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationHullAlternatives(ids)
  })
  safeHandle('hull:getAltVesselPremiums', (event, qId: string) => {
    requireSession(event)
    return db.getHullAltVesselPremiums(qId)
  })
  safeHandle(
    'hull:setAltVesselPremium',
    async (event, altId: string, vesselId: string, amount: number | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.setHullAltVesselPremium(altId, vesselId, amount)
    }
  )
  safeHandle('pi:getAltVesselPremiums', (event, qId: string) => {
    requireSession(event)
    return db.getPIAltVesselPremiums(qId)
  })
  safeHandle(
    'pi:setAltVesselPremium',
    async (event, altId: string, vesselId: string, amount: number | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.setPIAltVesselPremium(altId, vesselId, amount)
    }
  )
  // Generic per-quotation discounts
  safeHandle('quotationDiscount:getByQuotation', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationDiscounts(qId)
  })
  safeHandle(
    'quotationDiscount:add',
    async (event, qId: string, data: Parameters<typeof db.addQuotationDiscount>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationDiscount(qId, data)
    }
  )
  safeHandle(
    'quotationDiscount:update',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationDiscount>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationDiscount(id, updates)
    }
  )
  safeHandle('quotationDiscount:delete', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationDiscount(id)
  })
  safeHandle('quotationDiscount:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationDiscounts(ids)
  })
  safeHandle('hull:getQuotationHullConditions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationHullConditions(qId)
  })
  safeHandle(
    'hull:setQuotationHullConditions',
    async (event, qId: string, items: Parameters<typeof db.setQuotationHullConditions>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationHullConditions(qId, items)
    }
  )
  safeHandle('hull:getQuotationHullAdditionalConditions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationHullAdditionalConditions(qId)
  })
  safeHandle(
    'hull:setQuotationHullAdditionalConditions',
    async (
      event,
      qId: string,
      items: Parameters<typeof db.setQuotationHullAdditionalConditions>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationHullAdditionalConditions(qId, items)
    }
  )

  // Custom Hull Additional Conditions (per quotation)
  safeHandle('hull:getQuotationCustomConditions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationHullCustomConditions(qId)
  })
  safeHandle(
    'hull:addQuotationCustomCondition',
    async (event, data: Parameters<typeof db.addQuotationHullCustomCondition>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationHullCustomCondition(data)
    }
  )
  safeHandle(
    'hull:updateQuotationCustomCondition',
    async (
      event,
      id: string,
      updates: Parameters<typeof db.updateQuotationHullCustomCondition>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationHullCustomCondition(id, updates)
    }
  )
  safeHandle('hull:deleteQuotationCustomCondition', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationHullCustomCondition(id)
  })
  safeHandle(
    'hull:reorderQuotationCustomConditions',
    async (
      event,
      qId: string,
      ids: Parameters<typeof db.reorderQuotationHullCustomConditions>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.reorderQuotationHullCustomConditions(qId, ids)
    }
  )

  // War Risk Conditions
  safeHandle('war:getConditions', (event) => {
    requireSession(event)
    return db.getWarConditions()
  })
  safeHandle('war:addCondition', async (event, text: string, defaultSelected: boolean) => {
    await requirePermission(event, 'quotations:settings')
    return db.addWarCondition(text, defaultSelected)
  })
  safeHandle(
    'war:updateCondition',
    async (event, id: string, updates: Parameters<typeof db.updateWarCondition>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateWarCondition(
        await db.settingsItemEditTarget('war_condition', id, updates),
        updates
      )
    }
  )
  safeHandle('war:deleteCondition', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('war_condition', id)
    return db.deleteWarCondition(id)
  })
  safeHandle('war:reorderConditions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderWarConditions(ids)
  })
  safeHandle('war:getQuotationWarConditions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationWarConditions(qId)
  })
  safeHandle(
    'war:setQuotationWarConditions',
    async (event, qId: string, items: Parameters<typeof db.setQuotationWarConditions>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationWarConditions(qId, items)
    }
  )

  // War Risk Settings
  safeHandle('war:getSettings', (event) => {
    requireSession(event)
    return db.getWarSettings()
  })
  safeHandle(
    'war:setSettings',
    async (event, settings: Parameters<typeof db.setWarSettings>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.setWarSettings(settings)
    }
  )

  // ==================== Cargo ====================
  safeHandle('cargo:getClauses', (event, section: string) => {
    requireSession(event)
    return db.getCargoClausesBySection(section)
  })
  safeHandle('cargo:getAllClauses', (event) => {
    requireSession(event)
    return db.getAllCargoClauses()
  })
  safeHandle(
    'cargo:addClause',
    async (
      event,
      section: string,
      title: string,
      text: string | undefined,
      code: string | undefined,
      hasAmount: boolean | undefined,
      amountPlaceholder: string | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.addCargoClause(section, title, text, code, hasAmount, amountPlaceholder)
    }
  )
  safeHandle(
    'cargo:updateClause',
    async (event, id: string, updates: Parameters<typeof db.updateCargoClause>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateCargoClause(
        await db.settingsItemEditTarget('cargo_clause', id, updates),
        updates
      )
    }
  )
  safeHandle('cargo:deleteClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('cargo_clause', id)
    return db.deleteCargoClause(id)
  })
  safeHandle('cargo:reorderClauses', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderCargoClauses(ids)
  })

  safeHandle('cargo:getClauseSets', (event, section: string | undefined) => {
    requireSession(event)
    return db.getCargoClauseSets(section)
  })
  safeHandle(
    'cargo:addClauseSet',
    async (event, section: string, name: string, clauseIds: string[]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addCargoClauseSet(section, name, clauseIds)
    }
  )
  safeHandle(
    'cargo:updateClauseSet',
    async (event, id: string, name: string, clauseIds: string[]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateCargoClauseSet(id, name, clauseIds)
    }
  )
  safeHandle('cargo:deleteClauseSet', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteCargoClauseSet(id)
  })

  safeHandle('cargo:getQuotationClauses', (event, qId: string, section: string) => {
    requireSession(event)
    return db.getQuotationCargoClauses(qId, section)
  })
  safeHandle(
    'cargo:setQuotationClauses',
    async (
      event,
      qId: string,
      section: string,
      items: Parameters<typeof db.setQuotationCargoClauses>[2]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationCargoClauses(qId, section, items)
    }
  )
  safeHandle('cargo:getQuotationCustomClauses', (event, qId: string, section: string) => {
    requireSession(event)
    return db.getQuotationCargoCustomClauses(qId, section)
  })
  safeHandle(
    'cargo:addQuotationCustomClause',
    async (event, qId: string, section: string, text: string) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationCargoCustomClause(qId, section, text)
    }
  )
  safeHandle(
    'cargo:updateQuotationCustomClause',
    async (
      event,
      id: string,
      updates: Parameters<typeof db.updateQuotationCargoCustomClause>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationCargoCustomClause(id, updates)
    }
  )
  safeHandle('cargo:deleteQuotationCustomClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationCargoCustomClause(id)
  })
  safeHandle('cargo:reorderQuotationCustomClauses', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationCargoCustomClauses(ids)
  })

  // Cargo Institute Clauses
  safeHandle('cargo:getInstituteClauses', (event) => {
    requireSession(event)
    return db.getCargoInstituteClauses()
  })
  safeHandle(
    'cargo:addInstituteClause',
    async (event, name: string, code: string | undefined, description: string | undefined) => {
      await requirePermission(event, 'quotations:settings')
      return db.addCargoInstituteClause(name, code, description)
    }
  )
  safeHandle(
    'cargo:updateInstituteClause',
    async (event, id: string, updates: Parameters<typeof db.updateCargoInstituteClause>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateCargoInstituteClause(
        await db.settingsItemEditTarget('cargo_institute_clause', id, updates),
        updates
      )
    }
  )
  safeHandle('cargo:deleteInstituteClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('cargo_institute_clause', id)
    return db.deleteCargoInstituteClause(id)
  })
  safeHandle('cargo:reorderInstituteClauses', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderCargoInstituteClauses(ids)
  })

  // P&I Warranty Tags
  safeHandle('pi:getWarrantyTags', (event) => {
    requireSession(event)
    return db.getPIWarrantyTags()
  })
  safeHandle('pi:addWarrantyTag', async (event, name: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.addPIWarrantyTag(name)
  })
  safeHandle('pi:updateWarrantyTag', async (event, id: string, name: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.updatePIWarrantyTag(id, name)
  })
  safeHandle('pi:deleteWarrantyTag', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePIWarrantyTag(id)
  })
  safeHandle('pi:reorderWarrantyTags', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIWarrantyTags(orderedIds)
  })

  // P&I Warranties
  safeHandle('pi:getWarranties', (event) => {
    requireSession(event)
    return db.getPIWarranties()
  })
  safeHandle('pi:addWarranty', async (event, warranty: Omit<PIWarranty, 'id'>) => {
    await requirePermission(event, 'quotations:settings')
    return db.addPIWarranty(warranty)
  })
  safeHandle('pi:updateWarranty', async (event, id: string, updates: Partial<PIWarranty>) => {
    await requirePermission(event, 'quotations:settings')
    return db.updatePIWarranty(await db.settingsItemEditTarget('pi_warranty', id, updates), updates)
  })
  safeHandle('pi:deleteWarranty', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('pi_warranty', id)
    return db.deletePIWarranty(id)
  })
  safeHandle('pi:reorderWarranties', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIWarranties(orderedIds)
  })

  // P&I Warranty Sets
  safeHandle('pi:getWarrantySets', (event) => {
    requireSession(event)
    return db.getPIWarrantySets()
  })
  safeHandle(
    'pi:addWarrantySet',
    async (event, name: string, warrantyIds: string[], defaultSelected: boolean | undefined) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPIWarrantySet(name, warrantyIds, defaultSelected)
    }
  )
  safeHandle(
    'pi:updateWarrantySet',
    async (
      event,
      id: string,
      name: string,
      warrantyIds: string[],
      defaultSelected: boolean | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePIWarrantySet(id, name, warrantyIds, defaultSelected)
    }
  )
  safeHandle('pi:deleteWarrantySet', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePIWarrantySet(id)
  })

  // P&I Deductibles
  safeHandle('pi:getDeductibles', (event) => {
    requireSession(event)
    return db.getPIDeductibles()
  })
  safeHandle('pi:addDeductible', async (event, ded: Omit<PIDeductible, 'id'>) => {
    await requirePermission(event, 'quotations:settings')
    return db.addPIDeductible(ded)
  })
  safeHandle('pi:updateDeductible', async (event, id: string, updates: Partial<PIDeductible>) => {
    await requirePermission(event, 'quotations:settings')
    return db.updatePIDeductible(id, updates)
  })
  safeHandle('pi:deleteDeductible', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePIDeductible(id)
  })
  safeHandle('pi:reorderDeductibles', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIDeductibles(orderedIds)
  })

  // P&I Deductible Sets
  safeHandle('pi:getDeductibleSets', (event) => {
    requireSession(event)
    return db.getPIDeductibleSets()
  })
  safeHandle('pi:getDeductibleSetItems', (event, setId: string) => {
    requireSession(event)
    return db.getPIDeductibleSetItems(setId)
  })
  safeHandle(
    'pi:addDeductibleSet',
    async (event, name: string, items: Parameters<typeof db.addPIDeductibleSet>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPIDeductibleSet(name, items)
    }
  )
  safeHandle(
    'pi:updateDeductibleSet',
    async (
      event,
      id: string,
      name: string,
      items: Parameters<typeof db.updatePIDeductibleSet>[2]
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePIDeductibleSet(id, name, items)
    }
  )
  safeHandle('pi:deleteDeductibleSet', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePIDeductibleSet(id)
  })

  // P&I Text Deductibles (Master)
  safeHandle('pi:getTextDeductibles', (event) => {
    requireSession(event)
    return db.getPITextDeductibles()
  })
  safeHandle(
    'pi:addTextDeductible',
    async (event, data: Parameters<typeof db.addPITextDeductible>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPITextDeductible(data)
    }
  )
  safeHandle(
    'pi:updateTextDeductible',
    async (event, id: string, updates: Parameters<typeof db.updatePITextDeductible>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePITextDeductible(id, updates)
    }
  )
  safeHandle('pi:deleteTextDeductible', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePITextDeductible(id)
  })
  safeHandle('pi:reorderTextDeductibles', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPITextDeductibles(orderedIds)
  })

  // P&I Exclusions
  safeHandle('pi:getExclusions', (event) => {
    requireSession(event)
    return db.getPIExclusions()
  })
  safeHandle(
    'pi:addExclusion',
    async (event, exclusion: Parameters<typeof db.addPIExclusion>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPIExclusion(exclusion)
    }
  )
  safeHandle(
    'pi:updateExclusion',
    async (event, id: string, updates: Parameters<typeof db.updatePIExclusion>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePIExclusion(
        await db.settingsItemEditTarget('pi_exclusion', id, updates),
        updates
      )
    }
  )
  safeHandle('pi:deleteExclusion', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('pi_exclusion', id)
    return db.deletePIExclusion(id)
  })
  safeHandle('pi:reorderExclusions', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIExclusions(orderedIds)
  })

  // P&I Sub-Limit Templates
  safeHandle('pi:getSubLimitTemplates', (event) => {
    requireSession(event)
    return db.getPISubLimitTemplates()
  })
  safeHandle('pi:addSubLimitTemplate', async (event, tmpl: Omit<PISubLimitTemplate, 'id'>) => {
    await requirePermission(event, 'quotations:settings')
    return db.addPISubLimitTemplate(tmpl)
  })
  safeHandle(
    'pi:updateSubLimitTemplate',
    async (event, id: string, updates: Partial<PISubLimitTemplate>) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePISubLimitTemplate(id, updates)
    }
  )
  safeHandle('pi:deleteSubLimitTemplate', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePISubLimitTemplate(id)
  })
  safeHandle('pi:reorderSubLimitTemplates', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPISubLimitTemplates(orderedIds)
  })

  // P&I Additional Clauses
  safeHandle('pi:getAdditionalClauses', (event) => {
    requireSession(event)
    return db.getPIAdditionalClauses()
  })
  safeHandle(
    'pi:addAdditionalClause',
    async (event, title: string | null, code: string | null, text: string) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPIAdditionalClause(title, code, text)
    }
  )
  safeHandle(
    'pi:updateAdditionalClause',
    async (event, id: string, title: string | null, code: string | null, text: string) => {
      await requirePermission(event, 'quotations:settings')
      const target = await db.settingsItemEditTarget('pi_additional_clause', id, {
        title,
        code,
        text
      })
      return db.updatePIAdditionalClause(target, title, code, text)
    }
  )
  safeHandle('pi:deleteAdditionalClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    await db.assertSettingsItemDeletable('pi_additional_clause', id)
    return db.deletePIAdditionalClause(id)
  })
  safeHandle('pi:reorderAdditionalClauses', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPIAdditionalClauses(orderedIds)
  })
  safeHandle(
    'pi:toggleAdditionalClauseDefault',
    async (event, id: string, defaultSelected: boolean) => {
      await requirePermission(event, 'quotations:settings')
      return db.togglePIAdditionalClauseDefault(id, defaultSelected)
    }
  )
  safeHandle('pi:getAdditionalClauseSets', (event) => {
    requireSession(event)
    return db.piGetAdditionalClauseSets()
  })
  safeHandle(
    'pi:addAdditionalClauseSet',
    async (event, name: string, clauseIds: string[], defaultSelected: boolean | undefined) => {
      await requirePermission(event, 'quotations:settings')
      return db.piAddAdditionalClauseSet(name, clauseIds, defaultSelected)
    }
  )
  safeHandle(
    'pi:updateAdditionalClauseSet',
    async (
      event,
      id: string,
      name: string,
      clauseIds: string[],
      defaultSelected: boolean | undefined
    ) => {
      await requirePermission(event, 'quotations:settings')
      return db.piUpdateAdditionalClauseSet(id, name, clauseIds, defaultSelected)
    }
  )
  safeHandle('pi:deleteAdditionalClauseSet', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.piDeleteAdditionalClauseSet(id)
  })

  // Trading Excluded Countries
  safeHandle('pi:getTradingExcludedCountries', (event) => {
    requireSession(event)
    return db.getTradingExcludedCountries()
  })
  safeHandle(
    'pi:addTradingExcludedCountry',
    async (event, country: Omit<TradingExcludedCountry, 'id'>) => {
      await requirePermission(event, 'quotations:settings')
      return db.addTradingExcludedCountry(country)
    }
  )
  safeHandle(
    'pi:updateTradingExcludedCountry',
    async (event, id: string, updates: Partial<TradingExcludedCountry>) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateTradingExcludedCountry(id, updates)
    }
  )
  safeHandle('pi:deleteTradingExcludedCountry', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteTradingExcludedCountry(id)
  })

  // Trading Warranty Templates
  safeHandle('pi:getTradingWarrantyTemplates', (event) => {
    requireSession(event)
    return db.getTradingWarrantyTemplates()
  })
  safeHandle('pi:addTradingWarrantyTemplate', async (event, name: string, text: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.addTradingWarrantyTemplate(name, text)
  })
  safeHandle(
    'pi:updateTradingWarrantyTemplate',
    async (event, id: string, updates: Parameters<typeof db.updateTradingWarrantyTemplate>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateTradingWarrantyTemplate(id, updates)
    }
  )
  safeHandle('pi:deleteTradingWarrantyTemplate', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteTradingWarrantyTemplate(id)
  })
  safeHandle('pi:reorderTradingWarrantyTemplates', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderTradingWarrantyTemplates(ids)
  })

  // Trading Custom Texts
  safeHandle('pi:getTradingCustomTexts', (event) => {
    requireSession(event)
    return db.getTradingCustomTexts()
  })
  safeHandle('pi:addTradingCustomText', async (event, name: string, text: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.addTradingCustomText(name, text)
  })
  safeHandle(
    'pi:updateTradingCustomText',
    async (event, id: string, updates: Parameters<typeof db.updateTradingCustomText>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateTradingCustomText(id, updates)
    }
  )
  safeHandle('pi:deleteTradingCustomText', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteTradingCustomText(id)
  })
  safeHandle('pi:reorderTradingCustomTexts', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderTradingCustomTexts(ids)
  })

  // Premium Text Templates (NCB / UPCC)
  safeHandle('premium:getTextTemplates', (event, type: string | undefined) => {
    requireSession(event)
    return db.getPremiumTextTemplates(type)
  })
  safeHandle(
    'premium:addTextTemplate',
    async (event, data: Parameters<typeof db.addPremiumTextTemplate>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPremiumTextTemplate(data)
    }
  )
  safeHandle(
    'premium:updateTextTemplate',
    async (event, id: string, updates: Parameters<typeof db.updatePremiumTextTemplate>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePremiumTextTemplate(id, updates)
    }
  )
  safeHandle('premium:deleteTextTemplate', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePremiumTextTemplate(id)
  })
  safeHandle('premium:reorderTextTemplates', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPremiumTextTemplates(ids)
  })
  safeHandle('premium:setTextTemplateDefault', async (event, id: string, isDefault: boolean) => {
    await requirePermission(event, 'quotations:settings')
    return db.setPremiumTextTemplateDefault(id, isDefault)
  })

  // P&I Section Texts
  safeHandle('pi:getSectionTexts', (event) => {
    requireSession(event)
    return db.getPISectionTexts()
  })
  safeHandle(
    'pi:setSectionTexts',
    async (event, texts: Parameters<typeof db.setPISectionTexts>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.setPISectionTexts(texts)
    }
  )

  // Instalment Defaults & Logo
  safeHandle('pi:getInstalmentDefaults', (event) => {
    requireSession(event)
    return db.getInstalmentDefaults()
  })
  safeHandle('pi:setInstalmentDefaults', async (event, defaults: InstalmentDefaults) => {
    await requirePermission(event, 'quotations:settings')
    return db.setInstalmentDefaults(defaults)
  })
  safeHandle('pi:getQuotationLogoPath', (event) => {
    requireSession(event)
    return db.getQuotationLogoPath()
  })
  safeHandle('pi:setQuotationLogoPath', async (event, path: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.setQuotationLogoPath(path)
  })

  // P&I Sanctions Versions
  safeHandle('pi:getSanctionsVersions', (event) => {
    requireSession(event)
    return db.getPISanctionsVersions()
  })
  safeHandle(
    'pi:addSanctionsVersion',
    async (event, data: Parameters<typeof db.addPISanctionsVersion>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPISanctionsVersion(data)
    }
  )
  safeHandle(
    'pi:updateSanctionsVersion',
    async (event, id: string, updates: Parameters<typeof db.updatePISanctionsVersion>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePISanctionsVersion(id, updates)
    }
  )
  safeHandle('pi:deleteSanctionsVersion', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePISanctionsVersion(id)
  })
  safeHandle('pi:reorderSanctionsVersions', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPISanctionsVersions(orderedIds)
  })

  // Vessel Insurance Policies (imported)
  safeHandle('vessels:getInsurancePolicies', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselInsurancePolicies(vesselId)
  })

  // Classification Societies
  safeHandle('db:getClassificationSocieties', (event) => {
    requireSession(event)
    return db.getClassificationSocieties()
  })
  safeHandle(
    'db:addClassificationSociety',
    async (event, cs: Omit<ClassificationSociety, 'id'>) => {
      await requirePermission(event, 'admin:settings')
      return db.addClassificationSociety(cs)
    }
  )
  safeHandle(
    'db:updateClassificationSociety',
    async (event, id: string, updates: Partial<ClassificationSociety>) => {
      await requirePermission(event, 'admin:settings')
      return db.updateClassificationSociety(id, updates)
    }
  )
  safeHandle('db:deleteClassificationSociety', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteClassificationSociety(id)
  })
  safeHandle('db:reorderClassificationSocieties', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderClassificationSocieties(ids)
  })
  safeHandle('vessels:getClassifications', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselClassifications(vesselId)
  })
  safeHandle('vessels:setClassifications', async (event, vesselId: string, csIds: string[]) => {
    const user = await requirePermission(event, 'vessels:edit')
    try {
      // Get old classification names for audit
      const oldIds = await db.getVesselClassifications(vesselId)
      const allCs = await db.getClassificationSocieties()
      const csMap = new Map(allCs.map((c) => [c.id, c.abbreviation || c.name]))
      const oldNames = (Array.isArray(oldIds) ? oldIds : [])
        .map(
          (c: VesselClassification | string) =>
            csMap.get(typeof c === 'string' ? c : c.classificationSocietyId) || '?'
        )
        .join(', ')
      const newNames = (csIds as string[]).map((id: string) => csMap.get(id) || '?').join(', ')
      if (oldNames !== newNames) {
        db.addVesselAuditEntry(
          vesselId,
          'Classification',
          oldNames || null,
          newNames || null,
          user.username
        ).catch(() => {})
      }
    } catch {
      /* do not block */
    }
    return db.setVesselClassifications(vesselId, csIds)
  })

  // Vessel Types
  safeHandle('db:getVesselTypes', (event) => {
    requireSession(event)
    return db.getVesselTypes()
  })
  safeHandle('db:addVesselType', async (event, vt: Omit<VesselType, 'id'>) => {
    await requirePermission(event, 'admin:settings')
    return db.addVesselType(vt)
  })
  safeHandle('db:updateVesselType', async (event, id: string, updates: Partial<VesselType>) => {
    await requirePermission(event, 'admin:settings')
    return db.updateVesselType(id, updates)
  })
  safeHandle('db:deleteVesselType', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteVesselType(id)
  })
  safeHandle('db:reorderVesselTypes', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderVesselTypes(ids)
  })

  // Vessel Audit Log
  safeHandle('vessels:getAuditLog', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselAuditLog(vesselId)
  })

  // Policy Type Characteristics
  safeHandle('db:getPolicyTypeCharacteristics', (event, policyTypeId: string | undefined) => {
    requireSession(event)
    return db.getPolicyTypeCharacteristics(policyTypeId)
  })
  safeHandle(
    'db:addPolicyTypeCharacteristic',
    async (event, c: Omit<PolicyTypeCharacteristic, 'id'>) => {
      await requirePermission(event, 'admin:settings')
      return db.addPolicyTypeCharacteristic(c)
    }
  )
  safeHandle(
    'db:updatePolicyTypeCharacteristic',
    async (event, id: string, updates: Partial<PolicyTypeCharacteristic>) => {
      await requirePermission(event, 'admin:settings')
      return db.updatePolicyTypeCharacteristic(id, updates)
    }
  )
  safeHandle('db:deletePolicyTypeCharacteristic', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deletePolicyTypeCharacteristic(id)
  })
  safeHandle('db:reorderPolicyTypeCharacteristics', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderPolicyTypeCharacteristics(ids)
  })

  // Policy Type Conditions
  safeHandle('db:getPolicyTypeConditions', (event, policyTypeId: string | undefined) => {
    requireSession(event)
    return db.getPolicyTypeConditions(policyTypeId)
  })
  safeHandle('db:addPolicyTypeCondition', async (event, c: Omit<PolicyTypeCondition, 'id'>) => {
    await requirePermission(event, 'admin:settings')
    return db.addPolicyTypeCondition(c)
  })
  safeHandle(
    'db:updatePolicyTypeCondition',
    async (event, id: string, updates: Partial<PolicyTypeCondition>) => {
      await requirePermission(event, 'admin:settings')
      return db.updatePolicyTypeCondition(id, updates)
    }
  )
  safeHandle('db:deletePolicyTypeCondition', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deletePolicyTypeCondition(id)
  })

  // Vessel Dynamic Policies
  safeHandle('vessels:getDynamicPolicies', async (event, vesselId: string) => {
    requireSession(event)
    // The list still opens when this fails
    const typed = await db.refreshPolicyRecords(vesselId).catch((e) => {
      console.error('[policy records] not brought up to date:', e)
      return {} as Record<string, string[]>
    })
    return (await db.getVesselDynamicPolicies(vesselId)).map((p) =>
      typed[p.id] ? { ...p, typedFields: typed[p.id] } : p
    )
  })
  safeHandle('vessels:getAllDynamicPolicies', (event) => {
    requireSession(event)
    return db.getAllVesselDynamicPolicies()
  })
  safeHandle('policies:getList', (event) => {
    requireSession(event)
    return db.getPoliciesList()
  })
  safeHandle('policies:getVesselRecords', (event) => {
    requireSession(event)
    return db.getVesselPolicyRecordsList()
  })
  safeHandle(
    'vessels:addDynamicPolicy',
    async (
      event,
      policy: Omit<
        VesselDynamicPolicy,
        | 'id'
        | 'createdAt'
        | 'updatedAt'
        | 'policyTypeName'
        | 'conditionName'
        | 'brokerName'
        | 'customerName'
        | 'values'
      > & { id?: string }
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const result = await db.addVesselDynamicPolicy(policy)
      const [vPolRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM vessels WHERE id = ?',
        [policy.vesselId]
      )
      const vPolName = vPolRows[0]?.name || policy.vesselId
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Policies',
        entityType: 'policy',
        entityId: result || policy.id,
        entityName: vPolName,
        details: `Created policy for vessel ${vPolName}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle(
    'vessels:updateDynamicPolicy',
    async (event, id: string, updates: Partial<VesselDynamicPolicy>) => {
      await requirePermission(event, 'policies:manage')
      return db.updateVesselDynamicPolicy(id, updates)
    }
  )
  safeHandle('policies:getCancelReasons', (event) => {
    requireSession(event)
    return db.getCancelReasons()
  })
  // What the reinsurer of a war policy still has to be told
  safeHandle('reinsurerNotice:list', (event, vesselId: string) => {
    requireSession(event)
    return openNotices(db.pool!, String(vesselId))
  })
  safeHandle('reinsurerNotice:setTold', async (event, id: string, on: string | null) => {
    const user = await requirePermission(event, 'policies:manage')
    if (on !== null && !/^\d{4}-\d\d-\d\d$/.test(String(on))) throw new Error('Enter the date')
    const n = await setNoticeTold(db.pool!, String(id), on, user.username)
    const what = n.kind === 'cancelled' ? 'cancellation' : `endorsement No. ${n.ref}`
    db.addVesselAuditEntry(
      n.vesselId,
      'Reinsurer',
      null,
      `${n.policyNumber || 'War policy'}: ${on ? 'told of the' : 'not told yet of the'} ${what}`,
      user.username
    ).catch(() => {})
  })
  // Left active until their own broker or client cancels; null = they stay in force. `note` is
  // added to their notes, or taken out again when they wait after all (Undo)
  safeHandle(
    'vessels:setPoliciesWaiting',
    async (event, ids: string[], waiting: PolicyWaiting | null, note?: string) => {
      const user = await requirePermission(event, 'policies:manage')
      const list = (Array.isArray(ids) ? ids : []).map(String)
      if (waiting && !/^\d{4}-\d\d-\d\d$/.test(waiting.since || ''))
        throw new Error('Enter the date')
      if (waiting) {
        await markWaiting(db.pool!, list, { ...waiting, reason: String(waiting.reason || '') })
        if (note) await takeNoteOut(db.pool!, list, note)
      } else await clearWaiting(db.pool!, list, note)
      for (const p of await labelsOf(db.pool!, list))
        db.addVesselAuditEntry(
          p.vesselId,
          'Policy',
          null,
          waiting
            ? `${p.label}: stays active until its broker or client cancels (${waiting.reason})`
            : `${p.label}: ${note || 'no longer waiting for its broker or client'}`,
          user.username
        ).catch(() => {})
    }
  )
  // A cancellation, a sale or a deletion made by mistake (mysql/policyUndo.ts)
  safeHandle(
    'policyUndo:preview',
    async (event, target: UndoTarget, sent: Record<string, boolean>) => {
      const user = await requirePermission(event, 'policies:manage')
      return undoPreview(db.pool!, user, target || {}, sent || {})
    }
  )
  safeHandle(
    'policyUndo:restore',
    async (
      event,
      target: UndoTarget,
      opts: { sent: Record<string, boolean>; reason: string; quick?: boolean }
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      if (target?.logId) await requirePermission(event, 'vessels:edit')
      const reason = String(opts?.reason || '')
        .trim()
        .slice(0, 500)
      const { lines, label, files, ...result } = await undoNow(db.pool!, user, target || {}, {
        sent: opts?.sent || {},
        reason,
        quick: opts?.quick
      })
      // The endorsement was never sent: its files go to the Recycle Bin (a network folder has none)
      const filesLeft: string[] = []
      for (const stored of files) {
        const path = normalize(resolveFilePath(stored))
        if (!existsSync(path)) continue
        try {
          await shell.trashItem(path)
        } catch {
          try {
            unlinkSync(path)
          } catch {
            filesLeft.push(path)
          }
        }
      }
      const details = `${lines.join('. ')}.${reason ? ` Reason: ${reason}` : ''}`
      db.addVesselAuditEntry(
        result.vesselId,
        target.logId ? 'Sale undone' : 'Policy put back in force',
        null,
        details,
        user.username
      ).catch(() => {})
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UNDO',
        module: 'Policies',
        entityType: target.logId ? 'vessel' : 'policy',
        entityId: target.recordId || target.docId || result.vesselId,
        entityName: label,
        details
      }).catch(() => {})
      return { ...result, filesLeft }
    }
  )
  safeHandle('policyUndo:lastSale', (event, vesselId: string) =>
    lastSale(db.pool!, requireSession(event), String(vesselId))
  )
  safeHandle('policyUndo:deleted', async (event, vesselId: string) => {
    await requirePermission(event, 'policies:manage')
    return deletedPolicies(db.pool!, String(vesselId))
  })
  safeHandle('policyUndo:restoreDeleted', async (event, id: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const r = await restoreDeleted(db.pool!, String(id), user.username)
    db.addVesselAuditEntry(r.vesselId, 'Policy restored', null, r.label, user.username).catch(
      () => {}
    )
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'RESTORE',
      module: 'Policies',
      entityType: 'policy',
      entityId: r.recordId,
      entityName: r.label,
      details: 'Restored a deleted policy'
    }).catch(() => {})
    return r
  })
  safeHandle('vessels:getPolicyForCancel', async (event, id: string) => {
    await requirePermission(event, 'policies:manage')
    const [policy] = await db.getVesselSalePolicies('', id)
    if (!policy) throw new Error('The policy was not found')
    return policy
  })
  safeHandle(
    'vessels:cancelDynamicPolicy',
    async (
      event,
      id: string,
      data: { effectiveDate: string; reason: string; note: string; waiting?: string[] }
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.effectiveDate || ''))
        throw new Error('Enter the cancellation date')
      const reason = String(data.reason || '')
        .trim()
        .slice(0, 255)
      const [own] = await labelsOf(db.pool!, [String(id)])
      if (!own) throw new Error('The policy was not found')
      const { vesselId, label } = await loggedOnVessel(
        db.pool!,
        'cancel',
        own.vesselId,
        own.label,
        user,
        async () => {
          const done = await db.cancelVesselPolicyRecord(id, data.note, data.effectiveDate, reason)
          await markWaiting(db.pool!, (data.waiting || []).map(String), {
            since: data.effectiveDate,
            reason
          })
          return done
        }
      )
      db.addVesselAuditEntry(
        vesselId,
        'Policy Cancelled',
        null,
        `${label}: ${data.note}`,
        user.username
      ).catch(() => {})
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Policies',
        entityType: 'policy',
        entityId: id,
        entityName: label,
        details: `Cancelled effective ${data.effectiveDate}${data.reason ? `: ${data.reason}` : ''}`
      }).catch(() => {})
    }
  )
  safeHandle(
    'vessels:changeDynamicPolicyStatuses',
    async (event, changes: PolicyStatusChange[], undo?: boolean) => {
      const user = await requirePermission(event, 'policies:manage')
      // Cancelled only by a cancellation, which keeps what it changed
      const allowed = ['active', 'expired', 'inactive']
      if (!Array.isArray(changes) || changes.some((c) => !allowed.includes(c.to)))
        throw new Error('Unknown policy status')
      const done = await db.changeVesselPolicyStatuses(changes)
      for (const d of done) {
        const what = undo ? 'Policy Status (undone)' : 'Policy Status'
        db.addVesselAuditEntry(
          d.vesselId,
          what,
          `${d.label}: ${d.from}`,
          `${d.label}: ${d.to}`,
          user.username
        ).catch(() => {})
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Policies',
          entityType: 'policy',
          entityId: d.id,
          entityName: d.label,
          details: `${what}: ${d.from} to ${d.to}`
        }).catch(() => {})
      }
      return done.map((d) => d.id)
    }
  )
  safeHandle(
    'vessels:setDynamicPolicyField',
    async (
      event,
      id: string,
      field: string,
      from: string | number | null,
      to: string | number | null,
      undo?: boolean
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const { vesselId, policy, label } = await db.setVesselPolicyField(id, field, from, to)
      const shown = (v: string | number | null): string => displayDates(String(v ?? '')) || '-'
      const what = undo ? 'Policy Edited (undone)' : 'Policy Edited'
      db.addVesselAuditEntry(
        vesselId,
        what,
        `${policy}, ${label}: ${shown(from)}`,
        `${policy}, ${label}: ${shown(to)}`,
        user.username
      ).catch(() => {})
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Policies',
        entityType: 'policy',
        entityId: id,
        entityName: policy,
        details: `${what}: ${label} from ${shown(from)} to ${shown(to)}`
      }).catch(() => {})
    }
  )
  safeHandle('vessels:deleteDynamicPolicy', async (event, id: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const [polDelRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT vdp.id, v.name AS vesselName FROM vessel_dynamic_policies vdp LEFT JOIN vessels v ON vdp.vessel_id = v.id WHERE vdp.id = ?',
      [id]
    )
    const polVesselName = polDelRows[0]?.vesselName || id
    const [own] = await labelsOf(db.pool!, [String(id)])
    if (!own) throw new Error('The policy was deleted already')
    await loggedDeletion(db.pool!, String(id), own.vesselId, own.label, user, () =>
      db.deleteVesselDynamicPolicy(id)
    )
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Policies',
      entityType: 'policy',
      entityId: id,
      entityName: polVesselName,
      details: `Deleted policy for vessel ${polVesselName}`
    }).catch(() => {})
  })
  safeHandle(
    'vessels:setDynamicPolicyValues',
    async (
      event,
      policyId: string,
      values: Omit<VesselPolicyValue, 'id' | 'policyId' | 'characteristicName' | 'fieldType'>[]
    ) => {
      await requirePermission(event, 'policies:manage')
      return db.setVesselPolicyValues(policyId, values)
    }
  )

  // Banks
  safeHandle('bank:getAll', (event) => {
    requireSession(event)
    return db.getBanks()
  })
  safeHandle('bank:add', async (event, name: string, details: string) => {
    await requirePermission(event, 'admin:settings')
    return db.addBank(name, details)
  })
  safeHandle(
    'bank:update',
    async (event, id: string, updates: Parameters<typeof db.updateBank>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateBank(id, updates)
    }
  )
  safeHandle('bank:delete', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteBank(id)
  })
  safeHandle('bank:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderBanks(ids)
  })

  // Commission defaults & overrides
  safeHandle('commission:getDefaults', (event) => {
    requireSession(event)
    return db.getCommissionDefaults()
  })
  safeHandle(
    'commission:setDefault',
    async (event, policyTypeId: string, commissionPercent: number) => {
      await requirePermission(event, 'admin:settings')
      return db.setCommissionDefault(policyTypeId, commissionPercent)
    }
  )
  safeHandle('commission:getOverrides', (event, entityId?: string | null) => {
    requireSession(event)
    return db.getEntityCommissionOverrides(entityId || undefined)
  })
  safeHandle(
    'commission:setOverride',
    async (event, entityId: string, policyTypeId: string, commissionPercent: number) => {
      await requirePermission(event, 'admin:settings')
      return db.setEntityCommissionOverride(entityId, policyTypeId, commissionPercent)
    }
  )
  safeHandle('commission:deleteOverride', async (event, entityId: string, policyTypeId: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteEntityCommissionOverride(entityId, policyTypeId)
  })
  safeHandle('commission:resolve', (event, entityId: string | null, policyTypeId: string) => {
    requireSession(event)
    return db.resolveCommission(entityId, policyTypeId)
  })

  // Policy Document methods
  safeHandle('policy:getById', (event, id: string) => {
    requireSession(event)
    return db.getPolicyDocumentById(id)
  })
  // Policy folders (policyFolder.ts): stored canonical, resolved for this PC on use
  safeHandle('policy:getVesselFolders', async (event, vesselIds: string[]) => {
    requireSession(event)
    const folders = await db.getVesselPolicyFolders(Array.isArray(vesselIds) ? vesselIds : [])
    return Object.fromEntries(
      Object.entries(folders).map(([id, f]) => [id, policyBaseFolder(resolveFilePath(f))])
    )
  })
  // The folders remembered for a vessel, on its page
  const vesselFolderKind = (kind: unknown): VesselFolderKind => {
    if (kind !== 'documents' && kind !== 'policies') throw new Error('Unknown folder')
    return kind
  }
  // The documents folder is the one of this year's policy, the policy folder the vessel's own
  const vesselFoldersNow = async (
    vesselId: string
  ): Promise<Record<VesselFolderKind, string | null>> => {
    const kept = await db.getVesselFolders(vesselId)
    return {
      documents: (await documentsPlace(vesselId, kept.documents)).folder,
      policies: kept.policies && policyBaseFolder(kept.policies)
    }
  }
  safeHandle('vessel:getFolders', async (event, vesselId: string): Promise<VesselFolders> => {
    requireSession(event)
    const stored = await vesselFoldersNow(vesselId)
    const seen = (f: string | null): VesselFolders[VesselFolderKind] => {
      const folder = f ? normalize(resolveFilePath(f)) : null
      const above = folder && vesselFolderOf(folder)
      return {
        folder,
        exists: !!folder && existsSync(folder),
        willBeMade: !!above && existsSync(above)
      }
    }
    return { documents: seen(stored.documents), policies: seen(stored.policies) }
  })
  safeHandle('vessel:setFolder', async (event, vesselId: string, which: string, dir: string) => {
    const kind = vesselFolderKind(which)
    const user = await requirePermission(
      event,
      kind === 'documents' ? 'documents:upload' : 'policies:manage'
    )
    await setVesselFolder(vesselId, kind, dir, user.username)
  })
  /** `onlyEmpty` leaves a folder that is set as it is; true = changed */
  const setVesselFolder = async (
    vesselId: string,
    kind: VesselFolderKind,
    dir: string,
    username: string,
    onlyEmpty = false
  ): Promise<boolean> => {
    if (typeof dir !== 'string' || !dir.trim()) throw new Error('Choose a folder')
    if (!existsSync(resolveFilePath(dir))) throw new Error(`The folder ${dir} was not found`)
    const old = await db.getVesselFolders(vesselId)
    if (onlyEmpty && old[kind]) return false
    const place = kind === 'documents' ? (await documentsPlace(vesselId, null, dir)).folder : null
    const folder = canonicalizeFilePath(place || policyBaseFolder(dir))
    if (old[kind] === folder) return false
    if (kind === 'documents') {
      await db.setVesselDocumentsFolder(vesselId, folder)
      await shareVesselFolder(vesselId, folder)
    } else await db.setVesselPolicyFolder(vesselId, folder)
    db.addVesselAuditEntry(
      vesselId,
      kind === 'documents' ? 'Documents folder' : 'Policy folder',
      old[kind],
      folder,
      username
    ).catch(() => {})
    return true
  }
  // The folders of all vessels in one go: found, looked at by the user, then set one by one
  safeHandle('vesselFolders:list', async (event) => {
    await requirePermission(event, 'policies:manage')
    await requirePermission(event, 'documents:upload')
    return foldersToSet(db.pool!, resolveFilePath)
  })
  safeHandle('vesselFolders:search', async (event, vesselIds: string[]) => {
    await requirePermission(event, 'policies:manage')
    await requirePermission(event, 'documents:upload')
    const ids = (Array.isArray(vesselIds) ? vesselIds : []).map(String)
    return searchVesselFolders(db.pool!, ids, resolveFilePath, canonicalizeFilePath)
  })
  safeHandle('vesselFolders:save', async (event, vesselId: string, dir: string) => {
    const user = await requirePermission(event, 'policies:manage')
    await requirePermission(event, 'documents:upload')
    // The policies first: with the documents a folder named like the vessel would set both
    const policies = await setVesselFolder(vesselId, 'policies', dir, user.username, true)
    const documents = await setVesselFolder(vesselId, 'documents', dir, user.username, true)
    return policies || documents
  })
  safeHandle('vessel:openFolder', async (event, vesselId: string, which: string) => {
    requireSession(event)
    const stored = (await vesselFoldersNow(vesselId))[vesselFolderKind(which)]
    if (!stored) throw new Error('No folder is set')
    const folder = normalize(resolveFilePath(stored))
    if (!existsSync(folder))
      throw new Error(`The folder ${folder} was not found: it was moved, renamed or is offline`)
    const err = await shell.openPath(folder)
    if (err) throw new Error(err)
  })
  // A vessel without a folder yet: the one with its name, else its client's folder to make it in
  safeHandle(
    'vessel:folderIdeas',
    async (event, q: VesselFolderQuestion): Promise<VesselFolderIdeas> => {
      requireSession(event)
      const name = String(q?.name || '').trim()
      const local = (p: string): string => normalize(resolveFilePath(p))
      const [uses, related] = await Promise.all([
        db.getVesselFolderUses(),
        db.getRelatedVesselIds(
          q?.vesselId || null,
          Array.isArray(q?.entityIds) ? q.entityIds.map(String) : [],
          q?.fleetId || null
        )
      ])
      const clients = clientFolders(uses)
      const all = [...new Set([...clients.values()].map(local))]
      const root = commonRoot(all)
      const matches = await findVesselFolders(name, all, root)
      return {
        matches: matches.slice(0, 5),
        // One relation too many (a bank, a large manager) would list half the clients
        createIn: relatedClientFolders(clients, related, local).slice(0, 2),
        folderName: vesselFolderName(name)
      }
    }
  )
  safeHandle('vessel:createFolder', async (event, parent: string, name: string) => {
    await requirePermission(event, 'policies:manage', 'documents:upload', 'vessels:create')
    const folderName = vesselFolderName(String(name || ''))
    if (!folderName) throw new Error('The vessel has no name yet')
    if (typeof parent !== 'string' || !parent.trim()) throw new Error('Choose a folder')
    const dir = normalize(resolveFilePath(parent.trim()))
    if (!existsSync(dir)) throw new Error(`The folder ${dir} was not found`)
    // The vessel's own folder was picked, or it is there already
    if (isVesselFolderName(basename(dir), name)) return dir
    const there = readdirSync(dir, { withFileTypes: true }).find(
      (e) => e.isDirectory() && isVesselFolderName(e.name, name)
    )
    if (there) return join(dir, there.name)
    const folder = join(dir, folderName)
    mkdirSync(folder)
    return folder
  })
  const folderYear = (year: unknown): number =>
    Number.isInteger(year) && Number(year) >= 1950 && Number(year) <= 2100
      ? Number(year)
      : new Date().getFullYear()
  // The year folder the conversion would use (nothing is created): shown in the converter.
  // `year` = the policy's start year, `chosen` = the user's answer to askYears
  safeHandle('policy:previewFolder', (event, base: string, year: number, chosen?: number) => {
    requireSession(event)
    if (typeof base !== 'string' || !base.trim()) throw new Error('Choose a folder')
    const vesselFolder = policyBaseFolder(resolveFilePath(base))
    const start = folderYear(year)
    return {
      ...findYearFolder(vesselFolder, chosen ? folderYear(chosen) : start),
      askYears: yearsToAsk(vesselFolder, start, localTodayISO())
    }
  })
  safeHandle(
    'policy:setExportFolder',
    async (event, policyId: string, base: string, year: number) => {
      await requirePermission(event, 'quotations:edit', 'policies:manage')
      if (typeof base !== 'string' || !base.trim()) throw new Error('Choose a folder')
      const vesselFolder = policyBaseFolder(resolveFilePath(base))
      const folder = prepareYearFolder(vesselFolder, folderYear(year))
      await db.setPolicyExportFolder(
        policyId,
        canonicalizeFilePath(folder),
        canonicalizeFilePath(vesselFolder)
      )
      return { folder }
    }
  )
  const writeExport = (folder: string, fileName: string, data: Uint8Array): string => {
    try {
      return writeIntoFolder(exportFolderFor(folder, fileName), fileName, data)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
        throw new Error(
          `${basename(fileName)} could not be saved in ${folder}: the folder is read-only or the file is open in another program.`,
          { cause: err }
        )
      throw err
    }
  }
  // Saves an export into the policy's folder without asking. saved: false = no folder (or it
  // cannot be reached): the renderer asks where to save instead
  safeHandle(
    'policy:writeExportFile',
    async (event, policyId: string, data: Uint8Array, fileName: string) => {
      requireSession(event)
      const stored = await db.getPolicyExportFolder(policyId)
      if (!stored) return { saved: false, reason: 'none' }
      const folder = normalize(resolveFilePath(stored))
      if (!existsSync(folder)) return { saved: false, reason: 'missing', folder }
      return { saved: true, filePath: writeExport(folder, fileName, data) }
    }
  )
  // Export All: every document into the policy's folder. No folder (or it cannot be reached) =
  // one is chosen, once for all of them
  safeHandle(
    'policy:writeExportFiles',
    async (event, policyId: string, files: { fileName: string; data: Uint8Array }[]) => {
      requireSession(event)
      const stored = await db.getPolicyExportFolder(policyId)
      let folder = stored ? normalize(resolveFilePath(stored)) : ''
      if (!folder || !existsSync(folder)) {
        const picked = await dialog.showOpenDialog({
          title: 'Choose the folder for the documents',
          properties: ['openDirectory', 'createDirectory']
        })
        if (picked.canceled || !picked.filePaths[0]) return { saved: false }
        folder = picked.filePaths[0]
      }
      for (const f of files) writeExport(folder, f.fileName, f.data)
      return { saved: true, folder }
    }
  )
  safeHandle('policy:openFolder', async (event, policyId: string) => {
    requireSession(event)
    const stored = await db.getPolicyExportFolder(policyId)
    if (!stored) throw new Error('This policy has no folder')
    const folder = normalize(resolveFilePath(stored))
    if (!existsSync(folder))
      throw new Error(`The folder ${folder} was not found: it was moved, renamed or is offline`)
    const err = await shell.openPath(folder)
    if (err) throw new Error(err)
  })
  safeHandle('policy:getInstalments', (event, policyId: string) => {
    requireSession(event)
    return db.getPolicyInstalments(policyId)
  })
  safeHandle('policy:getAddresses', (event, policyId: string) => {
    requireSession(event)
    return db.getPolicyAddresses(policyId)
  })
  safeHandle('policy:getForQuotation', (event, quotationId: string) => {
    requireSession(event)
    return db.getPoliciesForQuotation(quotationId)
  })
  safeHandle('policy:getConvertedVesselIds', (event, quotationId: string) => {
    requireSession(event)
    return db.getConvertedVesselIdsForQuotation(quotationId)
  })
  safeHandle('policy:getBlueCards', (event, policyId: string) => {
    requireSession(event)
    return db.getPolicyBlueCards(policyId)
  })
  safeHandle('policy:getRevisions', (event, policyNumber: string) => {
    requireSession(event)
    return db.getPolicyRevisions(policyNumber)
  })
  safeHandle(
    'policy:issueBlueCards',
    async (
      event,
      policyId: string,
      cards: PolicyBlueCardInput[],
      before?: BlueCardVessel | null
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const numbers = await db.issuePolicyBlueCards(policyId, cards, before)
      for (const [i, number] of numbers.entries())
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'CREATE',
          module: 'Policies',
          entityType: 'blue_card',
          entityId: policyId,
          entityName: number,
          details: `Issued blue card ${number}${cards[i].replacesIds?.length ? ' (cancels and replaces the one before)' : ''}`
        }).catch(() => {})
      return numbers
    }
  )
  safeHandle(
    'policy:updateBlueCard',
    async (event, id: string, data: Parameters<typeof db.updatePolicyBlueCard>[1]) => {
      await requirePermission(event, 'policies:manage')
      return db.updatePolicyBlueCard(id, data)
    }
  )
  safeHandle(
    'policy:convertFromQuotation',
    async (
      event,
      quotationId: string,
      options: Omit<Parameters<typeof db.convertQuotationToPolicy>[1], 'createdBy'>
    ) => {
      // Same gate as the Convert to Policy action in the quotation editor
      const session = await requirePermission(event, 'quotations:edit', 'policies:manage')
      // The converter's sanctions check: this quotation's, recent, and clear or overridden
      const { screeningId, ...convertOptions } = options as typeof options & {
        screeningId?: string
      }
      const screening = screeningId ? await db.getScreening(screeningId) : null
      if (
        !screening ||
        screening.contextType !== 'quotation' ||
        screening.contextId !== quotationId ||
        screening.trigger !== 'conversion' ||
        Date.now() - new Date(screening.createdAt).getTime() > 6 * 3600_000
      )
        throw new Error('Run the sanctions check in the last step before creating the policy')
      if (!screeningAllows(screening))
        throw new Error(
          screening.outcome === 'MATCH'
            ? 'A party is confirmed sanctioned: the policy cannot be created unless the decision is reversed in the Compliance Center'
            : screening.outcome === 'ERROR'
              ? 'Some parties could not be checked: check again, or go ahead with a reason'
              : 'The sanctions check found possible matches: review them, or go ahead with a reason'
        )
      const result = await db.convertQuotationToPolicy(quotationId, {
        ...convertOptions,
        createdBy: session.id,
        createdByName: session.username,
        screenedParties: screening.parties
      })
      if (Array.isArray(result))
        await db
          .setPoliciesScreening(
            result.map((p) => p.id),
            screening.id
          )
          .catch(() => {})
      // Notify quotation creator about conversion
      try {
        const [qRows] = await db.pool!.query<RowDataPacket[]>(
          'SELECT created_by, reference_number FROM quotations WHERE id = ?',
          [quotationId]
        )
        const q = qRows[0]
        const refLabel = q?.reference_number || ''
        if (q?.created_by && q.created_by !== session.id) {
          await db.notifyUser(
            q.created_by,
            'policy_created',
            `Your quotation ${refLabel} has been converted to a policy`,
            undefined,
            'quotation',
            quotationId
          )
        }
        // Also notify groups subscribed to policy_created
        db.notifyGroupsForEvent(
          'policy_created',
          `Quotation ${refLabel} converted to policy`,
          undefined,
          'quotation',
          quotationId,
          session.id
        ).catch(() => {})
      } catch (err) {
        console.error('Policy conversion notification error:', err)
      }
      return result
    }
  )

  // Bookkeeping writes, not user edits: left out of the activity log
  const QUIET_POLICY_FIELDS = new Set(['exportSnapshot', 'exportedAt', 'quotationBaseline'])
  // A signed policy (in the app or by hand) is locked: changes go through an endorsement or a
  // new revision. Only the bookkeeping the exports write after signing still passes.
  const SIGNED_POLICY_WRITABLE = new Set([
    'exportSnapshot',
    'exportedAt',
    'quotationBaseline',
    'signingPages',
    'signingTotal'
  ])
  const SIGNED_LOCK_MESSAGE =
    'This policy is signed and locked. Change it with an endorsement or a new revision (an administrator can unlock it).'
  const assertPolicyNotSigned = async (policyId: string): Promise<void> => {
    const p = await db.getPolicyDocumentById(String(policyId))
    if (p?.signedAt) throw new Error(SIGNED_LOCK_MESSAGE)
  }
  safeHandle(
    'policy:update',
    async (event, id: string, fields: Parameters<typeof db.updatePolicyDocument>[1]) => {
      const user = await requirePermission(event, 'policies:manage')
      const before = await db.getPolicyDocumentById(id).catch(() => null)
      if (
        before?.signedAt &&
        Object.keys(fields).some((k) => fields[k] !== undefined && !SIGNED_POLICY_WRITABLE.has(k))
      )
        throw new Error(SIGNED_LOCK_MESSAGE)
      const result = await db.updatePolicyDocument(id, fields)
      try {
        const changedKeys = Object.keys(fields).filter((k) => fields[k] !== undefined)
        const policyLabel = fields.policyNumber || before?.policyNumber || id
        // Last-minute changes are made after the number is given: keep what each field was
        const show = (v: unknown): string => {
          if (v == null || v === '') return '(empty)'
          const t = typeof v === 'object' ? JSON.stringify(v) : String(v)
          return t.length > 80 ? `${t.slice(0, 77)}...` : t
        }
        const changes = changedKeys
          .filter((k) => !QUIET_POLICY_FIELDS.has(k))
          .map((k) => {
            const old = before ? (before as unknown as Record<string, unknown>)[k] : undefined
            const now = fields[k]
            if (show(old) === show(now)) return null
            return `${k}: ${show(old)} -> ${show(now)}`
          })
          .filter(Boolean)
        if (changedKeys.every((k) => QUIET_POLICY_FIELDS.has(k))) return result
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Policies',
          entityType: 'policy_document',
          entityId: id,
          entityName: String(policyLabel),
          details: changes.length
            ? `Updated policy: ${changes.join('; ')}`
            : `Updated policy fields: ${changedKeys.join(', ')}`
        }).catch(() => {})
      } catch {
        /* do not block */
      }
      return result
    }
  )
  safeHandle(
    'policy:setInstalments',
    async (event, policyId: string, instalments: Parameters<typeof db.setPolicyInstalments>[1]) => {
      await requirePermission(event, 'policies:manage')
      await assertPolicyNotSigned(policyId)
      return db.setPolicyInstalments(policyId, instalments)
    }
  )
  safeHandle(
    'policy:setAddresses',
    async (event, policyId: string, addresses: Parameters<typeof db.setPolicyAddresses>[1]) => {
      await requirePermission(event, 'policies:manage')
      await assertPolicyNotSigned(policyId)
      return db.setPolicyAddresses(policyId, addresses)
    }
  )
  // The policy's own cover: changed on the policy, the quotation stays as the client received it
  safeHandle('policy:getCover', async (event, policyId: string) => {
    requireSession(event)
    return getPolicyCover(db, String(policyId))
  })
  safeHandle('policy:editCover', async (event, policyId: string, withIds: string[]) => {
    const user = await requirePermission(event, 'policies:manage', 'quotations:edit')
    const others = Array.isArray(withIds) ? withIds.map(String) : []
    const r = await openPolicyCover(db, String(policyId), others, user.id)
    if (r.created)
      for (const id of r.policies) {
        const p = await db.getPolicyDocumentById(id)
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Policies',
          entityType: 'policy_document',
          entityId: id,
          entityName: p?.policyNumber || id,
          details: 'Cover opened for changes on the policy (the quotation stays as it was sent)'
        }).catch(() => {})
      }
    return r.coverId
  })
  safeHandle('policy:resetCover', async (event, policyId: string) => {
    const user = await requirePermission(event, 'policies:manage')
    await dropPolicyCover(db, String(policyId))
    const p = await db.getPolicyDocumentById(String(policyId))
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Policies',
      entityType: 'policy_document',
      entityId: String(policyId),
      entityName: p?.policyNumber || String(policyId),
      details: 'Cover changes dropped: the policy reads its quotation again'
    }).catch(() => {})
    return { success: true }
  })
  safeHandle('policy:getReview', async (event, policyId: string) => {
    requireSession(event)
    return getPolicyReview(db, String(policyId))
  })
  safeHandle('policy:approveReview', async (event, policyId: string, token: string) => {
    const user = await requirePermission(event, 'policies:manage')
    await markPolicyReviewed(db, String(policyId), user.id, String(token))
    const p = await db.getPolicyDocumentById(String(policyId))
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'REVIEW',
      module: 'Policies',
      entityType: 'policy_document',
      entityId: String(policyId),
      entityName: p?.policyNumber || String(policyId),
      details: `Read policy ${p?.policyNumber || ''} again: ready to be printed`
    }).catch(() => {})
    return { success: true }
  })
  safeHandle('policy:setReviewSkipped', async (event, policyId: string, reason: string) => {
    const user = await requirePermission(event, 'policies:manage', 'policies:sign')
    const why = String(reason || '')
      .trim()
      .slice(0, 2000)
    if (why.length < 5) throw new Error('Write the reason for going ahead without a review')
    await skipPolicyReview(db, String(policyId), user.fullName || user.username, why)
    const p = await db.getPolicyDocumentById(String(policyId))
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'OVERRIDE',
      module: 'Policies',
      entityType: 'policy_document',
      entityId: String(policyId),
      entityName: p?.policyNumber || String(policyId),
      details: `Went ahead without a review of policy ${p?.policyNumber || ''}: ${why}`
    }).catch(() => {})
    return { success: true }
  })
  // Who signs the documents (Policy Settings > Signatures). null = not chosen, or gone since
  const documentSigner = async (): Promise<DocumentSigner | null> => {
    const id = await db.getSetting(SIGNER_KEY)
    if (!id) return null
    const [rows] = await db.pool!.query<RowDataPacket[]>(
      "SELECT id, COALESCE(NULLIF(full_name, ''), username) AS name FROM users WHERE id = ?",
      [id]
    )
    return rows[0] ? { id: String(rows[0].id), name: String(rows[0].name) } : null
  }
  safeHandle('policy:getSigner', async (event) => {
    requireSession(event)
    return documentSigner()
  })
  // Someone who can do it is asked, with a link to the record
  safeHandle('help:sendRequest', async (event, req: HelpRequest) => {
    const user = requireSession(event)
    const what = String(req?.what || '')
      .trim()
      .slice(0, 300)
    if (!what) throw new Error('Say what is needed')
    const note = String(req.note || '')
      .trim()
      .slice(0, 1000)
    const title = `${user.fullName || user.username} asks: ${what}`.slice(0, 250)
    const link = [req.linkType || undefined, req.linkId || undefined] as const
    const signer = req.toSigner ? await documentSigner() : null
    if (signer)
      await db.notifyUser(signer.id, 'workflow_action_needed', title, note || undefined, ...link)
    else if (req.permission)
      await db.notifyUsersWithPermission(
        String(req.permission),
        'workflow_action_needed',
        title,
        note || undefined,
        ...link,
        user.id
      )
    else
      for (const id of await db.getAdminIds())
        if (id !== user.id)
          await db.notifyUser(id, 'workflow_action_needed', title, note || undefined, ...link)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'REQUEST',
      module: 'Requests',
      entityType: req.linkType || 'request',
      entityId: req.linkId || '',
      entityName: what,
      details: `Asked for: ${what}${note ? ` (${note})` : ''}`
    }).catch(() => {})
    return { success: true }
  })
  safeHandle('policy:createRevision', async (event, policyId: string) => {
    const session = requireSession(event)
    await requirePermission(event, 'policies:manage')
    return db.createPolicyRevision(policyId, session.id)
  })
  safeHandle('policy:delete', async (event, id: string) => {
    await requirePermission(event, 'policies:manage')
    const p = await db.getPolicyDocumentById(String(id))
    if (p?.signedAt)
      throw new Error(
        'A signed policy cannot be deleted. Cancel it, or ask an administrator to unlock it first.'
      )
    return db.deletePolicyDocument(id)
  })
  // Admin only: a policy signed by mistake goes back to unsigned (reason in the activity log)
  safeHandle('policy:unlockSigned', async (event, policyId: string, reason: string) => {
    const user = requireSession(event)
    if (user.role !== 'admin') throw new Error('Only an administrator can unlock a signed policy')
    const why = String(reason || '').trim()
    if (!why) throw new Error('Give the reason for unlocking')
    const before = await db.getPolicyDocumentById(String(policyId))
    if (!before) throw new Error('Policy not found')
    if (!(await db.unlockSignedPolicy(String(policyId))))
      throw new Error('This policy is not signed')
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UNLOCK',
      module: 'Policies',
      entityType: 'policy_document',
      entityId: String(policyId),
      entityName: before.policyNumber,
      details: `Unlocked signed policy ${before.policyNumber} (was ${before.signedMethod === 'hand' ? 'signed by hand' : 'signed in the app'} by ${before.signedByName || 'unknown'}). Reason: ${why.slice(0, 500)}`
    }).catch(() => {})
    return { success: true }
  })

  safeHandle(
    'policy:findActiveForVessel',
    async (event, vesselId: string, quotationTypeCode: string) => {
      requireSession(event)
      return db.findActivePolicyDocForVessel(vesselId, quotationTypeCode)
    }
  )

  // Renewal quotations: one engine for every Renew button (main/mysql/renewal.ts). A new
  // engine per call: it keeps per-call state.
  safeHandle('renewal:preview', async (event, req: RenewalRequest) => {
    requireSession(event)
    return new RenewalEngine(db).preview(req)
  })

  safeHandle('renewal:create', async (event, req: RenewalRequest) => {
    const user = await requirePermission(event, 'quotations:create')
    const quotationId = await new RenewalEngine(db).create(req, user.id)
    const q = await db.getQuotation(quotationId)
    const n = req.vesselIds?.length || 1
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'RENEW',
      module: 'Quotations',
      details: `Created renewal quotation ${q?.referenceNumber || quotationId} for ${n} vessel${n === 1 ? '' : 's'}`
    })
    if (q?.renewedFromPolicyId)
      db.notifyGroupsForEvent(
        'policy_renewed',
        `Policy ${q.renewedFromPolicyNumber || q.renewedFromPolicyId} renewed`,
        'A renewal quotation has been created',
        'policy',
        q.renewedFromPolicyId,
        user.id
      ).catch(() => {})
    return { quotationId }
  })

  // ── Policy Endorsements ──────────────────────────────────────
  safeHandle('endorsement:list', (event, policyDocId: string) => {
    requireSession(event)
    return db.getEndorsements(policyDocId)
  })
  safeHandle('endorsement:get', (event, id: string) => {
    requireSession(event)
    return db.getEndorsement(id)
  })
  safeHandle('endorsement:nextNumber', (event, policyDocId: string) => {
    requireSession(event)
    return db.getNextEndorsementNumber(policyDocId)
  })
  safeHandle(
    'endorsement:create',
    async (event, data: Omit<Parameters<typeof db.createEndorsement>[0], 'createdBy'>) => {
      const user = await requirePermission(event, 'policies:manage')
      const id = await db.createEndorsement({ ...data, createdBy: user.id })
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Policies',
        entityType: 'endorsement',
        entityId: id,
        entityName: `Endorsement No. ${data.endorsementNumber}`,
        details: `Created endorsement for policy ${data.policyDocId}`
      }).catch(() => {})
      return id
    }
  )
  safeHandle(
    'endorsement:update',
    async (event, id: string, updates: Parameters<typeof db.updateEndorsement>[1]) => {
      await requirePermission(event, 'policies:manage')
      return db.updateEndorsement(id, updates)
    }
  )
  safeHandle('endorsement:delete', async (event, id: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const e = await db.getEndorsement(id)
    if (e?.page && e.signedAt) throw new Error('This endorsement is signed')
    await db.deleteEndorsement(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Policies',
      entityType: 'endorsement',
      entityId: id,
      entityName: e ? `Endorsement No. ${e.endorsementNumber}` : 'Endorsement',
      details: `Deleted endorsement${e?.subject ? ` ${e.subject}` : ''}`
    }).catch(() => {})
  })
  safeHandle('endorsement:getSections', (event, endorsementId: string) => {
    requireSession(event)
    return db.getEndorsementSections(endorsementId)
  })
  safeHandle(
    'endorsement:setSections',
    async (
      event,
      endorsementId: string,
      sections: Parameters<typeof db.setEndorsementSections>[1]
    ) => {
      await requirePermission(event, 'policies:manage')
      return db.setEndorsementSections(endorsementId, sections)
    }
  )
  safeHandle('endorsement:getInstalments', (event, endorsementId: string) => {
    requireSession(event)
    return db.getEndorsementInstalments(endorsementId)
  })
  safeHandle(
    'endorsement:setInstalments',
    async (
      event,
      endorsementId: string,
      instalments: Parameters<typeof db.setEndorsementInstalments>[1]
    ) => {
      await requirePermission(event, 'policies:manage')
      return db.setEndorsementInstalments(endorsementId, instalments)
    }
  )
  safeHandle('endorsement:count', (event, policyDocId: string) => {
    requireSession(event)
    return db.getEndorsementCountForPolicy(policyDocId)
  })
  /** An endorsement naming parties needs a clear (or overridden) sanctions check since its
   *  last change */
  const assertEndorsementScreened = async (e: PolicyEndorsement): Promise<void> => {
    if (!e.screenParties?.length) return
    const [last] = await db.getScreenings('endorsement', [e.id], 1)
    if (
      !screeningAllows(last || null) ||
      new Date(last.createdAt).getTime() < new Date(e.updatedAt).getTime()
    )
      throw new Error('The parties this endorsement names must pass the sanctions check first')
  }
  safeHandle('endorsement:sign', async (event, id: string) => {
    const user = await requirePermission(event, 'policies:sign')
    const e = await db.getEndorsement(id)
    if (e) await assertEndorsementScreened(e)
    await db.updateEndorsement(id, { signedBy: user.id, signedAt: new Date().toISOString() })
    if (e)
      await db
        .noticeSignedEndorsement(e)
        .catch((err) => console.error('Reinsurer notice not made:', err))
  })

  // ── Endorsement Settings ──────────────────────────────────
  safeHandle('endorsement:getTriggerFields', (event) => {
    requireSession(event)
    return db.getEndorsementTriggerFields()
  })
  safeHandle(
    'endorsement:setTriggerFields',
    async (event, fields: Parameters<typeof db.setEndorsementTriggerFields>[0]) => {
      await requirePermission(event, 'admin:setup')
      return db.setEndorsementTriggerFields(fields)
    }
  )
  safeHandle('endorsement:getTemplates', (event) => {
    requireSession(event)
    return db.getEndorsementTemplates()
  })
  safeHandle(
    'endorsement:addTemplate',
    async (event, data: Parameters<typeof db.addEndorsementTemplate>[0]) => {
      await requirePermission(
        event,
        String(data?.sectionKey).startsWith('end_') ? 'policies:manage' : 'admin:setup'
      )
      return db.addEndorsementTemplate(data)
    }
  )
  safeHandle(
    'endorsement:updateTemplate',
    async (event, id: string, updates: Parameters<typeof db.updateEndorsementTemplate>[1]) => {
      await requirePermission(event, 'admin:setup')
      return db.updateEndorsementTemplate(id, updates)
    }
  )
  safeHandle('endorsement:deleteTemplate', async (event, id: string) => {
    await requirePermission(event, 'admin:setup')
    return db.deleteEndorsementTemplate(id)
  })
  safeHandle('endorsement:reorderTemplates', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:setup')
    return db.reorderEndorsementTemplates(ids)
  })
  safeHandle(
    'endorsement:cancelPolicy',
    async (
      event,
      policyDocId: string,
      options: Omit<Parameters<typeof db.cancelPolicy>[1], 'createdBy'> & {
        policyNumber?: string
        waiting?: string[]
      }
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const doc = await db.getPolicyDocumentById(policyDocId)
      if (!doc?.vesselId) throw new Error('Policy not found')
      const endorsementId = await loggedOnVessel(
        db.pool!,
        'cancel',
        doc.vesselId,
        doc.policyNumber || '',
        user,
        async () => {
          const id = await db.cancelPolicy(policyDocId, { ...options, createdBy: user.id })
          await markWaiting(db.pool!, (options.waiting || []).map(String), {
            since: options.effectiveDate,
            reason: options.reason || ''
          })
          return id
        }
      )
      const cancelledNumber =
        options.policyNumber || (await db.getPolicyDocumentById(policyDocId))?.policyNumber
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Policies',
        entityType: 'policy_document',
        entityId: policyDocId,
        entityName: cancelledNumber || policyDocId,
        details: `Cancelled policy effective ${options.effectiveDate}${options.reason ? `: ${options.reason}` : ''}`
      }).catch(() => {})
      return endorsementId
    }
  )

  // ── Signatures ─────────────────────────────────────────────
  safeHandle('signature:get', async (event) => {
    const user = requireSession(event)
    return db.getUserSignature(user.id)
  })
  safeHandle('signature:getForUser', async (event, userId: string) => {
    const me = requireSession(event)
    if (userId !== me.id)
      await requirePermission(event, 'policies:view', 'policies:sign', 'admin:settings')
    const sig = await db.getUserSignature(userId)
    if (sig && sig.imageData) {
      return {
        ...sig,
        imageData: Array.from(
          Buffer.isBuffer(sig.imageData) ? sig.imageData : Buffer.from(sig.imageData)
        )
      }
    }
    return sig
  })
  safeHandle('signature:upload', async (event, imageData: number[], fileName: string) => {
    const user = await requirePermission(event, 'policies:sign')
    const buf = Buffer.from(imageData)
    return db.uploadUserSignature(user.id, buf, fileName)
  })
  safeHandle('signature:uploadForUser', async (event, userId: string, filePath: string) => {
    const me = requireSession(event)
    await requirePermission(event, userId === me.id ? 'policies:sign' : 'admin:settings')
    if (!filePath || !existsSync(filePath)) throw new Error('File not found')
    const buf = readFileSync(filePath)
    const fileName = basename(filePath)
    return db.uploadUserSignature(userId, buf, fileName)
  })
  safeHandle('signature:delete', async (event) => {
    const user = await requirePermission(event, 'policies:sign')
    return db.deleteUserSignature(user.id)
  })
  safeHandle('signature:deleteForUser', async (event, userId: string) => {
    await requirePermission(event, 'admin:users')
    return db.deleteUserSignature(userId)
  })
  safeHandle('signature:getAll', async (event) => {
    requireSession(event)
    return db.getAllUserSignatures()
  })
  safeHandle('policy:sign', async (event, policyId: string) => {
    const user = await requirePermission(event, 'policies:sign')
    // Verify user has a signature uploaded
    const sig = await db.getUserSignature(user.id)
    if (!sig) throw new Error('No signature uploaded. Please upload your signature first.')
    await assertPolicyReviewed(db, String(policyId))
    const policyNumber = String((await db.getPolicyDocumentById(policyId))?.policyNumber || '')
    if (policyNumber.startsWith('POL-DRAFT-'))
      throw new Error('Assign the policy number before signing')
    await db.assertPolicyDeclared(String(policyId))
    await db.signPolicy(policyId, user.id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'SIGN',
      module: 'Policies',
      entityType: 'policy',
      entityId: policyId,
      details: `Signed policy ${policyNumber}`
    }).catch(() => {})
    return { success: true, policyNumber }
  })
  safeHandle(
    'policy:numberOptions',
    async (event, policyId: string): Promise<PolicyNumberOptions> => {
      await requirePermission(event, 'policies:manage')
      const p = await db.getPolicyToNumber(String(policyId))
      return { register: !!(await db.getSetting(POLICY_REGISTRY_KEY)), typed: p?.typed || null }
    }
  )
  // The real policy number, given before signing (the office reviews the numbered policy, then
  // it is signed). `own` = typed by the user, else the register gives it
  safeHandle('policy:assignNumber', async (event, policyId: string, own?: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const before = await db.getPolicyDocumentById(policyId)
    if (!before) throw new Error('Policy not found')
    if (before.status !== 'active') throw new Error('Only an active policy can get a number')
    await db.assertPolicyDeclared(String(policyId))
    const policyNumber = await givePolicyNumber(String(policyId), own)
    if (policyNumber !== before.policyNumber) {
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Policies',
        entityType: 'policy_document',
        entityId: policyId,
        entityName: policyNumber,
        details: `Assigned policy number ${policyNumber} (was ${before.policyNumber})${own ? ', typed by hand' : ', from the register'}`
      }).catch(() => {})
    }
    return { success: true, policyNumber }
  })
  // Signed in wet ink: any underwriter records it (no signing permission, no signature image)
  safeHandle('policy:signByHand', async (event, policyId: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const before = await db.getPolicyDocumentById(policyId)
    if (!before) throw new Error('Policy not found')
    if (before.signedAt) throw new Error('This policy is already signed')
    if (String(before.policyNumber || '').startsWith('POL-DRAFT-'))
      throw new Error('Assign the policy number before signing')
    await assertPolicyReviewed(db, String(policyId))
    await db.assertPolicyDeclared(String(policyId))
    await db.signPolicy(policyId, user.id, 'hand')
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'SIGN',
      module: 'Policies',
      entityType: 'policy',
      entityId: policyId,
      details: `Recorded policy ${before.policyNumber} as signed by hand`
    }).catch(() => {})
    return { success: true, policyNumber: before.policyNumber }
  })
  // Exact exported files of signed policies (re-export returns these bytes unchanged)
  safeHandle('policy:getExportFile', async (event, policyId: string, docKey: string) => {
    requireSession(event)
    const f = await db.getPolicyExportFile(String(policyId), String(docKey))
    return f ? { fileName: f.fileName, data: new Uint8Array(f.data) } : null
  })
  safeHandle(
    'policy:saveExportFile',
    async (event, policyId: string, docKey: string, fileName: string, data: Uint8Array) => {
      requireSession(event)
      if (
        !(data instanceof Uint8Array) ||
        data.byteLength === 0 ||
        data.byteLength > 50 * 1024 * 1024
      )
        throw new Error('Invalid export file')
      return db.savePolicyExportFile(
        String(policyId),
        String(docKey).slice(0, 100),
        String(fileName).slice(0, 500),
        Buffer.from(data)
      )
    }
  )
  safeHandle('policy:getSignature', async (event, policyId: string) => {
    requireSession(event)
    const sig = await db.getPolicySignature(policyId)
    if (sig && sig.imageData) {
      return {
        ...sig,
        imageData: Array.from(
          Buffer.isBuffer(sig.imageData) ? sig.imageData : Buffer.from(sig.imageData)
        )
      }
    }
    return sig
  })

  // Policy Expiry Alerts
  safeHandle('policies:getExpiredActive', (event) => {
    requireSession(event)
    return db.getExpiredActivePolicies()
  })
  safeHandle('entities:getCustomerOverview', (event, entityId: string) => {
    requireSession(event)
    return db.getCustomerOverview(entityId)
  })
  safeHandle('entities:getVesselCustomers', (event) => {
    requireSession(event)
    return db.getVesselCustomers()
  })
  safeHandle('compliance:getVesselBusiness', (event) => {
    requireSession(event)
    return db.getVesselBusiness()
  })
  safeHandle('policies:getVesselPolicyExpiries', (event) => {
    requireSession(event)
    return db.getVesselPolicyExpiries()
  })
  safeHandle('policies:getRenewalsByMonth', (event, year: number, month: number) => {
    requireSession(event)
    return db.getPolicyRenewalsByMonth(year, month)
  })
  safeHandle(
    'policies:setQuotationSentDate',
    async (event, policyId: string, date: string | null) => {
      await requirePermission(event, 'policies:manage')
      return db.setQuotationSentDate(policyId, date)
    }
  )
  safeHandle('policies:setPolicySentDate', async (event, policyId: string, date: string | null) => {
    await requirePermission(event, 'policies:manage')
    return db.setPolicySentDate(policyId, date)
  })
  // Home's to-do list: each part needs its own permission, and one that fails is only named
  safeHandle('home:todo', async (event): Promise<HomeTodo> => {
    const user = requireSession(event)
    const out: HomeTodo = {
      items: [],
      started: [],
      drafts: null,
      lateWarranties: null,
      noClient: null,
      failed: []
    }
    const part = async (
      name: string,
      permission: string,
      run: () => Promise<void>
    ): Promise<void> => {
      try {
        await requirePermission(event, permission)
      } catch {
        return
      }
      try {
        await run()
      } catch (err) {
        console.error(`Home to-do (${name}):`, err)
        out.failed.push(name)
      }
    }
    const pool = db.pool!
    const add = (items: HomeTodoItem[]): void => void out.items.push(...items)
    await Promise.all([
      part('renewals', 'policies:view', async () => {
        const renewals = await renewalsTodo(pool, user.id)
        // Without the right to see quotations the line opens the vessel
        const quotations = await requirePermission(event, 'quotations:view').catch(() => null)
        add(quotations ? renewals : renewals.map((r) => ({ ...r, quotations: undefined })))
      }),
      part('quotations', 'quotations:view', async () => {
        add(await quotationsTodo(pool, user.id))
        // Only who can move it to Approved (the admin role alone does not)
        if ((await db.resolveUserPermissions(user.id)).includes('quotations:approve'))
          add(await approvalsTodo(pool, user.id))
        out.drafts = await draftCounts(pool, user.id)
      }),
      part('signed policies', 'policies:manage', async () => {
        // The Word files are on the server: without an answer the checks are taken as they are
        const papersOf = async (vesselId: string): Promise<WordPaper[]> => {
          const look = async (): Promise<WordPaper[]> => {
            const folder = await wordPolicyFolder(vesselId)
            return folder && (await folderAnswers(folder, 2000))
              ? (await listWordPapers(folder)).papers
              : []
          }
          return Promise.race([
            look().catch(() => []),
            new Promise<WordPaper[]>((done) => setTimeout(() => done([]), 2500))
          ])
        }
        const [unsigned, checks] = await Promise.all([
          unsignedTodo(pool),
          uncheckedTodo(pool, (id) => db.getWordPolicyChecks(id), papersOf)
        ])
        add(withChecks(unsigned, checks))
      }),
      part('reinsurer', 'policies:manage', async () => add(await noticesTodo(pool))),
      part('policies without a client', 'policies:manage', async () => {
        out.noClient = await countWithoutClient(pool)
      }),
      part('waiting policies', 'policies:manage', async () => add(await waitingTodo(pool))),
      part('broker papers', 'entities:view', async () => add(await brokerPapersTodo(pool))),
      part('surveys', 'surveys:view', async () => {
        add(await surveysTodo(pool))
        out.lateWarranties = await lateWarranties(pool)
      }),
      part('documents', 'compliance:view', async () => {
        out.started = await startedVessels(pool)
      })
    ])
    return out
  })
  safeHandle('renewals:getPipeline', (event, dateFrom: string, dateTo: string) => {
    requireSession(event)
    return db.getRenewalPipeline(dateFrom, dateTo)
  })

  // Renewal Status Types
  safeHandle('renewalStates:getAll', (event) => {
    requireSession(event)
    return db.getRenewalStatusTypes()
  })
  safeHandle('renewalStates:add', async (event, name: string, color: string) => {
    const user = await requirePermission(event, 'renewals:manage')
    const result = await db.addRenewalStatusType(name, color)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Renewals',
      entityType: 'renewal_status',
      entityName: name,
      details: `Created renewal status "${name}"`
    }).catch(() => {})
    return result
  })
  safeHandle('renewalStates:update', async (event, id: string, name: string, color: string) => {
    const user = await requirePermission(event, 'renewals:manage')
    const result = await db.updateRenewalStatusType(id, name, color)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Renewals',
      entityType: 'renewal_status',
      entityName: name,
      details: `Updated renewal status "${name}"`
    }).catch(() => {})
    return result
  })
  safeHandle('renewalStates:delete', async (event, id: string) => {
    const user = await requirePermission(event, 'renewals:manage')
    const result = await db.deleteRenewalStatusType(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Renewals',
      entityType: 'renewal_status',
      entityId: id,
      details: 'Deleted renewal status'
    }).catch(() => {})
    return result
  })
  safeHandle(
    'renewalStates:setForPolicy',
    async (event, policyId: string, statusId: string | null) => {
      const user = await requirePermission(event, 'renewals:manage')
      // Resolve policy number and status name
      let policyNumber = policyId
      let statusName = statusId ? 'changed' : 'cleared'
      try {
        const [pRows] = await db.pool!.query<RowDataPacket[]>(
          'SELECT policy_number FROM vessel_dynamic_policies WHERE id = ?',
          [policyId]
        )
        if (pRows.length > 0) policyNumber = pRows[0].policy_number || policyId
        if (statusId) {
          const [sRows] = await db.pool!.query<RowDataPacket[]>(
            'SELECT name FROM renewal_status_types WHERE id = ?',
            [statusId]
          )
          if (sRows.length > 0) statusName = sRows[0].name
        }
      } catch {
        /* use defaults */
      }
      const result = await db.setRenewalStatusForPolicy(policyId, statusId)
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Renewals',
        entityType: 'policy',
        entityName: policyNumber,
        details: `Set renewal status to "${statusName}" for ${policyNumber}`
      }).catch(() => {})
      return result
    }
  )

  // Policy Renewal Notes
  safeHandle('renewalNotes:get', (event, policyId: string) => {
    requireSession(event)
    return db.getPolicyRenewalNotes(policyId)
  })
  safeHandle(
    'renewalNotes:add',
    async (event, policyId: string, policyNumber: string, note: string) => {
      const user = await requirePermission(event, 'renewals:notes')
      const result = await db.addPolicyRenewalNote(
        policyId,
        policyNumber,
        note,
        user.id,
        user.username
      )
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Renewals',
        entityType: 'renewal_note',
        entityName: policyNumber,
        details: `Added note on ${policyNumber}: ${note.substring(0, 100)}${note.length > 100 ? '...' : ''}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle('renewalNotes:delete', async (event, noteId: string) => {
    const user = await requirePermission(event, 'renewals:notes')
    const result = await db.deletePolicyRenewalNote(noteId, user.id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Renewals',
      entityType: 'renewal_note',
      entityId: noteId,
      details: 'Deleted renewal note'
    }).catch(() => {})
    return result
  })

  // Vessel Notes
  safeHandle('vesselNotes:get', (event, vesselId: string) => {
    requireSession(event)
    return db.getVesselNotes(vesselId)
  })
  safeHandle(
    'vesselNotes:add',
    async (event, vesselId: string, note: string, parentNoteId?: string) => {
      const user = await requirePermission(event, 'vessels:edit')
      const result = await db.addVesselNote(vesselId, note, user.id, user.username, parentNoteId)
      // Same notifications as quotation notes: the author of the note replied to, and @mentions
      const notified = new Set<string>([user.id])
      try {
        if (parentNoteId) {
          const parent = (await db.getVesselNotes(vesselId)).find((n) => n.id === parentNoteId)
          if (parent?.createdByUserId && !notified.has(parent.createdByUserId)) {
            await db.notifyUser(
              parent.createdByUserId,
              'note_reply',
              `${user.username} replied to your vessel note`,
              note,
              'vessel',
              vesselId
            )
            notified.add(parent.createdByUserId)
          }
        }
        const mentions = note.match(/@(\w+)/g)
        if (mentions) {
          const usernames = [...new Set(mentions.map((m) => m.slice(1)))]
          for (const mu of await db.getUsersByUsername(usernames)) {
            if (notified.has(mu.id)) continue
            await db.notifyUser(
              mu.id,
              'note_mention',
              `${user.username} mentioned you in a vessel note`,
              note,
              'vessel',
              vesselId
            )
            notified.add(mu.id)
          }
        }
      } catch (err) {
        console.error('Vessel note notification error:', err)
      }
      return result
    }
  )
  safeHandle('vesselNotes:delete', async (event, noteId: string) => {
    const user = await requirePermission(event, 'vessels:edit')
    return db.deleteVesselNote(noteId, user.id)
  })

  // Quotation Types
  safeHandle('db:getQuotationTypes', (event) => {
    requireSession(event)
    return db.getQuotationTypes()
  })
  safeHandle(
    'db:addQuotationType',
    async (event, data: Parameters<typeof db.addQuotationType>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addQuotationType(data)
    }
  )
  safeHandle(
    'db:updateQuotationType',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationType>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateQuotationType(id, updates)
    }
  )
  safeHandle('db:deleteQuotationType', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteQuotationType(id)
  })
  safeHandle('db:reorderQuotationTypes', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderQuotationTypes(ids)
  })

  // Quotations
  safeHandle('db:getQuotations', (event) => {
    requireSession(event)
    return db.getQuotations()
  })
  safeHandle('vessel:getQuotations', (event, vesselId: string) => {
    requireSession(event)
    return db.getQuotationsForVessel(vesselId)
  })
  safeHandle(
    'quotation:getPaginated',
    (event, params: Parameters<typeof db.getQuotationsPaginated>[0]) => {
      requireSession(event)
      return db.getQuotationsPaginated(params)
    }
  )
  // What became of a quotation: accepted by a policy record (scan or typed), or lost
  safeHandle('quotation:getOutcome', async (event, id: string) => {
    await requirePermission(event, 'quotations:view')
    return getQuotationOutcome(db.pool!, String(id))
  })
  // For the approver: what changed since the last approval, or since the revision before
  safeHandle('quotation:getChanges', async (event, id: string) => {
    await requirePermission(event, 'quotations:view')
    return quotationChanges(db.pool!, String(id))
  })
  safeHandle('quotation:setLost', async (event, id: string, notes: string | null) => {
    const user = await requirePermission(event, 'quotations:edit')
    const note = notes === null ? null : String(notes ?? '')
    const reference = await setQuotationLost(db.pool!, String(id), user.id, note)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: id,
      entityName: reference,
      details:
        note === null
          ? `Quotation ${reference} is no longer marked as lost`
          : `Marked quotation ${reference} as lost${note.trim() ? `: ${note.trim()}` : ''}`
    }).catch(() => {})
  })
  safeHandle(
    'policy:quotationCandidates',
    async (event, of: Parameters<typeof quotationCandidates>[1]) => {
      await requirePermission(event, 'policies:manage')
      return quotationCandidates(db.pool!, {
        vesselId: String(of.vesselId),
        policyTypeId: String(of.policyTypeId),
        start: of.start ? String(of.start) : null,
        policyId: of.policyId ? String(of.policyId) : null
      })
    }
  )
  const acceptQuotation = async (
    user: { id: string; username: string },
    policyId: string,
    quotationId: string | null
  ): Promise<void> => {
    const { reference, vesselName } = await setAcceptedQuotation(db.pool!, policyId, quotationId)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Quotations',
      entityType: 'policy',
      entityId: policyId,
      entityName: vesselName,
      details: quotationId
        ? `Quotation ${reference} accepted by a policy of ${vesselName}`
        : `A policy of ${vesselName} no longer accepts its quotation`
    }).catch(() => {})
  }
  safeHandle(
    'policy:setAcceptedQuotation',
    async (event, policyId: string, quotationId: string | null) => {
      const user = await requirePermission(event, 'policies:manage')
      await acceptQuotation(user, String(policyId), quotationId ? String(quotationId) : null)
    }
  )
  safeHandle('quotation:getCreators', (event) => {
    requireSession(event)
    return db.getQuotationCreators()
  })
  safeHandle('quotation:getSavedFilters', (event) => {
    const user = requireSession(event)
    return db.getQuotationSavedFilters(user.id)
  })
  safeHandle(
    'quotation:saveFilter',
    (event, name: string, filters: Parameters<typeof db.saveQuotationFilter>[2]) => {
      const user = requireSession(event)
      return db.saveQuotationFilter(user.id, name, filters)
    }
  )
  safeHandle('quotation:deleteFilter', (event, id: string) => {
    const user = requireSession(event)
    return db.deleteQuotationSavedFilter(id, user.id)
  })
  safeHandle('quotation:getFavorites', (event) => {
    const user = requireSession(event)
    return db.getQuotationFavorites(user.id)
  })
  safeHandle('quotation:toggleFavorite', (event, quotationId: string) => {
    const user = requireSession(event)
    return db.toggleQuotationFavorite(user.id, quotationId)
  })
  safeHandle('quotation:bulkDelete', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:bulkDelete')
    return db.bulkDeleteQuotations(ids)
  })

  // Quotation Groups
  safeHandle('quotationGroup:getAll', (event) => {
    const user = requireSession(event)
    return db.getQuotationGroups(user.id)
  })
  safeHandle(
    'quotationGroup:add',
    async (event, name: string, userId: string | null, color?: string) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationGroup(name, userId, color)
    }
  )
  safeHandle(
    'quotationGroup:update',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationGroup>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationGroup(id, updates)
    }
  )
  safeHandle('quotationGroup:delete', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationTagGroup(id)
  })
  safeHandle('quotationGroup:getMembers', (event, groupId: string) => {
    requireSession(event)
    return db.getQuotationGroupMembers(groupId)
  })
  safeHandle('quotationGroup:addMember', async (event, groupId: string, quotationId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.addQuotationToGroup(groupId, quotationId)
  })
  safeHandle('quotationGroup:removeMember', async (event, groupId: string, quotationId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.removeQuotationFromGroup(groupId, quotationId)
  })
  safeHandle('quotationGroup:bulkAdd', async (event, groupId: string, quotationIds: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.bulkAddQuotationsToGroup(groupId, quotationIds)
  })

  safeHandle('db:getQuotation', (event, id: string) => {
    requireSession(event)
    return db.getQuotation(id)
  })
  safeHandle('quotation:lock', async (event, id: string) => {
    const user = requireSession(event)
    return db.lockQuotation(id, user.id)
  })
  safeHandle('quotation:unlock', async (event, id: string) => {
    const user = requireSession(event)
    return db.unlockQuotation(id, user.id)
  })
  safeHandle('quotation:heartbeat', async (event, id: string) => {
    const user = requireSession(event)
    return db.quotationHeartbeat(id, user.id)
  })
  // Whoever has it open is asked to close it
  safeHandle('quotation:sendCloseRequest', async (event, id: string) => {
    const user = requireSession(event)
    const lock = await db.getQuotationLock(String(id))
    if (!lock.lockedBy || lock.lockedBy === user.id) return { asked: null }
    const q = await db.getQuotation(String(id))
    await db.notifyUser(
      lock.lockedBy,
      'workflow_action_needed',
      `${user.fullName || user.username} needs quotation ${q?.referenceNumber || ''}: close it when you are done`,
      undefined,
      'quotation',
      String(id)
    )
    return { asked: lock.lockedByName }
  })
  safeHandle('quotation:forceUnlock', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.forceUnlockQuotation(id)
  })
  safeHandle('quotation:getLock', (event, id: string) => {
    requireSession(event)
    return db.getQuotationLock(id)
  })
  safeHandle('db:addQuotation', async (event, q: Partial<Quotation> & { reference?: string }) => {
    const user = await requirePermission(event, 'quotations:create')
    // Creator is always the logged-in user's ID (callers used to send the username)
    const result = await db.addQuotation({ ...q, createdBy: user.id })
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: result?.id || q.id,
      entityName: result?.referenceNumber || q.referenceNumber || q.reference,
      details: `Created quotation ${result?.referenceNumber || q.referenceNumber || q.reference || ''}`
    }).catch(() => {})
    return result
  })
  safeHandle('db:updateQuotation', async (event, id: string, updates: Partial<Quotation>) => {
    const user = await requirePermission(event, 'quotations:edit')
    // The editor lock is enforced here too: after a network blip the lock may have expired on
    // one PC while another user opened the quotation - the last save must not silently win
    const lockedBy = await db.getActiveQuotationLock(id)
    if (lockedBy && lockedBy.userId !== user.id)
      throw new Error(
        `${lockedBy.username || 'Another user'} is editing this quotation now, so this change was not saved. Reopen it when they are done.`
      )
    return db.updateQuotation(id, updates)
  })
  // The quotation currency, and every currency in the quotation still on the old one
  safeHandle('db:updateQuotationCurrency', async (event, id: string, from: string, to: string) => {
    const user = await requirePermission(event, 'quotations:edit')
    const lockedBy = await db.getActiveQuotationLock(id)
    if (lockedBy && lockedBy.userId !== user.id)
      throw new Error(
        `${lockedBy.username || 'Another user'} is editing this quotation now, so this change was not saved. Reopen it when they are done.`
      )
    return db.changeQuotationCurrency(id, from, to)
  })
  safeHandle('db:deleteQuotation', async (event, id: string) => {
    const user = await requirePermission(event, 'quotations:delete')
    const existing = await db.getQuotation(id)
    const ref = existing?.referenceNumber || id
    const result = await db.deleteQuotation(id, user.id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: id,
      entityName: ref,
      details: `Moved quotation ${ref} to recycle bin`
    }).catch(() => {})
    return result
  })
  safeHandle('db:restoreQuotation', async (event, id: string) => {
    const user = await requirePermission(event, 'quotations:delete')
    await db.restoreQuotation(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: id,
      details: 'Restored quotation from recycle bin'
    }).catch(() => {})
  })
  safeHandle('db:permanentlyDeleteQuotation', async (event, id: string) => {
    await requirePermission(event, 'quotations:bulkDelete')
    await db.permanentlyDeleteQuotation(id)
  })
  safeHandle('db:getDeletedQuotations', async (event) => {
    requireSession(event)
    return db.getDeletedQuotations()
  })
  safeHandle('db:getQuotationRevisionCount', async (event, revisionGroupId: string) => {
    requireSession(event)
    return db.getQuotationRevisionCount(revisionGroupId)
  })
  safeHandle('db:deleteQuotationGroup', async (event, revisionGroupId: string) => {
    const user = await requirePermission(event, 'quotations:delete')
    const result = await db.deleteQuotationGroup(revisionGroupId)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: revisionGroupId,
      entityName: revisionGroupId,
      details: `Deleted all revisions in group ${revisionGroupId}`
    }).catch(() => {})
    return result
  })
  safeHandle(
    'db:createQuotationRevision',
    async (event, sourceId: string, opts?: { movePolicies?: boolean }) => {
      const user = await requirePermission(event, 'quotations:create')
      const source = await db.getQuotation(sourceId)
      const sourceRef = source?.referenceNumber || sourceId
      const result = await db.createQuotationRevision(sourceId, {
        movePolicies: !!opts?.movePolicies
      })
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE_REVISION',
        module: 'Quotations',
        entityType: 'quotation',
        entityId: sourceId,
        entityName: sourceRef,
        details: result.movedPolicies
          ? `Created revision of quotation ${sourceRef}; ${result.movedPolicies} unsigned polic${result.movedPolicies === 1 ? 'y' : 'ies'} moved to it`
          : `Created revision of quotation ${sourceRef}`
      }).catch(() => {})
      return result
    }
  )
  safeHandle(
    'db:stripNonSelectedAlternative',
    async (event, quotationId: string, keepAlternativeId: string) => {
      await requirePermission(event, 'quotations:edit')
      return db.stripNonSelectedAlternative(quotationId, keepAlternativeId)
    }
  )
  safeHandle('db:duplicateQuotation', async (event, sourceId: string) => {
    const user = await requirePermission(event, 'quotations:create')
    const source = await db.getQuotation(sourceId)
    const sourceRef = source?.referenceNumber || sourceId
    const result = await db.duplicateQuotation(sourceId)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DUPLICATE',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: sourceId,
      entityName: sourceRef,
      details: `Duplicated quotation ${sourceRef}`
    }).catch(() => {})
    return result
  })
  safeHandle('db:getQuotationRevisions', (event, revisionGroupId: string) => {
    requireSession(event)
    return db.getQuotationRevisions(revisionGroupId)
  })
  safeHandle('db:saveExportSnapshot', async (event, quotationId: string, snapshot: string) => {
    await requirePermission(event, 'quotations:export')
    return db.saveExportSnapshot(quotationId, snapshot)
  })
  safeHandle('db:clearExportSnapshot', async (event, quotationId: string) => {
    await requirePermission(event, 'quotations:export')
    return db.clearExportSnapshot(quotationId)
  })

  // Quotation Sub-Tables
  safeHandle('db:getQuotationAssureds', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationAssureds(qId)
  })
  safeHandle(
    'db:addQuotationAssured',
    async (event, data: Parameters<typeof db.addQuotationAssured>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationAssured(data)
    }
  )
  safeHandle(
    'db:updateQuotationAssured',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationAssured>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationAssured(id, updates)
    }
  )
  safeHandle('db:deleteQuotationAssured', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationAssured(id)
  })
  safeHandle('db:reorderQuotationAssureds', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationAssureds(ids)
  })

  // Quotation Assured Groups
  safeHandle('db:getQuotationAssuredGroups', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationAssuredGroups(qId)
  })
  safeHandle('db:addQuotationAssuredGroup', async (event, qId: string, name: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.addQuotationAssuredGroup(qId, name)
  })
  safeHandle(
    'db:updateQuotationAssuredGroup',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationAssuredGroup>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationAssuredGroup(id, updates)
    }
  )
  safeHandle('db:deleteQuotationAssuredGroup', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationAssuredGroup(id)
  })
  safeHandle('db:reorderQuotationAssuredGroups', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationAssuredGroups(ids)
  })

  safeHandle('db:getQuotationVessels', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationVessels(qId)
  })
  safeHandle(
    'db:addQuotationVessel',
    async (event, data: Parameters<typeof db.addQuotationVessel>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationVessel(data)
    }
  )
  safeHandle(
    'db:updateQuotationVessel',
    async (event, id: string, data: Parameters<typeof db.updateQuotationVessel>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationVessel(id, data)
    }
  )
  safeHandle('db:deleteQuotationVessel', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationVessel(id)
  })
  safeHandle('db:reorderQuotationVessels', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationVessels(ids)
  })

  safeHandle('db:getQuotationNewVessel', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationNewVessel(qId)
  })
  safeHandle(
    'db:upsertQuotationNewVessel',
    async (event, qId: string, data: Parameters<typeof db.upsertQuotationNewVessel>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.upsertQuotationNewVessel(qId, data)
    }
  )
  safeHandle('db:deleteQuotationNewVessel', async (event, qId: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationNewVessel(qId)
  })

  safeHandle('db:getQuotationSubLimits', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationSubLimits(qId)
  })
  safeHandle(
    'db:addQuotationSubLimit',
    async (event, data: Parameters<typeof db.addQuotationSubLimit>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationSubLimit(data)
    }
  )
  safeHandle(
    'db:updateQuotationSubLimit',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationSubLimit>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationSubLimit(id, updates)
    }
  )
  safeHandle('db:deleteQuotationSubLimit', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationSubLimit(id)
  })

  safeHandle('db:getQuotationClauses', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationClauses(qId)
  })
  safeHandle(
    'db:setQuotationClauses',
    async (event, qId: string, ids: string[], overrides: Record<string, string> | undefined) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationClauses(qId, ids, overrides)
    }
  )
  safeHandle(
    'db:addQuotationClause',
    async (event, qId: string, piClauseId: string, alternativeId: string | null | undefined) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationClause(qId, piClauseId, alternativeId)
    }
  )
  safeHandle(
    'db:deleteQuotationClause',
    async (event, qId: string, piClauseId: string, alternativeId: string | null | undefined) => {
      await requirePermission(event, 'quotations:edit')
      return db.deleteQuotationClause(qId, piClauseId, alternativeId)
    }
  )
  safeHandle('db:getQuotationClauseOverrides', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationClauseOverrides(qId)
  })
  safeHandle(
    'db:updateQuotationClauseOverride',
    async (
      event,
      qId: string,
      clauseId: string,
      override: string | null,
      alternativeId: string | null | undefined
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationClauseOverride(qId, clauseId, override, alternativeId)
    }
  )

  safeHandle('db:getQuotationAdditionalClauses', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationAdditionalClauses(qId)
  })
  safeHandle(
    'db:addQuotationAdditionalClause',
    async (event, data: Parameters<typeof db.addQuotationAdditionalClause>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationAdditionalClause(data)
    }
  )
  safeHandle('db:deleteQuotationAdditionalClause', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationAdditionalClause(id)
  })

  safeHandle('db:getQuotationWarranties', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationWarranties(qId)
  })
  safeHandle('db:setQuotationWarranties', async (event, qId: string, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.setQuotationWarranties(qId, ids)
  })
  safeHandle(
    'db:updateQuotationWarrantyVesselScope',
    async (event, qId: string, piWarrantyId: string, vesselScope: string[] | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationWarrantyVesselScope(qId, piWarrantyId, vesselScope)
    }
  )
  safeHandle(
    'db:updateQuotationClauseVesselScope',
    async (event, qId: string, piClauseId: string, vesselScope: string[] | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationClauseVesselScope(qId, piClauseId, vesselScope)
    }
  )

  safeHandle('db:getQuotationCustomWarranties', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationCustomWarranties(qId)
  })
  safeHandle(
    'db:addQuotationCustomWarranty',
    async (event, data: Parameters<typeof db.addQuotationCustomWarranty>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationCustomWarranty(data)
    }
  )
  safeHandle(
    'db:updateQuotationCustomWarranty',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationCustomWarranty>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationCustomWarranty(id, updates)
    }
  )
  safeHandle('db:deleteQuotationCustomWarranty', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationCustomWarranty(id)
  })
  safeHandle('db:reorderQuotationCustomWarranties', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationCustomWarranties(ids)
  })

  safeHandle('db:getQuotationDeductibles', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationDeductibles(qId)
  })
  safeHandle(
    'db:addQuotationDeductible',
    async (event, data: Parameters<typeof db.addQuotationDeductible>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationDeductible(data)
    }
  )
  safeHandle(
    'db:updateQuotationDeductible',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationDeductible>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationDeductible(id, updates)
    }
  )
  safeHandle('db:deleteQuotationDeductible', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationDeductible(id)
  })
  safeHandle('db:reorderQuotationDeductibles', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationDeductibles(orderedIds)
  })

  safeHandle('db:getQuotationTextDeductibles', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationTextDeductibles(qId)
  })
  safeHandle(
    'db:addQuotationTextDeductible',
    async (event, data: Parameters<typeof db.addQuotationTextDeductible>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationTextDeductible(data)
    }
  )
  safeHandle(
    'db:updateQuotationTextDeductible',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationTextDeductible>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationTextDeductible(id, updates)
    }
  )
  safeHandle('db:deleteQuotationTextDeductible', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationTextDeductible(id)
  })
  safeHandle('db:reorderQuotationTextDeductibles', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationTextDeductibles(orderedIds)
  })

  safeHandle('db:getQuotationExclusions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationExclusions(qId)
  })
  safeHandle(
    'db:setQuotationExclusions',
    async (event, qId: string, items: Parameters<typeof db.setQuotationExclusions>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationExclusions(qId, items)
    }
  )
  safeHandle(
    'db:addQuotationExclusion',
    async (event, qId: string, piExclusionId: string, altId: string | null | undefined) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationExclusion(qId, piExclusionId, altId)
    }
  )
  safeHandle('db:deleteQuotationExclusion', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationExclusion(id)
  })
  safeHandle('db:reorderQuotationExclusions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationExclusions(ids)
  })
  safeHandle('db:getQuotationCustomExclusions', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationCustomExclusions(qId)
  })
  safeHandle(
    'db:addQuotationCustomExclusion',
    async (event, data: Parameters<typeof db.addQuotationCustomExclusion>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationCustomExclusion(data)
    }
  )
  safeHandle(
    'db:updateQuotationCustomExclusion',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationCustomExclusion>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationCustomExclusion(id, updates)
    }
  )
  safeHandle('db:deleteQuotationCustomExclusion', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationCustomExclusion(id)
  })
  safeHandle('db:reorderQuotationCustomExclusions', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationCustomExclusions(ids)
  })

  safeHandle(
    'db:updateQuotationItemVesselScope',
    async (event, table: string, id: string, vesselScope: string[] | null) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationItemVesselScope(table, id, vesselScope)
    }
  )

  safeHandle('db:getQuotationCustomSections', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationCustomSections(qId)
  })
  safeHandle(
    'db:addQuotationCustomSection',
    async (event, data: Parameters<typeof db.addQuotationCustomSection>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationCustomSection(data)
    }
  )
  safeHandle(
    'db:updateQuotationCustomSection',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationCustomSection>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationCustomSection(id, updates)
    }
  )
  safeHandle('db:deleteQuotationCustomSection', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationCustomSection(id)
  })
  safeHandle('db:reorderQuotationCustomSections', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:edit')
    return db.reorderQuotationCustomSections(ids)
  })
  safeHandle('pi:getSectionOrderDefaults', (event) => {
    requireSession(event)
    return db.getSectionOrderDefaults()
  })
  safeHandle('pi:setSectionOrderDefaults', async (event, order: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.setSectionOrderDefaults(order)
  })
  safeHandle('pi:getSectionOrderDefaultsByType', (event, typeCode: string) => {
    requireSession(event)
    return db.getSectionOrderDefaultsByType(typeCode)
  })
  safeHandle(
    'pi:setSectionOrderDefaultsByType',
    async (event, typeCode: string, order: string[]) => {
      await requirePermission(event, 'quotations:settings')
      return db.setSectionOrderDefaultsByType(typeCode, order)
    }
  )

  safeHandle('db:getQuotationExcludedCountries', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationExcludedCountries(qId)
  })
  safeHandle(
    'db:setQuotationExcludedCountries',
    async (
      event,
      qId: string,
      countries: Parameters<typeof db.setQuotationExcludedCountries>[1]
    ) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationExcludedCountries(qId, countries)
    }
  )

  // Trading per-vessel intros
  safeHandle('trading:getIntros', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationTradingIntros(qId)
  })
  safeHandle(
    'trading:addIntro',
    async (event, data: Parameters<typeof db.addQuotationTradingIntro>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationTradingIntro(data)
    }
  )
  safeHandle(
    'trading:updateIntro',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationTradingIntro>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationTradingIntro(id, updates)
    }
  )
  safeHandle('trading:deleteIntro', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationTradingIntro(id)
  })

  safeHandle('db:getPISubjectivities', (event) => {
    requireSession(event)
    return db.getPISubjectivities()
  })
  safeHandle(
    'db:addPISubjectivity',
    async (event, data: Parameters<typeof db.addPISubjectivity>[0]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addPISubjectivity(data)
    }
  )
  safeHandle(
    'db:updatePISubjectivity',
    async (event, id: string, data: Parameters<typeof db.updatePISubjectivity>[1]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updatePISubjectivity(id, data)
    }
  )
  safeHandle('db:deletePISubjectivity', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deletePISubjectivity(id)
  })
  safeHandle('db:reorderPISubjectivities', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderPISubjectivities(ids)
  })

  safeHandle('db:getQuotationSubjectivities', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationSubjectivities(qId)
  })
  safeHandle(
    'db:addQuotationSubjectivity',
    async (event, data: Parameters<typeof db.addQuotationSubjectivity>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationSubjectivity(data)
    }
  )
  safeHandle(
    'db:updateQuotationSubjectivity',
    async (event, id: string, data: Parameters<typeof db.updateQuotationSubjectivity>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationSubjectivity(id, data)
    }
  )
  safeHandle('db:deleteQuotationSubjectivity', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationSubjectivity(id)
  })

  safeHandle('db:getQuotationInstalments', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationInstalments(qId)
  })
  safeHandle(
    'db:setQuotationInstalments',
    async (event, qId: string, instalments: Parameters<typeof db.setQuotationInstalments>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.setQuotationInstalments(qId, instalments)
    }
  )

  safeHandle('db:getQuotationInformation', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationInformation(qId)
  })
  safeHandle(
    'db:addQuotationInformation',
    async (event, data: Parameters<typeof db.addQuotationInformation>[0]) => {
      await requirePermission(event, 'quotations:edit')
      return db.addQuotationInformation(data)
    }
  )
  safeHandle('db:deleteQuotationInformation', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationInformation(id)
  })

  safeHandle('db:getQuotationNotes', (event, qId: string) => {
    requireSession(event)
    return db.getQuotationNotes(qId)
  })
  safeHandle(
    'db:addQuotationNote',
    async (
      event,
      data: Omit<Parameters<typeof db.addQuotationNote>[0], 'authorUserId' | 'authorUsername'>
    ) => {
      const user = await requirePermission(event, 'quotations:edit')
      const noteData = { ...data, authorUserId: user.id, authorUsername: user.username }
      const result = await db.addQuotationNote(noteData)
      // Handle reply notifications
      if (data.parentNoteId) {
        try {
          const allNotes = await db.getQuotationNotes(data.quotationId)
          const parentNote = allNotes.find((n) => n.id === data.parentNoteId)
          const notifiedUserIds = new Set<string>()
          // Notify the parent note author
          if (parentNote?.authorUserId && parentNote.authorUserId !== user.id) {
            await db.notifyUser(
              parentNote.authorUserId,
              'note_reply',
              `${user.username} replied to your note`,
              data.content || data.title,
              'quotation',
              data.quotationId
            )
            notifiedUserIds.add(parentNote.authorUserId)
          }
          // Notify other thread participants
          const threadReplies = allNotes.filter(
            (n) =>
              n.parentNoteId === data.parentNoteId &&
              n.authorUserId &&
              n.authorUserId !== user.id &&
              !notifiedUserIds.has(n.authorUserId)
          )
          for (const reply of threadReplies) {
            const replyAuthorId = reply.authorUserId
            if (replyAuthorId && !notifiedUserIds.has(replyAuthorId)) {
              await db.notifyUser(
                replyAuthorId,
                'note_reply',
                `${user.username} replied in a thread you participated in`,
                data.content || data.title,
                'quotation',
                data.quotationId
              )
              notifiedUserIds.add(replyAuthorId)
            }
          }
        } catch (err) {
          console.error('Reply notification error:', err)
        }
      }
      // Handle @mention notifications
      const text = (data.content || '') + ' ' + (data.title || '')
      const mentionMatches = text.match(/@(\w+)/g)
      if (mentionMatches) {
        try {
          const usernames = [...new Set(mentionMatches.map((m: string) => m.slice(1)))]
          const mentionedUsers = await db.getUsersByUsername(usernames)
          for (const mu of mentionedUsers) {
            if (mu.id !== user.id) {
              await db.notifyUser(
                mu.id,
                'note_mention',
                `${user.username} mentioned you in a note`,
                data.content || data.title,
                'quotation',
                data.quotationId
              )
            }
          }
        } catch (err) {
          console.error('Mention notification error:', err)
        }
      }
      return result
    }
  )
  safeHandle(
    'db:updateQuotationNote',
    async (event, id: string, updates: Parameters<typeof db.updateQuotationNote>[1]) => {
      await requirePermission(event, 'quotations:edit')
      return db.updateQuotationNote(id, updates)
    }
  )
  safeHandle('db:deleteQuotationNote', async (event, id: string) => {
    await requirePermission(event, 'quotations:edit')
    return db.deleteQuotationNote(id)
  })

  // Report Settings
  const REPORT_SETTINGS_KEY = 'reportSettings'
  const REPORT_SETTINGS_DEFAULTS = {
    companyName: 'Al Bahriah Insurance & Reinsurance SAL',
    companySubtitle: '',
    footerText: 'Al Bahriah Insurance & Reinsurance SAL — Confidential',
    primaryColor: [28, 52, 95],
    currency: 'USD',
    showReserves: true,
    showClaimSubtotals: true
  }
  safeHandle('reportSettings:get', async (event) => {
    requireSession(event)
    const raw = await db.getSetting(REPORT_SETTINGS_KEY)
    return raw ? { ...REPORT_SETTINGS_DEFAULTS, ...JSON.parse(raw) } : REPORT_SETTINGS_DEFAULTS
  })
  safeHandle(
    'reportSettings:set',
    async (event, settings: Partial<typeof REPORT_SETTINGS_DEFAULTS> & Record<string, unknown>) => {
      const user = await requirePermission(event, 'admin:settings')
      await db.setSetting(REPORT_SETTINGS_KEY, JSON.stringify(settings))
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Settings',
        entityType: 'report_settings',
        entityName: 'Report Settings',
        details: `Updated report settings${settings.companyName ? ': company "' + settings.companyName + '"' : ''}`
      }).catch(() => {})
    }
  )

  // Generic settings get/set
  safeHandle('settings:get', (event, key: string) => {
    requireSession(event)
    return db.getSetting(key)
  })
  safeHandle('settings:set', async (event, key: string, value: string) => {
    await requirePermission(event, 'admin:settings')
    return db.setSetting(key, value)
  })

  safeHandle('settings:getUserSectionAccess', async (event) => {
    requireSession(event)
    const raw = await db.getSetting('userSectionAccess')
    return raw ? JSON.parse(raw) : []
  })

  safeHandle('settings:setUserSectionAccess', async (event, sectionIds: string[]) => {
    await requirePermission(event, 'admin:settings')
    await db.setSetting('userSectionAccess', JSON.stringify(sectionIds))
  })

  // Generic file save (for exports that need save dialog in Electron)
  safeHandle('file:saveDocx', async (event, data: number[], defaultName: string) => {
    requireSession(event)
    const result = await dialog.showSaveDialog({
      title: 'Save Document',
      defaultPath: defaultName,
      filters: [{ name: 'Word Documents', extensions: ['docx'] }]
    })
    if (result.canceled || !result.filePath) return { success: false }
    writeFileSync(result.filePath, Buffer.from(data))
    return { success: true, filePath: result.filePath }
  })

  // Export save: the renderer learns whether the file was really written (cancel / file open in Word).
  // The dialog opens in the last folder used; kept per Windows user (electron-store) across restarts
  const startExportDir = (): string => {
    const dir = store.get('lastExportDir')
    return typeof dir === 'string' && dir && existsSync(dir) ? dir : app.getPath('downloads')
  }
  const SAVE_FILTERS: Record<string, string> = {
    docx: 'Word Documents',
    pdf: 'PDF Documents',
    xlsx: 'Excel Workbooks',
    zip: 'ZIP Archives'
  }
  safeHandle('file:save', async (event, data: Uint8Array, defaultName: string) => {
    requireSession(event)
    const ext = extname(defaultName).slice(1).toLowerCase()
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Save',
      defaultPath: join(startExportDir(), basename(defaultName)),
      filters: ext ? [{ name: SAVE_FILTERS[ext] || ext.toUpperCase(), extensions: [ext] }] : []
    }
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { saved: false, cancelled: true }
    try {
      writeFileSync(result.filePath, Buffer.from(data))
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
        throw new Error(
          `${basename(result.filePath)} could not be saved: it is open in another program (e.g. Word) or the folder is read-only. Close it and export again.`,
          { cause: err }
        )
      throw new Error(
        `${basename(result.filePath)} could not be saved: ${(err as Error).message || code}`,
        { cause: err }
      )
    }
    store.set('lastExportDir', dirname(result.filePath))
    return { saved: true, filePath: result.filePath }
  })

  // Database Backup & Restore
  safeHandle('db:backup', async (event) => {
    const user = await requirePermission(event, 'admin:backup')
    const result = await dialog.showSaveDialog({
      title: 'Save Database Backup',
      defaultPath: `vessel-compliance-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON Files', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { success: false, message: 'Cancelled' }

    const backup = await db.backupDatabase()
    writeFileSync(result.filePath, JSON.stringify(backup, null, 2), 'utf-8')
    await db.setSetting('lastBackupDate', new Date().toISOString())
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'EXPORT',
      module: 'System',
      details: `Database backup exported to ${result.filePath}`
    }).catch(() => {})
    return { success: true, filePath: result.filePath }
  })

  safeHandle('db:restore', async (event) => {
    const user = await requirePermission(event, 'admin:backup')
    const result = await dialog.showOpenDialog({
      title: 'Select Backup File to Restore',
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (result.canceled || !result.filePaths[0]) return { success: false, message: 'Cancelled' }

    const filePath = result.filePaths[0]
    const raw = readFileSync(filePath, 'utf-8')
    let data: { tables?: unknown }
    try {
      data = JSON.parse(raw)
    } catch {
      return { success: false, message: 'Invalid JSON file' }
    }

    if (!data.tables || typeof data.tables !== 'object') {
      return { success: false, message: 'Invalid backup format: missing tables' }
    }

    await db.restoreDatabase(data as Parameters<typeof db.restoreDatabase>[0])
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'RESTORE',
      module: 'System',
      details: `Database restored from ${filePath}`
    }).catch(() => {})
    return { success: true }
  })

  safeHandle('db:getLastBackupDate', async (event) => {
    requireSession(event)
    return db.getSetting('lastBackupDate')
  })

  // Activity Log
  safeHandle(
    'activity:getLog',
    async (event, filters?: Parameters<typeof db.getActivityLog>[0]) => {
      await requirePermission(event, 'admin:activityLog')
      return await db.getActivityLog(filters || {})
    }
  )

  safeHandle(
    'activity:log',
    async (event, entry: Omit<Parameters<typeof db.logActivity>[0], 'userId' | 'username'>) => {
      const user = requireSession(event)
      return await db.logActivity({ ...entry, userId: user.id, username: user.username })
    }
  )

  // The page of a log entry's record (null = deleted since)
  safeHandle('activity:findRecord', async (event, id: string) => {
    await requirePermission(event, 'admin:activityLog')
    return findRecordTarget(db.pool!, String(id))
  })
  safeHandle('activity:getDistinctModules', async (event) => {
    requireSession(event)
    return await db.getActivityLogDistinctModules()
  })

  safeHandle('activity:getDistinctActions', async (event) => {
    requireSession(event)
    return await db.getActivityLogDistinctActions()
  })

  safeHandle('activity:getDistinctUsers', async (event) => {
    requireSession(event)
    return await db.getActivityLogDistinctUsers()
  })

  safeHandle('activity:getRetention', async (event) => {
    await requirePermission(event, 'admin:settings')
    return await db.getActivityLogRetention()
  })

  safeHandle('activity:setRetention', async (event, days: number) => {
    await requirePermission(event, 'admin:settings')
    await db.setActivityLogRetention(days)
    if (days > 0) {
      const deleted = await db.cleanupActivityLog(days)
      return { deleted }
    }
    return { deleted: 0 }
  })

  safeHandle('activity:cleanup', async (event) => {
    await requirePermission(event, 'admin:settings')
    const retention = await db.getActivityLogRetention()
    if (retention > 0) {
      const deleted = await db.cleanupActivityLog(retention)
      return { deleted }
    }
    return { deleted: 0 }
  })

  safeHandle('activity:getCount', async (event) => {
    requireSession(event)
    return await db.getActivityLogCount()
  })

  // Email Templates
  safeHandle('email:getTemplates', async (event, category?: string) => {
    requireSession(event)
    return db.getEmailTemplates(category || undefined)
  })

  safeHandle(
    'email:addTemplate',
    async (event, template: Omit<Parameters<typeof db.addEmailTemplate>[0], 'createdBy'>) => {
      const user = await requirePermission(event, 'email:manage')
      const result = await db.addEmailTemplate({ ...template, createdBy: user.id })
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'CREATE',
        module: 'Email',
        entityType: 'email_template',
        entityName: template.name,
        details: `Created email template ${template.name}`
      }).catch(() => {})
      return result
    }
  )

  safeHandle(
    'email:updateTemplate',
    async (event, id: string, updates: Parameters<typeof db.updateEmailTemplate>[1]) => {
      const user = await requirePermission(event, 'email:manage')
      const result = await db.updateEmailTemplate(id, updates)
      const templateName = updates.name || id
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Email',
        entityType: 'email_template',
        entityId: id,
        entityName: templateName,
        details: `Updated email template ${templateName}`
      }).catch(() => {})
      return result
    }
  )

  safeHandle('email:deleteTemplate', async (event, id: string) => {
    const user = await requirePermission(event, 'email:manage')
    const [tmplRows] = await db.pool!.query<RowDataPacket[]>(
      'SELECT name FROM email_templates WHERE id = ?',
      [id]
    )
    const templateName = tmplRows[0]?.name || id
    const result = await db.deleteEmailTemplate(id)
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Email',
      entityType: 'email_template',
      entityId: id,
      entityName: templateName,
      details: `Deleted email template ${templateName}`
    }).catch(() => {})
    return result
  })

  safeHandle('email:reorderTemplates', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'email:manage')
    return db.reorderEmailTemplates(orderedIds)
  })

  // ── Workflow Steps & Transitions ──
  safeHandle('workflow:getSteps', async (event) => {
    requireSession(event)
    return db.getWorkflowSteps()
  })

  safeHandle('workflow:addStep', async (event, step: Parameters<typeof db.addWorkflowStep>[0]) => {
    await requirePermission(event, 'admin:settings')
    return db.addWorkflowStep(step)
  })

  safeHandle(
    'workflow:updateStep',
    async (event, id: string, updates: Parameters<typeof db.updateWorkflowStep>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateWorkflowStep(id, updates)
    }
  )

  safeHandle('workflow:deleteStep', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteWorkflowStep(id)
  })

  safeHandle('workflow:reorderSteps', async (event, orderedIds: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderWorkflowSteps(orderedIds)
  })

  safeHandle('workflow:getTransitions', async (event) => {
    requireSession(event)
    return db.getWorkflowTransitions()
  })

  safeHandle(
    'workflow:addTransition',
    async (event, t: Parameters<typeof db.addWorkflowTransition>[0]) => {
      await requirePermission(event, 'admin:settings')
      return db.addWorkflowTransition(t)
    }
  )

  safeHandle(
    'workflow:updateTransition',
    async (event, id: string, updates: Parameters<typeof db.updateWorkflowTransition>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateWorkflowTransition(id, updates)
    }
  )

  safeHandle('workflow:deleteTransition', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteWorkflowTransition(id)
  })

  safeHandle(
    'workflow:moveQuotation',
    async (event, quotationId: string, toStepId: string, comment?: string, own?: string) => {
      const user = requireSession(event)
      // One move per quotation at a time (user 2026-11-03: a double click on Confirm reserved two
      // registry numbers). The second call waits, then sees the new step and is refused
      return db.withNamedLock(
        `vc_qmove_${quotationId}`,
        () => moveQuotationLocked(user, quotationId, toStepId, comment, own),
        60
      )
    }
  )

  // The sanctions check kept with an approval. Only a real approval is recorded as one (user
  // 2026-12-29: Export then Cancel left an "Approval" in the list). Never blocks the approval
  const recordApprovalScreening = async (quotationId: string, username: string): Promise<void> => {
    try {
      const r = await db.getQuotationScreeningParties(quotationId)
      await screenParties({
        input: r.parties,
        trigger: 'approval',
        contextType: 'quotation',
        contextId: quotationId,
        contextLabel: r.label,
        user: username
      })
    } catch (e) {
      console.error('[screening] approval:', e)
    }
  }

  const moveQuotationLocked = async (
    user: ReturnType<typeof requireSession>,
    quotationId: string,
    toStepId: string,
    comment?: string,
    own?: string
  ): Promise<{ success: true; revisionId?: string }> => {
    // Get current step
    const transitions = await db.getWorkflowTransitions()
    const [qRows] = await db.pool!.query<RowDataPacket[]>(
      `SELECT workflow_step_id, reference_number, status,
              (SELECT COUNT(*) FROM policy_documents pd WHERE pd.quotation_id = q.id) AS policies
         FROM quotations q WHERE q.id = ?`,
      [quotationId]
    )
    const currentStepId = qRows[0]?.workflow_step_id
    const hadNumber = !String(qRows[0]?.reference_number || 'DRAFT-').startsWith('DRAFT-')
    // The same steps the editor offers
    const userPerms = await db.resolveUserPermissions(user.id)
    const reachable = await db.getOfferedSteps(quotationId, userPerms, user.role === 'admin')
    if (!reachable.some((s) => s.id === toStepId))
      throw new Error(
        qRows[0]?.status === 'draft'
          ? 'This quotation cannot go to this step now: it has to be approved first, or someone moved it. Open it again to see where it is'
          : 'This quotation cannot go to this step now: someone may have moved it. Open it again to see where it is'
      )
    // Check if any transition in the path requires auto-revision
    const directTransition = transitions.find(
      (t) => t.fromStepId === currentStepId && t.toStepId === toStepId
    )
    // Sent back to Draft: the revision is what is edited, the one the client has stays as it is
    // (both moved before: the user was left in the old one, locked). Never approved: just back
    if (directTransition?.autoCreateRevision && qRows[0]?.status !== 'draft') {
      const revision = await db.createQuotationRevision(quotationId)
      return { success: true, revisionId: revision.id }
    }
    const steps = await db.getWorkflowSteps()
    const toStep = steps.find((s) => s.id === toStepId)
    const toApproved = !!toStep && toStep.name.toLowerCase() === 'approved'
    // Back from Approved to an earlier step: opened again to be edited. It keeps its number and
    // its row in the register (user 2026-12-25; before, the row was marked CANCELLED and the next
    // approval took a new number)
    const fromStep = steps.find((s) => s.id === currentStepId)
    // (from Sent too: it was approved before)
    const approvedOrder = steps.find((s) => s.name.toLowerCase() === 'approved')?.order
    const reopened =
      !!toStep &&
      !!fromStep &&
      approvedOrder !== undefined &&
      qRows[0]?.status !== 'draft' &&
      fromStep.order >= approvedOrder &&
      toStep.order < approvedOrder
    if (reopened) {
      if (user.role !== 'admin' && !userPerms.includes('quotations:edit'))
        throw new Error('You do not have the permission to edit quotations')
      if (Number(qRows[0]?.policies))
        throw new Error('This quotation has policies: create a revision to change it')
    }
    // Out of Under Review: approved, or sent back with the reason. Who asked is told
    let askedBy: string | null = null
    if (fromStep?.name.toLowerCase() === 'under review') {
      const [asked] = await db.pool!.query<RowDataPacket[]>(
        `SELECT user_id FROM quotation_workflow_log WHERE quotation_id = ? AND to_step_id = ?
          ORDER BY created_at DESC LIMIT 1`,
        [quotationId, currentStepId]
      )
      if (asked[0]?.user_id !== user.id) askedBy = asked[0]?.user_id || null
      if (askedBy && toStep?.isInitial && !comment?.trim())
        throw new Error('Write what has to be changed before sending it back')
    }

    // Moving TO "Approved": assign the real quotation number FIRST. If the registry write fails
    // (e.g. the Excel file is open) the quotation must stay where it is, not sit in Approved
    // with a draft number.
    let assignedRef: string | undefined
    if (toApproved) {
      try {
        assignedRef = await assignQuotationNumberViaRegistry(quotationId, own)
      } catch (e) {
        throw new Error(errorMessage(e) || 'Failed to assign quotation number', { cause: e })
      }
    }
    try {
      if (reopened) {
        // Before the move: what was approved, to show the approver what changed
        await keepApprovedContent(db.pool!, quotationId)
        await clearUnsentDate(db.pool!, quotationId)
      }
      await db.moveQuotationToStep(quotationId, toStepId, user.id, user.username, comment)
      if (toApproved) await db.updateQuotation(quotationId, { status: 'approved' })
      if (reopened) {
        await db.updateQuotation(quotationId, { status: 'draft' })
        // The next export is made from the settings as they are then, as for any draft
        await db.clearExportSnapshot(quotationId)
      }
    } catch (e) {
      // Step move failed after the number was assigned: give the number back
      if (toApproved && assignedRef && !hadNumber) {
        try {
          await db.releaseQuotationNumber(quotationId)
        } catch {
          /* best effort */
        }
      }
      throw e
    }
    // A revision that took over the policies of its quotation is converted once approved
    if (toApproved) await db.markQuotationConvertedIfCovered(quotationId)
    if (toApproved) void recordApprovalScreening(quotationId, user.username)

    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'WORKFLOW',
      module: 'Quotations',
      entityType: 'quotation',
      entityId: quotationId,
      entityName: assignedRef || '',
      details: `${reopened ? 'Reopened for editing: moved' : 'Moved'} to ${toStep?.name || 'unknown'}${comment ? ': ' + comment : ''}${own ? (own === KEEP_REGISTER_ROW ? ' (its row in the register was not updated)' : ' (number typed by hand)') : ''}`
    }).catch(() => {})
    // Notify users with relevant permissions about workflow transitions
    try {
      const toStepName = toStep?.name || 'unknown'
      // Resolve the quotation's reference so notifications identify WHICH quotation moved
      let quotationRef = assignedRef
      if (!quotationRef) {
        try {
          const [refRows] = await db.pool!.query<RowDataPacket[]>(
            'SELECT reference_number FROM quotations WHERE id = ?',
            [quotationId]
          )
          quotationRef = refRows[0]?.reference_number || ''
        } catch {
          quotationRef = ''
        }
      }
      // "Quotation Q/N/P/26/1896 (MV NAME) moved to Approved by Samer": which quotation, for
      // which vessel / fleet, and who moved it
      const subject = await db.quotationSubjectLabel(quotationId).catch(() => '')
      const who = user.fullName?.trim() || user.username
      const which = `Quotation${quotationRef ? ` ${quotationRef}` : ''}${subject ? ` (${subject})` : ''}`
      const movedTitle =
        toStepName.toLowerCase() === 'under review'
          ? `${which}: ${who} asks for approval`
          : `${which} moved to ${toStepName} by ${who}`
      // One notification per person: approvers, then the groups subscribed to workflow moves,
      // then (for a move that needs approval rights) the approval groups not told yet
      const notified = new Set<string>()
      const transitionsToStep = transitions.filter((t) => t.toStepId === toStepId)
      const needsApproval = transitionsToStep.some((t) => t.permissionKey === 'quotations:approve')
      void (async () => {
        if (askedBy && (toApproved || toStep?.isInitial)) {
          notified.add(askedBy)
          await db.notifyUser(
            askedBy,
            'workflow_action_needed',
            `${which} was ${toApproved ? 'approved' : 'sent back'} by ${who}`,
            comment || undefined,
            'quotation',
            quotationId
          )
        }
        await db.notifyUsersWithPermission(
          'quotations:approve',
          'workflow_action_needed',
          movedTitle,
          comment || undefined,
          'quotation',
          quotationId,
          user.id,
          notified
        )
        await db.notifyGroupsForEvent(
          'quotation_workflow',
          movedTitle,
          comment || undefined,
          'quotation',
          quotationId,
          user.id,
          notified
        )
        if (needsApproval)
          await db.notifyGroupsForEvent(
            'quotation_approval_needed',
            movedTitle,
            comment || undefined,
            'quotation',
            quotationId,
            user.id,
            notified
          )
      })().catch(() => {})
    } catch (err) {
      console.error('Workflow notification error:', err)
    }
    return { success: true }
  }

  safeHandle('workflow:assignQuotationNumber', async (event, quotationId: string, own?: string) => {
    const user = await requirePermission(event, 'quotations:approve')
    return db.withNamedLock(`vc_qmove_${quotationId}`, async () => {
      const ref = await assignQuotationNumberViaRegistry(quotationId, own)
      // Approved is a step of the workflow too: left at Draft it would ask to be approved again
      const approved = (await db.getWorkflowSteps()).find(
        (s) => s.name.toLowerCase() === 'approved'
      )
      const at = (await db.getQuotation(quotationId))?.workflowStepId
      const moves = await db.getWorkflowTransitions()
      if (approved && moves.some((t) => t.fromStepId === at && t.toStepId === approved.id))
        await db.moveQuotationToStep(quotationId, approved.id, user.id, user.username)
      await db.updateQuotation(quotationId, { status: 'approved' })
      return { referenceNumber: ref }
    })
  })

  safeHandle('quotationRegistry:getPath', async (event) => {
    requireSession(event)
    return db.getSetting('quotationRegistryPath') || ''
  })
  safeHandle('quotationRegistry:setPath', async (event, path: string) => {
    await requirePermission(event, 'admin:settings')
    await db.setSetting('quotationRegistryPath', path || '')
    return { success: true }
  })
  safeHandle('quotationRegistry:browse', async (event) => {
    await requirePermission(event, 'admin:settings')
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
    })
    return result.canceled ? null : result.filePaths[0]
  })

  safeHandle('policyRegistry:getPath', async (event) => {
    requireSession(event)
    return (await db.getSetting(POLICY_REGISTRY_KEY)) || ''
  })
  safeHandle('policyRegistry:setPath', async (event, path: string) => {
    await requirePermission(event, 'admin:settings')
    await db.setSetting(POLICY_REGISTRY_KEY, String(path || '').trim())
  })
  // Reads it only: the sheet, the next number and the columns the app fills
  safeHandle('policyRegistry:check', async (event, path: string): Promise<PolicyRegisterCheck> => {
    await requirePermission(event, 'admin:settings')
    return checkPolicyRegister(
      resolveFilePath(String(path)),
      await policyCodeNow(),
      await db.getUsedPolicyNumbers()
    )
  })

  safeHandle('workflow:getQuotationLog', async (event, quotationId: string) => {
    requireSession(event)
    return db.getQuotationWorkflowLog(quotationId)
  })

  safeHandle('workflow:getReachableSteps', async (event, quotationId: string) => {
    const user = requireSession(event)
    const userPerms = await db.resolveUserPermissions(user.id)
    return db.getOfferedSteps(quotationId, userPerms, user.role === 'admin')
  })

  // Survey Warranty Templates (Quotation Settings)
  safeHandle('surveyWarrantyTemplate:getAll', (event) => {
    requireSession(event)
    return db.getSurveyWarrantyTemplates()
  })
  safeHandle('surveyWarrantyTemplate:add', async (event, text: string, title?: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.addSurveyWarrantyTemplate(text, title)
  })
  safeHandle(
    'surveyWarrantyTemplate:update',
    async (event, id: string, text: string, title?: string) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateSurveyWarrantyTemplate(id, text, title)
    }
  )
  safeHandle('surveyWarrantyTemplate:delete', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteSurveyWarrantyTemplate(id)
  })
  safeHandle('surveyWarrantyTemplate:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'quotations:settings')
    return db.reorderSurveyWarrantyTemplates(ids)
  })

  // Survey Warranty Template Sets
  safeHandle('surveyWarrantyTemplateSet:getAll', (event) => {
    requireSession(event)
    return db.getSurveyWarrantyTemplateSets()
  })
  safeHandle(
    'surveyWarrantyTemplateSet:add',
    async (event, name: string, templateIds: string[]) => {
      await requirePermission(event, 'quotations:settings')
      return db.addSurveyWarrantyTemplateSet(name, templateIds)
    }
  )
  safeHandle(
    'surveyWarrantyTemplateSet:update',
    async (event, id: string, name: string, templateIds: string[]) => {
      await requirePermission(event, 'quotations:settings')
      return db.updateSurveyWarrantyTemplateSet(id, name, templateIds)
    }
  )
  safeHandle('surveyWarrantyTemplateSet:delete', async (event, id: string) => {
    await requirePermission(event, 'quotations:settings')
    return db.deleteSurveyWarrantyTemplateSet(id)
  })

  // Quotation Survey Warranties
  safeHandle('quotationSurveyWarranty:getAll', (event, quotationId: string) => {
    requireSession(event)
    return db.getQuotationSurveyWarranties(quotationId)
  })
  safeHandle(
    'quotationSurveyWarranty:set',
    async (
      event,
      quotationId: string,
      items: Parameters<typeof db.setQuotationSurveyWarranties>[1]
    ) => {
      requireSession(event)
      return db.setQuotationSurveyWarranties(quotationId, items)
    }
  )
  safeHandle(
    'quotationSurveyWarranty:add',
    async (event, data: Parameters<typeof db.addQuotationSurveyWarranty>[0]) => {
      requireSession(event)
      return db.addQuotationSurveyWarranty(data)
    }
  )
  safeHandle(
    'quotationSurveyWarranty:update',
    async (event, id: string, data: Parameters<typeof db.updateQuotationSurveyWarranty>[1]) => {
      requireSession(event)
      return db.updateQuotationSurveyWarranty(id, data)
    }
  )
  safeHandle('quotationSurveyWarranty:delete', async (event, id: string) => {
    requireSession(event)
    return db.deleteQuotationSurveyWarranty(id)
  })

  // ==================== Notifications ====================
  safeHandle(
    'notifications:get',
    async (event, opts?: { unreadOnly?: boolean; limit?: number; offset?: number }) => {
      const user = requireSession(event)
      return db.getNotifications(user.id, opts)
    }
  )

  safeHandle('notifications:getUnreadCount', async (event) => {
    const user = requireSession(event)
    return db.getUnreadNotificationCount(user.id)
  })

  safeHandle('notifications:markRead', async (event, id: string) => {
    const user = requireSession(event)
    return db.markNotificationRead(id, user.id)
  })

  safeHandle('notifications:markAllRead', async (event) => {
    const user = requireSession(event)
    return db.markAllNotificationsRead(user.id)
  })

  safeHandle('notifications:delete', async (event, id: string) => {
    const user = requireSession(event)
    return db.deleteNotification(id, user.id)
  })

  safeHandle('notifications:getUsernames', async (event) => {
    requireSession(event)
    const users = await db.getUsers()
    return users.map((u) => ({ id: u.id, username: u.username }))
  })

  // ==================== Database Health ====================
  safeHandle('db:getHealth', async (event) => {
    await requirePermission(event, 'admin:settings')
    return db.getDatabaseHealth()
  })

  // ==================== Recent Items ====================
  safeHandle('recent:get', async (event) => {
    const user = requireSession(event)
    return db.getRecentItems(user.id)
  })

  safeHandle(
    'recent:add',
    async (event, itemType: string, itemId: string, itemLabel: string, itemSublabel?: string) => {
      const user = requireSession(event)
      return db.addRecentItem(user.id, itemType, itemId, itemLabel, itemSublabel)
    }
  )

  // ==================== Notification Groups ====================
  safeHandle('notifGroup:getAll', async (event) => {
    requireSession(event)
    return db.getNotificationGroups()
  })

  safeHandle('notifGroup:add', async (event, name: string, description?: string) => {
    await requirePermission(event, 'admin:settings')
    return db.addNotificationGroup(name, description)
  })

  safeHandle('notifGroup:update', async (event, id: string, name: string, description?: string) => {
    await requirePermission(event, 'admin:settings')
    return db.updateNotificationGroup(id, name, description)
  })

  safeHandle('notifGroup:delete', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteNotificationGroup(id)
  })

  safeHandle('notifGroup:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderNotificationGroups(ids)
  })

  safeHandle('notifGroup:getMembers', async (event, groupId: string) => {
    requireSession(event)
    return db.getNotificationGroupMembers(groupId)
  })

  safeHandle('notifGroup:setMembers', async (event, groupId: string, userIds: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.setNotificationGroupMembers(groupId, userIds)
  })

  safeHandle('notifGroup:getSubscriptions', async (event, groupId: string) => {
    requireSession(event)
    return db.getNotificationGroupSubscriptions(groupId)
  })

  safeHandle(
    'notifGroup:setSubscriptions',
    async (event, groupId: string, eventTypes: string[]) => {
      await requirePermission(event, 'admin:settings')
      return db.setNotificationGroupSubscriptions(groupId, eventTypes)
    }
  )

  // Cleanup old read notifications once the startup connection is made
  void dbStartupDone.then(() => {
    if (db.pool) db.deleteOldNotifications(90).catch(() => {})
  })

  createWindow()

  // Start the compliance scheduler after window is created
  complianceScheduler.start()

  // Start the daily alert scheduler
  const dailyAlertScheduler = new DailyAlertScheduler(db)
  // Its settings (enabled, time) live in the DB: start once the startup connection is made
  void dbStartupDone.then(() => {
    if (db.pool) void dailyAlertScheduler.start().catch((e) => console.error('[DailyAlerts]', e))
  })

  safeHandle('dailyAlerts:runNow', async (event) => {
    await requirePermission(event, 'admin:settings')
    await dailyAlertScheduler.run()
    return { success: true }
  })

  safeHandle('dailyAlerts:getLastRun', async (event) => {
    requireSession(event)
    return db.getSetting('daily_alerts_last_run')
  })

  // Global Search
  safeHandle('global:search', async (event, query: string) => {
    requireSession(event)
    return db.globalSearch(query)
  })

  // ==================== Column Preferences ====================
  safeHandle('columnPrefs:get', async (event, pageKey: string) => {
    const user = requireSession(event)
    return db.getUserColumnPrefs(user.id, pageKey)
  })

  safeHandle('columnPrefs:set', async (event, pageKey: string, columnIds: string[]) => {
    const user = requireSession(event)
    return db.setUserColumnPrefs(user.id, pageKey, columnIds)
  })

  // ==================== Bulk Operations ====================
  safeHandle('bulk:assignFleet', async (event, vesselIds: string[], fleetId: string) => {
    const user = await requirePermission(event, 'vessels:edit')
    await db.bulkAssignFleet(vesselIds, fleetId)
    try {
      const [fRows] = await db.pool!.query<RowDataPacket[]>(
        'SELECT name FROM fleets WHERE id = ?',
        [fleetId]
      )
      const fleetName = fRows[0]?.name || fleetId
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: 'UPDATE',
        module: 'Fleets',
        entityType: 'fleet',
        entityId: fleetId,
        entityName: fleetName,
        details: `Bulk assigned ${vesselIds.length} vessel(s) to fleet ${fleetName}`
      }).catch(() => {})
    } catch {
      /* do not block */
    }
  })

  safeHandle('db:getInactiveVesselPolicies', (event, vesselIds: string[]) => {
    requireSession(event)
    return db.getInactiveVesselPolicies(Array.isArray(vesselIds) ? vesselIds : [])
  })
  safeHandle(
    'bulk:setVesselStatus',
    async (event, vesselIds: string[], isActive: boolean, restorePolicyIds?: string[]) => {
      const user = await requirePermission(event, 'vessels:edit')
      const changed = await db.bulkSetVesselStatus(
        vesselIds,
        isActive,
        user.username,
        restorePolicyIds
      )
      for (const v of changed)
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Vessels',
          entityType: 'vessel',
          entityId: v.id,
          entityName: v.name,
          details: `Updated vessel ${v.name}: ${isActive ? 'Activated' : 'Deactivated'}`
        }).catch(() => {})
    }
  )

  safeHandle('bulk:deleteEntities', async (event, entityIds: string[]) => {
    await requirePermission(event, 'entities:delete')
    return db.bulkDeleteEntities(entityIds)
  })

  // ==================== Report Builder ====================
  safeHandle('reports:getSaved', async (event) => {
    const user = requireSession(event)
    return db.getSavedReports(user.id)
  })

  /** May change or delete a saved report made by someone else */
  const managesReports = async (event: Electron.IpcMainInvokeEvent): Promise<boolean> =>
    requirePermission(event, 'admin:settings').then(
      () => true,
      () => false
    )

  safeHandle(
    'reports:save',
    async (
      event,
      data: {
        id?: string
        name: string
        description?: string | null
        dataSource: string
        config: ReportConfig | ReportSpec
        isShared?: boolean
      }
    ) => {
      const user = await requirePermission(event, 'reports:view')
      if (data.id) {
        await db.updateSavedReport(
          data.id,
          {
            name: data.name,
            description: data.description,
            dataSource: data.dataSource,
            config: data.config,
            isShared: data.isShared
          },
          (await managesReports(event)) ? null : user.id
        )
        return { id: data.id }
      } else {
        return db.addSavedReport({
          name: data.name,
          description: data.description,
          dataSource: data.dataSource,
          config: data.config,
          createdBy: user.id,
          isShared: data.isShared
        })
      }
    }
  )

  safeHandle('reports:delete', async (event, id: string) => {
    const user = requireSession(event)
    // Only the report's creator (or an admin-settings holder) may delete a saved report
    return db.deleteSavedReport(id, (await managesReports(event)) ? null : user.id)
  })

  // The records the Report Builder works on: only those the user may open elsewhere in the app
  safeHandle('reports:data', async (event) => {
    await requirePermission(event, 'reports:view')
    const may = (key: string): Promise<boolean> =>
      requirePermission(event, key).then(
        () => true,
        () => false
      )
    const [vessels, companies, policies, fleets, documents, surveys] = await Promise.all(
      ['vessels', 'entities', 'policies', 'fleets', 'documents', 'surveys'].map((a) =>
        may(`${a}:view`)
      )
    )
    return db.getReportData({ vessels, companies, policies, fleets, documents, surveys })
  })

  safeHandle('reports:run', async (event, dataSource: string, config: ReportConfig) => {
    await requirePermission(event, 'reports:view')
    const needs: Record<string, string> = {
      quotations: 'quotations:view',
      policyDocuments: 'policies:view',
      documents: 'documents:view',
      surveys: 'surveys:view',
      warranties: 'surveys:view'
    }
    if (needs[dataSource]) await requirePermission(event, needs[dataSource])
    return db.runReport(dataSource, config)
  })

  // ==================== Document Templates ====================
  safeHandle('docTemplate:getAll', (event, category?: string) => {
    requireSession(event)
    return db.getDocumentTemplates(category)
  })

  safeHandle('docTemplate:getById', (event, id: string) => {
    requireSession(event)
    return db.getDocumentTemplateById(id)
  })

  safeHandle(
    'docTemplate:add',
    async (
      event,
      data: {
        name: string
        description?: string | null
        category: string
        fileName?: string | null
        fileData?: number[] | null // Uint8Array serialized as number array through IPC
        placeholders?: string[] | null
        body?: string | null
      }
    ) => {
      const user = await requirePermission(event, 'admin:settings')
      const buf = data.fileData && Array.isArray(data.fileData) ? Buffer.from(data.fileData) : null
      return db.addDocumentTemplate({
        name: data.name,
        description: data.description,
        category: data.category,
        fileName: data.fileName || null,
        fileData: buf,
        placeholders: data.placeholders,
        body: data.body,
        createdBy: user.id
      })
    }
  )

  safeHandle(
    'docTemplate:update',
    async (event, id: string, data: Parameters<typeof db.updateDocumentTemplate>[1]) => {
      await requirePermission(event, 'admin:settings')
      return db.updateDocumentTemplate(id, data)
    }
  )

  safeHandle(
    'docTemplate:replaceFile',
    async (
      event,
      id: string,
      data: {
        fileName: string
        fileData: number[]
        placeholders: string[] | null
      }
    ) => {
      await requirePermission(event, 'admin:settings')
      const buf = Buffer.from(data.fileData)
      return db.updateDocumentTemplateFile(id, data.fileName, buf, data.placeholders)
    }
  )

  safeHandle('docTemplate:delete', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    return db.deleteDocumentTemplate(id)
  })

  safeHandle('docTemplate:reorder', async (event, ids: string[]) => {
    await requirePermission(event, 'admin:settings')
    return db.reorderDocumentTemplates(ids)
  })

  safeHandle(
    'docTemplate:generate',
    async (
      event,
      templateId: string,
      context: {
        vesselId?: string
        policyId?: string
        entityId?: string
      }
    ) => {
      const user = requireSession(event)
      const template = await db.getDocumentTemplateById(templateId)
      if (!template) throw new Error('Template not found')

      // Build replacement map from context
      const replacements: Record<string, string> = {
        '{{today}}': new Date().toISOString().split('T')[0],
        '{{userName}}': user.username
      }

      // Load company name from report settings
      try {
        const settingsJson = await db.getSetting('reportSettings')
        if (settingsJson) {
          const settings = JSON.parse(settingsJson)
          if (settings.companyName) replacements['{{companyName}}'] = settings.companyName
        }
      } catch {
        /* no company name: placeholder left as is */
      }

      // Load vessel data if provided
      if (context.vesselId) {
        try {
          const [vesselRows] = await db.pool!.query<RowDataPacket[]>(
            'SELECT v.*, fs.name AS flagStateName FROM vessels v LEFT JOIN flag_states fs ON v.flag_state_id = fs.id WHERE v.id = ?',
            [context.vesselId]
          )
          const vessel = vesselRows[0]
          if (vessel) {
            replacements['{{vesselName}}'] = vessel.name || ''
            replacements['{{imoNumber}}'] = vessel.imo_number || ''
            replacements['{{registryNumber}}'] = vessel.registry_number || ''
            replacements['{{vesselType}}'] = vessel.vessel_type || ''
            replacements['{{flagState}}'] = vessel.flagStateName || ''
            replacements['{{grossTonnage}}'] = vessel.gross_tonnage
              ? String(vessel.gross_tonnage)
              : ''
            replacements['{{builtYear}}'] = vessel.built_year ? String(vessel.built_year) : ''
            replacements['{{rebuiltYear}}'] = vessel.rebuilt_year ? String(vessel.rebuilt_year) : ''
            replacements['{{classification}}'] = vessel.classification_society || ''

            // Load customer entity
            if (vessel.customer_id) {
              const [entityRows] = await db.pool!.query<RowDataPacket[]>(
                'SELECT name, email FROM entities WHERE id = ?',
                [vessel.customer_id]
              )
              const entity = entityRows[0]
              if (entity) {
                if (vessel.customer_type === 'broker') {
                  replacements['{{brokerName}}'] = entity.name || ''
                } else {
                  replacements['{{customerName}}'] = entity.name || ''
                  replacements['{{customerEmail}}'] = entity.email || ''
                }
              }
            }
          }
        } catch (e) {
          console.error('Template generate - vessel load error:', e)
        }
      }

      // Load entity data if provided
      if (context.entityId) {
        try {
          const [entityRows] = await db.pool!.query<RowDataPacket[]>(
            'SELECT name, email, phone FROM entities WHERE id = ?',
            [context.entityId]
          )
          const entity = entityRows[0]
          if (entity) {
            replacements['{{customerName}}'] = entity.name || ''
            replacements['{{customerEmail}}'] = entity.email || ''
          }
        } catch (e) {
          console.error('Template generate - entity load error:', e)
        }
      }

      // Load policy data if provided
      if (context.policyId) {
        try {
          const [policyRows] = await db.pool!.query<RowDataPacket[]>(
            `SELECT vdp.*, pt.name AS policyTypeName
           FROM vessel_dynamic_policies vdp
           LEFT JOIN policy_types pt ON vdp.policy_type_id = pt.id
           WHERE vdp.id = ?`,
            [context.policyId]
          )
          const policy = policyRows[0]
          if (policy) {
            replacements['{{policyNumber}}'] = policy.policy_number || ''
            replacements['{{policyType}}'] = policy.policyTypeName || ''

            // Load policy values for inception/expiry
            const [valueRows] = await db.pool!.query<RowDataPacket[]>(
              `SELECT vpv.value_text, vpv.value_date, ptc.name AS charName
             FROM vessel_policy_values vpv
             JOIN policy_type_characteristics ptc ON vpv.characteristic_id = ptc.id
             WHERE vpv.dynamic_policy_id = ?`,
              [context.policyId]
            )
            for (const v of valueRows) {
              const nameL = (v.charName || '').toLowerCase()
              if (nameL.includes('inception') || nameL.includes('start')) {
                replacements['{{inceptionDate}}'] = v.value_date || v.value_text || ''
              }
              if (nameL.includes('end') || nameL.includes('expiry')) {
                replacements['{{expiryDate}}'] = v.value_date || v.value_text || ''
              }
              if (nameL.includes('premium')) {
                replacements['{{premiumAmount}}'] = v.value_text || ''
              }
              if (nameL.includes('currency')) {
                replacements['{{currency}}'] = v.value_text || ''
              }
            }
          }
        } catch (e) {
          console.error('Template generate - policy load error:', e)
        }
      }

      // Process the docx using JSZip
      if (!template.fileData) throw new Error('This template has no Word file')
      const zip = await JSZip.loadAsync(template.fileData)

      // Process all XML parts that may contain text (document.xml, headers, footers)
      const xmlParts = Object.keys(zip.files).filter(
        (name: string) => name.startsWith('word/') && name.endsWith('.xml')
      )

      for (const partName of xmlParts) {
        let xml: string = await zip.file(partName)!.async('string')

        // Handle split runs: Word may split {{placeholder}} across multiple <w:t> elements
        // Strategy: find <w:r> sequences where concatenated <w:t> text contains {{...}}
        // First, try simple replacement for non-split placeholders
        for (const [placeholder, value] of Object.entries(replacements)) {
          xml = xml.split(placeholder).join(value)
        }

        // Handle split runs: concatenate <w:t> elements within <w:p> paragraphs,
        // replace placeholders, then reconstruct
        xml = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (paragraph: string) => {
          // Extract all text from <w:t> elements in this paragraph
          const textParts: { fullMatch: string; text: string }[] = []
          const tRegex = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g
          let tMatch: RegExpExecArray | null
          while ((tMatch = tRegex.exec(paragraph)) !== null) {
            textParts.push({ fullMatch: tMatch[0], text: tMatch[1] })
          }
          if (textParts.length < 2) return paragraph

          const combined = textParts.map((t) => t.text).join('')
          // Check if the combined text contains any unreplaced placeholder
          if (!combined.includes('{{')) return paragraph

          // Replace in the combined text
          let replaced = combined
          for (const [placeholder, value] of Object.entries(replacements)) {
            replaced = replaced.split(placeholder).join(value)
          }

          if (replaced === combined) return paragraph

          // Put the replaced text into the first <w:t> and empty the rest
          let result = paragraph
          let first = true
          for (const part of textParts) {
            if (first) {
              const preserveSpace = '<w:t xml:space="preserve">' + replaced + '</w:t>'
              result = result.replace(part.fullMatch, preserveSpace)
              first = false
            } else {
              result = result.replace(part.fullMatch, '<w:t></w:t>')
            }
          }
          return result
        })

        zip.file(partName, xml)
      }

      const outputBuffer = await zip.generateAsync({ type: 'nodebuffer' })
      return { data: Array.from(outputBuffer as Buffer), fileName: template.fileName }
    }
  )

  // --- T&C Templates ---
  safeHandle('tc:getTemplate', async (event, typeCode: string) => {
    requireSession(event)
    return db.getTcTemplate(typeCode)
  })

  safeHandle('tc:getTemplateFile', async (event, typeCode: string) => {
    requireSession(event)
    const buf = await db.getTcTemplateFile(typeCode)
    if (!buf) return null
    return Array.from(buf as Buffer)
  })

  safeHandle('tc:getAllTemplates', async (event) => {
    requireSession(event)
    return db.getAllTcTemplates()
  })

  // Multiple named templates per type (html rich-text or uploaded docx)
  safeHandle('tc:listByType', async (event, typeCode: string) => {
    requireSession(event)
    return db.getTcTemplatesByType(typeCode)
  })
  safeHandle('tc:getById', async (event, id: string) => {
    requireSession(event)
    return db.getTcTemplateById(id)
  })
  safeHandle('tc:getFileById', async (event, id: string) => {
    requireSession(event)
    const buf = await db.getTcTemplateFileById(id)
    return buf ? Array.from(buf as Buffer) : null
  })
  safeHandle(
    'tc:create',
    async (
      event,
      data: {
        typeCode: string
        name: string
        kind: 'html' | 'docx'
        contentHtml?: string | null
        fileData?: number[] | null
        fileName?: string | null
        makeDefault?: boolean
      }
    ) => {
      await requirePermission(event, 'admin:settings')
      const id = await db.createTcTemplate({
        typeCode: data.typeCode,
        name: data.name,
        kind: data.kind,
        contentHtml: data.contentHtml ?? null,
        fileData: data.fileData ? Buffer.from(data.fileData) : null,
        fileName: data.fileName ?? null,
        makeDefault: data.makeDefault
      })
      return db.getTcTemplateById(id)
    }
  )
  safeHandle(
    'tc:update',
    async (
      event,
      id: string,
      updates: {
        name?: string
        contentHtml?: string | null
        fileData?: number[] | null
        fileName?: string | null
      }
    ) => {
      await requirePermission(event, 'admin:settings')
      await db.updateTcTemplate(id, {
        name: updates.name,
        contentHtml: updates.contentHtml,
        fileData:
          updates.fileData === undefined
            ? undefined
            : updates.fileData
              ? Buffer.from(updates.fileData)
              : null,
        fileName: updates.fileName
      })
      return db.getTcTemplateById(id)
    }
  )
  safeHandle('tc:setDefault', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    await db.setDefaultTcTemplate(id)
  })
  safeHandle('tc:deleteById', async (event, id: string) => {
    await requirePermission(event, 'admin:settings')
    await db.deleteTcTemplateById(id)
  })

  // Convert a DOCX buffer straight to PDF bytes (used for T&C preview + single-pass PDF+T&C)
  safeHandle(
    'convert:docxBufferToPdf',
    async (event, data: { docxData: number[]; fileName?: string }) => {
      requireSession(event)
      const { convertDocxToPdf } = await import('./services/DocxToPdfService')
      const base = (data.fileName || 'document').replace(/[^a-zA-Z0-9._-]/g, '_')
      const docxPath = join(tmpdir(), `${base}_${Date.now()}.docx`)
      writeFileSync(docxPath, Buffer.from(data.docxData))
      let pdfPath = ''
      try {
        pdfPath = await convertDocxToPdf(docxPath)
        const { countPdfPages } = await import('./services/DocxToPdfService')
        const pdfData = readFileSync(pdfPath)
        return {
          data: Array.from(pdfData),
          fileName: `${base}.pdf`,
          pageCount: await countPdfPages(pdfPath)
        }
      } finally {
        try {
          unlinkSync(docxPath)
        } catch {
          /* ignore */
        }
        try {
          if (pdfPath) unlinkSync(pdfPath)
        } catch {
          /* ignore */
        }
      }
    }
  )

  // --- DOCX-to-PDF Conversion & Merging ---
  const assertExt = (filePath: unknown, exts: string[]): string => {
    if (typeof filePath !== 'string' || !filePath) throw new Error('Invalid file path')
    const ext = extname(filePath).toLowerCase()
    if (!exts.includes(ext)) throw new Error(`Unsupported file type: ${ext || 'none'}`)
    return filePath
  }

  safeHandle('convert:docxToPdf', async (event, docxPath: string) => {
    requireSession(event)
    assertExt(docxPath, ['.docx'])
    const { convertDocxToPdf } = await import('./services/DocxToPdfService')
    return convertDocxToPdf(docxPath)
  })

  safeHandle('convert:countPdfPages', async (event, pdfPath: string) => {
    requireSession(event)
    assertExt(pdfPath, ['.pdf'])
    const { countPdfPages } = await import('./services/DocxToPdfService')
    return countPdfPages(pdfPath)
  })

  safeHandle('convert:mergePdfs', async (event, pdfPaths: string[], outputPath: string) => {
    requireSession(event)
    if (!Array.isArray(pdfPaths) || pdfPaths.length === 0) throw new Error('No PDF files to merge')
    pdfPaths.forEach((p) => assertExt(p, ['.pdf']))
    assertExt(outputPath, ['.pdf'])
    const { mergePdfs } = await import('./services/DocxToPdfService')
    await mergePdfs(pdfPaths, outputPath)
    return outputPath
  })

  safeHandle(
    'convert:setDocxPageStart',
    async (event, data: { fileData: number[]; startPage: number }) => {
      requireSession(event)
      const { setDocxPageStart } = await import('./services/DocxToPdfService')
      const buf = Buffer.from(data.fileData)
      const result = await setDocxPageStart(buf, data.startPage)
      return Array.from(result)
    }
  )

  // Pages of the type's default T&C: a policy exported on its own still counts them in
  // "Page X of Y". A Word T&C is counted once (a Word conversion) and kept on the template; a
  // rich-text one is sent rendered (sectionDocx) and counted per content; null = no T&C
  safeHandle(
    'tc:pageCount',
    async (event, typeCode: string, sectionDocx?: number[], id?: string) => {
      requireSession(event)
      const tpl = id
        ? await db.getTcTemplateById(String(id))
        : await db.getDefaultTcTemplate(String(typeCode))
      if (tpl?.kind === 'html') {
        if (!Array.isArray(sectionDocx) || !sectionDocx.length) return null
        const { docxPageCount } = await import('./services/DocxToPdfService')
        const n = await docxPageCount(Buffer.from(sectionDocx), tmpdir(), `tc_count_${Date.now()}`)
        return n > 0 ? n : null
      }
      if (!tpl || !tpl.hasFile) return null
      if (Number(tpl.pageCount) > 0) return Number(tpl.pageCount)
      const buf = await db.getTcTemplateFileById(tpl.id)
      if (!buf) return null
      const { tcTemplatePageCount } = await import('./services/DocxToPdfService')
      const n = await tcTemplatePageCount(buf as Buffer, tmpdir(), `tc_count_${Date.now()}`)
      if (n > 0) await db.setTcTemplatePageCount(tpl.id, n)
      return n > 0 ? n : null
    }
  )
  safeHandle(
    'convert:buildPolicyWithTC',
    async (
      event,
      data: {
        policyDocxData: number[]
        tcTypeCode: string
        filePrefix: string
        policyNumber?: string
        policyTypeTitle?: string
        /** Only count the pages (policy + T&C), no merged PDF */
        countOnly?: boolean
        /** Total to print in the T&C footer (the policy DOCX already carries it) */
        totalPages?: number
      }
    ) => {
      requireSession(event)
      const { buildPolicyWithTC } = await import('./services/DocxToPdfService')

      const policyBuf = Buffer.from(data.policyDocxData)

      // Get the T&C template file from DB
      const tcBuf = await db.getTcTemplateFile(data.tcTypeCode)
      if (!tcBuf) {
        throw new Error('No T&C template found for this policy type')
      }

      const outputDir = tmpdir()
      const { pdfPath, tempFiles, totalPages, policyPages, tcPages } = await buildPolicyWithTC(
        policyBuf,
        tcBuf as Buffer,
        outputDir,
        data.filePrefix,
        data.policyNumber,
        data.policyTypeTitle,
        { countOnly: data.countOnly, totalPages: data.totalPages }
      )

      // Read the merged PDF and return as array
      const pdfData = pdfPath ? readFileSync(pdfPath) : Buffer.alloc(0)

      // Clean up temp files
      for (const f of tempFiles) {
        try {
          unlinkSync(f)
        } catch {
          /* ignore */
        }
      }

      return {
        data: Array.from(pdfData),
        fileName: `${data.filePrefix}.pdf`,
        totalPages,
        policyPages,
        tcPages
      }
    }
  )

  // --- Signed scan + T&C ---
  // The policy is printed "for signing" (its footer already counts the T&C pages), signed and
  // scanned; the T&C is then added to the scan, numbered from the page after it. The picked file
  // is remembered here, so the append step reads only a file the user chose in this dialog.
  let pickedScanPath = ''
  safeHandle('tcScan:pick', async (event) => {
    requireSession(event)
    const win = BrowserWindow.fromWebContents(event.sender)
    const opts = {
      title: 'Choose the signed, scanned policy',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile' as const]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return { canceled: true }
    pickedScanPath = res.filePaths[0]
    const { countPdfPages } = await import('./services/DocxToPdfService')
    return {
      canceled: false,
      fileName: basename(pickedScanPath),
      pages: await countPdfPages(pickedScanPath)
    }
  })
  safeHandle(
    'tcScan:append',
    async (
      event,
      data: {
        tcTypeCode: string
        filePrefix: string
        policyNumber?: string
        policyTypeTitle?: string
      }
    ) => {
      requireSession(event)
      if (!pickedScanPath) throw new Error('Choose the scanned policy first')
      const tpl = await db.getDefaultTcTemplate(data.tcTypeCode)
      if (!tpl) {
        // No T&C for this policy type: the signed scan is the whole document
        const { countPdfPages } = await import('./services/DocxToPdfService')
        try {
          return {
            data: Array.from(readFileSync(pickedScanPath)),
            scanPages: await countPdfPages(pickedScanPath),
            tcPages: 0
          }
        } finally {
          pickedScanPath = ''
        }
      }
      const tcBuf = tpl.hasFile ? await db.getTcTemplateFileById(tpl.id) : null
      if (!tcBuf)
        throw new Error(
          'The T&C for this policy type is written in the app (rich text). Adding it to a scan needs the Word file: upload it in Policy Settings, T&C Templates, and make it the default.'
        )
      const { appendTcToPdf, removeTempFiles } = await import('./services/DocxToPdfService')
      const prefix = (data.filePrefix || 'policy').replace(/[^a-zA-Z0-9._-]/g, '_')
      const { pdfPath, tempFiles, scanPages, tcPages } = await appendTcToPdf(
        readFileSync(pickedScanPath),
        tcBuf as Buffer,
        tmpdir(),
        `${prefix}_${Date.now()}`,
        data.policyNumber,
        data.policyTypeTitle
      )
      try {
        return { data: Array.from(readFileSync(pdfPath)), scanPages, tcPages }
      } finally {
        removeTempFiles(tempFiles)
        pickedScanPath = ''
      }
    }
  )

  // ==================== Signed scans ====================
  // One PDF from the user's scan folder, split by page into the signed documents of a policy made
  // outside the app (a vessel policy record): named, completed with the T&C and filed. The
  // renderer sends the scan's name, never its path: it is a file of the user's own scan folder.
  // PDFs the user adds to an open scan come with their path, from anywhere.
  const userScanFolder = async (userId: string): Promise<string> => {
    const folder = await db.getUserScanFolder(userId)
    if (!folder) throw new Error('Choose your scan folder first')
    if (!existsSync(folder))
      throw new Error(`Your scan folder ${folder} was not found: it was moved or is offline`)
    return folder
  }
  type ScanRecord = NonNullable<Awaited<ReturnType<typeof db.getSignedScanRecord>>>
  type ScanPlace = { folder: string; base: string; exists: boolean }
  type ScanPlaced = {
    record: ScanRecord
    place: ScanPlace | null
    placeError?: string
    startYear: number
    askYears: number[] | null
  }
  const signedScanTarget = async (
    of: string | { vesselId: string; policyTypeId: string; policyNumber: string },
    chosenFolder?: string | null,
    when?: SignedScanWhen,
    /** Also a policy made in the app (an endorsement of it) */
    anyPolicy = false,
    /** The signed scan of an endorsement: kept beside the policy the app made */
    inOwnFolder = false
  ): Promise<ScanPlaced> => {
    const record =
      typeof of === 'object'
        ? await db.getSignedScanDraft(
            String(of.vesselId),
            String(of.policyTypeId),
            String(of.policyNumber || '')
          )
        : await db.getSignedScanRecord(String(of))
    if (!record) throw new Error('The policy was not found on the vessel')
    if (record.policyDocumentId && !anyPolicy)
      throw new Error('This policy was created in the app: use Sign on its policy page')
    if (!hasRealPolicyNumber(record.policyNumber))
      throw new Error(
        'Enter the policy number on the vessel policy first: the files are named by it'
      )
    // The year the policy starts in: its own date first, then the one on the scan
    const recorded =
      typeof of === 'string'
        ? signedScanFields(
            await db.getPolicyTypeCharacteristics(record.policyTypeId),
            await db.getVesselPolicyValues(of)
          ).find((f) => f.key === 'inception')?.current
        : null
    const startYear = folderYear(Number(String(recorded || when?.start || '').slice(0, 4)))
    const open = (stored: string): string => normalize(resolveFilePath(stored))
    const placeIn = (dir: string): ScanPlaced => {
      const place = resolveSignedFolder(
        dir,
        record.policyNumber,
        folderYear(when?.years?.[startYear] || startYear)
      )
      const askYears = place.byYear ? yearsToAsk(place.base, startYear, localTodayISO()) : null
      return { record, place, startYear, askYears }
    }
    try {
      if (chosenFolder) return placeIn(open(chosenFolder))
      // The folder this policy's files already went to (an endorsement comes months later)
      if (record.signedFolder && existsSync(open(record.signedFolder))) {
        const folder = open(record.signedFolder)
        return {
          record,
          place: {
            folder,
            base: record.vesselFolder
              ? policyBaseFolder(open(record.vesselFolder))
              : dirname(folder),
            exists: true
          },
          startYear,
          askYears: null
        }
      }
      if (inOwnFolder && record.policyDocumentId) {
        const stored = await db.getPolicyExportFolder(record.policyDocumentId)
        const own = stored && open(stored)
        if (own && existsSync(own)) {
          const folder = basename(own).toLowerCase() === 'pdf' ? own : join(own, 'PDF')
          return {
            record,
            place: { folder, base: policyBaseFolder(own), exists: existsSync(folder) },
            startYear,
            askYears: null
          }
        }
      }
      if (record.vesselFolder) return placeIn(policyBaseFolder(open(record.vesselFolder)))
      return { record, place: null, startYear, askYears: null }
    } catch (err) {
      return {
        record,
        place: null,
        placeError: (err as Error).message,
        startYear,
        askYears: null
      }
    }
  }
  // ── Endorsements written in the endorsement window (any policy) ──
  /** Where the Word file goes: the folder of the policy's year, beside its PDF folder */
  const endorsementPlace = async (
    vesselPolicyId: string,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ): Promise<EndorsementFolder & { base: string | null }> => {
    const placed = await signedScanTarget(vesselPolicyId, chosenFolder, when, true)
    const { record, place, startYear, askYears, placeError } = placed
    // A policy of the app has its own folder
    if (record.policyDocumentId && !chosenFolder) {
      const stored = await db.getPolicyExportFolder(record.policyDocumentId)
      const own = stored && normalize(resolveFilePath(stored))
      if (own && existsSync(own))
        return { folder: own, exists: true, base: null, startYear, askYears: null }
    }
    if (!place) {
      const docs = await db.getVesselDocumentsFolder(record.vesselId)
      return {
        folder: null,
        exists: false,
        base: null,
        startYear,
        askYears: null,
        error: placeError,
        suggestedFolder: vesselFolderFrom([docs.folder, ...docs.candidates], record.vesselName)
      }
    }
    const folder =
      basename(place.folder).toLowerCase() === 'pdf' ? dirname(place.folder) : place.folder
    return { folder, exists: existsSync(folder), base: place.base, startYear, askYears }
  }
  safeHandle('endorsement:ofRecord', async (event, vesselPolicyId: string) => {
    requireSession(event)
    return db.getEndorsementsOfRecord(String(vesselPolicyId))
  })
  safeHandle(
    'endorsement:folder',
    async (
      event,
      vesselPolicyId: string,
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<EndorsementFolder> => {
      await requirePermission(event, 'policies:manage')
      const { folder, exists, startYear, askYears, error, suggestedFolder } =
        await endorsementPlace(String(vesselPolicyId), chosenFolder, when)
      return { folder, exists, startYear, askYears, error, suggestedFolder }
    }
  )
  safeHandle('endorsement:saveAll', async (event, list: EndorsementToSave[]) => {
    const user = await requirePermission(event, 'policies:manage')
    if (!Array.isArray(list) || !list.length || list.length > 50) throw new Error('Nothing to save')
    const isDate = (d: unknown): boolean => /^\d{4}-\d\d-\d\d$/.test(String(d || ''))
    for (const e of list) {
      const problem = endorsementProblem(e.page)
      if (problem) throw new Error(problem)
      if (!(Number.isInteger(e.number) && e.number > 0 && e.number < 1000))
        throw new Error('Enter the number of the endorsement')
      if (!e.subject?.trim()) throw new Error('Enter the subject of the endorsement')
      if (e.earlier.some((x) => !isDate(x.date) || !x.subject.trim() || !(x.number > 0)))
        throw new Error('An earlier endorsement needs its subject and its date')
      if (e.page.dates.some((d) => !isDate(d.date))) throw new Error('Enter the effective date')
    }
    const ids = await db.saveEndorsements(list, user.id)
    for (const [i, e] of list.entries())
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: e.id ? 'UPDATE' : 'CREATE',
        module: 'Policies',
        entityType: 'endorsement',
        entityId: ids[i],
        entityName: `Endorsement No. ${e.number}`,
        details: `${e.id ? 'Changed' : 'Wrote'} endorsement No. ${e.number} ${e.subject} of ${e.page.policyNumber} (${e.page.vesselName})`
      }).catch(() => {})
    return ids
  })
  // The Word file, once the parties it names passed the sanctions check
  safeHandle(
    'endorsement:writeFile',
    async (
      event,
      id: string,
      files: EndorsementFiles,
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<EndorsementWritten> => {
      const user = await requirePermission(event, 'policies:manage')
      const e = await db.getEndorsement(String(id))
      if (!e?.vesselPolicyId || !e.page) throw new Error('Endorsement not found')
      const titles = advicesOf(e.page.premium)
      const wanted = [
        { title: '', data: files?.endorsement },
        ...(titles.premium ? [{ title: titles.premium, data: files?.premium }] : []),
        ...(titles.commission ? [{ title: titles.commission, data: files?.commission }] : [])
      ]
      if (
        wanted.some(
          ({ data }) =>
            !(data instanceof Uint8Array) || !data.length || data.length > 20 * 1024 * 1024
        )
      )
        throw new Error('Invalid file')
      if (e.signedAt) throw new Error('This endorsement is signed')
      await assertEndorsementScreened(e)
      const place = await endorsementPlace(e.vesselPolicyId, chosenFolder, when)
      if (!place.folder) throw new Error(place.error || 'Choose the folder of the vessel')
      const record = await db.getSignedScanRecord(e.vesselPolicyId)
      if (!record) throw new Error('The policy was not found on the vessel')
      const settings = parseSignedScanSettings(await db.getSetting(SIGNED_SCAN_SETTINGS_KEY))
      const type =
        settings.types.find((t) => t.kind === 'endorsement') ||
        DEFAULT_SIGNED_SCAN_SETTINGS.types.find((t) => t.kind === 'endorsement')!
      const vesselName = e.page.vesselName
      if (!existsSync(place.folder)) mkdirSync(place.folder, { recursive: true })
      // All of them or none: one left alone would be there twice after the next try
      const written: AdviceFile[] = []
      try {
        for (const { title, data } of wanted) {
          const name = signedScanFileName(
            settings,
            type,
            { ...record, vesselName },
            { endorsementNumber: String(e.endorsementNumber), subject: title || e.subject || '' },
            'docx'
          )
          written.push({ title, path: writeIntoFolder(place.folder, name, data as Uint8Array) })
        }
        const [own, ...advices] = written.map((f) => ({ ...f, path: canonicalizeFilePath(f.path) }))
        await db.setEndorsementFile(e.id, own.path, advices)
      } catch (err) {
        for (const f of written)
          try {
            unlinkSync(f.path)
          } catch {
            /* open in Word already: it stays */
          }
        throw err
      }
      if (place.base && !record.vesselFolder)
        await db.setVesselPolicyFolder(record.vesselId, canonicalizeFilePath(place.base))
      db.addVesselAuditEntry(
        record.vesselId,
        'Endorsement',
        null,
        `${record.policyNumber}: No. ${e.endorsementNumber} ${e.subject || ''} issued`,
        user.username
      ).catch(() => {})
      return written
    }
  )
  // `title` = one of its advices
  safeHandle('endorsement:openFile', async (event, id: string, title?: string) => {
    requireSession(event)
    const e = await db.getEndorsement(String(id))
    const stored = title ? e?.adviceFiles?.find((f) => f.title === title)?.path : e?.filePath
    const path = stored && normalize(resolveFilePath(stored))
    if (!path || !existsSync(path)) return false
    const err = await shell.openPath(path)
    if (err) throw new Error(err)
    return true
  })
  // ── Blue cards of a policy typed in Word ──
  safeHandle('blueCard:ofRecord', async (event, vesselPolicyId: string) => {
    requireSession(event)
    return db.getRecordBlueCards(String(vesselPolicyId))
  })
  safeHandle(
    'blueCard:issueForRecord',
    async (
      event,
      vesselPolicyId: string,
      cards: PolicyBlueCardInput[],
      before?: BlueCardVessel | null
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const record = await db.getSignedScanRecord(String(vesselPolicyId))
      if (!record) throw new Error('The policy was not found on the vessel')
      if (record.policyDocumentId)
        throw new Error('This policy was created in the app: issue its blue cards on its own page')
      if (record.typeCode !== 'P' || !hasRealPolicyNumber(record.policyNumber))
        throw new Error('Blue cards are for a P&I policy with its number')
      if (!Array.isArray(cards) || !cards.length || cards.length > 8)
        throw new Error('Nothing to issue')
      for (const c of cards)
        if (
          !BLUE_CARD_TYPES.includes(c.cardType) ||
          [c.inceptionDate, c.expiryDate].some((d) => !/^\d{4}-\d\d-\d\d$/.test(String(d))) ||
          (c.replacesOutside && !(Number(c.replacesOutside.suffix) > 0))
        )
          throw new Error('The card is not complete')
      const issued = await db.issueRecordBlueCards(String(vesselPolicyId), cards, before)
      for (const [i, { number }] of issued.entries()) {
        const replaces = cards[i].replacesIds?.length || cards[i].replacesOutside
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'CREATE',
          module: 'Policies',
          entityType: 'blue_card',
          entityId: String(vesselPolicyId),
          entityName: number,
          details: `Issued blue card ${number}${replaces ? ' (cancels and replaces the one before)' : ''}`
        }).catch(() => {})
      }
      db.addVesselAuditEntry(
        record.vesselId,
        'Blue cards',
        null,
        `${issued.map((c) => c.number).join(', ')} issued`,
        user.username
      ).catch(() => {})
      return issued
    }
  )
  // The Word files of cards just issued, or of one whose file is gone: all of them or none
  safeHandle(
    'blueCard:writeFiles',
    async (
      event,
      files: { id: string; data: Uint8Array }[],
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<string[]> => {
      await requirePermission(event, 'policies:manage')
      if (!Array.isArray(files) || !files.length || files.length > 8) throw new Error('No card')
      const cards = await Promise.all(files.map((f) => db.getRecordBlueCard(String(f.id))))
      const first = cards[0]
      if (!first || cards.some((c) => c?.vesselPolicyId !== first.vesselPolicyId))
        throw new Error('The blue card was deleted meanwhile')
      if (
        files.some(
          ({ data }) =>
            !(data instanceof Uint8Array) || !data.length || data.length > 20 * 1024 * 1024
        )
      )
        throw new Error('Invalid file')
      const record = await db.getSignedScanRecord(first.vesselPolicyId)
      if (!record) throw new Error('The policy was not found on the vessel')
      const place = await endorsementPlace(first.vesselPolicyId, chosenFolder, when)
      if (!place.folder) throw new Error(place.error || 'Choose the folder of the vessel')
      const settings = parseSignedScanSettings(await db.getSetting(SIGNED_SCAN_SETTINGS_KEY))
      if (!existsSync(place.folder)) mkdirSync(place.folder, { recursive: true })
      const written: { id: string; path: string }[] = []
      try {
        for (const [i, card] of cards.entries()) {
          const id = card!.cardType.toLowerCase().replace(/\./g, '')
          const type = [...settings.types, ...DEFAULT_SIGNED_SCAN_SETTINGS.types].find(
            (t) => t.id === id
          )!
          const name = signedScanFileName(
            settings,
            type,
            {
              ...record,
              policyNumber: blueCardPrefix(card!.cardNumber, record.policyNumber),
              vesselName: card!.issuedVessel?.name || record.vesselName
            },
            {},
            'docx'
          )
          written.push({
            id: card!.id,
            path: writeIntoFolder(place.folder, name, files[i].data)
          })
        }
        await db.setBlueCardFiles(
          written.map((f) => ({ ...f, path: canonicalizeFilePath(f.path) }))
        )
      } catch (err) {
        for (const f of written)
          try {
            unlinkSync(f.path)
          } catch {
            /* open in Word already: it stays */
          }
        throw err
      }
      if (place.base && !record.vesselFolder)
        await db.setVesselPolicyFolder(record.vesselId, canonicalizeFilePath(place.base))
      return written.map((f) => f.path)
    }
  )
  const blueCardFile = async (id: string): Promise<{ number: string; path: string | null }> => {
    const card = await db.getRecordBlueCard(String(id))
    if (!card) throw new Error('The blue card was deleted meanwhile')
    const path = card.filePath && normalize(resolveFilePath(card.filePath))
    return { number: card.cardNumber, path: path && existsSync(path) ? path : null }
  }
  safeHandle('blueCard:openFile', async (event, id: string) => {
    requireSession(event)
    const { path } = await blueCardFile(id)
    if (!path) return false
    const err = await shell.openPath(path)
    if (err) throw new Error(err)
    return true
  })
  // With its Word file: left in the folder, it would be read as a card of the policy
  safeHandle('blueCard:delete', async (event, id: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const { number, path } = await blueCardFile(id)
    await db.deleteRecordBlueCard(String(id))
    if (path)
      try {
        unlinkSync(path)
      } catch {
        throw new Error(
          `${number} is deleted, but not its file: close it in Word and delete ${path}`
        )
      }
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Policies',
      entityType: 'blue_card',
      entityId: String(id),
      entityName: number,
      details: `Deleted blue card ${number}`
    }).catch(() => {})
  })
  // ── War declarations: made before the policy exists, so they are filed by the vessel ──
  const declarationPlace = async (
    vesselId: string,
    start: string,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ): Promise<EndorsementFolder & { base: string | null }> => {
    const startYear = folderYear(Number(String(start || '').slice(0, 4)))
    const none = { folder: null, exists: false, base: null, startYear, askYears: null }
    const stored = chosenFolder || (await db.getVesselPolicyFolders([vesselId]))[vesselId]
    if (!stored) {
      const vessel = (await db.getVessels([vesselId]))[0]
      const docs = await db.getVesselDocumentsFolder(vesselId)
      return {
        ...none,
        suggestedFolder: vesselFolderFrom([docs.folder, ...docs.candidates], vessel?.name || '')
      }
    }
    try {
      const base = policyBaseFolder(normalize(resolveFilePath(stored)))
      return {
        ...findYearFolder(base, folderYear(when?.years?.[startYear] || startYear)),
        base,
        startYear,
        askYears: yearsToAsk(base, startYear, localTodayISO())
      }
    } catch (err) {
      return { ...none, error: (err as Error).message }
    }
  }
  const DECLARATION_USERS = ['quotations:edit', 'policies:manage'] as const
  safeHandle('warDeclaration:list', (event, vesselIds: string[]) => {
    requireSession(event)
    return db.getWarDeclarations((Array.isArray(vesselIds) ? vesselIds : []).map(String))
  })
  safeHandle(
    'warDeclaration:folder',
    async (
      event,
      vesselId: string,
      start: string,
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<EndorsementFolder> => {
      await requirePermission(event, ...DECLARATION_USERS)
      const { folder, exists, startYear, askYears, error, suggestedFolder } =
        await declarationPlace(String(vesselId), start, chosenFolder, when)
      return { folder, exists, startYear, askYears, error, suggestedFolder }
    }
  )
  safeHandle(
    'warDeclaration:issue',
    async (
      event,
      d: DeclarationToIssue,
      data: Uint8Array,
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<{ id: string; path: string }> => {
      const user = await requirePermission(event, ...DECLARATION_USERS)
      if (!d?.content || !Array.isArray(d.replaces)) throw new Error('Nothing to save')
      const problem = declarationProblem(d.content)
      if (problem) throw new Error(problem)
      if (!(data instanceof Uint8Array) || !data.length || data.length > 20 * 1024 * 1024)
        throw new Error('Invalid file')
      const vessel = (await db.getVessels([String(d.vesselId)]))[0]
      if (!vessel) throw new Error('The vessel was not found')
      const place = await declarationPlace(vessel.id, d.content.fromDate, chosenFolder, when)
      if (!place.folder || !place.base)
        throw new Error(place.error || 'Choose the folder of the vessel')
      if (place.askYears && !when?.years?.[place.startYear])
        throw new Error('Choose the year folder')
      if (!existsSync(place.folder)) mkdirSync(place.folder, { recursive: true })
      // As the office names it; before the policy there is no number yet
      const number = hasRealPolicyNumber(d.policyNumber) ? d.policyNumber.trim() : ''
      const name = vesselFileName(d.content.vesselName)
      const path = writeIntoFolder(
        place.folder,
        number ? `${number} - ${name} (Declaration).docx` : `${name} - Declaration.docx`,
        data
      )
      let id: string
      try {
        id = await db.issueWarDeclaration(
          { ...d, vesselId: vessel.id, filePath: canonicalizeFilePath(path) },
          user.username
        )
      } catch (err) {
        try {
          unlinkSync(path)
        } catch {
          /* open in Word already: it stays */
        }
        throw err
      }
      if (!(await db.getVesselPolicyFolders([vessel.id]))[vessel.id])
        await db.setVesselPolicyFolder(vessel.id, canonicalizeFilePath(place.base))
      logDeclaration(user, 'CREATE', id, d.content.vesselName, 'Issued the war declaration')
      return { id, path }
    }
  )
  const logDeclaration = (
    user: { id: string; username: string },
    action: string,
    id: string,
    vesselName: string,
    what: string
  ): void => {
    db.logActivity({
      userId: user.id,
      username: user.username,
      action,
      module: 'Policies',
      entityType: 'war_declaration',
      entityId: id,
      entityName: vesselName,
      details: `${what} of ${vesselName}`
    }).catch(() => {})
  }
  const declarationNow = async (id: string): Promise<WarDeclaration> => {
    const d = await db.getWarDeclaration(String(id))
    if (!d) throw new Error('The declaration was deleted meanwhile')
    return d
  }
  const declarationFile = (d: WarDeclaration): string | null => {
    const path = d.filePath && normalize(resolveFilePath(d.filePath))
    return path && existsSync(path) ? path : null
  }
  safeHandle(
    'warDeclaration:approve',
    async (event, id: string, approval: { on: string; note: string } | null) => {
      const user = await requirePermission(event, ...DECLARATION_USERS)
      const d = await declarationNow(id)
      if (approval && !/^\d{4}-\d\d-\d\d$/.test(approval.on))
        throw new Error('Enter the date of the approval')
      await db.setWarDeclarationApproval(
        d.id,
        approval && { on: approval.on, note: String(approval.note || '').trim() },
        user.username
      )
      logDeclaration(
        user,
        'UPDATE',
        d.id,
        d.content.vesselName,
        approval
          ? 'Marked as approved the war declaration'
          : 'Took back the approval of the war declaration'
      )
    }
  )
  // false = its file is gone
  safeHandle('warDeclaration:openFile', async (event, id: string) => {
    requireSession(event)
    const path = declarationFile(await declarationNow(id))
    if (!path) return false
    const err = await shell.openPath(path)
    if (err) throw new Error(err)
    return true
  })
  safeHandle('warDeclaration:delete', async (event, id: string) => {
    const user = await requirePermission(event, ...DECLARATION_USERS)
    const d = await declarationNow(id)
    await db.deleteWarDeclaration(d.id)
    logDeclaration(user, 'DELETE', d.id, d.content.vesselName, 'Deleted the war declaration')
    const path = declarationFile(d)
    if (path)
      try {
        unlinkSync(path)
      } catch {
        throw new Error(
          `The declaration is deleted, but not its file: close it in Word and delete ${path}`
        )
      }
  })
  // The policies written by hand in Word: read where they are, never changed (wordPolicies.ts)
  const wordPolicyFolder = async (vesselId: string): Promise<string | null> => {
    const { policies, documents } = await vesselFoldersNow(vesselId)
    const kept = policies || (documents && vesselFolderOf(documents))
    return kept ? normalize(resolveFilePath(kept)) : null
  }
  const wordPapersIn = async (folder: string): ReturnType<typeof listWordPapers> => {
    if (!(await folderAnswers(folder, 8000)))
      throw new Error(`The folder ${folder} cannot be reached. Check the network, then try again.`)
    return listWordPapers(folder)
  }
  // A quotation is compared with the policy too
  const WORD_READERS = ['policies:manage', 'quotations:edit', 'quotations:approve']
  safeHandle('wordPolicy:list', async (event, vesselId: string): Promise<WordPolicyFolder> => {
    await requirePermission(event, ...WORD_READERS)
    const folder = await wordPolicyFolder(String(vesselId))
    if (!folder) {
      const docs = await db.getVesselDocumentsFolder(vesselId)
      const { name } = await db.getVesselFolders(vesselId)
      const suggested = vesselFolderFrom([docs.folder, ...docs.candidates], name)
      return { folder: null, papers: [], suggestedFolder: suggested }
    }
    return { folder, ...(await wordPapersIn(folder)) }
  })
  safeHandle('wordPolicy:read', async (event, vesselId: string, number: string) => {
    await requirePermission(event, ...WORD_READERS)
    const folder = await wordPolicyFolder(String(vesselId))
    if (!folder) throw new Error('The vessel has no folder yet')
    return readWordPapers((await wordPapersIn(folder)).papers.filter((p) => p.number === number))
  })
  // The addresses of the insured that have none, from the vessels' Word policies (only read)
  const ADDRESS_PAPERS = 6
  safeHandle('addresses:vessels', async (event) => {
    await requirePermission(event, 'entities:addresses')
    return vesselsToReadAddresses(db.pool!)
  })
  safeHandle(
    'addresses:read',
    async (event, vesselId: string, entityIds: string[]): Promise<AddressReading> => {
      await requirePermission(event, 'entities:addresses')
      await requirePermission(event, ...WORD_READERS)
      const { name, policies } = await db.getVesselFolders(String(vesselId))
      const docs = await db.getVesselDocumentsFolder(vesselId)
      const wanted = new Set((Array.isArray(entityIds) ? entityIds : []).map(String))
      const companies = (await db.getEntities()).filter((e) => wanted.has(e.id))
      // Its own folder, else the one above its documents that has its name
      const folders = new Set<string>()
      if (policies) folders.add(normalize(resolveFilePath(policyBaseFolder(policies))))
      for (const d of [docs.folder, ...docs.candidates]) {
        const dir = d && vesselFolderAbove(resolveFilePath(d), name)
        if (dir) folders.add(normalize(dir))
      }
      let folder: string | null = null
      for (const f of folders) {
        if (await folderAnswers(f, 8000)) {
          folder = f
          break
        }
        if (!(await folderAnswers(parse(f).root, 8000))) return { found: [], away: true }
      }
      if (!folder) return { found: [], problem: 'no-folder' }
      const papers = (await listWordPapers(folder)).papers
        .filter((p) => isPolicyPaper(p.name) && !isDraftNumber(p.number))
        .slice(0, ADDRESS_PAPERS)
      if (papers.length === 0) return { found: [], problem: 'no-policy' }
      const { files } = await readWordPapers(papers)
      if (files.length === 0) return { found: [], problem: 'unreadable' }
      return { found: addressesIn(files, name, companies) }
    }
  )
  safeHandle(
    'addresses:save',
    async (event, items: { entityId: string; address: string; paper?: string }[]) => {
      const user = await requirePermission(event, 'entities:addresses')
      const list = (Array.isArray(items) ? items : []).map((i) => ({
        entityId: String(i.entityId),
        address: String(i.address || '').trim(),
        paper: i.paper
      }))
      const long = list.find((i) => i.address.length > ADDRESS_MAX)
      if (long) throw new Error(`An address can have ${ADDRESS_MAX} characters at most`)
      const names = new Map((await db.getEntities()).map((e) => [e.id, e.name]))
      let saved = 0
      for (const i of list) {
        if (!i.address || !names.has(i.entityId)) continue
        // Someone else gave it one meanwhile
        if ((await db.getEntityAddresses(i.entityId)).length > 0) continue
        await db.addEntityAddress({
          entityId: i.entityId,
          label: 'Main address',
          addressLine1: i.address
        })
        saved++
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'UPDATE',
          module: 'Entities',
          entityType: 'entity',
          entityId: i.entityId,
          entityName: names.get(i.entityId) || '',
          details: `Address added${i.paper ? ` from ${i.paper}` : ''}: ${i.address}`
        }).catch(() => {})
      }
      return { saved, skipped: list.length - saved }
    }
  )
  safeHandle('wordPolicy:text', async (event, data: Uint8Array): Promise<string> => {
    await requirePermission(event, ...WORD_READERS)
    const [text] = await readWordTexts([data])
    if ('error' in text) throw new Error(text.error)
    return text.body
  })
  safeHandle('wordPolicy:checks', (event, vesselId: string) => {
    requireSession(event)
    return db.getWordPolicyChecks(String(vesselId))
  })
  /** Those saved in Word lately and not signed: checked, changed since, never checked */
  safeHandle('wordPolicy:states', async (event, vesselId: string): Promise<WordCheckState[]> => {
    await requirePermission(event, 'policies:manage')
    const id = String(vesselId)
    const folder = await wordPolicyFolder(id)
    if (!folder || !(await folderAnswers(folder))) return []
    const [{ papers }, checks, done] = await Promise.all([
      listWordPapers(folder),
      db.getWordPolicyChecks(id),
      finishedNumbers(db.pool!, id)
    ])
    const numbers = papers
      .filter((p) => isPolicyPaper(p.name) && p.modified >= CHECKS_SINCE && !done.has(p.number))
      .map((p) => p.number)
    return [...new Set(numbers)].map((n) =>
      checkStateOf(
        n,
        papers.filter((p) => p.number === n),
        checks
      )
    )
  })
  safeHandle('wordPolicy:saveCheck', async (event, check: WordPolicyCheckToSave) => {
    const user = await requirePermission(event, 'policies:manage')
    if (!check?.vesselId || !check.policyNumber || !Array.isArray(check.lines))
      throw new Error('Nothing to save')
    return db.saveWordPolicyCheck(check, user.username)
  })
  safeHandle('wordPolicy:openFile', async (event, vesselId: string, name: string) => {
    await requirePermission(event, 'policies:manage')
    const folder = await wordPolicyFolder(String(vesselId))
    const paper = folder && (await listWordPapers(folder)).papers.find((p) => p.name === name)
    if (!paper) throw new Error('The file is no longer in the folder')
    const err = await shell.openPath(paper.path)
    if (err) throw new Error(err)
  })
  safeHandle('scan:getFolder', async (event) => {
    const user = requireSession(event)
    return db.getUserScanFolder(user.id)
  })
  safeHandle('scan:setFolder', async (event, folder: string | null) => {
    const user = requireSession(event)
    const dir = String(folder || '').trim()
    if (dir && !(existsSync(dir) && statSync(dir).isDirectory()))
      throw new Error(`The folder ${dir} was not found`)
    await db.setUserScanFolder(user.id, dir || null)
  })
  safeHandle('scan:list', async (event) => {
    const user = await requirePermission(event, 'policies:manage')
    return listScans(await userScanFolder(user.id))
  })
  safeHandle('scan:read', async (event, scan: ScanFile) => {
    const user = await requirePermission(event, 'policies:manage')
    return new Uint8Array(readFileSync(scanPath(await userScanFolder(user.id), scan)))
  })
  // The scan with the PDFs the user added to it (a policy that came by email)
  safeHandle(
    'scan:readJoined',
    async (
      event,
      scan: ScanFile,
      added: (Pick<ScanAddedFile, 'path'> & Partial<ScanAddedFile>)[]
    ): Promise<ScanJoined> => {
      const user = await requirePermission(event, 'policies:manage')
      return joinScan(
        scanPath(await userScanFolder(user.id), scan),
        Array.isArray(added) ? added : []
      )
    }
  )
  // A page drawn by the scan window, read by the page reader (its own process, kept for a minute)
  safeHandle('scan:readPage', async (event, image: Uint8Array) => {
    await requirePermission(event, 'policies:manage')
    if (!(image instanceof Uint8Array) || !image.length || image.length > 20 * 1024 * 1024)
      throw new Error('Invalid page')
    return readScannedPage(image)
  })
  safeHandle(
    'scan:target',
    async (
      event,
      vesselPolicyId: string,
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<SignedScanTarget> => {
      await requirePermission(event, 'policies:manage')
      return signedScanTargetOf(
        vesselPolicyId,
        await signedScanTarget(vesselPolicyId, chosenFolder, when, true, true)
      )
    }
  )
  // The same for a policy record that saving the scan will add
  safeHandle(
    'scan:newTarget',
    async (
      event,
      policy: { vesselId: string; policyTypeId: string; policyNumber: string },
      chosenFolder?: string | null,
      when?: SignedScanWhen
    ): Promise<SignedScanTarget> => {
      await requirePermission(event, 'policies:manage')
      return signedScanTargetOf(null, await signedScanTarget(policy, chosenFolder, when))
    }
  )
  const signedScanTargetOf = async (
    vesselPolicyId: string | null,
    { record, place, placeError, startYear, askYears }: ScanPlaced
  ): Promise<SignedScanTarget> => {
    const [tcs, characteristics, values, docs] = await Promise.all([
      db.getTcTemplatesByType(record.typeCode),
      db.getPolicyTypeCharacteristics(record.policyTypeId),
      vesselPolicyId ? db.getVesselPolicyValues(vesselPolicyId) : [],
      place ? null : db.getVesselDocumentsFolder(record.vesselId)
    ])
    return {
      currency: record.currency,
      appPolicy: record.policyDocumentId
        ? {
            id: record.policyDocumentId,
            signed: !!(await db.getPolicyDocumentById(record.policyDocumentId))?.signedAt
          }
        : null,
      // A policy of the app has its own values
      fields: record.policyDocumentId ? [] : signedScanFields(characteristics, values),
      suggestedFolder: docs
        ? vesselFolderFrom([docs.folder, ...docs.candidates], record.vesselName)
        : null,
      vesselId: record.vesselId,
      policyNumber: record.policyNumber,
      vesselName: record.vesselName,
      typeCode: record.typeCode,
      typeName: record.typeName,
      folder: place?.folder || null,
      folderExists: !!place?.exists,
      folderError: placeError,
      startYear,
      askYears,
      tcs: orderTcs(
        tcs.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
        record.policyNumber
      )
    }
  }
  // The vessel's own folder above its documents (...\\Vessel\\2026\\Documents)
  const vesselFolderFrom = (dirs: (string | null)[], vesselName: string): string | null => {
    for (const d of dirs) {
      const dir = d && vesselFolderAbove(resolveFilePath(d), vesselName)
      if (dir && existsSync(dir)) return dir
    }
    return null
  }
  // What was filed for a record, for its email
  safeHandle('scan:saved', async (event, vesselPolicyId: string): Promise<SignedScanSaved> => {
    await requirePermission(event, 'policies:manage')
    const record = await db.getSignedScanRecord(String(vesselPolicyId))
    if (!record?.signedFolder) throw new Error('No signed files were saved for this policy yet')
    const folder = normalize(resolveFilePath(record.signedFolder))
    if (!existsSync(folder))
      throw new Error(`The folder ${folder} was not found: it was moved, renamed or is offline`)
    const info = parseSignedScanInfo(record.signedInfo)
    const files = info.files.filter((f) => existsSync(join(folder, f.name)))
    if (!files.length) throw new Error(`The signed files are no longer in ${folder}`)
    const last = Math.max(...files.map((f) => f.batch))
    return {
      target: await signedScanTargetOf(vesselPolicyId, {
        record,
        place: { folder, base: dirname(folder), exists: true },
        startYear: 0,
        askYears: null
      }),
      instalments: info.instalments,
      result: {
        folder,
        files: files.map((f) => ({
          path: join(folder, f.name),
          name: f.name,
          pages: 0,
          tcPages: 0,
          typeId: f.typeId,
          endorsementNumber: f.endorsementNumber,
          earlier: f.batch !== last
        }))
      }
    }
  })
  /** One policy of a scan, checked against the settings and the vessel; nothing is written */
  const prepareScanPolicy = async (
    req: SignedScanPolicyRequest,
    chosenFolder: string | null | undefined,
    settings: SignedScanSettings
  ): Promise<{
    record: ScanRecord
    place: ScanPlace
    create: SignedScanNewPolicy | null
    /** Endorsements of a policy of the app: signed by hand with this scan */
    signs: PolicyEndorsement[]
    parts: (Parameters<typeof buildParts>[1][number] & { endorsement: boolean })[]
  }> => {
    const create = req.vesselPolicyId ? null : req.create || null
    if (!req.vesselPolicyId && !create) throw new Error('No policy was given for the documents')
    const { record, place, placeError, startYear, askYears } = await signedScanTarget(
      create || (req.vesselPolicyId as string),
      chosenFolder,
      req.when,
      true,
      true
    )
    if (!place) throw new Error(placeError || 'Choose the policy folder first')
    if (askYears && !req.when?.years?.[startYear])
      throw new Error(`There is no ${startYear} folder yet: choose where to save`)
    const no = plainNumber(record.policyNumber)
    if (create) {
      const own = await db.getVesselDynamicPolicies(record.vesselId)
      if (own.some((p) => plainNumber(p.policyNumber) === no))
        throw new Error(
          `${record.policyNumber} was added to the vessel meanwhile. Open the scan again.`
        )
    }
    const types = typesForCover(settings, record.typeCode)
    const typeOf = (id: string): (typeof types)[number] => {
      const t = types.find((x) => x.id === id)
      if (!t) throw new Error('A document type was changed in the settings. Open the scan again.')
      return t
    }
    if (!Array.isArray(req.parts) || !req.parts.length)
      throw new Error(`${record.policyNumber} has no documents`)
    // Two policy documents under one number would each get the T&C with its own page total
    if (req.parts.filter((p) => typeOf(p.typeId).kind === 'policy').length > 1)
      throw new Error(`${record.policyNumber} has two policy documents: check the document types`)

    const signs: PolicyEndorsement[] = []
    if (record.policyDocumentId) {
      if (req.parts.some((p) => typeOf(p.typeId).kind === 'policy'))
        throw new Error(
          `${record.policyNumber} was made in the app: its signed pages are added on its own page: Sign, Already signed by hand`
        )
      const scanned = req.parts.filter((p) => typeOf(p.typeId).kind === 'endorsement')
      if (!scanned.length)
        throw new Error(`The scan holds no endorsement of ${record.policyNumber}, made in the app`)
      const own = await db.getEndorsementsOfRecord(req.vesselPolicyId as string)
      for (const p of scanned) {
        const no = parseInt(String(p.endorsementNumber || '').replace(/^\D+/, ''), 10)
        const e = own.find((x) => x.endorsementNumber === no)
        if (!e)
          throw new Error(
            `${record.policyNumber} has no endorsement No. ${p.endorsementNumber} in the app: check the number`
          )
        if (e.signedAt && e.signedMethod !== 'hand')
          throw new Error(`Endorsement No. ${no} is already signed in the app`)
        if (e.signedAt || e.status === 'earlier') continue
        await assertEndorsementScreened(e)
        signs.push(e)
      }
    }

    // The T&C of this cover goes behind the policy, numbered after its pages
    let tc: NonNullable<Parameters<typeof buildParts>[1][number]['tc']> | null = null
    if (!req.tcInside && req.parts.some((p) => typeOf(p.typeId).kind === 'policy')) {
      const tcs = await db.getTcTemplatesByType(record.typeCode)
      const tpl = req.tcId
        ? tcs.find((t) => t.id === req.tcId)
        : orderTcs(tcs, record.policyNumber)[0]
      if (req.tcId && !tpl)
        throw new Error('The T&C were changed in Policy Settings. Open the scan again.')
      if (tpl) {
        const docx = tpl.kind === 'docx' ? await db.getTcTemplateFileById(tpl.id) : null
        if (!docx)
          throw new Error(
            'The T&C of this cover is written in the app. Adding it to a scan needs its Word file: upload it in Policy Settings, T&C Templates.'
          )
        tc = {
          docx: docx as Buffer,
          pageCount: Number(tpl.pageCount) || 0,
          policyNumber: record.policyNumber,
          typeTitle: tcTypeTitle(record.typeCode, record.typeName)
        }
      }
    }
    return {
      record,
      place,
      create,
      signs,
      parts: req.parts.map((p) => {
        const type = typeOf(p.typeId)
        if (type.kind === 'endorsement' && !(p.endorsementNumber?.trim() && p.subject?.trim()))
          throw new Error('Enter the number and the subject of the endorsement')
        return {
          fileName: signedScanFileName(
            settings,
            type,
            { ...record, tc: tc || req.tcInside ? 'docx' : 'none' },
            p
          ),
          endorsement: type.kind === 'endorsement',
          pages: p.pages,
          tc: type.kind === 'policy' ? tc : null
        }
      })
    }
  }
  const positive = (n: unknown): number | null => (Number(n) > 0 ? Number(n) : null)
  /** The new record's fields, only those of its policy type and with a usable value */
  const scanRecordValues = async (
    create: SignedScanNewPolicy
  ): Promise<SignedScanNewPolicy['values']> => {
    const fields = await db.getPolicyTypeCharacteristics(create.policyTypeId)
    return (create.values || []).flatMap((v): SignedScanNewPolicy['values'] => {
      const type = fields.find((f) => f.id === v.characteristicId)?.fieldType
      const characteristicId = v.characteristicId
      if (type === 'date')
        return /^\d{4}-\d\d-\d\d$/.test(v.valueDate || '')
          ? [{ characteristicId, valueDate: v.valueDate }]
          : []
      if (type === 'amount')
        return Number.isFinite(v.valueAmount)
          ? [{ characteristicId, valueAmount: Number(v.valueAmount) }]
          : []
      if (type === 'boolean')
        return v.valueBoolean ? [{ characteristicId, valueBoolean: true }] : []
      return type && v.valueText?.trim()
        ? [{ characteristicId, valueText: v.valueText.trim() }]
        : []
    })
  }
  safeHandle('scan:save', async (event, req: SignedScanRequest): Promise<SignedScanSaveResult> => {
    const user = await requirePermission(event, 'policies:manage')
    const source = scanPath(await userScanFolder(user.id), req.scan)
    if (!Array.isArray(req.policies) || !req.policies.length) throw new Error('Nothing to save')
    const settings = parseSignedScanSettings(await db.getSetting(SIGNED_SCAN_SETTINGS_KEY))
    const prepared: Awaited<ReturnType<typeof prepareScanPolicy>>[] = []
    for (const p of req.policies)
      prepared.push(await prepareScanPolicy(p, req.chosenFolder, settings))
    if (new Set(prepared.map((p) => p.record.vesselId)).size > 1)
      throw new Error('The policies of one scan must be of the same vessel')
    if (new Set(prepared.map((p) => plainNumber(p.record.policyNumber))).size < prepared.length)
      throw new Error('Two policies of the scan have the same number')

    const joined = await joinScan(source, Array.isArray(req.added) ? req.added : [])
    const bytes = Buffer.from(joined.data)
    assertPagesCovered(
      await pdfPageCount(bytes),
      req.policies.flatMap((p) => p.parts.map((x) => x.pages)),
      req.leftOut || []
    )
    const built: BuiltPart[][] = []
    for (const p of prepared) built.push(await buildParts(bytes, p.parts))

    // Everything is ready: only now is something written. A failure takes back all of it
    const batch = Date.now()
    const written: string[] = []
    const added: string[] = []
    const signedNow: string[] = []
    const saved: { id: string; paths: string[] }[] = []
    try {
      for (const [i, p] of prepared.entries()) {
        const { record, place, create } = p
        if (!existsSync(place.folder)) mkdirSync(place.folder, { recursive: true })
        const paths = await writeParts(place.folder, built[i])
        written.push(...paths)
        let id = req.policies[i].vesselPolicyId || ''
        if (create) {
          id = await db.addVesselDynamicPolicy(
            {
              vesselId: record.vesselId,
              policyTypeId: record.policyTypeId,
              policyNumber: record.policyNumber,
              conditionId: create.conditionId || undefined,
              status: create.status === 'expired' ? 'expired' : 'active',
              currency: String(create.currency || 'USD'),
              brokerEntityId:
                create.customerType === 'direct' ? undefined : create.customerEntityId || undefined,
              customerEntityId: create.customerEntityId || undefined,
              customerType: create.customerType || undefined,
              notes: create.notes?.trim() || undefined,
              annualPremium: positive(create.annualPremium),
              premiumBeforeDiscount: positive(create.premiumBeforeDiscount)
            },
            await scanRecordValues(create)
          )
          added.push(id)
        }
        await db.setSignedScanFolder(
          id,
          record.vesselId,
          canonicalizeFilePath(place.folder),
          // The app's policy can be anywhere: the vessel keeps its folder
          record.policyDocumentId && record.vesselFolder
            ? record.vesselFolder
            : canonicalizeFilePath(place.base)
        )
        saved.push({ id, paths })
      }
      for (const p of prepared)
        for (const e of p.signs) {
          signedNow.push(e.id)
          await db.updateEndorsement(e.id, {
            signedBy: user.id,
            signedAt: new Date().toISOString(),
            signedMethod: 'hand'
          })
        }
      for (const [i, { id, paths }] of saved.entries()) {
        const names = paths.map((x) => basename(x))
        const info = parseSignedScanInfo(prepared[i].record.signedInfo)
        const dates = (req.policies[i].instalments || []).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
        await db.setSignedScanInfo(id, {
          files: [
            ...info.files.filter((f) => !names.includes(f.name)),
            ...names.map((name, k) => {
              const part = req.policies[i].parts[k]
              return {
                name,
                typeId: part.typeId,
                ...(prepared[i].parts[k].endorsement && {
                  endorsementNumber: String(part.endorsementNumber || '').trim(),
                  subject: String(part.subject || '').trim(),
                  effectiveDate: /^\d{4}-\d\d-\d\d$/.test(part.effectiveDate || '')
                    ? part.effectiveDate
                    : ''
                }),
                batch
              }
            })
          ],
          instalments: dates.length ? dates : info.instalments
        })
      }
    } catch (err) {
      for (const f of written) {
        try {
          unlinkSync(f)
        } catch {
          /* left behind: the error below is what matters */
        }
      }
      for (const id of added) await db.deleteVesselDynamicPolicy(id).catch(() => {})
      for (const id of signedNow)
        await db
          .updateEndorsement(id, { signedBy: null, signedAt: null, signedMethod: null })
          .catch(() => {})
      throw err
    }

    const policies: SignedScanSaveResult['policies'] = []
    for (const [i, { id, paths }] of saved.entries()) {
      const { record, place, create } = prepared[i]
      const { parts, fill: asked } = req.policies[i]
      let fillError: string | undefined
      if (!create && !record.policyDocumentId)
        try {
          // Only the period and premium of this policy type, and only where they are empty
          const fields = signedScanFields(
            await db.getPolicyTypeCharacteristics(record.policyTypeId),
            []
          )
          const fill = (asked || []).flatMap((f): SignedScanFill[] => {
            const field = fields.find((x) => x.characteristicId === f.characteristicId)
            if (!field) return []
            if (field.key === 'premium')
              return Number(f.valueAmount) > 0
                ? [{ characteristicId: f.characteristicId, valueAmount: Number(f.valueAmount) }]
                : []
            return /^\d{4}-\d\d-\d\d$/.test(f.valueDate || '')
              ? [{ characteristicId: f.characteristicId, valueDate: f.valueDate }]
              : []
          })
          if (fill.length) await db.fillVesselPolicyValues(id, fill)
          const yearly = positive(req.policies[i].annualPremium)
          const before = positive(req.policies[i].premiumBeforeDiscount)
          if (yearly || before) await db.fillVesselPolicyPremiums(id, yearly, before)
        } catch (err) {
          fillError = (err as Error).message
        }
      const accepts = req.policies[i].acceptedQuotationId
      if (accepts !== undefined && !record.policyDocumentId)
        try {
          await acceptQuotation(user, id, accepts ? String(accepts) : null)
        } catch (err) {
          fillError = [fillError, `quotation not marked as accepted (${(err as Error).message})`]
            .filter(Boolean)
            .join('; ')
        }
      db.logActivity({
        userId: user.id,
        username: user.username,
        action: create ? 'CREATE' : 'UPLOAD',
        module: 'Policies',
        entityType: 'policy',
        entityId: id,
        entityName: record.policyNumber,
        details: `${create ? 'Added' : 'Filed the signed scan of'} ${record.policyNumber} (${record.vesselName})${create ? ' from its signed scan' : ''}: ${paths.map((p) => basename(p)).join('; ')}`
      }).catch(() => {})
      for (const e of prepared[i].signs) {
        await db
          .noticeSignedEndorsement(e)
          .catch((err) => console.error('Reinsurer notice not made:', err))
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'SIGN',
          module: 'Policies',
          entityType: 'endorsement',
          entityId: e.id,
          entityName: `Endorsement No. ${e.endorsementNumber}`,
          details: `Recorded endorsement No. ${e.endorsementNumber} of ${record.policyNumber} as signed by hand`
        }).catch(() => {})
      }
      for (const [k, part] of parts.entries())
        if (prepared[i].parts[k].endorsement) {
          // A recent one the app did not write; an old paper being filed was told long ago
          const day = String(part.effectiveDate || '')
          if (day >= new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10))
            await noticeEndorsement(db.pool!, id, {
              number: parseInt(String(part.endorsementNumber || '').replace(/^\D+/, ''), 10) || 0,
              subject: String(part.subject || '').trim(),
              date: day
            }).catch((err) => console.error('Reinsurer notice not made:', err))
          db.addVesselAuditEntry(
            record.vesselId,
            'Endorsement',
            null,
            `${record.policyNumber}: No. ${part.endorsementNumber} ${part.subject}${
              /^\d{4}-\d\d-\d\d$/.test(part.effectiveDate || '')
                ? ` from ${(part.effectiveDate as string).split('-').reverse().join('/')}`
                : ''
            }`,
            user.username
          ).catch(() => {})
        }
      policies.push({
        vesselPolicyId: id,
        result: {
          folder: place.folder,
          files: paths.map((path, k) => ({
            path,
            name: basename(path),
            pages: built[i][k].pages,
            tcPages: built[i][k].tcPages,
            typeId: parts[k].typeId,
            endorsementNumber: parts[k].endorsementNumber
          })),
          fillError
        }
      })
    }

    // The files are saved and read back: the scan goes to the Recycle Bin (a network folder has
    // none: deleted). An added PDF goes too when it is in the scan folder, else it stays
    let scanDeleteError: string | undefined
    const dir = dirname(source)
    const sameDir = (p: string): boolean =>
      resolve(dirname(p)).toLowerCase() === resolve(dir).toLowerCase()
    for (const file of [req.scan, ...joined.added.filter((a) => sameDir(a.path))])
      try {
        // The T&C conversion takes a while: a new scan saved under the same name is not ours
        await shell.trashItem(scanPath(dir, file))
      } catch {
        try {
          unlinkSync(scanPath(dir, file))
        } catch (err) {
          scanDeleteError = `${file.name}: ${(err as Error).message}`
        }
      }
    return { policies, scanDeleteError }
  })
  // Opens the email in Outlook with files of the policy's folder attached; the user sends it
  safeHandle(
    'scan:createEmail',
    async (
      event,
      mail: { subject: string; html: string; policies: { id: string; files: string[] }[] }
    ) => {
      const user = await requirePermission(event, 'policies:manage')
      const files: string[] = []
      const sent: { id: string; policyNumber: string; vesselId: string; vesselName: string }[] = []
      // One email can hold several policies of a vessel, each with its own folder
      for (const policy of Array.isArray(mail?.policies) ? mail.policies : []) {
        const id = String(policy.id)
        const record = await db.getSignedScanRecord(id)
        if (!record?.signedFolder) throw new Error('No signed files were saved for this policy yet')
        if (sent.length && sent[0].vesselId !== record.vesselId)
          throw new Error('The policies of one email must be of the same vessel')
        const folder = normalize(resolveFilePath(record.signedFolder))
        for (const name of Array.isArray(policy.files) ? policy.files : []) {
          if (typeof name !== 'string' || basename(name) !== name || !/\.pdf$/i.test(name))
            throw new Error('Invalid file name')
          const p = join(folder, name)
          if (!existsSync(p)) throw new Error(`${name} is no longer in the policy folder`)
          if (!files.includes(p)) files.push(p)
        }
        sent.push({ id, ...record })
      }
      if (!sent.length) throw new Error('No policy was given for the email')
      await openOutlookMail({
        subject: String(mail.subject || ''),
        html: String(mail.html || ''),
        files
      })
      const numbers = sent.map((s) => s.policyNumber).join(', ')
      for (const s of sent)
        db.logActivity({
          userId: user.id,
          username: user.username,
          action: 'EXPORT',
          module: 'Policies',
          entityType: 'policy',
          entityId: s.id,
          entityName: s.policyNumber,
          details: `Prepared the email of ${numbers} (${s.vesselName}) in Outlook with ${files.length} attachment(s)`
        }).catch(() => {})
    }
  )
  /** A file kept from a scan of the policy: only what the record lists, in its own folder */
  const signedScanFile = async (
    vesselPolicyId: string,
    name: string
  ): Promise<{ record: ScanRecord; info: SignedScanInfo; folder: string; path: string }> => {
    const record = await db.getSignedScanRecord(String(vesselPolicyId))
    if (!record?.signedFolder) throw new Error('No signed files were saved for this policy yet')
    const info = parseSignedScanInfo(record.signedInfo)
    if (
      typeof name !== 'string' ||
      basename(name) !== name ||
      !/\.pdf$/i.test(name) ||
      !info.files.some((f) => f.name === name)
    )
      throw new Error('This file is not one of the policy')
    const folder = normalize(resolveFilePath(record.signedFolder))
    if (!existsSync(folder))
      throw new Error(`The folder ${folder} was not found: it was moved, renamed or is offline`)
    return { record, info, folder, path: join(folder, name) }
  }
  // false = the file is no longer in the folder
  safeHandle(
    'scan:openFile',
    async (event, vesselPolicyId: string, name: string): Promise<boolean> => {
      requireSession(event)
      const { path } = await signedScanFile(vesselPolicyId, name)
      if (!existsSync(path)) return false
      const err = await shell.openPath(path)
      if (err) throw new Error(err)
      return true
    }
  )
  // Takes a file that was deleted or renamed in the folder off the policy's list
  safeHandle('scan:removeFile', async (event, vesselPolicyId: string, name: string) => {
    const user = await requirePermission(event, 'policies:manage')
    const { record, info, path } = await signedScanFile(vesselPolicyId, name)
    if (existsSync(path)) throw new Error('The file is still in the folder')
    await db.setSignedScanInfo(String(vesselPolicyId), {
      ...info,
      files: info.files.filter((f) => f.name !== name)
    })
    db.logActivity({
      userId: user.id,
      username: user.username,
      action: 'DELETE',
      module: 'Policies',
      entityType: 'policy',
      entityId: String(vesselPolicyId),
      entityName: record.policyNumber,
      details: `Took ${name} off the list of ${record.policyNumber} (${record.vesselName}): the file is no longer in its folder`
    }).catch(() => {})
  })
  safeHandle('scan:openFolder', async (event, vesselPolicyId: string) => {
    requireSession(event)
    const record = await db.getSignedScanRecord(String(vesselPolicyId))
    if (!record?.signedFolder) throw new Error('No signed files were saved for this policy yet')
    const folder = normalize(resolveFilePath(record.signedFolder))
    if (!existsSync(folder))
      throw new Error(`The folder ${folder} was not found: it was moved, renamed or is offline`)
    const err = await shell.openPath(folder)
    if (err) throw new Error(err)
  })

  // ==================== File Manager ====================
  // File Manager operations are confined to the configured root folder (local or its
  // network-mapped form) so the IPC cannot browse / open arbitrary locations on the machine.
  const assertInFileManagerRoot = async (target: string): Promise<string> => {
    if (!target || typeof target !== 'string') throw new Error('Invalid path')
    const root = await db.getSetting('file_manager_root')
    if (!root) throw new Error('File manager root folder is not configured')
    const norm = (p: string): string =>
      resolve(p)
        .replace(/[\\/]+$/, '')
        .toLowerCase()
    const t = norm(target)
    const roots = [norm(root), norm(resolveFilePath(root))]
    const inside = roots.some((r) => t === r || t.startsWith(r + sep))
    if (!inside) throw new Error('Path is outside the file manager root folder')
    return target
  }

  safeHandle('fileManager:getRoot', async (event) => {
    requireSession(event)
    return db.getSetting('file_manager_root')
  })
  safeHandle('fileManager:setRoot', async (event, rootPath: string) => {
    await requirePermission(event, 'admin:settings')
    return db.setSetting('file_manager_root', rootPath)
  })
  safeHandle('fileManager:readDirectory', async (event, dirPath: string) => {
    await requirePermission(event, 'fileManager:view', 'fileManager:manage')
    return FileManagerService.readDirectory(await assertInFileManagerRoot(dirPath))
  })
  safeHandle('fileManager:readTree', async (event, dirPath: string, depth?: number) => {
    await requirePermission(event, 'fileManager:view', 'fileManager:manage')
    return FileManagerService.readTree(await assertInFileManagerRoot(dirPath), depth)
  })
  safeHandle(
    'fileManager:moveFolder',
    async (event, sourcePath: string, destParentPath: string) => {
      await requirePermission(event, 'fileManager:manage')
      await assertInFileManagerRoot(sourcePath)
      await assertInFileManagerRoot(destParentPath)
      const result = FileManagerService.moveItem(sourcePath, destParentPath)
      const remapped = await db.remapAllFilePaths(result.oldPath, result.newPath)
      return { ...result, remapped: remapped.remapped }
    }
  )
  safeHandle('fileManager:renameFolder', async (event, folderPath: string, newName: string) => {
    await requirePermission(event, 'fileManager:manage')
    await assertInFileManagerRoot(folderPath)
    if (!newName || /[\\/]/.test(newName) || newName.includes('..')) throw new Error('Invalid name')
    const result = FileManagerService.renameItem(folderPath, newName)
    const remapped = await db.remapAllFilePaths(result.oldPath, result.newPath)
    return { ...result, remapped: remapped.remapped }
  })
  safeHandle('fileManager:createFolder', async (event, parentPath: string, name: string) => {
    await requirePermission(event, 'fileManager:manage')
    await assertInFileManagerRoot(parentPath)
    if (!name || /[\\/]/.test(name) || name.includes('..')) throw new Error('Invalid name')
    return FileManagerService.createFolder(parentPath, name)
  })
  safeHandle('fileManager:exists', (event, filePath: string) => {
    requireSession(event)
    return FileManagerService.exists(filePath)
  })
  safeHandle('fileManager:healthCheck', async (event) => {
    requireSession(event)
    const allPaths = await db.getAllStoredFilePaths()
    return allPaths.map((p) => ({ ...p, exists: FileManagerService.exists(p.path) }))
  })
  safeHandle('fileManager:openInExplorer', async (event, filePath: string) => {
    await requirePermission(event, 'fileManager:view', 'fileManager:manage')
    shell.showItemInFolder(await assertInFileManagerRoot(filePath))
  })
  safeHandle('fileManager:openFile', async (event, filePath: string) => {
    await requirePermission(event, 'fileManager:view', 'fileManager:manage')
    return shell.openPath(await assertInFileManagerRoot(filePath))
  })

  // Initialize update service with main window
  const mainWindow = BrowserWindow.getAllWindows()[0]
  if (mainWindow) {
    updateService.setMainWindow(mainWindow)
    // Check for updates 5 seconds after startup (give time for UI to load)
    setTimeout(() => {
      updateService.checkForUpdates(false)
    }, 5000)
  }

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  sanctionsService.close()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
