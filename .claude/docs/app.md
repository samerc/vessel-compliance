# App Shell & Infrastructure

Auth, RBAC, theme, Home, search and navigation, Settings hub, notifications, activity log, templates, wiki, reports and calculators, shared UI patterns, file paths, release / hot-update system. Read with the root CLAUDE.md (architecture, IPC chain, migrations, code style).

### Authentication & Security
- **Session Management**: window-based sessions in the main process, 30 days (user: keep it), renewed by use
- **Rate Limiting**: 5 login attempts per 15-minute window before 15-minute account lockout
- **Admin Protection**: Setup and configuration IPC handlers require admin session validation
- **File Validation**: Backend validation of file extensions against admin-configured allowlists/blocklists
- **Password Security**: bcrypt hashing with salt rounds, no plaintext storage
- **Passwords**: users change their own from the user menu (name at the top of the sidebar → My Profile, `UserProfileModal`, which also holds the per-user scan folder of Signed scan, `users.scan_folder`). Admins reset another user's in User Management (`ResetPasswordModal`): type a password or generate one (shown once), optionally "choose their own password at next login" (`force_password_reset`); a reset ends that user's remembered logins. IPC `auth:resetPassword({ username, password?, mustChange? })`
- **Remembered login** (30 days): checked against `user_sessions` before it is honoured; `auth:getSession` waits for the startup DB connection (max 30 s) so network PCs are not sent to the login screen

### Role-Based Access Control (RBAC)

User groups and granular permissions:

- **User Groups** (`user_groups`): Named groups with descriptions, assignable to multiple users
- **Group Permissions** (`group_permissions`): Permission keys per group from `PERMISSION_CATEGORIES`
- **User-Group Membership** (`user_group_members`): Many-to-many, permissions are union of all groups
- **Per-User Overrides** (`user_permission_overrides`): Grant or deny specific permissions per user
- **Permission Resolution**: `rbacResolveUserPermissions` computes effective permissions (groups + overrides)
- **UI Enforcement**: `hasPermission()` from `useAuth()` gates buttons, tabs, sidebar items
- **Server Enforcement**: `requirePermission(event, 'key')` in IPC handlers
- **System Groups**: "Administrator" (all permissions) seeded on first run
- **Pages** (2027-01-01): every page in `App.tsx` sits in `<PageAccess any={[...]}>` with the permission of its menu entry, so a link opens nothing the menu hides; it says what is missing, with Home and Ask an administrator. The lists themselves stay readable in main (pick-lists need them). Renewals also opens with `compliance:view` (expired ones only). The Compliance group sees vessels and entities

### Theme System
- **User-Specific Themes**: Each user's theme preference (light/dark) is stored in the database (`users.theme_preference`)
- **Accent colour (per user)**: `users.accent_color` ('#RRGGBB', NULL = default blue `#1F4E9C`), picked from 6 swatches in the user menu under Light/Dark. IPC `accent:get` / `accent:set` (session cache updated). `ThemeProvider` calls `applyAccent` (`utils/accent.ts`) on theme or accent change: it sets `--accent-primary` / `-rgb` / `--accent-secondary` / `--accent-contrast` inline on `<body>`, lightened for dark mode
- **Design tokens / font**: see `.claude/design-guide.md` section 1 (redesign 2026-10: solid surfaces, IBM Plex Sans + Mono bundled via @fontsource)
- **Context Integration**: `ThemeContext` watches for user changes via `AuthContext` to reload themes on login/logout
- **CSS Variables**: Theme styles use CSS custom properties (`var(--text-primary)`, `var(--bg-primary)`, etc.) that adapt to current theme
- **Light Mode**: Activated by adding `.light` class to document.body, all components use theme-aware variables
- **Two themes**: `light` and `dark`. Frost (`premium`) and Aurora (`aurora`) were retired in the redesign: still accepted as stored values, they render as dark and light (the user menu offers only Light / Dark)
- **`isLight`** (`theme === 'light' || theme === 'aurora'`): only what is left in older components. New code uses the CSS variables, which follow the theme by themselves

### Home (to-do list, 2026-12-24)

The first page (tab id still `dashboard`, menu label "Home"; `components/HomePage.tsx`): one list of what there is to do, read from the records (`home:todo` -> `src/main/mysql/homeTodo.ts`). Nothing is ticked off: a line leaves when its record changes. Each part needs its own permission; a part that fails is named and the rest shown.

