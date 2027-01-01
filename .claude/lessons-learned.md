# Lessons Learned — Vessel Compliance Project

Patterns, traps, and hard-won knowledge from working on this codebase.

---

## MySQL / Database

### DECIMAL columns return strings from raw queries
`SELECT gross_tonnage FROM vessels` returns `"4737.00"` (string), not `4737` (number).
Processed queries that call `Number(r.grossTonnage)` in the result mapper return a proper number.
Raw queries used for audit log comparison do not — causing `String("4737.00") !== String(4737)` false positives.
**Fix**: normalize with `String(parseFloat(val))` before comparing numeric fields in audit loops.

### MySQL wildcard selects return snake_case — TypeScript expects camelCase
`SELECT sw.* FROM survey_warranties sw` returns raw column names (`survey_id`, `deadline_type`).
TypeScript interfaces use camelCase (`surveyId`, `deadlineType`).
**Rule**: never use wildcard selects for tables whose columns are referenced in typed interfaces. Always write explicit `col AS camelCaseName` aliases.

### runMigrations() — unique variable names per migration block
Block-scoped `const [arCols]` repeated across multiple migration blocks causes TS2451 (duplicate identifier).
**Rule**: use unique names per block, e.g. `const [wbCols]`, `const [sfCols]`.

### New columns must be nullable or have a DEFAULT
If a `NOT NULL` column is added and an older client version inserts without it, the insert fails.
`schema.sql` is cut into statements at every `;`: none in its comments, or the whole migration fails (only a line in the log).

All schema migrations in this project add columns as `NULL` or with a `DEFAULT` — maintain this invariant.

### Schema migrations are additive and safe across versions
Old client + new schema: extra columns silently ignored.
New client + old schema: `SHOW COLUMNS` guards prevent double-ALTER errors.
Collations are set at table creation and never changed by the app. No version rollback risk.

---

### Never run `initSchema()` from anything but the app
Its fingerprint covers the adapter's source: another program with another build would run the migrations again (the local API only calls `connect()`).

---

## React / Component Patterns

### Data loaded in one tab is not available in another unless loaded in `loadData`
`dynamicPolicies` was only loaded when the user switched to the Policies tab.
This caused `resolveEffectivePolicyExpiry([])` to always return `undefined` on the Documents tab.
**Rule**: any data needed across multiple tabs must be loaded in the main `loadData()` call, not lazily in a tab-switch handler.

### `useCallback([], [])` to prevent infinite `useEffect` loops
If `loadData` is defined as a plain `async function` inside a component and used as a `useEffect` dependency, it re-creates on every render → infinite loop.
**Fix**: wrap `loadData` in `useCallback([], [])` so its reference is stable.

### `useState(prop)` does not follow the prop after mount
`useState(props.x)` reads `x` on the first render only. Add an effect that copies a later change, or give the component a `key`.

### Read the latest state after an `await`
Several quick clicks each keep the state of their own render. After an await read a ref (or use the updater form of setState), or the last click overwrites the others.

### Classification society stale IDs
The junction table (`vessel_classifications`) stores UUIDs. If a society is deleted and re-added, it gets a new UUID. The old UUID remains in the junction table but no longer matches any entry in `classification_societies`.
**Fix**: seed logic should check `validIds.length === 0` (IDs that match current societies), not just `vesselClassificationIds.size === 0`.

---

## Audit Log Patterns

### Store resolved names, not raw IDs, in audit entries
Storing UUIDs in `vessel_audit_log` for relation fields (like `customer_id`) makes the history unreadable.
At write time: resolve IDs to names before calling `addVesselAuditEntry`.
For legacy entries already stored as UUIDs: resolve at render time with a lazy lookup (the Activity tab in `VesselDetail.tsx`).

### UUID detection for legacy resolution
Pattern for detecting raw UUIDs at render time:
```typescript
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
```
Collect all matching values from relevant audit entries, fetch entity names once, build a Map.

---

## IPC / Preload

### Every layer must be touched for a new feature
types.ts → adapter.ts → main/index.ts → preload/index.ts → preload/index.d.ts → component (CLAUDE.md, "Adding a New Feature").
Missing one causes a silent runtime failure (the method is undefined on `window.api`).

### How a failure arrives (`src/preload/ipcErrorPolicy.ts`)
`safeHandle` never throws: it returns `{ error: true, message }`. The preload turns that into a REJECTED promise for mutation channels (add / update / delete / set / save... verbs), so a failed save cannot show a success message. Reads, and the channels in `LEGACY_ERROR_VALUE_CHANNELS`, still RESOLVE with the error value: wrap them in `ok()` or `asArray()` (`utils/ipc.ts`), or an error object lands in the state. A new channel whose verb the policy does not know behaves like a read.

