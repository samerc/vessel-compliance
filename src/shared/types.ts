import type { RoleGroup } from './roleGroups'
import type { ReportSpec } from './reportData'
import type { PremiumBreakdown } from './premium'
import type { BlueCardVessel } from './blueCards'
import type { AdviceFile, EndorsementPage } from './endorsementPage'
import type { SignedEndorsement } from './signedScan'
import type { EntityDocScope, EntityType } from './entityTypes'
export interface FileNode {
  name: string
  path: string
  isDirectory: boolean
  children?: FileNode[]
  size?: number
  modified?: string
}

export interface DocumentType {
  id: string
  name: string
  required: boolean
  annualRenewal?: boolean
  order: number
  description?: string
  policyTypeIds?: string[]
  /** Short code used in linked file names (e.g. COR): `BARON - COR - 2026-10-31.pdf` */
  shortCode?: string | null
}

export interface VesselCustomDocType {
  id: string
  vesselId: string
  name: string
  description?: string
  order: number
}

export interface Fleet {
  id: string
  name: string
}

export interface Vessel {
  id: string
  name: string
  /** '' when the vessel has no IMO number (then registryNumber is set) */
  imoNumber: string
  /** Flag registry / official number, for vessels without an IMO number */
  registryNumber?: string
  fleetId?: string
  ofacCheckedAt?: string
  ofacMatchFound?: boolean
  ofacStatus?: 'CLEARED' | 'MATCH' | 'ERROR' | 'PENDING' | 'POTENTIAL_MATCH' | 'SANCTIONED'
  isActive: boolean
  policyExpiryDate?: string
  customerId?: string
  customerType?: 'broker' | 'direct'
  notes?: string
  flagStateId?: string
  builtYear?: number
  rebuiltYear?: number | null
  grossTonnage?: number
  vesselType?: string
  vesselTypeId?: string
  classificationSociety?: string
  callSign?: string
}

export interface VesselDocument {
  id?: string
  vesselId: string
  documentTypeId: string
  filePath: string
  sent: boolean
  required: boolean
  expiryDate?: string
  receivedDate?: string
  uploadedDate: string
  uploadedBy: string
}

export interface Entity {
  id: string
  name: string
  type: EntityType
  identifier?: string // Optional note to distinguish between same-named entities
  email?: string
  phone?: string
  passportFilePath?: string // Path to ID/passport document (for persons)
  certificateOfIncorporationPath?: string // Path to Certificate of Incorporation (for companies)
  articlesOfAssociationPath?: string // Path to Articles of Association (for companies)
  kycFilePath?: string // Path to KYC document (for all entities)
  ofacCheckedAt?: string
  ofacMatchFound?: boolean
  ofacStatus?: 'CLEARED' | 'MATCH' | 'ERROR' | 'PENDING' | 'POTENTIAL_MATCH' | 'SANCTIONED'
  /** Paginated directory rows only: number of addresses on file */
  addressCount?: number
}

/** Directory "needs attention" filters (getEntitiesPaginated `gap`) */
export type EntityGap =
  | 'missingDocs' // insured company or its UBO: a required document type has no file
  | 'noAddress' // insured company without an address
  | 'noUbo' // insured company with no UBO listed
  | 'staleScreening' // not screened for sanctions in the last 6 months
  | 'unused' // not linked to any vessel, policy, quotation, receipt or UBO

/** Counts behind the Directory "needs attention" cards */
export interface EntityDirectoryStats {
  total: number
  companies: number
  persons: number
  brokers: number
  missingDocs: number
  noAddress: number
  noUbo: number
  staleScreening: number
  unused: number
  /** Unused entities with no documents on file (what "delete unused" removes) */
  unusedDeletable: number
}

export interface EntityNote {
  id: string
  entityId: string
  note: string
  createdByUserId: string
  createdByUsername: string
  createdAt: string
}

export interface EntityDocumentType {
  id: string
  name: string
  description?: string
  entityScope: EntityDocScope
  isRequired: boolean
  orderIndex: number
  isActive: boolean
  /** Short code used in linked file names (e.g. KYC) */
  shortCode?: string | null
}

export interface EntityDocument {
  id: string
  entityId: string
  documentTypeId: string
  filePath?: string
  expiryDate?: string
  receivedDate?: string
  uploadedAt?: string
}

/** An earlier file of a vessel / entity document, kept when it was replaced or removed */
export interface DocumentHistoryEntry {
  id: string
  ownerType: 'vessel' | 'entity'
  ownerId: string
  documentTypeId: string
  filePath: string
  expiryDate?: string | null
  receivedDate?: string | null
  uploadedAt?: string | null
  uploadedBy?: string | null
  /** 'replaced' = a newer file was linked, 'removed' = the file was unlinked / deleted */
  action: 'replaced' | 'removed'
  replacedAt: string
  replacedBy?: string | null
}

export interface AssuredRole {
  id: string
  name: string
  vesselCount?: number
  order?: number
}

export interface VesselAssured {
  id: string
  vesselId: string
  entityId: string
  role: string
  addressId?: string | null
  /** Since when (YYYY-MM-DD): the date given, else when it was entered */
  fromDate?: string | null
  /** From the linked entity (read only) */
  entityName?: string
  entityType?: EntityType
}

/** An assured that is no longer on the vessel */
export interface VesselAssuredHistory {
  id: string
  vesselId: string
  entityId: string | null
  entityName: string
  role: string
  fromDate: string | null
  toDate: string | null
  endedBy: string | null
}

/** A vessel name edit: a real rename (kept as a former name, with its date) or a typo (not kept) */
export interface VesselNameChange {
  kind: 'rename' | 'typo'
  date?: string
}

/** Recording a sale in one step */
export interface VesselSale {
  date: string
  newName: string
  endAssuredIds: string[]
  newAssureds: { entityId: string; role: string }[]
  policyIds: string[]
  /** Time of sale (HH:MM) */
  time?: string
  /** Policies cancelled by the sale */
  cancellations?: SaleCancellation[]
  /** Records that stay active until their own broker or client cancels */
  waiting?: string[]
  /** Set the vessel inactive (no new assured); otherwise it stays active */
  deactivateVessel?: boolean
}

export interface PolicyWaiting {
  /** yyyy-mm-dd */
  since: string
  reason: string
}

/** An active policy of a vessel, as Vessel sold needs it to work out the cancellation */
export interface SalePolicy {
  /** vessel_dynamic_policies row (null = a policy made in the app with no row there) */
  vesselPolicyId: string | null
  /** policy_documents row (null = a policy entered on the vessel / from the register) */
  policyDocId: string | null
  policyNumber: string
  typeCode: string | null
  typeName: string | null
  currency: string | null
  inceptionDate: string | null
  inceptionTime: string | null
  expiryDate: string | null
  expiryTime: string | null
  /** Annual payable premium (H&M + IV for a hull policy entered on the vessel) */
  premium: number | null
  /** A policy entered on the vessel: its premium before the NCB / UPCC is known, so `premium` is
   *  the one after them */
  afterDiscount?: boolean
  /** Payment dates read from its signed scan */
  dueDates?: string[]
  commissionPercent: number | null
  quotationId: string | null
  /** NCB / UPCC as written on a policy entered on the vessel ("10%", "0.05", "2000") */
  ncbText: string | null
  upccText: string | null
  /** Placed through a broker: the commission is needed to work out the credit advice */
  viaBroker: boolean
  brokerName: string | null
  waitingSince?: string | null
  waitingReason?: string | null
  /** The commission rates set for this cover, offered as quick picks */
  commissionRates: number[]
  /** A policy made in the app: its non-refundable rule (instalments say which are marked) */
  nonRefundableType?: string | null
  nonRefundablePercent?: number | null
}

/** The reinsurer has to be told of it: a war policy cancelled or endorsed */
export interface ReinsurerNotice {
  id: string
  vesselId: string
  vesselName: string
  /** The policy's record on the vessel */
  policyId: string
  policyNumber: string | null
  policyDocumentId: string | null
  kind: 'cancelled' | 'endorsement' | 'reinstated'
  /** Number of the endorsement */
  ref: string
  /** Its subject, or the reason of the cancellation */
  what: string | null
  effectiveOn: string | null
  createdOn: string
}

export interface SaleCancellation {
  vesselPolicyId: string | null
  policyDocId: string | null
  /** Issue the cancellation endorsement with its debit / credit advice (app policies only) */
  issueAdvice: boolean
  /** They are written next, in the endorsement window */
  endorsementLater?: boolean
  effectiveDate: string
  returnPremium: number
  currency: string
  commissionPercent: number
  annualPremium: number | null
  instalments: {
    instalmentNumber: number
    dueDate: string
    premiumAmount: number
    commissionAmount: number
  }[]
  endorsementContent: string
  /** Added to the policy's notes on the vessel */
  note: string
  /** For the vessel's audit log */
  label: string
}

/** What the Loss Record needs to print the assureds of the policy, not of today's vessel */
export interface LossRecordLookup {
  policies: {
    policyNumber: string
    vesselId: string
    assureds: { entityName: string; role: string }[]
  }[]
  formerNames: { vesselId: string; previousName: string }[]
}

/** Ending an assured on the vessel: the date, who replaces it, which policies follow */
export interface RemoveAssuredOptions {
  endDate: string
  replacementEntityId?: string | null
  policyIds: string[]
}

/** Who is assured under a hand-filled policy. Blank dates = the whole policy period */
export interface VesselPolicyAssured {
  id: string
  policyId: string
  entityId: string | null
  entityName: string
  role: string
  fromDate?: string | null
  toDate?: string | null
}

export interface EntityAddress {
  id: string
  entityId: string
  label: string
  addressLine1: string
  addressLine2?: string
  city?: string
  country?: string
  postalCode?: string
}

export interface EntityUBO {
  assuredEntityId: string
  uboEntityId: string
}

export interface VesselNameHistory {
  id: string
  vesselId: string
  previousName: string
  changedAt: string
  changedBy?: string
}

export interface FlagState {
  id: string
  name: string
  displayName?: string | null
  iso3Code: string
  address?: string
  email?: string
  ratifiedBunker?: boolean
  ratifiedWreck?: boolean
  authorityName?: string | null
  authorityAddress?: string | null
  vesselCount?: number
}

export interface FlagStatePort {
  id: string
  flagStateId: string
  name: string
  isDefault: boolean
}

export interface User {
  id: string
  username: string
  fullName?: string
  passwordHash: string
  role: 'admin' | 'user'
  themePreference?: 'light' | 'dark'
  accentColor?: string | null // '#RRGGBB', null = default blue
  sanctionsThreshold?: number // 0-100
  lastAppVersion?: string
  windowWidth?: number
  windowHeight?: number
  windowX?: number
  windowY?: number
  sidebarCollapsed?: boolean
  collapsedGroups?: string // JSON array of collapsed group IDs
  dashboardOnboarded?: boolean
  createdAt?: string
  lastLoginAt?: string
}

// ── RBAC ─────────────────────────────────────────────────────────────────────

