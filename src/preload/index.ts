import { contextBridge, ipcRenderer as electronIpc, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { isSaveActivity, throwsOnError } from './ipcErrorPolicy'
import type { Api } from './index.d'
import type { VesselFolderQuestion } from '../shared/types'

// Thin wrapper over Electron's ipcRenderer: a failed MUTATION ({ error: true, message } from
// safeHandle) rejects instead of resolving, so callers never report a failed save as success.
// Reads and legacy channels resolve with the error value as before (see ipcErrorPolicy.ts).
const ipcRenderer = {
  // T is the result type the window.api declaration (index.d.ts) gives the calling method
  invoke: async <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
    // Saves are announced as plain DOM events (they cross the context isolation; a detail
    // object would not), so pages can show Saving... / Saved / Not saved
    const announce = isSaveActivity(channel)
    if (announce) window.dispatchEvent(new Event('vc-save-start'))
    let failed = false
    try {
      const result: unknown = await electronIpc.invoke(channel, ...args)
      if (result && typeof result === 'object' && 'error' in result && result.error === true) {
        failed = true
        if (throwsOnError(channel)) {
          const message = 'message' in result ? result.message : undefined
          throw new Error(String(message || 'The operation failed'))
        }
      }
      return result as T
    } catch (err) {
      failed = true
      throw err
    } finally {
      if (announce) window.dispatchEvent(new Event(failed ? 'vc-save-error' : 'vc-save-end'))
    }
  },
  on: electronIpc.on.bind(electronIpc),
  removeListener: electronIpc.removeListener.bind(electronIpc)
}