- **To approve** comes first: quotations at the step Under Review, for who has `quotations:approve`, their own requests left out (`approvalsTodo`). Ask for an answer counts 7 to 60 days from when the quotation went out (`quotationSent`)
- **Groups**: Late (renewals first, newest first), This week, Next weeks, Waiting for an answer (Mine / Everyone; Mine when the user has any). Six lines each, then "Show all"
- **Renewals**: active policies ending from 30 days ago to 30 days ahead with no later policy of the cover on the vessel, not "Policy sent"; one line per vessel, end date and state (no quotation yet / in draft / sent, the latter by the quotation's outcome or the renewal status). The renewal quotation = the one made to renew the record, or one of the cover dated after the policy's own start (never the quotation the policy came from). A lost one takes the line away. Without `quotations:view` the line opens the vessel; with two quotations it opens the vessel's Quotations tab. Policies ended early (expired / inactive) are not listed. Sent and more than a week to go = under Waiting. The vessel's missing / expired documents are on the same line
- **Quotations**: sent 7 to 60 days ago, latest revision, no answer (quotations.md "Quotation Outcome"); one whose vessels ALL have a policy of the cover starting around its date is left out (answered before the app kept the link), nothing is written. "Mark as lost" on the line
- **Signed policies**: records added since 2026-12-23 (`SIGNED_SINCE`) without signed files (app policies: not signed), from the start date on, due after a week
- **Documents**: vessels whose policy started in the last 30 days, due a week after the start (`vesselDocIssues`, the Compliance Center's rule)
- **Surveys**: warranties (pending, by days; a later reminder date is respected), open defects and endorsements due in the last or next 14 days
- **Numbers on top** (links): renewals in 30 days, draft quotations, expired documents, survey warranties past their date, sanctions, Claude requests. The older backlog is only counted here

### Global Search / Command Palette

- **Shortcut**: Ctrl+K / Cmd+K, or the "Search or jump to..." box at the top of the sidebar
- **Pages & actions**: matches from the feature registry (below) appear first, instantly; with an empty box it shows suggestions
- **Records**: Vessels (name/IMO), Entities (name), Quotations (reference), Policies (number), from 2 letters (debounced IPC)
- **UI**: Grouped results, keyboard navigation (arrows/Enter/Esc)

### Feature Registry & Navigation

- **Registry**: `src/renderer/src/features.ts` (`FEATURES`) lists every page, sub-tab and notable action with title, description, area, keywords, permission and a `NavTarget` (`{ tab, sub?, action? }`). It feeds the command palette, the **Features** page (`FeaturesPage.tsx`, bottom of the sidebar) and What's New "Try it" links. **Add an entry when you add a page, a sub-tab or a notable action.**
- **`navigateTo(target)`** in App.tsx is the one way to go anywhere: sets the tab, a requested sub-tab (`pageRequest`), or runs an `AppAction` (new vessel/quotation/entity, what's new, release history, profile, check updates, theme, density)
- **Sub-tabs**: pages with tabs take `subTab`/`subTabNonce` (`SubTabProps`) and apply them with `useRequestedSubTab` (`utils/useRequestedSubTab.ts`): Vessels (list/filter/fleets/customers), Surveys (due/month/endorsements/list), Renewals (list/expired), Directory, Compliance, Sanctions Search, Calculators, Reports, Settings sections. Sidebar clicks clear the request
- **What's New "Try it"**: `featureId` on a `WHATS_NEW` item, or `[try:feature-id]` at the end of a release-note line
- **Sidebar menu** (App.tsx; shortened 2026-12-24, 21 entries to 15: the user found the app too crowded): Home, Recent, then **Underwriting** (Renewals, Quotations, Policies, Receipts), **Fleet** (Vessels, Surveys), **Compliance** (Compliance Center, Sanctions Search, Directory), **Reports & tools** (Reports, Calculators, Templates, Wiki); Settings at the bottom. Features & shortcuts opens from the user menu. Moved, not removed: Fleets + By customer = tabs of Vessels; Survey Follow-Up + Condition Surveys report = Surveys; Policy Alerts + Renewal Pipeline = Renewals; Fleet Analytics = a tab of Reports; Customer Compliance = Document Alerts > By customer > Full report; Activity Log + Claude Requests = Settings. A page opens for anyone who had one of its parts (Surveys with only reports:view shows By month; Renewals with only compliance:view shows the expired list). Receipts / Payments, War Breach, Report Builder, Templates stay (user: not used yet, may be later). `FEATURE_AREAS` in features.ts uses the same areas and order
- **Window sizes** (UI pass 2026-12-24; real windows go from 1299x683 to 2560x1370, minimum 800x560, a saved size is cut to the screen it opens on): `TableWrap` (`components/ui`) fits list tables: `data-drop="1..n"` on a `<th>` = order in which columns are hidden, the note under the table names them with Show all; the last column stays pinned when the table still scrolls; the header sticks to the top of the window when it fits. The menu shows as icons under 1100 px (`useMediaQuery`; opening it there is not saved), Settings stays under the scrolling menu. `--page-pad` = the padding of `.main-content`, for whatever reaches the window edge. `.main-content` and `.settings-pane` are a size container named `main`: use `@container main (max-width: ...)`, not `@media`, for page layouts. `.page.wide` (1760) = list pages, `.page` (1400) = the rest. `.sticky-bar` + `useStickyBar` = top bar of a quotation / policy; what must stop under it uses `--sticky-top`. `.stat-strip` = figures above a list on one line. Smallest text 0.7rem
- **Settings hub** (AdminPanel = the Settings page): one place for every setting. The left list is grouped (`SETTINGS_GROUPS`: Quotations & policies, Vessels & documents, Compliance, Users & access, Files, Activity, System) with a search box (section names + `SECTION_KEYWORDS`). Quotation Settings, Policy Settings & Banks, User Management, Activity Log and Claude Requests open INSIDE it (`HUB_PAGES`, outside the read-only fieldset, each with its own permission); a dot marks sections shared with regular users. The sidebar shows Settings when the user has admin:settings, fileManager:view, quotations:settings, admin:users, admin:activityLog or api:review. Quotation and policy settings open only here (no Settings toggle on their pages since 2026-12-24). Banks are managed only in Policy Settings
- **First-run tip**: one-time Home banner about Ctrl+K and Features (`localStorage tip_discover_u{userId}`)

### Moving through records (2026-12-25)
- **Previous / Next**: a vessel, quotation or policy opened from a list shows "3 of 52" with arrows (`ui/RecordNav`, store `utils/recordTrail.ts`). Lists that start it: Vessels, Quotations, Policies, Renewals, Expired, Home's groups. The order is the one shown; Vessels and Quotations are paged by the server, so there it covers the page ("on this page"). Steps go through `app-open-record` with `trail` (App `onTrailStep`, `leaveThen`), keep the vessel tab and the Back target. Search, Recent and links clear it. Quotations locked by someone else are left out.
- **Quick look**: the panel button in the rows of Vessels, Quotations, Policies, Renewals and Expired (event `app-quick-look`). Reading only: never mounts the quotation editor (it would lock). Documents are counted from the database without checking the disk, so a file deleted on disk still counts there. Escape or a click outside closes it.
- `app-open-record` also takes `section` and `recordId` (a policy record) for a vessel.

### Undo and lost typing (2026-12-25)
- Dialogs with fields ask on Escape / X when something typed would be lost (`ui/Modal` `guard`).
- `showUndo` (ToastContext): policy status (one or several), cancelling a hand-filled policy, a value changed on the policy card, deleting a quotation (to the recycle bin). `utils/usePolicyStatus.ts` holds the policy status part. Undo of a cancellation or of a deleted policy goes through `policy_undo` (policies.md, Mistakes).
- Several at once: Home "Late" > Bulk select > Not renewed (sets them Expired), and tick boxes on Renewals > Expired.

### No dead ends (user rules, 2026-12-30)

1. Every window can be closed without losing what was typed. 2. Every "you can't" has a button to the fix. 3. Warn, don't block: go on with a reason, which is recorded. 4. When a file, folder or Excel fails there is a manual way. 5. What only others may do has a button that asks them. 6. Every block is explained, a greyed-out button says why. Real stops: a confirmed sanctions match, changing a signed policy, the same number twice, a war policy without its approved declaration (setting).

- `pointAt('x')` (`utils/pointAt.ts`) scrolls to `data-at="x"`, marks and focuses it.
- `utils/keptWork.ts` keeps a long form on the PC (`keptKey(form, userId, record)`). With it: policy setup, endorsement, signed scan (per file), new vessel, an assured on the vessel or on a policy; `KeptNote` says it is back and offers "Start again" (or lets the user choose when something changed since). These dialogs have `guard={false}`: closing asks nothing. The other forms keep the Modal's own question.
- `askFor({ what, permission? })` (`utils/askFor.ts`) sends a request to those with the permission, else the administrators. "Permission required" errors offer it by themselves (ToastProvider).
- File and folder errors reach the user in plain words (`fileErrorText` in `safeHandle`): folder not found, file open elsewhere, no permission, disk full
- `<AskButton what permission>` = the same request as a link beside a hint (a new role, a company, putting a policy back).
- **Greyed-out buttons**: give the reason in `title`; `DisabledReason` shows it as a message when the button is pressed. For a permission use `needsPermission('quotations:edit')` (`shared/requests.ts`): the message then offers "Ask for it". A locked area says it with `data-why` on its `<fieldset disabled>` (settings, read-only quotation). A tooltip that only names the button (paging, icons) is not shown.

### Right-click Menu
Spelling suggestions for a word underlined in red (Chromium's checker, `dictionarySuggestions`), "Add to the dictionary" (kept per PC), then Cut / Copy / Paste / Select All (`context-menu` in main/index.ts)

### Recent Items

- **Table**: `user_recent_items` with UPSERT, max 20 per user
- **Sidebar**: Collapsible RECENT section, last 8 items with type-specific icons
- **Tracked**: Vessel, quotation, policy, entity views

### Admin Panel

`src/renderer/src/components/AdminPanel.tsx` = the Settings hub (see Feature Registry & Navigation): a grouped, searchable section list on the left (`SETTINGS_GROUPS`, `sidebarSections`), the chosen section on the right.

| Group | Sections |
|---|---|
| Quotations & policies | Quotation Settings, Policy Settings & Banks, Policy Types, Report Settings |
| Vessels & documents | Document Types, Entity Document Types, Assured Roles, Vessel Types, Classification Societies, Survey Types, Annual Doc Grace |
| Compliance | Compliance Schedule, Sanctions Data, Daily Alerts |
| Users & access | User Management, User Groups, User Access, Notification Groups |
| Files | File Manager, File Paths (also the quotation register and Hot Updates), File Upload Security |
| Activity | Activity Log, Log Retention, Claude Requests |
| System | Backup & Restore, Database |

- **Report Settings**: stored in `app_settings` table under key `reportSettings` (JSON blob). IPC: `reportSettings:get` / `reportSettings:set`. Section id: `reportSettings`. Service: `ReportSettingsService` at `src/renderer/src/services/ReportSettingsService.ts` — `getReportSettings()` (cached), `saveReportSettings()`, `invalidateReportSettingsCache()`, `rgbToHex()`, `hexToRgb()`, `tintColor()`.

### Notification System

Personal event-driven notifications:

- **Bell Icon**: Sidebar with unread count badge, polls every 30 seconds
- **Notifications Page** (`NotificationsPage.tsx`): Filters (All/Unread/Notes/Policies/System), type icons, relative time
- **Event Triggers**: Note replies, @mentions, workflow transitions, policy conversions, endorsement due
- **Notification Groups** (`notification_groups`): Route notifications to teams with event subscriptions
- **Daily Alert Scheduler** (`DailyAlertScheduler.ts`): Automated checks for expiring documents, policies, blue cards, warranty deadlines, endorsements due. **Cover ended with no renewal** (2026-12-22): a vessel record (active vessel, active record) whose end date is today, or a day since the last run (at most a week back), with no other non-cancelled record of the same vessel and cover ending later -> one notification to the `policy_expiring` groups (`getCoversEndedWithoutRenewal`). Also closes renewed records after their end date (`closeRenewedVesselPolicies`, at start and every 6 h, even when alerts are off)
- **Where a notification opens**: its record, through `app-open-record`; one without a record (the daily alerts count several vessels) opens the list of its kind (`notificationPage`, `src/shared/recordTarget.ts`). Never give a `compliance_match` the link type `page`: the weekly check marks those read (`retireWeeklyMatchNotifications`)
- **Policies expiring** reads the vessels' policy records (`getCoversEndedWithoutRenewal`), so Word policies count too
- **Auto-cleanup**: Read notifications deleted after 90 days

### Note Replies & @Mentions

- **Threaded Replies**: `parent_note_id` on note tables, indented view in UI
- **@Mentions**: Type `@` for username autocomplete, creates `note_mention` notification
- **Vessel Notes + Quotation Notes**: Both support replies and mentions (both notify: reply to the parent author, @mention to the user; vessel note notifications open the vessel)

### Activity Log

- **Opening a record**: the entries keep ids of many tables (`policy` is mostly the vessel's policy record, sometimes a policy of the app), so the click asks `activity:findRecord` (`main/mysql/recordTarget.ts`) what the id is; a deleted record says so. A new entity type with a page goes into `OPENABLE` (ActivityLog.tsx) and `LOOKUPS`
- **Table**: `activity_log` with indexes on created_at, module, user_id
- **Page** (`ActivityLog.tsx`): Filters by module/action/user/date, pagination (25/page)
- **Colored Badges**: Action (CREATE/UPDATE/DELETE/LOGIN/EXPORT) and module badges
- **Export**: PDF audit report + Excel export
- **Retention**: Configurable (90/180/365 days/never), auto-cleanup on startup

### Document Templates

Unified template system (merged email + document):

- **Templates** (`document_templates`): Rich text body with `{{placeholder}}` markers
- **Categories**: General, Policy, Quotation, Vessel, Entity, Certificate, Email
- **Placeholders**: 20+ fields (vesselName, imoNumber, policyNumber, customerName, today, etc.)
- **Actions**: Generate DOCX (with policy header/footer) or Copy Text (for emails)
- **Template Manager** (`DocumentTemplateManager.tsx`): Two-panel layout, placeholder chips

### Wiki

Knowledge base anyone can write (`components/wiki/`, Reports & tools > Wiki, feature ids `wiki` / `wiki-new`): procedures, insurance terms, how the app works.
- **Tables**: `wiki_topics` (title, category free text, tags JSON, body_html, body_text + folded `search_text`, `feature_id`, `revision`, soft delete `deleted_at`), `wiki_topic_versions` (every save; saves by the same person within 10 minutes update their last version), `wiki_attachments` (LINKS to files where they are, never copied; remapped by `remapAllFilePaths`), `wiki_comments` (one reply level). A starter topic "How to use the wiki" is seeded when the table is created
- **Search** (`shared/wikiSearch.ts`, pure): `foldSearch` = lower case, accents and Arabic harakat / tatweel removed, hamza seats joined (أ إ آ ٱ -> ا, ؤ -> و, ئ -> ي), ى -> ي, ة -> ه, Arabic-Indic digits -> 0-9. Every searched word must be in the folded title / tags / text (`search_text LIKE`), ranked by `rankTopic` (title first), with `snippetText` around the first word; `highlightParts` marks hits in the list, the open topic uses the CSS Custom Highlight API (`::highlight(wiki-hit)`, the HTML is not changed). Ctrl+K shows wiki topics (`globalSearch` returns `wiki`)
- **Arabic**: the editor's `autoDirection` gives every block `dir="auto"` (a paragraph starting in Arabic runs right to left); the read view adds it to HTML that lacks it (`wiki/autoDir.ts`, Word imports). IBM Plex Sans Arabic is bundled (arabic subset) and in `--font-family`, so Arabic anywhere in the app uses it
- **RichTextEditor options** (all off by default, quotations unchanged): `showTables` (@tiptap/extension-table TableKit + row / column buttons), `keepPasteFormatting`, `autoDirection`, `toolbarExtra` (the wiki's "link to another topic" button: href `#wiki/{id}`, opened in place by the read view; http links open in the browser)
- **Saving**: `wiki:saveTopic` with `baseRevision`; if someone saved since, it returns `{ conflict: true }` and the editor asks before saving over it (`force`); theirs stays in the history. History modal: any version can be made current (saved as a new version). Deleted topics are listed under "Deleted topics" and can be restored
- **Page help**: `PageHeader` has a ? button (and F1 anywhere) that fires `vc-page-help` (`utils/pageHelp.ts`); App opens the wiki with `page:{activeTab}`: the topics whose `feature_id` is one of that page's features (one = opened directly, none = "Write the first topic" linked to the page). Wiki requests: `topic:{id}`, `feature:{id}`, `page:{tab}`, `new`
- **Comments**: off until an admin switches them on in the Wiki header (`app_settings.wiki_settings.commentsEnabled`); a reply notifies the comment's author, @username that user (link type `wiki`)
- **Import**: Word (.docx via mammoth, in `main/wikiImport.ts` loaded on demand: mammoth takes ~0.2 s to load) or .txt, one topic per file; a heading at the top becomes the title; pictures are dropped; .doc is refused
- Recent items and notifications open topics (item / link type `wiki`)

### Report Builder

Reports, first tab (`components/ReportBuilder.tsx`, logic in `renderer/src/reports/`; rebuilt 2026-12-24 from a mockup the user approved: "I want a full builder"). A list of **vessels, companies, fleets or policies** with any columns, filters, groups, totals; live result, Excel, PDF, save and share, ready-made reports.
- **Data**: one read, `reports:data` -> `getReportData(can)` (types `shared/reportData.ts`), a compact copy of all records (~2.7 MB, 0.2 s). Everything else is worked out on screen, no SQL built from the user's choices. The handler needs `reports:view` and leaves out what the user may not see (`vessels / entities / policies / fleets / documents / surveys :view`): not only hidden in the UI
- **Fields** (`reports/fields.ts`, `buildSubjects`): a field gives `Item[]` per row (`k` = the record it comes from, `v`, `c` = currency). The sets are written once and reused: `vesselFields`, `policyFields`, `coverFields` (one policy type with all its details), `companyFields`. Field ids are saved in reports: never rename them. Fields of one `link` give their items in the same order, so "one line each" keeps a company beside its role and email; different links are printed below each other, never paired (`linesOf`)
- **Which policies count** (`spec.policies`): `force` (default) = active, not replaced, today within its dates. Last year's policy often stays `active` beside its renewal, so counting "active" doubles the premium. Also `active`, `y:2026` (started in that year, cancelled left out), `all`. Two policies of one cover in force on a vessel are both counted and named in a note, only when this report adds both up
- **Company links** are per policy: "Business they bring" = `customer_entity_id`; "as assured" = the policy's own assureds (`to_date` empty or not passed; none = the vessel's), `c/o` left out of the premium. Not through the vessel, or a P&I broker would get the Hull premium too
- **Totals** (`reports/engine.ts`): a record counts once (`addUp` by `k`), per currency, never added across currencies. "Only the totals" = one line per group (`summary`). Dates group by month
- **Filters**: any field, also one not shown; an unfinished filter lets everything through. "Which ones" picks exact rows, which stay even when the vessel is inactive
- **Saved** (`saved_reports.config` = `ReportSpec`, `v: 2`): older reports are converted on opening (`openSaved` in `reports/presets.ts`), with a note when a filter must be chosen again. Only the creator (or `admin:settings`) saves over or deletes one
- **Export** (`reports/export.ts`, needs `reports:export`): Excel with real numbers and dates, one column per currency, a second sheet saying what the report covers; PDF with measured column widths, portrait or landscape
- **Other lists** (`OtherListsReport.tsx`, link "Quotations, surveys, documents..."): the older builder (`reports:run` / `runReport`) with quotations, policy documents, documents, surveys, survey warranties, until the new one has them. Recycle-bin quotations are left out, an empty `file_path` is a missing file, and every column is read whatever is ticked (grouping and charts need them). Then delete it with `runReport`

### Reports

Tab-based reports page (`src/renderer/src/components/Reports.tsx`) with sub-navigation:

- **LossRecordReport** (`src/renderer/src/components/LossRecordReport.tsx`): Imports Book1.xlsx (UWY in col 6), outputs a PDF grouped by Underwriting Year → vessel → claim. Damage type "No Claim Record" (claim opened, nothing paid): the claim stays listed with paid, reserves and total at 0, whatever the Excel holds. A "Missing vessel details" table on the screen takes the IMO, owners and managers the app does not have (vessel not found, or found with blanks); typed values fill blanks only, print on that report and are not saved. Columns are found by heading (a missing required one stops the report and is named); repeated heading rows are skipped; a blank UWY warns and prints "not given". Parties: the policy number first (`getLossRecordLookup`: that policy's assureds), else the vessel by current name (current assureds), else by former name (IMO only, assureds blank to type: today's owners may not have been assured then). One row per vessel + policy. The vessel NAMES come from the Excel, their particulars from the app, printed as a line under each vessel's header row in the claims table: IMO · Owners · Managers (2026-12-10, user: the separate Vessel / IMO / Owners / Managers / Other Parties table at the top took 3 pages for 10 vessels; Other Parties are no longer printed; one company with several manager roles prints once, `mergeRoles`). Text before / after: two boxes on the screen, typed for each report (not saved), printed under the title and after the grand total (wrapped, new pages as needed). Names match ignoring case and an M/V, MV, MT prefix (active vessel first); owners = roles with "owner", managers = roles with "manag" (role shown unless plain Registered Owners / Managers), Other Parties = every other role (Co-Assured, Operators, Mortgagee, ...) with the role (user 2026-11-02: include all, but the c/o broker left out). A name not found prints dashes and is listed in a warning above the preview
- **Assured report**: now the ready-made report "Vessels: assureds and their contacts" of the Report Builder (sub-tab id `assured-report` still opens it)
- **ConditionSurveyReport** (`src/renderer/src/components/ConditionSurveyReport.tsx`): Surveys > Due > By month (was a Reports tab). Driven by **survey warranties** (vessels with none are omitted). Per row: warranty due date (inception + deadline days), the carried-out survey date, surveyor, and status. **Sorted/grouped by month** of the due date; event-based (no calculable date) warranties grouped under "No Due Date" at the end. Status is derived from the survey's **open-defect count**, not the raw warranty status: a recorded survey with open defects reads **Carried Out**, all-defects-closed reads **Survey Done** (also Pending / Waived). `getAllSurveyWarranties` was extended to LEFT JOIN `condition_surveys`/`surveyors` and, when a warranty has no explicit `condition_survey_id`, falls back (COALESCE) to the vessel's **latest** condition survey + its open-defect count. On-screen table + PDF (landscape, month header bars) + Excel.

### Statement of Account (Reports tab)

Formats an uploaded accounting Excel (QuickBooks "open invoices" export) as a letter on the company letterhead (`src/renderer/src/components/StatementReport.tsx`, Reports → "Statement of Account"):
- **Parsing** (`utils/statementParser.ts`, pure): finds the header row (Type/Date/Num...), drops the empty spacer columns, treats a lone name row as a group (customer), drops QuickBooks `Total ...` rows, detects date/money columns (dates printed dd/mm/yyyy). Uses the sheet with most rows (skips the "Export Tips" sheet). Empty columns and a running `Foreign Balance` next to an open balance are hidden by default; the report computes its own total per currency of the chosen money column
- **Report types** (2026-11-18): each settings "title" is a report (Statement of Account, Letter Invoice). It has a default text below the table and its own COLUMNS (`titles[].columns` = `[{key: Excel header, label: printed name}]` in print order): picking the report applies them, Excel columns not in the list are left out. "Save columns for <report>" on the page stores the shown columns, order and names for that report (needs `admin:settings`); Settings shows them with Reset. A report with no columns yet falls back to the old choice (localStorage + global `columnLabels`)
- **Letter**: Title = a pick-list of the reports whose text can be edited (the printed title; the report chosen stays, shown under it). To = a Directory pick-list or typed text (defaults to the file's single customer, matched to the Directory by name); a Directory customer fills **Address** from its addresses (choice when it has several, editable). Text above the table starts EMPTY; text below = the report's default from settings; each has an **Include** tick. **Bank** = the banks of Policy Settings (last one used remembered per user, else the first). Placeholders `{to}` `{date}` `{reference}` `{total}`. Columns can be hidden, renamed and reordered
- **Printed**: the address under "To: name", and after the text below the table "Bank Details" + the bank's details (its name is internal, as on the Debit Advice)
- **Notes under the table** (2026-11-18): a long text cell (> 22 characters) in the preview has a scissors button: "Move to a note" keeps the first part in the cell (cut suggested at the first dash, `suggestNoteSplit`) + a mark (*, **, ... `nextNoteMarker`) and the rest becomes a note. Notes are listed under the preview (editable, Add note, delete also removes the mark from the cells) and print in bold right under the table. Lines in the Excel starting with "*" (lone text rows) are read as notes, NOT as a customer group (`ParsedStatement.notes`). The Excel itself is never changed
- **Export** (`services/StatementExportService.ts`): Word document with the Debit Advice letterhead (`pi_section_texts.docHeader`) and footer (`policyExportSettings.footerText`) + page numbers; PDF via `convertDocxBufferToPdf`. Column widths always add up to the page width (fixed layout), so the table never runs off the page; long statements continue on the next page with the column header repeated. Widths come from the real Arial text widths (canvas `measureText`): codes, numbers, dates and short text never wrap or break inside a word; only multi-word text (names) wraps; if that still does not fit the font steps down from the settings size to 7pt. Portrait is the default (remembered per user); "Automatic" = portrait if it fits, else landscape
- **Settings**: `app_settings` key `statement_settings` (`titles`, `columnLabels`, `referencePrefix`, `fontSize`), edited from the page's Settings button (needs `admin:settings`)

### Customer Compliance Report

Per-customer document compliance overview (`src/renderer/src/components/CustomerComplianceReport.tsx`), Compliance Center > Document Alerts > By customer > Full report (reports:view; was a Reports tab):

- **On-screen view**: Select customer (or all), click "Generate Report" to load grouped vessels with per-vessel compliance stats (Compliant / Missing / Expiring Soon / Expired / %)
- **Compliance %**: `compliant / totalRequired * 100` — only fully-compliant docs count. Expired and expiring-soon docs do NOT inflate the percentage.
- **Scope**: active vessels only; includes both global `document_types` and per-vessel `vessel_custom_doc_types`
- **Expiry window**: "Expiring Soon" = within 60 days (intentionally wider than the usual 30-day threshold)
- **Export PDF**: per-customer via `exportCustomerCompliancePDF()` (exported function, also called from EntityDirectory); full-fleet via "Export PDF" button in the component. Uses `ReportSettingsService` for company name, colors, footer
- **Export Excel**: flat rows with customer header rows interspersed
- **N+1 prevention**: custom doc types for all vessels in scope are batch-fetched with `Promise.all` before the vessel loop — never one IPC call per vessel
- **`buildVesselRow(vessel, docTypes, allVesselDocs, allAssureds, allCustomDocTypes)`**: pure synchronous helper, takes pre-fetched data only

### Calculators

Extensible calculator section with sub-navigation for insurance calculation tools:

- **Calculators wrapper** (`src/renderer/src/components/Calculators.tsx`): Tab-based container for multiple calculators
- **Pro-Rata Premium Calculator** (`src/renderer/src/components/PremiumCalculator.tsx`):
  - Computes pro-rata premiums based on actual policy duration vs standard period
  - **Day counting**: DST-safe using calendar-day objects (not raw millisecond division); adds 1 day if end time-of-day > start time-of-day
  - **Instalment logic**: Based on annual premium / number of instalments as the base instalment amount; checks how many full annual instalments the pro-rata covers; remainder goes in first instalment
  - **Commission**: Same instalment pattern applied to commission (annual commission / instalments as base)
  - **Reclaim NCB/UPCC** (cancellation, off by default): the FULL discount given is deducted from the pro-rata premium (`calcProRataPremium` 6th arg `reclaimAmount`; result has `grossProRataPremium`, `reclaimAmount`, `proRataPremium` = net); instalments and commission are on the net figure. % mode takes NCB % and UPCC %: the annual premium entered is the PAYABLE one, so the technical premium is worked back by `discountGivenFromPayable` (utils/premiumCalc.ts; NCB = technical x NCB%, UPCC = (technical - NCB) x UPCC%, either may be a fixed amount, as in `computePayablePremium`); Amount mode takes the discount directly. The same reclaim is in the Cancel Policy dialog (see policies.md)
  - **To the hour** (2026-12-18): days = `daysBetween(start, end)` (cancellationCalc), minutes / 1440, an end at 23:59 = the end of that day (was whole days with "+1 if end time > start time"). The reclaim offers the same two bases as Cancel Policy; on risk = standard period - days (start = cancellation, end = expiry). Amount mode = the whole discount given
  - **Excel / Print** (2026-12-18): Excel = sheet "Pro-rata premium" (inputs, results, instalments, numbers as numbers) + sheet "Calculation steps"; Print = the same without the steps, through the Windows print dialog. The steps come from one model (`steps`, `CalcStep`) that the screen and the Excel file both use. Print goes through `window.api.printHtml(html, title)` (`print:html`): the HTML loads in a hidden window (scripts off) and `webContents.print` opens the dialog, so the app window itself is never printed. Reuse it for any other print
  - **Fill from a policy** (2026-12-18, for cancellations): pick a vessel, then one of its ACTIVE policies (`getVesselSalePolicies`, the same list as Vessel sold, both hand-filled and app-made). Fills the END date/time = expiry (no time = 12:00), the standard period = the policy's own days (inception to expiry, when known), premium, commission %, instalment count (app-made) and NCB/UPCC: from the quotation for app-made (`utils/givenFromQuotation.ts`, shared with VesselSoldModal), else the policy's NCB / UPCC text (`parseGivenText`). Both % = % mode; any fixed amount = Amount mode with the total given. Reclaim stays UNTICKED (only some cancellations). Whatever is missing is left blank and listed ("Not on the policy, type it"); the start (cancellation date) is always typed. The vessel / policy / currency print in the Excel and print
  - **Step numbers** count as shown (the reclaim step is Step 3 when used)
  - **Calculation Steps**: All 10 intermediate steps displayed in the results section for transparency
  - **Pure calculator**: No database persistence, instant reactive computation via `useMemo`
- **TLO Rate Calculator** (`src/renderer/src/components/TLORateCalculator.tsx`):
  - Calculates adjusted Total Loss Only premium when vessel value changes
  - **6-step calculation**: Current rate, rate/3, value difference, additional premium, new premium, new rate
  - **Pure calculator**: No database persistence, instant reactive computation via `useMemo`
- **Sea Transit Calculator** (`src/renderer/src/components/SeaTransitCalculator.tsx`, added 2026-10-30 for cargo transits):
  - From / To port pickers (search by name, country or UN/LOCODE; swap button), speed in knots (default 10, used when empty), optional departure date -> estimated arrival, and route options Avoid Suez Canal / Avoid Red Sea (Bab-el-Mandeb) / Avoid Panama Canal. The Northwest Passage is always avoided
  - Shows days at sea (decimal + days/hours), distance in nm, arrival date and the passages sailed; Copy gives the figures as text
  - **Offline routing** (`utils/seaRoute.ts`): Dijkstra over the searoute sea lane network, each port snapped to the nearest network node; lanes crossing the 180th meridian are folded so both sides join. Distances run within about 1-5% of published tables (Beirut-Singapore via Suez 5,336 nm)
  - **Data** `assets/sea-routes.json` (3,924 ports, ~520 KB) loads as its own chunk on first use (ships in hot-updates). Rebuilt by `scripts/build-sea-routes.js` from the Python searoute package's data folder (Apache-2.0; network from Eurostat SeaRoute, EUPL-1.2); attribution in `assets/sea-routes.LICENSE.txt`
  - **Pure calculator**: nothing saved
- **War Breach Calculator** (`src/renderer/src/components/WarBreachCalculator.tsx`):
  - Calculates net due on war breach scenarios
  - **Persistent history**: Saves each calculation to DB with date, cover note, breach details, net due
  - **View modal**: Click any saved record to see full calculation breakdown
  - **Export/Copy**: Export saved records to Excel; copy individual records formatted for email
  - **Save + clear**: Saving a record automatically clears all fields for the next entry
  - **Clear button**: Resets all fields without saving
  - **IPC prefix**: `warBreach:`; tables: `war_breach_records`

### Table + Slide-in Panel UI Pattern

Used in EntityDirectory, SurveyorDirectory, FleetManager (fleet view) and AssuredManager. Canonical pattern for list-detail pages:

- **Full-width table** on the left (`flex: 1`): `.table-wrap` > `table.data-table`, rows `className="clickable"` + `selected` for the open row
- **Slide-in panel** on the right (fixed width, e.g. 380–400px): `background: 'var(--bg-card)'`, `border: '1px solid var(--glass-border-color)'`, `borderRadius: 12px`, `maxHeight: 'calc(100vh - 280px)'`, `overflowY: auto`
- Panel header: gradient icon circle (40–44px, borderRadius 10), bold title, secondary subtitle, close X button
- Clicking a table row opens the panel; clicking another row switches the panel content
- Panel content is always derived from already-loaded data (no extra API calls on row click)
- Figures above the table: `.stat-strip` (one line), no row of cards

### Column Preferences

- **Table**: `user_column_prefs` (user_id, page_key, visible_columns JSON)
- **ColumnSelector Component**: Gear icon with checkbox dropdown, hidden count badge
- **Applied To**: VesselManager, QuotationList, PolicyList, PolicyRenewals, EntityDirectory, ConditionSurveyList, FleetManager, FleetDetail, SurveyorDirectory, ActivityLog, UserManager

### Table Row Density

- **Toggle**: Compact/Normal/Spacious in user profile dropdown
- **CSS Classes**: `density-compact`, `density-normal`, `density-spacious` on body
- **Persisted**: localStorage per user

### UI Polish

- **Animations**: Page fade+slide (0.25s), card hover shadow, button scale on click
- **Scrollbars**: Thin 6px, theme-aware
- **Input Focus**: Accent border + glow ring
- **Print CSS**: @media print styles for paper output

### Number Input Behavior

- **Spinners hidden**: CSS removes up/down arrow buttons from all `<input type="number">`
- **Keyboard arrows and the mouse wheel** never change a number field (capture-phase guard in `main.tsx`)
- **Rich text paste**: RichTextEditor strips formatting on paste (plain text only)

### Window Preferences
- **Per-User Storage**: Window size and position stored in database per user (`users.window_width`, `window_height`, `window_x`, `window_y`)
- **Auto-Save**: Window bounds saved on resize/move when user is logged in
- **Auto-Restore**: User's window preferences applied on login via `setBounds`

### User Management Enhancements

- **Editable username**: Username can be changed (uniqueness enforced server-side)
- **Full name**: Optional `full_name` field on `users` table
- **Version comparison**: Build numbers parsed numerically (not string comparison) for correct ordering

### File Path Resolution (Remote/VPN Users)

Configurable local↔network path mapping for users connecting via VPN:

- **Admin Settings**: File Paths section with Local Path (server, e.g. `C:\folder1`) and Network Path (UNC, e.g. `\\192.168.10.1\folder1`)
- **Auto-detection**: Reads `db-config.json` host — `localhost`/`127.0.0.1` = server user, other = remote user
- **`resolveFilePath(dbPath)`**: Replaces local prefix with network prefix for remote users (used in `fs:open`, `shell:showItemInFolder`)
- **`canonicalizeFilePath(userPath)`**: Replaces network prefix with local prefix before saving to DB (used in `dialog:openFileAny`)
- **Upload blocking**: Remote users blocked from uploading files not on the shared folder (`isSharedPath` check)
- **`fileTypesValidateFile`**: Returns `canonicalPath` alongside validation for drag-drop uploads
- **Settings stored in**: `app_settings` key `filePathSettings` (JSON: `{ localPath, networkPath }`)
- **IPC**: `filePath:getSettings`, `filePath:setSettings`, `filePath:canonicalize`, `filePath:resolve`

### Dates
dd/mm/yyyy everywhere on screen and in reports (user 2026-12-23): `formatDate` (`utils/dateUtils`), `displayDates` (`src/shared/displayDates.ts`) for ISO dates inside stored texts, `<DateInput>` for every date field (lint rule; the native field follows the Windows format). Long dates ("May 1, 2026") only in the wording of issued documents; file names keep yyyy-mm-dd.

### What's New Modal & Release Notes Workflow

Auto-shown modal after each update displaying the changelog:

- **Component**: `WhatsNewModal.tsx` — shown automatically after login when `package.json` version > last-seen version stored per user in DB
- **Data source (priority)**:
  1. GitHub Releases API (`update:getChangelogs` IPC → `UpdateService.getChangelogs()`) — fetches live release notes for the installed version
  2. Fallback: `src/renderer/src/whatsNew.ts` `WHATS_NEW` array — used when GitHub is unreachable or the release has no body text
- **Version matching**: GitHub tag_name is `v5.x.x`; modal strips the leading `v` with `.replace(/^v/, '')` to match `package.json` version
- **Parsing**: `parseNotes(body)` extracts bullet lines (`- Tag: Text`); falls back to `WHATS_NEW` when parsed items array is empty

**Release workflow for each new version:**
1. Bump version in `package.json`
2. Replace `RELEASE_NOTES.md` content with the new version's changes (this file is used as the GitHub release body)
3. Add a new entry at the **top** of `WHATS_NEW` in `src/renderer/src/whatsNew.ts` (same version, same items as RELEASE_NOTES)
4. Create GitHub release tagged `vX.Y.Z`, paste `RELEASE_NOTES.md` as the release body
5. `RELEASE_NOTES.md` has a `!RELEASE_NOTES.md` exception in `.gitignore` (the file itself uses `*.md` exclusion)

**Hot-updates worth announcing** (same version, new build; 2026-10-31): add a `WHATS_NEW` entry at the top with the SAME version and an `update` id (e.g. `documents-sanctions`). `currentWhatsNew(version)` = the newest entry of the installed version; the seen flag is per user + version + update id (`whatsNewSeenKey`, localStorage), so a new update entry pops up once again; an update entry is shown from `WHATS_NEW` (GitHub has only the version's release). User rule: only what users notice and use (new features), never bug fixes or small changes

### UpdateService

Electron-updater configuration (`src/main/services/UpdateService.ts`):

- **`allowPrerelease = false`**: Full installer updates only check stable releases, ignoring `code-latest` prerelease
- **Error handler**: Silently ignores errors related to `code-latest` tag (prevents false error notifications)
- **Changelog API**: Filters out `code-latest` releases when fetching changelogs for What's New modal

### Hot-Update System

Bootstrap + overlay architecture for code-only deployments without full installer rebuilds:

- **Entry point**: `src/main/bootstrap.ts` is the app entry (`package.json` main = `./out/main/bootstrap.js`)
- **Startup check**: On launch, checks `%APPDATA%/vessel-compliance/hot-update/out/` for cached code; if found, loads that instead of bundled code
- **Extract path**: Zip extracts into `out/` subdirectory (fixes path mismatch between zip structure and expected load path)
- **HotUpdateService** (`src/main/services/HotUpdateService.ts`): Checks GitHub `code-latest` prerelease tag for newer builds
- **Auto-apply**: Downloads and applies updates on startup (the window already shows its loading state), restarts automatically. Each update request gives up after 15 s without data
- **Window safety**: All `mainWindow` calls guarded against `isDestroyed()` during restart to prevent crashes
- **Background check**: Every 30 min while running; shows notification bar in renderer if update found
- **Deploy command**: `npm run deploy` builds + uploads `code-update.zip` to GitHub via `gh` CLI
- **Deploy script**: `scripts/deploy-update.js` — uses temp `.ps1` files, `--prerelease` flag, `--notes-file` for GitHub release
- **Build numbers**: Auto-incrementing, version shown as `v7.6.7b3` format in sidebar
- **Admin visibility**: Settings → File Paths → Hot Updates section shows source/build/status
- **Workers** (2026-12-23): start every utility process with `forkWorker` (`src/main/workerProcess.ts`). It runs the running build's own copy through `workers/boot.ts`, which sets Node's module paths again: Electron clears NODE_PATH at process start, so a worker in the hot-update folder could not find mammoth / better-sqlite3. Before this the parser always came from the 8.1.0 installer (no text mode: types and vessels were never recognised from a document's content on installed PCs) and the sanctions search process failed and fell back to the main process. Exception: `sicOcr.js` still loads from the ASAR, so changes to it need an installer
- **Isolation**: `electron-updater` configured with `allowPrerelease = false` + error handler ignores `code-latest`, so hot-updates and full updates do not interfere

### Export Save dialog remembers the folder
`file:save` (every export with a Save dialog, e.g. quotations) opens in the last folder used, kept per Windows user in electron-store (`lastExportDir`, survives restarts); a folder that no longer exists falls back to Downloads. Policy exports with a policy folder skip the dialog.