export const PERMISSION_CATEGORIES = [
  {
    key: 'api',
    label: 'Claude requests',
    permissions: [{ key: 'api:review', label: 'Approve or reject what Claude sends' }]
  },
  {
    key: 'vessels',
    label: 'Vessels',
    permissions: [
      { key: 'vessels:view', label: 'View vessels' },
      { key: 'vessels:create', label: 'Create vessels' },
      { key: 'vessels:edit', label: 'Edit vessels' },
      { key: 'vessels:delete', label: 'Delete vessels' },
      { key: 'vessels:activate', label: 'Activate / deactivate vessels' }
    ]
  },
  {
    key: 'entities',
    label: 'Entities & Assureds',
    permissions: [
      { key: 'entities:view', label: 'View entities' },
      { key: 'entities:create', label: 'Create entities' },
      { key: 'entities:edit', label: 'Edit entities' },
      { key: 'entities:delete', label: 'Delete entities' },
      { key: 'entities:addresses', label: 'Manage addresses' },
      { key: 'assureds:manage', label: 'Manage vessel assured roles' }
    ]
  },
  {
    key: 'documents',
    label: 'Documents',
    permissions: [
      { key: 'documents:view', label: 'View documents' },
      { key: 'documents:upload', label: 'Upload documents' },
      { key: 'documents:delete', label: 'Delete documents' }
    ]
  },
  {
    key: 'quotations',
    label: 'Quotations',
    permissions: [
      { key: 'quotations:view', label: 'View quotations' },
      { key: 'quotations:create', label: 'Create quotations' },
      { key: 'quotations:edit', label: 'Edit quotations' },
      { key: 'quotations:delete', label: 'Delete quotations' },
      { key: 'quotations:export', label: 'Export quotations (PDF / DOCX)' },
      { key: 'quotations:approve', label: 'Approve quotations' },
      {
        key: 'quotations:settings',
        label: 'Manage quotation settings (conditions, warranties, deductibles, etc.)'
      },
      { key: 'quotations:bulkDelete', label: 'Bulk delete quotations' }
    ]
  },
  {
    key: 'policies',
    label: 'Policies',
    permissions: [
      { key: 'policies:view', label: 'View policies' },
      { key: 'policies:manage', label: 'Create / edit / delete policies' },
      { key: 'policies:sign', label: 'Sign policies' }
    ]
  },
  {
    key: 'surveys',
    label: 'Surveys',
    permissions: [
      { key: 'surveys:view', label: 'View surveys' },
      { key: 'surveys:manage', label: 'Create / edit / delete surveys' },
      { key: 'surveys:defects', label: 'Manage defects' }
    ]
  },
  {
    key: 'compliance',
    label: 'Compliance & Sanctions',
    permissions: [
      { key: 'compliance:view', label: 'View compliance alerts' },
      { key: 'compliance:run', label: 'Run compliance checks' },
      { key: 'compliance:review', label: 'Review sanctions results (and edit the SIC list)' },
      {
        key: 'compliance:clear',
        label:
          'Clear or sanction a sanctions hit (a sanctioned party stops policies and endorsements)'
      },
      { key: 'sanctions:search', label: 'Search sanctions' }
    ]
  },
  {
    key: 'reports',
    label: 'Reports',
    permissions: [
      { key: 'reports:view', label: 'View reports' },
      { key: 'reports:export', label: 'Export reports' }
    ]
  },
  {
    key: 'fleet',
    label: 'Fleet & Renewals',
    permissions: [
      { key: 'fleets:view', label: 'View fleets' },
      { key: 'fleets:manage', label: 'Manage fleets' },
      { key: 'analytics:view', label: 'View fleet analytics' },
      { key: 'analytics:export', label: 'Export analytics reports' },
      { key: 'analytics:presets', label: 'Save / delete analytics presets' },
      { key: 'renewals:view', label: 'View renewals' },
      { key: 'renewals:manage', label: 'Manage renewal statuses' },
      { key: 'renewals:notes', label: 'Add/delete renewal notes' }
    ]
  },
  {
    key: 'email',
    label: 'Email Templates',
    permissions: [
      { key: 'email:view', label: 'View email templates' },
      { key: 'email:manage', label: 'Create / edit / delete email templates' }
    ]
  },
  {
    key: 'fileManager',
    label: 'File Manager',
    permissions: [
      { key: 'fileManager:view', label: 'View file manager' },
      { key: 'fileManager:manage', label: 'Move / rename files and folders' }
    ]
  },
  {
    key: 'admin',
    label: 'Administration',
    permissions: [
      { key: 'admin:users', label: 'Manage users' },
      { key: 'admin:groups', label: 'Manage user groups & permissions' },
      { key: 'admin:settings', label: 'System settings (doc types, roles, survey types, etc.)' },
      { key: 'admin:database', label: 'Database configuration' },
      { key: 'admin:backup', label: 'Backup & restore database' },
      { key: 'admin:activityLog', label: 'View activity log' }
    ]
  }
] as const

export const ALL_PERMISSION_KEYS: string[] = PERMISSION_CATEGORIES.flatMap((c) =>
  c.permissions.map((p) => p.key)
)

export interface UserGroup {
  id: string
  name: string
  description?: string
  isSystem: boolean
  createdAt?: string
}

export interface SanctionsMatch {
  id: string
  target_type: string
  source: string
  source_id: string
  names: string[]
  positions: string[]
  remarks: string | null
  listed_on: string | null
  created_at: string
  score?: number
  imo_number?: string
  date_of_birth?: string | null
  nationality?: string | null
  /** What matched: the listed name, one of its aliases, its IMO or a parent's name */
  matched_on?: { field: 'name' | 'alias' | 'imo' | 'father' | 'mother'; value: string }
}

export interface FileTypeSettings {
  allowedExtensions: string[] // e.g., ['.pdf', '.jpg', '.zip']
  blockedExtensions: string[] // e.g., ['.exe', '.bat', '.sh']
}

export interface ConditionSurveyType {
  id: string
  name: string
}

export interface ConditionSurvey {
  id: string
  vesselId: string
  surveyDate: string
  surveyorId: string
  surveyType: string
  reference?: string
  location?: string
  notes?: string
  completedAt?: string
  completedBy?: string
  endorsementIssued?: boolean | null
  endorsementReminderDate?: string | null
  followUpSurveyId?: string | null
  /** The survey's id in the imported Excel (S1, S2...): matched with the vessel on re-import */
  surveyCode?: string | null
  /** The cover the survey is for: P&I or H&M (a vessel can have one survey under each) */
  coverLine?: string | null
  createdAt?: string
  createdBy?: string
}

export type WarrantyStatus = 'pending' | 'survey_done' | 'completed' | 'waived'
export type DeadlineType = 'days' | 'event'

export interface SurveyWarranty {
  id: string
  vesselId: string
  policyId?: string | null
  description: string
  deadlineType: DeadlineType
  deadlineDays?: number | null
  deadlineEvent?: string | null
  inceptionDate: string
  notes?: string | null
  status: WarrantyStatus
  waiverReason?: string | null
  completedAt?: string | null
  completionNotes?: string | null
  conditionSurveyId?: string | null
  reference?: string | null
  createdAt?: string
  // joined fields from queries
  vesselName?: string
  imoNumber?: string
  registryNumber?: string | null
  customerName?: string
  fleetName?: string
  policyTypeName?: string
  vesselIsActive?: number | boolean | null
  surveyDate?: string | null
  conditionSurveyType?: string | null
  surveyorName?: string | null
  surveyMatchedByVessel?: number | boolean | null
  surveyOpenDefects?: number | null
  lastReminderDate?: string | null
  nextReminderDate?: string | null
  reminderCount?: number
}

export interface SurveyWarrantyReminder {
  id: string
  warrantyId: string
  sentAt: string
  channel: 'email' | 'phone' | 'other'
  reference?: string | null
  notes?: string | null
  nextReminderDate?: string | null
  loggedBy?: string | null
  loggedByName?: string | null
  createdAt?: string
}

export interface SurveyDefect {
  id: string
  surveyId: string
  defectNumber: string
  description: string
  severity?: 'Critical' | 'Major' | 'Minor' | 'Observation'
  status: 'OPEN' | 'CLOSED'
  dueDate?: string | null
  /** Deadline that is an event rather than a date ("Before next sailing", "At next dry dock") */
  dueEvent?: string | null
  notes?: string
  closedAt?: string
  closedBy?: string
  closureNotes?: string
  reopenReason?: string | null
  createdAt?: string
  /** The surveyor's report reference (7.5/7.6); the defect number is the item (D1) */
  reportRef?: string | null
  /** Where on the vessel (Hull, Deck, Machinery...) */
  area?: string | null
  /** 'not_surveyed' = not surveyed / not tested (excluded from cover until tested); null = defect */
  defectKind?: string | null
  lastUpdate?: string | null
  lastUpdateBy?: string | null
  lastNote?: string | null
  /** One line per update, as kept in the imported Excel */
  history?: string | null
}

export const DEFECT_KIND_NOT_SURVEYED = 'not_surveyed'

/** One defect line of a survey sheet in the defects Excel */
export interface SurveyImportDefect {
  item: string
  reportRef: string
  text: string
  /** The text was generated, not the surveyor's wording */
  generated: boolean
  area: string
  notSurveyed: boolean
  status: 'OPEN' | 'CLOSED'
  lastUpdate: string | null
  lastUpdateBy: string
  lastNote: string
  reservation: string
  history: string
  due: string | null
  dueCondition: string
}

/** A survey sheet of the defects Excel (A1/B1 = "Type | Survey") */
export interface SurveyImportSurvey {
  sheet: string
  imo: string
  vesselName: string
  code: string
  date: string | null
  kind: string
  surveyor: string
  place: string
  line: string
  reference: string
  documents: string[]
  defects: SurveyImportDefect[]
}

/** A Deadlines or Alerts sheet: lines that go into the notes of the vessel's latest survey */
export interface SurveyImportNotes {
  sheet: string
  type: 'Deadlines' | 'Alerts'
  imo: string
  lines: string[]
}

export interface SurveyImportFile {
  surveys: SurveyImportSurvey[]
  notes: SurveyImportNotes[]
}

export interface SurveyImportResult {
  dryRun: boolean
  surveys: {
    code: string
    vesselName: string
    action: 'created' | 'updated' | 'skipped'
    reason?: string
    defectsAdded: number
    defectsUpdated: number
    documentsAttached: number
    newSurveyor?: string
    /** Defects the import adds */
    added?: string[]
    /** What it changes on what is already there */
    changes?: string[]
  }[]
  /** Deadline / alert lines put in survey notes */
  noteLines: number
}

export type ApiRequestKind =
  'vessel' | 'survey' | 'policy' | 'file' | 'vesselEdit' | 'surveyEdit' | 'defectEdit' | 'quotation'

/** A survey and a defect as the API's edit checks read them */
export interface SurveyForEdit {
  id: string
  vesselId: string
  vesselName: string
  vesselImo: string
  code: string
  date: string
  surveyor: string
  place: string
  line: string
  reference: string
  endorsementIssued: boolean
}
export interface DefectForEdit {
  id: string
  item: string
  text: string
  notes: string
  status: string
  vesselId: string
  vesselName: string
  surveyCode: string
  surveyDate: string
}

export type VesselFolderKind = 'documents' | 'policies'
/** The folders remembered for a vessel, as this PC sees them */
export type VesselFolders = Record<
  VesselFolderKind,
  { folder: string | null; exists: boolean; /** Its year folder is new */ willBeMade: boolean }
>

export interface ApiRequestRow {
  id: string
  idempotencyKey: string
  kind: ApiRequestKind
  /** The request body, JSON */
  payload: string
  payloadHash: string
  summary: string
  status: 'pending' | 'applying' | 'approved' | 'rejected' | 'withdrawn'
  createdAt: string
  decidedAt: string | null
  decidedBy: string | null
  decisionNote: string | null
}

export interface ApiProblem {
  field: string
  message: string
}

/** What approving a request would do, checked against the data as it is now */
export interface ApiCheck {
  errors: ApiProblem[]
  fields: { label: string; value: string }[]
  additions: string[]
  changes: string[]
  warnings: string[]
  /** A quotation: what the app's settings add to what was sent */
  fromSettings?: string[]
  /** It is for a vessel that is itself still waiting for approval */
  waitsForVessel: boolean
  /** A survey file whose survey (or defect item) is itself still waiting */
  waitsForSurvey?: boolean
  /** A survey file whose folder cannot be told: the approver chooses it */
  needsFolder?: boolean
  /** A new vessel name: the approver says rename or typo, and it is sanctions checked */
  newName?: string
}

export interface ApiRequestItem extends ApiRequestRow {
  /** Present while it waits for a decision */
  check?: ApiCheck
  /** Changes when what approval would do changes: approving an outdated view is refused */
  checkHash?: string
}

export interface SurveyAttachment {
  id: string
  surveyId: string
  filePath: string
  fileName: string
  fileType?: 'report' | 'photo' | 'certificate' | 'other'
  uploadedAt?: string
  uploadedBy?: string
}

export interface Surveyor {
  id: string
  companyName: string
  country: string
  contactPerson?: string
  contactDetails?: string
  notes?: string
  createdAt?: string
}

export interface ComplianceScheduleSettings {
  enabled: boolean
  dayOfWeek: number // 0 = Sunday, 1 = Monday, etc.
  timeOfDay: string // HH:mm format
  threshold: number // Match score threshold (0-100)
  includeVessels: boolean
  skipCleared: boolean // Skip entities already marked as CLEARED
  autoMarkCleanOnCheck?: boolean // Auto-mark as CLEARED when pill check finds no matches above threshold
  lastRunAt?: string
  nextRunAt?: string
}

export interface ComplianceCheckLog {
  id: string
  runAt: string
  totalChecked: number
  matchesFound: number
  status: 'completed' | 'failed' | 'running'
  error?: string
  createdAt?: string
}