### IPC session cache must be updated alongside DB
When saving user-specific settings (theme, window size, sanctions threshold), the in-memory session cache must also be updated:
```typescript
auth.getSessionData(sessionId).user.fieldName = newValue
```
Without this, `auth:getSession` returns stale data until the user logs out and back in.

---

## Git / Version Control

### `.gitignore` `*.md` rule silently excludes RELEASE_NOTES.md
If `.gitignore` has `*.md`, `RELEASE_NOTES.md` is excluded and never tracked.
`git status` doesn't show it as untracked (ignored files are hidden).
`git status RELEASE_NOTES.md` shows "nothing to commit" (misleading — it's ignored, not clean).
**Fix**: add `!RELEASE_NOTES.md` exception line after the `*.md` rule in `.gitignore`.

### `git add -u` does not work for untracked/ignored files
`-u` only stages changes to files already tracked by git. For a newly unignored file, use plain `git add filename`.

### `git status` hides ignored files
To see if a specific file is being ignored: `git check-ignore -v RELEASE_NOTES.md`.

---

## Release Notes / What's New Modal

### GitHub tag_name includes the `v` prefix
GitHub release `tag_name` is `"v5.4.0"`, not `"5.4.0"`.
The modal must strip it: `latest.version.replace(/^v/, '')` before comparing with `package.json` version.

### Fall back on empty parsed items, not empty raw notes
The GitHub release body may exist but parse to zero items (e.g. wrong format, whitespace only).
Check `parsed.length === 0`, not `data.length === 0`, before falling back to `whatsNew.ts`.

### Release files
See "What's New Modal & Release Notes Workflow" in `.claude/docs/app.md`.

---

## UI / Design Patterns

### A native date field is unreliable
Its clear button does not always fire `onChange`, and it shows the Windows format. Use `<DateInput>` (`components/ui`), with its own clear button beside it where a date may be emptied.

### Sticky sidebar layout for filter + results pages
For query/filter pages (like DynamicAddressBook):
- Left aside: fixed width (270px), `position: sticky; top: 20px` — stays in view while results scroll
- Right div: `flex: 1; min-width: 0` — takes remaining space
- Filter sections separated by `borderBottom: '1px solid var(--table-border)'`
- Collapsible sections for long lists (e.g. flag states) default to collapsed to reduce initial visual noise

### Two-state empty panel for query pages
Always show two distinct empty states:
1. "No query run yet" — before the user has searched (different icon/message from "no results")
2. "No contacts found" — after search with 0 results
Never conflate these into a single "no data" state.

### Histogram (vertical column chart) vs horizontal bar chart
Use vertical column bars (histogram) for ordered distributions (vessel age buckets, tonnage ranges).
Use horizontal bar rows for categorical comparisons (flag states, vessel types).
Column bars: height proportional to `count / maxCount * 100%`; show count + percentage above each bar.

---

## Component Architecture Decisions

### DynamicAddressBook is self-contained
Loads its own filter data (`getPolicyTypes`, `getFlagStates`) on mount.
Does not receive vessel/entity data from parent — queries via `queryDAB` IPC on user action.

### `allEntities` in EntityDirectory must be the full unfiltered list
Using the paginated `entities` state for parent-company lookups causes "undefined (role)" when the parent entity is on a different page.
`allEntities` state is loaded separately via `getEntities()` (no pagination) and used only for lookups.

---

## DOCX Export Layout (`docx` library — PolicyExportService)

### Nested-table cell text is inset ~108twip vs paragraphs — zero the cell margins
A borderless nested table (inside a section's body cell) renders its cell text ~108 twips (Word's default `tblCellMar`) to the RIGHT of the paragraph text in the same cell — so vessel/insured/period/deductible tables looked misaligned with the section paragraphs. Reducing the table WIDTH (the earlier `POL_BODY_INNER_W` attempt) does NOT fix the left position. **Fix**: set `margins: { marginUnitType: WidthType.DXA, top:0, bottom:0, left:0, right:0 }` on the table (`POL_TABLE_MARGINS` for policy, `BC_TABLE_MARGINS` for blue cards) so cell text sits flush-left with the paragraphs.

### Keep a multi-line section title whole with `keepLines`, NOT the row with `cantSplit`
When a section (title cell + content cell) spans a page boundary, the multi-line title (e.g. "PREMIUM PAYMENT CONDITION PRECEDENT") can split 2-and-2 across pages. `cantSplit: true` on the `TableRow` fixes the split but forces the WHOLE section onto the next page → big blank gaps at page bottoms (users dislike this). **Fix**: leave the row splittable (content flows across pages) and put `keepLines: true` on the title paragraph — it holds all the title's lines together on one page while content flows. Applied to all 6 `makeRow` builders (policy/DA/CA/endorsement).

### Precise small gaps: `polSpacerPts(n)` not `polEmptyP()`
`polEmptyP()` is a full blank line (~14pt: line 240 + after 40). For a small gap (3pt/6pt between clauses) use an exact-height empty paragraph: `spacing: { before:0, after:0, line: n*20, lineRule: 'exact' }` (`polSpacerPts(n)`). Used for premium-payment clause gaps, trading-warranty section gaps, broker c/o gap.

### Indent a continuation line under a numbered list item
A plain paragraph following a `numbering`-ref list item renders at the left margin, not under the item's text. To align it under the numbered text, give it `indent: { left: 240 }` (matching the numbering's text indent — trading-numbered level 0 uses `left:240, hanging:240`, so the wrapped text sits at 240). Used for the excluded-country list under trading section 1.

