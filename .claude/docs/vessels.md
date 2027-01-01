# Vessels, Fleet & Directory

Vessel detail, documents and the annual rule, document history, audit log, vessel list and filters, surveys and warranties, fleets, analytics, Directory / entities, flag states, address book. Read with the root CLAUDE.md (architecture, IPC chain, migrations, code style).

### Vessel Summary (2026-12-24)

`components/VesselSummary.tsx`, a strip in the vessel page's header (hidden while editing): the active covers with end date and premium (amber within 30 days, red when ended; an ended one is hidden when the cover is in force again; "No cover in force"), documents missing / expired / expiring (the Documents tab's own counts), last survey, open defects and the next survey warranty deadline. Each part opens its tab. Survey facts come from `useVesselTabStatus`, which reloads after any save. Shown only once the policies were read (a failed read shows nothing rather than "No cover").

The premium in the summary, and the value and premium on the policy card, count the endorsements made (`EndorsedFigures.tsx`, 2026-12-29).

### Vessel Detail Navigation

- **Header card** (redesign 2026-10): name, flag, Active/Inactive pill, sanctions badge, labelled key facts, actions. The boxes that repeated the tabs under it are gone (2026-12-24): each tab carries its number instead (`useVesselTabStatus`: documents to fix in red or expiring in amber, active policies, open quotations, open defects), the detail on hover, reloaded after every save
- **Notes panel** (`VesselSidePanel`): beside the tabs, latest 3 notes + quick add (vessels:edit, Ctrl+Enter), reloaded after every save in the app (`vc-save-end`, 400 ms debounce); "All notes" opens the notes window; hidden/shown per computer (localStorage `vessel_side_panel`); under 1440 px of window width it is not shown and the header's Notes button opens the notes window. What changed is on the Activity tab only
- **New quotation** (header, quotations:create): type menu → draft quotation with the vessel already added via `addRegistryVessel` (`utils/addRegistryVessel.ts`, shared with the quotation Vessel tab: particulars, assureds by role order, c/o as broker, customer from the vessel's active policy of the same type)

- **Sections**: Toggle between Documents, Assured, Surveys, Policies, and Activity views via `detailView` state
- **External Navigation**: `initialSection` prop allows navigating directly to any tab
- **Navigation Chain**: App.tsx → VesselManager (initialVesselSection) → VesselDetail (initialSection)
- **Section Values**: `'documents'`, `'assureds'`, `'surveys'`, `'policies'`, `'activity'`
- **Class and flag when editing**: class = `MultiSelect` (asks replace or add), flag = `Combobox`, found by name or ISO3 code, with a + beside it to add a missing one.
- **Stale classification IDs**: The seeding `useEffect` checks `validIds.length === 0` (IDs that match current `classSocieties` list), not just `vesselClassificationIds.size === 0`. This handles the case where the junction table has IDs for societies that were deleted and re-added with new UUIDs.

### Vessel Activity Tab (Merged History + Timeline)

Unified activity view inside `VesselDetail.tsx` (rendered when `detailView === 'activity'`). 

- **Merged data**: Aggregates audit log entries + timeline events (documents, policies, surveys, warranties, sanctions) into a single chronological view
- **Audit entries**: Show old→new values with strikethrough styling + "by username"
- **Search**: Single search input filters across all event types (field names, values, descriptions)
- **Filters**: Type chips + date range for timeline events
- **Layout**: Vertical timeline with month+year headers, colored icons per type
- **Assured changes**: Assured Added/Removed/Role changes logged in vessel_audit_log with purple icon, clean titles without "changed" suffix

- **Same-day events of one type** are grouped with a count; the default range is the last 12 months

### Renaming linked files (2026-10-31)

A file linked to a vessel / entity document is renamed IN PLACE first (`nameLinkedDocument` in main/index.ts, helpers in `src/main/documentNaming.ts`), in `db:upsertVesselDocument` and `entityDocs:upsert`, so every upload screen gets it:
- Name: `OWNER - CODE - YYYY-MM-DD` + the original extension. OWNER = vessel name (upper case) or the entity name without company status words (Ltd, Co, SA, SAL, SARL, LLC, DMCC, FZE... `cleanCompanyName`); CODE = the type's **file code** (`document_types.short_code` / `entity_document_types.short_code`, edited in Settings > Document Types / Entity Document Types, column "File code", `DocTypeCodeInput`; case kept: abbreviations in capitals (COR, SMC, DOC, UTM, KYC), other words capitalised (Class, PI App, Incorporation); seeded once by type name, `migration_doc_short_codes_v1`, user 2026-10-31, never over a code already set), else the type name (custom vessel types always use the name); date = the UPLOAD date. Name taken -> ` (2)`, ` (3)`...; never overwrites
- Not renamed: a file the app already links anywhere (vessel_documents, entity_documents, document_history: e.g. one letter linked to two types), so no other link breaks; a missing file; a file already carrying the name. Only NEW uploads (existing files were not renamed, user choice)
- A failed rename (file open in another program, read-only folder) links the file under its own name; the handler returns `renameError` and the upload screens show it as a warning toast
- Because names now differ per upload, a newer file no longer replaces the old one on disk, so Document History keeps real earlier files

### Filing several documents at once (2026-10-31)

`DocumentFiling.tsx` (one review window `FilingReview` for both ways in):
- **Vessel page**: a drop bar on the Documents tab (`documents:upload`) + "Choose files" (multi-select); the vessel is known, only types are guessed. Since 2026-12-04 the bar is hidden until the "File documents" toolbar button opens it (remembered per PC, localStorage vessel_doc_filing_open); files dropped while it is hidden go to the global filing window
- **Anywhere** (`GlobalDocumentFiling`, mounted in App): App's window drop guard (which stops a dropped file opening as a page) sends files NO drop area took (`!e.defaultPrevented`) as `UNHANDLED_DROP_EVENT`; a hint shows while dragging files. Also opened empty by the Vessels page button "File documents" and Ctrl+K (action `file-documents`, `OPEN_FILING_EVENT`). The VESSEL of each file is guessed too (`guessVessel`): an IMO number (valid check digit) in the file name, then in the text; else the longest vessel name (3+ letters in the file name; in the text only 6+ letters or two words); same name on two vessels -> the active one, else no guess. Review rows get a Vessel column (picking another vessel loads its folder / custom types / current files via `docFiling:vesselInfo`); a folder line per vessel; filed per vessel; `DOCUMENTS_FILED_EVENT` reloads an open vessel page
- One file uploaded or dropped on a document row goes the same way since 2026-12-23 (`linkUpload` -> `docFiling:file`): moved to the documents folder (asked once per vessel), renamed, linked. Never moved: a file already in that folder or below it, or one linked elsewhere (`isLinkedFile`: one DOC certificate used by several vessels)
- Compliance rate of the vessel / fleet PDF and Excel reports counts only files that have not expired (`countsAsCompliant`, user 2026-12-23)
- Entities are not filed this way (their files are spread across vessel folders): they keep the rename-in-place upload on the entity panel
- Dropped files with a path are used where they are; a file without one (a dragged Outlook attachment) is saved to `%TEMP%/vc-filing/<uuid>/` first (`docFiling:stage`). NOT yet tested with a real Outlook drag: the user will try it after the deploy
- `docFiling:analyze(vesselId | null, paths)` (returns files + `vessels` info map): file type rules (`validateFileExtension`, blocked = red row); type guessed by `guessDocumentType` (`src/main/documentMatching.ts`): file name first (short code, type name, built-in synonyms: registry/COR/REG, class, SMC, DOC, dry dock, UTM, P&I / Hull application, crew list / contract, salaries / wages, KYC, incorporation...); only when the name says nothing, the text of a PDF (first 3 pages) / DOCX via the file reader utility process (`runFileReader`, mode `text`; scanned PDFs have no text). One-word phrases count only in file names; in the text the earliest phrase (the title) wins; a tie = no guess
- Review Modal: per file the type (prefilled, "Skip"), how it was recognised, "Replaces X (kept in History)", an optional expiry. File is blocked until every row has a type or Skip, files of one type have a choice, and a folder. **Several files of one type** (user 2026-12-23, `SameTypeFiles`, rules in `src/shared/documentFiling.ts`): a panel above the list per type: join into one PDF (drag order, one expiry; PDF / JPG / PNG, `JoinFilesService`, the originals stay where they are) or keep one (filed last, so the others become its Document History; those are named "... earlier" and the current one gets the plain name). Suggested: reports = join; others = keep the latest expiry when every file has a date and one is latest; no dates at all = join, except certificates; else the user chooses. When an older file fails, the current one of that type is not filed either (alone on a retry, the older one would replace it). A file that failed stays in the list and can be filed again with another choice. **Preview** (eye button, `FilePreview`): PDF and pictures in the app, other files in their own program
- A suggested vessel folder is taken with **Use it** (same checks as choosing it), or another one is chosen
- **Folder follows the policy's year** (user 2026-12-24, `src/main/documentsFolder.ts`, pure rule `documentYears`): documents go to `{vessel}\{year}\Documents`, year = the one the vessel's newest policy IN FORCE started in (status active, start <= today <= end; Nov 2026 policy + document in Feb 2027 = 2026); none in force = the calendar year. A renewal within `RENEWAL_DAYS` (60; an active policy ending, or a recorded one starting) with a LATER year: the user is asked "current policy or new one" every time (radios per vessel in the filing window, File blocked until answered; `choiceDialog` for one file, with "Another folder..."), nothing is preselected. **December** (`yearsToAsk`, user 2026-12-24): when the vessel's folder has none for the year yet (`2026-2` counts) the user chooses this year or next year instead of the app making it; a vessel with no policy in force whose next year's folder exists goes there without a question. Only one question is ever asked, the renewal one first (`documentsPlaceFor` -> `DocFilingPlace.choice`). Other months: made without asking
- `vessels.documents_folder` keeps a full path, only its year is swapped on use (`documentsFolderFor`; `2026-2`, `Document`, sub-folders kept; a path without a year stays as it is). The vessel's folder or a year folder may be picked (`docFiling:place` -> its Documents). Remembered from the first filing or the Folders window only: "Change..." and "new policy" are for that filing. First pick also sets the policy folder when it has none and the folder is named like the vessel. The year folder is made at filing, only when the folder above it exists. A file already in the same Documents folder of another year stays there. None chosen yet -> suggested: the vessel's folder found from its linked documents, else the folder most of them are in; the user must confirm it
- **Folders** button (vessel page, Documents and Policies tabs, `VesselFoldersModal`, 2026-12-24; the documents folder shown is the one of the policy's year): shows, opens and changes the documents folder (`documents:upload`) and the policy folder (`policies:manage`); audited; files already filed are not moved
- **Folders of all vessels** (2027-01-01; Ctrl+K, the Folders window, the address window; `AllVesselFolders.tsx`, `vesselFolders:*`, `main/vesselFolderFill.ts`): the vessels without a policy or documents folder, with the one above their documents that has their name; the share is looked through once (`walkForVessels`) for the others. Ticked in advance only when it is the one folder, no other vessel has it, it is not among the terminated risks and the number of its newest active policy (the P&I one first; without an active one its last policy) is in a file name there, at most two folders deep (`folderNumbers`, `holdsPolicy`: tried on the office's file names, 404 of 404 right); the rest is for the user (several folders, another name, found by name only, not found). Sets both folders, only where there is none; nothing on the disk changes. `vesselFolderAbove` takes the outer folder when one with the vessel's name is inside its year folder. Needs `policies:manage` and `documents:upload`
- **Moved outside the app** (2027-01-01; `shared/movedFiles.ts` paths, `main/movedFiles.ts` disk, `main/mysql/movedFiles.ts` records, `MovedFiles.tsx` on the vessel page and `EntityEditPanel`, `movedFiles:*`): a folder or file renamed or moved on the same disk keeps the ID Windows gave it (`ino` + `dev`, the same by local path and network name); `file_ids` holds them per stored path (key = SHA-1 of `pathKey`).
  - Looked at only when a vessel or company is opened, in the background; never at the start. Only "not found" counts as gone: a share that is off, slow or closed says nothing (`away`). Only paths below the office folder (File Paths setting, else the usual one)
  - Gone with a saved ID: searched beside the old place, then the whole share to 4 levels, one search at a time (not found: a pause of 3 minutes, 10 when part of the share was closed or slow, and only a whole search writes `lost_at`); the top folder that moved is taken, one file seen before must be in it. Then EVERY saved path below it is corrected in all tables (`SOURCES`: add a new path column there), in one transaction, `updated_at` kept, with a line in the history of each vessel. A folder made again at the old place: only what went along
  - Without an ID (copied, or lost before the IDs were saved): a folder with the vessel's name (`findVesselFolders`, `holdsPolicy`) or one file with the same name is only suggested, "Is this it?"; else the user chooses the folder or says "They are gone" (`ignored_at`)
  - `folder_moves` keeps what each record had: Undo on the message and in the Folders window; the same move is not made by itself again. Confirming, choosing, Undo: `documents:upload`
  - IDs are saved when a vessel is opened, when a screen checks its files (`fs:existsMany`) and once for all after the update (`rememberAll`, one PC, a minute after its start; kept only where 60% of the files are seen). `file_ids_root` = the office folder's own ID: another disk at the same path counts as `away`, nothing is looked for or written, and a start on the office's new disk saves all IDs anew. The app never moves or renames anything on the share here
- `docFiling:file(vesselId, folder, items)`: each file is MOVED into the folder (rename; other drive / undeletable source = copy then try to delete; a file already in the folder stays; name taken -> " (2)"), then linked through `linkVesselDocument` (same as one upload: renamed VESSEL - CODE - date, earlier file to History, activity + audit). Per-file results; failed rows stay in the Modal

### Document History (earlier files)

Vessel and entity documents keep their earlier files as LINKS (never copies; a file saved over on disk is gone):
- **Table**: `document_history` (owner_type 'vessel' | 'entity', owner_id, document_type_id, file_path, expiry/received dates, uploaded_at/by, action 'replaced' | 'removed', replaced_at DATETIME(3), replaced_by)
- **Archived in the adapter**: `upsertVesselDocument` / `upsertEntityDocument` when the path changes (a new file or '' = unlink), `deleteVesselDocumentById`, `deleteEntityDocument` (`archiveDocument`). Same-path upserts (required toggle) archive nothing
- **Restore** (`restoreDocumentVersion`): the earlier file + its dates become current, the current file goes into the history; vessel = `documents:upload`, entity = `entities:edit`
- **UI**: `DocumentHistoryModal` from "History (N)" on the vessel document cards, the clock button in the table view (VesselDetail) and the entity document rows (EntityEditPanel); open / show in folder / make current
- **Activity**: a vessel file change is audited as `{doc type} file` old name -> new name ('unlinked')
- Merging entities moves the source's history to the target (and keeps the source's file there when the target has its own); `remapAllFilePaths` remaps history paths (and `entity_documents`, which it missed before)
- IPC `docHistory:list(ownerType, ownerIds[])`, `docHistory:restore(historyId)`

### Expiry date read from the file (2026-12-23)
- `docFiling:readExpiry(path)` -> `{ date, words, scan } | null`, called by the Document dates window and per row by the filing window AFTER they open: never holds them up, never replaces a date the user typed. The date is filled in with the words it came from; the user checks and saves. Annual types are left out
- `findExpiryDate` (`src/shared/expiryDate.ts`, pure): only a date that belongs to an expiry label (English / French), day first; tables are matched label by label. Two different expiry dates, captions under their dates, a column of dates, or an expiry not after the issue date = nothing. A wrong date is worse than none; never uses the file name
- A PDF without text, one that speaks of an expiry without a readable date in its text (form fields, tables), or a jpg / png is read as a picture: `parser.js` mode `render` draws the page as displayed (first 3 pages, stops at the first with an expiry), then the SIC letter OCR reads it. One file at a time, 10-20 s per scan, in the background. Needs the 8.1.0 installer
- **Two readings must agree**: the OCR now and then takes one digit for another (seen: 10/09 read as 12/09, "1st" as 15), so each page is read at two sizes (a third decides when only one saw a date); different dates = nothing. "15 day September" without st / nd / rd / th is refused in scans
- A table row may have a place between its dates (St Kitts: issue date, place of issue, expiry); Panama's Spanish repeats are dropped. "Not later than" counts only in a sentence about validity
- Tried 2026-12-23 on real certificates of 17 vessels, 16 flags. Handwritten or badly stamped dates stay empty

### Vessel Document Expiry (Documents tab)

- **Expiry clear button**: an explicit × beside the date (`DateInput`) when one is set; calls `updateVesselDocumentExpiry(..., null)`.
- **No dates popup for annual documents**: after linking a file of an `annualRenewal` type the dates popup (`DocumentDatesModal`) is skipped when the vessel has a P&I / H&M end date (received = today is set by the upload; a toast names the policy end date). Without a policy end date it still asks (the document's own date is then the fallback). The table view (VesselDetail `askDocDates`)
- **No expiry inheritance**: `uploadDoc` sets `expiryDate: undefined` (not `existing?.expiryDate || undefined`) so a newly uploaded file never inherits the previous file's expiry date.
- **Annual doc expiry row**: shows P&I date as a read-only cyan badge if found, plus an always-editable `DateInput` for the document's own stored expiry (with clear button). The doc's stored date is the fallback for compliance when no P&I policy end date is configured.

### Vessel Audit Log (`adapter.ts` — `updateVessel`)

The audit loop in `updateVessel` has two special normalizations:

- **Numeric fields** (`builtYear`, `grossTonnage`): MySQL `DECIMAL` columns return `"4737.00"` as a string from raw SELECT queries, but TypeScript sends `4737` as a number. Normalize both sides with `String(parseFloat(val))` before comparing to avoid false audit entries on every edit.
- **Customer field** (`customerId`): Before writing the audit entry, both old and new UUIDs are resolved to entity names via `SELECT id, name FROM entities WHERE id IN (?)`. Stores readable names instead of UUIDs in the log.
- **Assured changes**: Assured Added/Removed/Role changes logged as audit entries with field names like "Assured Added", "Assured Removed", "Assured Role". Purple icon in Activity tab, clean titles without "changed" suffix.

### Vessel List

- **Sanctions Column**: OfacBadge displayed in separate column (not inline with vessel name)
- **Flag Icons**: Flag state shown as icon next to vessel name using `flag-icons` CSS package. Hover tooltip shows `Name (ISO3)` e.g. "Panama (PAN)" (also on the VesselDetail header flag).
- **Customer (Legacy) column removed**: customer is policy-level now; the column, its inline editor, and the customer-type modal were deleted from VesselManager.
- **New vessel** (`AddVesselForm.tsx`, 2026-12-23): one form with all particulars, class and fleet, plus "Paste from email" (`parseVesselText`). `addVessel` saves the row and its class links in one transaction and returns the stored record. The fields and the paste window (`VesselParticulars.tsx`, `utils/vesselParticulars.ts`) are shared with the quotation's typed vessels. A quotation keeps a flag / type / class that is in no list as text; a vessel record links to the lists, so `resolveParticulars` refuses it (hint under the field, error on save), never drops it. "NK / INTLREG" = two societies. "From scan" on the Vessels page fills the same form from a signed policy (`initial`; see Signed scans in policies.md).
- **VesselDetail "Copy details" button**: copies `M/V <name>, Type <type>, Flag <flag>, Built <year>, GT <gt>, IMO <imo>`.

### Custom Vessel Document Types

Per-vessel custom document types beyond the global admin-defined ones:

- **Table**: `vessel_custom_doc_types` (id, vessel_id, name, description, order_index)
- **UI**: "Custom" button in VesselDetail document table header opens inline add form
- **Behavior**: Custom docs appear in same table after global types with "(Custom)" label
- **Reports**: Custom doc types included in PDF/Excel exports

### Annual Document Compliance Rule

For `annualRenewal = true` document types, the effective expiry is inherited from the active P&I policy via `resolveEffectivePolicyExpiry()` (`src/renderer/src/utils/policyUtils.ts`) instead of the document's own expiry date.

- **Priority**: P&I policy end date → Hull & Machinery end date → document's own stored expiry date
- **`resolveEffectivePolicyExpiry(policies)`**: filters `status === 'active'`, matches policy name containing "p&i" or "protection" first, then "hull" or "h&m". Looks for a characteristic whose name contains "end date" and returns its `valueDate`.
- **Short-cycle rule**: if `(expiryDate − receivedDate) < 60 days`, the document is treated as **Compliant** even when it would otherwise be flagged "Expiring Soon". Rationale: a document placed today against a P&I policy expiring in 30 days was intentionally uploaded knowing its short remaining life.
- **Helper**: `annualShortCycle(expiry, received)` — returns `true` if span < 60 days
- **Applied in**: one shared rule in `utils/docStatus.ts` (`effectiveDocExpiry`, `getDocStatus`, `isDocExpired`) used by the vessel Documents tab, Home and the Compliance Center (they now count the same expired documents; "expiring soon" is 60 days on the vessel page, 30 in the Compliance Center). Home and the Compliance Center get each vessel's P&I / H&M end date from IPC `policies:getVesselPolicyExpiries`. `ReportService.ts` still has its own copy (exports unchanged)
- **Loading order**: the vessel's policies are loaded in `VesselDetail.loadData()` (not on the switch to the Policies or Surveys tab), or the Documents tab has no policy end date to work with.

### Vessel Active Status

Vessel lifecycle management with cascade behavior:

- **Field**: `vessels.is_active` (BOOLEAN, default TRUE)
- **Deactivation Cascade**: Setting `is_active = false` automatically sets all vessel's active policies to `'inactive'`
- **Filtered Views**: Renewals, survey list, and open defects queries all filter by `v.is_active = TRUE`
- **Audit Logged**: Status changes recorded in vessel audit history

### Vessel Type (FK-based)

Vessel type stored as FK reference, not text. Renaming a type in settings auto-reflects on all vessels.

- **Field**: `vessel_type_id` (FK to `vessel_types`) on `vessels` table. Legacy `vessel_type` text column kept as fallback.
- **Queries**: `getVessels`/`getVesselsPaginated` use `COALESCE(vt.name, v.vessel_type)` via LEFT JOIN
- **Migration**: Auto-matches existing text values to `vessel_types` by name (case-insensitive), creates missing types
- **VesselDetail**: Dropdown uses `vt.id` as value, not name
- **Audit log**: Resolves vessel type IDs to names for readable history

### Rebuilt Year

- **Field**: `vessels.rebuilt_year` (nullable)
- **Edit**: Hidden "+ Rebuilt Year" button, expandable
- **Display**: "1972/1992" in quotations/reports, "Built: 1972 - Rebuilt: 1992" in policies

### Class = the links only (2026-11-30)

- The class is `vessel_classifications` (vessel -> `classification_societies`, several = dual class). `vessels.classification_society` is a COPY the adapter rebuilds (`syncVesselClassText`: IACS first, abbreviations, " / ") on every `setVesselClassifications`, and for the linked vessels when a society is renamed / deleted (deleting a society now removes its links). Exports, reports, endorsement triggers and audit keep reading the copy. VesselDetail no longer saves a typed class (no link = no class); `createVesselFromQuotationVessel` links the quotation's class by name / abbreviation ("NK / INTLREG" = two links)
- "TBA" (To Be Advised) is a list entry for quotations whose class is not given yet; it counts as no class in Data Quality
- One-off data cleanup 2026-11 (lists merged, typed classes linked, registry numbers moved): scripts in `Documents\Vessel Compliance archive\data-fixes` (moved out of the project 2026-12-30), run by the user on prod; review page with the decisions: claude.ai artifact (see memory project_vessel_data_cleanup)

### IMO and Registry No. (2026-11-30)

- `vessels.registry_number` / `quotation_vessels.registry_number`: the flag registry / official number of a vessel without an IMO number. `imo_number` stays NOT NULL ('' = none); an empty IMO is never a duplicate on add
- New vessel needs one of the two; editing allows neither (placeholders kept for later) but warns. `shared/vesselNumbers.ts`: `isValidImo` (check digit), `imoWarning` (shown under IMO fields: vessel page, Register Vessel, quotation vessel card), `vesselNumber` (what documents print: IMO, else "Registry No." label / "Reg. X" in an IMO column: blue cards, policy / DA / CA vessel tables, quotation vessel table; templates get `{{registryNumber}}`)
- Search (vessel list, Ctrl+K) finds the registry number; the survey Excel import falls back to it when the sheet's IMO matches no vessel; quotation->vessel conversion puts a non-7-digit number in Registry No.

### Vessel and document input checks (A-Z test 2026-12-23)

- `addVessel` / `updateVessel` (adapter): name trimmed and required, IMO stored by `normalizeImo` ("IMO 9074729" = 9074729), an IMO of another vessel is refused naming that vessel (on edit only when the IMO changed: `assertImoFree`). The vessel page also refuses a built / rebuilt year outside 1900 to next 5 years and a GT of 0 or less (`particularsProblem`)
- Set inactive lists the active policies that become inactive. Set active (`ReactivateVesselsModal`, same for one vessel and bulk) lists the inactive policies to tick: those still in force are ticked, ended ones are not; only the ticked ones come back (`bulkSetVesselStatus(..., restorePolicyIds)`, one transaction). `updateVessel` no longer restores policies by itself
- Documents tile, filter chips and the vessel list count the same rows (`docCounts` in VesselDetail, custom types included; a file gone from disk = missing). The first file linked is in the Activity ("X linked")
- `fileProblem` (main): an empty file or a .pdf without a PDF header is refused by `fileTypes:validateFile` and shown as blocked in the filing window
- Document dates: year 1950 to 2100 (`assertDocumentDate`); an untouched inline date saves nothing
- Duplicated documents: dates and file changes go to the row by its id (`docId` / `doc.id`), before it was the first row of the type
- Deleting a vessel also removes its document history, and the documents / history / addresses / notes of the companies deleted with it

### Vessel Classification Change

- **Confirmation modal**: When selecting a new class and one exists, asks "Replace" or "Add Alongside"
- **Prevents accidental dual-class**: Users who meant to change class won't accidentally add a second one

### Entity Classification (IACS Priority)

- **IACS first**: When a vessel has dual classification societies, IACS member is always displayed first
- **Applied to**: VesselDetail display, quotation exports, policy exports

### Vessel Filter ("More filters" on the Vessels page)

No longer a page of its own (2026-10-17, it overlapped the Report Builder): `VesselFilter.tsx` is the "More filters" panel of the Vessels page. VesselManager shows it instead of the plain list (`showFilters`; stays on when coming back from a vessel it opened); `navigateTo({ tab: 'vessels', sub: 'filter' })` opens it (feature `vessel-filter`). Printable / shareable output belongs in the Report Builder, whose Vessels source has the same criteria.

- **Criteria**: policy types (+ active / expired), vessel type, flag (incl. unassigned), class, year built, GT, customer + broker/direct, vessel status; AND / OR
- **Customer**: from the vessel's ACTIVE policies (`getAllVesselDynamicPolicies`, loaded once), never the legacy `vessels.customer_id`
- **Saved views**: per computer (localStorage `vessel_filter_views`); Excel export; tick two results to Compare
- **Navigation**: clicking a result opens the vessel; "Vessel list" goes back to the plain list

### Vessel Comparison

- **Component**: `VesselCompareModal.tsx` (loads everything itself from two vessel ids)
- **Where**: Vessels page Bulk select with exactly 2 vessels ticked -> "Compare"; or tick 2 results in More filters
- **Modal**: Side-by-side: General info, Policies, Documents, Sanctions

### Bulk Operations

- **Vessel Table**: Multi-select with toolbar (Assign Fleet, Change Status, Export, Clear)
- **Entity Table**: Multi-select with toolbar (Export, Delete, Clear)
- **Hidden by Default**: the "Bulk select" button shows the tick boxes, "Done" hides them

### Fleet Dropdown (Vessel List)

Per-vessel fleet assignment uses a searchable combobox:

- **Search**: Type to filter fleets by name
- **Sorted**: Fleets listed alphabetically
- **Create inline**: "Create Fleet" button at bottom of dropdown, Enter to confirm
- **Filter dropdown**: Fleet filter in toolbar also sorted alphabetically

### Condition Surveys
Vessel inspection tracking with defects management:
- **Surveyors**: Directory of surveyor companies (`SurveyorDirectory.tsx`) — table + slide-in panel layout (see UI Pattern below). Stats strip: Total Surveyors / Total Surveys / Open Surveys. Slide-in panel shows per-surveyor survey history with OPEN / CLOSED / NO DEFECTS status computed from defects (open=0 → CLOSED, no defects → NO DEFECTS). Add/Edit via modal.
- **Surveys**: Condition surveys attached to vessels (`ConditionSurveyManager.tsx`) with date, surveyor, type, location. One survey shown at full width (default the first, `expandedSurveyId`) with its notes, attachments and defects. With 2+ surveys a dropdown in the survey header picks it (date · type · surveyor · open count); the left column of survey cards was removed 2026-12-18 (it took a third of the page). Defect rows: the description keeps a readable width and the badges wrap (a narrow window used to squeeze the text to one word per line)
- **Survey List**: Cross-vessel survey overview (`ConditionSurveyList.tsx`) with search, navigates directly to vessel's survey section. Sortable columns (vessel, date, type, surveyor, location, defects); default sort: date desc.
- **Defect import** (Word/PDF of the report's "Deficiencies & Recommendations" pages): parsing rules in `src/main/workers/defectParser.ts` (pure, testable); `parser.ts` is the entry. Word files are read from their TABLE rows (exact); PDFs from text, where a defect starts at a reference line (`7.6`, `13`, `8.4 / 27.2`, `N/I 3`, `01`) and runs to the next one (multi-line text and numbered sub-items stay together; page headers, NOTE and signature lines are skipped). Items in "This section is for the observations and the outstanding tests" get severity `Observation`. A "time scale" / "time for rectification" line becomes the due date counted from the report's survey date (`10 day`, `3 month`, `on week`; `immediately`/`ASAP` = survey date); an event time scale (`at next dry dock`, `before next sailing`, `upon completion of job`) is stored as `survey_defects.due_event` instead. Wrapped reference cells (`10.1`/`0/1`/`0.1`/`1` = `10.10/10.11`) are rejoined; an item after a time scale with no reference is imported with number `-`. A trailing date only counts as due when worded so (`due`, `by`, `before`...). Re-importing skips defects already on the survey (same ref + text).
- **Import from Excel** (2026-11-26, Surveys tab button, `SurveyExcelImport.tsx` + `utils/surveyExcelParser.ts` (renderer, pure) + `importSurveyExcel` (adapter, `dryRun` for the preview)): the defects workbook, one sheet per survey. A sheet is recognised by A1/B1 (`Type | Survey` / `Deadlines` / `Alerts`), never by its name; rows 1-11 = label in A, value in B (Vessel, IMO, Survey = S1, Survey date, Survey kind, Surveyor, Place, Line, Survey ref, Documents), headings row 13, lines from row 14 (columns found by heading: Item, Report ref, Defect, Wording, Area, Kind, Status, Last update, Last update by, Last note, Reservation, History, Due, Due condition).
  - **Matching**: vessel by IMO; survey by vessel + `condition_surveys.survey_code` (S1); defect by VESSEL + item number (`defect_number` = D1; unique per vessel, a later survey continues D25...), whichever survey holds it. A matched defect gets status, last update / by / note, history, due date (closing sets closed_at/by from the last update; reopening clears them) + its import note lines; new ones are added. Surveyor matched by name (either contains the other), else created; no surveyor / date / id / unknown IMO = that survey skipped with the reason in the preview
  - **Fields** (migration): `condition_surveys.survey_code`, `cover_line` (P&I / H&M, editable in the survey form, shown on the card); `survey_defects.report_ref`, `area` (filter in DefectManager + chip), `defect_kind` (`not_surveyed` = "Not surveyed / not tested", excluded from cover until tested; NOT severity Observation), `last_update`, `last_update_by`, `last_note`, `history` (shown when the defect is expanded)
  - **Notes**: defect notes get "Due condition: ...", "Reservation: ..." and "Text auto-generated, not the surveyor's wording" (Wording = Generated...); a re-import replaces only those lines. Deadlines / Alerts sheets become "Deadline T1 · date: ..." / "Alert A1 · date · kind: ..." lines in the notes of the vessel's latest survey of the file (alerts may be about the vessel); a re-import replaces lines of the same kind
  - **Documents** named in B11 are attached when they sit next to the Excel (path from the dropped file); missing ones are skipped silently; never attached twice
- **Defect import process**: the parser runs in an Electron `utilityProcess`, NOT a worker thread - pdf.js in a main-process worker thread caused native crashes of the whole app on repeated PDF imports. pdf.js treats non-'browser' Electron processes as web pages, so `parser.ts` hides `process.type` before requiring pdf-parse. Since 2026-12-23 it runs from the running build (`forkWorker`, see app.md), so parser changes ship in hot-updates.
- **Due event**: `survey_defects.due_event` (VARCHAR, nullable) holds an event deadline instead of a date ("At next dry dock"). Editable in DefectManager next to the due date (with suggestions), shown as "Due: ..." and never counted as overdue.
- **Defects**: Each survey can have multiple defects (`DefectManager.tsx`) with severity (optional), status (OPEN/CLOSED), due dates. Due date can be cleared (passes `null` to adapter, not `undefined` which skips the update).
- **Defect Notes**: Notes button visible for all defects with notes (not just closed), shows both general notes and closure notes
- **Attachments**: Multiple file attachments per survey (reports, photos, certificates)
- **Survey Status**: Automatically shows "SURVEY CLOSED" when all defects are closed
- **Closure Tracking**: Defects track who closed them, when, and optional closure notes

### Survey Warranties & Follow-Up

Cross-vessel warranty and endorsement tracking system:

- **WarrantyManager** (`src/renderer/src/components/WarrantyManager.tsx`): Per-survey warranty management embedded in `ConditionSurveyManager`. Tracks warranty items with deadline type (date/voyage/voyage+date), reference number, status (OPEN/CLOSED), notes, and sent reminders.
- **SurveyFollowUp** (`src/renderer/src/components/SurveyFollowUp.tsx`): the Due (list) and Endorsements to send tabs of the Surveys page (`SurveysPage.tsx`: Due with List / By month, Endorsements to send, Survey reports = `ConditionSurveyList`). Chips Active / Overdue / Survey carried out / All with counts. Search, pagination (25/page), sortable columns, and resizable columns. Sort + column widths persisted in localStorage. Compact table styling.
- **Tables**: `survey_warranties` (id, survey_id, vessel_id, description, deadline_type, deadline_date, deadline_voyage, reference_number, status, notes), `warranty_reminders` (id, warranty_id, sent_at, next_reminder_date, notes)
- **Endorsements Due**: Computed from surveys with open defects past their due date; displayed in a dedicated tab
- **IPC Handlers**: `survey_warranty:getByVessel`, `survey_warranty:getAll`, `survey_warranty:create`, `survey_warranty:update`, `survey_warranty:delete`, `survey_warranty:getReminders`, `survey_warranty:logReminder`, `survey_warranty:getEndorsementsDue`
- **SQL alias rule**: All `sw.*` / `swr.*` wildcard selects must use explicit `column AS camelCaseName` aliases — MySQL returns raw snake_case, but TypeScript interfaces expect camelCase
- **Convert to Survey vs Link to Survey** (WarrantyManager, on a `pending` warranty): "Convert to Survey" creates a NEW condition survey and links it (status → `survey_done`); "Link to Survey" opens a searchable picker of the vessel's EXISTING condition surveys (date/type/surveyor/reference) and links the chosen one (sets `condition_survey_id` + status `survey_done`). Both reuse `getConditionSurveys`/`getSurveyors`/`surveyWarrantyUpdate`.

### Fleet Management

The Fleets and By customer tabs of the Vessels page (fleets:view; `src/renderer/src/components/FleetManager.tsx`, `view` prop):

- One line of counts: fleets, vessels in a fleet, vessels in none. The page title and tabs (`header` prop) are hidden while a fleet or vessel is open
- **By Fleet view**: toolbar with search + "Add Fleet" button; "Add Fleet" expands an inline form (not a permanent card). Fleet table with slide-in panel (380px):
  - **Panel — Vessels in Fleet**: compact list of assigned vessels with immediate remove button (`UserMinus`) per row and external-link to vessel detail
  - **Panel — Add Vessels**: collapsible section below; shows only vessels NOT in this fleet with checkboxes + search filter. "Add N Vessels" confirm button appears once ≥ 1 is checked; batch API save on confirm
  - Remove is immediate (single API call); add is multi-select then batch-confirmed
- **By Customer view**: Vessels grouped under customer entities, split into Brokers / Direct Clients / Unassigned sections; collapsible with glass-card styling; customer type filter and text search
- **Flag Column**: Fleet and customer vessel tables show flag icons

### Fleet Analytics

Analytics dashboard for the fleet, a tab of Reports (analytics:view; `src/renderer/src/components/FleetAnalytics.tsx`):

- **KPI row**: Horizontal layout — 48px gradient icon circle left, label (small-caps) → number (bold 1.75rem) → subtitle stacked right
- **Histograms**: Vertical column bars for vessel age and gross tonnage distributions. Each bar shows count + percentage above, x-axis label below. Bars sized proportionally to the tallest bucket.
- **Bar charts**: 8px-tall horizontal bars for flag states and vessel types; percentage annotation at right (`pctOfTotal% · count`)
- **OFAC status row**: Status pill badge (colored per status) + horizontal bar + percentage
- **Layout**: Flag states get 3fr, vessel types get 2fr in the first row (asymmetric)
- **ChartCard**: accent-colored icon + small-caps title + count badge pill on right, `borderBottom` divider separating header from content

### Entity Directory

Entity management page (`src/renderer/src/components/EntityDirectory.tsx`) — table + slide-in panel layout (see UI Pattern below):

- **Needs attention cards** (redesign 2026-10, replace the count cards): Missing documents, No UBOs (assured companies), No address (companies), Screening out of date (6 months), Not linked to anything, Possible duplicate pairs. Each card filters the list (since 2027-01-01 the first three count only the insured: companies on a vessel with an active policy or on that policy, `ENTITY_INSURED_SQL`; missing documents also their UBOs) (`EntityQueryParams.gap`, SQL in `MySQLAdapter.ENTITY_GAP_SQL`, counts from IPC `entities:getStats`); the Unused filter offers "Delete N without documents" (IPC `entities:deleteUnused`: unused entities WITH documents are kept). Emails and phones are deliberately not counted (most entities come through brokers)
- **Table columns** (prefs key `entities_v3`): Name | Type (hidden by default) | Role | Profile (completeness `getProfile`: required documents, address for companies, UBOs for assured companies, screened in 6 months) | Sanctions | Screened | Documents | Vessels
- **Role** (`shared/roleGroups.ts`): roles are typed freely, so the column and the filter show groups (Owner, Manager, Operator, Charterer, Co-assured, c/o, Other role, UBO); one company can have several
- **Slide-in panel (460px)**: header with "UBO of", profile meter + what is missing, quick facts; tabs Profile (shared `EntityEditPanel` with `hideBusiness`) | Business (vessels as assured / UBO + `EntityBusinessSection alwaysOpen`, renewals due within 90 days first) | Notes & history (`EntityNotesHistory`: `entity_notes` table, @username notifies, IPC `entityNotes:*`; history = activity_log rows with this `entity_id`, IPC `entities:getHistory`)
- **Names** are stored trimmed with single spaces (`MySQLAdapter.tidyName` on add/update)
- **`allEntities` state**: full unfiltered entity list loaded alongside paginated data; used for all lookups (`getAssociatedVessels`, `getParentCompanies`, counts). Using paginated `entities` for lookups caused "undefined (role)" in vessel cards when parent was on a different page.
- **`getParentCompanies(entityId)`**: finds parent companies for UBO persons via `entityUBOs.filter(eu => eu.uboEntityId === entityId).map(eu => allEntities.find(...))`
- **`getDocScore(entity)`**: returns `{ have, total }` for document compliance indicator column
- **Edit Modal**: Modify entity name, type, identifier, email(s), phone
- **Create Entity**: Modal with auto-sanctions check after creation (shows spinner)
- **Delete**: With confirmation warning about linked vessels; clears customer references
- **Vessel Navigation**: Clicking vessel names navigates to VesselDetail
- **Find Duplicates**: compares entities of the SAME type by Jaro-Winkler on `dupKey(name)` (lower case, no accents / punctuation / company words like Shipping, Ltd, Co.), default 95%, adjustable slider; plain Jaro-Winkler on full names matched every "X Shipping Ltd." pair. Pairs can be merged directly via `mergeEntities`. Same names (`wholeNameKey`, `src/shared/duplicateNames.ts`: Ltd = Limited, Co = Company) come first, also a company entered as a person too; each side shows its vessels, UBO links, client and documents. The card count is worked out in small slices after load.

### Brokers (user 2026-12-31)

A broker is an entity of type `broker` (beside `company` and `person`; `src/shared/entityTypes.ts`). In every rule it counts as a company (screening, address, UBOs, duplicates): test for `'person'`, not for `'company'`. Only its documents differ:

- **Scope `broker`** in Entity Document Types (Broking License and Registration, set once by `migration_broker_doc_types_v1`). `both` = company and person, not brokers: always ask `docTypeApplies(scope, type)`, and `askedForVessel` where the paper is wanted because the entity is an assured of a vessel (alerts, subjectivities, reports): a c/o broker is never asked for papers there. A paper already on file stays on the list when the type changes
- **Expiry** is entered on the document row (EntityEditPanel); Home asks for a broker's paper 60 days before it ends (`brokerPapersTodo`). A missing paper shows in the Brokers list only
- **Directory > Brokers** (`Brokers.tsx`, `main/mysql/brokers.ts`, `brokers:*`): list, and a page per broker with its vessels by fleet (active first, the past ones behind a button), renewals, quotations, policies, documents, address, notes. A broker opened from a search or a link lands on its page
- **Choose the brokers** (`BrokerChooser`): every company used as broker so far; the first time the clear ones are ticked (`looksLikeBroker`: assured nowhere, more policies as broker than as client)
- **Entered as broker, but not a broker** (`BrokerMistakes`): policies and quotations of the last 90 days not decided yet, made direct one by one or together, with Undo; nothing changes by itself. An unsigned policy made by the app takes the change on its quotation too; a signed one needs a new revision. A renewal takes the customer of the policy, not of its old quotation (`takeCustomer` in renewal.ts)
- **New broker from a quotation**: a typed customer that is not in the Directory gets "Create the broker" / "Create the client" under the field (sanctions checked); one that is there gets "Link it" (`CustomerPicker`, freeText)
- Missing papers are a quiet badge in the list (every broker misses them at the start); Home opens a broker on its documents (`utils/brokerTab.ts`); coming back from a record opened from the list or a broker lands there again
- **A company that places vessels** (a manager, a surveyor) stays a company and a direct client: its Business tab adds "Vessels placed through them". An unofficial commission is a note, never on a paper

### Entity Documents (Configurable)

Entity document types are configurable via Admin Panel → Entity Document Types:

- **Tables**: `entity_document_types` (admin-managed types with scope/required/order/active) + `entity_documents` (per-entity records with file_path, expiry, received date; UNIQUE entity_id + document_type_id)
- **Scope**: Each type has `entity_scope` ('company', 'person', 'both', 'broker') — only matching types shown for each entity
- **Seed**: 4 default types on first run (CoI, AoA, KYC for companies; ID/Passport for persons) + migration copies legacy entity column paths
- **Legacy columns**: `passport_file_path`, `certificate_of_incorporation_path`, `articles_of_association_path`, `kyc_file_path` kept on entities table but no longer used for reads
- **IPC**: `entityDocTypes:*` for admin CRUD, `entityDocs:*` for per-entity document management
- **UI**: EntityDirectory slide-in panel + AssuredManager slide-in panel show dynamic document list with upload/replace/delete
- **Compliance**: Reports (v1+v2), CustomerComplianceReport, VesselDetail copy-missing, SubjectivitiesTab all use dynamic entity_document_types
- **Remap**: `getEntityFilePaths` / `remapEntityFilePaths` read from entity_documents table
- **Merge**: `mergeEntities` copies entity_documents from source to target (skip duplicates)

### Assured history (2026-11-05)

One vessel record per IMO, also after a sale. `vessel_assureds` holds only the CURRENT assureds, so everything that reads it (compliance, screening, new quotations) needs no filter. Ended ones move to `vessel_assured_history` (`removeVesselAssuredWithHistory`): name, role, from, to, ended by. The Remove button asks: "the assured changed" (end date, optional replacement, then per active policy: leave as is = cancel and re-issue, or change from that date = endorsement) or "entered by mistake" (plain delete, no history, policies untouched). Adding an assured asks the same per policy (default leave as is; not asked for a c/o). Vessel changes NEVER reach a policy unless chosen. The Assured tab has Current / History; a history row opens that company and its papers in a dialog (`EntityEditPanel`). Both new tables count as "in use" for deleting and merging a company.

**Vessel names (2026-11-05)**: saving a changed name asks "renamed" (with a date, kept in `vessel_name_history`) or "typo" (no former name). Former names: Manage next to them on the vessel page (edit date, remove a typo). `vesselNameAt` (utils/policyAssureds.ts) gives the name on a date: a policy that started before a rename shows "OLD (now NEW)" on the Policies tab. The date is the rename date entered, not a registry fact.

**Vessel sold**: vessel page, Actions menu (with Copy details, Set inactive, Delete vessel since 2026-12-24) (`VesselSoldModal`, `applyVesselSale`): date AND time of sale, new name, tick who ends, new assureds (a typed new company is created with its sanctions check). Every active policy is CANCELLED from that moment (2026-11-12; the old "change from that date" endorsement option is gone): `getVesselSalePolicies` lists each active row of the vessel's policies with its dates / premiums (all "...Premium" fields summed, e.g. H&M + IV) / NCB / UPCC text, or the app policy (policy_documents) matched to it (policy_document_id, else same vessel + cover type) with its own times, premium, commission, instalments and quotation NCB / UPCC. The return premium = `calcCancellation`: pro-rata TO THE HOUR since 2026-12-02 (time left / the policy's own period in minutes, an end at 23:59 = end of that day, 12:00 when a policy has no times); the card shows days with decimals ("30.08 of 365 days"). NCB / UPCC are shown (register text "10%", "0.05", "12.5" = %, above 100 = amount) and reclaimed only when ticked per policy. Per policy: Cancel and issue DA/CA (app policies: `cancelPolicy` endorsement) / Cancel without DA/CA / Leave as is (default for a policy that ended before the sale). The vessel policy row gets status cancelled + a note with the return premium; audit log "Policy Cancelled". Through a broker (customer type broker: the quotation for an app policy, else the vessel policy row) the commission % must be entered for a policy typed on the vessel (an app policy without commission has none, `needsCommission`; quick picks = the cover's rates in Policy Settings); the return commission shows on each policy, goes into the DA/CA and the note. No new assured = vessel set inactive; with new assureds it stays active (cancelPolicy would otherwise switch it off).

### AssuredManager (Vessel Assureds Page)

Redesigned to table + slide-in panel layout:

- **Left**: Compact assured table with Name, Role, Documents score (e.g. "3/4"), UBO count, action buttons
- **Right**: Slide-in panel (440px) when a row is clicked showing:
  - Entity header (icon + name + role + type)
  - Sanctions badge
  - Contact info (email/phone)
  - Role editing
  - Addresses first (when opened from a vessel): the one used for THIS role carries a badge, "Use for this role" on the others; a new one is used at once when none was chosen
  - Dynamic document list with upload/replace/delete per doc type
  - UBOs section — each UBO as a card with doc score, identifier / contacts, sanctions, documents, edit (pencil: name, type, identifier, email, phone in the card; the UBO is an entity, so the change shows everywhere it is used) and delete buttons. Shared `EntityEditPanel`, so the Directory panel has the same
  - Add UBO form at the bottom

**Assured form (2026-12-23)**: `AssuredFields` (fields only, no `<form>`: every button in it is `type="button"`), draft and saving in `utils/assuredDraft.ts`. Used by the Assured tab (Save / Save and add another) and by `AddVesselForm` (several `.assured-card`, saved after the vessel).

- **Company**: a typed name that exists already IS that company (no duplicate); "It is another company with this name" needs an identifier; several with the same name = the user picks. On Add vessel another card's new company can be picked (`fromKey`): it is created once, papers only on the first card.
- **Address** is per role (`vessel_assureds.address_id`). `addressForRole` (`src/shared/assuredAddress.ts`) is the only rule for "which address does this role print": quotation export, converter, update-from-quotation; the main process has the same in `vesselAssuredAddress`. A role without a chosen address takes the company's first one, never the one of its other role.
- **Papers**: `entityDocs:analyze` suggests the types (name, then text), several of one type join / keep one (`SameTypeFiles`), `entityDocs:file` moves them to the vessel folder (`askVesselFolder`, asked once per vessel) unless the file is already linked somewhere, renames and links them. The panel's Upload goes the same way.
- **Saving** goes step by step and keeps what is saved in `draft.saved`: a second try goes on from there, so a failed paper makes no second company. Checked before anything is written: role twice (`assertRoleFree` in the adapter too), a new role without `admin:settings`, a new company without `entities:create`.

### Entity Addresses

- **Fill from the policies** (2027-01-01; Directory > No address card, `AddressesFromPolicies.tsx`, `addresses:*`, `main/mysql/addressGaps.ts`, `shared/policyAddresses.ts`): reads the newest Word policies of each vessel (its policy folder, else the one above its documents with its name), only read, never changed. Only a numbered policy naming the vessel counts, and only the same company name, never a look-alike. Nothing is saved before the user ticks it; two addresses for one company are both shown, unticked. What is not found can be typed there. Scanned PDFs are not read

- **Table**: `entity_addresses` (id, entity_id, label, address_line1...): the whole address, with its line breaks, is in `address_line1`; the other columns stay empty
- **Per-Vessel-Role**: `vessel_assureds.address_id` links to specific address
- **Add from Policy**: Addresses entered in policy editing sync back to entity
- **Remap**: File path remap extended to entity documents
- **Remap file paths dialog** (`RemapFilePathsModal`, vessel or entity): swaps the old folder prefix (auto-detected = common start of all paths) for the new one, joined with exactly one separator; a file still not found there is then looked up BY NAME in the new folder and its subfolders (IPC `fs:findFilesByName`, 5 levels, 20,000 entries, nearest first) and marked "Found by file name in another subfolder". Locate picks one by hand

### Flag State Enhancements

- **Ratification**: `ratified_bunker`, `ratified_wreck` boolean flags
- **Maritime Authority**: `authority_name`, `authority_address` for blue card addressing
- **Ports of Registry** (`flag_state_ports`): Multiple per flag with default selection
- **Display Name**: Formal name for documents (e.g., "Union of Comoros")
- **Redesigned**: Table + slide-in panel layout with stats strip

### Dynamic Address Book (DAB)

Query builder for finding entity contacts across the fleet (`src/renderer/src/components/DynamicAddressBook.tsx`):

- **Layout**: Two-panel — sticky filter sidebar (270px left) + results card (flex-1 right)
- **Filter sidebar**: Compact chip-based sections with labels: Match Logic | Contact Scope | Policy Types (collapsible) | Flag States (collapsible, default collapsed) | Vessel Status | Customer Type | Export Fields
- **Logic**: AND/OR toggle for combining filter criteria
- **Export**: Email only (default), phone only, or both; Copy to Clipboard + Copy for Outlook (semicolon-separated)
- **Results**: Professional table with icon-prefixed entity name, type badge, email/phone with icon prefix, associated vessels. Alternating row shading. Count badge in header.
- **Empty states**: "No query run yet" (before first search), "No contacts found" (after search with 0 results)
- **Chip component**: Selected = accent border + tinted bg; unselected = subtle border + transparent