export interface ComplianceCheckResult {
  id: string
  logId: string
  entityType: 'entity' | 'vessel' | 'name'
  entityId: string
  entityName: string
  matchScore: number
  matchDetails: string // JSON string of SanctionsMatch[]
  /** Merged pending review (one per name): every result a decision settles */
  resultIds?: string[]
  status: 'pending_review' | 'reviewed'
  reviewedBy?: string
  reviewedAt?: string
  createdAt?: string
}

export interface PaginatedResult<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface VesselQueryParams {
  page?: number
  limit?: number
  search?: string
  fleetId?: string
  status?: 'all' | 'active' | 'inactive'
  customerId?: string
  /** Only these vessels (e.g. the ones with missing documents); [] = none */
  vesselIds?: string[]
  sortField?: 'name' | 'imoNumber'
  sortOrder?: 'asc' | 'desc'
}

export interface EntityQueryParams {
  page?: number
  limit?: number
  search?: string
  type?: 'all' | EntityType
  ofacStatus?: 'all' | 'CLEARED' | 'MATCH' | 'PENDING' | 'POTENTIAL_MATCH'
  sortField?: 'name' | 'type'
  sortOrder?: 'asc' | 'desc'
  customersOnly?: boolean
  gap?: EntityGap
  /** Only those with such a role on a vessel, or UBOs */
  role?: RoleGroup
}

export interface SurveyorQueryParams {
  page?: number
  limit?: number
  search?: string
  country?: string
  sortField?: 'companyName' | 'country'
  sortOrder?: 'asc' | 'desc'
}

export interface ComplianceResultQueryParams {
  page?: number
  limit?: number
  logId?: string
  status?: 'all' | 'pending_review' | 'reviewed'
  entityType?: 'all' | 'entity' | 'vessel'
  sortField?: 'matchScore' | 'createdAt' | 'entityName'
  sortOrder?: 'asc' | 'desc'
}

export interface PolicyType {
  id: string
  name: string
  code?: string
  order: number
}

export interface VesselPolicy {
  id: string
  vesselId: string
  policyTypeId: string
}

export interface DABQueryCriteria {
  logic: 'AND' | 'OR'
  policyTypeIds?: string[]
  flagStateIds?: string[]
  flagStateUnassigned?: boolean
  customerIds?: string[]
  customerType?: 'broker' | 'direct' | 'both'
  exportType: 'email' | 'phone' | 'both' | 'all'
  vesselStatus?: 'active' | 'inactive' | 'all'
}

// ==================== P&I Quotation Settings ====================

export interface PIClause {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  clauseNumber: number
  name: string
  description?: string
  isCargoRelated: boolean
  order: number
  /** Quotation types the item is offered for: pi, fdd or both (comma-separated); all = every type */
  typeScope?: string
}

export interface PIClauseSet {
  id: string
  name: string
  clauseIds?: string[]
  descriptionOverrides?: Record<string, string>
}

export interface PIWarrantyTag {
  id: string
  name: string
  typeScope: QuotationTypeScope
  order: number
}

export type QuotationTypeScope = 'pi' | 'hull' | 'war' | 'cargo' | 'all' | string

export interface PIWarranty {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  text: string
  isCargoRelated: boolean
  defaultSelected: boolean
  tagIds?: string[]
  typeScope: QuotationTypeScope
  order: number
}

export interface PIWarrantySet {
  id: string
  name: string
  warrantyIds?: string[]
  defaultSelected?: boolean
  alternativeScope?: string | null
  typeScope?: QuotationTypeScope
}

export interface QuotationCustomWarranty {
  id: string
  quotationId: string
  text: string
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
}

export interface PIDeductible {
  id: string
  title: string
  letterCode?: string
  description: string
  defaultAmount: number
  defaultCurrency: string
  hasSecondary: boolean
  secondaryDescription?: string
  secondaryDefaultAmount?: number
  order: number
  /** Quotation types the item is offered for: pi, fdd or both (comma-separated); all = every type */
  typeScope?: string
}

export interface PIDeductibleSet {
  id: string
  name: string
}

export interface PIDeductibleSetItem {
  id: string
  setId: string
  deductibleId: string
  amount: number
  currency: string
  secondaryAmount?: number
}

export interface PIExclusion {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  text: string
  isCargoRelated: boolean
  vesselTypeIds?: string[]
  order: number
  /** Quotation types the item is offered for: pi, fdd or both (comma-separated); all = every type */
  typeScope?: string
}

export interface QuotationCustomExclusion {
  id: string
  quotationId: string
  text: string
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
}

export interface QuotationCustomSection {
  id: string
  quotationId: string
  title: string
  text?: string
  order: number
}

export interface PISubjectivity {
  id: string
  text: string
  docTypeIds: string[]
  typeScope: QuotationTypeScope
  order: number
  /** Added only by hand: never by the automatic fill or Select All */
  manualOnly?: boolean
}

export interface QuotationSubjectivity {
  id: string
  quotationId: string
  piSubjectivityId?: string
  text: string
  isCustom: boolean
  isAutoPopulated: boolean
  order: number
  vesselScope?: string[] | null
}

export interface PISubLimitTemplate {
  id: string
  textTemplate: string
  defaultAmount: number
  defaultCurrency: string
  order: number
}

export interface PIAdditionalClause {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  title?: string
  code?: string
  text: string
  order: number
  defaultSelected?: boolean
  /** Quotation types the item is offered for: pi, fdd or both (comma-separated); all = every type */
  typeScope?: string
}

export interface PIAdditionalClauseSet {
  id: string
  name: string
  clauseIds?: string[]
  defaultSelected?: boolean
}

export interface TradingExcludedCountry {
  id: string
  name: string
  iso3Code: string
  listType: 'excluded' | 'ddq'
  excludeTypes?: string | null // comma-separated type codes e.g. "P,H" or null (all types)
}

export interface TradingWarrantyTemplate {
  id: string
  name: string
  text: string
  order: number
}

export interface TradingCustomText {
  id: string
  name: string
  text: string
  order: number
}

export interface PremiumTextTemplate {
  id: string
  name: string
  text: string
  type: 'ncb' | 'upcc'
  order: number
  /** Filled in when NCB / UPCC is ticked on a quotation (one per type) */
  isDefault?: boolean
}

// ==================== Fleet Analytics ====================

export interface AnalyticsPreset {
  id: string
  userId: string
  name: string
  filters: AnalyticsFilters
  createdAt?: string
}

export interface AnalyticsFilters {
  activeOnly: boolean
  policyTypeIds: string[]
  fleetIds: string[]
  customerIds: string[]
  flagStateIds: string[]
  vesselTypeIds: string[]
  ageMin?: number
  ageMax?: number
  tonnageMin?: number
  tonnageMax?: number
}

// ==================== Hull Quotation Settings ====================

export interface HullAgreedValueText {
  id: string
  text: string
  defaultSelected: boolean
  section?: string
  order: number
}

export interface HullClause {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  name: string
  code: string
  description?: string
  conditionSection?: HullConditionSection
  order: number
}

export type HullConditionSection = 'hm' | 'iv' | 'both'

export interface HullClauseCondition {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  hullClauseId: string
  conditionNumber: string
  text: string
  defaultSelected: boolean
  order: number
  conditionSection: HullConditionSection
  hasAmount?: boolean
  amountPlaceholder?: string
}

export interface HullAdditionalCondition {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  title?: string
  text: string
  defaultSelected: boolean
  order: number
  hullClauseIds?: string[]
  hasAmount?: boolean
  amountPlaceholder?: string
}

export interface QuotationAgreedValueItem {
  id: string
  quotationId: string
  hullTextId?: string
  text: string
  section?: string
  order: number
  vesselScope?: string[] | null
}

export interface QuotationAgreedValueOption {
  id: string
  quotationId: string
  label?: string
  amount: number
  currency: string
  premiumAmount?: number | null
  order: number
}

export interface QuotationHullAlternative {
  id: string
  quotationId: string
  hullClauseId: string
  label?: string
  premiumAmount?: number
  agreedValue?: number | null
  agreedValueCurrency?: string
  order: number
  vesselScopeId?: string | null
  includeInShared?: boolean
}

// Per-vessel premium under a specific hull alternative (fleet quotes with alternatives)
export interface HullAltVesselPremium {
  id: string
  alternativeId: string
  quotationVesselId: string
  premiumAmount: number | null
}

// Generic per-quotation discount (beyond NCB/UPCC). Applied to the payable premium
// sequentially, after NCB and UPCC. Text supports {amount} and {percentage} placeholders.
export interface QuotationDiscount {
  id: string
  quotationId: string
  label: string
  discountType: 'percentage' | 'amount'
  percent?: number | null
  amount?: number | null
  text?: string | null
  /** When set, the discount wording is appended to that existing export section (e.g. 'premium')
   *  instead of rendering as its own standalone section. Null/empty = own section. */
  targetSection?: string | null
  /** True = the wording is printed but the discount is NOT deducted from the payable premium
   *  (a conditional discount granted later, e.g. if the assured does something) */
  excludeFromPremium?: boolean
  order: number
}

export interface QuotationPIAlternative {
  id: string
  quotationId: string
  label?: string
  premiumAmount?: number
  lolAmount?: number | null
  lolCurrency?: string
  order: number
}

export interface QuotationHullCondition {
  id: string
  quotationId: string
  hullConditionId: string
  textOverride?: string
  order: number
  vesselScope?: string[] | null
  conditionSection?: HullConditionSection
  amount?: number
  vesselAmounts?: Record<string, number> | null
  alternativeId?: string | null
}

export interface QuotationHullAdditionalCondition {
  id: string
  quotationId: string
  hullAdditionalConditionId: string
  textOverride?: string
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
  amount?: number | null
}

// ==================== War Risk ====================

export interface WarCondition {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  text: string
  defaultSelected: boolean
  order: number
}

export interface QuotationWarCondition {
  id: string
  quotationId: string
  warConditionId: string
  textOverride?: string
  order: number
  vesselScope?: string[] | null
}

export interface WarSettings {
  jwlaCode: string
  jwlaDate: string
  tcText: string
  tradingWarrantyText: string
  defaultRate?: number
  defaultExcessRate?: number
  section1Text?: string
  section2Text?: string
  combinedLimitText?: string
}

// ==================== Cargo ====================

export interface CargoClause {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  section: 'conditions' | 'special' | 'law'
  title: string
  text?: string
  code?: string
  order: number
  hasAmount?: boolean
  amountPlaceholder?: string
  active: boolean
}

export interface CargoInstituteClause {
  /** Hidden from the pickers (still shown where a quotation uses it) */
  isHidden?: boolean | number
  /** Replaced by this newer version (its wording was changed while in use) */
  replacedBy?: string | null
  id: string
  name: string
  code?: string
  description?: string
  order: number
  active: boolean
}

export interface CargoClauseSet {
  id: string
  section: 'conditions' | 'special' | 'law'
  name: string
  order: number
  clauseIds: string[]
}

export interface QuotationCargoClause {
  id: string
  quotationId: string
  cargoClauseId: string
  textOverride?: string
  order: number
  section: 'conditions' | 'special' | 'law'
  title?: string
  text?: string
  code?: string
  amount?: number | null
  hasAmount?: boolean
  amountPlaceholder?: string
}

export interface QuotationCargoCustomClause {
  id: string
  quotationId: string
  text: string
  section: 'conditions' | 'special' | 'law'
  order: number
}

// ==================== Quotation ====================

export interface QuotationType {
  id: string
  name: string
  code: string
  orderIndex: number
  createdAt?: string
}

export type QuotationStatus =
  'cover' | 'draft' | 'sent' | 'approved' | 'exported' | 'rejected' | 'converted'

export interface WorkflowStep {
  id: string
  name: string
  color: string
  order: number
  canEdit: boolean
  canExport: boolean
  isLockPoint: boolean
  isInitial: boolean
  createdAt?: string
}

export interface WorkflowTransition {
  id: string
  fromStepId: string
  toStepId: string
  permissionKey: string | null
  autoCreateRevision: boolean
  fromStepName?: string
  toStepName?: string
}

export interface QuotationWorkflowLog {
  id: string
  quotationId: string
  fromStepId?: string | null
  toStepId: string
  userId: string
  username: string
  comment?: string | null
  createdAt: string
  fromStepName?: string
  toStepName?: string
}