### Verify a Word layout by looking at it, don't reason about it
Nested-table alignment and page breaks are counter-intuitive. Make the document, convert it to PDF with Word itself (the users print from Word; LibreOffice breaks pages elsewhere), and look at the pages.

### `generatePolicyDocxBuffer` returns a fileName WITHOUT extension
The buffer helper returns `fileName` with no `.docx` (the PDF+T&C path re-derives it). When writing the file yourself, append `.docx` yourself or the file lands extensionless.

### Blue-card addressed-to and ratification live on `flag_states`
`flag_states.authority_name`/`authority_address` (set in Flag State settings; ~14/39 flags have them) + `ratified_bunker`/`ratified_wreck`. BBC is addressed to the flag authority only when `ratified_bunker`; WRC when `ratified_wreck`; MLC cards are addressed to the provider (never the flag). Conversion auto-fills addressed-to for ratifying flags; a backfill migration heals existing blank BBC/WRC cards.

---

## Office programs driven by the app

- **Word asks the default printer about every page**: with a network printer a 21-page document took 67 s to convert. The Word session prints to "Microsoft Print to PDF" (`DocxToPdfService`), the Windows default printer is not changed
- **Excel opening a file that is in use waits on a hidden question** until the script times out. Look first whether the file is open (`assertNotOpen`)
- **Excel can save and then hang on closing**: read the file again before saying that the row was not written
- **One job at a time per register**, under a database lock: two PCs would take the same number
- Reading a scan: one OCR reading can take one digit for another. Take a number, date or amount only when two readings agree, else leave it empty

---

## Database dumps

`mysqldump --default-character-set=utf8mb4 --result-file=out.sql`, never `> out.sql` in PowerShell: it re-encodes the file and every accent and Arabic letter becomes `?`. After importing a production dump on the dev PC run `node test-env/setup-test-env.cjs`, or the local app looks for the real registers and folders.

---

## Drag-to-sort (HTML5 drag and drop)
- Setting `dataTransfer.effectAllowed = 'move'` / `dropEffect = 'move'` made the drop never arrive (Electron on Windows, 2026-11-03): the drop line showed, release did nothing. `ui/useDragSort` sets neither.
- A row that is always `draggable` steals text selection from its inputs: useDragSort makes the row draggable only while its handle is pressed.
- CDP testing: mouse events alone start the OS drag loop but never drop; use `Input.setInterceptDrags` + `Input.dispatchDragEvent` (scratchpad drag.mjs).
- Pick-list highlight: a list that scrolls under a resting mouse fires mousemove at the same point; Combobox ignores moves without a real coordinate change, or the keyboard highlight jumps back.

## Patterns to Avoid

