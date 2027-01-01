import type { DeletedPolicy, UndoPreview, UndoResult, UndoTarget } from '../shared/policyUndo'
import type { ReportData, ReportSpec } from '../shared/reportData'
import type { PremiumBreakdown } from '../shared/premium'
import type { BlueCardVessel } from '../shared/blueCards'
import type { RecordTarget } from '../shared/recordTarget'
import type { EntityType } from '../shared/entityTypes'
import type {
  BrokerCandidate,
  BrokerMistake,
  BrokerRow,
  CustomerTypeChange,
  EntityVessels
} from '../shared/brokers'
import type {
  ScanAddedFile,
  ScanFile,
  ScanJoined,
  SignedScanRequest,
  SignedScanSaved,
  SignedScanSaveResult,
  SignedScanTarget,
  SignedScanWhen
} from '../shared/signedScan'
import type {
  EndorsementFiles,
  EndorsementFolder,
  EndorsementToSave,
  EndorsementWritten
} from '../shared/endorsementPage'
import type {
  WordFile,
  WordCheckState,
  WordPolicyCheck,
  WordPolicyCheckToSave,
  WordPolicyFolder
} from '../shared/wordPolicy'
import type { VesselFolderList, VesselFolderRow } from '../shared/vesselFolderRows'
import type { AddressReading, AddressVessel } from '../shared/policyAddresses'
import type { DeclarationToIssue, WarDeclaration } from '../shared/warDeclaration'
import {
  ConversionVesselOverrides,
  RenewalPlan,
  RenewalRequest,
  DocumentType,
  DocumentHistoryEntry,
  Fleet,
  Vessel,
  VesselDocument,
  DocFilingAnalysis,
  DocFilingItem,
  PaperCandidate,
  DocFilingResult,
  DocFilingPlace,
  VesselFolderIdeas,
  VesselFolderQuestion,
  DocFilingVesselInfo,
  VesselFolderKind,
  VesselFolders,
  SettingsItemKind,
  SettingsItemUsage,
  Entity,
  AssuredRole,
  VesselAssured,
  VesselAssuredHistory,
  VesselPolicyAssured,
  RemoveAssuredOptions,
  VesselNameChange,
  VesselSale,
  SurveyImportFile,
  SurveyImportResult,
  PolicyStatusChange,
  PolicyWaiting,
  SalePolicy,
  ReinsurerNotice,
  LossRecordLookup,
  EntityUBO,
  User,
  SanctionsMatch,
  FileTypeSettings,
  ConditionSurvey,
  SurveyDefect,
  SurveyAttachment,
  Surveyor,
  ComplianceScheduleSettings,
  ComplianceCheckLog,
  ComplianceCheckResult,
  PaginatedResult,
  EntityQueryParams,
  SurveyorQueryParams,
  ComplianceResultQueryParams,
  VesselNameHistory,
  FlagState,
  VesselCustomDocType,
  PolicyType,
  VesselPolicy,
  DABQueryCriteria,
  PIClause,
  PIClauseSet,
  PIWarranty,
  PIWarrantyTag,
  PIWarrantySet,
  PIDeductible,
  PIDeductibleSet,
  PIDeductibleSetItem,
  PITextDeductible,
  PIExclusion,
  PISubLimitTemplate,
  PIAdditionalClause,
  PIAdditionalClauseSet,
  TradingExcludedCountry,
  TradingWarrantyTemplate,
  Quotation,
  QuotationNewVessel,
  QuotationAssured,
  QuotationAssuredGroup,
  QuotationSubLimit,
  QuotationVessel,
  QuotationDeductible,
  QuotationTextDeductible,
  QuotationExcludedCountry,
  QuotationCustomWarranty,
  QuotationInstalment,
  QuotationNote,
  PISectionTexts,
  PISanctionsVersion,
  InstalmentDefaults,
  VesselInsurancePolicy,
  ClassificationSociety,
  VesselClassification,
  VesselType,
  VesselAuditEntry,
  PolicyTypeCharacteristic,
  PolicyTypeCondition,
  VesselDynamicPolicy,
  VesselPolicyValue,
  ReportSettings,
  SurveyWarranty,
  SurveyWarrantyReminder,
  PISubjectivity,
  QuotationSubjectivity,
  QuotationCustomExclusion,
  QuotationCustomSection,
  QuotationType,
  HullAgreedValueText,
  HullClause,
  HullClauseCondition,
  HullAdditionalCondition,
  QuotationAgreedValueItem,
  QuotationHullCondition,
  QuotationHullAdditionalCondition,
  QuotationAgreedValueOption,
  QuotationHullAlternative,
  QuotationPIAlternative,
  WarCondition,
  QuotationWarCondition,
  WarSettings,
  CargoClause,
  CargoInstituteClause,
  CargoClauseSet,
  QuotationCargoClause,
  QuotationCargoCustomClause,
  EntityAddress,
  UserGroup,
  WorkflowStep,
  WorkflowTransition,
  QuotationWorkflowLog,
  PremiumTextTemplate,
  SurveyWarrantyTemplate,
  SurveyWarrantyTemplateSet,
  QuotationSurveyWarranty,
  TradingCustomText,
  FlagStatePort,
  Notification,
  NotificationGroup,
  RecentItem,
  DocumentTemplate,
  SavedReport,
  ReportConfig,
  CustomValidationRule,
  FileNode,
  EntityDocumentType,
  EntityDocument,
  PolicyEndorsement,
  EndorsementSection,
  EndorsementInstalment,
  EndorsementTriggerField,
  EndorsementTemplate,
  SicLetterPage,
  SicEntityInput,
  VesselQueryParams,
  DbConnectionConfig,
  HotUpdateVersion,
  Changelog,
  ExcelImportStats,
  SicListEntity,
  SanctionsRefreshResult,
  DABResult,
  DefectAttachmentRecord,
  OpenDefectRow,
  SurveyHistoryRow,
  EndorsementDueRow,
  HomeTodo,
  PolicyListRow,
  VesselPolicyListRow,
  PolicyExpiryRow,
  PolicyRenewalRow,
  CustomerOverview,
  VesselCustomerMap,
  VesselBusinessMap,
  RenewalStatusType,
  PolicyRenewalNote,
  VesselNote,
  QuotationListRow,
  QuotationSavedFilter,
  QuotationSavedFilterValues,
  QuotationViewFilter,
  QuotationCandidates,
  QuotationChanges,
  PolicyCoverInfo,
  PolicyReview,
  QuotationOutcomeInfo,
  VesselQuotationRow,
  DeletedQuotationRow,
  WarBreachRecordInput,
  WarBreachRecord,
  AnalyticsFilters,
  AnalyticsVesselRow,
  AnalyticsPolicyCoverage,
  PolicyDocument,
  PolicyDocInstalment,
  QuotationPolicySummary,
  PolicyDocAddress,
  PolicyBlueCard,
  PolicyBlueCardInput,
  PolicyBlueCardUpdate,
  ConvertedPolicy,
  PolicyCancelOptions,
  ReportResultRow,
  TcTemplateMeta,
  TcTemplateDetail,
  TcTemplateSummary
} from '../shared/types'