export interface Quotation {
  id: string
  referenceNumber: string
  quotationDate: string
  quotationTypeId?: string
  quotationTypeName?: string
  quotationTypeCode?: string
  policyTypeId: string
  policyTypeName?: string
  vesselId?: string
  vesselName?: string
  /** Every vessel of the quotation (list loads only), for searching */
  vesselNames?: string[]
  isRenewal: boolean
  status: QuotationStatus
  /** The own cover of a policy, not a quotation (main/mysql/policyCover.ts) */
  policyCover?: boolean
  periodText?: string
  limitOfLiabilityAmount?: number
  limitOfLiabilityCurrency?: string
  limitOfLiabilityText?: string
  limitOfLiabilityVesselAmounts?: Record<string, number> | null
  premiumAmount?: number
  premiumCurrency?: string
  numInstalments?: number
  tradingWarrantyIntro?: string
  tradingShowExcluded: boolean
  tradingShowDdqList: boolean
  tradingShowDdqWarranties: boolean
  tradingShowIsrael: boolean
  tradingCustomText?: string
  tradingCustomMode?: boolean
  tradingCustomWording?: string | null
  sanctionsClauseVersion: string
  vdrDeductibleEnabled: boolean
  deductibleAggregateEnabled: boolean
  deductibleAggregateText?: string
  validityDays: number
  premiumAdditionalText?: string
  ncbEnabled: boolean
  ncbDiscountType?: 'percentage' | 'amount'
  ncbDiscountPercent?: number
  ncbDiscountAmount?: number
  ncbText?: string
  upccEnabled: boolean
  upccDiscountType?: 'percentage' | 'amount'
  upccDiscountPercent?: number
  upccDiscountAmount?: number
  upccText?: string
  /** UPCC section name (null = default "Upfront Profit Continuity Credit (UPCC)") */
  upccTitle?: string | null
  nonRefundableType?: 'first_instalment' | 'percentage' | null
  nonRefundablePercent?: number
  agreedValue?: number
  agreedValueCurrency?: string
  ivEnabled?: boolean
  ivValue?: number
  ivCurrency?: string
  ivPremiumAmount?: number
  hullClauseId?: string
  ivClauseId?: string
  coName?: string
  customerEntityId?: string
  customerType?: 'broker' | 'direct'
  customerName?: string
  title?: string
  sectionTextsOverride?: PISectionTexts
  sanctionsTextOverride?: string
  sectionOrder?: string[]
  revisionNumber?: number
  revisionGroupId?: string
  isLocked?: boolean
  exportSnapshot?: string
  workflowStepId?: string | null
  workflowStepName?: string
  workflowStepColor?: string
  renewedFromPolicyId?: string | null
  renewedFromPolicyNumber?: string | null
  // Cargo fields
  insuredValueAmount?: number
  insuredValueCurrency?: string
  insuredValueText?: string
  portOfLoading?: string
  portOfDestination?: string
  estimatedDeparture?: string
  estimatedType?: string
  subjectMatter?: string
  anyOtherVessel?: boolean
  premiumRate?: number
  premiumType?: 'amount' | 'rate'
  warExcessEnabled?: boolean
  warSection2Only?: boolean
  warExcessAmount?: number
  warExcessRate?: number
  warSection1Text?: string
  warSection2Text?: string
  warCombinedLimitText?: string
  voyageText?: string
  cargoClauseId?: string
  previousPremiumAmount?: number | null
  /** Hull renewal: the expiring IV premium (H&M is previousPremiumAmount) */
  previousIvPremiumAmount?: number | null
  isProRata?: boolean
  annualPremiumAmount?: number | null
  proRataMonths?: number | null
  outstandingPremiumEnabled?: boolean
  outstandingPremiumText?: string | null
  outstandingPremiumBold?: boolean
  outstandingPremiumUnderline?: boolean
  /** JSON list of the vessel-type exclusion ids already offered (null = never offered) */
  autoExclusionsOffered?: string | null
  fullPremiumLossEnabled?: boolean
  fullPremiumLossText?: string | null
  /** Limit alternatives (2+): also print each premium next to its limit in the LOL section */
  lolShowPremium?: boolean
  /** Print the insureds' addresses (and the broker's) in the Insured section */
  showAddresses?: boolean
  subjectivityDays?: number
  /** The subjectivities tab filled its defaults (or the user added one): never auto-fill again */
  subjectivitiesFilled?: boolean
  createdAt?: string
  updatedAt?: string
  createdBy?: string
}

export interface QuotationNewVessel {
  id: string
  quotationId: string
  name: string
  imoNumber?: string
  registryNumber?: string | null
  builtYear?: number
  rebuiltYear?: number | null
  grossTonnage?: number
  flag?: string
  vesselType?: string
  classification?: string
  callSign?: string
}

export interface QuotationAssuredGroup {
  id: string
  quotationId: string
  name: string
  order: number
}

export interface QuotationAssured {
  id: string
  quotationId: string
  entityId?: string
  name: string
  role: string
  vesselLabel?: string
  groupId?: string
  order: number
  /** The company's Directory address picked here; empty = the one of its role on the vessel */
  addressId?: string | null
  /** The address of a typed name (no entityId), kept here until the conversion adds the company */
  addressText?: string | null
}

export interface QuotationVessel {
  id: string
  quotationId: string
  vesselId?: string
  vesselLabel: string
  order: number
  // populated from vessels table when vesselId is set
  name?: string
  imoNumber?: string
  registryNumber?: string
  builtYear?: number
  rebuiltYear?: number | null
  grossTonnage?: number
  flag?: string
  vesselType?: string
  classification?: string
  callSign?: string
  premiumAmount?: number
  agreedValue?: number | null
  ivValue?: number | null
  agreedValueCurrency?: string | null
  warExcessAmount?: number | null
  warSection1Premium?: number | null
  warSection2Premium?: number | null
  previousPremium?: number | null
  previousSection1Premium?: number | null
  previousSection2Premium?: number | null
  ncbExcluded?: boolean
  upccExcluded?: boolean
  /** This vessel's own UPCC rate (null = the quotation's rate) */
  upccPercent?: number | null
  /** This vessel's own NCB rate (null = the quotation's rate) */
  ncbPercent?: number | null
  /** A renewal: the vessel policy record / app policy this vessel renews */
  renewsVdpId?: string | null
  renewsPolicyDocumentId?: string | null
  /** A renewal: last year's NCB / UPCC rates and payable premium (previousPremium = before
   *  discounts), shown as "Last year: ..." in the Premium tab */
  previousNcbPercent?: number | null
  previousUpccPercent?: number | null
  previousPayable?: number | null
}

export interface QuotationSubLimit {
  id: string
  quotationId: string
  text: string
  amount: number
  currency: string
}

export interface QuotationDeductible {
  id: string
  quotationId: string
  piDeductibleId?: string
  title: string
  description: string
  amount: number
  currency: string
  secondaryAmount?: number
  secondaryDescription?: string
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
  vesselAmounts?: Record<string, number> | null
  vesselSecondaryAmounts?: Record<string, number> | null
  previousAmount?: number | null
  previousSecondaryAmount?: number | null
}

export interface PITextDeductible {
  id: string
  title: string
  text: string
  defaultIncluded: boolean
  order: number
  /** Quotation types the item is offered for: pi, fdd or both (comma-separated); all = every type */
  typeScope?: string
  /** Default values of the wording's placeholders ({percent}, {currency}, {minimum}...) */
  defaultValues?: Record<string, string | number | null> | null
}

export interface QuotationTextDeductible {
  id: string
  quotationId: string
  piTextDeductibleId?: string
  title: string
  text: string
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
  /** This quotation's values of the wording's placeholders (filled in by the exports) */
  fieldValues?: Record<string, string | number | null> | null
}

export interface QuotationExcludedCountry {
  id: string
  quotationId: string
  name: string
  listType: 'excluded' | 'ddq'
}

export interface QuotationInstalment {
  id: string
  quotationId: string
  instalmentNumber: number
  daysFromInception: number
}

export interface QuotationNote {
  id: string
  quotationId: string
  title: string
  content: string
  order: number
  parentNoteId?: string | null
  authorUserId?: string | null
  authorUsername?: string | null
  createdAt?: string | null
  replies?: QuotationNote[]
}

export interface Notification {
  id: string
  userId: string
  type: string
  title: string
  message?: string | null
  linkType?: string | null
  linkId?: string | null
  isRead: boolean
  createdAt: string
}

export interface RecentItem {
  id: string
  userId: string
  itemType: string
  itemId: string
  itemLabel: string
  itemSublabel?: string | null
  viewedAt: string
}

export interface NotificationGroup {
  id: string
  name: string
  description?: string | null
  order: number
  memberCount?: number
  subscriptionCount?: number
}

export const NOTIFICATION_EVENT_TYPES = [
  { key: 'survey_warranty_deadline', label: 'Survey Warranty Deadlines', category: 'Surveys' },
  { key: 'endorsement_due', label: 'Endorsement Reminders Due', category: 'Surveys' },
  { key: 'document_expiring', label: 'Document Expiry Warnings', category: 'Compliance' },
  { key: 'document_missing', label: 'Missing Documents', category: 'Compliance' },
  { key: 'compliance_match', label: 'Sanctions Screening Matches', category: 'Compliance' },
  { key: 'quotation_workflow', label: 'Quotation Workflow Changes', category: 'Quotations' },
  {
    key: 'quotation_approval_needed',
    label: 'Quotation Approval Requests',
    category: 'Quotations'
  },
  { key: 'policy_created', label: 'Policy Conversions', category: 'Policies' },
  { key: 'policy_renewed', label: 'Policy Renewals', category: 'Policies' },
  { key: 'policy_expiring', label: 'Policy Expiry Warnings', category: 'Policies' },
  { key: 'blue_card_expiring', label: 'Blue Card Expiry', category: 'Policies' },
  { key: 'vessel_status_change', label: 'Vessel Status Changes', category: 'Vessels' },
  { key: 'entity_change', label: 'Entity Changes', category: 'Entities' }
] as const

export interface PISectionTexts {
  docHeader?: string
  docHeaderSpacing?: number
  docFooter?: string
  docFooterSpacing?: number
  insuredFooter?: string
  conditionsIntro?: string
  /** FD&D wording of conditionsIntro (FD&D quotations) */
  conditionsIntroFDD?: string
  limitOfLiabilityDefaultText?: string
  limitOfLiabilityDefaultTextFDD?: string
  tradingIntro?: string
  tradingConditionA?: string
  tradingConditionB?: string
  tradingConditionC?: string
  tradingConditionD?: string
  tradingConditionE?: string
  tradingConditionF?: string
  tradingConditionG?: string
  tradingIsrael?: string
  ddqCountriesIntro?: string
  warrantiesBreach?: string
  warrantiesAdditionalText?: string
  warrantiesNote?: string
  deductiblesAdditionalText?: string
  deductiblesAggregate?: string
  deductiblesVDR?: string
  subjectivitiesIntro?: string
  subjectivitiesNote?: string
  premiumPaymentIntro?: string
  premiumPaymentIntroSingle?: string
  premiumCondition?: string
  premiumEarned?: string
  ncbDefaultText?: string
  upccDefaultText?: string
  continuationPiClubText?: string
  nonRefundableFirstText?: string
  nonRefundablePercentText?: string
  outstandingPremiumDefaultText?: string
  fullPremiumLossDefaultText?: string
  informationNote?: string
  importantNotice?: string
  importantNoticePI?: string
  importantNoticeHull?: string
  importantNoticeWar?: string
  importantNoticeFDD?: string
}

export interface PISanctionsVersion {
  id: string
  name: string
  key: string
  text: string
  order: number
}

export interface InstalmentDefaults {
  [count: string]: number[] // e.g. { "2": [0, 180], "3": [0, 90, 180] }
}

// ==================== Vessel Types ====================

export interface VesselType {
  id: string
  name: string
  description?: string
  order: number
}

// ==================== Classification Societies ====================

export interface ClassificationSociety {
  id: string
  name: string
  abbreviation: string
  isIacs: boolean
  order: number
}

export interface VesselClassification {
  id: string
  vesselId: string
  classificationSocietyId: string
  classificationSocietyName?: string
  abbreviation?: string
  isIacs?: boolean
}

// ==================== Vessel Audit Log ====================

export interface VesselAuditEntry {
  id: string
  vesselId: string
  fieldName: string
  oldValue: string | null
  newValue: string | null
  changedBy: string
  changedAt: string
}

// ==================== Dynamic Policy System ====================

export interface PolicyTypeCharacteristic {
  id: string
  policyTypeId: string
  name: string
  fieldType: 'date' | 'amount' | 'text' | 'boolean' | 'select'
  selectOptions?: string[] // For 'select' type
  isRequired: boolean
  order: number
}