- **Never call `loadDynamicPolicies()` only on tab switch** if the data is needed on other tabs (e.g. Documents tab needs P&I date from dynamicPolicies)
- **Never read a policy's content by `quotationId`**: an edited policy has its own cover. Use `policyCoverId(policy)` (`shared/policyCover.ts`)
- **Never write a quotation out just to read it without `onlyRead: true`**: its wordings are frozen otherwise
- **Never put a real vessel, company, policy number or amount in code, comments, docs, tests or commit messages**: the repo is public
- **Never store foreign-key UUIDs directly in audit log text fields** — always resolve to human-readable names at write time
- **Never use `SELECT *` for tables with snake_case columns** in code that feeds TypeScript interfaces expecting camelCase
- **Never add `NOT NULL` columns without a DEFAULT** in schema migrations (breaks older client versions)
- **Never hardcode hex colors** for danger/warning/success UI — always use `var(--danger)`, `var(--warning)`, `var(--success)`
- **Never build a dialog by hand**: `<Modal>` from `components/ui` (background, Escape, question before typed text is lost)
- **Never use native `window.confirm`/`alert`/`prompt`** — in Electron they steal keyboard focus and leave inputs unresponsive ("stuck"). Use `confirmDialog`/`alertDialog`/`promptDialog` from `components/DialogHost.tsx`
- **MySQL pool uses `dateStrings: true`** — DATETIME values come back as `"YYYY-MM-DD HH:MM:SS"` (space, NOT ISO `T`). To get the date part use `String(d).slice(0, 10)`, never `.split('T')[0]` (which returns the whole string and breaks date-range comparisons). Compute date-filter bounds in LOCAL time, not `toISOString()` (UTC), to match server-local timestamps
- **Watch for temporal-dead-zone in large builders** — a helper that references a `const` declared later in the same function throws "Cannot access 'x' before initialization" only when actually called (e.g. PolicyExportService `filterByAlt` using `vessel` before its declaration). Declare shared vars before the helpers that close over them
- **Quotation export features must be mirrored in PolicyExportService** — policies are converted from quotations; hull condition ordering, custom-condition interleaving, and orphan-clause hiding all have parallel implementations that must be kept in sync
- **Never use a runtime `require('./relative/path')` in main-process handlers** — it resolves in `npm run dev` (files on disk) but FAILS in the bundled production main process ("Cannot find module"). Use top-level ESM `import` so it's bundled at build time. (Caused SIC add/update to silently fail in production.)
- **Never `await import('pkg')` an installed package in the main process.** The hot-update cache has no node_modules; the bootstrap adds the ASAR node_modules to NODE_PATH, which `require` honours but a dynamic `import()` (ESM resolver) does NOT. It works from the installer and in dev, and fails only on PCs running a code update (`Cannot find package 'jszip'`). This broke the updater itself (2026-10-14): PCs on hot-update build 71 could not install 72 and needed the hot-update folder deleted by hand. Use a static import (compiled to require). Relative `import('./x')` of our own modules is fine. Enforced by ESLint (`no-restricted-syntax` on `ImportExpression` in src/main, src/preload, src/shared, eslint.config.mjs) since 2026-10-17, after the same pattern was found in DocxToPdfService (jszip / pdf-lib, Word T&C exports).
- **Pushing to GitHub ≠ deploying.** Production only updates via `npm run deploy` (hot-update). Bundle-only bugs (see runtime-require lesson) and any fix won't appear on production until deployed — suspect this first when a pushed fix "doesn't work" on prod.
- **A `radio` input's `onChange` only fires when it becomes CHECKED** — clicking an already-checked radio does nothing. Never pair a toggle-style radio with UI that hides the alternative when it's on (blue-card "None" radio hid the card list → couldn't un-None and couldn't pick a card → locked). Keep the alternatives visible/clickable, or use a checkbox.
- **Never key React lists on `Date.now()`** — several items created in the same millisecond collide on the same id → duplicate keys → reconciliation can't remove nodes (toasts got stuck on screen when exporting multiple blue cards). Use a monotonic counter (`toast-${Date.now()}-${counter++}`).
- **`convertQuotationToPolicy` must fill every blue-card field itself** — the INSERT originally set only type/dates, so port_of_registry, owner_entity_id/name/address (and addressed-to for BBC/WRC) came out blank. The window for new blue cards resolves these; the conversion does the same in the main process (flag_state_ports default/single port; registered-owner assured + entity_addresses).
- **Quotation and Policy exports must order sections identically** — they diverged on deductibles: the quotation put the aggregate "When one incident…" clause right after the deductibles table, the policy put it after the text deductibles. When touching one export's section order, check the other (deductibles, exclusions, LOL, hull conditions all have parallel builders).
- **Entity/insured addresses are stored entirely in `address_line1`** — the entry UI is a single "Full address" textarea; `address_line2`/`city`/`country`/`postal_code` columns exist but are never populated. Newlines ARE preserved, so reading only `address_line1` gives the whole (possibly multi-line) address. Don't "fix" a reader to compose the structured columns — they're empty.
- **The policy setup takes the start from the policy it renews first**, then from the date in the quotation's period wording (`parsePeriodStart`). When the two differ it says so and the user chooses: a start in next year is not a bug
- **Empty-paragraph spacers stack in DOCX exports** — `mp()` turns blank source lines into empty paragraphs, and explicit `emptyP()` spacers add more, so sections doubled up blank lines (LOL section). Tag empties in a WeakSet and run the section content through a collapse pass (drop leading/duplicate/trailing empties).