// Custom APIs for renderer
const api: Api = {
  getDocumentTypes: () => ipcRenderer.invoke('db:getDocumentTypes'),
  addDocumentType: (docType) => ipcRenderer.invoke('db:addDocumentType', docType),
  updateDocumentType: (id, updates) => ipcRenderer.invoke('db:updateDocumentType', id, updates),
  deleteDocumentType: (id) => ipcRenderer.invoke('db:deleteDocumentType', id),

  getVesselCustomDocTypes: (vesselId: string) =>
    ipcRenderer.invoke('db:getVesselCustomDocTypes', vesselId),
  addVesselCustomDocType: (docType) => ipcRenderer.invoke('db:addVesselCustomDocType', docType),
  deleteVesselCustomDocType: (id: string) => ipcRenderer.invoke('db:deleteVesselCustomDocType', id),

  getFleets: () => ipcRenderer.invoke('db:getFleets'),
  addFleet: (fleet) => ipcRenderer.invoke('db:addFleet', fleet),
  deleteFleet: (id) => ipcRenderer.invoke('db:deleteFleet', id),

  getVessels: (ids?: string[]) => ipcRenderer.invoke('db:getVessels', ids),
  getVesselsPaginated: (params) => ipcRenderer.invoke('db:getVesselsPaginated', params),
  addVessel: (vessel) => ipcRenderer.invoke('db:addVessel', vessel),
  updateVessel: (id, updates, nameChange) =>
    ipcRenderer.invoke('db:updateVessel', id, updates, nameChange),
  deleteVesselNameHistory: (id) => ipcRenderer.invoke('db:deleteVesselNameHistory', id),
  setVesselNameHistoryDate: (id, date) =>
    ipcRenderer.invoke('db:setVesselNameHistoryDate', id, date),
  applyVesselSale: (vesselId, sale) => ipcRenderer.invoke('db:applyVesselSale', vesselId, sale),
  getVesselSalePolicies: (vesselId) => ipcRenderer.invoke('db:getVesselSalePolicies', vesselId),
  setQuotationVesselLink: (qvId, vesselId) =>
    ipcRenderer.invoke('db:setQuotationVesselLink', qvId, vesselId),
  createVesselFromQuotationVessel: (qvId, imoNumber) =>
    ipcRenderer.invoke('db:createVesselFromQuotationVessel', qvId, imoNumber),
  getLossRecordLookup: (policyNumbers) =>
    ipcRenderer.invoke('db:getLossRecordLookup', policyNumbers),
  getVesselNameHistory: (vesselId) => ipcRenderer.invoke('db:getVesselNameHistory', vesselId),
  deleteVessel: (id) => ipcRenderer.invoke('db:deleteVessel', id),

  getVesselDocuments: (vesselId) => ipcRenderer.invoke('db:getVesselDocuments', vesselId),
  upsertVesselDocument: (doc) => ipcRenderer.invoke('db:upsertVesselDocument', doc),
  settingsItemsUsage: (kind) => ipcRenderer.invoke('settingsItems:usage', kind),
  settingsItemsSetHidden: (kind, id: string, hidden: boolean) =>
    ipcRenderer.invoke('settingsItems:setHidden', kind, id, hidden),
  docFilingStage: (name: string, data: Uint8Array) =>
    ipcRenderer.invoke('docFiling:stage', name, data),
  getVesselFolderIdeas: (q: VesselFolderQuestion) => ipcRenderer.invoke('vessel:folderIdeas', q),
  createVesselFolder: (parent: string, name: string) =>
    ipcRenderer.invoke('vessel:createFolder', parent, name),
  getVesselFolders: (vesselId: string) => ipcRenderer.invoke('vessel:getFolders', vesselId),
  setVesselFolder: (vesselId: string, kind: string, folder: string) =>
    ipcRenderer.invoke('vessel:setFolder', vesselId, kind, folder),
  openVesselFolder: (vesselId: string, kind: string) =>
    ipcRenderer.invoke('vessel:openFolder', vesselId, kind),
  docFilingPlace: (vesselId: string | null, picked: string) =>
    ipcRenderer.invoke('docFiling:place', vesselId, picked),
  docFilingVesselInfo: (vesselId: string) => ipcRenderer.invoke('docFiling:vesselInfo', vesselId),
  docFilingAnalyze: (vesselId: string | null, paths: string[]) =>
    ipcRenderer.invoke('docFiling:analyze', vesselId, paths),
  docFilingReadExpiry: (path: string) => ipcRenderer.invoke('docFiling:readExpiry', path),
  docFilingRead: (path: string) => ipcRenderer.invoke('docFiling:read', path),
  docFilingFile: (vesselId: string, folder: string, items) =>
    ipcRenderer.invoke('docFiling:file', vesselId, folder, items),
  updateVesselDocumentExpiry: (vesselId, docTypeId, expiryDate, docId) =>
    ipcRenderer.invoke('db:updateVesselDocumentExpiry', vesselId, docTypeId, expiryDate, docId),
  updateVesselDocumentReceivedDate: (vesselId, docTypeId, receivedDate, docId) =>
    ipcRenderer.invoke(
      'db:updateVesselDocumentReceivedDate',
      vesselId,
      docTypeId,
      receivedDate,
      docId
    ),
  duplicateVesselDocument: (docId, uploadedBy) =>
    ipcRenderer.invoke('db:duplicateVesselDocument', docId, uploadedBy),
  deleteVesselDocumentById: (docId) => ipcRenderer.invoke('db:deleteVesselDocumentById', docId),
  docHistoryList: (ownerType, ownerIds) =>
    ipcRenderer.invoke('docHistory:list', ownerType, ownerIds),
  docHistoryRestore: (historyId) => ipcRenderer.invoke('docHistory:restore', historyId),

  getEntities: () => ipcRenderer.invoke('db:getEntities'),
  getEntitiesPaginated: (params) => ipcRenderer.invoke('db:getEntitiesPaginated', params),
  getEntityDirectoryStats: () => ipcRenderer.invoke('entities:getStats'),
  deleteUnusedEntities: () => ipcRenderer.invoke('entities:deleteUnused'),
  brokersList: () => ipcRenderer.invoke('brokers:list'),
  brokersCandidates: () => ipcRenderer.invoke('brokers:candidates'),
  brokersVesselsOf: (entityId) => ipcRenderer.invoke('brokers:vesselsOf', entityId),
  brokersMistakes: () => ipcRenderer.invoke('brokers:mistakes'),
  brokersSet: (ids, on) => ipcRenderer.invoke('brokers:set', ids, on),
  brokersSetCustomerType: (changes) => ipcRenderer.invoke('brokers:setCustomerType', changes),
  movedFilesCheck: (owner, again) => ipcRenderer.invoke('movedFiles:check', owner, again),
  movedFilesLookIn: (owner, paths, folder) =>
    ipcRenderer.invoke('movedFiles:lookIn', owner, paths, folder),
  movedFilesApply: (owner, suggestion) => ipcRenderer.invoke('movedFiles:apply', owner, suggestion),
  movedFilesDismiss: (owner, paths) => ipcRenderer.invoke('movedFiles:dismiss', owner, paths),
  movedFilesList: (owner) => ipcRenderer.invoke('movedFiles:list', owner),
  movedFilesRestore: (id) => ipcRenderer.invoke('movedFiles:restore', id),
  policyClientsMissing: () => ipcRenderer.invoke('policyClients:missing'),
  policyClientsSet: (changes) => ipcRenderer.invoke('policyClients:set', changes),
  getEntityHistory: (entityId: string) => ipcRenderer.invoke('entities:getHistory', entityId),
  getEntityNotes: (entityId: string) => ipcRenderer.invoke('entityNotes:get', entityId),
  addEntityNote: (entityId: string, note: string) =>
    ipcRenderer.invoke('entityNotes:add', entityId, note),
  deleteEntityNote: (noteId: string) => ipcRenderer.invoke('entityNotes:delete', noteId),
  updateQuotationCurrency: (id: string, from: string, to: string) =>
    ipcRenderer.invoke('db:updateQuotationCurrency', id, from, to),
  // Wiki
  wikiList: () => ipcRenderer.invoke('wiki:list'),
  wikiListDeleted: () => ipcRenderer.invoke('wiki:listDeleted'),
  wikiSearch: (query: string) => ipcRenderer.invoke('wiki:search', query),
  wikiGet: (id: string) => ipcRenderer.invoke('wiki:get', id),
  wikiSaveTopic: (input: unknown) => ipcRenderer.invoke('wiki:saveTopic', input),
  wikiDeleteTopic: (id: string) => ipcRenderer.invoke('wiki:deleteTopic', id),
  wikiRestoreTopic: (id: string) => ipcRenderer.invoke('wiki:restoreTopic', id),
  wikiVersions: (topicId: string) => ipcRenderer.invoke('wiki:versions', topicId),
  wikiRestoreVersion: (versionId: string) => ipcRenderer.invoke('wiki:restoreVersion', versionId),
  wikiAttachments: (topicId: string) => ipcRenderer.invoke('wiki:attachments', topicId),
  wikiAddAttachments: (topicId: string, paths?: string[]) =>
    ipcRenderer.invoke('wiki:addAttachments', topicId, paths),
  wikiRemoveAttachment: (id: string) => ipcRenderer.invoke('wiki:removeAttachment', id),
  wikiComments: (topicId: string) => ipcRenderer.invoke('wiki:comments', topicId),
  wikiAddComment: (topicId: string, body: string, parentId?: string | null) =>
    ipcRenderer.invoke('wiki:addComment', topicId, body, parentId),
  wikiDeleteComment: (id: string) => ipcRenderer.invoke('wiki:deleteComment', id),
  wikiGetSettings: () => ipcRenderer.invoke('wiki:getSettings'),
  wikiSetSettings: (settings: unknown) => ipcRenderer.invoke('wiki:setSettings', settings),
  wikiReadImportFiles: () => ipcRenderer.invoke('wiki:readImportFiles'),
  wikiImportTopics: (items: unknown[]) => ipcRenderer.invoke('wiki:importTopics', items),
  addEntity: (entity) => ipcRenderer.invoke('db:addEntity', entity),
  updateEntity: (id, updates) => ipcRenderer.invoke('db:updateEntity', id, updates),
  deleteEntity: (id) => ipcRenderer.invoke('db:deleteEntity', id),
  mergeEntities: (sourceId, targetId, keepName?) =>
    ipcRenderer.invoke('db:mergeEntities', sourceId, targetId, keepName),

  // Entity Document Types
  getEntityDocumentTypes: () => ipcRenderer.invoke('entityDocTypes:getAll'),
  addEntityDocumentType: (dt) => ipcRenderer.invoke('entityDocTypes:add', dt),
  updateEntityDocumentType: (id: string, updates) =>
    ipcRenderer.invoke('entityDocTypes:update', id, updates),
  deleteEntityDocumentType: (id: string) => ipcRenderer.invoke('entityDocTypes:delete', id),

  // Entity Documents
  getEntityDocuments: (entityId?: string) =>
    entityId
      ? ipcRenderer.invoke('entityDocs:getByEntity', entityId)
      : ipcRenderer.invoke('entityDocs:getAll'),
  analyzeEntityDocuments: (scope, paths) => ipcRenderer.invoke('entityDocs:analyze', scope, paths),
  fileEntityDocuments: (vesselId, folder, entityId, items) =>
    ipcRenderer.invoke('entityDocs:file', vesselId, folder, entityId, items),
  upsertEntityDocument: (doc) => ipcRenderer.invoke('entityDocs:upsert', doc),
  updateEntityDocumentExpiry: (
    entityId: string,
    documentTypeId: string,
    expiryDate: string | null
  ) => ipcRenderer.invoke('entityDocs:updateExpiry', entityId, documentTypeId, expiryDate),
  deleteEntityDocument: (entityId: string, documentTypeId: string) =>
    ipcRenderer.invoke('entityDocs:delete', entityId, documentTypeId),

  // File Path Resolution
  filePathCanonicalize: (filePath: string) => ipcRenderer.invoke('filePath:canonicalize', filePath),
  filePathResolve: (filePath: string) => ipcRenderer.invoke('filePath:resolve', filePath),
  filePathGetSettings: () => ipcRenderer.invoke('filePath:getSettings'),
  filePathSetSettings: (settings: { localPath: string; networkPath: string }) =>
    ipcRenderer.invoke('filePath:setSettings', settings),

  // Hot-Update (GitHub-based)
  hotUpdateGetInfo: () => ipcRenderer.invoke('hotUpdate:getInfo'),
  hotUpdateCheck: () => ipcRenderer.invoke('hotUpdate:check'),
  hotUpdateClearCache: () => ipcRenderer.invoke('hotUpdate:clearCache'),
  hotUpdateRestart: () => ipcRenderer.invoke('hotUpdate:restart'),

  // Quotation Registry
  quotationRegistryGetPath: () => ipcRenderer.invoke('quotationRegistry:getPath'),
  quotationRegistrySetPath: (path: string) => ipcRenderer.invoke('quotationRegistry:setPath', path),
  quotationRegistryBrowse: () => ipcRenderer.invoke('quotationRegistry:browse'),

  getAssuredRoles: () => ipcRenderer.invoke('db:getAssuredRoles'),
  addAssuredRole: (role) => ipcRenderer.invoke('db:addAssuredRole', role),
  updateAssuredRole: (id, updates) => ipcRenderer.invoke('db:updateAssuredRole', id, updates),
  deleteAssuredRole: (id) => ipcRenderer.invoke('db:deleteAssuredRole', id),
  reorderAssuredRoles: (orderedIds) => ipcRenderer.invoke('db:reorderAssuredRoles', orderedIds),
  getVesselsByRole: (roleName) => ipcRenderer.invoke('db:getVesselsByRole', roleName),

  getVesselAssureds: (vesselId) => ipcRenderer.invoke('db:getVesselAssureds', vesselId),
  addVesselAssured: (assured) => ipcRenderer.invoke('db:addVesselAssured', assured),
  deleteVesselAssured: (id) => ipcRenderer.invoke('db:deleteVesselAssured', id),
  getVesselAssuredHistory: (vesselId) => ipcRenderer.invoke('db:getVesselAssuredHistory', vesselId),
  removeVesselAssuredWithHistory: (id, opts) =>
    ipcRenderer.invoke('db:removeVesselAssuredWithHistory', id, opts),
  addVesselAssuredToPolicies: (policyIds, a) =>
    ipcRenderer.invoke('db:addVesselAssuredToPolicies', policyIds, a),
  setVesselPolicyAssureds: (policyId, rows) =>
    ipcRenderer.invoke('db:setVesselPolicyAssureds', policyId, rows),
  updateVesselAssuredRole: (id, role) => ipcRenderer.invoke('db:updateVesselAssuredRole', id, role),

  getEntityUBOs: (assuredEntityId) => ipcRenderer.invoke('db:getEntityUBOs', assuredEntityId),
  addEntityUBO: (ubo) => ipcRenderer.invoke('db:addEntityUBO', ubo),
  deleteEntityUBO: (ubo) => ipcRenderer.invoke('db:deleteEntityUBO', ubo),

  // Entity Addresses
  getEntityAddresses: (entityId) => ipcRenderer.invoke('entityAddress:getByEntity', entityId),
  getAllEntityAddresses: () => ipcRenderer.invoke('entityAddress:getAll'),
  addEntityAddress: (addr) => ipcRenderer.invoke('entityAddress:add', addr),
  updateEntityAddress: (id, updates) => ipcRenderer.invoke('entityAddress:update', id, updates),
  deleteEntityAddress: (id) => ipcRenderer.invoke('entityAddress:delete', id),
  updateVesselAssuredAddress: (id, addressId) =>
    ipcRenderer.invoke('vesselAssured:updateAddress', id, addressId),

  // RBAC
  rbacGetGroups: () => ipcRenderer.invoke('rbac:getGroups'),
  rbacAddGroup: (name: string, description?: string) =>
    ipcRenderer.invoke('rbac:addGroup', name, description),
  rbacUpdateGroup: (id: string, name: string, description?: string) =>
    ipcRenderer.invoke('rbac:updateGroup', id, name, description),
  rbacDeleteGroup: (id: string) => ipcRenderer.invoke('rbac:deleteGroup', id),
  rbacGetGroupPermissions: (groupId: string) =>
    ipcRenderer.invoke('rbac:getGroupPermissions', groupId),
  rbacSetGroupPermissions: (groupId: string, keys: string[]) =>
    ipcRenderer.invoke('rbac:setGroupPermissions', groupId, keys),
  rbacGetUserGroupIds: (userId: string) => ipcRenderer.invoke('rbac:getUserGroupIds', userId),
  rbacSetUserGroups: (userId: string, groupIds: string[]) =>
    ipcRenderer.invoke('rbac:setUserGroups', userId, groupIds),
  rbacGetUserPermissionOverrides: (userId: string) =>
    ipcRenderer.invoke('rbac:getUserPermissionOverrides', userId),
  rbacSetUserPermissionOverrides: (
    userId: string,
    overrides: { permissionKey: string; granted: boolean }[]
  ) => ipcRenderer.invoke('rbac:setUserPermissionOverrides', userId, overrides),
  rbacResolveUserPermissions: (userId: string) =>
    ipcRenderer.invoke('rbac:resolveUserPermissions', userId),
  rbacGetMyPermissions: () => ipcRenderer.invoke('rbac:getMyPermissions'),

  maintenanceSyncSettings: () => ipcRenderer.invoke('maintenance:syncSettings'),

  fsExists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  fsExistsMany: (filePaths) => ipcRenderer.invoke('fs:existsMany', filePaths),
  fsOpen: (filePath) => ipcRenderer.invoke('fs:open', filePath),
  fsFindFilesByName: (folder: string, names: string[]) =>
    ipcRenderer.invoke('fs:findFilesByName', folder, names),
  getFilePath: (file: File) => webUtils.getPathForFile(file),
  getFilePathCanonicalized: async (file: File) => {
    const raw = webUtils.getPathForFile(file)
    try {
      const canonical = await ipcRenderer.invoke<string>('filePath:canonicalize', raw)
      return canonical || raw
    } catch {
      return raw
    }
  },

  dialogOpenFile: () => ipcRenderer.invoke('dialog:openFile'),
  dialogOpenImageFile: () => ipcRenderer.invoke('dialog:openImageFile'),
  dialogOpenFileAny: () => ipcRenderer.invoke('dialog:openFileAny'),
  excelImport: (filePath) => ipcRenderer.invoke('excel:import', filePath),
  dialogOpenFileWord: () => ipcRenderer.invoke('dialog:openFileWord'),
  importDefectsFromWord: (surveyId, filePath) =>
    ipcRenderer.invoke('word:importDefects', surveyId, filePath),

  // Auth & Setup
  login: (username: string, password: string) =>
    ipcRenderer.invoke('auth:login', { username, password }),
  logout: () => ipcRenderer.invoke('auth:logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    ipcRenderer.invoke('auth:changePassword', { currentPassword, newPassword }),
  getSession: () => ipcRenderer.invoke('auth:getSession'),
  authResetPassword: (username: string, options?: { password?: string; mustChange?: boolean }) =>
    ipcRenderer.invoke('auth:resetPassword', { username, ...options }),
  authIsPasswordResetRequired: () => ipcRenderer.invoke('auth:isPasswordResetRequired'),
  authForceResetPassword: (newPassword: string) =>
    ipcRenderer.invoke('auth:forceResetPassword', newPassword),
  adminForcePasswordResetAll: () => ipcRenderer.invoke('admin:forcePasswordResetAll'),
  adminForcePasswordResetUsers: (userIds: string[]) =>
    ipcRenderer.invoke('admin:forcePasswordResetUsers', userIds),
  authCreateUser: (userData) => ipcRenderer.invoke('auth:createUser', userData),
  getUsers: () => ipcRenderer.invoke('db:getUsers'),
  deleteUser: (id) => ipcRenderer.invoke('db:deleteUser', id),
  updateUser: (userId: string, updates: { username?: string; fullName?: string }) =>
    ipcRenderer.invoke('db:updateUser', userId, updates),
  updateUserRole: (userId: string, role: 'admin' | 'user') =>
    ipcRenderer.invoke('db:updateUserRole', userId, role),

  setupSelectDirectory: () => ipcRenderer.invoke('setup:selectDirectory'),
  setupSelectConfigFile: () => ipcRenderer.invoke('setup:selectConfigFile'),
  setupSaveConfig: (config, directory: string) =>
    ipcRenderer.invoke('setup:saveConfig', { config, directory }),
  setupCheckConnection: () => ipcRenderer.invoke('setup:checkConnection'),
  setupGetConfigPath: () => ipcRenderer.invoke('setup:getConfigPath'),
  setupLoadConfigFromDir: (directory: string) =>
    ipcRenderer.invoke('setup:loadConfigFromDir', directory),
  setupLoadConfigFromFile: (filePath: string) =>
    ipcRenderer.invoke('setup:loadConfigFromFile', filePath),
  setupPreviewConfig: (target: { filePath?: string; directory?: string }) =>
    ipcRenderer.invoke('setup:previewConfig', target),
  // Both return an unsubscribe function (React effects remove their listener on unmount)
  onDbStatus: (callback) => {
    const h = (_: IpcRendererEvent, status: Parameters<typeof callback>[0]): void =>
      callback(status)
    ipcRenderer.on('app:db-status', h)
    return () => ipcRenderer.removeListener('app:db-status', h)
  },
  onHotUpdateAvailable: (callback) => {
    const h = (_: IpcRendererEvent, version: Parameters<typeof callback>[0]): void =>
      callback(version)
    ipcRenderer.on('hotUpdate:available', h)
    return () => ipcRenderer.removeListener('hotUpdate:available', h)
  },

  themeGet: () => ipcRenderer.invoke('theme:get'),
  themeSet: (theme) => ipcRenderer.invoke('theme:set', theme),
  accentGet: () => ipcRenderer.invoke('accent:get'),
  accentSet: (color) => ipcRenderer.invoke('accent:set', color),
  updateSanctionsThreshold: (threshold: number) =>
    ipcRenderer.invoke('users:updateSanctionsThreshold', threshold),
  updateUserAppVersion: (version: string) => ipcRenderer.invoke('users:updateAppVersion', version),
  updateUserSidebarState: (sidebarCollapsed: boolean, collapsedGroups: string) =>
    ipcRenderer.invoke('users:updateSidebarState', sidebarCollapsed, collapsedGroups),

  // Window Preferences
  windowGetPreferences: () => ipcRenderer.invoke('window:getPreferences'),
  windowSavePreferences: () => ipcRenderer.invoke('window:savePreferences'),

  // File Type Settings
  fileTypesGetSettings: () => ipcRenderer.invoke('fileTypes:getSettings'),
  fileTypesSetSettings: (settings) => ipcRenderer.invoke('fileTypes:setSettings', settings),
  fileTypesValidateFile: (filePath) => ipcRenderer.invoke('fileTypes:validateFile', filePath),

  // OFAC/Sanctions Check
  checkSanctions: (name: string, threshold?: number, sources?: string[]) =>
    ipcRenderer.invoke('ofac:checkSanctions', name, threshold, sources),

  // Sanctions Data Management
  sanctionsGetStatus: () => ipcRenderer.invoke('sanctions:getStatus'),
  sanctionsRefresh: (source?: string) => ipcRenderer.invoke('sanctions:refresh', source),
  sanctionsRefreshSource: (source: string) => ipcRenderer.invoke('sanctions:refreshSource', source),

  // SIC List
  sicGetEntities: () => ipcRenderer.invoke('sic:getEntities'),
  sicGetEntity: (id: number) => ipcRenderer.invoke('sic:getEntity', id),
  sicAddEntity: (entity) => ipcRenderer.invoke('sic:addEntity', entity),
  sicUpdateEntity: (id: number, entity) => ipcRenderer.invoke('sic:updateEntity', id, entity),
  sicDeleteEntity: (id: number) => ipcRenderer.invoke('sic:deleteEntity', id),
  sicImport: (filePath: string) => ipcRenderer.invoke('sic:import', filePath),
  sicGetRemarkTemplates: () => ipcRenderer.invoke('sic:getRemarkTemplates'),
  sicSetRemarkTemplates: (templates) => ipcRenderer.invoke('sic:setRemarkTemplates', templates),
  sicAddEntities: (entities: unknown[]) => ipcRenderer.invoke('sic:addEntities', entities),
  sicGetNameSpellings: () => ipcRenderer.invoke('sic:getNameSpellings'),
  sicLearnNameSpellings: (pairs: Record<string, string>) =>
    ipcRenderer.invoke('sic:learnNameSpellings', pairs),
  sicLetterPick: () => ipcRenderer.invoke('sicLetter:pick'),
  sicLetterReadPage: (filePath: string, page: number, rotation: number) =>
    ipcRenderer.invoke('sicLetter:readPage', filePath, page, rotation),

  // Compliance Schedule
  complianceGetScheduleSettings: () => ipcRenderer.invoke('compliance:getScheduleSettings'),
  complianceSetScheduleSettings: (settings) =>
    ipcRenderer.invoke('compliance:setScheduleSettings', settings),
  complianceGetCheckLogs: () => ipcRenderer.invoke('compliance:getCheckLogs'),
  complianceGetCheckResults: (logId?: string, status?: string) =>
    ipcRenderer.invoke('compliance:getCheckResults', logId, status),
  complianceGetCheckResultsPaginated: (params) =>
    ipcRenderer.invoke('compliance:getCheckResultsPaginated', params),
  complianceGetPendingResults: () => ipcRenderer.invoke('compliance:getPendingResults'),
  complianceMarkResultReviewed: (resultId: string) =>
    ipcRenderer.invoke('compliance:markResultReviewed', resultId),
  complianceDecideResult: (
    resultId: string | string[],
    decision: 'sanctioned' | 'cleared',
    note?: string | null
  ) => ipcRenderer.invoke('compliance:decideResult', resultId, decision, note),
  complianceDecideSubject: (data) => ipcRenderer.invoke('compliance:decideSubject', data),
  screeningCreate: (req) => ipcRenderer.invoke('screening:create', req),
  screeningGetStatus: (contextType, contextId) =>
    ipcRenderer.invoke('screening:getStatus', contextType, contextId),
  screeningList: (contextType, contextIds) =>
    ipcRenderer.invoke('screening:list', contextType, contextIds),
  screeningGet: (id) => ipcRenderer.invoke('screening:get', id),
  screeningSetOverride: (id, reason) => ipcRenderer.invoke('screening:setOverride', id, reason),
  complianceRunManualCheck: () => ipcRenderer.invoke('compliance:runManualCheck'),
  onComplianceCheckProgress: (
    callback: (data: { current: number; total: number; entityName: string }) => void
  ) => {
    const handler = (_: IpcRendererEvent, data: Parameters<typeof callback>[0]): void =>
      callback(data)
    ipcRenderer.on('compliance:checkProgress', handler)
    return () => {
      ipcRenderer.removeListener('compliance:checkProgress', handler)
    }
  },

  // Flag States
  getFlagStates: () => ipcRenderer.invoke('db:getFlagStates'),
  addFlagState: (flagState) => ipcRenderer.invoke('db:addFlagState', flagState),
  updateFlagState: (id: string, updates) => ipcRenderer.invoke('db:updateFlagState', id, updates),
  deleteFlagState: (id: string) => ipcRenderer.invoke('db:deleteFlagState', id),
  getVesselsByFlagState: (flagStateId: string) =>
    ipcRenderer.invoke('db:getVesselsByFlagState', flagStateId),

  // Flag State Ports
  flagStateGetPorts: (flagStateId: string) => ipcRenderer.invoke('flagState:getPorts', flagStateId),
  flagStateAddPort: (flagStateId: string, name: string, isDefault: boolean) =>
    ipcRenderer.invoke('flagState:addPort', flagStateId, name, isDefault),
  flagStateUpdatePort: (id: string, name: string, isDefault: boolean) =>
    ipcRenderer.invoke('flagState:updatePort', id, name, isDefault),
  flagStateDeletePort: (id: string) => ipcRenderer.invoke('flagState:deletePort', id),

  // Policy Types
  getPolicyTypes: () => ipcRenderer.invoke('db:getPolicyTypes'),
  addPolicyType: (name: string, code?: string) =>
    ipcRenderer.invoke('db:addPolicyType', name, code),
  updatePolicyType: (id: string, updates) => ipcRenderer.invoke('db:updatePolicyType', id, updates),
  deletePolicyType: (id: string) => ipcRenderer.invoke('db:deletePolicyType', id),
  reorderPolicyTypes: (orderedIds: string[]) =>
    ipcRenderer.invoke('db:reorderPolicyTypes', orderedIds),

  // Vessel Policies
  getVesselPolicies: (vesselId: string) => ipcRenderer.invoke('db:getVesselPolicies', vesselId),
  addVesselPolicy: (vesselId: string, policyTypeId: string) =>
    ipcRenderer.invoke('db:addVesselPolicy', vesselId, policyTypeId),
  deleteVesselPolicy: (id: string) => ipcRenderer.invoke('db:deleteVesselPolicy', id),

  // Dynamic Address Book
  queryDAB: (criteria) => ipcRenderer.invoke('db:queryDAB', criteria),

  // Surveyors
  getSurveyors: () => ipcRenderer.invoke('db:getSurveyors'),
  getSurveyorsPaginated: (params) => ipcRenderer.invoke('db:getSurveyorsPaginated', params),
  addSurveyor: (surveyor) => ipcRenderer.invoke('db:addSurveyor', surveyor),
  updateSurveyor: (id, updates) => ipcRenderer.invoke('db:updateSurveyor', id, updates),
  deleteSurveyor: (id) => ipcRenderer.invoke('db:deleteSurveyor', id),

  // Condition Surveys
  getConditionSurveys: (vesselId) => ipcRenderer.invoke('db:getConditionSurveys', vesselId),
  addConditionSurvey: (survey) => ipcRenderer.invoke('db:addConditionSurvey', survey),
  getApiRequestsWaiting: () => ipcRenderer.invoke('apiRequests:waiting'),
  getApiRequests: () => ipcRenderer.invoke('apiRequests:list'),
  approveApiRequest: (
    id: string,
    checkHash: string,
    sanctions?: Record<string, unknown>,
    folder?: string,
    nameChange?: { kind: 'rename' | 'typo'; date?: string }
  ) => ipcRenderer.invoke('apiRequests:approve', id, checkHash, sanctions, folder, nameChange),
  openApiRequestFile: (id: string) => ipcRenderer.invoke('apiRequests:openFile', id),
  chooseApiRequestFolder: () => ipcRenderer.invoke('apiRequests:chooseFolder'),
  rejectApiRequest: (id: string, note: string) =>
    ipcRenderer.invoke('apiRequests:reject', id, note),
  importSurveyExcel: (file, excelPath, dryRun) =>
    ipcRenderer.invoke('db:importSurveyExcel', file, excelPath, dryRun),
  updateConditionSurvey: (id, updates) =>
    ipcRenderer.invoke('db:updateConditionSurvey', id, updates),
  deleteConditionSurvey: (id) => ipcRenderer.invoke('db:deleteConditionSurvey', id),

  getConditionSurveyTypes: () => ipcRenderer.invoke('db:getConditionSurveyTypes'),
  addConditionSurveyType: (name) => ipcRenderer.invoke('db:addConditionSurveyType', name),
  deleteConditionSurveyType: (id) => ipcRenderer.invoke('db:deleteConditionSurveyType', id),
  renameConditionSurveyType: (id: string, name: string) =>
    ipcRenderer.invoke('db:renameConditionSurveyType', id, name),
  reorderConditionSurveyTypes: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderConditionSurveyTypes', ids),

  getSurveyDefects: (surveyId) => ipcRenderer.invoke('db:getSurveyDefects', surveyId),
  addSurveyDefect: (defect) => ipcRenderer.invoke('db:addSurveyDefect', defect),
  updateSurveyDefect: (id, updates) => ipcRenderer.invoke('db:updateSurveyDefect', id, updates),
  deleteSurveyDefect: (id) => ipcRenderer.invoke('db:deleteSurveyDefect', id),
  closeDefect: (id, closedBy, closureNotes) =>
    ipcRenderer.invoke('db:closeDefect', id, closedBy, closureNotes),
  reopenDefect: (id, reopenReason?) => ipcRenderer.invoke('db:reopenDefect', id, reopenReason),
  getSurveyAttachments: (surveyId) => ipcRenderer.invoke('db:getSurveyAttachments', surveyId),
  addSurveyAttachment: (attachment) => ipcRenderer.invoke('db:addSurveyAttachment', attachment),
  deleteSurveyAttachment: (id) => ipcRenderer.invoke('db:deleteSurveyAttachment', id),
  // Defect attachments
  defectGetAttachments: (defectId: string) => ipcRenderer.invoke('defect:getAttachments', defectId),
  defectAddAttachment: (data) => ipcRenderer.invoke('defect:addAttachment', data),
  defectDeleteAttachment: (id: string) => ipcRenderer.invoke('defect:deleteAttachment', id),
  getOpenDefectsByVessel: () => ipcRenderer.invoke('db:getOpenDefectsByVessel'),
  getSurveyHistory: (vesselId) => ipcRenderer.invoke('db:getSurveyHistory', vesselId),
  closeSurvey: (surveyId, userId) => ipcRenderer.invoke('db:closeSurvey', surveyId, userId),
  updateConditionSurveyEndorsement: (surveyId, issued) =>
    ipcRenderer.invoke('db:updateConditionSurveyEndorsement', surveyId, issued),

  complianceGetDataValidation: () => ipcRenderer.invoke('compliance:getDataValidation'),
  complianceDismissDataQuality: (ruleId: string, itemId: string) =>
    ipcRenderer.invoke('compliance:dismissDataQuality', ruleId, itemId),
  complianceRestoreDataQuality: (ruleId: string) =>
    ipcRenderer.invoke('compliance:restoreDataQuality', ruleId),

  // Survey Warranties
  surveyWarrantyGetByVessel: (vesselId) =>
    ipcRenderer.invoke('survey_warranty:getByVessel', vesselId),
  surveyWarrantyGetAll: () => ipcRenderer.invoke('survey_warranty:getAll'),
  surveyWarrantyGetDueToday: () => ipcRenderer.invoke('survey_warranty:getDueToday'),
  surveyWarrantyGetEndorsementsDue: () => ipcRenderer.invoke('survey_warranty:getEndorsementsDue'),
  surveyWarrantyGetUnsentEndorsements: () =>
    ipcRenderer.invoke('survey_warranty:getUnsentEndorsements'),
  surveyWarrantyCreate: (data) => ipcRenderer.invoke('survey_warranty:create', data),
  surveyWarrantyUpdate: (id, data) => ipcRenderer.invoke('survey_warranty:update', id, data),
  surveyWarrantyDelete: (id) => ipcRenderer.invoke('survey_warranty:delete', id),
  surveyWarrantyLogReminder: (data) => ipcRenderer.invoke('survey_warranty:logReminder', data),
  surveyWarrantyGetReminders: (warrantyId) =>
    ipcRenderer.invoke('survey_warranty:getReminders', warrantyId),
  surveyWarrantyWaive: (id, reason) => ipcRenderer.invoke('survey_warranty:waive', id, reason),
  surveyWarrantyCompleteWithSurvey: (warrantyId, completionNotes, userId) =>
    ipcRenderer.invoke('survey_warranty:completeWithSurvey', warrantyId, completionNotes, userId),

  // Auto-Update
  updateCheckForUpdates: () => ipcRenderer.invoke('update:checkForUpdates'),
  updateQuitAndInstall: () => ipcRenderer.invoke('update:quitAndInstall'),
  updateGetCurrentVersion: () => ipcRenderer.invoke('update:getCurrentVersion'),
  updateGetChangelogs: () => ipcRenderer.invoke('update:getChangelogs'),
  onUpdateChecking: (callback) => {
    const h = (): void => callback()
    ipcRenderer.on('update:checking', h)
    return () => ipcRenderer.removeListener('update:checking', h)
  },
  onUpdateAvailable: (callback) => {
    const h = (_: IpcRendererEvent, info: Parameters<typeof callback>[0]): void => callback(info)
    ipcRenderer.on('update:available', h)
    return () => ipcRenderer.removeListener('update:available', h)
  },
  onUpdateNotAvailable: (callback) => {
    const h = (_: IpcRendererEvent, info: Parameters<typeof callback>[0]): void => callback(info)
    ipcRenderer.on('update:not-available', h)
    return () => ipcRenderer.removeListener('update:not-available', h)
  },
  onUpdateDownloadProgress: (callback) => {
    const h = (_: IpcRendererEvent, progress: Parameters<typeof callback>[0]): void =>
      callback(progress)
    ipcRenderer.on('update:download-progress', h)
    return () => ipcRenderer.removeListener('update:download-progress', h)
  },
  onUpdateDownloaded: (callback) => {
    const h = (_: IpcRendererEvent, info: Parameters<typeof callback>[0]): void => callback(info)
    ipcRenderer.on('update:downloaded', h)
    return () => ipcRenderer.removeListener('update:downloaded', h)
  },
  onUpdateError: (callback) => {
    const h = (_: IpcRendererEvent, error: Parameters<typeof callback>[0]): void => callback(error)
    ipcRenderer.on('update:error', h)
    return () => ipcRenderer.removeListener('update:error', h)
  },

  // P&I Settings
  piGetClauses: () => ipcRenderer.invoke('pi:getClauses'),
  piAddClause: (clause) => ipcRenderer.invoke('pi:addClause', clause),
  piUpdateClause: (id: string, updates) => ipcRenderer.invoke('pi:updateClause', id, updates),
  piSetItemTypeScope: (kind, id: string, scope: string) =>
    ipcRenderer.invoke('pi:setItemTypeScope', kind, id, scope),
  piDeleteClause: (id: string) => ipcRenderer.invoke('pi:deleteClause', id),
  piReorderClauses: (orderedIds: string[]) => ipcRenderer.invoke('pi:reorderClauses', orderedIds),

  piGetClauseSets: () => ipcRenderer.invoke('pi:getClauseSets'),
  piAddClauseSet: (name: string, clauseIds: string[], descOverrides?: Record<string, string>) =>
    ipcRenderer.invoke('pi:addClauseSet', name, clauseIds, descOverrides),
  piUpdateClauseSet: (
    id: string,
    name: string,
    clauseIds: string[],
    descOverrides?: Record<string, string>
  ) => ipcRenderer.invoke('pi:updateClauseSet', id, name, clauseIds, descOverrides),
  piDeleteClauseSet: (id: string) => ipcRenderer.invoke('pi:deleteClauseSet', id),

  // Hull settings
  hullGetAgreedValueTexts: () => ipcRenderer.invoke('hull:getAgreedValueTexts'),
  hullAddAgreedValueText: (text: string, defaultSelected: boolean, section?: string) =>
    ipcRenderer.invoke('hull:addAgreedValueText', text, defaultSelected, section),
  hullUpdateAgreedValueText: (id: string, updates) =>
    ipcRenderer.invoke('hull:updateAgreedValueText', id, updates),
  hullDeleteAgreedValueText: (id: string) => ipcRenderer.invoke('hull:deleteAgreedValueText', id),
  hullReorderAgreedValueTexts: (ids: string[]) =>
    ipcRenderer.invoke('hull:reorderAgreedValueTexts', ids),

  hullGetClauses: () => ipcRenderer.invoke('hull:getClauses'),
  hullAddClause: (name: string, code: string, description?: string, conditionSection?: string) =>
    ipcRenderer.invoke('hull:addClause', name, code, description, conditionSection),
  hullUpdateClause: (id: string, updates) => ipcRenderer.invoke('hull:updateClause', id, updates),
  hullDeleteClause: (id: string) => ipcRenderer.invoke('hull:deleteClause', id),
  hullReorderClauses: (ids: string[]) => ipcRenderer.invoke('hull:reorderClauses', ids),

  hullGetClauseConditions: (hullClauseId?: string) =>
    ipcRenderer.invoke('hull:getClauseConditions', hullClauseId),
  hullAddClauseCondition: (
    hullClauseId: string,
    conditionNumber: string,
    text: string,
    defaultSelected: boolean,
    conditionSection?: string,
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) =>
    ipcRenderer.invoke(
      'hull:addClauseCondition',
      hullClauseId,
      conditionNumber,
      text,
      defaultSelected,
      conditionSection,
      hasAmount,
      amountPlaceholder
    ),
  hullUpdateClauseCondition: (id: string, updates) =>
    ipcRenderer.invoke('hull:updateClauseCondition', id, updates),
  hullDeleteClauseCondition: (id: string) => ipcRenderer.invoke('hull:deleteClauseCondition', id),
  hullReorderClauseConditions: (ids: string[]) =>
    ipcRenderer.invoke('hull:reorderClauseConditions', ids),

  hullGetAdditionalConditions: () => ipcRenderer.invoke('hull:getAdditionalConditions'),
  hullAddAdditionalCondition: (
    title: string | null,
    text: string,
    defaultSelected: boolean,
    hullClauseIds?: string[],
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) =>
    ipcRenderer.invoke(
      'hull:addAdditionalCondition',
      title,
      text,
      defaultSelected,
      hullClauseIds,
      hasAmount,
      amountPlaceholder
    ),
  hullUpdateAdditionalCondition: (id: string, updates) =>
    ipcRenderer.invoke('hull:updateAdditionalCondition', id, updates),
  hullDeleteAdditionalCondition: (id: string) =>
    ipcRenderer.invoke('hull:deleteAdditionalCondition', id),
  hullReorderAdditionalConditions: (ids: string[]) =>
    ipcRenderer.invoke('hull:reorderAdditionalConditions', ids),

  hullGetQuotationAgreedValueItems: (qId: string) =>
    ipcRenderer.invoke('hull:getQuotationAgreedValueItems', qId),
  hullSetQuotationAgreedValueItems: (qId: string, items) =>
    ipcRenderer.invoke('hull:setQuotationAgreedValueItems', qId, items),
  // P&I Alternatives
  piGetQuotationAlternatives: (qId: string) =>
    ipcRenderer.invoke('pi:getQuotationAlternatives', qId),
  piAddQuotationAlternative: (qId: string, label?: string) =>
    ipcRenderer.invoke('pi:addQuotationAlternative', qId, label),
  piMigrateSharedToAlternative: (qId: string, altId: string) =>
    ipcRenderer.invoke('pi:migrateSharedToAlternative', qId, altId),
  piCopyAlternativeClauses: (qId: string, fromId: string, toId: string) =>
    ipcRenderer.invoke('pi:copyAlternativeClauses', qId, fromId, toId),
  piRemoveAlternatives: (qId: string, keepId: string) =>
    ipcRenderer.invoke('pi:removeAlternatives', qId, keepId),
  piUpdateQuotationAlternative: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateQuotationAlternative', id, updates),
  piDeleteQuotationAlternative: (id: string) =>
    ipcRenderer.invoke('pi:deleteQuotationAlternative', id),
  piReorderQuotationAlternatives: (ids: string[]) =>
    ipcRenderer.invoke('pi:reorderQuotationAlternatives', ids),
  updateQuotationItemAlternativeId: (table: string, id: string, alternativeId: string | null) =>
    ipcRenderer.invoke('quotation:updateItemAlternativeId', table, id, alternativeId),
  // Agreed Value Options
  hullGetAgreedValueOptions: (qId: string) => ipcRenderer.invoke('hull:getAgreedValueOptions', qId),
  hullAddAgreedValueOption: (qId: string, amount: number, currency?: string, label?: string) =>
    ipcRenderer.invoke('hull:addAgreedValueOption', qId, amount, currency, label),
  hullUpdateAgreedValueOption: (
    id: string,
    updates: { label?: string; amount?: number; currency?: string; premiumAmount?: number | null }
  ) => ipcRenderer.invoke('hull:updateAgreedValueOption', id, updates),
  hullDeleteAgreedValueOption: (id: string) =>
    ipcRenderer.invoke('hull:deleteAgreedValueOption', id),
  hullReorderAgreedValueOptions: (ids: string[]) =>
    ipcRenderer.invoke('hull:reorderAgreedValueOptions', ids),
  // LOL Options
  lolGetOptions: (qId: string) => ipcRenderer.invoke('lol:getOptions', qId),
  lolAddOption: (qId: string, amount: number, currency?: string, label?: string) =>
    ipcRenderer.invoke('lol:addOption', qId, amount, currency, label),
  lolUpdateOption: (
    id: string,
    updates: { label?: string; amount?: number; currency?: string; premiumAmount?: number | null }
  ) => ipcRenderer.invoke('lol:updateOption', id, updates),
  lolDeleteOption: (id: string) => ipcRenderer.invoke('lol:deleteOption', id),
  // Hull Alternatives
  hullGetQuotationAlternatives: (qId: string) =>
    ipcRenderer.invoke('hull:getQuotationAlternatives', qId),
  hullAddQuotationAlternative: (
    qId: string,
    hullClauseId?: string | null,
    label?: string,
    vesselScopeId?: string | null
  ) => ipcRenderer.invoke('hull:addQuotationAlternative', qId, hullClauseId, label, vesselScopeId),
  hullUpdateQuotationAlternative: (id: string, updates) =>
    ipcRenderer.invoke('hull:updateQuotationAlternative', id, updates),
  hullDeleteQuotationAlternative: (id: string) =>
    ipcRenderer.invoke('hull:deleteQuotationAlternative', id),
  hullReorderQuotationAlternatives: (ids: string[]) =>
    ipcRenderer.invoke('hull:reorderQuotationAlternatives', ids),
  hullGetAltVesselPremiums: (quotationId: string) =>
    ipcRenderer.invoke('hull:getAltVesselPremiums', quotationId),
  hullSetAltVesselPremium: (altId: string, vesselId: string, amount: number | null) =>
    ipcRenderer.invoke('hull:setAltVesselPremium', altId, vesselId, amount),
  piGetAltVesselPremiums: (quotationId: string) =>
    ipcRenderer.invoke('pi:getAltVesselPremiums', quotationId),
  piSetAltVesselPremium: (altId: string, vesselId: string, amount: number | null) =>
    ipcRenderer.invoke('pi:setAltVesselPremium', altId, vesselId, amount),
  quotationDiscountGetByQuotation: (quotationId: string) =>
    ipcRenderer.invoke('quotationDiscount:getByQuotation', quotationId),
  quotationDiscountAdd: (quotationId: string, data) =>
    ipcRenderer.invoke('quotationDiscount:add', quotationId, data),
  quotationDiscountUpdate: (id: string, updates) =>
    ipcRenderer.invoke('quotationDiscount:update', id, updates),
  quotationDiscountDelete: (id: string) => ipcRenderer.invoke('quotationDiscount:delete', id),
  quotationDiscountReorder: (ids: string[]) => ipcRenderer.invoke('quotationDiscount:reorder', ids),
  hullGetQuotationHullConditions: (qId: string) =>
    ipcRenderer.invoke('hull:getQuotationHullConditions', qId),
  hullSetQuotationHullConditions: (qId: string, items) =>
    ipcRenderer.invoke('hull:setQuotationHullConditions', qId, items),
  hullGetQuotationHullAdditionalConditions: (qId: string) =>
    ipcRenderer.invoke('hull:getQuotationHullAdditionalConditions', qId),
  hullSetQuotationHullAdditionalConditions: (qId: string, items) =>
    ipcRenderer.invoke('hull:setQuotationHullAdditionalConditions', qId, items),

  // Custom hull additional conditions (per quotation)
  hullGetQuotationCustomConditions: (qId: string) =>
    ipcRenderer.invoke('hull:getQuotationCustomConditions', qId),
  hullAddQuotationCustomCondition: (data) =>
    ipcRenderer.invoke('hull:addQuotationCustomCondition', data),
  hullUpdateQuotationCustomCondition: (id: string, updates) =>
    ipcRenderer.invoke('hull:updateQuotationCustomCondition', id, updates),
  hullDeleteQuotationCustomCondition: (id: string) =>
    ipcRenderer.invoke('hull:deleteQuotationCustomCondition', id),
  hullReorderQuotationCustomConditions: (qId, ids) =>
    ipcRenderer.invoke('hull:reorderQuotationCustomConditions', qId, ids),

  warGetConditions: () => ipcRenderer.invoke('war:getConditions'),
  warAddCondition: (text: string, defaultSelected: boolean) =>
    ipcRenderer.invoke('war:addCondition', text, defaultSelected),
  warUpdateCondition: (id: string, updates) =>
    ipcRenderer.invoke('war:updateCondition', id, updates),
  warDeleteCondition: (id: string) => ipcRenderer.invoke('war:deleteCondition', id),
  warReorderConditions: (ids: string[]) => ipcRenderer.invoke('war:reorderConditions', ids),
  warGetQuotationWarConditions: (qId: string) =>
    ipcRenderer.invoke('war:getQuotationWarConditions', qId),
  warSetQuotationWarConditions: (qId: string, items) =>
    ipcRenderer.invoke('war:setQuotationWarConditions', qId, items),
  warGetSettings: () => ipcRenderer.invoke('war:getSettings'),
  warSetSettings: (settings) => ipcRenderer.invoke('war:setSettings', settings),

  // Cargo
  cargoGetInstituteClauses: () => ipcRenderer.invoke('cargo:getInstituteClauses'),
  cargoAddInstituteClause: (name: string, code?: string, description?: string) =>
    ipcRenderer.invoke('cargo:addInstituteClause', name, code, description),
  cargoUpdateInstituteClause: (id: string, updates) =>
    ipcRenderer.invoke('cargo:updateInstituteClause', id, updates),
  cargoDeleteInstituteClause: (id: string) => ipcRenderer.invoke('cargo:deleteInstituteClause', id),
  cargoReorderInstituteClauses: (ids: string[]) =>
    ipcRenderer.invoke('cargo:reorderInstituteClauses', ids),
  cargoGetClauses: (section: string) => ipcRenderer.invoke('cargo:getClauses', section),
  cargoGetAllClauses: () => ipcRenderer.invoke('cargo:getAllClauses'),
  cargoAddClause: (
    section: string,
    title: string,
    text?: string,
    code?: string,
    hasAmount?: boolean,
    amountPlaceholder?: string
  ) =>
    ipcRenderer.invoke('cargo:addClause', section, title, text, code, hasAmount, amountPlaceholder),
  cargoUpdateClause: (id: string, updates) => ipcRenderer.invoke('cargo:updateClause', id, updates),
  cargoDeleteClause: (id: string) => ipcRenderer.invoke('cargo:deleteClause', id),
  cargoReorderClauses: (ids: string[]) => ipcRenderer.invoke('cargo:reorderClauses', ids),
  cargoGetClauseSets: (section?: string) => ipcRenderer.invoke('cargo:getClauseSets', section),
  cargoAddClauseSet: (section: string, name: string, clauseIds: string[]) =>
    ipcRenderer.invoke('cargo:addClauseSet', section, name, clauseIds),
  cargoUpdateClauseSet: (id: string, name: string, clauseIds: string[]) =>
    ipcRenderer.invoke('cargo:updateClauseSet', id, name, clauseIds),
  cargoDeleteClauseSet: (id: string) => ipcRenderer.invoke('cargo:deleteClauseSet', id),
  cargoGetQuotationClauses: (qId: string, section: string) =>
    ipcRenderer.invoke('cargo:getQuotationClauses', qId, section),
  cargoSetQuotationClauses: (qId: string, section: string, items) =>
    ipcRenderer.invoke('cargo:setQuotationClauses', qId, section, items),
  cargoGetQuotationCustomClauses: (qId: string, section: string) =>
    ipcRenderer.invoke('cargo:getQuotationCustomClauses', qId, section),
  cargoAddQuotationCustomClause: (qId: string, section: string, text: string) =>
    ipcRenderer.invoke('cargo:addQuotationCustomClause', qId, section, text),
  cargoUpdateQuotationCustomClause: (id: string, updates) =>
    ipcRenderer.invoke('cargo:updateQuotationCustomClause', id, updates),
  cargoDeleteQuotationCustomClause: (id: string) =>
    ipcRenderer.invoke('cargo:deleteQuotationCustomClause', id),
  cargoReorderQuotationCustomClauses: (ids: string[]) =>
    ipcRenderer.invoke('cargo:reorderQuotationCustomClauses', ids),

  piGetWarrantyTags: () => ipcRenderer.invoke('pi:getWarrantyTags'),
  piAddWarrantyTag: (name: string) => ipcRenderer.invoke('pi:addWarrantyTag', name),
  piUpdateWarrantyTag: (id: string, name: string) =>
    ipcRenderer.invoke('pi:updateWarrantyTag', id, name),
  piDeleteWarrantyTag: (id: string) => ipcRenderer.invoke('pi:deleteWarrantyTag', id),
  piReorderWarrantyTags: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderWarrantyTags', orderedIds),

  piGetWarranties: () => ipcRenderer.invoke('pi:getWarranties'),
  piAddWarranty: (warranty) => ipcRenderer.invoke('pi:addWarranty', warranty),
  piUpdateWarranty: (id: string, updates) => ipcRenderer.invoke('pi:updateWarranty', id, updates),
  piDeleteWarranty: (id: string) => ipcRenderer.invoke('pi:deleteWarranty', id),
  piReorderWarranties: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderWarranties', orderedIds),

  piGetWarrantySets: () => ipcRenderer.invoke('pi:getWarrantySets'),
  piAddWarrantySet: (name: string, warrantyIds: string[], defaultSelected?: boolean) =>
    ipcRenderer.invoke('pi:addWarrantySet', name, warrantyIds, defaultSelected),
  piUpdateWarrantySet: (
    id: string,
    name: string,
    warrantyIds: string[],
    defaultSelected?: boolean
  ) => ipcRenderer.invoke('pi:updateWarrantySet', id, name, warrantyIds, defaultSelected),
  piDeleteWarrantySet: (id: string) => ipcRenderer.invoke('pi:deleteWarrantySet', id),

  piGetDeductibles: () => ipcRenderer.invoke('pi:getDeductibles'),
  piAddDeductible: (ded) => ipcRenderer.invoke('pi:addDeductible', ded),
  piUpdateDeductible: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateDeductible', id, updates),
  piDeleteDeductible: (id: string) => ipcRenderer.invoke('pi:deleteDeductible', id),
  piReorderDeductibles: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderDeductibles', orderedIds),

  piGetDeductibleSets: () => ipcRenderer.invoke('pi:getDeductibleSets'),
  piGetDeductibleSetItems: (setId: string) => ipcRenderer.invoke('pi:getDeductibleSetItems', setId),
  piAddDeductibleSet: (name: string, items) =>
    ipcRenderer.invoke('pi:addDeductibleSet', name, items),
  piUpdateDeductibleSet: (id: string, name: string, items) =>
    ipcRenderer.invoke('pi:updateDeductibleSet', id, name, items),
  piDeleteDeductibleSet: (id: string) => ipcRenderer.invoke('pi:deleteDeductibleSet', id),

  piGetTextDeductibles: () => ipcRenderer.invoke('pi:getTextDeductibles'),
  piAddTextDeductible: (data) => ipcRenderer.invoke('pi:addTextDeductible', data),
  piUpdateTextDeductible: (id, updates) =>
    ipcRenderer.invoke('pi:updateTextDeductible', id, updates),
  piDeleteTextDeductible: (id: string) => ipcRenderer.invoke('pi:deleteTextDeductible', id),
  piReorderTextDeductibles: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderTextDeductibles', orderedIds),

  piGetExclusions: () => ipcRenderer.invoke('pi:getExclusions'),
  piAddExclusion: (exclusion: {
    text: string
    isCargoRelated?: boolean
    vesselTypeIds?: string[]
  }) => ipcRenderer.invoke('pi:addExclusion', exclusion),
  piUpdateExclusion: (
    id: string,
    updates: { text?: string; isCargoRelated?: boolean; vesselTypeIds?: string[] }
  ) => ipcRenderer.invoke('pi:updateExclusion', id, updates),
  piDeleteExclusion: (id: string) => ipcRenderer.invoke('pi:deleteExclusion', id),
  piReorderExclusions: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderExclusions', orderedIds),

  piGetSubLimitTemplates: () => ipcRenderer.invoke('pi:getSubLimitTemplates'),
  piAddSubLimitTemplate: (tmpl) => ipcRenderer.invoke('pi:addSubLimitTemplate', tmpl),
  piUpdateSubLimitTemplate: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateSubLimitTemplate', id, updates),
  piDeleteSubLimitTemplate: (id: string) => ipcRenderer.invoke('pi:deleteSubLimitTemplate', id),
  piReorderSubLimitTemplates: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderSubLimitTemplates', orderedIds),

  piGetAdditionalClauses: () => ipcRenderer.invoke('pi:getAdditionalClauses'),
  piAddAdditionalClause: (title: string | null, code: string | null, text: string) =>
    ipcRenderer.invoke('pi:addAdditionalClause', title, code, text),
  piUpdateAdditionalClause: (id: string, title: string | null, code: string | null, text: string) =>
    ipcRenderer.invoke('pi:updateAdditionalClause', id, title, code, text),
  piDeleteAdditionalClause: (id: string) => ipcRenderer.invoke('pi:deleteAdditionalClause', id),
  piReorderAdditionalClauses: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderAdditionalClauses', orderedIds),
  piToggleAdditionalClauseDefault: (id: string, defaultSelected: boolean) =>
    ipcRenderer.invoke('pi:toggleAdditionalClauseDefault', id, defaultSelected),
  piGetAdditionalClauseSets: () => ipcRenderer.invoke('pi:getAdditionalClauseSets'),
  piAddAdditionalClauseSet: (name: string, clauseIds: string[], defaultSelected?: boolean) =>
    ipcRenderer.invoke('pi:addAdditionalClauseSet', name, clauseIds, defaultSelected),
  piUpdateAdditionalClauseSet: (
    id: string,
    name: string,
    clauseIds: string[],
    defaultSelected?: boolean
  ) => ipcRenderer.invoke('pi:updateAdditionalClauseSet', id, name, clauseIds, defaultSelected),
  piDeleteAdditionalClauseSet: (id: string) =>
    ipcRenderer.invoke('pi:deleteAdditionalClauseSet', id),

  piGetTradingExcludedCountries: () => ipcRenderer.invoke('pi:getTradingExcludedCountries'),
  piAddTradingExcludedCountry: (country) =>
    ipcRenderer.invoke('pi:addTradingExcludedCountry', country),
  piUpdateTradingExcludedCountry: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateTradingExcludedCountry', id, updates),
  piDeleteTradingExcludedCountry: (id: string) =>
    ipcRenderer.invoke('pi:deleteTradingExcludedCountry', id),

  // Trading Warranty Templates
  piGetTradingWarrantyTemplates: () => ipcRenderer.invoke('pi:getTradingWarrantyTemplates'),
  piAddTradingWarrantyTemplate: (name: string, text: string) =>
    ipcRenderer.invoke('pi:addTradingWarrantyTemplate', name, text),
  piUpdateTradingWarrantyTemplate: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateTradingWarrantyTemplate', id, updates),
  piDeleteTradingWarrantyTemplate: (id: string) =>
    ipcRenderer.invoke('pi:deleteTradingWarrantyTemplate', id),
  piReorderTradingWarrantyTemplates: (ids: string[]) =>
    ipcRenderer.invoke('pi:reorderTradingWarrantyTemplates', ids),

  // Trading Custom Texts
  piGetTradingCustomTexts: () => ipcRenderer.invoke('pi:getTradingCustomTexts'),
  piAddTradingCustomText: (name: string, text: string) =>
    ipcRenderer.invoke('pi:addTradingCustomText', name, text),
  piUpdateTradingCustomText: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateTradingCustomText', id, updates),
  piDeleteTradingCustomText: (id: string) => ipcRenderer.invoke('pi:deleteTradingCustomText', id),
  piReorderTradingCustomTexts: (ids: string[]) =>
    ipcRenderer.invoke('pi:reorderTradingCustomTexts', ids),

  // Generic Settings
  getSetting: (key: string) => ipcRenderer.invoke('settings:get', key),
  setSetting: (key: string, value: string) => ipcRenderer.invoke('settings:set', key, value),

  // Premium Text Templates (NCB / UPCC)
  premiumGetTextTemplates: (type?: string) => ipcRenderer.invoke('premium:getTextTemplates', type),
  premiumAddTextTemplate: (data: { name: string; text: string; type: string }) =>
    ipcRenderer.invoke('premium:addTextTemplate', data),
  premiumUpdateTextTemplate: (id: string, updates) =>
    ipcRenderer.invoke('premium:updateTextTemplate', id, updates),
  premiumDeleteTextTemplate: (id: string) => ipcRenderer.invoke('premium:deleteTextTemplate', id),
  premiumReorderTextTemplates: (ids: string[]) =>
    ipcRenderer.invoke('premium:reorderTextTemplates', ids),
  premiumSetTextTemplateDefault: (id: string, isDefault: boolean) =>
    ipcRenderer.invoke('premium:setTextTemplateDefault', id, isDefault),

  // P&I Section Texts
  piGetSectionTexts: () => ipcRenderer.invoke('pi:getSectionTexts'),
  piSetSectionTexts: (texts) => ipcRenderer.invoke('pi:setSectionTexts', texts),

  // Instalment Defaults & Logo
  piGetInstalmentDefaults: () => ipcRenderer.invoke('pi:getInstalmentDefaults'),
  piSetInstalmentDefaults: (defaults) => ipcRenderer.invoke('pi:setInstalmentDefaults', defaults),
  piGetQuotationLogoPath: () => ipcRenderer.invoke('pi:getQuotationLogoPath'),
  piSetQuotationLogoPath: (path: string) => ipcRenderer.invoke('pi:setQuotationLogoPath', path),

  // P&I Sanctions Versions
  piGetSanctionsVersions: () => ipcRenderer.invoke('pi:getSanctionsVersions'),
  piAddSanctionsVersion: (data) => ipcRenderer.invoke('pi:addSanctionsVersion', data),
  piUpdateSanctionsVersion: (id: string, updates) =>
    ipcRenderer.invoke('pi:updateSanctionsVersion', id, updates),
  piDeleteSanctionsVersion: (id: string) => ipcRenderer.invoke('pi:deleteSanctionsVersion', id),
  piReorderSanctionsVersions: (orderedIds: string[]) =>
    ipcRenderer.invoke('pi:reorderSanctionsVersions', orderedIds),

  // Vessel Insurance Policies (imported)
  getVesselInsurancePolicies: (vesselId: string) =>
    ipcRenderer.invoke('vessels:getInsurancePolicies', vesselId),

  // Classification Societies
  getClassificationSocieties: () => ipcRenderer.invoke('db:getClassificationSocieties'),
  addClassificationSociety: (cs) => ipcRenderer.invoke('db:addClassificationSociety', cs),
  updateClassificationSociety: (id: string, updates) =>
    ipcRenderer.invoke('db:updateClassificationSociety', id, updates),
  deleteClassificationSociety: (id: string) =>
    ipcRenderer.invoke('db:deleteClassificationSociety', id),
  reorderClassificationSocieties: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderClassificationSocieties', ids),
  getVesselClassifications: (vesselId: string) =>
    ipcRenderer.invoke('vessels:getClassifications', vesselId),
  setVesselClassifications: (vesselId: string, csIds: string[]) =>
    ipcRenderer.invoke('vessels:setClassifications', vesselId, csIds),

  // Vessel Types
  getVesselTypes: () => ipcRenderer.invoke('db:getVesselTypes'),
  addVesselType: (vt) => ipcRenderer.invoke('db:addVesselType', vt),
  updateVesselType: (id: string, updates) => ipcRenderer.invoke('db:updateVesselType', id, updates),
  deleteVesselType: (id: string) => ipcRenderer.invoke('db:deleteVesselType', id),
  reorderVesselTypes: (ids: string[]) => ipcRenderer.invoke('db:reorderVesselTypes', ids),

  // Re-import vessel details (type, flag, class) from Excel

  // Vessel Audit Log
  getVesselAuditLog: (vesselId: string) => ipcRenderer.invoke('vessels:getAuditLog', vesselId),

  // Policy Type Characteristics
  getPolicyTypeCharacteristics: (policyTypeId?: string) =>
    ipcRenderer.invoke('db:getPolicyTypeCharacteristics', policyTypeId),
  addPolicyTypeCharacteristic: (c) => ipcRenderer.invoke('db:addPolicyTypeCharacteristic', c),
  updatePolicyTypeCharacteristic: (id: string, updates) =>
    ipcRenderer.invoke('db:updatePolicyTypeCharacteristic', id, updates),
  deletePolicyTypeCharacteristic: (id: string) =>
    ipcRenderer.invoke('db:deletePolicyTypeCharacteristic', id),
  reorderPolicyTypeCharacteristics: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderPolicyTypeCharacteristics', ids),

  // Policy Type Conditions
  getPolicyTypeConditions: (policyTypeId?: string) =>
    ipcRenderer.invoke('db:getPolicyTypeConditions', policyTypeId),
  addPolicyTypeCondition: (c) => ipcRenderer.invoke('db:addPolicyTypeCondition', c),
  updatePolicyTypeCondition: (id: string, updates) =>
    ipcRenderer.invoke('db:updatePolicyTypeCondition', id, updates),
  deletePolicyTypeCondition: (id: string) => ipcRenderer.invoke('db:deletePolicyTypeCondition', id),

  // Vessel Dynamic Policies
  getVesselDynamicPolicies: (vesselId: string) =>
    ipcRenderer.invoke('vessels:getDynamicPolicies', vesselId),
  getAllVesselDynamicPolicies: () => ipcRenderer.invoke('vessels:getAllDynamicPolicies'),
  addVesselDynamicPolicy: (policy) => ipcRenderer.invoke('vessels:addDynamicPolicy', policy),
  updateVesselDynamicPolicy: (id: string, updates) =>
    ipcRenderer.invoke('vessels:updateDynamicPolicy', id, updates),
  getVesselPolicyForCancel: (id: string) => ipcRenderer.invoke('vessels:getPolicyForCancel', id),
  getCancelReasons: () => ipcRenderer.invoke('policies:getCancelReasons'),
  policyUndoPreview: (target: unknown, sent: Record<string, boolean>) =>
    ipcRenderer.invoke('policyUndo:preview', target, sent),
  policyUndoRestore: (target: unknown, opts: unknown) =>
    ipcRenderer.invoke('policyUndo:restore', target, opts),
  policyUndoLastSale: (vesselId: string) => ipcRenderer.invoke('policyUndo:lastSale', vesselId),
  policyUndoDeleted: (vesselId: string) => ipcRenderer.invoke('policyUndo:deleted', vesselId),
  policyUndoRestoreDeleted: (id: string) => ipcRenderer.invoke('policyUndo:restoreDeleted', id),
  setPoliciesWaiting: (ids: string[], waiting: unknown, note?: string) =>
    ipcRenderer.invoke('vessels:setPoliciesWaiting', ids, waiting, note),
  reinsurerNotices: (vesselId: string) => ipcRenderer.invoke('reinsurerNotice:list', vesselId),
  reinsurerNoticeTold: (id: string, on: string | null) =>
    ipcRenderer.invoke('reinsurerNotice:setTold', id, on),
  cancelVesselPolicy: (id: string, data) =>
    ipcRenderer.invoke('vessels:cancelDynamicPolicy', id, data),
  changeVesselPolicyStatuses: (changes, undo) =>
    ipcRenderer.invoke('vessels:changeDynamicPolicyStatuses', changes, undo),
  setVesselPolicyField: (id: string, field: string, from, to, undo) =>
    ipcRenderer.invoke('vessels:setDynamicPolicyField', id, field, from, to, undo),
  deleteVesselDynamicPolicy: (id: string) => ipcRenderer.invoke('vessels:deleteDynamicPolicy', id),
  setVesselDynamicPolicyValues: (policyId: string, values) =>
    ipcRenderer.invoke('vessels:setDynamicPolicyValues', policyId, values),

  // Policy List
  getPoliciesList: () => ipcRenderer.invoke('policies:getList'),
  getVesselPolicyRecordsList: () => ipcRenderer.invoke('policies:getVesselRecords'),

  // Policy Expiry Alerts
  getExpiredActivePolicies: () => ipcRenderer.invoke('policies:getExpiredActive'),
  getVesselPolicyExpiries: () => ipcRenderer.invoke('policies:getVesselPolicyExpiries'),
  getVesselBusiness: () => ipcRenderer.invoke('compliance:getVesselBusiness'),
  getCustomerOverview: (entityId: string) =>
    ipcRenderer.invoke('entities:getCustomerOverview', entityId),
  getVesselCustomers: () => ipcRenderer.invoke('entities:getVesselCustomers'),
  getPolicyRenewalsByMonth: (year: number, month: number) =>
    ipcRenderer.invoke('policies:getRenewalsByMonth', year, month),
  setQuotationSentDate: (policyId: string, date: string | null) =>
    ipcRenderer.invoke('policies:setQuotationSentDate', policyId, date),
  setPolicySentDate: (policyId: string, date: string | null) =>
    ipcRenderer.invoke('policies:setPolicySentDate', policyId, date),
  getHomeTodo: () => ipcRenderer.invoke('home:todo'),
  getRenewalPipeline: (dateFrom: string, dateTo: string) =>
    ipcRenderer.invoke('renewals:getPipeline', dateFrom, dateTo),

  // Renewal Status Types
  getRenewalStatusTypes: () => ipcRenderer.invoke('renewalStates:getAll'),
  addRenewalStatusType: (name: string, color: string) =>
    ipcRenderer.invoke('renewalStates:add', name, color),
  updateRenewalStatusType: (id: string, name: string, color: string) =>
    ipcRenderer.invoke('renewalStates:update', id, name, color),
  deleteRenewalStatusType: (id: string) => ipcRenderer.invoke('renewalStates:delete', id),
  setRenewalStatusForPolicy: (policyId: string, statusId: string | null) =>
    ipcRenderer.invoke('renewalStates:setForPolicy', policyId, statusId),

  // Policy Renewal Notes
  getPolicyRenewalNotes: (policyId: string, policyNumber: string) =>
    ipcRenderer.invoke('renewalNotes:get', policyId, policyNumber),
  addPolicyRenewalNote: (policyId: string, policyNumber: string, note: string) =>
    ipcRenderer.invoke('renewalNotes:add', policyId, policyNumber, note),
  deletePolicyRenewalNote: (noteId: string) => ipcRenderer.invoke('renewalNotes:delete', noteId),

  // Vessel Notes
  getVesselNotes: (vesselId: string) => ipcRenderer.invoke('vesselNotes:get', vesselId),
  addVesselNote: (vesselId: string, note: string, parentNoteId?: string) =>
    ipcRenderer.invoke('vesselNotes:add', vesselId, note, parentNoteId),
  deleteVesselNote: (noteId: string) => ipcRenderer.invoke('vesselNotes:delete', noteId),

  // Quotation Types
  getQuotationTypes: () => ipcRenderer.invoke('db:getQuotationTypes'),
  addQuotationType: (data) => ipcRenderer.invoke('db:addQuotationType', data),
  updateQuotationType: (id: string, updates) =>
    ipcRenderer.invoke('db:updateQuotationType', id, updates),
  deleteQuotationType: (id: string) => ipcRenderer.invoke('db:deleteQuotationType', id),
  reorderQuotationTypes: (ids: string[]) => ipcRenderer.invoke('db:reorderQuotationTypes', ids),

  // Quotations
  getQuotations: () => ipcRenderer.invoke('db:getQuotations'),
  quotationGetPaginated: (params) => ipcRenderer.invoke('quotation:getPaginated', params),
  quotationGetOutcome: (id: string) => ipcRenderer.invoke('quotation:getOutcome', id),
  quotationGetChanges: (id: string) => ipcRenderer.invoke('quotation:getChanges', id),
  quotationSetLost: (id: string, notes: string | null) =>
    ipcRenderer.invoke('quotation:setLost', id, notes),
  policyQuotationCandidates: (of) => ipcRenderer.invoke('policy:quotationCandidates', of),
  policySetAcceptedQuotation: (policyId: string, quotationId: string | null) =>
    ipcRenderer.invoke('policy:setAcceptedQuotation', policyId, quotationId),
  quotationGetCreators: () => ipcRenderer.invoke('quotation:getCreators'),
  quotationGetSavedFilters: () => ipcRenderer.invoke('quotation:getSavedFilters'),
  quotationSaveFilter: (name: string, filters) =>
    ipcRenderer.invoke('quotation:saveFilter', name, filters),
  quotationDeleteFilter: (id: string) => ipcRenderer.invoke('quotation:deleteFilter', id),
  quotationGetFavorites: () => ipcRenderer.invoke('quotation:getFavorites'),
  quotationToggleFavorite: (quotationId: string) =>
    ipcRenderer.invoke('quotation:toggleFavorite', quotationId),
  quotationBulkDelete: (ids: string[]) => ipcRenderer.invoke('quotation:bulkDelete', ids),

  // Quotation Groups
  quotationGroupGetAll: () => ipcRenderer.invoke('quotationGroup:getAll'),
  quotationGroupAdd: (name: string, userId: string | null, color?: string) =>
    ipcRenderer.invoke('quotationGroup:add', name, userId, color),
  quotationGroupUpdate: (id: string, updates: { name?: string; color?: string }) =>
    ipcRenderer.invoke('quotationGroup:update', id, updates),
  quotationGroupDelete: (id: string) => ipcRenderer.invoke('quotationGroup:delete', id),
  quotationGroupGetMembers: (groupId: string) =>
    ipcRenderer.invoke('quotationGroup:getMembers', groupId),
  quotationGroupAddMember: (groupId: string, quotationId: string) =>
    ipcRenderer.invoke('quotationGroup:addMember', groupId, quotationId),
  quotationGroupRemoveMember: (groupId: string, quotationId: string) =>
    ipcRenderer.invoke('quotationGroup:removeMember', groupId, quotationId),
  quotationGroupBulkAdd: (groupId: string, quotationIds: string[]) =>
    ipcRenderer.invoke('quotationGroup:bulkAdd', groupId, quotationIds),

  vesselGetQuotations: (vesselId: string) => ipcRenderer.invoke('vessel:getQuotations', vesselId),
  getQuotation: (id: string) => ipcRenderer.invoke('db:getQuotation', id),
  quotationLock: (id: string) => ipcRenderer.invoke('quotation:lock', id),
  quotationUnlock: (id: string) => ipcRenderer.invoke('quotation:unlock', id),
  quotationHeartbeat: (id: string) => ipcRenderer.invoke('quotation:heartbeat', id),
  quotationSendCloseRequest: (id: string) => ipcRenderer.invoke('quotation:sendCloseRequest', id),
  policyGetSigner: () => ipcRenderer.invoke('policy:getSigner'),
  helpSendRequest: (req) => ipcRenderer.invoke('help:sendRequest', req),
  quotationForceUnlock: (id: string) => ipcRenderer.invoke('quotation:forceUnlock', id),
  quotationGetLock: (id: string) => ipcRenderer.invoke('quotation:getLock', id),
  addQuotation: (q) => ipcRenderer.invoke('db:addQuotation', q),
  updateQuotation: (id: string, updates) => ipcRenderer.invoke('db:updateQuotation', id, updates),
  deleteQuotation: (id: string) => ipcRenderer.invoke('db:deleteQuotation', id),
  restoreQuotation: (id: string) => ipcRenderer.invoke('db:restoreQuotation', id),
  permanentlyDeleteQuotation: (id: string) =>
    ipcRenderer.invoke('db:permanentlyDeleteQuotation', id),
  getDeletedQuotations: () => ipcRenderer.invoke('db:getDeletedQuotations'),
  getQuotationRevisionCount: (revisionGroupId: string) =>
    ipcRenderer.invoke('db:getQuotationRevisionCount', revisionGroupId),
  deleteQuotationGroup: (revisionGroupId: string) =>
    ipcRenderer.invoke('db:deleteQuotationGroup', revisionGroupId),
  createQuotationRevision: (sourceId: string, opts?: { movePolicies?: boolean }) =>
    ipcRenderer.invoke('db:createQuotationRevision', sourceId, opts),
  stripNonSelectedAlternative: (quotationId: string, keepAlternativeId: string) =>
    ipcRenderer.invoke('db:stripNonSelectedAlternative', quotationId, keepAlternativeId),
  duplicateQuotation: (sourceId: string) => ipcRenderer.invoke('db:duplicateQuotation', sourceId),
  copyQuotationSections: (targetId: string, sourceId: string, sections: string[]) =>
    ipcRenderer.invoke('quotation:copySections', targetId, sourceId, sections),
  getQuotationRevisions: (revisionGroupId: string) =>
    ipcRenderer.invoke('db:getQuotationRevisions', revisionGroupId),
  saveExportSnapshot: (quotationId: string, snapshot: string) =>
    ipcRenderer.invoke('db:saveExportSnapshot', quotationId, snapshot),
  clearExportSnapshot: (quotationId: string) =>
    ipcRenderer.invoke('db:clearExportSnapshot', quotationId),

  // Quotation Sub-Tables
  getQuotationAssureds: (qId: string) => ipcRenderer.invoke('db:getQuotationAssureds', qId),
  addQuotationAssured: (data) => ipcRenderer.invoke('db:addQuotationAssured', data),
  updateQuotationAssured: (id: string, updates) =>
    ipcRenderer.invoke('db:updateQuotationAssured', id, updates),
  deleteQuotationAssured: (id: string) => ipcRenderer.invoke('db:deleteQuotationAssured', id),
  reorderQuotationAssureds: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationAssureds', ids),

  // Quotation Assured Groups
  getQuotationAssuredGroups: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationAssuredGroups', qId),
  addQuotationAssuredGroup: (qId: string, name: string) =>
    ipcRenderer.invoke('db:addQuotationAssuredGroup', qId, name),
  updateQuotationAssuredGroup: (id: string, updates: { name?: string }) =>
    ipcRenderer.invoke('db:updateQuotationAssuredGroup', id, updates),
  deleteQuotationAssuredGroup: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationAssuredGroup', id),
  reorderQuotationAssuredGroups: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationAssuredGroups', ids),

  getQuotationVessels: (qId: string) => ipcRenderer.invoke('db:getQuotationVessels', qId),
  addQuotationVessel: (data) => ipcRenderer.invoke('db:addQuotationVessel', data),
  updateQuotationVessel: (id: string, data) =>
    ipcRenderer.invoke('db:updateQuotationVessel', id, data),
  deleteQuotationVessel: (id: string) => ipcRenderer.invoke('db:deleteQuotationVessel', id),
  reorderQuotationVessels: (ids: string[]) => ipcRenderer.invoke('db:reorderQuotationVessels', ids),

  getQuotationNewVessel: (qId: string) => ipcRenderer.invoke('db:getQuotationNewVessel', qId),
  upsertQuotationNewVessel: (qId: string, data) =>
    ipcRenderer.invoke('db:upsertQuotationNewVessel', qId, data),
  deleteQuotationNewVessel: (qId: string) => ipcRenderer.invoke('db:deleteQuotationNewVessel', qId),

  getQuotationSubLimits: (qId: string) => ipcRenderer.invoke('db:getQuotationSubLimits', qId),
  addQuotationSubLimit: (data) => ipcRenderer.invoke('db:addQuotationSubLimit', data),
  updateQuotationSubLimit: (id: string, updates) =>
    ipcRenderer.invoke('db:updateQuotationSubLimit', id, updates),
  deleteQuotationSubLimit: (id: string) => ipcRenderer.invoke('db:deleteQuotationSubLimit', id),

  getQuotationClauses: (qId: string) => ipcRenderer.invoke('db:getQuotationClauses', qId),
  setQuotationClauses: (qId: string, ids: string[], overrides?: Record<string, string>) =>
    ipcRenderer.invoke('db:setQuotationClauses', qId, ids, overrides),
  addQuotationClause: (qId: string, piClauseId: string, alternativeId?: string | null) =>
    ipcRenderer.invoke('db:addQuotationClause', qId, piClauseId, alternativeId),
  deleteQuotationClause: (qId: string, piClauseId: string, alternativeId?: string | null) =>
    ipcRenderer.invoke('db:deleteQuotationClause', qId, piClauseId, alternativeId),
  getQuotationClauseOverrides: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationClauseOverrides', qId),
  updateQuotationClauseOverride: (
    qId: string,
    clauseId: string,
    override: string | null,
    alternativeId?: string | null
  ) =>
    ipcRenderer.invoke('db:updateQuotationClauseOverride', qId, clauseId, override, alternativeId),

  getQuotationAdditionalClauses: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationAdditionalClauses', qId),
  addQuotationAdditionalClause: (data) =>
    ipcRenderer.invoke('db:addQuotationAdditionalClause', data),
  deleteQuotationAdditionalClause: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationAdditionalClause', id),

  getQuotationWarranties: (qId: string) => ipcRenderer.invoke('db:getQuotationWarranties', qId),
  setQuotationWarranties: (qId: string, ids: string[]) =>
    ipcRenderer.invoke('db:setQuotationWarranties', qId, ids),
  updateQuotationWarrantyVesselScope: (
    qId: string,
    piWarrantyId: string,
    vesselScope: string[] | null
  ) => ipcRenderer.invoke('db:updateQuotationWarrantyVesselScope', qId, piWarrantyId, vesselScope),
  updateQuotationClauseVesselScope: (
    qId: string,
    piClauseId: string,
    vesselScope: string[] | null
  ) => ipcRenderer.invoke('db:updateQuotationClauseVesselScope', qId, piClauseId, vesselScope),
  getQuotationCustomWarranties: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationCustomWarranties', qId),
  addQuotationCustomWarranty: (data: { quotationId: string; text: string; order?: number }) =>
    ipcRenderer.invoke('db:addQuotationCustomWarranty', data),
  updateQuotationCustomWarranty: (id: string, updates: { text?: string }) =>
    ipcRenderer.invoke('db:updateQuotationCustomWarranty', id, updates),
  deleteQuotationCustomWarranty: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationCustomWarranty', id),
  reorderQuotationCustomWarranties: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationCustomWarranties', ids),

  getQuotationDeductibles: (qId: string) => ipcRenderer.invoke('db:getQuotationDeductibles', qId),
  addQuotationDeductible: (data) => ipcRenderer.invoke('db:addQuotationDeductible', data),
  updateQuotationDeductible: (id: string, updates) =>
    ipcRenderer.invoke('db:updateQuotationDeductible', id, updates),
  deleteQuotationDeductible: (id: string) => ipcRenderer.invoke('db:deleteQuotationDeductible', id),
  reorderQuotationDeductibles: (orderedIds: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationDeductibles', orderedIds),

  getQuotationTextDeductibles: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationTextDeductibles', qId),
  addQuotationTextDeductible: (data) => ipcRenderer.invoke('db:addQuotationTextDeductible', data),
  updateQuotationTextDeductible: (id, updates) =>
    ipcRenderer.invoke('db:updateQuotationTextDeductible', id, updates),
  deleteQuotationTextDeductible: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationTextDeductible', id),
  reorderQuotationTextDeductibles: (orderedIds: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationTextDeductibles', orderedIds),

  getQuotationExclusions: (qId: string) => ipcRenderer.invoke('db:getQuotationExclusions', qId),
  setQuotationExclusions: (qId: string, items) =>
    ipcRenderer.invoke('db:setQuotationExclusions', qId, items),
  addQuotationExclusion: (qId: string, piExclusionId: string, altId?: string | null) =>
    ipcRenderer.invoke('db:addQuotationExclusion', qId, piExclusionId, altId),
  deleteQuotationExclusion: (id: string) => ipcRenderer.invoke('db:deleteQuotationExclusion', id),
  reorderQuotationExclusions: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationExclusions', ids),
  getQuotationCustomExclusions: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationCustomExclusions', qId),
  addQuotationCustomExclusion: (data: { quotationId: string; text: string; order?: number }) =>
    ipcRenderer.invoke('db:addQuotationCustomExclusion', data),
  updateQuotationCustomExclusion: (id: string, updates: { text?: string }) =>
    ipcRenderer.invoke('db:updateQuotationCustomExclusion', id, updates),
  deleteQuotationCustomExclusion: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationCustomExclusion', id),
  reorderQuotationCustomExclusions: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationCustomExclusions', ids),

  updateQuotationItemVesselScope: (table: string, id: string, vesselScope: string[] | null) =>
    ipcRenderer.invoke('db:updateQuotationItemVesselScope', table, id, vesselScope),

  getQuotationCustomSections: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationCustomSections', qId),
  addQuotationCustomSection: (data: {
    quotationId: string
    title: string
    text?: string
    order?: number
  }) => ipcRenderer.invoke('db:addQuotationCustomSection', data),
  updateQuotationCustomSection: (id: string, updates: { title?: string; text?: string }) =>
    ipcRenderer.invoke('db:updateQuotationCustomSection', id, updates),
  deleteQuotationCustomSection: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationCustomSection', id),
  reorderQuotationCustomSections: (ids: string[]) =>
    ipcRenderer.invoke('db:reorderQuotationCustomSections', ids),
  piGetSectionOrderDefaults: () => ipcRenderer.invoke('pi:getSectionOrderDefaults'),
  piSetSectionOrderDefaults: (order: string[]) =>
    ipcRenderer.invoke('pi:setSectionOrderDefaults', order),
  piGetSectionOrderDefaultsByType: (typeCode: string) =>
    ipcRenderer.invoke('pi:getSectionOrderDefaultsByType', typeCode),
  piSetSectionOrderDefaultsByType: (typeCode: string, order: string[]) =>
    ipcRenderer.invoke('pi:setSectionOrderDefaultsByType', typeCode, order),

  getQuotationExcludedCountries: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationExcludedCountries', qId),
  setQuotationExcludedCountries: (qId: string, countries) =>
    ipcRenderer.invoke('db:setQuotationExcludedCountries', qId, countries),

  // Trading per-vessel intros
  tradingGetIntros: (qId: string) => ipcRenderer.invoke('trading:getIntros', qId),
  tradingAddIntro: (data) => ipcRenderer.invoke('trading:addIntro', data),
  tradingUpdateIntro: (id: string, updates) =>
    ipcRenderer.invoke('trading:updateIntro', id, updates),
  tradingDeleteIntro: (id: string) => ipcRenderer.invoke('trading:deleteIntro', id),

  getPISubjectivities: () => ipcRenderer.invoke('db:getPISubjectivities'),
  addPISubjectivity: (data) => ipcRenderer.invoke('db:addPISubjectivity', data),
  updatePISubjectivity: (id: string, data) =>
    ipcRenderer.invoke('db:updatePISubjectivity', id, data),
  deletePISubjectivity: (id: string) => ipcRenderer.invoke('db:deletePISubjectivity', id),
  reorderPISubjectivities: (ids: string[]) => ipcRenderer.invoke('db:reorderPISubjectivities', ids),

  getQuotationSubjectivities: (qId: string) =>
    ipcRenderer.invoke('db:getQuotationSubjectivities', qId),
  addQuotationSubjectivity: (data) => ipcRenderer.invoke('db:addQuotationSubjectivity', data),
  updateQuotationSubjectivity: (id: string, data) =>
    ipcRenderer.invoke('db:updateQuotationSubjectivity', id, data),
  deleteQuotationSubjectivity: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationSubjectivity', id),

  getQuotationInstalments: (qId: string) => ipcRenderer.invoke('db:getQuotationInstalments', qId),
  setQuotationInstalments: (qId: string, instalments) =>
    ipcRenderer.invoke('db:setQuotationInstalments', qId, instalments),

  getQuotationInformation: (qId: string) => ipcRenderer.invoke('db:getQuotationInformation', qId),
  addQuotationInformation: (data) => ipcRenderer.invoke('db:addQuotationInformation', data),
  deleteQuotationInformation: (id: string) =>
    ipcRenderer.invoke('db:deleteQuotationInformation', id),

  getQuotationNotes: (qId: string) => ipcRenderer.invoke('db:getQuotationNotes', qId),
  addQuotationNote: (data) => ipcRenderer.invoke('db:addQuotationNote', data),
  updateQuotationNote: (id: string, updates) =>
    ipcRenderer.invoke('db:updateQuotationNote', id, updates),
  deleteQuotationNote: (id: string) => ipcRenderer.invoke('db:deleteQuotationNote', id),

  // File Path Remap
  vesselGetFilePaths: (vesselId: string) => ipcRenderer.invoke('vessel:getFilePaths', vesselId),
  vesselRemapFilePaths: (remaps: { source: string; id: string; newPath: string }[]) =>
    ipcRenderer.invoke('vessel:remapFilePaths', remaps),
  entityGetFilePaths: (entityId: string) => ipcRenderer.invoke('entity:getFilePaths', entityId),
  entityRemapFilePaths: (remaps: { source: string; id: string; newPath: string }[]) =>
    ipcRenderer.invoke('entity:remapFilePaths', remaps),
  dialogOpenFolder: (defaultPath?: string) => ipcRenderer.invoke('dialog:openFolder', defaultPath),
  dialogLocateFile: () => ipcRenderer.invoke('dialog:locateFile'),
  printHtml: (html: string, title?: string) => ipcRenderer.invoke('print:html', html, title),
  shellShowItemInFolder: (filePath: string) =>
    ipcRenderer.invoke('shell:showItemInFolder', filePath),
  warBreachSave: (record) => ipcRenderer.invoke('warBreach:save', record),
  warBreachGetAll: () => ipcRenderer.invoke('warBreach:getAll'),
  warBreachDelete: (id: string) => ipcRenderer.invoke('warBreach:delete', id),
  sanctionsReportSave: (data) => ipcRenderer.invoke('sanctionsReport:save', data),
  sanctionsReportList: () => ipcRenderer.invoke('sanctionsReport:list'),

  // Receipts
  receiptList: () => ipcRenderer.invoke('receipt:list'),
  receiptListByVessel: (vesselId: string) => ipcRenderer.invoke('receipt:listByVessel', vesselId),
  receiptSummaries: (keys: string[]) => ipcRenderer.invoke('receipt:summaries', keys),
  receiptGet: (id: string) => ipcRenderer.invoke('receipt:get', id),
  receiptNextNumber: (year?: number) => ipcRenderer.invoke('receipt:nextNumber', year),
  receiptCreate: (data) => ipcRenderer.invoke('receipt:create', data),
  receiptUpdate: (id: string, data) => ipcRenderer.invoke('receipt:update', id, data),
  receiptDelete: (id: string) => ipcRenderer.invoke('receipt:delete', id),
  receiptGetSettings: () => ipcRenderer.invoke('receipt:getSettings'),
  receiptSetSettings: (settings) => ipcRenderer.invoke('receipt:setSettings', settings),

  // Analytics
  analyticsGetPresets: () => ipcRenderer.invoke('analytics:getPresets'),
  analyticsAddPreset: (name: string, filters) =>
    ipcRenderer.invoke('analytics:addPreset', name, filters),
  analyticsUpdatePreset: (id: string, name: string, filters) =>
    ipcRenderer.invoke('analytics:updatePreset', id, name, filters),
  analyticsDeletePreset: (id: string) => ipcRenderer.invoke('analytics:deletePreset', id),
  analyticsGetData: (filters) => ipcRenderer.invoke('analytics:getData', filters),

  // Activity Log
  activityGetLog: (filters) => ipcRenderer.invoke('activity:getLog', filters),
  activityLog: (entry) => ipcRenderer.invoke('activity:log', entry),
  activityFindRecord: (id: string) => ipcRenderer.invoke('activity:findRecord', id),
  activityGetDistinctModules: () => ipcRenderer.invoke('activity:getDistinctModules'),
  activityGetDistinctActions: () => ipcRenderer.invoke('activity:getDistinctActions'),
  activityGetDistinctUsers: () => ipcRenderer.invoke('activity:getDistinctUsers'),
  activityGetRetention: () => ipcRenderer.invoke('activity:getRetention'),
  activitySetRetention: (days: number) => ipcRenderer.invoke('activity:setRetention', days),
  activityCleanup: () => ipcRenderer.invoke('activity:cleanup'),
  activityGetCount: () => ipcRenderer.invoke('activity:getCount'),

  // Report Settings
  reportSettingsGet: () => ipcRenderer.invoke('reportSettings:get'),
  reportSettingsSet: (settings) => ipcRenderer.invoke('reportSettings:set', settings),
  getUserSectionAccess: () => ipcRenderer.invoke('settings:getUserSectionAccess'),
  setUserSectionAccess: (sectionIds: string[]) =>
    ipcRenderer.invoke('settings:setUserSectionAccess', sectionIds),

  // Email Templates
  emailGetTemplates: (category?: string) => ipcRenderer.invoke('email:getTemplates', category),
  emailAddTemplate: (template) => ipcRenderer.invoke('email:addTemplate', template),
  emailUpdateTemplate: (id: string, updates) =>
    ipcRenderer.invoke('email:updateTemplate', id, updates),
  emailDeleteTemplate: (id: string) => ipcRenderer.invoke('email:deleteTemplate', id),
  emailReorderTemplates: (orderedIds: string[]) =>
    ipcRenderer.invoke('email:reorderTemplates', orderedIds),

  // Workflow Steps & Transitions
  workflowGetSteps: () => ipcRenderer.invoke('workflow:getSteps'),
  workflowAddStep: (step) => ipcRenderer.invoke('workflow:addStep', step),
  workflowUpdateStep: (id: string, updates) =>
    ipcRenderer.invoke('workflow:updateStep', id, updates),
  workflowDeleteStep: (id: string) => ipcRenderer.invoke('workflow:deleteStep', id),
  workflowReorderSteps: (orderedIds: string[]) =>
    ipcRenderer.invoke('workflow:reorderSteps', orderedIds),
  workflowGetTransitions: () => ipcRenderer.invoke('workflow:getTransitions'),
  workflowAddTransition: (t) => ipcRenderer.invoke('workflow:addTransition', t),
  workflowUpdateTransition: (id: string, updates) =>
    ipcRenderer.invoke('workflow:updateTransition', id, updates),
  workflowDeleteTransition: (id: string) => ipcRenderer.invoke('workflow:deleteTransition', id),
  workflowMoveQuotation: (
    quotationId: string,
    toStepId: string,
    comment?: string,
    ownNumber?: string
  ) => ipcRenderer.invoke('workflow:moveQuotation', quotationId, toStepId, comment, ownNumber),
  workflowAssignQuotationNumber: (quotationId: string, ownNumber?: string) =>
    ipcRenderer.invoke('workflow:assignQuotationNumber', quotationId, ownNumber),
  workflowGetQuotationLog: (quotationId: string) =>
    ipcRenderer.invoke('workflow:getQuotationLog', quotationId),
  workflowGetReachableSteps: (quotationId: string) =>
    ipcRenderer.invoke('workflow:getReachableSteps', quotationId),

  // Survey Warranty Templates (Quotation Settings)
  surveyWarrantyTemplateGetAll: () => ipcRenderer.invoke('surveyWarrantyTemplate:getAll'),
  surveyWarrantyTemplateAdd: (text: string, title?: string) =>
    ipcRenderer.invoke('surveyWarrantyTemplate:add', text, title),
  surveyWarrantyTemplateUpdate: (id: string, text: string, title?: string) =>
    ipcRenderer.invoke('surveyWarrantyTemplate:update', id, text, title),
  surveyWarrantyTemplateDelete: (id: string) =>
    ipcRenderer.invoke('surveyWarrantyTemplate:delete', id),
  surveyWarrantyTemplateReorder: (ids: string[]) =>
    ipcRenderer.invoke('surveyWarrantyTemplate:reorder', ids),

  surveyWarrantyTemplateSetGetAll: () => ipcRenderer.invoke('surveyWarrantyTemplateSet:getAll'),
  surveyWarrantyTemplateSetAdd: (name: string, templateIds: string[]) =>
    ipcRenderer.invoke('surveyWarrantyTemplateSet:add', name, templateIds),
  surveyWarrantyTemplateSetUpdate: (id: string, name: string, templateIds: string[]) =>
    ipcRenderer.invoke('surveyWarrantyTemplateSet:update', id, name, templateIds),
  surveyWarrantyTemplateSetDelete: (id: string) =>
    ipcRenderer.invoke('surveyWarrantyTemplateSet:delete', id),

  quotationSurveyWarrantyGetAll: (quotationId: string) =>
    ipcRenderer.invoke('quotationSurveyWarranty:getAll', quotationId),
  quotationSurveyWarrantySet: (quotationId: string, items) =>
    ipcRenderer.invoke('quotationSurveyWarranty:set', quotationId, items),
  quotationSurveyWarrantyAdd: (data) => ipcRenderer.invoke('quotationSurveyWarranty:add', data),
  quotationSurveyWarrantyUpdate: (id: string, data) =>
    ipcRenderer.invoke('quotationSurveyWarranty:update', id, data),
  quotationSurveyWarrantyDelete: (id: string) =>
    ipcRenderer.invoke('quotationSurveyWarranty:delete', id),

  // Database Backup & Restore
  dbBackup: () => ipcRenderer.invoke('db:backup'),
  dbRestore: () => ipcRenderer.invoke('db:restore'),
  dbGetLastBackupDate: () => ipcRenderer.invoke('db:getLastBackupDate'),

  // Banks
  bankGetAll: () => ipcRenderer.invoke('bank:getAll'),
  bankAdd: (name: string, details: string) => ipcRenderer.invoke('bank:add', name, details),
  bankUpdate: (id: string, data: { name: string; details: string }) =>
    ipcRenderer.invoke('bank:update', id, data),
  bankDelete: (id: string) => ipcRenderer.invoke('bank:delete', id),
  bankReorder: (ids: string[]) => ipcRenderer.invoke('bank:reorder', ids),

  // Commission defaults & overrides
  commissionGetDefaults: () => ipcRenderer.invoke('commission:getDefaults'),
  commissionSetDefault: (policyTypeId: string, commissionPercent: number) =>
    ipcRenderer.invoke('commission:setDefault', policyTypeId, commissionPercent),
  commissionGetOverrides: (entityId?: string) =>
    ipcRenderer.invoke('commission:getOverrides', entityId || null),
  commissionSetOverride: (entityId: string, policyTypeId: string, commissionPercent: number) =>
    ipcRenderer.invoke('commission:setOverride', entityId, policyTypeId, commissionPercent),
  commissionDeleteOverride: (entityId: string, policyTypeId: string) =>
    ipcRenderer.invoke('commission:deleteOverride', entityId, policyTypeId),
  commissionResolve: (entityId: string | null, policyTypeId: string) =>
    ipcRenderer.invoke('commission:resolve', entityId, policyTypeId),

  // Policy document methods
  policyGetById: (id: string) => ipcRenderer.invoke('policy:getById', id),
  policyGetInstalments: (policyId: string) => ipcRenderer.invoke('policy:getInstalments', policyId),
  policyGetAddresses: (policyId: string) => ipcRenderer.invoke('policy:getAddresses', policyId),
  tcPageCount: (typeCode: string, sectionDocx?: number[], id?: string) =>
    ipcRenderer.invoke('tc:pageCount', typeCode, sectionDocx, id),
  policyGetForQuotation: (quotationId: string) =>
    ipcRenderer.invoke('policy:getForQuotation', quotationId),
  policyGetConvertedVesselIds: (quotationId: string) =>
    ipcRenderer.invoke('policy:getConvertedVesselIds', quotationId),
  policyGetBlueCards: (policyId: string) => ipcRenderer.invoke('policy:getBlueCards', policyId),
  policyGetRevisions: (policyNumber: string) =>
    ipcRenderer.invoke('policy:getRevisions', policyNumber),
  policyIssueBlueCards: (policyId: string, cards, before) =>
    ipcRenderer.invoke('policy:issueBlueCards', policyId, cards, before),
  policyUpdateBlueCard: (id: string, data) => ipcRenderer.invoke('policy:updateBlueCard', id, data),
  policyUpdate: (id: string, fields) => ipcRenderer.invoke('policy:update', id, fields),
  policyAssignNumber: (id: string, own?: string) =>
    ipcRenderer.invoke('policy:assignNumber', id, own),
  policyNumberOptions: (id: string) => ipcRenderer.invoke('policy:numberOptions', id),
  policyRegistryGetPath: () => ipcRenderer.invoke('policyRegistry:getPath'),
  policyRegistrySetPath: (path: string) => ipcRenderer.invoke('policyRegistry:setPath', path),
  policyRegistryCheck: (path: string) => ipcRenderer.invoke('policyRegistry:check', path),
  policyGetCover: (id: string) => ipcRenderer.invoke('policy:getCover', id),
  policyChangeCover: (id: string, withIds: string[]) =>
    ipcRenderer.invoke('policy:editCover', id, withIds),
  policyResetCover: (id: string) => ipcRenderer.invoke('policy:resetCover', id),
  policyGetReview: (id: string) => ipcRenderer.invoke('policy:getReview', id),
  policyApproveReview: (id: string, token: string) =>
    ipcRenderer.invoke('policy:approveReview', id, token),
  policySetReviewSkipped: (id: string, reason: string) =>
    ipcRenderer.invoke('policy:setReviewSkipped', id, reason),
  policySignByHand: (id: string) => ipcRenderer.invoke('policy:signByHand', id),
  policyUnlockSigned: (id: string, reason: string) =>
    ipcRenderer.invoke('policy:unlockSigned', id, reason),
  policySetInstalments: (policyId: string, instalments) =>
    ipcRenderer.invoke('policy:setInstalments', policyId, instalments),
  policySetAddresses: (policyId: string, addresses) =>
    ipcRenderer.invoke('policy:setAddresses', policyId, addresses),
  policyCreateRevision: (policyId: string) => ipcRenderer.invoke('policy:createRevision', policyId),
  policyDelete: (id: string) => ipcRenderer.invoke('policy:delete', id),
  policyGetVesselFolders: (vesselIds: string[]) =>
    ipcRenderer.invoke('policy:getVesselFolders', vesselIds),
  policyPreviewFolder: (base: string, year: number, chosen?: number) =>
    ipcRenderer.invoke('policy:previewFolder', base, year, chosen),
  policySetExportFolder: (policyId: string, base: string, year: number) =>
    ipcRenderer.invoke('policy:setExportFolder', policyId, base, year),
  policyWriteExportFile: (policyId: string, data: Uint8Array, fileName: string) =>
    ipcRenderer.invoke('policy:writeExportFile', policyId, data, fileName),
  policyWriteExportFiles: (policyId: string, files: { fileName: string; data: Uint8Array }[]) =>
    ipcRenderer.invoke('policy:writeExportFiles', policyId, files),
  policyOpenFolder: (policyId: string) => ipcRenderer.invoke('policy:openFolder', policyId),
  policyConvertFromQuotation: (quotationId: string, options) =>
    ipcRenderer.invoke('policy:convertFromQuotation', quotationId, options),
  policyFindActiveForVessel: (vesselId: string, quotationTypeCode: string) =>
    ipcRenderer.invoke('policy:findActiveForVessel', vesselId, quotationTypeCode),
  renewalPreview: (req) => ipcRenderer.invoke('renewal:preview', req),
  renewalCreate: (req) => ipcRenderer.invoke('renewal:create', req),
  policySign: (policyId: string) => ipcRenderer.invoke('policy:sign', policyId),
  policyGetSignature: (policyId: string) => ipcRenderer.invoke('policy:getSignature', policyId),
  policyGetExportFile: (policyId: string, docKey: string) =>
    ipcRenderer.invoke('policy:getExportFile', policyId, docKey),
  policySaveExportFile: (policyId: string, docKey: string, fileName: string, data: Uint8Array) =>
    ipcRenderer.invoke('policy:saveExportFile', policyId, docKey, fileName, data),

  // Policy Endorsements
  blueCardsOfRecord: (vesselPolicyId: string) =>
    ipcRenderer.invoke('blueCard:ofRecord', vesselPolicyId),
  blueCardIssueForRecord: (vesselPolicyId: string, cards, before) =>
    ipcRenderer.invoke('blueCard:issueForRecord', vesselPolicyId, cards, before),
  blueCardWriteFiles: (files, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('blueCard:writeFiles', files, chosenFolder, when),
  blueCardOpenFile: (id: string) => ipcRenderer.invoke('blueCard:openFile', id),
  blueCardDelete: (id: string) => ipcRenderer.invoke('blueCard:delete', id),
  endorsementOfRecord: (vesselPolicyId: string) =>
    ipcRenderer.invoke('endorsement:ofRecord', vesselPolicyId),
  endorsementFolder: (vesselPolicyId: string, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('endorsement:folder', vesselPolicyId, chosenFolder, when),
  endorsementSaveAll: (list) => ipcRenderer.invoke('endorsement:saveAll', list),
  endorsementWriteFile: (id: string, files, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('endorsement:writeFile', id, files, chosenFolder, when),
  endorsementOpenFile: (id: string, title?: string) =>
    ipcRenderer.invoke('endorsement:openFile', id, title),
  wordPolicyList: (vesselId: string) => ipcRenderer.invoke('wordPolicy:list', vesselId),
  wordPolicyRead: (vesselId: string, number: string) =>
    ipcRenderer.invoke('wordPolicy:read', vesselId, number),
  vesselFoldersList: () => ipcRenderer.invoke('vesselFolders:list'),
  vesselFoldersSearch: (vesselIds: string[]) =>
    ipcRenderer.invoke('vesselFolders:search', vesselIds),
  vesselFoldersSave: (vesselId: string, dir: string) =>
    ipcRenderer.invoke('vesselFolders:save', vesselId, dir),
  addressesVessels: () => ipcRenderer.invoke('addresses:vessels'),
  addressesRead: (vesselId: string, entityIds: string[]) =>
    ipcRenderer.invoke('addresses:read', vesselId, entityIds),
  addressesSave: (items) => ipcRenderer.invoke('addresses:save', items),
  wordPolicyText: (data: Uint8Array) => ipcRenderer.invoke('wordPolicy:text', data),
  warDeclarations: (vesselIds: string[]) => ipcRenderer.invoke('warDeclaration:list', vesselIds),
  warDeclarationFolder: (vesselId: string, start: string, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('warDeclaration:folder', vesselId, start, chosenFolder, when),
  warDeclarationIssue: (declaration, data: Uint8Array, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('warDeclaration:issue', declaration, data, chosenFolder, when),
  warDeclarationApprove: (id: string, approval: { on: string; note: string } | null) =>
    ipcRenderer.invoke('warDeclaration:approve', id, approval),
  warDeclarationOpenFile: (id: string) => ipcRenderer.invoke('warDeclaration:openFile', id),
  warDeclarationDelete: (id: string) => ipcRenderer.invoke('warDeclaration:delete', id),
  wordPolicyChecks: (vesselId: string) => ipcRenderer.invoke('wordPolicy:checks', vesselId),
  wordPolicyStates: (vesselId: string) => ipcRenderer.invoke('wordPolicy:states', vesselId),
  wordPolicySaveCheck: (check) => ipcRenderer.invoke('wordPolicy:saveCheck', check),
  wordPolicyOpenFile: (vesselId: string, name: string) =>
    ipcRenderer.invoke('wordPolicy:openFile', vesselId, name),
  endorsementList: (policyDocId: string) => ipcRenderer.invoke('endorsement:list', policyDocId),
  endorsementGet: (id: string) => ipcRenderer.invoke('endorsement:get', id),
  endorsementNextNumber: (policyDocId: string) =>
    ipcRenderer.invoke('endorsement:nextNumber', policyDocId),
  endorsementCreate: (data) => ipcRenderer.invoke('endorsement:create', data),
  endorsementUpdate: (id: string, updates) => ipcRenderer.invoke('endorsement:update', id, updates),
  endorsementDelete: (id: string) => ipcRenderer.invoke('endorsement:delete', id),
  endorsementGetSections: (endorsementId: string) =>
    ipcRenderer.invoke('endorsement:getSections', endorsementId),
  endorsementSetSections: (endorsementId: string, sections) =>
    ipcRenderer.invoke('endorsement:setSections', endorsementId, sections),
  endorsementGetInstalments: (endorsementId: string) =>
    ipcRenderer.invoke('endorsement:getInstalments', endorsementId),
  endorsementSetInstalments: (endorsementId: string, instalments) =>
    ipcRenderer.invoke('endorsement:setInstalments', endorsementId, instalments),
  endorsementCount: (policyDocId: string) => ipcRenderer.invoke('endorsement:count', policyDocId),
  endorsementSign: (id: string) => ipcRenderer.invoke('endorsement:sign', id),
  endorsementGetTriggerFields: () => ipcRenderer.invoke('endorsement:getTriggerFields'),
  endorsementSetTriggerFields: (fields) =>
    ipcRenderer.invoke('endorsement:setTriggerFields', fields),
  endorsementGetTemplates: () => ipcRenderer.invoke('endorsement:getTemplates'),
  endorsementAddTemplate: (data) => ipcRenderer.invoke('endorsement:addTemplate', data),
  endorsementUpdateTemplate: (id: string, updates) =>
    ipcRenderer.invoke('endorsement:updateTemplate', id, updates),
  endorsementDeleteTemplate: (id: string) => ipcRenderer.invoke('endorsement:deleteTemplate', id),
  endorsementReorderTemplates: (ids: string[]) =>
    ipcRenderer.invoke('endorsement:reorderTemplates', ids),
  endorsementCancelPolicy: (policyDocId: string, options) =>
    ipcRenderer.invoke('endorsement:cancelPolicy', policyDocId, options),

  // Signatures
  signatureGet: () => ipcRenderer.invoke('signature:get'),
  signatureGetForUser: (userId: string) => ipcRenderer.invoke('signature:getForUser', userId),
  signatureUpload: (imageData: number[], fileName: string) =>
    ipcRenderer.invoke('signature:upload', imageData, fileName),
  signatureUploadForUser: (userId: string, filePath: string) =>
    ipcRenderer.invoke('signature:uploadForUser', userId, filePath),
  signatureDelete: () => ipcRenderer.invoke('signature:delete'),
  signatureDeleteForUser: (userId: string) => ipcRenderer.invoke('signature:deleteForUser', userId),
  signatureGetAll: () => ipcRenderer.invoke('signature:getAll'),

  // Notification Groups
  notifGroupGetAll: () => ipcRenderer.invoke('notifGroup:getAll'),
  notifGroupAdd: (name: string, description?: string) =>
    ipcRenderer.invoke('notifGroup:add', name, description),
  notifGroupUpdate: (id: string, name: string, description?: string) =>
    ipcRenderer.invoke('notifGroup:update', id, name, description),
  notifGroupDelete: (id: string) => ipcRenderer.invoke('notifGroup:delete', id),
  notifGroupReorder: (ids: string[]) => ipcRenderer.invoke('notifGroup:reorder', ids),
  notifGroupGetMembers: (groupId: string) => ipcRenderer.invoke('notifGroup:getMembers', groupId),
  notifGroupSetMembers: (groupId: string, userIds: string[]) =>
    ipcRenderer.invoke('notifGroup:setMembers', groupId, userIds),
  notifGroupGetSubscriptions: (groupId: string) =>
    ipcRenderer.invoke('notifGroup:getSubscriptions', groupId),
  notifGroupSetSubscriptions: (groupId: string, eventTypes: string[]) =>
    ipcRenderer.invoke('notifGroup:setSubscriptions', groupId, eventTypes),

  // Daily Alerts
  dailyAlertsRunNow: () => ipcRenderer.invoke('dailyAlerts:runNow'),
  dailyAlertsGetLastRun: () => ipcRenderer.invoke('dailyAlerts:getLastRun'),

  // Notifications
  notificationsGet: (opts?) => ipcRenderer.invoke('notifications:get', opts),
  notificationsGetUnreadCount: () => ipcRenderer.invoke('notifications:getUnreadCount'),
  notificationsMarkRead: (id: string) => ipcRenderer.invoke('notifications:markRead', id),
  notificationsMarkAllRead: () => ipcRenderer.invoke('notifications:markAllRead'),
  notificationsDelete: (id: string) => ipcRenderer.invoke('notifications:delete', id),
  notificationsGetUsernames: () => ipcRenderer.invoke('notifications:getUsernames'),

  // Database Health
  getDatabaseHealth: () => ipcRenderer.invoke('db:getHealth'),

  // Column Preferences
  columnPrefsGet: (pageKey: string) => ipcRenderer.invoke('columnPrefs:get', pageKey),
  columnPrefsSet: (pageKey: string, columnIds: string[]) =>
    ipcRenderer.invoke('columnPrefs:set', pageKey, columnIds),

  // Bulk Operations
  bulkAssignFleet: (vesselIds: string[], fleetId: string) =>
    ipcRenderer.invoke('bulk:assignFleet', vesselIds, fleetId),
  bulkSetVesselStatus: (vesselIds: string[], isActive: boolean, restorePolicyIds?: string[]) =>
    ipcRenderer.invoke('bulk:setVesselStatus', vesselIds, isActive, restorePolicyIds),
  getInactiveVesselPolicies: (vesselIds: string[]) =>
    ipcRenderer.invoke('db:getInactiveVesselPolicies', vesselIds),
  bulkDeleteEntities: (entityIds: string[]) => ipcRenderer.invoke('bulk:deleteEntities', entityIds),

  // Report Builder
  reportBuilderGetSaved: () => ipcRenderer.invoke('reports:getSaved'),
  reportBuilderSave: (data) => ipcRenderer.invoke('reports:save', data),
  reportBuilderDelete: (id: string) => ipcRenderer.invoke('reports:delete', id),
  reportBuilderData: () => ipcRenderer.invoke('reports:data'),
  reportBuilderRun: (dataSource: string, config) =>
    ipcRenderer.invoke('reports:run', dataSource, config),

  // Document Templates
  fileSave: (data: Uint8Array, defaultName: string) =>
    ipcRenderer.invoke('file:save', data, defaultName),
  fileSaveDocx: (data: number[], defaultName: string) =>
    ipcRenderer.invoke('file:saveDocx', data, defaultName),
  docTemplateGetAll: (category?: string) => ipcRenderer.invoke('docTemplate:getAll', category),
  docTemplateGetById: (id: string) => ipcRenderer.invoke('docTemplate:getById', id),
  docTemplateAdd: (data) => ipcRenderer.invoke('docTemplate:add', data),
  docTemplateUpdate: (id: string, data) => ipcRenderer.invoke('docTemplate:update', id, data),
  docTemplateReplaceFile: (id: string, data) =>
    ipcRenderer.invoke('docTemplate:replaceFile', id, data),
  docTemplateDelete: (id: string) => ipcRenderer.invoke('docTemplate:delete', id),
  docTemplateReorder: (ids: string[]) => ipcRenderer.invoke('docTemplate:reorder', ids),
  docTemplateGenerate: (
    templateId: string,
    context: { vesselId?: string; policyId?: string; entityId?: string }
  ) => ipcRenderer.invoke('docTemplate:generate', templateId, context),

  // Custom Validation Rules
  validationRulesGetAll: () => ipcRenderer.invoke('validationRules:getAll'),
  validationRulesAdd: (rule) => ipcRenderer.invoke('validationRules:add', rule),
  validationRulesUpdate: (id: string, updates) =>
    ipcRenderer.invoke('validationRules:update', id, updates),
  validationRulesDelete: (id: string) => ipcRenderer.invoke('validationRules:delete', id),
  validationRulesReorder: (ids: string[]) => ipcRenderer.invoke('validationRules:reorder', ids),
  validationRulesRun: () => ipcRenderer.invoke('validationRules:run'),

  // Global Search
  globalSearch: (query: string) => ipcRenderer.invoke('global:search', query),

  // Recent Items
  recentItemsGet: () => ipcRenderer.invoke('recent:get'),
  recentItemsAdd: (itemType: string, itemId: string, itemLabel: string, itemSublabel?: string) =>
    ipcRenderer.invoke('recent:add', itemType, itemId, itemLabel, itemSublabel),

  // T&C Templates
  tcGetTemplate: (typeCode: string) => ipcRenderer.invoke('tc:getTemplate', typeCode),
  tcGetTemplateFile: (typeCode: string) => ipcRenderer.invoke('tc:getTemplateFile', typeCode),
  tcGetAllTemplates: () => ipcRenderer.invoke('tc:getAllTemplates'),
  tcListByType: (typeCode: string) => ipcRenderer.invoke('tc:listByType', typeCode),
  tcGetById: (id: string) => ipcRenderer.invoke('tc:getById', id),
  tcGetFileById: (id: string) => ipcRenderer.invoke('tc:getFileById', id),
  tcCreate: (data: {
    typeCode: string
    name: string
    kind: 'html' | 'docx'
    contentHtml?: string | null
    fileData?: number[] | null
    fileName?: string | null
    makeDefault?: boolean
  }) => ipcRenderer.invoke('tc:create', data),
  tcUpdate: (
    id: string,
    updates: {
      name?: string
      contentHtml?: string | null
      fileData?: number[] | null
      fileName?: string | null
    }
  ) => ipcRenderer.invoke('tc:update', id, updates),
  tcSetDefault: (id: string) => ipcRenderer.invoke('tc:setDefault', id),
  tcDeleteById: (id: string) => ipcRenderer.invoke('tc:deleteById', id),
  convertDocxBufferToPdf: (data: { docxData: number[]; fileName?: string }) =>
    ipcRenderer.invoke('convert:docxBufferToPdf', data),

  // File Manager
  fileManagerGetRoot: () => ipcRenderer.invoke('fileManager:getRoot'),
  fileManagerSetRoot: (rootPath: string) => ipcRenderer.invoke('fileManager:setRoot', rootPath),
  fileManagerReadDirectory: (dirPath: string) =>
    ipcRenderer.invoke('fileManager:readDirectory', dirPath),
  fileManagerReadTree: (dirPath: string, depth?: number) =>
    ipcRenderer.invoke('fileManager:readTree', dirPath, depth),
  fileManagerMoveFolder: (sourcePath: string, destParentPath: string) =>
    ipcRenderer.invoke('fileManager:moveFolder', sourcePath, destParentPath),
  fileManagerRenameFolder: (folderPath: string, newName: string) =>
    ipcRenderer.invoke('fileManager:renameFolder', folderPath, newName),
  fileManagerCreateFolder: (parentPath: string, name: string) =>
    ipcRenderer.invoke('fileManager:createFolder', parentPath, name),
  fileManagerExists: (filePath: string) => ipcRenderer.invoke('fileManager:exists', filePath),
  fileManagerHealthCheck: () => ipcRenderer.invoke('fileManager:healthCheck'),
  fileManagerOpenInExplorer: (filePath: string) =>
    ipcRenderer.invoke('fileManager:openInExplorer', filePath),
  fileManagerOpenFile: (filePath: string) => ipcRenderer.invoke('fileManager:openFile', filePath),

  // DOCX-to-PDF Conversion
  convertDocxToPdf: (docxPath: string) => ipcRenderer.invoke('convert:docxToPdf', docxPath),
  convertCountPdfPages: (pdfPath: string) => ipcRenderer.invoke('convert:countPdfPages', pdfPath),
  convertMergePdfs: (pdfPaths: string[], outputPath: string) =>
    ipcRenderer.invoke('convert:mergePdfs', pdfPaths, outputPath),
  convertSetDocxPageStart: (data: { fileData: number[]; startPage: number }) =>
    ipcRenderer.invoke('convert:setDocxPageStart', data),
  convertBuildPolicyWithTC: (data: {
    policyDocxData: number[]
    tcTypeCode: string
    filePrefix: string
    policyNumber?: string
    policyTypeTitle?: string
    countOnly?: boolean
    totalPages?: number
  }) => ipcRenderer.invoke('convert:buildPolicyWithTC', data),
  tcScanPick: () => ipcRenderer.invoke('tcScan:pick'),
  tcScanAppend: (data: {
    tcTypeCode: string
    filePrefix: string
    policyNumber?: string
    policyTypeTitle?: string
  }) => ipcRenderer.invoke('tcScan:append', data),

  // Signed scans (a policy made outside the app)
  scanGetFolder: () => ipcRenderer.invoke('scan:getFolder'),
  scanSetFolder: (folder: string | null) => ipcRenderer.invoke('scan:setFolder', folder),
  scanList: () => ipcRenderer.invoke('scan:list'),
  scanRead: (scan) => ipcRenderer.invoke('scan:read', scan),
  scanReadJoined: (scan, added) => ipcRenderer.invoke('scan:readJoined', scan, added),
  scanTarget: (vesselPolicyId: string, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('scan:target', vesselPolicyId, chosenFolder, when),
  scanNewTarget: (policy, chosenFolder?: string | null, when?) =>
    ipcRenderer.invoke('scan:newTarget', policy, chosenFolder, when),
  scanReadPage: (image: Uint8Array) => ipcRenderer.invoke('scan:readPage', image),
  scanSaved: (vesselPolicyId: string) => ipcRenderer.invoke('scan:saved', vesselPolicyId),
  scanSave: (req) => ipcRenderer.invoke('scan:save', req),
  scanCreateEmail: (mail) => ipcRenderer.invoke('scan:createEmail', mail),
  scanOpenFile: (vesselPolicyId: string, name: string) =>
    ipcRenderer.invoke('scan:openFile', vesselPolicyId, name),
  scanRemoveFile: (vesselPolicyId: string, name: string) =>
    ipcRenderer.invoke('scan:removeFile', vesselPolicyId, name),
  scanOpenFolder: (vesselPolicyId: string) => ipcRenderer.invoke('scan:openFolder', vesselPolicyId)
}

// Expose curated API to renderer via context bridge
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
}