export interface PolicyTypeCondition {
  id: string
  policyTypeId: string
  name: string
  order: number
}

export interface VesselDynamicPolicy {
  id: string
  vesselId: string
  policyTypeId: string
  policyTypeName?: string
  policyNumber?: string
  conditionId?: string
  conditionName?: string
  status: 'active' | 'expired' | 'cancelled' | 'inactive'
  /** yyyy-mm-dd and why, since 2026-12-29 */
  cancelledOn?: string | null
  cancelReason?: string | null
  /** Left active after the vessel was sold: the day of it and why, until its own broker or client
   *  cancels. Stays on it once cancelled */
  waitingSince?: string | null
  waitingReason?: string | null
  currency: string
  brokerEntityId?: string
  brokerName?: string
  customerEntityId?: string
  customerType?: 'broker' | 'direct'
  customerName?: string
  notes?: string
  /** A policy shorter than a year: the yearly premium its (pro-rata) premium comes from. The
   *  renewal quotation takes it as last year's premium */
  annualPremium?: number | null
  /** Yearly premium before NCB / UPCC, when the premium is the one after them (as on the debit
   *  advice). Empty: the premium is taken as it stands */
  premiumBeforeDiscount?: number | null
  createdAt?: string
  updatedAt?: string
  values?: VesselPolicyValue[]
  assureds?: VesselPolicyAssured[]
  /** The policy (Policies page) this record follows: its period, number and premium */
  policyDocumentId?: string | null
  linkedPolicyNumber?: string | null
  linkedPolicyStatus?: string | null
  linkedPolicySigned?: boolean | number | null
  /** Record of an unsigned app policy: the characteristics its policy does not say, typed here */
  typedFields?: string[]
  /** Its payable premium, after NCB / UPCC */
  linkedPolicyPremium?: number | string | null
  /** The policy that renews this record (it stays active until its own end date) */
  renewedByPolicyId?: string | null
  renewedByPolicyNumber?: string | null
  /** Folder of the signed files filed from a scan */
  signedFolder?: string | null
  /** Signed endorsements filed from scans */
  endorsements?: SignedEndorsement[]
  /** The valid blue cards made in the app for a policy typed in Word */
  blueCards?: RecordBlueCardLine[]
}

/** An inactive policy of a vessel being set active again (the user ticks those that come back) */
export interface InactiveVesselPolicy {
  id: string
  vesselId: string
  vesselName: string
  policyTypeName: string | null
  policyNumber: string | null
  /** YYYY-MM-DD */
  endDate: string | null
}

export interface VesselPolicyValue {
  id: string
  policyId: string
  characteristicId: string
  characteristicName?: string
  fieldType?: string
  valueText?: string
  valueAmount?: number
  valueDate?: string
  valueBoolean?: boolean
}

export interface VesselInsurancePolicy {
  id: string
  vesselId: string
  policyCategory: 'hull' | 'pi' | 'war'
  policyNumber?: string
  coverageCode?: string
  inceptionDate?: string
  inceptionTime?: string
  endDate?: string
  endTime?: string
  currency: string
  hmValue?: number
  ivValue?: number
  hmPremium?: number
  ivPremium?: number
  deductible?: number
  amd?: number
  generalAverage?: number
  limitOfLiability?: number
  premium?: number
  warRate?: string
  upcc?: string
  ncb?: string
  ourShare?: string
  notes?: string
  conditionSurvey?: string
  surveyDone?: string
  surveyDate?: string
  surveyReference?: string
  broker?: string
  fleetName?: string
}

export interface ActivityLogEntry {
  id: string
  userId: string
  username: string
  action: string
  module: string
  entityType?: string
  entityId?: string
  entityName?: string
  details?: string
  createdAt: string
}

export interface ActivityLogFilters {
  page?: number
  limit?: number
  module?: string
  action?: string
  userId?: string
  dateFrom?: string
  dateTo?: string
  search?: string
}

export interface EmailTemplate {
  id: string
  name: string
  subject?: string | null
  body: string
  category: string
  isSystem: boolean
  createdBy?: string | null
  order: number
}

export interface ReportSettings {
  companyName: string
  companySubtitle: string
  footerText: string
  primaryColor: [number, number, number]
  /** Per-report custom intro/end text, keyed by report key (see CUSTOMIZABLE_REPORTS).
   *  Each value supports multiple paragraphs (separated by newlines). */
  reportTexts?: Record<string, { intro?: string; end?: string }>
}

// ==================== Survey Warranty Templates (Quotations) ====================

export interface SurveyWarrantyTemplate {
  id: string
  title?: string
  text: string
  placeholders: string[] // e.g. ['{deadline}', '{days}']
  order: number
}

export interface SurveyWarrantyTemplateSet {
  id: string
  name: string
  templateIds: string[]
  order: number
}

export interface QuotationSurveyWarranty {
  id: string
  quotationId: string
  templateId?: string
  text: string // resolved text with placeholders filled
  deadlineValue?: string
  daysValue?: string
  eventValue?: string
  surveyorValue?: string
  dateOfSurveyValue?: string
  customText?: string // for fully custom entries
  order: number
  vesselScope?: string[] | null
  alternativeId?: string | null
}

// ==================== Report Builder ====================

export interface SavedReport {
  id: string
  name: string
  description?: string | null
  dataSource: string
  config: ReportConfig | ReportSpec
  createdBy?: string | null
  isShared: boolean
  createdAt?: string
}

export interface ReportConfig {
  columns: string[]
  /** filter key to the chosen value (select id/value, text or date) */
  filters: Record<string, string>
  groupBy?: string | null
  sortBy?: string | null
  sortDir?: 'asc' | 'desc'
}

// ==================== Document Templates ====================

// ==================== User Signatures ====================

export interface CustomValidationRule {
  id: string
  name: string
  description?: string | null
  entityType: string
  fieldName: string
  operator: string
  value?: string | null
  severity: string
  isEnabled: boolean
  order: number
}

export interface DocumentTemplate {
  id: string
  name: string
  description?: string | null
  category: string
  fileName?: string | null
  body?: string | null
  placeholders?: string[] | null
  createdBy?: string | null
  order: number
  createdAt?: string
}

export interface PolicyTcTemplate {
  id: string
  typeCode: string
  fileName: string
  pageCount: number
  uploadedAt: string
}

export const TEMPLATE_CATEGORIES = [
  'general',
  'policy',
  'quotation',
  'vessel',
  'entity',
  'certificate',
  'email'
] as const

export const TEMPLATE_PLACEHOLDERS = [
  // Vessel
  { key: '{{vesselName}}', label: 'Vessel Name', category: 'Vessel' },
  { key: '{{imoNumber}}', label: 'IMO Number', category: 'Vessel' },
  { key: '{{registryNumber}}', label: 'Registry No.', category: 'Vessel' },
  { key: '{{vesselType}}', label: 'Vessel Type', category: 'Vessel' },
  { key: '{{flagState}}', label: 'Flag State', category: 'Vessel' },
  { key: '{{grossTonnage}}', label: 'Gross Tonnage', category: 'Vessel' },
  { key: '{{builtYear}}', label: 'Built Year', category: 'Vessel' },
  { key: '{{rebuiltYear}}', label: 'Rebuilt Year', category: 'Vessel' },
  { key: '{{classification}}', label: 'Classification', category: 'Vessel' },
  // Entity
  { key: '{{customerName}}', label: 'Customer Name', category: 'Entity' },
  { key: '{{customerEmail}}', label: 'Customer Email', category: 'Entity' },
  { key: '{{brokerName}}', label: 'Broker Name', category: 'Entity' },
  // Policy
  { key: '{{policyNumber}}', label: 'Policy Number', category: 'Policy' },
  { key: '{{policyType}}', label: 'Policy Type', category: 'Policy' },
  { key: '{{inceptionDate}}', label: 'Inception Date', category: 'Policy' },
  { key: '{{expiryDate}}', label: 'Expiry Date', category: 'Policy' },
  { key: '{{premiumAmount}}', label: 'Premium Amount', category: 'Policy' },
  { key: '{{currency}}', label: 'Currency', category: 'Policy' },
  // Quotation
  { key: '{{quotationRef}}', label: 'Quotation Reference', category: 'Quotation' },
  { key: '{{quotationDate}}', label: 'Quotation Date', category: 'Quotation' },
  // General
  { key: '{{companyName}}', label: 'Company Name', category: 'General' },
  { key: '{{today}}', label: "Today's Date", category: 'General' },
  { key: '{{userName}}', label: 'Current User', category: 'General' }
] as const

// ---- Policy Endorsements ----

export interface PolicyEndorsement {
  id: string
  /** null = of a policy made outside the app: `vesselPolicyId` says which */
  policyDocId: string | null
  /** The vessel's policy record */
  vesselPolicyId: string | null
  subject: string | null
  /** What it says, when it was written in the endorsement window; null = the premium form */
  page: EndorsementPage | null
  /** Its Word file */
  filePath: string | null
  /** The Debit and Credit Advice made with it */
  adviceFiles?: AdviceFile[]
  endorsementNumber: number
  effectiveDate: string
  affectsDebitAdvice: boolean
  isProRata: boolean
  isCancellation: boolean
  annualPremium: number | null
  premiumAmount: number | null
  premiumCurrency: string | null
  commissionPercent: number | null
  /** earlier = issued before the app was used, only listed */
  status: 'draft' | 'exported' | 'earlier'
  exportedAt: string | null
  signedBy: string | null
  signedAt: string | null
  /** hand = signed in ink, its scan is filed; null = with the signature picture */
  signedMethod?: 'hand' | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  /** Parties the endorsement names (new owners, managers...), screened before it is issued */
  screenParties?: ScreeningPartyInput[]
}

export interface EndorsementSection {
  id: string
  endorsementId: string
  sectionKey: string
  sectionTitle: string
  content: string
  isEnabled: boolean
  isFullWidth: boolean
  orderIndex: number
}

export interface EndorsementInstalment {
  id: string
  endorsementId: string
  instalmentNumber: number
  dueDate: string
  premiumAmount: number
  commissionAmount: number
}

export interface EndorsementTriggerField {
  id: string
  fieldKey: string
  fieldLabel: string
  isActive: boolean
}

export interface EndorsementTemplate {
  id: string
  name: string
  sectionKey: string
  content: string
  orderIndex: number
}

export const ENDORSEMENT_PRESET_SECTIONS = [
  { key: 'interest', title: 'Interest / Vessel' },
  { key: 'premium', title: 'Premium' },
  { key: 'conditions', title: 'Conditions' },
  { key: 'warranties', title: 'Warranties' },
  { key: 'deductibles', title: 'Deductibles' },
  { key: 'general', title: 'General' }
] as const

// Party screening: the sanctions check run when a quotation, conversion, endorsement or receipt
// names its parties (vessel, owners, managers, operators, customer / broker, payer)
export type ScreeningTrigger =
  'quotation' | 'approval' | 'conversion' | 'endorsement' | 'receipt' | 'manual'
/** record = a policy typed on the vessel */
export type ScreeningContextType = 'quotation' | 'policy' | 'record' | 'endorsement' | 'receipt'
/** CLEAR = screened within 30 days (after the last list update) without a hit */
export type PartyScreeningStatus = 'CLEAR' | 'REVIEW' | 'MATCH' | 'NOT_SCREENED' | 'ERROR'

/** A party to screen: a registry vessel, a Directory entity, or a name typed by hand */
export interface ScreeningPartyInput {
  kind: 'vessel' | 'entity' | 'name'
  id?: string | null
  name: string
  role: string
}

export interface ScreenedParty {
  kind: 'vessel' | 'entity' | 'name'
  /** vessel / entity id, or the sanctions_screened_names id of a typed name */
  id: string
  name: string
  role: string
  status: PartyScreeningStatus
  checkedAt: string | null
  /** true when a recent clear check was reused instead of searching again */
  reused: boolean
  bestScore?: number | null
  hitCount?: number
}

export interface SanctionsScreening {
  id: string
  trigger: ScreeningTrigger
  contextType: ScreeningContextType
  contextId: string
  contextLabel: string | null
  parties: ScreenedParty[]
  /** Worst party status */
  outcome: PartyScreeningStatus
  error: string | null
  overrideBy: string | null
  overrideReason: string | null
  overrideAt: string | null
  createdBy: string | null
  createdAt: string
}

/** Current sanctions picture of a quotation / policy without screening (the badge) */
export interface ScreeningStatus {
  parties: ScreenedParty[]
  outcome: PartyScreeningStatus
  latest: SanctionsScreening | null
}