export interface Api {
  login: (
    username: string,
    password: string
  ) => Promise<{ success: boolean; user?: Omit<User, 'passwordHash'>; message?: string }>
  getSession: () => Promise<Omit<User, 'passwordHash'> | null>
  logout: () => Promise<void>
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; message?: string }>
  /** Legacy fallback: not exposed by the preload (AuthProvider calls login when present) */
  authLogin?: (credentials: {
    username: string
    password: string
  }) => Promise<{ success: boolean; user?: Omit<User, 'passwordHash'>; message?: string }>
  /** Legacy fallback: not exposed by the preload */
  authGetSession?: () => Promise<Omit<User, 'passwordHash'> | null>
  /** Admin reset: options.password = the typed password, omitted = generate one (returned) */
  authResetPassword: (
    username: string,
    options?: { password?: string; mustChange?: boolean }
  ) => Promise<{ success: boolean; message?: string; newPassword?: string }>
  authIsPasswordResetRequired: () => Promise<boolean>
  authForceResetPassword: (newPassword: string) => Promise<{ success: boolean }>
  adminForcePasswordResetAll: () => Promise<{ success: boolean }>
  adminForcePasswordResetUsers: (userIds: string[]) => Promise<{ success: boolean }>
  /** Legacy fallback: not exposed by the preload */
  authLogout?: () => Promise<void>
  authCreateUser: (userData: {
    username: string
    password: string
    role: 'admin' | 'user'
  }) => Promise<{ success: boolean; message?: string; userId?: string }>
  getUsers: () => Promise<User[]>
  deleteUser: (id: string) => Promise<void>
  updateUser: (
    userId: string,
    updates: { username?: string; fullName?: string }
  ) => Promise<{ success: boolean }>
  updateUserRole: (userId: string, role: 'admin' | 'user') => Promise<void>
  setupSelectDirectory: () => Promise<string | null>
  setupSelectConfigFile: () => Promise<string | null>
  setupSaveConfig: (
    config: DbConnectionConfig,
    directory: string
  ) => Promise<{ success: boolean; message?: string }>
  setupCheckConnection: () => Promise<boolean>
  setupGetConfigPath: () => Promise<string | null>
  setupLoadConfigFromDir: (directory: string) => Promise<{ success: boolean; message?: string }>
  setupLoadConfigFromFile: (filePath: string) => Promise<{ success: boolean; message?: string }>
  setupPreviewConfig: (target: { filePath?: string; directory?: string }) => Promise<
    | {
        next: { host: string; port: number; database: string }
        current: { host: string; port: number; database: string } | null
      }
    | { error: true; message: string }
  >
  onDbStatus: (callback: (status: { connected: boolean }) => void) => () => void
  onHotUpdateAvailable: (callback: (version: HotUpdateVersion) => void) => () => void
  getDocumentTypes: () => Promise<DocumentType[]>
  addDocumentType: (docType: Omit<DocumentType, 'id'>) => Promise<DocumentType>
  updateDocumentType: (id: string, updates: Partial<DocumentType>) => Promise<void>
  deleteDocumentType: (id: string) => Promise<void>

  getVesselCustomDocTypes: (vesselId: string) => Promise<VesselCustomDocType[]>
  addVesselCustomDocType: (docType: Omit<VesselCustomDocType, 'id'>) => Promise<VesselCustomDocType>
  deleteVesselCustomDocType: (id: string) => Promise<void>

  getFleets: () => Promise<Fleet[]>
  addFleet: (fleet: Omit<Fleet, 'id'>) => Promise<Fleet>
  deleteFleet: (id: string) => Promise<void>

  /** All vessels, or only the ones with these ids */
  getVessels: (ids?: string[]) => Promise<Vessel[]>
  getVesselsPaginated: (params: VesselQueryParams) => Promise<PaginatedResult<Vessel>>
  /** The particulars and the class links are saved with it; the saved record comes back */
  addVessel: (
    vessel: Omit<Vessel, 'id'> & { classificationSocietyIds?: string[] }
  ) => Promise<{ success: boolean; data?: Vessel; message?: string }>
  updateVessel: (
    id: string,
    updates: Partial<Vessel>,
    nameChange?: VesselNameChange
  ) => Promise<void>
  getVesselNameHistory: (vesselId: string) => Promise<VesselNameHistory[]>
  deleteVesselNameHistory: (id: string) => Promise<void>
  setVesselNameHistoryDate: (id: string, date: string) => Promise<void>
  applyVesselSale: (vesselId: string, sale: VesselSale) => Promise<void>
  getVesselSalePolicies: (vesselId: string) => Promise<SalePolicy[]>
  setQuotationVesselLink: (qvId: string, vesselId: string) => Promise<void>
  createVesselFromQuotationVessel: (qvId: string, imoNumber: string) => Promise<string>
  getLossRecordLookup: (policyNumbers: string[]) => Promise<LossRecordLookup>
  deleteVessel: (id: string) => Promise<{ success: boolean; message?: string }>

  getVesselDocuments: (vesselId?: string) => Promise<VesselDocument[]>
  /** The file is renamed in place first (BARON - COR - date); renameError when it could not be */
  upsertVesselDocument: (
    doc: VesselDocument
  ) => Promise<{ filePath?: string; renameError?: string } | undefined>
  /** Quotations using each settings item of a kind (id -> drafts / sent) */
  settingsItemsUsage: (kind: SettingsItemKind) => Promise<Record<string, SettingsItemUsage>>
  /** Hide an item from the pickers (kept where quotations use it), or show it again */
  settingsItemsSetHidden: (kind: SettingsItemKind, id: string, hidden: boolean) => Promise<void>
  /** Filing several dropped files: an Outlook attachment (no file on disk) is saved to temp first */
  docFilingStage: (name: string, data: Uint8Array) => Promise<string>
  /** Guesses each file's document type (and its vessel when `vesselId` is null) */
  docFilingAnalyze: (vesselId: string | null, paths: string[]) => Promise<DocFilingAnalysis>
  /** The documents and policy folders remembered for a vessel */
  getVesselFolderIdeas: (q: VesselFolderQuestion) => Promise<VesselFolderIdeas>
  /** Makes the vessel's folder in its client's one (or finds it there); returns its path */
  createVesselFolder: (parent: string, name: string) => Promise<string>
  getVesselFolders: (vesselId: string) => Promise<VesselFolders>
  setVesselFolder: (vesselId: string, kind: VesselFolderKind, folder: string) => Promise<void>
  openVesselFolder: (vesselId: string, kind: VesselFolderKind) => Promise<void>
  /** The documents folder a picked folder stands for (the vessel's folder = its year's Documents) */
  docFilingPlace: (vesselId: string | null, picked: string) => Promise<DocFilingPlace>
  /** A vessel's folder (or a suggestion), custom types and linked files */
  docFilingVesselInfo: (vesselId: string) => Promise<DocFilingVesselInfo>
  docFilingReadExpiry: (
    path: string
  ) => Promise<{ date: string; words: string; scan: boolean } | null>
  /** The bytes of a PDF or picture, for the preview */
  docFilingRead: (path: string) => Promise<Uint8Array>
  /** Moves each file into the folder, renames and links it (the first folder is remembered) */
  docFilingFile: (
    vesselId: string,
    folder: string,
    items: DocFilingItem[]
  ) => Promise<DocFilingResult[]>
  updateVesselDocumentExpiry: (
    vesselId: string,
    docTypeId: string,
    expiryDate: string | null,
    docId?: string
  ) => Promise<void>
  updateVesselDocumentReceivedDate: (
    vesselId: string,
    docTypeId: string,
    receivedDate: string,
    docId?: string
  ) => Promise<void>
  duplicateVesselDocument: (docId: string, uploadedBy: string) => Promise<void>
  deleteVesselDocumentById: (docId: string) => Promise<void>
  // Document history: earlier files of vessel / entity documents (links only)
  docHistoryList: (
    ownerType: 'vessel' | 'entity',
    ownerIds: string[]
  ) => Promise<DocumentHistoryEntry[]>
  docHistoryRestore: (historyId: string) => Promise<{
    ownerType: 'vessel' | 'entity'
    ownerId: string
    documentTypeId: string
    filePath: string
  }>

  getEntities: () => Promise<Entity[]>
  getEntitiesPaginated: (params: EntityQueryParams) => Promise<PaginatedResult<Entity>>
  getEntityDirectoryStats: () => Promise<import('../shared/types').EntityDirectoryStats>
  /** Deletes every unused entity with no documents on file */
  deleteUnusedEntities: () => Promise<{ deleted: number }>
  brokersList: () => Promise<BrokerRow[]>
  /** Companies used as broker so far, and the brokers already chosen */
  brokersCandidates: () => Promise<BrokerCandidate[]>
  brokersVesselsOf: (entityId: string) => Promise<EntityVessels>
  /** Entered as broker with a company that is not one */
  brokersMistakes: () => Promise<BrokerMistake[]>
  /** Companies made brokers (or companies again): how many changed */
  brokersSet: (ids: string[], on: boolean) => Promise<number>
  /** Returns what the changed records held before, to send back for an Undo */
  brokersSetCustomerType: (changes: CustomerTypeChange[]) => Promise<CustomerTypeChange[]>
  /** Folders and files moved outside the app: what is found by its ID is corrected at once.
   *  `again` = also what was searched for lately */
  movedFilesCheck: (
    owner: import('../shared/movedFiles').FileOwner,
    again?: boolean
  ) => Promise<import('../shared/movedFiles').MovedFilesCheck>
  /** Which of these missing files are in a folder; nothing is changed */
  movedFilesLookIn: (
    owner: import('../shared/movedFiles').FileOwner,
    paths: string[],
    folder: string
  ) => Promise<import('../shared/movedFiles').MoveSuggestion>
  /** null = there was nothing left to change */
  movedFilesApply: (
    owner: import('../shared/movedFiles').FileOwner,
    suggestion: import('../shared/movedFiles').MoveSuggestion
  ) => Promise<import('../shared/movedFiles').FolderMove | null>
  /** They are gone: not told about again */
  movedFilesDismiss: (
    owner: import('../shared/movedFiles').FileOwner,
    paths: string[]
  ) => Promise<void>
  movedFilesList: (
    owner: import('../shared/movedFiles').FileOwner
  ) => Promise<import('../shared/movedFiles').FolderMove[]>
  movedFilesRestore: (id: string) => Promise<void>
  policyClientsMissing: () => Promise<import('../shared/policyClients').PolicyWithoutClient[]>
  /** The policies that were changed: one that got a client meanwhile is left as it is */
  policyClientsSet: (
    changes: import('../shared/policyClients').PolicyClientChange[]
  ) => Promise<string[]>
  getEntityHistory: (entityId: string) => Promise<import('../shared/types').ActivityLogEntry[]>
  getEntityNotes: (entityId: string) => Promise<import('../shared/types').EntityNote[]>
  addEntityNote: (entityId: string, note: string) => Promise<import('../shared/types').EntityNote>
  deleteEntityNote: (noteId: string) => Promise<void>
  /** Quotation currency + every currency of the quotation still on the old one */
  updateQuotationCurrency: (
    id: string,
    from: string,
    to: string
  ) => Promise<{ changed: number; kept: number }>
  // Wiki
  wikiList: () => Promise<import('../shared/types').WikiTopicSummary[]>
  wikiListDeleted: () => Promise<import('../shared/types').WikiTopicSummary[]>
  wikiSearch: (query: string) => Promise<import('../shared/types').WikiSearchHit[]>
  wikiGet: (id: string) => Promise<import('../shared/types').WikiTopic | null>
  wikiSaveTopic: (
    input: import('../shared/types').WikiTopicInput
  ) => Promise<import('../shared/types').WikiSaveResult>
  wikiDeleteTopic: (id: string) => Promise<void>
  wikiRestoreTopic: (id: string) => Promise<import('../shared/types').WikiTopic | null>
  wikiVersions: (topicId: string) => Promise<import('../shared/types').WikiVersion[]>
  wikiRestoreVersion: (versionId: string) => Promise<import('../shared/types').WikiTopic>
  wikiAttachments: (topicId: string) => Promise<import('../shared/types').WikiAttachment[]>
  /** No paths = pick files; files stay where they are */
  wikiAddAttachments: (
    topicId: string,
    paths?: string[]
  ) => Promise<import('../shared/types').WikiAttachment[]>
  wikiRemoveAttachment: (id: string) => Promise<void>
  wikiComments: (topicId: string) => Promise<import('../shared/types').WikiComment[]>
  wikiAddComment: (
    topicId: string,
    body: string,
    parentId?: string | null
  ) => Promise<import('../shared/types').WikiComment>
  wikiDeleteComment: (id: string) => Promise<void>
  wikiGetSettings: () => Promise<import('../shared/types').WikiSettings>
  wikiSetSettings: (
    settings: import('../shared/types').WikiSettings
  ) => Promise<import('../shared/types').WikiSettings>
  wikiReadImportFiles: () => Promise<import('../shared/types').WikiImportFile[]>
  wikiImportTopics: (
    items: import('../shared/types').WikiTopicInput[]
  ) => Promise<{ created: number }>
  addEntity: (entity: Omit<Entity, 'id'>) => Promise<Entity>
  updateEntity: (id: string, updates: Partial<Entity>) => Promise<void>
  deleteEntity: (id: string) => Promise<void>
  mergeEntities: (
    sourceId: string,
    targetId: string,
    keepName?: string
  ) => Promise<{ mergedAssuredLinks: number; mergedUBOLinks: number; mergedCustomerLinks: number }>

  // Entity Document Types
  getEntityDocumentTypes: () => Promise<EntityDocumentType[]>
  addEntityDocumentType: (dt: Omit<EntityDocumentType, 'id'>) => Promise<EntityDocumentType>
  updateEntityDocumentType: (id: string, updates: Partial<EntityDocumentType>) => Promise<void>
  deleteEntityDocumentType: (id: string) => Promise<void>

  // Entity Documents
  getEntityDocuments: (entityId?: string) => Promise<EntityDocument[]>
  analyzeEntityDocuments: (scope: EntityType, paths: string[]) => Promise<PaperCandidate[]>
  /** Papers of a vessel's assured: moved to the vessel folder, renamed and linked */
  fileEntityDocuments: (
    vesselId: string,
    folder: string,
    entityId: string,
    items: DocFilingItem[]
  ) => Promise<DocFilingResult[]>
  upsertEntityDocument: (doc: {
    entityId: string
    documentTypeId: string
    filePath: string
    expiryDate?: string
    receivedDate?: string
  }) => Promise<EntityDocument & { renameError?: string }>
  updateEntityDocumentExpiry: (
    entityId: string,
    documentTypeId: string,
    expiryDate: string | null
  ) => Promise<void>
  deleteEntityDocument: (entityId: string, documentTypeId: string) => Promise<void>

  // File Path Resolution
  filePathCanonicalize: (filePath: string) => Promise<string>
  filePathResolve: (filePath: string) => Promise<string>
  filePathGetSettings: () => Promise<{
    localPath: string
    networkPath: string
    isRemoteUser: boolean
  }>
  filePathSetSettings: (settings: {
    localPath: string
    networkPath: string
  }) => Promise<{ success: boolean }>

  // Hot-Update (GitHub-based)
  hotUpdateGetInfo: () => Promise<{
    currentBuild: number
    currentVersion: string
    source: 'asar' | 'hot-update'
    availableBuild: number | null
    updateReady: boolean
  }>
  hotUpdateCheck: () => Promise<{ updated: boolean; version?: HotUpdateVersion; error?: string }>
  hotUpdateClearCache: () => Promise<{ success: boolean }>
  hotUpdateRestart: () => Promise<void>

  // Quotation Registry
  quotationRegistryGetPath: () => Promise<string>
  quotationRegistrySetPath: (path: string) => Promise<{ success: boolean }>
  quotationRegistryBrowse: () => Promise<string | null>

  getAssuredRoles: () => Promise<AssuredRole[]>
  addAssuredRole: (role: Omit<AssuredRole, 'id'>) => Promise<AssuredRole>
  updateAssuredRole: (id: string, updates: Partial<AssuredRole>) => Promise<void>
  deleteAssuredRole: (id: string) => Promise<void>
  reorderAssuredRoles: (orderedIds: string[]) => Promise<void>
  getVesselsByRole: (roleName: string) => Promise<{ id: string; name: string; imoNumber: string }[]>

  getVesselAssureds: (vesselId?: string) => Promise<VesselAssured[]>
  addVesselAssured: (assured: Omit<VesselAssured, 'id'>) => Promise<VesselAssured>
  deleteVesselAssured: (id: string) => Promise<void>
  getVesselAssuredHistory: (vesselId: string) => Promise<VesselAssuredHistory[]>
  removeVesselAssuredWithHistory: (id: string, opts: RemoveAssuredOptions) => Promise<void>
  addVesselAssuredToPolicies: (
    policyIds: string[],
    a: { entityId: string; role: string; fromDate?: string | null }
  ) => Promise<void>
  setVesselPolicyAssureds: (policyId: string, rows: VesselPolicyAssured[]) => Promise<void>
  updateVesselAssuredRole: (id: string, role: string) => Promise<void>

  getEntityUBOs: (assuredEntityId?: string) => Promise<EntityUBO[]>
  addEntityUBO: (ubo: EntityUBO) => Promise<void>
  deleteEntityUBO: (ubo: EntityUBO) => Promise<void>

  // Entity Addresses
  getEntityAddresses: (entityId?: string) => Promise<EntityAddress[]>
  getAllEntityAddresses: () => Promise<EntityAddress[]>
  addEntityAddress: (addr: Omit<EntityAddress, 'id'>) => Promise<EntityAddress>
  updateEntityAddress: (
    id: string,
    updates: Partial<Omit<EntityAddress, 'id' | 'entityId'>>
  ) => Promise<void>
  deleteEntityAddress: (id: string) => Promise<void>
  updateVesselAssuredAddress: (id: string, addressId: string | null) => Promise<void>

  // RBAC
  rbacGetGroups: () => Promise<UserGroup[]>
  rbacAddGroup: (name: string, description?: string) => Promise<UserGroup>
  rbacUpdateGroup: (id: string, name: string, description?: string) => Promise<void>
  rbacDeleteGroup: (id: string) => Promise<void>
  rbacGetGroupPermissions: (groupId: string) => Promise<string[]>
  rbacSetGroupPermissions: (groupId: string, keys: string[]) => Promise<void>
  rbacGetUserGroupIds: (userId: string) => Promise<string[]>
  rbacSetUserGroups: (userId: string, groupIds: string[]) => Promise<void>
  rbacGetUserPermissionOverrides: (
    userId: string
  ) => Promise<{ permissionKey: string; granted: boolean }[]>
  rbacSetUserPermissionOverrides: (
    userId: string,
    overrides: { permissionKey: string; granted: boolean }[]
  ) => Promise<void>
  rbacResolveUserPermissions: (userId: string) => Promise<string[]>
  rbacGetMyPermissions: () => Promise<string[]>

  maintenanceSyncSettings: () => Promise<{ added: number }>

  fsExists: (filePath: string) => Promise<boolean>
  /** Files with these names in a folder and its subfolders: lower-case name -> path */
  fsFindFilesByName: (folder: string, names: string[]) => Promise<Record<string, string>>
  fsExistsMany: (filePaths: string[]) => Promise<boolean[]>
  fsOpen: (filePath: string) => Promise<void>
  getFilePath: (file: File) => string
  getFilePathCanonicalized: (file: File) => Promise<string>

  dialogOpenFile: () => Promise<string | null>
  dialogOpenImageFile: () => Promise<{ filePath: string; fileName: string } | null>
  dialogOpenFileAny: () => Promise<string | null>
  excelImport: (
    filePath: string
  ) => Promise<{ success: boolean; message: string; stats?: ExcelImportStats }>
  dialogOpenFileWord: () => Promise<string | null>
  importDefectsFromWord: (
    surveyId: string,
    filePath: string
  ) => Promise<{ success: boolean; message?: string; count: number; skipped?: number }>

  themeGet: () => Promise<'light' | 'dark' | 'premium' | 'aurora'>
  themeSet: (theme: 'light' | 'dark' | 'premium' | 'aurora') => Promise<void>
  accentGet: () => Promise<string | null>
  accentSet: (color: string | null) => Promise<void>

  windowGetPreferences: () => Promise<{
    width: number
    height: number
    x?: number
    y?: number
  } | null>
  windowSavePreferences: () => Promise<void>

  fileTypesGetSettings: () => Promise<FileTypeSettings>
  fileTypesSetSettings: (settings: FileTypeSettings) => Promise<FileTypeSettings>
  fileTypesValidateFile: (filePath: string) => Promise<{ valid: boolean; reason?: string }>

  checkSanctions: (
    name: string,
    threshold?: number,
    sources?: string[]
  ) => Promise<{
    status: 'CLEARED' | 'MATCH' | 'ERROR' | 'PENDING' | 'POTENTIAL_MATCH'
    matchFound: boolean
    timestamp: string
    matches: SanctionsMatch[]
    /** Why the screening could not run (status ERROR) */
    error?: string
    autoMarkCleanOnCheck?: boolean
  }>

  // Sanctions Data Management
  sanctionsGetStatus: () => Promise<{
    sources: {
      source: string
      updated_at: string
      record_count: number
      status: string
      release_date: string | null
      entityCount: number
    }[]
    totalEntities: number
  }>
  /** One source: its result; no source: one result per list */
  sanctionsRefresh: (source?: string) => Promise<SanctionsRefreshResult | SanctionsRefreshResult[]>
  sanctionsRefreshSource: (source: string) => Promise<SanctionsRefreshResult>

  // SIC List
  sicGetEntities: () => Promise<SicListEntity[]>
  sicGetEntity: (id: number) => Promise<SicListEntity | null>
  sicAddEntity: (entity: SicEntityInput) => Promise<{ id: number }>
  sicUpdateEntity: (id: number, entity: Partial<SicEntityInput>) => Promise<{ success: boolean }>
  sicDeleteEntity: (id: number) => Promise<{ success: boolean }>
  sicImport: (filePath: string) => Promise<{ count: number }>
  sicGetRemarkTemplates: () => Promise<{ label: string; text: string }[]>
  sicSetRemarkTemplates: (
    templates: { label: string; text: string }[]
  ) => Promise<{ success: boolean }>
  sicAddEntities: (entities: SicEntityInput[]) => Promise<{ count: number; ids: number[] }>
  sicGetNameSpellings: () => Promise<Record<string, string>>
  sicLearnNameSpellings: (pairs: Record<string, string>) => Promise<{ success: boolean }>
  sicLetterPick: () => Promise<string[]>
  sicLetterReadPage: (filePath: string, page: number, rotation: number) => Promise<SicLetterPage>

  // Compliance Schedule
  complianceGetScheduleSettings: () => Promise<ComplianceScheduleSettings>
  complianceSetScheduleSettings: (
    settings: ComplianceScheduleSettings
  ) => Promise<{ success: boolean; message?: string }>
  complianceGetCheckLogs: () => Promise<ComplianceCheckLog[]>
  complianceGetCheckResults: (logId?: string, status?: string) => Promise<ComplianceCheckResult[]>
  complianceGetCheckResultsPaginated: (
    params: ComplianceResultQueryParams
  ) => Promise<PaginatedResult<ComplianceCheckResult>>
  complianceGetPendingResults: () => Promise<ComplianceCheckResult[]>
  complianceMarkResultReviewed: (resultId: string) => Promise<void>
  /** note: the reviewer's reason (stored with the result) */
  complianceDecideResult: (
    resultId: string | string[],
    decision: 'sanctioned' | 'cleared',
    note?: string | null
  ) => Promise<{ success: boolean; message?: string }>
  /** A sanctions decision on the subject itself: decides its pending check results (or
   *  remembers the shown entries as cleared) and sets its status */
  complianceDecideSubject: (data: {
    subjectType: 'entity' | 'vessel' | 'name'
    subjectId: string
    decision: 'sanctioned' | 'cleared'
    note?: string | null
    matches?: { source?: string; source_id?: string; names?: string[] }[]
  }) => Promise<{ resultsDecided: number }>
  complianceRunManualCheck: () => Promise<{ success: boolean; message?: string }>
  /** Screens the parties of a quotation / policy / endorsement / receipt (see partyScreening) */
  screeningCreate: (req: {
    trigger: import('../shared/types').ScreeningTrigger
    contextType: import('../shared/types').ScreeningContextType
    contextId: string
    vesselIds?: string[]
    extraParties?: import('../shared/types').ScreeningPartyInput[]
  }) => Promise<import('../shared/types').SanctionsScreening>
  /** A quotation's / policy's parties and their current status, without screening */
  screeningGetStatus: (
    contextType: 'quotation' | 'policy',
    contextId: string
  ) => Promise<import('../shared/types').ScreeningStatus | { error: true; message: string }>
  screeningList: (
    contextType: import('../shared/types').ScreeningContextType,
    contextIds: string[]
  ) => Promise<import('../shared/types').SanctionsScreening[] | { error: true; message: string }>
  screeningGet: (
    id: string
  ) => Promise<
    import('../shared/types').SanctionsScreening | null | { error: true; message: string }
  >
  /** Goes ahead with hits not reviewed yet; reason required, never for a confirmed match */
  screeningSetOverride: (
    id: string,
    reason: string
  ) => Promise<import('../shared/types').SanctionsScreening>
  onComplianceCheckProgress: (
    callback: (data: { current: number; total: number; entityName: string }) => void
  ) => () => void

  // Flag States
  getFlagStates: () => Promise<FlagState[]>
  addFlagState: (flagState: Omit<FlagState, 'id' | 'vesselCount'>) => Promise<FlagState>
  updateFlagState: (id: string, updates: Partial<FlagState>) => Promise<void>
  deleteFlagState: (id: string) => Promise<void>
  getVesselsByFlagState: (
    flagStateId: string
  ) => Promise<{ id: string; name: string; imoNumber: string }[]>

  // Flag State Ports
  flagStateGetPorts: (flagStateId: string) => Promise<FlagStatePort[]>
  flagStateAddPort: (
    flagStateId: string,
    name: string,
    isDefault: boolean
  ) => Promise<FlagStatePort>
  flagStateUpdatePort: (id: string, name: string, isDefault: boolean) => Promise<void>
  flagStateDeletePort: (id: string) => Promise<void>

  // Policy Types
  getPolicyTypes: () => Promise<PolicyType[]>
  addPolicyType: (name: string, code?: string) => Promise<PolicyType>
  updatePolicyType: (id: string, updates: { name?: string; code?: string }) => Promise<void>
  deletePolicyType: (id: string) => Promise<void>
  reorderPolicyTypes: (orderedIds: string[]) => Promise<void>

  // Vessel Policies
  getVesselPolicies: (vesselId: string) => Promise<VesselPolicy[]>
  addVesselPolicy: (vesselId: string, policyTypeId: string) => Promise<VesselPolicy>
  deleteVesselPolicy: (id: string) => Promise<void>

  // Dynamic Address Book
  queryDAB: (criteria: DABQueryCriteria) => Promise<DABResult[]>

  // Surveyors
  getSurveyors: () => Promise<Surveyor[]>
  getSurveyorsPaginated: (params: SurveyorQueryParams) => Promise<PaginatedResult<Surveyor>>
  addSurveyor: (surveyor: Omit<Surveyor, 'id'>) => Promise<Surveyor>
  updateSurveyor: (id: string, updates: Partial<Surveyor>) => Promise<void>
  deleteSurveyor: (id: string) => Promise<void>

  // Condition Surveys
  getConditionSurveys: (vesselId?: string) => Promise<ConditionSurvey[]>
  addConditionSurvey: (survey: Omit<ConditionSurvey, 'id'>) => Promise<ConditionSurvey>
  getApiRequestsWaiting: () => Promise<number | { error: true; message: string }>
  getApiRequests: () => Promise<
    import('../shared/types').ApiRequestItem[] | { error: true; message: string }
  >
  approveApiRequest: (
    id: string,
    checkHash: string,
    sanctions?: Partial<import('../shared/types').Vessel>,
    folder?: string,
    nameChange?: import('../shared/types').VesselNameChange
  ) => Promise<{
    /** A quotation was created: its draft number, and what the app still has to fill */
    quotation?: { id: string; typeCode: string }
    reference?: string
  }>
  openApiRequestFile: (id: string) => Promise<boolean | { error: true; message: string }>
  chooseApiRequestFolder: () => Promise<string | null | { error: true; message: string }>
  rejectApiRequest: (id: string, note: string) => Promise<boolean>
  /** Surveys of a defects Excel; dryRun = only count what would be created / updated */
  importSurveyExcel: (
    file: SurveyImportFile,
    excelPath: string | null,
    dryRun: boolean
  ) => Promise<SurveyImportResult>
  updateConditionSurvey: (id: string, updates: Partial<ConditionSurvey>) => Promise<void>
  deleteConditionSurvey: (id: string) => Promise<void>
  getConditionSurveyTypes: () => Promise<{ id: string; name: string }[]>
  addConditionSurveyType: (name: string) => Promise<{ id: string; name: string }>
  deleteConditionSurveyType: (id: string) => Promise<void>
  /** Renames the type and the surveys that use it */
  renameConditionSurveyType: (id: string, name: string) => Promise<{ surveysUpdated: number }>
  reorderConditionSurveyTypes: (ids: string[]) => Promise<void>
  getSurveyDefects: (surveyId?: string) => Promise<SurveyDefect[]>
  addSurveyDefect: (defect: Omit<SurveyDefect, 'id'>) => Promise<SurveyDefect>
  updateSurveyDefect: (id: string, updates: Partial<SurveyDefect>) => Promise<void>
  deleteSurveyDefect: (id: string) => Promise<void>
  closeDefect: (id: string, closedBy: string, closureNotes?: string) => Promise<void>
  reopenDefect: (id: string, reopenReason?: string) => Promise<void>
  getSurveyAttachments: (surveyId?: string) => Promise<SurveyAttachment[]>
  addSurveyAttachment: (attachment: Omit<SurveyAttachment, 'id'>) => Promise<SurveyAttachment>
  deleteSurveyAttachment: (id: string) => Promise<void>
  defectGetAttachments: (defectId: string) => Promise<
    {
      id: string
      defectId: string
      filePath: string
      fileName: string
      uploadedAt: string
      uploadedBy: string
    }[]
  >
  defectAddAttachment: (data: {
    defectId: string
    filePath: string
    fileName: string
    uploadedBy?: string
  }) => Promise<DefectAttachmentRecord>
  defectDeleteAttachment: (id: string) => Promise<void>
  getOpenDefectsByVessel: () => Promise<OpenDefectRow[]>
  getSurveyHistory: (vesselId: string) => Promise<SurveyHistoryRow[]>
  closeSurvey: (surveyId: string, userId: string) => Promise<void>
  updateConditionSurveyEndorsement: (surveyId: string, issued: boolean) => Promise<void>

  complianceGetDataValidation: () => Promise<{
    rules: Array<{
      id: string
      name: string
      description: string
      category: string
      count: number
      items: Array<{ id: string; name: string; type: string }>
      leftAsIs?: number
    }>
  }>
  /** Data quality: leave one item of a rule as it is / show a rule's left items again */
  complianceDismissDataQuality: (ruleId: string, itemId: string) => Promise<void>
  complianceRestoreDataQuality: (ruleId: string) => Promise<void>

  // Survey Warranties
  surveyWarrantyGetByVessel: (vesselId: string) => Promise<SurveyWarranty[]>
  surveyWarrantyGetAll: () => Promise<SurveyWarranty[]>
  surveyWarrantyGetDueToday: () => Promise<SurveyWarranty[]>
  surveyWarrantyGetEndorsementsDue: () => Promise<EndorsementDueRow[]>
  surveyWarrantyGetUnsentEndorsements: () => Promise<EndorsementDueRow[]>
  surveyWarrantyCreate: (
    data: Omit<SurveyWarranty, 'id' | 'status' | 'createdAt'>
  ) => Promise<SurveyWarranty>
  surveyWarrantyUpdate: (id: string, data: Partial<SurveyWarranty>) => Promise<void>
  surveyWarrantyDelete: (id: string) => Promise<void>
  surveyWarrantyLogReminder: (
    data: Omit<SurveyWarrantyReminder, 'id' | 'createdAt'>
  ) => Promise<SurveyWarrantyReminder>
  surveyWarrantyGetReminders: (warrantyId: string) => Promise<SurveyWarrantyReminder[]>
  surveyWarrantyWaive: (id: string, reason: string) => Promise<void>
  surveyWarrantyCompleteWithSurvey: (
    warrantyId: string,
    completionNotes: string | null,
    userId: string
  ) => Promise<void>

  // P&I Settings
  piGetClauses: () => Promise<PIClause[]>
  piAddClause: (clause: Omit<PIClause, 'id'>) => Promise<PIClause>
  piUpdateClause: (id: string, updates: Partial<PIClause>) => Promise<void>
  /** Which quotation types (pi / fdd, comma-separated) a P&I settings item is offered for */
  piSetItemTypeScope: (
    kind: 'clause' | 'deductible' | 'textDeductible' | 'exclusion' | 'additionalClause',
    id: string,
    scope: string
  ) => Promise<void>
  piDeleteClause: (id: string) => Promise<void>
  piReorderClauses: (orderedIds: string[]) => Promise<void>

  piGetClauseSets: () => Promise<PIClauseSet[]>
  piAddClauseSet: (
    name: string,
    clauseIds: string[],
    descOverrides?: Record<string, string>
  ) => Promise<PIClauseSet>
  piUpdateClauseSet: (
    id: string,
    name: string,
    clauseIds: string[],
    descOverrides?: Record<string, string>
  ) => Promise<void>
  piDeleteClauseSet: (id: string) => Promise<void>

  // Hull settings
  hullGetAgreedValueTexts: () => Promise<HullAgreedValueText[]>
  hullAddAgreedValueText: (
    text: string,
    defaultSelected: boolean,
    section?: string
  ) => Promise<HullAgreedValueText>
  hullUpdateAgreedValueText: (id: string, updates: Partial<HullAgreedValueText>) => Promise<void>
  hullDeleteAgreedValueText: (id: string) => Promise<void>
  hullReorderAgreedValueTexts: (ids: string[]) => Promise<void>

  hullGetClauses: () => Promise<HullClause[]>
  hullAddClause: (
    name: string,
    code: string,
    description?: string,
    conditionSection?: string
  ) => Promise<HullClause>
  hullUpdateClause: (id: string, updates: Partial<HullClause>) => Promise<void>
  hullDeleteClause: (id: string) => Promise<void>
  hullReorderClauses: (ids: string[]) => Promise<void>

  hullGetClauseConditions: (hullClauseId?: string) => Promise<HullClauseCondition[]>
  hullAddClauseCondition: (
    hullClauseId: string,
    conditionNumber: string,
    text: string,
    defaultSelected: boolean,
    conditionSection?: string,
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) => Promise<HullClauseCondition>
  hullUpdateClauseCondition: (id: string, updates: Partial<HullClauseCondition>) => Promise<void>
  hullDeleteClauseCondition: (id: string) => Promise<void>
  hullReorderClauseConditions: (ids: string[]) => Promise<void>

  hullGetAdditionalConditions: () => Promise<HullAdditionalCondition[]>
  hullAddAdditionalCondition: (
    title: string | null,
    text: string,
    defaultSelected: boolean,
    hullClauseIds?: string[],
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) => Promise<HullAdditionalCondition>
  hullUpdateAdditionalCondition: (
    id: string,
    updates: {
      title?: string | null
      text?: string
      defaultSelected?: boolean
      hullClauseIds?: string[]
      hasAmount?: boolean
      amountPlaceholder?: string
    }
  ) => Promise<void>
  hullDeleteAdditionalCondition: (id: string) => Promise<void>
  hullReorderAdditionalConditions: (ids: string[]) => Promise<void>

  hullGetQuotationAgreedValueItems: (qId: string) => Promise<QuotationAgreedValueItem[]>
  hullSetQuotationAgreedValueItems: (
    qId: string,
    items: { hullTextId?: string; text: string; vesselScope?: string[] | null }[]
  ) => Promise<void>
  // P&I Alternatives
  piGetQuotationAlternatives: (qId: string) => Promise<QuotationPIAlternative[]>
  piAddQuotationAlternative: (qId: string, label?: string) => Promise<QuotationPIAlternative>
  piMigrateSharedToAlternative: (qId: string, altId: string) => Promise<void>
  /** Conditions of one alternative copied to another */
  piCopyAlternativeClauses: (qId: string, fromId: string, toId: string) => Promise<void>
  /** Back to a single cover, with the items of the alternative `keepId` */
  piRemoveAlternatives: (qId: string, keepId: string) => Promise<void>
  piUpdateQuotationAlternative: (
    id: string,
    updates: {
      label?: string
      premiumAmount?: number | null
      lolAmount?: number | null
      lolCurrency?: string
    }
  ) => Promise<void>
  piDeleteQuotationAlternative: (id: string) => Promise<void>
  piReorderQuotationAlternatives: (ids: string[]) => Promise<void>
  updateQuotationItemAlternativeId: (
    table: string,
    id: string,
    alternativeId: string | null
  ) => Promise<void>
  // Agreed Value Options
  hullGetAgreedValueOptions: (qId: string) => Promise<QuotationAgreedValueOption[]>
  hullAddAgreedValueOption: (
    qId: string,
    amount: number,
    currency?: string,
    label?: string
  ) => Promise<QuotationAgreedValueOption>
  hullUpdateAgreedValueOption: (
    id: string,
    updates: { label?: string; amount?: number; currency?: string; premiumAmount?: number | null }
  ) => Promise<void>
  hullDeleteAgreedValueOption: (id: string) => Promise<void>
  hullReorderAgreedValueOptions: (ids: string[]) => Promise<void>
  // LOL Options
  lolGetOptions: (qId: string) => Promise<
    {
      id: string
      quotationId: string
      label: string | null
      amount: number
      currency: string
      premiumAmount: number | null
      order: number
    }[]
  >
  lolAddOption: (
    qId: string,
    amount: number,
    currency?: string,
    label?: string
  ) => Promise<{
    id: string
    quotationId: string
    label: string | null
    amount: number
    currency: string
    premiumAmount: number | null
    order: number
  }>
  lolUpdateOption: (
    id: string,
    updates: { label?: string; amount?: number; currency?: string; premiumAmount?: number | null }
  ) => Promise<void>
  lolDeleteOption: (id: string) => Promise<void>
  // Hull Alternatives
  hullGetQuotationAlternatives: (qId: string) => Promise<QuotationHullAlternative[]>
  hullAddQuotationAlternative: (
    qId: string,
    hullClauseId?: string | null,
    label?: string,
    vesselScopeId?: string | null
  ) => Promise<QuotationHullAlternative>
  hullUpdateQuotationAlternative: (
    id: string,
    updates: {
      hullClauseId?: string
      label?: string
      premiumAmount?: number | null
      vesselScopeId?: string | null
      agreedValue?: number | null
      agreedValueCurrency?: string
      includeInShared?: boolean
    }
  ) => Promise<void>
  hullDeleteQuotationAlternative: (id: string) => Promise<void>
  hullReorderQuotationAlternatives: (ids: string[]) => Promise<void>
  hullGetAltVesselPremiums: (
    quotationId: string
  ) => Promise<import('../shared/types').HullAltVesselPremium[]>
  hullSetAltVesselPremium: (
    altId: string,
    vesselId: string,
    amount: number | null
  ) => Promise<number>
  /** Fleet P&I / FD&D quotes: premium of each vessel under each alternative (same shape as hull) */
  piGetAltVesselPremiums: (
    quotationId: string
  ) => Promise<import('../shared/types').HullAltVesselPremium[]>
  /** Returns the alternative's new total (sum of its vessels) */
  piSetAltVesselPremium: (altId: string, vesselId: string, amount: number | null) => Promise<number>
  quotationDiscountGetByQuotation: (
    quotationId: string
  ) => Promise<import('../shared/types').QuotationDiscount[]>
  quotationDiscountAdd: (
    quotationId: string,
    data: Partial<import('../shared/types').QuotationDiscount>
  ) => Promise<import('../shared/types').QuotationDiscount>
  quotationDiscountUpdate: (
    id: string,
    updates: Partial<import('../shared/types').QuotationDiscount>
  ) => Promise<void>
  quotationDiscountDelete: (id: string) => Promise<void>
  quotationDiscountReorder: (ids: string[]) => Promise<void>
  hullGetQuotationHullConditions: (qId: string) => Promise<QuotationHullCondition[]>
  hullSetQuotationHullConditions: (
    qId: string,
    items: {
      hullConditionId: string
      textOverride?: string
      vesselAmounts?: Record<string, number> | null
      vesselScope?: string[] | null
      alternativeId?: string | null
    }[]
  ) => Promise<void>
  hullGetQuotationHullAdditionalConditions: (
    qId: string
  ) => Promise<QuotationHullAdditionalCondition[]>
  hullSetQuotationHullAdditionalConditions: (
    qId: string,
    items: {
      hullAdditionalConditionId: string
      textOverride?: string
      vesselScope?: string[] | null
      alternativeId?: string | null
      amount?: number | null
    }[]
  ) => Promise<void>

  // Custom hull additional conditions (per quotation)
  hullGetQuotationCustomConditions: (qId: string) => Promise<
    {
      id: string
      quotationId: string
      text: string
      title?: string
      order: number
      vesselScope?: string[] | null
      alternativeId?: string | null
    }[]
  >
  hullAddQuotationCustomCondition: (data: {
    quotationId: string
    text: string
    title?: string
    vesselScope?: string[] | null
    alternativeId?: string | null
  }) => Promise<{
    id: string
    quotationId: string
    text: string
    title?: string
    vesselScope?: string[] | null
    alternativeId?: string | null
    order: number
  }>
  hullUpdateQuotationCustomCondition: (
    id: string,
    updates: {
      text?: string
      title?: string
      vesselScope?: string[] | null
      alternativeId?: string | null
    }
  ) => Promise<void>
  hullDeleteQuotationCustomCondition: (id: string) => Promise<void>
  hullReorderQuotationCustomConditions: (
    qId: string,
    ids: (string | { id: string; order: number })[]
  ) => Promise<void>

  warGetConditions: () => Promise<WarCondition[]>
  warAddCondition: (text: string, defaultSelected: boolean) => Promise<WarCondition>
  warUpdateCondition: (id: string, updates: Partial<WarCondition>) => Promise<void>
  warDeleteCondition: (id: string) => Promise<void>
  warReorderConditions: (ids: string[]) => Promise<void>
  warGetQuotationWarConditions: (qId: string) => Promise<QuotationWarCondition[]>
  warSetQuotationWarConditions: (
    qId: string,
    items: { warConditionId: string; textOverride?: string; vesselScope?: string[] | null }[]
  ) => Promise<void>
  warGetSettings: () => Promise<WarSettings>
  warSetSettings: (settings: WarSettings) => Promise<void>

  // Cargo
  cargoGetInstituteClauses: () => Promise<CargoInstituteClause[]>
  cargoAddInstituteClause: (
    name: string,
    code?: string,
    description?: string
  ) => Promise<CargoInstituteClause>
  cargoUpdateInstituteClause: (
    id: string,
    updates: { name?: string; code?: string; description?: string; active?: boolean }
  ) => Promise<void>
  cargoDeleteInstituteClause: (id: string) => Promise<void>
  cargoReorderInstituteClauses: (ids: string[]) => Promise<void>
  cargoGetClauses: (section: string) => Promise<CargoClause[]>
  cargoGetAllClauses: () => Promise<CargoClause[]>
  cargoAddClause: (
    section: string,
    title: string,
    text?: string,
    code?: string,
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) => Promise<CargoClause>
  cargoUpdateClause: (
    id: string,
    updates: {
      title?: string
      text?: string
      code?: string
      active?: boolean
      hasAmount?: boolean
      amountPlaceholder?: string
    }
  ) => Promise<void>
  cargoDeleteClause: (id: string) => Promise<void>
  cargoReorderClauses: (ids: string[]) => Promise<void>
  cargoGetClauseSets: (section?: string) => Promise<CargoClauseSet[]>
  cargoAddClauseSet: (section: string, name: string, clauseIds: string[]) => Promise<CargoClauseSet>
  cargoUpdateClauseSet: (id: string, name: string, clauseIds: string[]) => Promise<void>
  cargoDeleteClauseSet: (id: string) => Promise<void>
  cargoGetQuotationClauses: (qId: string, section: string) => Promise<QuotationCargoClause[]>
  cargoSetQuotationClauses: (
    qId: string,
    section: string,
    items: { cargoClauseId: string; textOverride?: string; amount?: number | null }[]
  ) => Promise<void>
  cargoGetQuotationCustomClauses: (
    qId: string,
    section: string
  ) => Promise<QuotationCargoCustomClause[]>
  cargoAddQuotationCustomClause: (
    qId: string,
    section: string,
    text: string
  ) => Promise<QuotationCargoCustomClause>
  cargoUpdateQuotationCustomClause: (id: string, updates: { text?: string }) => Promise<void>
  cargoDeleteQuotationCustomClause: (id: string) => Promise<void>
  cargoReorderQuotationCustomClauses: (ids: string[]) => Promise<void>

  piGetWarrantyTags: () => Promise<PIWarrantyTag[]>
  piAddWarrantyTag: (name: string) => Promise<PIWarrantyTag>
  piUpdateWarrantyTag: (id: string, name: string) => Promise<void>
  piDeleteWarrantyTag: (id: string) => Promise<void>
  piReorderWarrantyTags: (orderedIds: string[]) => Promise<void>

  piGetWarranties: () => Promise<PIWarranty[]>
  piAddWarranty: (warranty: Omit<PIWarranty, 'id'>) => Promise<PIWarranty>
  piUpdateWarranty: (id: string, updates: Partial<PIWarranty>) => Promise<void>
  piDeleteWarranty: (id: string) => Promise<void>
  piReorderWarranties: (orderedIds: string[]) => Promise<void>

  piGetWarrantySets: () => Promise<PIWarrantySet[]>
  piAddWarrantySet: (
    name: string,
    warrantyIds: string[],
    defaultSelected?: boolean
  ) => Promise<PIWarrantySet>
  piUpdateWarrantySet: (
    id: string,
    name: string,
    warrantyIds: string[],
    defaultSelected?: boolean
  ) => Promise<void>
  piDeleteWarrantySet: (id: string) => Promise<void>

  piGetDeductibles: () => Promise<PIDeductible[]>
  piAddDeductible: (ded: Omit<PIDeductible, 'id'>) => Promise<PIDeductible>
  piUpdateDeductible: (id: string, updates: Partial<PIDeductible>) => Promise<void>
  piDeleteDeductible: (id: string) => Promise<void>
  piReorderDeductibles: (orderedIds: string[]) => Promise<void>

  piGetDeductibleSets: () => Promise<PIDeductibleSet[]>
  piGetDeductibleSetItems: (setId: string) => Promise<PIDeductibleSetItem[]>
  piAddDeductibleSet: (
    name: string,
    items: { deductibleId: string; amount: number; currency: string; secondaryAmount?: number }[]
  ) => Promise<PIDeductibleSet>
  piUpdateDeductibleSet: (
    id: string,
    name: string,
    items: { deductibleId: string; amount: number; currency: string; secondaryAmount?: number }[]
  ) => Promise<void>
  piDeleteDeductibleSet: (id: string) => Promise<void>

  piGetTextDeductibles: () => Promise<PITextDeductible[]>
  piAddTextDeductible: (data: {
    title?: string
    text: string
    defaultIncluded?: boolean
    defaultValues?: Record<string, string | number | null> | null
  }) => Promise<PITextDeductible>
  piUpdateTextDeductible: (
    id: string,
    updates: {
      title?: string
      text?: string
      defaultIncluded?: boolean
      defaultValues?: Record<string, string | number | null> | null
    }
  ) => Promise<void>
  piDeleteTextDeductible: (id: string) => Promise<void>
  piReorderTextDeductibles: (orderedIds: string[]) => Promise<void>

  piGetExclusions: () => Promise<PIExclusion[]>
  piAddExclusion: (exclusion: {
    text: string
    isCargoRelated?: boolean
    vesselTypeIds?: string[]
  }) => Promise<PIExclusion>
  piUpdateExclusion: (
    id: string,
    updates: { text?: string; isCargoRelated?: boolean; vesselTypeIds?: string[] }
  ) => Promise<void>
  piDeleteExclusion: (id: string) => Promise<void>
  piReorderExclusions: (orderedIds: string[]) => Promise<void>

  piGetSubLimitTemplates: () => Promise<PISubLimitTemplate[]>
  piAddSubLimitTemplate: (tmpl: Omit<PISubLimitTemplate, 'id'>) => Promise<PISubLimitTemplate>
  piUpdateSubLimitTemplate: (id: string, updates: Partial<PISubLimitTemplate>) => Promise<void>
  piDeleteSubLimitTemplate: (id: string) => Promise<void>
  piReorderSubLimitTemplates: (orderedIds: string[]) => Promise<void>

  piGetAdditionalClauses: () => Promise<PIAdditionalClause[]>
  piAddAdditionalClause: (
    title: string | null,
    code: string | null,
    text: string
  ) => Promise<PIAdditionalClause>
  piUpdateAdditionalClause: (
    id: string,
    title: string | null,
    code: string | null,
    text: string
  ) => Promise<void>
  piDeleteAdditionalClause: (id: string) => Promise<void>
  piReorderAdditionalClauses: (orderedIds: string[]) => Promise<void>
  piToggleAdditionalClauseDefault: (id: string, defaultSelected: boolean) => Promise<void>
  piGetAdditionalClauseSets: () => Promise<PIAdditionalClauseSet[]>
  piAddAdditionalClauseSet: (
    name: string,
    clauseIds: string[],
    defaultSelected?: boolean
  ) => Promise<PIAdditionalClauseSet>
  piUpdateAdditionalClauseSet: (
    id: string,
    name: string,
    clauseIds: string[],
    defaultSelected?: boolean
  ) => Promise<void>
  piDeleteAdditionalClauseSet: (id: string) => Promise<void>

  piGetTradingExcludedCountries: () => Promise<TradingExcludedCountry[]>
  piAddTradingExcludedCountry: (
    country: Omit<TradingExcludedCountry, 'id'>
  ) => Promise<TradingExcludedCountry>
  piUpdateTradingExcludedCountry: (
    id: string,
    updates: Partial<TradingExcludedCountry>
  ) => Promise<void>
  piDeleteTradingExcludedCountry: (id: string) => Promise<void>

  // Trading Warranty Templates
  piGetTradingWarrantyTemplates: () => Promise<TradingWarrantyTemplate[]>
  piAddTradingWarrantyTemplate: (name: string, text: string) => Promise<TradingWarrantyTemplate>
  piUpdateTradingWarrantyTemplate: (
    id: string,
    updates: Partial<{ name: string; text: string }>
  ) => Promise<void>
  piDeleteTradingWarrantyTemplate: (id: string) => Promise<void>
  piReorderTradingWarrantyTemplates: (ids: string[]) => Promise<void>

  // Trading Custom Texts
  piGetTradingCustomTexts: () => Promise<TradingCustomText[]>
  piAddTradingCustomText: (name: string, text: string) => Promise<TradingCustomText>
  piUpdateTradingCustomText: (
    id: string,
    updates: Partial<{ name: string; text: string }>
  ) => Promise<void>
  piDeleteTradingCustomText: (id: string) => Promise<void>
  piReorderTradingCustomTexts: (ids: string[]) => Promise<void>

  // Generic Settings
  getSetting: (key: string) => Promise<string | null>
  setSetting: (key: string, value: string) => Promise<void>

  // Premium Text Templates (NCB / UPCC)
  premiumGetTextTemplates: (type?: string) => Promise<PremiumTextTemplate[]>
  premiumAddTextTemplate: (data: {
    name: string
    text: string
    type: string
  }) => Promise<PremiumTextTemplate>
  premiumUpdateTextTemplate: (
    id: string,
    updates: Partial<{ name: string; text: string }>
  ) => Promise<void>
  premiumDeleteTextTemplate: (id: string) => Promise<void>
  premiumReorderTextTemplates: (ids: string[]) => Promise<void>
  premiumSetTextTemplateDefault: (id: string, isDefault: boolean) => Promise<void>

  // P&I Section Texts
  piGetSectionTexts: () => Promise<PISectionTexts>
  piSetSectionTexts: (texts: PISectionTexts) => Promise<void>

  // Instalment Defaults & Logo
  piGetInstalmentDefaults: () => Promise<InstalmentDefaults>
  piSetInstalmentDefaults: (defaults: InstalmentDefaults) => Promise<void>
  piGetQuotationLogoPath: () => Promise<string | null>
  piSetQuotationLogoPath: (path: string) => Promise<void>

  // P&I Sanctions Versions
  piGetSanctionsVersions: () => Promise<PISanctionsVersion[]>
  piAddSanctionsVersion: (data: {
    name: string
    key: string
    text: string
  }) => Promise<PISanctionsVersion>
  piUpdateSanctionsVersion: (
    id: string,
    updates: { name?: string; key?: string; text?: string }
  ) => Promise<void>
  piDeleteSanctionsVersion: (id: string) => Promise<void>
  piReorderSanctionsVersions: (orderedIds: string[]) => Promise<void>

  // Vessel Insurance Policies (imported)
  getVesselInsurancePolicies: (vesselId: string) => Promise<VesselInsurancePolicy[]>

  // Classification Societies
  getClassificationSocieties: () => Promise<ClassificationSociety[]>
  addClassificationSociety: (
    cs: Omit<ClassificationSociety, 'id'>
  ) => Promise<ClassificationSociety>
  updateClassificationSociety: (
    id: string,
    updates: Partial<ClassificationSociety>
  ) => Promise<void>
  deleteClassificationSociety: (id: string) => Promise<void>
  reorderClassificationSocieties: (ids: string[]) => Promise<void>
  getVesselClassifications: (vesselId: string) => Promise<VesselClassification[]>
  setVesselClassifications: (vesselId: string, csIds: string[]) => Promise<void>

  // Vessel Types
  getVesselTypes: () => Promise<VesselType[]>
  addVesselType: (vt: Omit<VesselType, 'id'>) => Promise<VesselType>
  updateVesselType: (id: string, updates: Partial<VesselType>) => Promise<void>
  deleteVesselType: (id: string) => Promise<void>
  reorderVesselTypes: (ids: string[]) => Promise<void>

  // Re-import vessel details

  // Vessel Audit Log
  getVesselAuditLog: (vesselId: string) => Promise<VesselAuditEntry[]>

  // Policy Type Characteristics
  getPolicyTypeCharacteristics: (policyTypeId?: string) => Promise<PolicyTypeCharacteristic[]>
  addPolicyTypeCharacteristic: (
    c: Omit<PolicyTypeCharacteristic, 'id'>
  ) => Promise<PolicyTypeCharacteristic>
  updatePolicyTypeCharacteristic: (
    id: string,
    updates: Partial<PolicyTypeCharacteristic>
  ) => Promise<void>
  deletePolicyTypeCharacteristic: (id: string) => Promise<void>
  reorderPolicyTypeCharacteristics: (ids: string[]) => Promise<void>

  // Policy Type Conditions
  getPolicyTypeConditions: (policyTypeId?: string) => Promise<PolicyTypeCondition[]>
  addPolicyTypeCondition: (c: Omit<PolicyTypeCondition, 'id'>) => Promise<PolicyTypeCondition>
  updatePolicyTypeCondition: (id: string, updates: Partial<PolicyTypeCondition>) => Promise<void>
  deletePolicyTypeCondition: (id: string) => Promise<void>

  // Vessel Dynamic Policies
  getVesselDynamicPolicies: (vesselId: string) => Promise<VesselDynamicPolicy[]>
  getAllVesselDynamicPolicies: () => Promise<VesselDynamicPolicy[]>
  addVesselDynamicPolicy: (
    policy: Omit<
      VesselDynamicPolicy,
      | 'id'
      | 'createdAt'
      | 'updatedAt'
      | 'policyTypeName'
      | 'conditionName'
      | 'brokerName'
      | 'values'
    >
  ) => Promise<string>
  updateVesselDynamicPolicy: (id: string, updates: Partial<VesselDynamicPolicy>) => Promise<void>
  /** One policy filled in on a vessel, with the figures its cancellation needs */
  getVesselPolicyForCancel: (id: string) => Promise<SalePolicy>
  /** Resolves the status it had */
  /** Reasons typed for earlier cancellations */
  getCancelReasons: () => Promise<string[]>
  /** What the reinsurer still has to be told of the vessel's war policies */
  /** What a cancellation or a sale changed, and what can go back */
  policyUndoPreview: (target: UndoTarget, sent: Record<string, boolean>) => Promise<UndoPreview>
  policyUndoRestore: (
    target: UndoTarget,
    opts: {
      sent: Record<string, boolean>
      reason: string
      /** Undo in the message right after it: no reason asked */
      quick?: boolean
    }
  ) => Promise<UndoResult>
  policyUndoLastSale: (vesselId: string) => Promise<{ id: string; on: string } | null>
  policyUndoDeleted: (vesselId: string) => Promise<DeletedPolicy[]>
  policyUndoRestoreDeleted: (
    id: string
  ) => Promise<{ vesselId: string; label: string; recordId: string }>
  /** null = no longer waiting: they stay in force */
  setPoliciesWaiting: (ids: string[], waiting: PolicyWaiting | null, note?: string) => Promise<void>
  reinsurerNotices: (vesselId: string) => Promise<ReinsurerNotice[]>
  reinsurerNoticeTold: (id: string, on: string | null) => Promise<void>
  cancelVesselPolicy: (
    id: string,
    data: { effectiveDate: string; reason: string; note: string; waiting?: string[] }
  ) => Promise<void>
  /** All or none; resolves the ids changed (one no longer `from` is left alone) */
  changeVesselPolicyStatuses: (changes: PolicyStatusChange[], undo?: boolean) => Promise<string[]>
  /** One value ('policyNumber' or the id of a field), refused when it is no longer `from` */
  setVesselPolicyField: (
    id: string,
    field: string,
    from: string | number | null,
    to: string | number | null,
    undo?: boolean
  ) => Promise<void>
  deleteVesselDynamicPolicy: (id: string) => Promise<void>
  setVesselDynamicPolicyValues: (
    policyId: string,
    values: Omit<VesselPolicyValue, 'id' | 'policyId' | 'characteristicName' | 'fieldType'>[]
  ) => Promise<void>

  // Policy List
  getPoliciesList: () => Promise<PolicyListRow[]>
  getVesselPolicyRecordsList: () => Promise<VesselPolicyListRow[]>

  // Policy Expiry Alerts
  getExpiredActivePolicies: () => Promise<PolicyExpiryRow[]>
  /** vesselId -> end date annual documents follow (active P&I, else H&M) */
  getVesselPolicyExpiries: () => Promise<Record<string, string>>
  /** vesselId -> active policy types, renewal within 30 days, quotations in progress */
  getVesselBusiness: () => Promise<VesselBusinessMap>
  /** Quotations, policies, active vessel policies and receipts of a customer / broker entity */
  getCustomerOverview: (entityId: string) => Promise<CustomerOverview>
  /** vesselId -> customers / brokers on its active vessel policies */
  getVesselCustomers: () => Promise<VesselCustomerMap>
  getPolicyRenewalsByMonth: (year: number, month: number) => Promise<PolicyRenewalRow[]>
  setQuotationSentDate: (policyId: string, date: string | null) => Promise<void>
  setPolicySentDate: (policyId: string, date: string | null) => Promise<void>
  getHomeTodo: () => Promise<HomeTodo>
  getRenewalPipeline: (dateFrom: string, dateTo: string) => Promise<PolicyRenewalRow[]>

  // Renewal Status Types
  getRenewalStatusTypes: () => Promise<RenewalStatusType[]>
  addRenewalStatusType: (name: string, color: string) => Promise<RenewalStatusType>
  updateRenewalStatusType: (id: string, name: string, color: string) => Promise<void>
  deleteRenewalStatusType: (id: string) => Promise<void>
  /** Returns the two sent dates: the status fills its own when it is empty */
  setRenewalStatusForPolicy: (
    policyId: string,
    statusId: string | null
  ) => Promise<{ quotationSentDate: string | null; policySentDate: string | null }>

  // Policy Renewal Notes
  getPolicyRenewalNotes: (policyId: string, policyNumber: string) => Promise<PolicyRenewalNote[]>
  addPolicyRenewalNote: (
    policyId: string,
    policyNumber: string,
    note: string
  ) => Promise<PolicyRenewalNote>
  deletePolicyRenewalNote: (noteId: string) => Promise<void>

  // Vessel Notes
  getVesselNotes: (vesselId: string) => Promise<VesselNote[]>
  addVesselNote: (vesselId: string, note: string, parentNoteId?: string) => Promise<VesselNote>
  deleteVesselNote: (noteId: string) => Promise<void>

  // Quotation Types
  getQuotationTypes: () => Promise<QuotationType[]>
  addQuotationType: (data: { name: string; code: string }) => Promise<QuotationType>
  updateQuotationType: (id: string, updates: { name?: string; code?: string }) => Promise<void>
  deleteQuotationType: (id: string) => Promise<void>
  reorderQuotationTypes: (ids: string[]) => Promise<void>

  // Quotations
  getQuotations: () => Promise<Quotation[]>
  quotationGetPaginated: (params: {
    page?: number
    pageSize?: number
    search?: string
    status?: string
    typeCode?: string
    createdBy?: string
    dateFrom?: string
    dateTo?: string
    renewalFilter?: string
    viewFilter?: QuotationViewFilter
    registryOnly?: boolean
    groupId?: string
    favoriteIds?: string[]
    sortField?: string
    sortDir?: 'asc' | 'desc'
  }) => Promise<{
    rows: QuotationListRow[]
    total: number
    stats: {
      byStatus: Record<string, number>
      byType: { code: string; name: string; count: number }[]
      total: number
    }
  }>
  /** What became of a quotation: accepted by policies, or lost */
  quotationGetOutcome: (id: string) => Promise<QuotationOutcomeInfo | null>
  /** What changed since the last approval, or since the revision before; null = nothing to compare */
  quotationGetChanges: (id: string) => Promise<QuotationChanges | null>
  /** Marks as lost with a note; null takes it back */
  quotationSetLost: (id: string, notes: string | null) => Promise<void>
  /** The quotations a policy may come from (same vessel and cover, around its start date) */
  policyQuotationCandidates: (of: {
    vesselId: string
    policyTypeId: string
    start: string | null
    policyId?: string | null
  }) => Promise<QuotationCandidates>
  policySetAcceptedQuotation: (policyId: string, quotationId: string | null) => Promise<void>
  quotationGetCreators: () => Promise<{ id: string; name: string }[]>
  quotationGetSavedFilters: () => Promise<QuotationSavedFilter[]>
  quotationSaveFilter: (
    name: string,
    filters: QuotationSavedFilterValues
  ) => Promise<Omit<QuotationSavedFilter, 'order'>>
  quotationDeleteFilter: (id: string) => Promise<void>
  quotationGetFavorites: () => Promise<string[]>
  quotationToggleFavorite: (quotationId: string) => Promise<boolean>
  quotationBulkDelete: (ids: string[]) => Promise<number>

  // Quotation Groups
  quotationGroupGetAll: () => Promise<
    {
      id: string
      name: string
      userId: string | null
      color: string | null
      order: number
      memberCount: number
    }[]
  >
  quotationGroupAdd: (
    name: string,
    userId: string | null,
    color?: string
  ) => Promise<{
    id: string
    name: string
    userId: string | null
    color: string | null
    order: number
    memberCount: number
  }>
  quotationGroupUpdate: (id: string, updates: { name?: string; color?: string }) => Promise<void>
  quotationGroupDelete: (id: string) => Promise<void>
  quotationGroupGetMembers: (groupId: string) => Promise<string[]>
  quotationGroupAddMember: (groupId: string, quotationId: string) => Promise<void>
  quotationGroupRemoveMember: (groupId: string, quotationId: string) => Promise<void>
  quotationGroupBulkAdd: (groupId: string, quotationIds: string[]) => Promise<void>

  vesselGetQuotations: (vesselId: string) => Promise<VesselQuotationRow[]>
  getQuotation: (id: string) => Promise<Quotation | null>
  quotationLock: (
    id: string
  ) => Promise<{ success: boolean; lockedBy?: string; lockedByName?: string }>
  quotationUnlock: (id: string) => Promise<void>
  quotationHeartbeat: (id: string) => Promise<{ success: boolean }>
  /** The user who has it open gets a message; `asked` = who, null when nobody has it any more */
  quotationSendCloseRequest: (id: string) => Promise<{ asked: string | null }>
  /** Asks whoever can do it (a permission, else the administrators) */
  policyGetSigner: () => Promise<import('../shared/requests').DocumentSigner | null>
  helpSendRequest: (req: import('../shared/requests').HelpRequest) => Promise<{ success: true }>
  quotationForceUnlock: (id: string) => Promise<void>
  quotationGetLock: (
    id: string
  ) => Promise<{ lockedBy: string | null; lockedByName: string | null; lockedAt: string | null }>
  addQuotation: (q: Partial<Quotation>) => Promise<Quotation>
  updateQuotation: (id: string, updates: Partial<Quotation>) => Promise<void>
  deleteQuotation: (id: string) => Promise<void>
  restoreQuotation: (id: string) => Promise<void>
  permanentlyDeleteQuotation: (id: string) => Promise<void>
  getDeletedQuotations: () => Promise<DeletedQuotationRow[]>
  getQuotationRevisionCount: (revisionGroupId: string) => Promise<number>
  deleteQuotationGroup: (revisionGroupId: string) => Promise<void>
  /** movePolicies: the quotation's unsigned policies follow the revision */
  createQuotationRevision: (
    sourceId: string,
    opts?: { movePolicies?: boolean }
  ) => Promise<Quotation & { movedPolicies?: number }>
  stripNonSelectedAlternative: (quotationId: string, keepAlternativeId: string) => Promise<void>
  duplicateQuotation: (sourceId: string) => Promise<Quotation>
  copyQuotationSections: (targetId: string, sourceId: string, sections: string[]) => Promise<void>
  getQuotationRevisions: (revisionGroupId: string) => Promise<Quotation[]>
  saveExportSnapshot: (quotationId: string, snapshot: string) => Promise<void>
  clearExportSnapshot: (quotationId: string) => Promise<void>

  // Quotation Sub-Tables
  getQuotationAssureds: (qId: string) => Promise<QuotationAssured[]>
  addQuotationAssured: (data: {
    quotationId: string
    entityId?: string
    name: string
    role?: string
    vesselLabel?: string
    groupId?: string
    order?: number
  }) => Promise<QuotationAssured>
  updateQuotationAssured: (
    id: string,
    updates: {
      name?: string
      role?: string
      vesselLabel?: string
      groupId?: string | null
      order?: number
      addressId?: string | null
      addressText?: string | null
    }
  ) => Promise<void>
  deleteQuotationAssured: (id: string) => Promise<void>
  reorderQuotationAssureds: (ids: string[]) => Promise<void>

  // Quotation Assured Groups
  getQuotationAssuredGroups: (qId: string) => Promise<QuotationAssuredGroup[]>
  addQuotationAssuredGroup: (qId: string, name: string) => Promise<QuotationAssuredGroup>
  updateQuotationAssuredGroup: (id: string, updates: { name?: string }) => Promise<void>
  deleteQuotationAssuredGroup: (id: string) => Promise<void>
  reorderQuotationAssuredGroups: (ids: string[]) => Promise<void>

  getQuotationVessels: (qId: string) => Promise<QuotationVessel[]>
  addQuotationVessel: (data: {
    quotationId: string
    vesselId?: string
    vesselLabel: string
    order: number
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
    agreedValue?: number | null
    ivValue?: number | null
  }) => Promise<QuotationVessel>
  updateQuotationVessel: (id: string, data: Partial<QuotationVessel>) => Promise<void>
  deleteQuotationVessel: (id: string) => Promise<void>
  reorderQuotationVessels: (ids: string[]) => Promise<void>

  getQuotationNewVessel: (qId: string) => Promise<QuotationNewVessel | null>
  upsertQuotationNewVessel: (
    qId: string,
    data: Partial<QuotationNewVessel>
  ) => Promise<QuotationNewVessel>
  deleteQuotationNewVessel: (qId: string) => Promise<void>

  getQuotationSubLimits: (qId: string) => Promise<QuotationSubLimit[]>
  addQuotationSubLimit: (data: {
    quotationId: string
    text: string
    amount: number
    currency: string
  }) => Promise<QuotationSubLimit>
  updateQuotationSubLimit: (
    id: string,
    updates: { text?: string; amount?: number; currency?: string }
  ) => Promise<void>
  deleteQuotationSubLimit: (id: string) => Promise<void>

  getQuotationClauses: (qId: string) => Promise<
    {
      id: string
      piClauseId: string
      vesselScope?: string[] | null
      alternativeId?: string | null
    }[]
  >
  setQuotationClauses: (
    qId: string,
    ids: string[],
    overrides?: Record<string, string>
  ) => Promise<void>
  addQuotationClause: (
    qId: string,
    piClauseId: string,
    alternativeId?: string | null
  ) => Promise<{
    id: string
    quotationId: string
    piClauseId: string
    alternativeId: string | null
  }>
  deleteQuotationClause: (
    qId: string,
    piClauseId: string,
    alternativeId?: string | null
  ) => Promise<void>
  getQuotationClauseOverrides: (qId: string) => Promise<Record<string, string>>
  updateQuotationClauseOverride: (
    qId: string,
    clauseId: string,
    override: string | null,
    alternativeId?: string | null
  ) => Promise<void>

  getQuotationAdditionalClauses: (qId: string) => Promise<
    {
      id: string
      quotationId: string
      piAdditionalClauseId?: string
      customText?: string
      order: number
      vesselScope?: string[] | null
    }[]
  >
  addQuotationAdditionalClause: (data: {
    quotationId: string
    piAdditionalClauseId?: string
    customText?: string
    order?: number
    vesselScope?: string[]
  }) => Promise<{
    id: string
    quotationId: string
    piAdditionalClauseId?: string
    customText?: string
    order?: number
    vesselScope?: string[]
  }>
  deleteQuotationAdditionalClause: (id: string) => Promise<void>

  getQuotationWarranties: (qId: string) => Promise<
    {
      id: string
      piWarrantyId: string
      order: number
      vesselScope?: string[] | null
      alternativeId?: string | null
    }[]
  >
  setQuotationWarranties: (qId: string, ids: string[]) => Promise<void>
  updateQuotationWarrantyVesselScope: (
    qId: string,
    piWarrantyId: string,
    vesselScope: string[] | null
  ) => Promise<void>
  updateQuotationClauseVesselScope: (
    qId: string,
    piClauseId: string,
    vesselScope: string[] | null
  ) => Promise<void>
  getQuotationCustomWarranties: (qId: string) => Promise<QuotationCustomWarranty[]>
  addQuotationCustomWarranty: (data: {
    quotationId: string
    text: string
    order?: number
    vesselScope?: string[]
  }) => Promise<QuotationCustomWarranty>
  updateQuotationCustomWarranty: (
    id: string,
    updates: { text?: string; vesselScope?: string[] | null }
  ) => Promise<void>
  deleteQuotationCustomWarranty: (id: string) => Promise<void>
  reorderQuotationCustomWarranties: (ids: string[]) => Promise<void>

  getQuotationDeductibles: (qId: string) => Promise<QuotationDeductible[]>
  addQuotationDeductible: (data: {
    quotationId: string
    piDeductibleId?: string
    title?: string
    description: string
    amount: number
    currency: string
    secondaryAmount?: number
    secondaryDescription?: string
    order?: number
    vesselScope?: string[]
    vesselAmounts?: Record<string, number> | null
  }) => Promise<QuotationDeductible>
  updateQuotationDeductible: (
    id: string,
    updates: {
      title?: string
      description?: string
      amount?: number
      currency?: string
      secondaryAmount?: number
      secondaryDescription?: string
      vesselScope?: string[] | null
      vesselAmounts?: Record<string, number> | null
    }
  ) => Promise<void>
  deleteQuotationDeductible: (id: string) => Promise<void>
  reorderQuotationDeductibles: (orderedIds: string[]) => Promise<void>

  getQuotationTextDeductibles: (qId: string) => Promise<QuotationTextDeductible[]>
  addQuotationTextDeductible: (data: {
    quotationId: string
    piTextDeductibleId?: string
    title?: string
    text: string
    order?: number
    vesselScope?: string[]
    fieldValues?: Record<string, string | number | null> | null
  }) => Promise<QuotationTextDeductible>
  updateQuotationTextDeductible: (
    id: string,
    updates: {
      title?: string
      text?: string
      vesselScope?: string[] | null
      fieldValues?: Record<string, string | number | null> | null
    }
  ) => Promise<void>
  deleteQuotationTextDeductible: (id: string) => Promise<void>
  reorderQuotationTextDeductibles: (orderedIds: string[]) => Promise<void>

  getQuotationExclusions: (qId: string) => Promise<
    {
      id: string
      quotationId: string
      piExclusionId?: string
      customText?: string
      vesselScope?: string[] | null
    }[]
  >
  setQuotationExclusions: (
    qId: string,
    items: { piExclusionId?: string; customText?: string }[]
  ) => Promise<void>
  addQuotationExclusion: (
    qId: string,
    piExclusionId: string,
    altId?: string | null
  ) => Promise<{
    id: string
    quotationId: string
    piExclusionId: string
    alternativeId: string | null
    order: number
  }>
  deleteQuotationExclusion: (id: string) => Promise<void>
  reorderQuotationExclusions: (ids: string[]) => Promise<void>
  getQuotationCustomExclusions: (qId: string) => Promise<QuotationCustomExclusion[]>
  addQuotationCustomExclusion: (data: {
    quotationId: string
    text: string
    order?: number
  }) => Promise<QuotationCustomExclusion>
  updateQuotationCustomExclusion: (id: string, updates: { text?: string }) => Promise<void>
  deleteQuotationCustomExclusion: (id: string) => Promise<void>
  reorderQuotationCustomExclusions: (ids: string[]) => Promise<void>

  updateQuotationItemVesselScope: (
    table: string,
    id: string,
    vesselScope: string[] | null
  ) => Promise<void>

  getQuotationCustomSections: (qId: string) => Promise<QuotationCustomSection[]>
  addQuotationCustomSection: (data: {
    quotationId: string
    title: string
    text?: string
    order?: number
  }) => Promise<QuotationCustomSection>
  updateQuotationCustomSection: (
    id: string,
    updates: { title?: string; text?: string }
  ) => Promise<void>
  deleteQuotationCustomSection: (id: string) => Promise<void>
  reorderQuotationCustomSections: (ids: string[]) => Promise<void>
  piGetSectionOrderDefaults: () => Promise<string[]>
  piSetSectionOrderDefaults: (order: string[]) => Promise<void>
  piGetSectionOrderDefaultsByType: (typeCode: string) => Promise<string[]>
  piSetSectionOrderDefaultsByType: (typeCode: string, order: string[]) => Promise<void>

  getQuotationExcludedCountries: (qId: string) => Promise<QuotationExcludedCountry[]>
  setQuotationExcludedCountries: (
    qId: string,
    countries: { name: string; listType: string }[]
  ) => Promise<void>

  tradingGetIntros: (
    qId: string
  ) => Promise<
    { id: string; quotationId: string; text: string; vesselScope: string[] | null; order: number }[]
  >
  tradingAddIntro: (data: {
    quotationId: string
    text: string
    vesselScope?: string[] | null
    order?: number
  }) => Promise<{
    id: string
    quotationId: string
    text: string
    vesselScope?: string[] | null
    order?: number
  }>
  tradingUpdateIntro: (
    id: string,
    updates: { text?: string; vesselScope?: string[] | null }
  ) => Promise<void>
  tradingDeleteIntro: (id: string) => Promise<void>

  getPISubjectivities: () => Promise<PISubjectivity[]>
  addPISubjectivity: (data: {
    text: string
    docTypeIds?: string[]
    typeScope?: string
    order?: number
    manualOnly?: boolean
  }) => Promise<PISubjectivity>
  updatePISubjectivity: (
    id: string,
    data: { text: string; docTypeIds?: string[]; typeScope?: string; manualOnly?: boolean }
  ) => Promise<void>
  deletePISubjectivity: (id: string) => Promise<void>
  reorderPISubjectivities: (ids: string[]) => Promise<void>

  getQuotationSubjectivities: (qId: string) => Promise<QuotationSubjectivity[]>
  addQuotationSubjectivity: (data: {
    quotationId: string
    piSubjectivityId?: string
    text: string
    isCustom?: boolean
    isAutoPopulated?: boolean
    order?: number
    vesselScope?: string[]
  }) => Promise<{
    id: string
    quotationId: string
    piSubjectivityId?: string
    text: string
    isCustom?: boolean
    isAutoPopulated?: boolean
    order?: number
    vesselScope?: string[]
  }>
  updateQuotationSubjectivity: (
    id: string,
    data: { text?: string; order?: number; vesselScope?: string[] | null }
  ) => Promise<void>
  deleteQuotationSubjectivity: (id: string) => Promise<void>

  getQuotationInstalments: (qId: string) => Promise<QuotationInstalment[]>
  setQuotationInstalments: (
    qId: string,
    instalments: { instalmentNumber: number; daysFromInception: number }[]
  ) => Promise<void>

  getQuotationInformation: (
    qId: string
  ) => Promise<{ id: string; quotationId: string; text: string; order: number }[]>
  addQuotationInformation: (data: {
    quotationId: string
    text: string
    order?: number
  }) => Promise<{ id: string; quotationId: string; text: string; order?: number }>
  deleteQuotationInformation: (id: string) => Promise<void>

  getQuotationNotes: (qId: string) => Promise<QuotationNote[]>
  addQuotationNote: (data: {
    quotationId: string
    title: string
    content?: string
    order?: number
    parentNoteId?: string
  }) => Promise<QuotationNote>
  updateQuotationNote: (id: string, updates: { title?: string; content?: string }) => Promise<void>
  deleteQuotationNote: (id: string) => Promise<void>

  // Report Settings
  reportSettingsGet: () => Promise<ReportSettings>
  reportSettingsSet: (settings: ReportSettings) => Promise<void>

  getUserSectionAccess: () => Promise<string[]>
  setUserSectionAccess: (sectionIds: string[]) => Promise<void>

  // Survey Warranty Templates (Quotation Settings)
  surveyWarrantyTemplateGetAll: () => Promise<SurveyWarrantyTemplate[]>
  surveyWarrantyTemplateAdd: (text: string, title?: string) => Promise<SurveyWarrantyTemplate>
  surveyWarrantyTemplateUpdate: (id: string, text: string, title?: string) => Promise<void>
  surveyWarrantyTemplateDelete: (id: string) => Promise<void>
  surveyWarrantyTemplateReorder: (ids: string[]) => Promise<void>

  surveyWarrantyTemplateSetGetAll: () => Promise<SurveyWarrantyTemplateSet[]>
  surveyWarrantyTemplateSetAdd: (
    name: string,
    templateIds: string[]
  ) => Promise<SurveyWarrantyTemplateSet>
  surveyWarrantyTemplateSetUpdate: (
    id: string,
    name: string,
    templateIds: string[]
  ) => Promise<void>
  surveyWarrantyTemplateSetDelete: (id: string) => Promise<void>

  quotationSurveyWarrantyGetAll: (quotationId: string) => Promise<QuotationSurveyWarranty[]>
  quotationSurveyWarrantySet: (
    quotationId: string,
    items: QuotationSurveyWarranty[]
  ) => Promise<void>
  quotationSurveyWarrantyAdd: (
    data: Partial<QuotationSurveyWarranty>
  ) => Promise<QuotationSurveyWarranty>
  quotationSurveyWarrantyUpdate: (
    id: string,
    data: Partial<QuotationSurveyWarranty>
  ) => Promise<void>
  quotationSurveyWarrantyDelete: (id: string) => Promise<void>

  // Database Backup & Restore
  dbBackup: () => Promise<{
    success: boolean
    filePath?: string
    message?: string
    error?: boolean
  }>
  dbRestore: () => Promise<{ success: boolean; message?: string; error?: boolean }>
  dbGetLastBackupDate: () => Promise<string | null>

  // Auto-Update
  updateCheckForUpdates: () => Promise<void>
  updateQuitAndInstall: () => Promise<void>
  updateGetCurrentVersion: () => Promise<string>
  /** A failed GitHub fetch resolves with the error value (read channel) */
  updateGetChangelogs: () => Promise<Changelog[] | { error: true; message: string }>

  vesselGetFilePaths: (
    vesselId: string
  ) => Promise<{ id: string; source: string; filePath: string; label: string }[]>
  vesselRemapFilePaths: (remaps: { source: string; id: string; newPath: string }[]) => Promise<void>
  entityGetFilePaths: (
    entityId: string
  ) => Promise<{ id: string; source: string; filePath: string; label: string }[]>
  entityRemapFilePaths: (remaps: { source: string; id: string; newPath: string }[]) => Promise<void>
  /** Folder picker; `defaultPath` = the folder it opens in */
  dialogOpenFolder: (defaultPath?: string) => Promise<string | null>
  dialogLocateFile: () => Promise<string | null>
  /** Opens the Windows print dialog for a page (plain HTML + CSS, no scripts) */
  printHtml: (html: string, title?: string) => Promise<{ printed: boolean }>
  shellShowItemInFolder: (filePath: string) => Promise<void>
  warBreachSave: (record: WarBreachRecordInput) => Promise<{ id: string }>
  warBreachGetAll: () => Promise<WarBreachRecord[]>
  warBreachDelete: (id: string) => Promise<void>
  sanctionsReportSave: (
    data: import('../shared/types').SanctionsReportCheckInput
  ) => Promise<{ id: string }>
  sanctionsReportList: () => Promise<import('../shared/types').SanctionsReportCheck[]>
  receiptList: () => Promise<import('../shared/types').Receipt[]>
  receiptListByVessel: (vesselId: string) => Promise<import('../shared/types').Receipt[]>
  /** Receipts naming each policy (policy document id or policy number) */
  receiptSummaries: (keys: string[]) => Promise<import('../shared/types').ReceiptPolicySummary[]>
  receiptGet: (id: string) => Promise<import('../shared/types').Receipt | null>
  receiptNextNumber: (year?: number) => Promise<{ serial: number; year: number; number: string }>
  receiptCreate: (
    data: import('../shared/types').ReceiptInput
  ) => Promise<import('../shared/types').Receipt>
  receiptUpdate: (
    id: string,
    data: Partial<import('../shared/types').ReceiptInput>
  ) => Promise<import('../shared/types').Receipt>
  receiptDelete: (id: string) => Promise<{ success: boolean }>
  receiptGetSettings: () => Promise<import('../shared/types').ReceiptSettings>
  receiptSetSettings: (
    settings: import('../shared/types').ReceiptSettings
  ) => Promise<{ success: boolean }>
  analyticsGetPresets: () => Promise<import('../shared/types').AnalyticsPreset[]>
  analyticsAddPreset: (
    name: string,
    filters: AnalyticsFilters
  ) => Promise<import('../shared/types').AnalyticsPreset>
  analyticsUpdatePreset: (id: string, name: string, filters: AnalyticsFilters) => Promise<void>
  analyticsDeletePreset: (id: string) => Promise<void>
  analyticsGetData: (
    filters: AnalyticsFilters
  ) => Promise<{ vessels: AnalyticsVesselRow[]; policyCoverage: AnalyticsPolicyCoverage[] }>
  activityGetLog: (
    filters: import('../shared/types').ActivityLogFilters
  ) => Promise<
    import('../shared/types').PaginatedResult<import('../shared/types').ActivityLogEntry>
  >
  activityLog: (entry: {
    action: string
    module: string
    entityType?: string
    entityId?: string
    entityName?: string
    details?: string
  }) => Promise<void>
  activityFindRecord: (id: string) => Promise<RecordTarget | null>
  activityGetDistinctModules: () => Promise<string[]>
  activityGetDistinctActions: () => Promise<string[]>
  activityGetDistinctUsers: () => Promise<{ id: string; username: string }[]>
  activityGetRetention: () => Promise<number>
  activitySetRetention: (days: number) => Promise<{ deleted: number }>
  activityCleanup: () => Promise<{ deleted: number }>
  activityGetCount: () => Promise<number>
  updateSanctionsThreshold: (threshold: number) => Promise<void>
  updateUserAppVersion: (version: string) => Promise<void>
  updateUserSidebarState: (sidebarCollapsed: boolean, collapsedGroups: string) => Promise<void>
  onUpdateChecking: (callback: () => void) => () => void
  onUpdateAvailable: (
    callback: (info: {
      version: string
      releaseDate?: string
      releaseName?: string
      releaseNotes?: string
    }) => void
  ) => () => void
  onUpdateNotAvailable: (callback: (info: { version: string }) => void) => () => void
  onUpdateDownloadProgress: (
    callback: (progress: {
      percent: number
      bytesPerSecond: number
      transferred: number
      total: number
    }) => void
  ) => () => void
  onUpdateDownloaded: (
    callback: (info: { version: string; releaseDate?: string }) => void
  ) => () => void
  onUpdateError: (callback: (error: { message: string }) => void) => () => void

  // Email Templates
  emailGetTemplates: (category?: string) => Promise<import('../shared/types').EmailTemplate[]>
  emailAddTemplate: (
    template: Omit<
      import('../shared/types').EmailTemplate,
      'id' | 'order' | 'isSystem' | 'createdBy'
    >
  ) => Promise<import('../shared/types').EmailTemplate>
  emailUpdateTemplate: (
    id: string,
    updates: Partial<{ name: string; subject: string | null; body: string; category: string }>
  ) => Promise<void>
  emailDeleteTemplate: (id: string) => Promise<void>
  emailReorderTemplates: (orderedIds: string[]) => Promise<void>

  // Workflow
  workflowGetSteps: () => Promise<WorkflowStep[]>
  workflowAddStep: (step: {
    name: string
    color: string
    canEdit: boolean
    canExport: boolean
    isLockPoint: boolean
    isInitial: boolean
  }) => Promise<WorkflowStep>
  workflowUpdateStep: (
    id: string,
    updates: Partial<{
      name: string
      color: string
      canEdit: boolean
      canExport: boolean
      isLockPoint: boolean
      isInitial: boolean
    }>
  ) => Promise<void>
  workflowDeleteStep: (id: string) => Promise<{ success: boolean; message?: string }>
  workflowReorderSteps: (orderedIds: string[]) => Promise<void>
  workflowGetTransitions: () => Promise<WorkflowTransition[]>
  workflowAddTransition: (t: {
    fromStepId: string
    toStepId: string
    permissionKey: string | null
    autoCreateRevision: boolean
  }) => Promise<WorkflowTransition>
  workflowUpdateTransition: (
    id: string,
    updates: Partial<{ permissionKey: string | null; autoCreateRevision: boolean }>
  ) => Promise<void>
  workflowDeleteTransition: (id: string) => Promise<void>
  workflowMoveQuotation: (
    quotationId: string,
    toStepId: string,
    comment?: string,
    /** Approving without the register: a number typed by hand, or KEEP_REGISTER_ROW */
    ownNumber?: string
  ) => Promise<{
    success: boolean
    /** The move made a revision, which is the one to open */
    revisionId?: string
  }>
  workflowAssignQuotationNumber: (
    quotationId: string,
    ownNumber?: string
  ) => Promise<{ referenceNumber: string }>
  workflowGetQuotationLog: (quotationId: string) => Promise<QuotationWorkflowLog[]>
  workflowGetReachableSteps: (quotationId: string) => Promise<WorkflowStep[]>

  // Banks
  bankGetAll: () => Promise<{ id: string; name: string; details: string; order: number }[]>
  bankAdd: (
    name: string,
    details: string
  ) => Promise<{ id: string; name: string; details: string; order: number }>
  bankUpdate: (id: string, data: { name: string; details: string }) => Promise<void>
  bankDelete: (id: string) => Promise<void>
  bankReorder: (ids: string[]) => Promise<void>

  // Commission defaults & overrides
  commissionGetDefaults: () => Promise<{ policyTypeId: string; commissionPercent: number }[]>
  commissionSetDefault: (policyTypeId: string, commissionPercent: number) => Promise<void>
  commissionGetOverrides: (entityId?: string) => Promise<
    {
      id: string
      entityId: string
      policyTypeId: string
      commissionPercent: number
      entityName?: string
    }[]
  >
  commissionSetOverride: (
    entityId: string,
    policyTypeId: string,
    commissionPercent: number
  ) => Promise<void>
  commissionDeleteOverride: (entityId: string, policyTypeId: string) => Promise<void>
  commissionResolve: (entityId: string | null, policyTypeId: string) => Promise<number | null>

  // Policy document methods
  policyGetById: (id: string) => Promise<PolicyDocument | null>
  policyGetInstalments: (policyId: string) => Promise<PolicyDocInstalment[]>
  policyGetAddresses: (policyId: string) => Promise<PolicyDocAddress[]>
  /** Pages of the type's default T&C (null = none); a rich-text one is counted from sectionDocx */
  tcPageCount: (typeCode: string, sectionDocx?: number[], id?: string) => Promise<number | null>
  policyGetForQuotation: (quotationId: string) => Promise<QuotationPolicySummary[]>
  policyGetConvertedVesselIds: (quotationId: string) => Promise<string[]>
  policyGetBlueCards: (policyId: string) => Promise<PolicyBlueCard[]>
  policyGetRevisions: (policyNumber: string) => Promise<
    {
      id: string
      policyNumber: string
      revisionNumber: number
      status: string
      createdAt: string
      exportedAt: string | null
      createdByName: string
    }[]
  >
  /** The new cards, together or none; returns their numbers */
  policyIssueBlueCards: (
    policyId: string,
    cards: PolicyBlueCardInput[],
    before?: BlueCardVessel | null
  ) => Promise<string[]>
  policyUpdateBlueCard: (id: string, data: PolicyBlueCardUpdate) => Promise<void>
  /** camelCase policy fields to write (the adapter maps each known key to its column) */
  policyUpdate: (id: string, fields: Record<string, unknown>) => Promise<void>
  /** `own` = typed by the user; without it the register gives the next one */
  policyAssignNumber: (id: string, own?: string) => Promise<{ success: true; policyNumber: string }>
  policyNumberOptions: (id: string) => Promise<import('../shared/policyNumber').PolicyNumberOptions>
  policyRegistryGetPath: () => Promise<string>
  policyRegistrySetPath: (path: string) => Promise<void>
  policyRegistryCheck: (
    path: string
  ) => Promise<import('../shared/policyNumber').PolicyRegisterCheck>
  policyGetCover: (id: string) => Promise<PolicyCoverInfo>
  /** Opens the policy's own cover for changes (made the first time) and returns its id */
  policyChangeCover: (id: string, withIds: string[]) => Promise<string>
  /** Back to the quotation's cover; the changes are dropped */
  policyResetCover: (id: string) => Promise<{ success: true }>
  policyGetReview: (id: string) => Promise<PolicyReview>
  policyApproveReview: (id: string, token: string) => Promise<{ success: true }>
  policySetReviewSkipped: (id: string, reason: string) => Promise<{ success: true }>
  policySignByHand: (id: string) => Promise<{ success: true; policyNumber: string }>
  /** Admin only: a signed policy back to unsigned (reason logged) */
  policyUnlockSigned: (id: string, reason: string) => Promise<{ success: true }>
  policySetInstalments: (
    policyId: string,
    instalments: {
      instalmentNumber: number
      dueDate: string
      premiumAmount: number
      commissionAmount: number
      isNonRefundable: boolean
    }[]
  ) => Promise<void>
  policySetAddresses: (
    policyId: string,
    addresses: { entityId: string; entityName?: string; role: string; addressText: string }[]
  ) => Promise<void>
  policyCreateRevision: (policyId: string) => Promise<string>
  policyDelete: (id: string) => Promise<void>
  policyGetVesselFolders: (vesselIds: string[]) => Promise<Record<string, string>>
  /** `year` = the policy's start year; askYears = December and that year has no folder yet: the
   *  user's answer goes in `chosen` */
  policyPreviewFolder: (
    base: string,
    year: number,
    chosen?: number
  ) => Promise<
    | { folder: string; exists: boolean; askYears: number[] | null }
    | { error: true; message: string }
  >
  policySetExportFolder: (
    policyId: string,
    base: string,
    year: number
  ) => Promise<{ folder: string }>
  policyWriteExportFile: (
    policyId: string,
    data: Uint8Array,
    fileName: string
  ) => Promise<
    | { saved: true; filePath: string }
    | { saved: false; reason: 'none' | 'missing'; folder?: string }
  >
  /** Every file into the policy's folder, or one chosen when it has none (saved: false = closed) */
  policyWriteExportFiles: (
    policyId: string,
    files: { fileName: string; data: Uint8Array }[]
  ) => Promise<{ saved: true; folder: string } | { saved: false }>
  policyOpenFolder: (policyId: string) => Promise<void | { error: true; message: string }>
  policyConvertFromQuotation: (
    quotationId: string,
    options: {
      /** The converter's sanctions check (screening:create, trigger conversion): required */
      screeningId: string
      vesselIds: string[]
      inceptionDate: string
      inceptionTime: string
      expiryDate: string
      expiryTime: string
      timezone: string
      instalments: {
        dueDate: string
        premiumAmount: number
        commissionAmount: number
        isNonRefundable: boolean
      }[]
      commissionPercent: number | null
      bankId: string | null
      showAddresses: boolean
      blueCards: string[]
      selectedAlternativeId?: string | null
      exchangeRate?: number
      selectedLolOptionId?: string | null
      selectedAgreedValueOptionId?: string | null
      premiumAmount?: number | null
      insured?: {
        vesselId: string
        entityId: string
        entityName?: string
        role: string
        addressText: string
        addressLabel?: string
        isNewAddress?: boolean
      }[]
      outstandingPremiumEnabled?: boolean | null
      outstandingPremiumText?: string | null
      nonRefundableType?: 'first_instalment' | 'percentage' | 'none' | null
      nonRefundablePercent?: number | null
      sectionOrder?: string[] | null
      qrEnabled?: boolean
      blueCardInception?: string | null
      blueCardExpiry?: string | null
      blueCardOwners?: Record<string, string>
      selectedSubjectivityIds?: string[] | null
      subjectivityDays?: number | null
      surveyWarrantyTexts?: Record<string, { id: string; text: string }[]> | null
      perVessel?: Record<
        string,
        { premiumAmount: number; instalmentAmounts: number[]; breakdown?: PremiumBreakdown | null }
      > | null
      /** A vessel's own choices over the shared ones (multi-vessel conversion) */
      vesselOverrides?: Record<string, ConversionVesselOverrides> | null
    }
  ) => Promise<ConvertedPolicy[]>
  policyFindActiveForVessel: (vesselId: string, quotationTypeCode: string) => Promise<string | null>
  /** Renew dialog: where each vessel's renewal comes from (main/mysql/renewal.ts) */
  renewalPreview: (req: RenewalRequest) => Promise<RenewalPlan>
  renewalCreate: (req: RenewalRequest) => Promise<{ quotationId: string }>
  policySign: (policyId: string) => Promise<{ success: boolean }>
  policyGetSignature: (policyId: string) => Promise<{
    imageData: number[]
    signedBy: string
    signedAt: string
    signerName: string
  } | null>
  /** Exact exported file of a SIGNED policy (docKey: policy, policy-pdf, da, ca, bc:...) */
  policyGetExportFile: (
    policyId: string,
    docKey: string
  ) => Promise<{ fileName: string; data: Uint8Array } | null>
  /** Stores the file only if the policy is signed; resolves to whether it was stored */
  policySaveExportFile: (
    policyId: string,
    docKey: string,
    fileName: string,
    data: Uint8Array
  ) => Promise<boolean>

  /** The Word policies in the vessel's folder, its two newest years */
  wordPolicyList: (vesselId: string) => Promise<WordPolicyFolder>
  wordPolicyRead: (
    vesselId: string,
    number: string
  ) => Promise<{ files: WordFile[]; failed: string[] }>
  /** The vessels without a folder, with the one their documents tell; the share searched for the
   *  others; one vessel's folder set for its policies and documents, where it has none */
  vesselFoldersList: () => Promise<VesselFolderList>
  vesselFoldersSearch: (
    vesselIds: string[]
  ) => Promise<{ rows: VesselFolderRow[]; complete: boolean }>
  /** false = it had both already */
  vesselFoldersSave: (vesselId: string, dir: string) => Promise<boolean>
  /** Insured companies without an address, by vessel; their address in its Word policies */
  addressesVessels: () => Promise<AddressVessel[]>
  addressesRead: (vesselId: string, entityIds: string[]) => Promise<AddressReading>
  /** `skipped` = those that got an address meanwhile */
  addressesSave: (
    items: { entityId: string; address: string; paper?: string }[]
  ) => Promise<{ saved: number; skipped: number }>
  /** The text of a Word file made by the app */
  wordPolicyText: (data: Uint8Array) => Promise<string>
  /** Replaced ones included, the last one first */
  warDeclarations: (vesselIds: string[]) => Promise<WarDeclaration[]>
  warDeclarationFolder: (
    vesselId: string,
    /** The day the cover starts: it goes in the folder of that year */
    start: string,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<EndorsementFolder>
  warDeclarationIssue: (
    declaration: DeclarationToIssue,
    data: Uint8Array,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<{ id: string; path: string }>
  /** null takes the approval back */
  warDeclarationApprove: (
    id: string,
    approval: { on: string; note: string } | null
  ) => Promise<void>
  /** false = the file is gone */
  warDeclarationOpenFile: (id: string) => Promise<boolean>
  warDeclarationDelete: (id: string) => Promise<void>
  wordPolicyChecks: (vesselId: string) => Promise<WordPolicyCheck[]>
  /** Those saved in Word lately and not signed, with where their check stands */
  wordPolicyStates: (vesselId: string) => Promise<WordCheckState[]>
  wordPolicySaveCheck: (check: WordPolicyCheckToSave) => Promise<string>
  wordPolicyOpenFile: (vesselId: string, name: string) => Promise<void>
  // Policy Endorsements
  /** Every endorsement of a vessel's policy record, its app policy's included */
  /** Blue cards of a policy typed in Word, by its record on the vessel */
  blueCardsOfRecord: (vesselPolicyId: string) => Promise<PolicyBlueCard[]>
  blueCardIssueForRecord: (
    vesselPolicyId: string,
    cards: PolicyBlueCardInput[],
    before?: BlueCardVessel | null
  ) => Promise<{ id: string; number: string }[]>
  /** The paths, in the order given */
  blueCardWriteFiles: (
    files: { id: string; data: Uint8Array }[],
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<string[]>
  /** false = the file is gone, or was not made */
  blueCardOpenFile: (id: string) => Promise<boolean>
  blueCardDelete: (id: string) => Promise<void>
  endorsementOfRecord: (vesselPolicyId: string) => Promise<PolicyEndorsement[]>
  endorsementFolder: (
    vesselPolicyId: string,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<EndorsementFolder>
  /** The ids, in the order given */
  endorsementSaveAll: (list: EndorsementToSave[]) => Promise<string[]>
  /** Its path. Refused until the parties it names passed the sanctions check */
  endorsementWriteFile: (
    id: string,
    /** The endorsement and the advices its premium asks for, saved together */
    files: EndorsementFiles,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<EndorsementWritten>
  /** false = the file is gone. `title` = one of its advices, "Debit Advice" */
  endorsementOpenFile: (id: string, title?: string) => Promise<boolean>
  endorsementList: (policyDocId: string) => Promise<PolicyEndorsement[]>
  endorsementGet: (id: string) => Promise<PolicyEndorsement | null>
  endorsementNextNumber: (policyDocId: string) => Promise<number>
  endorsementCreate: (data: {
    policyDocId: string
    endorsementNumber: number
    effectiveDate: string
    affectsDebitAdvice?: boolean
    isProRata?: boolean
    annualPremium?: number | null
    premiumAmount?: number | null
    premiumCurrency?: string | null
    commissionPercent?: number | null
  }) => Promise<string>
  endorsementUpdate: (id: string, updates: Partial<PolicyEndorsement>) => Promise<void>
  endorsementDelete: (id: string) => Promise<void>
  endorsementGetSections: (endorsementId: string) => Promise<EndorsementSection[]>
  endorsementSetSections: (
    endorsementId: string,
    sections: Array<{
      id?: string
      sectionKey: string
      sectionTitle: string
      content: string
      isEnabled: boolean
      orderIndex: number
    }>
  ) => Promise<void>
  endorsementGetInstalments: (endorsementId: string) => Promise<EndorsementInstalment[]>
  endorsementSetInstalments: (
    endorsementId: string,
    instalments: Array<{
      instalmentNumber: number
      dueDate: string
      premiumAmount: number
      commissionAmount: number
    }>
  ) => Promise<void>
  endorsementCount: (policyDocId: string) => Promise<number>
  endorsementSign: (id: string) => Promise<void>
  endorsementGetTriggerFields: () => Promise<EndorsementTriggerField[]>
  endorsementSetTriggerFields: (fields: EndorsementTriggerField[]) => Promise<void>
  endorsementGetTemplates: () => Promise<EndorsementTemplate[]>
  endorsementAddTemplate: (data: {
    name: string
    sectionKey: string
    content: string
    orderIndex?: number
  }) => Promise<string>
  endorsementUpdateTemplate: (id: string, updates: Partial<EndorsementTemplate>) => Promise<void>
  endorsementDeleteTemplate: (id: string) => Promise<void>
  endorsementReorderTemplates: (ids: string[]) => Promise<void>
  endorsementCancelPolicy: (policyDocId: string, options: PolicyCancelOptions) => Promise<string>

  // Signatures
  signatureGet: () => Promise<{
    id: string
    userId: string
    imageData: number[]
    fileName: string
    uploadedAt: string
  } | null>
  signatureGetForUser: (userId: string) => Promise<{
    id: string
    userId: string
    imageData: number[]
    fileName: string
    uploadedAt: string
  } | null>
  signatureUpload: (imageData: number[], fileName: string) => Promise<string>
  signatureUploadForUser: (userId: string, filePath: string) => Promise<string>
  signatureDelete: () => Promise<void>
  signatureDeleteForUser: (userId: string) => Promise<void>
  signatureGetAll: () => Promise<
    Array<{ id: string; userId: string; fileName: string; uploadedAt: string; username: string }>
  >

  // Notification Groups
  notifGroupGetAll: () => Promise<NotificationGroup[]>
  notifGroupAdd: (name: string, description?: string) => Promise<NotificationGroup>
  notifGroupUpdate: (id: string, name: string, description?: string) => Promise<void>
  notifGroupDelete: (id: string) => Promise<void>
  notifGroupReorder: (ids: string[]) => Promise<void>
  notifGroupGetMembers: (groupId: string) => Promise<{ id: string; username: string }[]>
  notifGroupSetMembers: (groupId: string, userIds: string[]) => Promise<void>
  notifGroupGetSubscriptions: (groupId: string) => Promise<string[]>
  notifGroupSetSubscriptions: (groupId: string, eventTypes: string[]) => Promise<void>

  // Daily Alerts
  dailyAlertsRunNow: () => Promise<{ success: boolean }>
  dailyAlertsGetLastRun: () => Promise<string | null>

  // Notifications
  notificationsGet: (opts?: {
    unreadOnly?: boolean
    limit?: number
    offset?: number
  }) => Promise<{ data: Notification[]; unreadCount: number }>
  notificationsGetUnreadCount: () => Promise<number>
  notificationsMarkRead: (id: string) => Promise<void>
  notificationsMarkAllRead: () => Promise<void>
  notificationsDelete: (id: string) => Promise<void>
  notificationsGetUsernames: () => Promise<{ id: string; username: string }[]>

  // Database Health
  getDatabaseHealth: () => Promise<{
    connected: boolean
    version: string
    databaseSize: string
    tableCount: number
    largestTables: { name: string; rows: number; sizeMB: number }[]
    lastBackup: string | null
  }>

  // Column Preferences
  columnPrefsGet: (pageKey: string) => Promise<string[] | null>
  columnPrefsSet: (pageKey: string, columnIds: string[]) => Promise<void>

  // Bulk Operations
  bulkAssignFleet: (vesselIds: string[], fleetId: string) => Promise<void>
  /** Setting active: `restorePolicyIds` = the inactive policies that become active again */
  bulkSetVesselStatus: (
    vesselIds: string[],
    isActive: boolean,
    restorePolicyIds?: string[]
  ) => Promise<void>
  getInactiveVesselPolicies: (
    vesselIds: string[]
  ) => Promise<import('../shared/types').InactiveVesselPolicy[]>
  bulkDeleteEntities: (entityIds: string[]) => Promise<number>

  // Report Builder
  reportBuilderGetSaved: () => Promise<SavedReport[]>
  reportBuilderSave: (data: {
    id?: string
    name: string
    description?: string | null
    dataSource: string
    config: ReportConfig | ReportSpec
    isShared?: boolean
  }) => Promise<SavedReport | { id: string }>
  reportBuilderDelete: (id: string) => Promise<void>
  reportBuilderData: () => Promise<ReportData | { error: true; message?: string }>
  reportBuilderRun: (dataSource: string, config: ReportConfig) => Promise<ReportResultRow[]>

  /** Save dialog + write. Cancel resolves { saved: false, cancelled: true }; a failed write rejects */
  fileSave: (
    data: Uint8Array,
    defaultName: string
  ) => Promise<{ saved: true; filePath: string } | { saved: false; cancelled: true }>
  // Document Templates
  fileSaveDocx: (
    data: number[],
    defaultName: string
  ) => Promise<{ success: boolean; filePath?: string }>
  docTemplateGetAll: (category?: string) => Promise<DocumentTemplate[]>
  docTemplateGetById: (id: string) => Promise<(DocumentTemplate & { fileData: Buffer }) | null>
  docTemplateAdd: (data: {
    name: string
    description?: string | null
    category: string
    fileName?: string | null
    fileData?: number[] | null
    placeholders?: string[] | null
    body?: string | null
  }) => Promise<DocumentTemplate>
  docTemplateUpdate: (
    id: string,
    data: {
      name?: string
      description?: string | null
      category?: string
      body?: string | null
    }
  ) => Promise<void>
  docTemplateReplaceFile: (
    id: string,
    data: {
      fileName: string
      fileData: number[]
      placeholders: string[] | null
    }
  ) => Promise<void>
  docTemplateDelete: (id: string) => Promise<void>
  docTemplateReorder: (ids: string[]) => Promise<void>
  docTemplateGenerate: (
    templateId: string,
    context: {
      vesselId?: string
      policyId?: string
      entityId?: string
    }
  ) => Promise<{ data: number[]; fileName: string }>

  // Custom Validation Rules
  validationRulesGetAll: () => Promise<CustomValidationRule[]>
  validationRulesAdd: (rule: Omit<CustomValidationRule, 'id'>) => Promise<CustomValidationRule>
  validationRulesUpdate: (id: string, updates: Partial<CustomValidationRule>) => Promise<void>
  validationRulesDelete: (id: string) => Promise<void>
  validationRulesReorder: (ids: string[]) => Promise<void>
  validationRulesRun: () => Promise<
    Array<{
      ruleId: string
      ruleName: string
      severity: string
      count: number
      items: { id: string; name: string }[]
    }>
  >

  // Global Search
  globalSearch: (query: string) => Promise<{
    vessels: Array<{ id: string; name: string; imoNumber: string; isActive: boolean }>
    entities: Array<{ id: string; name: string; type: string }>
    quotations: Array<{
      id: string
      referenceNumber: string
      quotationDate: string
      quotationTypeName: string
      quotationTypeCode: string
    }>
    policies: Array<{
      id: string
      policyNumber: string
      vesselId: string
      vesselName: string
      policyTypeName: string
      status: string
    }>
    wiki?: Array<{ id: string; title: string; category: string }>
  }>

  // Recent Items
  recentItemsGet: () => Promise<RecentItem[]>
  recentItemsAdd: (
    itemType: string,
    itemId: string,
    itemLabel: string,
    itemSublabel?: string
  ) => Promise<void>

  // T&C Templates
  tcGetTemplate: (typeCode: string) => Promise<TcTemplateSummary | null>
  tcGetTemplateFile: (typeCode: string) => Promise<number[] | null>
  tcGetAllTemplates: () => Promise<TcTemplateMeta[]>
  tcListByType: (typeCode: string) => Promise<TcTemplateMeta[]>
  tcGetById: (id: string) => Promise<TcTemplateDetail | null>
  tcGetFileById: (id: string) => Promise<number[] | null>
  tcCreate: (data: {
    typeCode: string
    name: string
    kind: 'html' | 'docx'
    contentHtml?: string | null
    fileData?: number[] | null
    fileName?: string | null
    makeDefault?: boolean
  }) => Promise<TcTemplateDetail | null>
  tcUpdate: (
    id: string,
    updates: {
      name?: string
      contentHtml?: string | null
      fileData?: number[] | null
      fileName?: string | null
    }
  ) => Promise<TcTemplateDetail | null>
  tcSetDefault: (id: string) => Promise<void>
  tcDeleteById: (id: string) => Promise<void>
  convertDocxBufferToPdf: (data: {
    docxData: number[]
    fileName?: string
  }) => Promise<
    { data: number[]; fileName: string; pageCount: number } | { error: true; message: string }
  >

  // File Manager
  fileManagerGetRoot: () => Promise<string | null>
  fileManagerSetRoot: (rootPath: string) => Promise<void>
  fileManagerReadDirectory: (dirPath: string) => Promise<FileNode[]>
  fileManagerReadTree: (dirPath: string, depth?: number) => Promise<FileNode>
  fileManagerMoveFolder: (
    sourcePath: string,
    destParentPath: string
  ) => Promise<{ oldPath: string; newPath: string; remapped: number }>
  fileManagerRenameFolder: (
    folderPath: string,
    newName: string
  ) => Promise<{ oldPath: string; newPath: string; remapped: number }>
  fileManagerCreateFolder: (parentPath: string, name: string) => Promise<string>
  fileManagerExists: (filePath: string) => Promise<boolean>
  fileManagerHealthCheck: () => Promise<
    { table: string; id: string; column: string; path: string; label: string; exists: boolean }[]
  >
  fileManagerOpenInExplorer: (filePath: string) => Promise<void>
  fileManagerOpenFile: (filePath: string) => Promise<void>

  // DOCX-to-PDF Conversion
  convertDocxToPdf: (docxPath: string) => Promise<string>
  convertCountPdfPages: (pdfPath: string) => Promise<number>
  convertMergePdfs: (pdfPaths: string[], outputPath: string) => Promise<string>
  convertSetDocxPageStart: (data: { fileData: number[]; startPage: number }) => Promise<number[]>
  convertBuildPolicyWithTC: (data: {
    policyDocxData: number[]
    tcTypeCode: string
    filePrefix: string
    policyNumber?: string
    policyTypeTitle?: string
    /** Only count the pages (policy + T&C), no merged PDF */
    countOnly?: boolean
    /** Total to print in the T&C footer */
    totalPages?: number
  }) => Promise<{
    data: number[]
    fileName: string
    totalPages: number
    policyPages: number
    tcPages: number
  }>
  /** Pick the signed, scanned policy PDF (remembered by the main process for tcScanAppend) */
  tcScanPick: () => Promise<
    | { canceled: true }
    | { canceled: false; fileName: string; pages: number }
    | { error: true; message: string }
  >
  /** The picked scan followed by the type's T&C, numbered from the page after the scan */
  tcScanAppend: (data: {
    tcTypeCode: string
    filePrefix: string
    policyNumber?: string
    policyTypeTitle?: string
  }) => Promise<
    { data: number[]; scanPages: number; tcPages: number } | { error: true; message: string }
  >

  // Signed scans (a policy made outside the app). Reads may resolve with { error: true, message }
  /** The logged-in user's scan folder */
  scanGetFolder: () => Promise<string | null>
  scanSetFolder: (folder: string | null) => Promise<void>
  /** PDFs in the user's scan folder, newest first */
  scanList: () => Promise<ScanFile[]>
  scanRead: (scan: ScanFile) => Promise<Uint8Array>
  /** The scan with other PDFs behind it; those already added carry their size and time */
  scanReadJoined: (
    scan: ScanFile,
    added: (Pick<ScanAddedFile, 'path'> & Partial<ScanAddedFile>)[]
  ) => Promise<ScanJoined>
  /** Names, folder and T&C for a vessel's policy record */
  scanTarget: (
    vesselPolicyId: string,
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<SignedScanTarget>
  /** The same for a policy that saving the scan will add to the vessel */
  scanNewTarget: (
    policy: { vesselId: string; policyTypeId: string; policyNumber: string },
    chosenFolder?: string | null,
    when?: SignedScanWhen
  ) => Promise<SignedScanTarget>
  /** The printed text of a page (a PNG or JPEG picture) */
  scanReadPage: (image: Uint8Array) => Promise<string>
  /** The files saved for a record, for its email */
  scanSaved: (vesselPolicyId: string) => Promise<SignedScanSaved>
  /** Splits, names, adds the T&C and the new policy records, files all, then removes the scan */
  scanSave: (req: SignedScanRequest) => Promise<SignedScanSaveResult>
  /** Opens a new mail in Outlook with files of each policy's folder attached (never sends) */
  scanCreateEmail: (mail: {
    subject: string
    html: string
    policies: { id: string; files: string[] }[]
  }) => Promise<void>
  /** Opens a filed document; false = it is no longer in the policy's folder */
  scanOpenFile: (vesselPolicyId: string, name: string) => Promise<boolean>
  /** Takes a document that is gone from the folder off the policy's list */
  scanRemoveFile: (vesselPolicyId: string, name: string) => Promise<void>
  scanOpenFolder: (vesselPolicyId: string) => Promise<void>
}

declare global {
  interface Window {
    api: Api
  }
}