// Sanctions Report Check — ad-hoc named screening report saved for audit
export interface SanctionsReportListResult {
  source: string
  status: 'CLEAR' | 'POTENTIAL_MATCH'
  matchCount: number
}

export interface SanctionsReportCheckInput {
  subjectName: string
  entityId?: string | null
  entityType?: string | null
  threshold: number
  decision: 'CLEARED' | 'SANCTIONED'
  results: SanctionsReportListResult[]
  checkedBy?: string | null
}

export interface SanctionsReportCheck extends SanctionsReportCheckInput {
  id: string
  checkedAt: string
}

// Receipts — payment receipts issued against vessel policies
export interface ReceiptPolicy {
  id?: string
  receiptId?: string
  policyDocId?: string | null
  policyNumber: string
  orderIndex?: number
}

export interface Receipt {
  id: string
  receiptNumber: string
  receiptSerial: number
  receiptYear: number
  vesselId?: string | null
  vesselName?: string | null
  payerName: string
  payerEntityId?: string | null
  amount: number
  currency: string
  instalmentNumber?: number | null
  coversText?: string | null
  beingText?: string | null
  amountWords?: string | null
  city?: string | null
  receiptDate: string
  policies?: ReceiptPolicy[]
  createdBy?: string | null
  createdByName?: string | null
  createdAt?: string
  updatedAt?: string | null
}

export interface ReceiptInput {
  vesselId?: string | null
  vesselName?: string | null
  payerName: string
  payerEntityId?: string | null
  amount: number
  currency: string
  instalmentNumber?: number | null
  coversText?: string | null
  beingText?: string | null
  amountWords?: string | null
  city?: string | null
  receiptDate: string
  receiptNumber?: string
  policies?: ReceiptPolicy[]
}

/** Receipts that name a policy (by policy document id or number), summed per currency */
export interface ReceiptPolicySummary {
  /** The policy document id or policy number that was asked for */
  key: string
  receipts: { receiptNumber: string; receiptDate: string; amount: number; currency: string }[]
  totals: Record<string, number>
}

export interface ReceiptSettings {
  nextSerial: number
  city: string
}

// SIC letter import (scanned letters read by OCR)
export interface SicOcrBox {
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface SicOcrLine {
  text: string
  bbox: SicOcrBox
  words: { text: string; bbox: SicOcrBox }[]
}
export interface SicLetterPage {
  pageCount: number
  page: number
  /** data: URL of the page image (rotated when asked) */
  image: string | null
  width: number
  height: number
  lines: SicOcrLine[]
}

/** A new SIC list entry (sic:addEntities) */
export interface SicEntityInput {
  name: string
  entityType?: 'individual' | 'entity'
  sourceId?: string | null
  aliases?: string[]
  dateOfBirth?: string | null
  nationality?: string | null
  remarks?: string | null
  listedDate?: string | null
  motherName?: string | null
  fatherName?: string | null
}

/** A SIC list row as stored in the local sanctions database (sic:getEntities / sic:getEntity) */
export interface SicListEntity {
  id: number
  source: string
  source_id: string | null
  entity_type: string
  name: string
  name_normalized: string
  aliases: string[]
  date_of_birth: string | null
  nationality: string | null
  addresses: string[]
  identifications: { type: string; number: string; country: string }[]
  programs: string[]
  vessel_imo: string | null
  remarks: string | null
  listed_date: string | null
  mother_name: string | null
  father_name: string | null
}

/** Outcome of refreshing one sanctions list (sanctions:refresh / sanctions:refreshSource) */
export interface SanctionsRefreshResult {
  source: string
  count: number
  status: string
  releaseDate: string | null
  error?: string
}

// ==================== App setup & updates ====================

/** MySQL connection settings saved to db-config.json (setup:saveConfig) */
export interface DbConnectionConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
}

/** A code-only (hot-update) build published on GitHub */
export interface HotUpdateVersion {
  buildNumber: number
  version: string
  timestamp: string
  notes?: string
}

/** One GitHub release note (update:getChangelogs) */
export interface Changelog {
  version: string
  name: string | null
  date: string | null
  notes: string | null
  url: string
}

/** Counters returned by the legacy Excel importer (excel:import) */
export interface ExcelImportStats {
  vesselsCreated: number
  vesselsUpdated: number
  entitiesCreated: number
  assuredsLinked: number
  customersAssigned: number
}

// ==================== Surveys (report rows) ====================

/** A saved photo/evidence file on a defect (defect:addAttachment) */
export interface DefectAttachmentRecord {
  id: string
  defectId: string
  filePath: string
  fileName: string
  uploadedBy?: string
}

/** One open defect with its vessel and survey (db:getOpenDefectsByVessel) */
export interface OpenDefectRow {
  vesselId: string
  vesselName: string
  imoNumber: string
  registryNumber?: string | null
  surveyId: string
  surveyDate: string
  surveyorName: string | null
  defectId: string
  defectNumber: string | null
  description: string
  severity: string | null
  dueDate: string | null
  dueEvent: string | null
  createdAt: string
}

/** One condition survey with its defect counts (db:getSurveyHistory) */
export interface SurveyHistoryRow {
  surveyId: string
  surveyDate: string
  surveyorName: string | null
  surveyorCompany: string | null
  surveyType: string | null
  reference: string | null
  location: string | null
  openDefects: number
  closedDefects: number
  totalDefects: number
}

/** A survey whose reservations endorsement is not issued yet (survey_warranty:getEndorsementsDue) */
export interface EndorsementDueRow {
  surveyId: string
  vesselId: string
  surveyDate: string
  surveyType: string | null
  endorsementReminderDate: string
  vesselName: string
  imoNumber: string
  registryNumber?: string | null
  /** only in survey_warranty:getUnsentEndorsements */
  reference?: string | null
}

// ==================== Dynamic Address Book ====================

/** One contact found by a DAB query (db:queryDAB) */
export interface DABResult {
  entityId: string
  entityName: string
  entityType: string
  email: string | null
  phone: string | null
  /** comma-separated vessel names */
  vesselNames: string
  isCustomer: boolean
  isBroker: boolean
}

// ==================== Policy renewals & notes ====================

/** An active vessel policy with its end date (policies:getExpiredActive) */
export interface PolicyExpiryRow {
  id: string
  vesselId: string
  vesselName: string
  imoNumber: string
  registryNumber?: string | null
  policyTypeName: string
  policyNumber: string | null
  status: string
  endDate: string
}

/** A vessel policy ending in the requested period (policies:getRenewalsByMonth / renewals:getPipeline) */
/** Everything done for one customer / broker entity (Directory panel "Business") */
export interface CustomerOverview {
  quotations: {
    id: string
    referenceNumber: string
    quotationDate: string | null
    status: string
    typeCode: string | null
    stepName: string | null
    vesselNames: string | null
  }[]
  policies: {
    id: string
    policyNumber: string
    status: string
    inceptionDate: string | null
    expiryDate: string | null
    typeCode: string | null
    vesselName: string | null
    premiumAmount: number | null
    currency: string | null
  }[]
  /** Active vessel policy records this entity is customer / broker on (Renewals rows) */
  vesselPolicies: {
    id: string
    vesselId: string
    vesselName: string
    policyTypeName: string
    policyNumber: string | null
    endDate: string | null
    status: string
  }[]
  receipts: {
    id: string
    receiptNumber: string
    receiptDate: string | null
    amount: number
    currency: string
    vesselName: string | null
  }[]
}

/** vesselId -> customers / brokers on its active policies (for grouping alerts by customer) */
export type VesselCustomerMap = Record<
  string,
  { entityId: string; name: string; email: string | null; type: string | null }[]
>

/** vesselId -> what makes its missing documents urgent (Compliance Center Document Alerts) */
export type VesselBusinessMap = Record<
  string,
  {
    /** Policy types of its active policies (document type tags) */
    policyTypeIds: string[]
    /** Earliest end date of an active policy from 30 days ago to 30 days ahead (renewing now) */
    renewalDate: string | null
    renewalType: string | null
    /** Quotations in progress (not converted, changed in the last 90 days) */
    quotations: { id: string; reference: string }[]
  }
>

/** One policy record whose status changes. Skipped when it is no longer `from` */
export interface PolicyStatusChange {
  id: string
  from: string
  to: string
}

/** One line of Home's to-do list */
export interface HomeTodoItem {
  key: string
  kind: 'renewal' | 'quotation' | 'policy' | 'document' | 'survey'
  title: string
  note?: string
  vesselId?: string
  /** A broker's paper: `vesselName` is its name */
  entityId?: string
  vesselName: string
  /** yyyy-mm-dd: when it is due, or when the quotation was made (`sent`) */
  date: string
  sent?: boolean
  /** The next step is not ours: the client has the quotation */
  waiting?: boolean
  /** Somebody asked this user to approve it, on `date` */
  approval?: boolean
  /** The user's own quotation */
  mine?: boolean
  /** The policy records of a renewal line */
  policyIds?: string[]
  quotations?: { id: string; reference: string; group: string }[]
}

export interface HomeTodo {
  items: HomeTodoItem[]
  /** Vessels whose policy started in the last 30 days: their documents are asked for */
  started: { vesselId: string; start: string }[]
  drafts: { all: number; mine: number } | null
  lateWarranties: number | null
  /** Active policies entered without a broker or client */
  noClient: number | null
  /** Parts that could not be read */
  failed: string[]
}

export interface PolicyRenewalRow {
  id: string
  vesselId: string
  vesselName: string
  imoNumber: string
  registryNumber?: string | null
  policyTypeName: string
  policyTypeId: string
  policyNumber: string | null
  endDate: string
  customerName: string | null
  customerType: string | null
  fleetName: string | null
  currency: string | null
  renewalStatusId: string | null
  renewalStatusName: string | null
  renewalStatusColor: string | null
  /** policies:getRenewalsByMonth: raw DECIMAL string; renewals:getPipeline: number */
  premium: string | number | null
  /** policies:getRenewalsByMonth only */
  quotationSentDate?: string | null
  /** policies:getRenewalsByMonth only */
  policySentDate?: string | null
  /** policies:getRenewalsByMonth only */
  noteCount?: number
  /** policies:getRenewalsByMonth only: the renewal quotation already made for this vessel and
   *  type (latest one dated from 4 months before the end date), and the policy that renewed it */
  renewalQuotationId?: string | null
  renewalQuotationRef?: string | null
  renewalQuotationStep?: string | null
  renewedByPolicyNumber?: string | null
  /** renewals:getPipeline only */
  status?: string
}

/** A renewal state label (renewalStates:getAll) */
export interface RenewalStatusType {
  id: string
  name: string
  color: string
  order: number
}

/** A note on a policy renewal (renewalNotes:get) */
export interface PolicyRenewalNote {
  id: string
  policyId: string
  policyNumber: string
  note: string
  createdByUserId: string
  createdByUsername: string
  createdAt: string
}

/** A note on a vessel (vesselNotes:get) */
export interface VesselNote {
  id: string
  vesselId: string
  note: string
  createdByUserId: string
  createdByUsername: string
  createdAt: string
  parentNoteId: string | null
}

// ==================== Quotation lists ====================

/** One row of the paginated quotation list (quotation:getPaginated) */
export interface QuotationListRow {
  id: string
  referenceNumber: string
  quotationTypeId: string | null
  quotationTypeName: string | null
  quotationTypeCode: string | null
  quotationDate: string | null
  policyTypeId: string | null
  policyTypeName: string | null
  isRenewal: boolean
  status: QuotationStatus
  premiumAmount: number | null
  premiumCurrency: string | null
  coName: string | null
  customerEntityId: string | null
  customerType: string | null
  title: string | null
  revisionNumber: number
  revisionGroupId: string | null
  isLocked: boolean
  createdAt: string
  updatedAt: string
  createdBy: string | null
  workflowStepId: string | null
  workflowStepName: string | null
  workflowStepColor: string | null
  vesselName: string | null
  vesselCount: number
  lockedBy: string | null
  lockedByName: string | null
  outcome: QuotationOutcome | null
  /** Vessels of the quotation that have their policy */
  acceptedVessels: number
  lostNotes: string | null
  /** yyyy-mm-dd: the last day it is open; only while it waits for an answer */
  validUntil: string | null
}

/** What became of a quotation that went out */
export type QuotationOutcome = 'waiting' | 'accepted' | 'lost'

export type QuotationViewFilter =
  'all' | 'registry' | 'drafts' | 'active' | 'converted' | 'ending' | QuotationOutcome

/** One difference between a quotation and its last approved version, or the revision before */
export interface QuotationChange {
  section: string
  name: string
  kind: 'added' | 'removed' | 'changed' | 'wording'
  from?: string
  to?: string
}

export interface QuotationChanges {
  /** "it was approved", "revision R1" */
  since: string
  changes: QuotationChange[]
}

export interface QuotationOutcomeInfo {
  outcome: QuotationOutcome | null
  accepted: number
  vessels: number
  lostAt: string | null
  lostBy: string | null
  lostNotes: string | null
  /** It renews a policy: the Renewals page says if it was sent */
  renewal: boolean
  /** yyyy-mm-dd: marked as sent on the Renewals page, for this revision */
  sentOn: string | null
  /** Policies linked to it (a scan, or typed on the vessel); converted ones are not here */
  policies: { id: string; number: string | null; vesselId: string; vesselName: string }[]
  /** Those the app made from it, the latest revision of each */
  converted: { id: string; number: string; vesselName: string; status: string }[]
}

/** The quotations a policy may come from */
export interface QuotationCandidates {
  /** The one the policy is linked to */
  linked: string | null
  list: {
    id: string
    reference: string
    date: string
    premium: number | null
    currency: string
    vessels: number
    lost: boolean
  }[]
}

/** The quotation list filters stored in a saved view (quotation:saveFilter) */
export interface QuotationSavedFilterValues {
  statusFilter?: string
  typeFilter?: string
  renewalFilter?: string
  viewFilter?: string
  createdByFilter?: string
  dateFrom?: string
  dateTo?: string
}

/** A saved quotation list view (quotation:getSavedFilters) */
export interface QuotationSavedFilter {
  id: string
  name: string
  filters: QuotationSavedFilterValues
  order: number
}

/** A quotation that covers a given vessel, latest revision only (vessel:getQuotations) */
export interface VesselQuotationRow {
  id: string
  referenceNumber: string
  quotationTypeName: string | null
  quotationTypeCode: string | null
  quotationDate: string | null
  status: QuotationStatus
  isRenewal: boolean
  premiumAmount: number | null
  premiumCurrency: string | null
  createdAt: string
  updatedAt: string
  coName: string | null
  title: string | null
  revisionNumber: number
  revisionGroupId: string | null
  workflowStepName: string | null
  workflowStepColor: string | null
  vesselCount: number
  conditionsSummary: string
}

/** A soft-deleted quotation in the recycle bin (db:getDeletedQuotations) */
export interface DeletedQuotationRow {
  id: string
  referenceNumber: string
  quotationTypeName: string | null
  quotationTypeCode: string | null
  /** TINYINT 0/1 */
  isRenewal: number
  status: QuotationStatus
  coName: string | null
  title: string | null
  revisionNumber: number
  deletedAt: string
  deletedByName: string | null
  createdAt: string
}

// ==================== War Breach Calculator ====================

/** A War Breach calculation to save (warBreach:save) */
export interface WarBreachRecordInput {
  coverNoteNo: string
  currency: string
  breachDetails: string
  baseDays: number
  /** JSON of the calculator settings */
  settingsJson: string
  /** JSON of the per-vessel rows */
  vesselsJson: string
  totalNetDue: number
}

/** A saved War Breach calculation (warBreach:getAll) */
export interface WarBreachRecord {
  id: string
  coverNoteNo: string | null
  currency: string | null
  breachDetails: string | null
  baseDays: number
  settingsJson: string
  vesselsJson: string
  /** DECIMAL column: comes back as a string */
  totalNetDue: string
  createdAt: string
}

// ==================== Fleet Analytics data ====================

/** One vessel in the analytics data set (analytics:getData) */
export interface AnalyticsVesselRow {
  id: string
  name: string
  imoNumber: string
  registryNumber?: string | null
  fleetId: string | null
  flagStateId: string | null
  builtYear: number | null
  rebuiltYear: number | null
  /** DECIMAL column: comes back as a string */
  grossTonnage: string | null
  vesselType: string | null
  vesselTypeId: string | null
  /** TINYINT 0/1 */
  isActive: number
  customerId: string | null
  customerType: string | null
  ofacStatus: string | null
  classificationSociety: string | null
}

/** Count of filtered vessels holding an active policy of one type (analytics:getData) */
export interface AnalyticsPolicyCoverage {
  name: string
  vesselCount: number
}

// ==================== Policy documents ====================

/** A policy recorded on a vessel page, for the policy list (policies:getVesselRecords); those
 *  that belong to a policy made in the app are left out */
export interface VesselPolicyListRow {
  id: string
  vesselId: string
  policyNumber: string | null
  status: string
  inceptionDate: string | null
  expiryDate: string | null
  premiumAmount?: number
  createdAt: string
  vesselName: string | null
  customerName: string | null
  policyTypeId: string | null
  policyTypeName: string | null
  brokerName: string | null
  currency: string
  fleetName: string | null
}

/** A latest-revision policy in the policy list (policies:getList) */
export interface PolicyListRow {
  id: string
  quotationId: string
  vesselId: string
  policyNumber: string
  status: string
  revisionNumber: number
  inceptionDate: string | null
  inceptionTime: string | null
  expiryDate: string | null
  expiryTime: string | null
  timezone: string | null
  premiumAmount?: number
  commissionPercent?: number
  createdAt: string
  exportedAt: string | null
  vesselName: string | null
  imoNumber: string | null
  registryNumber?: string | null
  customerName: string | null
  quotationTypeCode: string | null
  quotationTypeName: string | null
  policyTypeId: string | null
  policyTypeName: string | null
  brokerName: string | null
  /** The quotation premium currency */
  currency: string
  fleetName: string | null
  /** Signed (in the app or by hand): locked, no delete */
  signedAt?: string | null
}

/** A full policy document with its vessel, quotation and bank details (policy:getById) */
/** The policy a quotation (or its own cover) was opened from: the editor goes back to it */
export interface PolicyContext {
  policyId: string
  policyNumber: string
  vesselName?: string | null
  /** The alternative the policy took */
  alternativeId?: string | null
}

/** Who prepared and who read a policy again, and what differs (main/mysql/policyCover.ts) */
export interface PolicyReview {
  preparedBy: string | null
  preparedAt: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  /** Reviewed, and nothing of the policy changed since */
  valid: boolean
  /** Not reviewed, but someone went ahead with a reason (and nothing changed since) */
  wentAhead: { by: string; at: string; reason: string } | null
  changedSince: QuotationChange[]
  /** The policy's own cover against the quotation the client received */
  coverChanges: QuotationChange[]
  /** The options the policy took, as the quotation's own items */
  chosenOnQuotation: { alternativeId: string | null; lolOptionId: string | null }
  /** What the policy says now; handed back when it is marked as reviewed */
  token: string
}

/** Whether a policy has its own cover, and which other policies read the same one */
export interface PolicyCoverInfo {
  own: boolean
  peers: { id: string; policyNumber: string; vesselName: string | null }[]
}

export interface PolicyDocument {
  id: string
  /** The quotation the client received. Its content is read with policyCoverId (policyCover.ts) */
  quotationId: string
  /** The policy's own cover, once it was changed on the policy */
  coverQuotationId?: string | null
  /** The cover (quotation type) of its quotation */
  quotationTypeId?: string
  vesselId: string
  policyNumber: string
  status: string
  cancelledOn?: string | null
  cancelReason?: string | null
  cancelNote?: string | null
  revisionNumber: number
  inceptionDate: string | null
  inceptionTime: string | null
  expiryDate: string | null
  expiryTime: string | null
  timezone: string | null
  commissionPercent: number | null
  showAddresses: boolean
  bankId: string | null
  proRata: boolean
  perAnnumPremium: number | null
  premiumAmount: number
  selectedAlternativeId: string | null
  openingClause: string | null
  importantNotice: string | null
  closingCity: string | null
  cancelReplaceText: string | null
  previousPolicyNumber: string | null
  previousPolicyDate: string | null
  selectedSubjectivityIds: string[] | null
  outstandingPremiumEnabled: boolean | null
  outstandingPremiumText: string | null
  nonRefundableType: string | null
  nonRefundablePercent: number | null
  qrEnabled: boolean | null
  hideBroker: boolean
  /** A company with several roles printed once; null = as in Document Design */
  mergeRoles?: boolean | null
  /** Year folder the exports are saved in without asking (converter); null = Save dialog */
  exportFolder?: string | null
  /** The premium taken apart (stored at conversion since 2026-12-22, kept in step when the
   *  premium is edited): technical - NCB - UPCC - other discounts = premiumAmount. null on
   *  older policies */
  premiumBreakdown?: PremiumBreakdown | null
  /** Printed for signing: the policy's pages and the total (policy + T&C) shown in its footer */
  signingPages?: number | null
  signingTotal?: number | null
  exchangeRate: number
  createdBy: string | null
  createdAt: string
  exportedAt: string | null
  signedBy: string | null
  signedAt: string | null
  /** app = signature image, hand = signed in wet ink (scan); null = not signed */
  signedMethod?: 'app' | 'hand' | null
  /** JSON: what the quotation said when the policy was made / last updated from it */
  quotationBaseline?: string | null
  exportSnapshot: string | null
  sectionOrder: string[] | null
  selectedLolOptionId: string | null
  selectedAgreedValueOptionId: string | null
  ourShare: number | null
  subjectivityDays: number
  /** The quotation's premium currency (policy amounts are in it) */
  premiumCurrency?: string
  /** UPCC section name on this policy (null = the quotation's) */
  upccTitle?: string | null
  /** Survey warranty wording edited in the converter (null = built from the quotation) */
  surveyWarrantyTexts?: { id: string; text: string }[] | null
  quotationTypeCode: string | null
  quotationTypeName: string | null
  quotationReference: string | null
  vesselName: string | null
  imoNumber: string | null
  registryNumber?: string | null
  vesselType: string | null
  flagStateId: string | null
  builtYear: number | null
  rebuiltYear: number | null
  /** DECIMAL column: comes back as a string */
  grossTonnage: string | null
  classificationSociety: string | null
  fleetId: string | null
  fleetName: string | null
  callSign: string | null
  flagStateName: string | null
  flagIso3Code: string | null
  customerName: string | null
  /** not selected by the query: always null */
  customerType: string | null
  bankName: string | null
  bankDetails: string | null
  createdByName: string | null
  signedByName: string | null
}

/** A quotation's policy, as New Revision lists them (policy:getForQuotation) */
export interface QuotationPolicySummary {
  id: string
  policyNumber: string
  vesselName: string | null
  status: string
  signedAt: string | null
  /** 1 when its cover was changed on the policy: the quotation's changes do not reach it */
  ownCover?: number | boolean
}

/** One instalment of a policy (policy:getInstalments) */
export interface PolicyDocInstalment {
  id: string
  policyDocId: string
  instalmentNumber: number
  dueDate: string
  premiumAmount: number
  commissionAmount: number
  isNonRefundable: boolean
}

/** An insured address printed on a policy (policy:getAddresses) */
export interface PolicyDocAddress {
  id: string
  policyDocId: string
  entityId: string | null
  role: string
  addressText: string | null
  entityName: string | null
  order?: number
}

/** A blue card certificate (policy:getBlueCards) */
export interface PolicyBlueCard {
  id: string
  policyDocId: string
  cardType: string
  cardNumber: string
  inceptionDate: string
  expiryDate: string
  revisionNumber: number
  issuedDate: string
  status: string
  ownerEntityId: string | null
  ownerName: string | null
  ownerAddress: string | null
  /** Further assureds printed under the owner (name + address each) */
  additionalOwners: BlueCardOwner[]
  portOfRegistry: string | null
  addressedToFlagId: string | null
  addressedToName: string | null
  addressedToAddress: string | null
  cancelReplaceText: string | null
  /** The vessel as the card prints it; null = a card from before it was kept */
  issuedVessel: BlueCardVessel | null
  /** The day its signed file was made */
  printedOn: string | null
  /** A card of a policy typed in Word: its record on the vessel, its file, the hour of its period */
  vesselPolicyId?: string | null
  filePath?: string | null
  periodTime?: string | null
}

/** An assured printed on a blue card besides its owner */
export interface BlueCardOwner {
  entityId?: string | null
  name: string
  address?: string | null
}

/** A card made in Word outside the app, when a new one replaces it */
export interface OutsideBlueCard {
  /** 1 = the first card, 2 = the one with -2 */
  suffix: number
  issuedDate: string
  inceptionDate?: string
  expiryDate?: string
  ownerName?: string
  vessel?: BlueCardVessel
  filePath?: string
}

/** A valid blue card of a policy typed in Word, on the vessel's policy list */
export interface RecordBlueCardLine {
  id: string
  cardType: string
  number: string
  from: string
  to: string
  /** Its Word file was made */
  filed: boolean
}

/** A new blue card (policy:issueBlueCards): the backend gives its number */
export interface PolicyBlueCardInput {
  cardType: string
  /** The active cards it cancels and replaces */
  replacesIds?: string[]
  /** The card it replaces was made in Word, outside the app */
  replacesOutside?: OutsideBlueCard | null
  /** "Noon Lebanon Local Standard Time", for a policy typed in Word */
  periodTime?: string | null
  inceptionDate: string
  expiryDate: string
  ownerEntityId?: string | null
  ownerName?: string | null
  ownerAddress?: string | null
  additionalOwners?: BlueCardOwner[]
  portOfRegistry?: string | null
  addressedToFlagId?: string | null
  addressedToName?: string | null
  addressedToAddress?: string | null
  cancelReplaceText?: string | null
}

/** Editable blue card fields (policy:updateBlueCard); a key that is present is written, null clears it */
export interface PolicyBlueCardUpdate {
  cardNumber?: string | null
  inceptionDate?: string | null
  expiryDate?: string | null
  issuedDate?: string | null
  ownerEntityId?: string | null
  ownerName?: string | null
  ownerAddress?: string | null
  additionalOwners?: BlueCardOwner[] | null
  portOfRegistry?: string | null
  addressedToFlagId?: string | null
  addressedToName?: string | null
  addressedToAddress?: string | null
  cancelReplaceText?: string | null
}

/** A policy created by a quotation conversion (policy:convertFromQuotation) */
export interface ConvertedPolicy {
  id: string
  policyNumber: string
  vesselId: string
}

/** Options for cancelling a policy with a return-premium endorsement (endorsement:cancelPolicy) */
export interface PolicyCancelOptions {
  effectiveDate: string
  endorsementContent: string
  returnPremium: number
  premiumCurrency: string
  commissionPercent: number
  instalments: {
    instalmentNumber: number
    dueDate: string
    premiumAmount: number
    commissionAmount: number
  }[]
  isProRata: boolean
  annualPremium?: number | null
  reason?: string
  /** Kept on the policy, not printed */
  note?: string
  /** Its endorsement is written next, in the endorsement window: none is made here */
  endorsementLater?: boolean
  /** Line added to the notes of its record on the vessel, read back for that endorsement */
  recordNote?: string
  /** Records of the vessel's other policies that wait for their own broker or client */
  waiting?: string[]
  /** only used to name the policy in the activity log */
  policyNumber?: string
}

/** One Report Builder result row: column key to raw SQL value */
export type ReportResultRow = Record<string, string | number | null>

/** T&C template metadata, no content (tc:getAllTemplates / tc:listByType) */
export interface TcTemplateMeta {
  id: string
  typeCode: string
  name: string
  kind: 'html' | 'docx'
  isDefault: boolean
  orderIndex: number
  fileName: string | null
  pageCount: number
  updatedAt: string | null
  uploadedAt: string | null
}

/** A T&C template with its content (tc:getById / tc:create / tc:update) */
export interface TcTemplateDetail extends TcTemplateMeta {
  contentHtml: string | null
  hasFile: boolean
}

/** The default T&C template of a policy type (tc:getTemplate) */
export type TcTemplateSummary = Pick<
  TcTemplateDetail,
  | 'id'
  | 'typeCode'
  | 'fileName'
  | 'pageCount'
  | 'uploadedAt'
  | 'kind'
  | 'hasFile'
  | 'contentHtml'
  | 'name'
>

// --- Wiki (knowledge base: procedures, insurance terms, how the app works) ---

/** A topic in a list (no text) */
export interface WikiTopicSummary {
  id: string
  title: string
  category: string
  tags: string[]
  /** Page of the app the topic explains (features.ts id), shown as "Open in the app" */
  featureId: string | null
  updatedAt: string
  updatedByUsername: string | null
  deletedAt?: string | null
  deletedByUsername?: string | null
}

/** A search hit: the topic + the text around the first searched word */
export interface WikiSearchHit extends WikiTopicSummary {
  snippet: string
}

export interface WikiTopic extends WikiTopicSummary {
  bodyHtml: string
  createdAt: string
  createdByUsername: string | null
  /** Raised by every save; a save made on an older revision is a conflict */
  revision: number
}

export interface WikiTopicInput {
  id?: string
  title: string
  category: string
  tags: string[]
  bodyHtml: string
  featureId?: string | null
  /** Revision the editor started from (conflict check); omitted for a new topic */
  baseRevision?: number
  /** Save even if someone else saved in between */
  force?: boolean
}

export type WikiSaveResult =
  | { conflict: false; topic: WikiTopic }
  | { conflict: true; updatedByUsername: string | null; updatedAt: string }

export interface WikiVersion {
  id: string
  topicId: string
  title: string
  category: string
  tags: string[]
  bodyHtml: string
  savedByUsername: string | null
  savedAt: string
}

/** A linked file: stays where it is on disk / the shared folder */
export interface WikiAttachment {
  id: string
  topicId: string
  filePath: string
  fileName: string
  addedByUsername: string | null
  addedAt: string
}

export interface WikiComment {
  id: string
  topicId: string
  parentId: string | null
  body: string
  userId: string
  username: string
  createdAt: string
}

export interface WikiSettings {
  /** Comments under topics (off until switched on in the Wiki) */
  commentsEnabled: boolean
}

/** A Word / text file read for import */
export interface WikiImportFile {
  fileName: string
  title: string
  bodyHtml: string
  /** Why it could not be read (then bodyHtml is empty) */
  error?: string
}

// --- Filing several documents at once (dropped on a vessel's documents page) ---

/** A dropped file with the app's guess of its document type */
export interface DocFilingCandidate {
  /** Where the file is now (a dragged Outlook attachment is first saved to a temp folder) */
  path: string
  name: string
  typeId: string | null
  /** How the type was recognised: from the file name, from its text, or not at all */
  source: 'name' | 'content' | null
  matched?: string
  /** The vessel: given (dropped on its page) or guessed (IMO / name in the file name or text) */
  vesselId: string | null
  vesselSource: 'given' | 'name' | 'content' | null
  vesselMatched?: string
  /** The file cannot be filed (type of file not allowed) */
  error?: string
}

/** Where a vessel's documents go now (documentsFolder.ts) */
export interface DocFilingPlace {
  /** The documents folder of its active policy's year; null = none chosen yet */
  folder: string | null
  /** The user says which one: a renewal is near, or in December the year has no folder yet */
  choice: { note: string; options: { label: string; folder: string }[] } | null
}

/** A vessel without a folder yet; without an id = one being added */
export interface VesselFolderQuestion {
  vesselId?: string
  name: string
  entityIds?: string[]
  fleetId?: string
}

/** Where that folder may be, or be made */
export interface VesselFolderIdeas {
  /** Folders with the vessel's name */
  matches: string[]
  /** Folders of its client: other vessels of its assureds or fleet are there */
  createIn: string[]
  /** What a new folder is called */
  folderName: string
}

/** What the filing window needs about a vessel */
export interface DocFilingVesselInfo extends DocFilingPlace {
  /** No folder chosen yet: where its documents already are, else its policy folder */
  suggestedFolder: string | null
  customTypes: { id: string; name: string }[]
  /** Its linked files per document type (to show what a new file replaces) */
  current: { documentTypeId: string; fileName: string }[]
}

export interface DocFilingAnalysis {
  files: DocFilingCandidate[]
  /** Info of every vessel the files were matched to */
  vessels: Record<string, DocFilingVesselInfo>
}

/** A company / person paper dropped in the assured form */
export interface PaperCandidate {
  path: string
  name: string
  typeId: string | null
  error?: string
}

export interface DocFilingItem {
  path: string
  /** Files (PDF, JPG, PNG) joined into one PDF in this order, `path` the first of them. The
   *  originals stay where they are */
  join?: string[]
  /** An older version, filed before the current one: named "... earlier" */
  earlier?: boolean
  documentTypeId: string
  expiryDate?: string | null
}

export interface DocFilingResult {
  path: string
  ok: boolean
  /** The linked file after the move and rename */
  filePath?: string
  renameError?: string
  error?: string
}

// --- Settings items quotations link to (warranties, clauses, exclusions, conditions...) ---

export type SettingsItemKind =
  | 'pi_clause'
  | 'pi_warranty'
  | 'pi_exclusion'
  | 'pi_additional_clause'
  | 'hull_clause'
  | 'hull_condition'
  | 'hull_additional_condition'
  | 'war_condition'
  | 'cargo_clause'
  | 'cargo_institute_clause'

/** Quotations using a settings item: open drafts, and the others (sent, superseded, bin) */
export interface SettingsItemUsage {
  drafts: number
  sent: number
}

/**
 * A vessel's own choices in the policy converter, over the ones shared by all the vessels of a
 * multi-vessel conversion (each vessel becomes its own policy). Absent = the shared value.
 */
export interface ConversionVesselOverrides {
  inceptionDate?: string
  inceptionTime?: string
  expiryDate?: string
  expiryTime?: string
  timezone?: string
  instalments?: {
    dueDate: string
    premiumAmount: number
    commissionAmount: number
    isNonRefundable: boolean
  }[]
  nonRefundableType?: 'first_instalment' | 'percentage' | 'none' | null
  nonRefundablePercent?: number | null
  outstandingPremiumEnabled?: boolean | null
  outstandingPremiumText?: string | null
  commissionPercent?: number | null
  bankId?: string | null
  exchangeRate?: number
  selectedAlternativeId?: string | null
  selectedLolOptionId?: string | null
  selectedAgreedValueOptionId?: string | null
  sectionOrder?: string[] | null
  qrEnabled?: boolean
  blueCards?: string[]
  blueCardInception?: string | null
  blueCardExpiry?: string | null
  blueCardOwners?: Record<string, string>
  selectedSubjectivityIds?: string[] | null
  subjectivityDays?: number | null
}

// ── Renewal quotations (one Renew dialog; main/mysql/renewal.ts) ─────────────────────

/** What the user picked for one vessel in the Renew dialog */
export interface RenewalChoice {
  /** The alternative that was taken last year (when the quotation had several) */
  altId?: string | null
  /** true = take the record's premium as it stands, even when it looks like the payable */
  recordPremiumAsIs?: boolean
}

export interface RenewalRequest {
  policyTypeId: string
  /** The vessel Renew was clicked on: its quotation is the base */
  clickedVesselId: string
  /** The ticked vessels (preview: empty = only the clicked one) */
  vesselIds: string[]
  choices?: Record<string, RenewalChoice>
}

export interface RenewalDifference {
  label: string
  record: string
  quotation: string
}

/** One vessel of the Renew dialog and where its renewal comes from */
export interface RenewalVesselPlan {
  vesselId: string
  name: string
  imo: string | null
  /** policy = a policy converted in the app; record = a filled-in record + its last quotation;
   *  blank = no quotation to start from */
  source: 'policy' | 'record' | 'blank'
  policyId: string | null
  policyNumber: string | null
  vdpId: string | null
  /** The cover it renews ends on (new period starts) */
  endDate: string | null
  sourceQuotationId: string | null
  sourceQuotationRef: string | null
  currency: string | null
  /** A renewal quotation already made for it: opened instead of making another */
  existingRenewal: { id: string; ref: string } | null
  /** Last year's alternatives (asked when 2 or more) and the one used */
  alternatives: { id: string; label: string; premium: number | null }[]
  altId: string | null
  /** Last year's premium: before discounts, NCB / UPCC rates (null = none) and payable */
  premium: {
    technical: number
    ncbPercent: number | null
    upccPercent: number | null
    payable: number
  } | null
  /** How the premium was read, e.g. the record held the payable */
  premiumNote: string | null
  /** The record premium looked like the payable: the quoted one is used (switchable) */
  payableDetected: boolean
  /** Record and quotation disagree (the record wins) */
  differences: RenewalDifference[]
  /** Not a cover of this type on the vessel (fleet vessels with nothing to renew) */
  note: string | null
}

export interface RenewalPlan {
  candidates: RenewalVesselPlan[]
  /** Quotation-level values that differ between the ticked vessels' quotations */
  warnings: string[]
  /** Stops the renewal (e.g. different currencies) */
  blockers: string[]
  periodText: string
}
