# Quotations

Quotation types, editor tabs, premium, warranties, subjectivities, hull / P&I / LOL alternatives, FD&D, cargo, war excess, exports, workflow, registry, lock, recycle bin. Read with the root CLAUDE.md (architecture, IPC chain, migrations, code style).

### Unified Policy / Quotation Types

Single `policy_types` table serves both vessel policies and quotations. The `code` column (P, H, W, F, L, C) drives quotation behavior (tab visibility, export format, warranty scoping).

- **Table**: `policy_types` (id, name, code, order_index) — seeded with P&I (P), Hull (H), War Risk (W), FDD (F), Loss of Hire (L), Cargo (C)
- **Unified**: `quotation_types` table is legacy — all CRUD methods (`getQuotationTypes`, `addQuotationType`, etc.) now read/write `policy_types` WHERE code IS NOT NULL
- **`quotation_type_id`** on `quotations` table — now references `policy_types` rows (migrated from old `quotation_types` IDs)
- **Auto-reference**: `Q/{code}/{YY}/{serial}` for DB-based (e.g. `Q/P/26/1`); `Q/{R|N}/{branch}/{YY}/{serial}` for registry-based
- **Registry serial guard** (2026-12-10): the next registry serial = the HIGHEST serial in the year sheet's column D (any row, text serials too; it used to be the last row's) or the highest serial on any quotation of the year in the DB (`getMaxRegistrySerial`, deleted and revisions included), whichever is bigger, + 1. Why: on 19 Nov 2026 the prod register showed 2071 as its last serial although 2072-2090 had been issued (rows lost, likely an older copy saved over it), so 2072-2085 were handed out again (duplicates 2073, 2076, 2078, 2079, 2085)
- **Starting serial**: Configurable per type in Quotation Settings → Quotation Types
- **Admin Panel**: Policy Types section manages both policy and quotation types with name + code fields
- **Renaming**: Renaming a type auto-reflects everywhere since all references are by UUID. The `code` field should NOT be renamed (drives application logic).
- **IPC**: `db:getQuotationTypes`, `db:addQuotationType`, etc. delegate to `policy_types` table

### Document Type Policy Tags

Document types can be tagged with applicable policy types to control which documents appear in broker-specific compliance reports.

- **Junction table**: `document_type_policy_types` (document_type_id, policy_type_id)
- **Empty = all types**: A document with no tags is relevant to all policy types
- **Admin Panel**: Policy type checkboxes (with "All" chip) in document type add/edit forms. Read-only display shows type badges or green "All Types" badge.
- **Compliance filtering**: `buildVesselRow`, ZIP export, and Copy Missing all filter documents by the customer's active policy types for each vessel. Vessel-level exports (no customer filter) show all documents.
- **`policyTypeIds`**: Optional `string[]` on `DocumentType` interface
- **Lightweight list query**: `getQuotations()` returns only display fields (no MEDIUMTEXT blobs); `getQuotation(id)` loads full record for editor
- **Vessel name in list**: Subquery on `quotation_vessels` with `COALESCE(v.name, qv.name)` to resolve fleet-linked or manually-entered vessel names; shows `+N` for multi-vessel quotations
- **Shared tabs** (all types): insured, vessel, trading, period, premium, warranties, subjectivities. Type-specific tabs: P&I gets conditions/deductibles/exclusions/liability; H&M gets agreed value/hull conditions
- **Tab visibility**: `allTabs` array with optional `types?: string[]` field, filtered by `getTabsForType(typeCode)`

### Quotations

Quotation management system:

- **QuotationManager** (`src/renderer/src/components/QuotationManager.tsx`): Main quotation list and management
- **QuotationEditor** (`src/renderer/src/components/QuotationEditor.tsx`): Create/edit quotation details with tabbed sections (Conditions, Warranties, Deductibles, Exclusions, etc.)
- **QuotationList** (`src/renderer/src/components/QuotationList.tsx`): Quotation listing view
- **Editor header**: the first row wraps (no overflow on small windows). The quotation name (`quotations.title`, e.g. the fleet name) is an inline input there (`.inline-combo`, shown uppercase); empty = the vessel names as placeholder. The list Vessel column shows the name with "N vessels" for a fleet when one is set (user 2026-11-02)
- **QuotationSettings** (`src/renderer/src/components/QuotationSettings.tsx`): Two-tier navigation — category selector (General / P&I / H&M) on top, filtered tab chips below. General: Quotation Types, Warranties, Subjectivities, Trading Countries, Trading Warranty, Sanctions Versions, Standard Texts, Instalment Defaults, Section Order, Logo. P&I: Conditions, Deductibles, Exclusions, Limits of Liability, Addl. Clauses. H&M: Agreed Value, Clauses, Addl. Conditions.
- **RichTextEditor** (`src/renderer/src/components/RichTextEditor.tsx`): Rich text editing for quotation content
- **Export**: `QuotationExportService.ts` with DOCX (`htmlToDocx.ts`) and PDF (`htmlToPdfText.ts`) export
- **Settings lists cache** (`quotation-tabs/masterDataCache.ts`): the editor tabs read settings lists once per editor session. Every successful save on a settings-list channel (`isSettingsListSave` in index.ts `safeHandle`: pi/hull/war/cargo/premium/survey templates/entity doc types without `Quotation` in the name, db document/vessel/quotation types, classification societies, subjectivities, `settings:set`) bumps `app_settings.quotation_settings_version`; on each tab switch the editor reads it (`checkSettingsVersion`) and, if it changed, clears the cache, remounts the tab and reloads its standard texts / sanctions versions (never the quotation itself). A new settings-list channel is covered when it follows that naming

### Vessel Tab: New Vessel form

- **Flag field** (VesselTab): searches flag name or 3-letter code (`filterFlags`, up to 50). The list scrolls itself into view when it opens (the field is low in the form: on a small screen it used to open below the window), works with the keyboard (Down/Up, Enter picks, Escape closes), says "No flag matches" instead of showing nothing, and a typed name or code that is a flag becomes that flag's name on leaving the field. The flag list itself needs only a signed-in user (`db:getFlagStates`)

### Quotation Vessel Scope

Per-item vessel scoping for multi-vessel quotations:

- **`vessel_scope TEXT DEFAULT NULL`** on all 8 quotation item tables (warranties, custom warranties, deductibles, text deductibles, subjectivities, clauses, additional clauses, exclusions)
- **NULL scope = all vessels**; array of quotation_vessel IDs = specific vessels
- **VesselScopeChips** (`src/renderer/src/components/VesselScopeChips.tsx`): Compact chip row rendered under each item when 2+ vessels. "All" button + per-vessel toggle buttons
- **Export annotation**: `vesselScopeSuffix()` helper appends `(VESSEL NAME, VESSEL NAME)` to scoped items in PDF/DOCX
- **Bulk set preservation**: SET methods (warranties, clauses, exclusions) that delete-and-reinsert read existing `vessel_scope` into a `scopeMap` before delete, then restore during re-insert
- **Insureds are scoped by LABEL**, not id: `quotation_assureds.vessel_label` (V1, V2...). Reordering vessels (`reorderQuotationVessels`) relabels the vessels AND moves their insureds to the new labels in one transaction (temporary labels avoid swap mix-ups); deleting a vessel does the same for the remaining ones. Before 2026-12-17 the reorder relabelled only the vessels, so insureds jumped to another vessel
- **Update methods**: `updateQuotationWarrantyVesselScope` / `updateQuotationClauseVesselScope` update by `quotation_id + pi_*_id` pair; `updateQuotationItemVesselScope` is generic with `allowedTables` whitelist

### Quotation Premium System

Premium management with per-vessel amounts, sequential discounts, and non-refundable options:

- **Per-vessel premiums**: `premium_amount DECIMAL(15,2)` on `quotation_vessels` table. Multi-vessel quotations show a premium table in PremiumTab with per-vessel inputs; total auto-syncs to `quotation.premiumAmount`
- **Currency**: Quotation-level `premiumCurrency` in the editor header. Changing it (`changeQuotationCurrency`, IPC `db:updateQuotationCurrency`) moves every currency of the quotation still on the OLD one to the new one: the quotation's limit / agreed value / IV / insured value currencies, deductibles, sub-limits, LOL options, agreed value options, P&I and hull alternatives, vessels (`QUOTATION_CURRENCY_COLUMNS`). A currency set to something else was chosen on purpose and stays (the toast counts both); empty ones follow anyway. New deductibles take the quotation currency, new sub-limits the limit's currency
- **Auto-label**: Premium field shows "Technical Premium" when NCB or UPCC is enabled; "Premium" otherwise
- **NCB (No Claims Bonus)**: Checkbox + percentage/amount + rich text. Export renders only the `ncbText` with `{ncb_amount}` and `{ncb_percent}` placeholders replaced. Ticking the box fills in the NCB template marked default (star) in Quotation Settings > General > NCB / UPCC (`premium_text_templates.is_default`, one per type); "Load from template..." above the text replaces it with any other template. The old Standard Texts fields ncbDefaultText / upccDefaultText are no longer shown or used: `migration_premium_default_template_v1` moved them once into a template named Default (or marked an identical existing one); an empty one (UPCC in prod) left no default (user 2026-11-02).
- **UPCC (Upfront Continuity)**: Checkbox + percentage/amount + rich text. Same placeholder pattern (`{upcc_amount}`, `{upcc_percent}`). DB columns still named `cpc_*` (aliased to `upcc*` in adapter)
- **Ticked with no wording**: the export check (`validateBeforeExport`) lists "NCB / UPCC is ticked but has no wording (Premium tab)" when the box is ticked and the text is blank (no starred template fills it), else the export printed the heading alone
- **Per-vessel UPCC rate**: `quotation_vessels.upcc_percent` (NULL = the quotation's rate), the small % box beside each vessel's UPCC tick in the fleet premium table (percentage UPCC only). `computePayablePremium` uses it (`upccPercentFor`), so the converter, policy and QuickBooks follow; the quotation's `{upcc_percent}` prints "17.5% (12.5% for SAND WEAVER)" (`upccPercentText`), a policy prints its vessel's own rate. Copied with the quotation
- **Sequential discount calculation**: `Payable = Technical × (1 - NCB%) × (1 - UPCC%)` — discounts applied multiplicatively, not additively
- **Hull conditions saving and export**: every list saved as a whole (hull conditions and additional conditions, P&I clauses, warranties, exclusions, excluded countries, instalments, agreed value items, war conditions, survey warranties, cargo clauses) goes through `replaceQuotationList`: one transaction with the quotation row locked, in arrival order per quotation. A new list of this kind must use it. Hull, war, cargo and agreed value ticks run one after the other (`tickSaves`, `utils/useTickQueue`): three quick ticks used to leave three copies of every condition (DRAFT-H-0056, 2026-11-06). The export prints each condition once per alternative. A selected hull condition or additional condition whose wording holds its amount placeholder with no amount stops the export before any approval (`utils/hullConditionAmounts.ts`)
- **Paste from email** (Vessels tab > New Vessel): the user pastes the vessel details a broker / owner sent; `utils/parseVesselText.ts` reads labelled values in any layout ("GT: 1,234", "Flag - Togo", "Built 1998/2012", label<tab>value tables, several pairs per line, a label alone on its line with the value below) plus "MV NAME", "IMO 1234567" and "Panamanian flag" without labels. Flag / type / class are matched to the app lists (flag by name, ISO3 code or adjective; class by name or abbreviation) or kept as written. A modal previews what was read; Fill sets only the fields found, the user checks and clicks Add Vessel (the IMO-in-registry check still runs). Labels it does not use (NT, DWT, owners, value...) only end the previous value. Offline, no AI. Types also match their description and broker words (Bulker = BC Bulk Carrier, Livestock = MLV); "Year" = built year; flag codes brokers use (SKN, STV...) and class short forms (NKK, DNV GL, LRS...) are mapped (2026-11-26). The vessel EDIT form on the Vessel tab has the same Flag / Vessel type pick-lists as New Vessel (it had plain text boxes); type lists search the description too. 2026-11-30: a type written without a label ("MV X, Roro-Passenger, Lebanon flag") is found by trying each comma part against the list; a label after a full stop ("IMO 7812945. Class INSB") counts; "IMO N°"; "Reg. No" / "Official No" fill Registry No.; broker words Roro-Passenger / RoPax, Cement (CEM), LPG carrier, chemical tanker. Quotation vessels have a Registry No. field (card shows "Reg. No.") Bare values are read too (`readBareValues`, 2026-12-29): "MV X, IMO 9123456 · Bulk Carrier · 2000 · 20,157 GT · Togo · NK", separated by a dot, comma, |, tab, dash or slash, but only on a line that also holds an IMO number, a tonnage or a vessel type (so an address or signature gives no flag or year).
- **Vessel table in the export**: flag = the ISO3 code and class = the abbreviation for typed vessels too (a typed name / official name / code is looked up in the lists; was only for registry vessels)
- **Deductible presets** (2026-12-10): Quotation Settings > P&I / FD&D > Deductibles > "Deductible presets" (`DeductiblePresets.tsx`): a named list of P&I amount deductibles (tick + amount + second amount), stored in the old unused `pi_deductible_sets` / `pi_deductible_set_items` (no FKs there, so deleting a preset deletes its items by hand; the items' currency column is ignored). Deductibles tab of a P&I quotation: an "Apply preset..." dropdown (plain select, user 2026-12-10) next to "Add deductible from settings" adds the preset's deductibles not yet on the quotation, in settings order, with its amounts in the QUOTATION currency; ones already there keep their values (nothing replaced or removed; toast counts both). Text deductibles are not in presets (defaults are added automatically already)
- **P&I deductibles per vessel**: the per-vessel amounts are folded ("Amount per vessel: the same for all N vessels") while every vessel has the deductible's amount; a click opens them; a deductible where a vessel differs opens by itself
- **Vessel-type exclusions** (Exclusions tab): an exclusion linked to the vessel's type is ticked automatically ONCE per quotation; `quotations.auto_exclusions_offered` (JSON ids, copied with revisions) remembers it, so one the user unticks stays off (it came back every time the tab opened, 2026-11-11). A quotation from before the column that already had exclusions counts its matching ones as offered; a new vessel type added later still gets its exclusions
- **Increased Value (IV) payable**: NCB, UPCC and discounts apply to the IV premium as to H&M (`ivPayablePremium` / `quotationIvPayable` in shared/premium.ts). A percentage applies to both; a FIXED amount comes off H&M only, so H&M payable + IV payable = the payable of the two together, which is what the converter charges. The Premium tab summary and the quotation export show Section A, Section B and Total (alternatives and options get no total, they are choices); the fleet premium table (one or no alternative) still has no IV field
- **Non-refundable**: Quotation-level choice via `nonRefundableType` ('first_instalment' | 'percentage' | null) + `nonRefundablePercent`. Replaces old per-instalment non-refundable fields
- **Instalments**: Number + days from inception only (description field removed). Default days: 1→`[0]`, 2→`[0,180]`, 3→`[0,120,240]`, 4→`[0,90,180,270]`, 12→`[0,30,60...330]`; admin `InstalmentDefaults` settings take priority when configured
- **Export premium table**: Premium section rendered as tables in PDF/DOCX for all cases except single plain premium. Multi-vessel, multi-alternative, and discount scenarios all use tabular format with label/amount columns. PDF uses autoTable with `didParseCell` for bold styling; DOCX uses `premCell`/`premRow`/`premTable` helpers for 2-column Table layout.
- **Per-vessel NCB/UPCC exclusion**: `ncb_excluded` and `upcc_excluded` booleans on `quotation_vessels`. Multi-vessel premium table shows inline checkboxes per vessel. Excluded vessels get plain "X per annum" in export; included vessels get Technical/Payable split. NCB/UPCC text sections append "Applicable to M/V ..." when some vessels excluded.

### Quotation Warranties System

Tag-based warranty categorization with sets, custom warranties, type scope, and bulk management:

- **Type Scope**: `type_scope` column on `pi_warranties` (`'pi'` | `'hull'` | `'both'`). Editor filters visible warranties by quotation type code. Admin UI shows scope selector and badge per warranty.
- **Warranty Tags** (`pi_warranty_tags`): Admin-created category labels (e.g. "Cargo", "Navigation"). Managed in QuotationSettings Warranties tab.
- **Warranty Sets** (`pi_warranty_sets`, `pi_warranty_set_items`): Named groups of warranties (e.g. "Default", "Cargo Warranties") with optional `default_selected` flag. Default sets are applied when the quotation is CREATED, see Quotation Defaults below; the tab still fills an empty older quotation on first open (only once the quotation type is known).
- **Cargo Tag Auto-Linking**: In QuotationEditor, a tag named "Cargo" (case-insensitive) automatically includes warranties with `isCargoRelated = true` in its tab, even if they don't have the tag explicitly assigned via `tagIds`. The "Other" (untagged) tab excludes these to avoid duplication.
- **Bulk Tag Assignment**: QuotationSettings has a "Bulk Tag" mode — checkboxes on each warranty row, Select All/Deselect All, toolbar with tag assign/remove chips, + Cargo/- Cargo, + Default/- Default bulk actions.
- **Custom Warranties** (`quotation_custom_warranties`): Per-quotation ad-hoc warranties added inline in the selected list. Support add, edit, delete, reorder, and bulk import (paste with bullet extraction).
- **Custom Warranty Input**: Auto-growing textarea (`resize: none`, dynamic height via `scrollHeight` on change, max 200px).
- **Import Modal**: Bulk paste warranties with bullet/dash/number stripping, parse preview, then confirm to add as custom warranties.
- **Selected Warranties Order**: `selectedWarrantyIds` array preserves selection order; reorderable via up/down arrows in the selected list.
- **Collapsible sections**: "Additional Text" and "Breach of Warranties" are separate collapsible sections in WarrantiesTab (not nested under Standard Texts)

### Quotation Defaults (at creation)

A new quotation (`addQuotation` -> `applyNewQuotationDefaults` in adapter.ts) starts with what its tabs used to fill in only when first opened, so a quotation exported without visiting a tab is complete:
- **Warranties** (types with a Warranties tab: P, H, W, F, L): the default-selected warranty sets, warranties in the type's scope, settings order
- **Trading countries** (types with a Trading tab: P, F, H): the excluded / DDQ list, `defaultTradingCountries` (shared/quotationTypes.ts, also used by the tab for an empty older quotation): `default_excluded_countries_{code}` setting, else the settings list for the type (Hull: Israel + DDQ only)
- **P&I / FD&D**: all conditions offered for the type (P&I only; FD&D starts with none), default additional-clause sets then individually default clauses, text deductibles marked default (with their default values)
- **Subjectivities order** (SubjectivitiesTab): drag a row by its handle and drop it on another row (a line shows where it lands; the row being edited is not draggable), or focus the handle and use Up / Down. Only the rows between the old and new position get a new `order`. No up / down arrow buttons
- **Subjectivities filled automatically**: a master subjectivity whose linked document types are missing / expiring on the vessels or assureds, every one with NO linked document, and all of them when no registry vessel is linked; never those marked "Only by hand" (`pi_subjectivities.manual_only`, one-click chip in Quotation Settings > Subjectivities), which Select All skips too
- **Subjectivities** cannot be set at creation (they come from the vessels' / assureds' missing documents): `fillDefaultSubjectivities` (`quotation-tabs/subjectivityDefaults.ts`, shared with the tab) runs before the export checks of a DRAFT quotation that never had them; approved quotations are never changed
- Each tab still fills an EMPTY older quotation on first open
- A draft sent by the local API (`main/api/quotations.ts`, see api.md) goes through `addQuotation` too. The rules only a tab applied (hull and agreed value defaults, vessel-type exclusions, instalment days) are in `shared/quotationDefaults.ts`, used by both: change them there
- Duplicates, revisions and renewals copy their source instead (they do not go through `addQuotation`, except a renewal with no earlier policy, which is a blank new quotation)

### Quotation Standard Texts

Section text templates stored in `pi_section_texts` (global defaults) with per-quotation overrides in `quotations.section_texts_override` (MEDIUMTEXT JSON):

- **`PISectionTexts` interface** (`src/shared/types.ts`): All optional string fields for each section
- **`DEFAULT_SECTION_TEXTS`** (`QuotationSettings.tsx`): Hardcoded fallback defaults
- **`SECTION_TEXT_FIELDS`** (`QuotationSettings.tsx`): Defines which fields appear in the Standard Texts settings tab with labels, sections, and row counts
- **Per-quotation override**: `getEffectiveText(key)` checks `quotation.sectionTextsOverride?.[key]` → global texts → `DEFAULT_SECTION_TEXTS[key]`
- **Warranty texts order in export**: warranties list → `warrantiesAdditionalText` → `warrantiesBreach` (warrantiesNote removed from settings UI)
- **CRITICAL — double stringify bug**: When passing `sectionTextsOverride` to `updateField()`, pass the **object** directly, NOT `JSON.stringify(object)`. The adapter's `updateQuotation` already calls `JSON.stringify()` on the value. Double-stringifying causes exponential growth and "Data too long" errors.
- **Column type**: `section_texts_override` must be `MEDIUMTEXT` (16MB), not `TEXT` (64KB). Migration always runs `MODIFY COLUMN` to ensure this.

### Hull Quotation System

H&M quotation type with agreed value, hull clauses, hull alternatives, and additional conditions:

- **Agreed Value Tab** (`AgreedValueTab` in QuotationEditor): Amount + currency, template texts from `hull_agreed_value_texts`, custom texts, reorder, vessel scope. Stored in `quotation_agreed_value_items`.
- **Hull Conditions Tab** (`HullConditionsTab` in QuotationEditor): Hull clause selector (from `hull_clauses`), clause conditions checkboxes (from `hull_clause_conditions`) with defaults auto-applied, text overrides, additional conditions (from `hull_additional_conditions`), vessel scope. Supports multiple alternatives.
- **Hull tables**: `hull_clauses` (name, code), `hull_clause_conditions` (condition_number, text, default_selected), `hull_additional_conditions` (title, text, default_selected), `hull_agreed_value_texts` (text)
- **Per-quotation tables**: `quotation_hull_conditions`, `quotation_hull_additional_conditions`, `quotation_agreed_value_items` — all FK to `quotations(id)` with vessel_scope support
- **Export**: PDF and DOCX include agreed value section (amount + text items) and hull conditions section (clause + conditions + additional conditions)
- **Additional condition/clause titles**: `title VARCHAR(255) NULL` on both `pi_additional_clauses` and `hull_additional_conditions`. Shown bold before code/text in settings and editor only — NOT rendered in exports (PDF/DOCX). Custom hull additional conditions (`quotation_hull_custom_conditions`) DO show their title in exports.

### Hull Alternatives

Multiple clause alternatives per hull quotation, each with its own conditions and premium:

- **Table**: `quotation_hull_alternatives` (id, quotation_id, hull_clause_id, label, premium_amount, order_index)
- **Per-alternative conditions**: `alternative_id VARCHAR(36) DEFAULT NULL` on `quotation_hull_conditions` and `quotation_hull_additional_conditions`. NULL = applies to all alternatives.
- **Condition helpers**: `getAltConditions(altId)`, `getAltSelectedIds(altId)`, `getAltOverrides(altId)`, `getAltAmounts(altId)`, `getAltScopes(altId)` — filter conditions by `alternativeId` match
- **`toggleCondition(condId, alternativeId)`**: Checks by `condId + alternativeId` pair, not flat global set
- **Visual separation**: Each alternative gets a colored left accent border (3px). Colors cycle: `['#00aac8', '#6464ff', '#ff64c8', '#ffb020', '#44cc88']`. IV gets amber `#ffb020` accent. Horizontal dividers between alternatives.
- **Single alternative**: UI identical to current (no "Alternative 1" label). When 2+: show labeled sections per alternative.
- **IV unchanged**: IV clause remains separate, shared across all alternatives
- **Premium per alternative**: Multi-alt hull shows per-alternative premium inputs in PremiumTab with colored card rows. Payable premium calculated per alternative with `computePayable(alt.premiumAmount)`.
- **Export (conditions)**: Each alternative rendered as "Alternative N — [clause wording]" with its scoped conditions. "Applicable to all alternatives" section for `alternativeId = null` conditions. IV section separate.
- **Export (premium)**: Per-alternative premium lines in table format: "Alternative N (code): amount per annum"
- **IPC**: `hull:getQuotationAlternatives`, `hull:addQuotationAlternative`, `hull:updateQuotationAlternative`, `hull:deleteQuotationAlternative`, `hull:reorderQuotationAlternatives`
- **Backward compat**: `hull_clause_id` on quotations kept; synced from `alternatives[0].hullClauseId` when single alternative

### Quotation Type Scope

Warranty and subjectivity filtering by quotation type:

- **`QuotationTypeScope`** (`src/shared/types.ts`): `'pi' | 'hull' | 'both'`
- **`type_scope`** column on `pi_warranties` and `pi_subjectivities` — default `'both'` for backward compatibility
- **Admin UI**: Scope selector (P&I / Hull / Both) in QuotationSettings Warranties and Subjectivities tabs, with colored badge per item
- **Editor filtering**: `visibleWarranties` / `visibleSubjectivities` filtered by `typeScope === 'both' || typeScope === typeCode`

### Trading Warranty Templates

Admin-managed reusable text templates for the trading warranty intro section:

- **Table**: `trading_warranty_templates` (id, name, text, order_index, created_at)
- **Settings UI**: `TradingWarrantyTemplatesTab` in QuotationSettings (General category) with add/edit/delete/reorder, RichTextEditor for template text, name input
- **Editor**: Template selector dropdown above the trading warranty RichTextEditor. Selecting a template populates the text; users can modify or write new text freely.
- **Custom wording hides default text**: When `tradingCustomMode` is enabled ("Use custom wording" checkbox), the standard "Trading Warranty Text" section is hidden. The `!quotation.tradingCustomMode` guard wraps the default text block in TradingTab.
- **IPC**: `pi:getTradingWarrantyTemplates`, `pi:addTradingWarrantyTemplate`, `pi:updateTradingWarrantyTemplate`, `pi:deleteTradingWarrantyTemplate`, `pi:reorderTradingWarrantyTemplates`
- **Per-vessel intro**: `quotation_trading_intros` table stores per-vessel intro text overrides. Multi-vessel quotations show vessel selector bar in TradingTab. "All Vessels" edits `tradingWarrantyIntro` on quotation; specific vessel creates/edits override row. Export renders per-vessel intros with "M/V VESSEL:" headers, shared content (countries, DDQ, Israel) rendered once after all intros. IPC: `trading:getIntros`, `trading:addIntro`, `trading:updateIntro`, `trading:deleteIntro`.

### Quotation Section Order

Type-specific section ordering for quotation exports:

- **Per-type defaults**: Stored in `app_settings` with key `section_order_defaults_{typeCode}` (e.g. `section_order_defaults_P`)
- **Hardcoded fallbacks**: `PI_SECTION_ORDER` and `HULL_SECTION_ORDER` in `QuotationSettings.tsx`, accessed via `getDefaultSectionOrder(typeCode)`
- **Per-quotation override**: `quotations.sectionOrder` field overrides the type default
- **Fallback chain**: per-quotation → type-specific default → hardcoded default
- **Settings UI**: `SectionOrderTab` with P&I/Hull toggle to configure defaults per type
- **Editor modal**: `SectionOrderModal` loads type-specific defaults, filters sections by type-relevant keys

### Settings Items in Use: Hide, Never Delete; Wording Versions (2026-10-31)

Quotations LINK to settings items by id and show their wording live: P&I clauses, warranties, exclusions, additional clauses, hull clauses (+ their conditions), hull additional conditions, war conditions, cargo clauses, cargo institute clauses (`SettingsItemKind`; registry `MySQLAdapter.SETTINGS_ITEM_KINDS`: table, wording fields, link tables, quotation columns, sets, side rows). Deductibles, text deductibles, subjectivities, agreed value texts, survey warranties, trading texts and NCB/UPCC texts COPY their text into the quotation and need none of this. User decisions:
- **Delete**: refused when any quotation uses the item (`assertSettingsItemDeletable`, in every delete handler; a hull clause also counts its conditions) -> **Hide** instead (`is_hidden`; the cargo tables use their `active` column). Hidden items stay in every list getter (exports and editors look ids up there); only the pickers / defaults leave them out
- **Edit**: a WORDING change (the kind's wording fields) to an item used by quotations that went out makes a NEW VERSION (`settingsItemEditTarget` -> `newSettingsItemVersion`, one transaction): the row is copied (all columns, so scope / defaults / order are kept), side rows copied (warranty tags, exclusion vessel types, hull additional-condition clause links), the old row hidden with `replaced_by` = the new id, settings sets moved to the new id, and OPEN DRAFTS (status draft, not locked, not in the bin) moved to it with their `export_snapshot` cleared. A hull clause copies its conditions under the new clause and moves drafts' conditions too. Sent / approved / exported / converted / superseded / binned quotations keep the old row. Metadata changes (tags, default, order, scope) and items used only by drafts are edited in place. No "correct everywhere" option (user)
- IPC `settingsItems:usage(kind)` (id -> {drafts, sent}), `settingsItems:setHidden(kind, id, hidden)`
- **Settings lists** (QuotationSettings.tsx, all 10 lists; hook `useSettingsItemUsage` in components/settings/SettingsItemUsage.ts): "Used in N" badge (tooltip drafts / sent), hidden rows only with "Show hidden (n)" (dimmed, Hidden / Older wording badges), Delete only when unused (with a confirm), Hide / Show otherwise (cargo: the existing ON/OFF toggle), Edit disabled on older versions, a confirm before saving a wording change of an item in sent quotations. Set managers offer only non-hidden items (the cargo set save no longer drops hidden members)
- **Editor** (quotation-tabs; helpers `isHiddenItem` / `offeredItems` / `withoutHiddenIds` in utils/settingsItems.ts): pickers offer non-hidden items plus the ones already selected (marked "Hidden in settings"); every automatic path skips hidden items (select-all clauses on a new quotation, default sets / defaults, auto-add exclusions by vessel type, hull defaults and Sync from settings, first H&M clause, IV fallback, cargo sets)
- **Renewal comparison** (QuotationExportService): ids compared by their latest version (`latestIdResolver` over the live master lists + both quotations' lists), so a newer version is not printed in red as new nor struck through as removed
- Known limit: an editor left open on another PC with the old id writes it back on its next save until its settings cache refreshes

### Quotation Settings Organization

Two-tier navigation in `QuotationSettings.tsx`:

- **Top tier**: Segmented control — General (teal), P&I (blue `#6464ff`), H&M (pink `#ff64c8`)
- **Bottom tier**: Tab chips filtered by active category, colored to match category accent
- **Category mapping**: `CATEGORIES` array + `CATEGORY_TABS` record. Switching category auto-selects first tab.
- **Scalability**: Adding a new quotation type only requires a new entry in `CATEGORIES` and `CATEGORY_TABS`

### P&I Alternatives

Per-quotation P&I alternatives (similar to hull):

- **Table**: `quotation_pi_alternatives` with label, premium_amount
- **Alternative Selector Bar**: Below tab row, colored chips per alternative
- **Per-Alternative Scoping**: Conditions, warranties, deductibles, exclusions can be scoped to specific alternatives. On the Warranties tab each section header (set, Individual, Custom) has the same buttons for all its warranties at once (`AlternativeScopeChips` with `section`; none lit = they differ)
- **Export**: Alternative-specific content with "Additional applicable to Alternative N" sections
- **Preset wording** (P&I clause sets): a set can carry its own wording per clause (`pi_clause_set_items.description_override`; Quotation Settings > P&I / FD&D > Conditions > Clause Sets, the pencil). Applying a set (ConditionsTab `applySet`) uses its wording, else a text typed by hand on the quotation; a wording that came with another set is dropped
- **TBA** (`shared/tba.ts`, 2026-12-29): the TBA button on the Insured tab adds an assured "TBA" with the role chosen. `isTba` names are never added to the Directory, never screened and never asked for an address; they print, stay by name on the policy (`policy_doc_addresses.entity_name`, revisions too) and the policy's "Check before exporting" lists them as still TBA
- **Adding / removing** (2026-12-29): conditions are kept per alternative, so adding alternatives gives the selected conditions to the first (`piMigrateSharedToAlternative`) and copies them, with their texts and vessels, to the second; a third copies the one on screen (`piCopyAlternativeClauses`). Warranties, deductibles, additional clauses and exclusions stay on "All alternatives" until the user limits one (they used to be pinned to Alternative 1, and Alternative 2 was empty while the screen showed it ticked). Removing down to one (`piEndAlternatives`) keeps what belongs to Alternative 1 as the quotation's own. The open tab is remounted (`settingsNonce`) after each
- **Fleet premium (2+ vessels)**: a premium per vessel under each alternative (`quotation_pi_alt_vessel_premiums`, no FK: rows are deleted with the alternative / quotation and cloned with it), entered in the same per-alternative cards as fleet hull (`renderAltVesselCard` in PremiumTab); the alternative's `premium_amount` is the sum. The export prints the hull matrix table, `vesselTechnical` takes the vessel's own amount, and converter / policy export / QuickBooks load it into `altVesselPrems`. `syncAltVesselPremiums` (adapter, on adding / removing a quotation vessel) drops a removed vessel's cells and re-sums; going 1 -> 2 vessels makes the alternative's premium the first vessel's cell, back to 1 folds the grid into the alternative. With 2+ vessels an empty cell is 0 (never a share of the others). A renewal asks which alternative each vessel took and starts from it (the alternatives are settled into each vessel's own terms)
- **Previous premium from the active policy** (2026-12-08): `fillRenewalPreviousPremiums(quotationId, qvId?)` fills EMPTY previous premiums of a renewal from each registry vessel's active vessel policy row of the quotation's cover (vdp.policy_type_id = quotation_type_id; active first, latest end date; skipped if the policy currency differs). The register premium is before NCB (user). Hull is split: H&M Premium -> vessel previous_premium (+ quotation previous_premium_amount for one vessel), IV Premium -> `quotations.previous_iv_premium_amount` (summed over vessels; shown beside every IV premium input, printed after the IV / Section B line). War Premium -> vessel previous premium (no section split). Runs when a registry vessel is added to a renewal (`addQuotationVessel`: Renewals page fallback, fleet renewal's extra vessels) and when a quotation is switched to Renewal (`updateQuotation`, only on the false->true change, so a cleared value stays cleared). Renewals made from the Renew dialog set the previous premiums themselves (see policies.md, Renewing a Policy). The open editor re-reads the quotation's previous premiums after a vessel is added (`vesselVersion`) and after the switch to Renewal (2026-12-15: the server filled them but the Premium tab kept showing an empty box, so the export printed a previous premium the user never saw)
- **Export rule**: "(previously X)" only when set and different to the cent (`showsPrevious` in QuotationExportService): every premium / section / deductible line, and per line in the premium tables (H&M and IV each with their own; the plain no-discount table too)
- **Previous premium fields** (PremiumTab) show only on renewal quotations (`quotations.is_renewal`), or when a previous amount is already entered. A quotation is a renewal when created from the Renewals page, or set with the New business / Renewal select in the editor header (until approval; it also gives R instead of N in the registry number). A new-business quotation whose registry vessels already have a non-cancelled policy of its type shows a "Mark as renewal" hint in the Premium tab
- **Increase %** (2026-12-21): beside every previous premium (single vessel H&M / premium and pro-rata annual, IV, fleet table, war sections 1 / 2) an `IncreaseInput` (PremiumTab). Typing a % sets the premium to previous x (1 + %), rounded by `roundPremium` (utils/premiumIncrease.ts: steps of 50, of 10 under 10,000, the nearest within 10 steps whose payable instalment has no decimals; user: instalments must be whole, a few hundred up or down is fine). Typing the premium updates the % shown (2 decimals, so 5 % rounded can read +5.43). Fleet: "Increase all vessels by" (asks before replacing typed premiums). The % is stored for reporting in `quotations.premium_increase_percent` / `iv_premium_increase_percent` and `quotation_vessels.premium_increase_percent` / `section1_` / `section2_increase_percent`, always derived from the amounts by `refreshPremiumIncrease` (adapter; after updateQuotation / updateQuotationVessel touching an amount, fillRenewalPreviousPremiums, cloneQuotationJunctions and the renewal engine). Plain columns, not generated ones (backup restore inserts every column). Office only: never exported. Single vessel premium + IV are one table (Premium / Previous / Increase / Payable with the instalments under it, like the fleet table; no discount: an Instalments column)

### Per-Vessel Hull Clauses

- **`vessel_scope_id`** on `quotation_hull_alternatives`: Links alternative to a specific vessel
- **Vessel Selector**: In HullConditionsTab when 2+ vessels
- **Export**: Per-vessel sections with vessel names instead of "Alternative 1/2"
- **Priced per vessel**: when the clauses only give vessels their own wording (at most one shared clause, at most one own clause per vessel: `hullClausesPerVesselOnly` in shared/premium.ts) they are not alternatives: the Premium tab and the export use the vessels' own premiums (Technical / Payable per vessel), not one premium per clause. `vesselTechnical` already falls back to the vessel premium when the clause has none
- **Placed by vessel chips**: an additional / custom condition whose vessel chips are exactly the vessels of one clause section prints inside that section (no "(VESSEL)" suffix); one linked in settings only to the shared clause prints under it, not under "Applicable to all vessels"
- **`include_in_shared` toggle**: `include_in_shared TINYINT(1) DEFAULT 1` on `quotation_hull_alternatives`. When a vessel has an override, HullConditionsTab shows "Also include in shared conditions" toggle. When enabled (default), that vessel also appears in the shared section of the export. Toggle updates ALL alternatives for that `vesselScopeId` at once.
- **`includeInShared` in export**: `sharedSectionVesselIds` = non-override vessels PLUS override vessels where `includeInShared !== false`. Override vessels with `includeInShared = false` appear only in their dedicated per-vessel section.

### Survey Warranty Templates for Quotations

- **Templates** (`survey_warranty_templates`): Text with {deadline}, {days}, {event}, {surveyor}, {dateofsurvey} placeholders. Title field for easy reference.
- **Placeholders**: {deadline} (blue), {days} (purple), {event} (red), {surveyor} (green), {dateofsurvey} (amber)
- **Sets** (`survey_warranty_template_sets`): Named groups for batch-apply
- **Editor Tab**: "Survey Warranties" in all quotation types. Templates and selected items visually separated.
- **Placeholder Inputs**: Dropdown presets for deadline, number input for days, text for event/surveyor/dateofsurvey
- **Editable text**: Pencil icon on each selected survey warranty opens inline text editing for the resolved text. A custom warranty keeps its wording in BOTH `custom_text` (shown in the tab) and `text` (read by the quotation / policy exports and the converter); `updateQuotationSurveyWarranty` writes `text` whenever `customText` changes. Until 2026-11-04 an edit saved only `custom_text`, so exports kept the first wording (fixed + one-time copy in runMigrations)
- **Paragraphs in the export**: survey warranties and custom warranties are plain text from a text box. The quotation and policy Word exports print the first paragraph as the bullet and each next line as its own paragraph under it, at the bullet's text indent; a blank line adds a gap (`bulletLinesP` / `polBulletLinesP`). Until 2026-12-18 the whole text went into one TextRun and Word ran the paragraphs together
- **Vessel scope**: VesselScopeChips shown on each survey warranty when 2+ vessels; per-vessel scoping stored in `vessel_scope`
- **Days=0 handling**: When `{days}` is 0, "within 0 days of inception" renders as "prior inception" in exports

### Quotation List View

Redesigned quotation list with view tabs, month navigation, and chip filters:

- **View tabs**: Active (default), Waiting for answer, Validity ending, Accepted, Lost, All, plus saved custom views as tabs. A search looks in every tab and month
- **Month navigator**: Arrow-based navigation centering on M. Default range shows M-1, M, M+1 (3-month window). Label shows the range e.g. "Apr – Jun 2026"; handles year boundaries ("Dec 2025 – Feb 2026"). "Today" button resets to current month.
- **Search**: Bypasses all date/view filters to search ALL quotations. Shows "ALL" indicator when active.
- **Chip filters**: Status and type as toggle chips with counts (not dropdowns)
- **Compact stats**: Inline total count instead of large glass cards
- **Backend**: `viewFilter` (`QuotationViewFilter`): `waiting` / `accepted` / `lost` (see Quotation Outcome), `active` (without converted, accepted and lost; a draft stays even when an earlier revision was accepted), `converted` (old saved views), all / registry / drafts

### War P&I Excess (Section 2)

Two-section war quotations: Section 1 (Hull War) + Section 2 (P&I in excess of Hull):

- **Toggle**: `warExcessEnabled` boolean on `quotations` — enables Section 2 fields in SumInsuredTab
- **Quotation fields**: `war_excess_amount`, `war_excess_rate`, `war_section1_text`, `war_section2_text`, `war_combined_limit_text`
- **Per-vessel fields**: `war_excess_amount`, `war_section1_premium`, `war_section2_premium` on `quotation_vessels`
- **Section 2 formula**: `(section2Amount - section1Amount) × rate` — the excess over Hull value
- **Default rates**: Section 1 = 0.03%, Section 2 = 0.0075% (configurable in war settings)
- **SumInsuredTab**: Per-vessel hull values (Section 1), Section 2 amount/rate, configurable section descriptions and combined limit text. Premium hidden when excess enabled (shown in PremiumTab instead).
- **PremiumTab**: Per-vessel cards with Section 1 + Section 2 premium inputs (both single and multi-vessel)
- **Export Interest section**: Section 1 + Section 2 descriptions
- **Export Sum Insured/Limits**: Per-vessel Section 1 amounts as table + Section 2 amount + combined limit text
- **Export Premium**: Per-vessel Section 1 + Section 2 premium lines
- **War settings** (`war_settings` JSON): `defaultExcessRate`, `section1Text`, `section2Text`, `combinedLimitText`
- **Section order**: `interest` added before `sumInsured` in WAR_SECTION_ORDER
- **Section 2 default rate (%)** is its own field in War settings; `warSection2()` in `src/shared/premium.ts` is the one calculation (never below 0). War prints its own Important Notice (War settings, empty = none), not the P&I one

### Missing Amounts and Whole Premium (2026-12-29)

- `utils/quotationMissing.ts` gives the export warnings and the orange tab dots: period, sanctions clause, IV amount and premium, Hull condition amounts, War Section 1 / 2 amounts and rates, P&I deductibles
- Header and list show the whole premium: `quotedPremium()` (screen) and `quotedTotals()` (adapter, all three list queries) add the Increased Value and both War sections
- Excluded countries for a new quotation: P&I has India, Iran, Israel, Sri Lanka; Hull has Iran and Israel (user 2026-12-29). Editable in Quotation Settings
- `fixStandardTexts` (flag `fix_standard_texts_v1`) corrected typing errors in the settings only; existing quotations keep their text
- An administrator in no permission group can take every workflow step; approving a quotation that already has a `Q/` number keeps it and brings its register row up to date, unless another quotation has the same number (`isQuotationNumberShared`)

### Per-vessel Limit of Liability (fleet P&I)

- `quotations.limit_of_liability_vessel_amounts` (JSON, quotation_vessel id -> amount): "Per-Vessel Override" on the Limit of Liability tab with 2+ vessels; blank = the main amount
- The main amount may stay empty when every vessel has its own: no export warning / tab dot; with only some vessels set the warning names the vessels left without an amount. The export prints one "X (each vessel)" when all are the same, else the per-vessel lines + "values as per above"; the tab preview does the same; policy export and QuickBooks take the vessel's own amount

### LOL Alternatives (P&I)

Multiple Limit of Liability options without full P&I alternatives:

- **Table**: `quotation_lol_options` (id, quotation_id, label, amount, currency, premium_amount, order_index)
- **UI**: Click "Add LOL Alternative" → primary LOL becomes Alternative 1, empty Alternative 2 created. Add more with "Add Alternative". Delete down to 1 reverts to primary.
- **PremiumTab**: Per-alternative premium inputs when LOL options exist (entered only there, not on the Limit of Liability tab)
- **Show premium beside the limits** (`quotations.lol_show_premium`, checkbox on the Limit of Liability tab with 2+ different limits, LOL options or P&I alternatives): the LOL lines read "Alternative 1: USD X - Premium USD Y"; the Premium section always keeps them
- **Export**: Alternatives listed first, a blank line, then the wording ("on all claims...") and the closing sentence. Premium section: bold `Limit : Premium` table (no per annum line)
- **Clone/duplicate**: LOL options copied to new quotation

### Warranty & Subjectivity Multi-Type Scope

Warranties and subjectivities can apply to multiple quotation types:

- **`type_scope` column**: VARCHAR(50), stores comma-separated values (e.g., `'pi,war'`, `'hull,war'`)
- **UI**: Toggle chips (All / P&I / Hull / War / Cargo) in QuotationSettings — multiple selectable
- **Filtering**: `typeScope.split(',').includes(typeCode)` throughout WarrantiesTab, SubjectivitiesTab, exports
- **Display**: Separate colored pills per type (P&I=blue, Hull=pink, War=amber, Cargo=teal)

### Draft Reference Numbers

Draft quotation references include the policy type code:

- **Format**: `DRAFT-{code}-{sequential}` (e.g., `DRAFT-P-0001`, `DRAFT-H-0002`, `DRAFT-W-0003`)
- **Applied to**: new quotations, duplicates, revisions, renewals
- **Revision suffix**: a revision keeps the original number + `-RN` (`Q/N/H/26/2085-R1`, `createQuotationRevision`); approving it writes no register row. The Word export prints the stored number once (`quotationRefText`; it used to add `/RN` again: "2085-R1/R1", fixed 2026-12-09)
- **Backward compatible**: `startsWith('DRAFT-')` checks work for both old and new formats

### Custom Hull Additional Conditions

Per-quotation free-text hull conditions (not from master settings list):
- **Table**: `quotation_hull_custom_conditions` (id, quotation_id, text, title, order_index, vessel_scope, alternative_id)
- **UI**: Custom conditions are merged into the **Additional Conditions** sub-tab in HullConditionsTab (the separate "Custom" tab was removed). One "Conditions Order" list shows additional + custom together with up/down reorder buttons (drag also works).
- **Shared order namespace**: additional and custom conditions share ONE gap-free `order_index` sequence so they interleave. `mapAddForSave` always carries `order`; the reorder renumbers the FULL set (including hidden/orphaned additional) to avoid collisions; `addQuotationHullCustomCondition`/toggle assign order = max(additional+custom)+1; a normalize-on-load fixes legacy overlapping namespaces once.
- **Export**: custom rendered as interleaved bullets with additional (by shared order) in BOTH quotation and policy exports — NOT appended as a separate trailing block. `getAddlBelonging` returns `'none'` (excluded) for additional conditions linked only to clauses no active alternative/IV uses (orphan hiding); the policy export mirrors this with an `activeClauseIds` filter.
- **Bullet/list rendering**: `mpBullet`/`polMpBullet` bullet a leading intro `<p>` that precedes an embedded `<ul>/<ol>` (e.g. GA clause), and nest the list + closing paragraph under it via the `indentOffset` option on `parseHtmlToParagraphs`.
- **Cloned**: On quotation duplicate/renewal via `cloneQuotationJunctions`

### Quotation Editing Lock

Prevents concurrent editing of the same quotation:
- **Schema**: `locked_by VARCHAR(36)`, `locked_at DATETIME` on `quotations`
- **Auto-lock**: QuotationEditor locks on mount, unlocks on unmount
- **Blocked opening**: Locked quotations cannot be opened by other users (not read-only — fully blocked)
- **Heartbeat**: Every 2 min refreshes `locked_at` to keep lock alive
- **Inactivity detection**: After 10 min idle (no mouse/keyboard), heartbeat stops
- **5-min expiry**: Safety net for crashes (reduced from 30 min)
- **Admin force-unlock**: `quotationForceUnlock` IPC; force-unlock button (X) in QuotationList
- **List indicator**: Lock icon next to reference number in QuotationList
- **No updated_at change**: Lock/unlock uses `updated_at = updated_at` to prevent list reordering

**Opened by someone else (2026-12-30)**: the list opens it read-only. "Ask them to close it" sends the person a message; the editor looks every 10 seconds and opens the quotation for editing, freshly loaded, as soon as it is free.

### Quotation Lock Heartbeat

- **Heartbeat**: Pings every 2 min to refresh `locked_at` while editor is open
- **Inactivity**: After 10 min idle (no mouse/keyboard), heartbeat stops
- **Lock expiry**: 5 min (reduced from 30 min)
- **Re-lock**: When user returns from idle, attempts to re-acquire lock
- **Admin force-unlock**: Unlock button in QuotationList actions column (admin only), lock badge with username next to reference
- **IPC**: `quotation:heartbeat`

### HullConditionsTab Compact Redesign

- **Single card**: Merged 3 separate glass-cards into one with 16px padding
- **Compact HullConditionPicker**: Single-line rows with accordion expand (one at a time) for override/amount/scope
- **Collapsible sections**: Conditions (expanded), Additional Conditions (collapsed), Custom Conditions (collapsed) — each with chevron + count badge
- **Section dividers**: Thin 1px borders between sections

### SumInsuredTab MoneyInput

- **MoneyInput component**: Shows thousand separators when not focused, raw number while editing
- **Applied to**: Sum insured amount, per-vessel amounts, Section 2 amount, premium, deductible amounts

### Quotation Registry (Excel-Based Numbering)

**Register not usable while approving** (open in Excel, folder offline; message starts with `REGISTER_PROBLEM`): `QuotationNumberDialog` offers Try again, or a number the user took from the register (checked: form, type, year, serial not used), or for a number it already has "Approve without the register" (its row stays as it was).

Excel registry file for quotation numbering and logging:
- **Path**: Configurable in Admin Panel → File Paths → Quotation Registry
- **Format**: `Q/{R|N}/{branch}/{YY}/{serial}` — R=Renewal, N=New, branch=P/H/W/C/F
- **Serial**: Read from last row column D of current year sheet, incremented
- **Row data**: Date, Quotation Type, Branch, Serial, Reference, Managers, Vessel, IMO, Type, Broker, Remarks
- **Editing an approved quotation** (user 2026-12-25, `EditApprovedQuotation.tsx`): **Edit** in the green banner opens it again directly when it was never exported since its approval; otherwise it asks whether the client has it (marked as sent on the Renewals page: the revision comes first). No = back to the Draft step with the SAME number (register row kept, export snapshot cleared, no revision), a blue banner says who reopened it, and it has to be approved again (Approve again, or Approve & Export). Yes = a revision. With policies, or accepted, only the revision is offered; the server refuses to move a quotation with policies back. Moving Approved -> Draft from the step menu does the same (`reopened` in `moveQuotationLocked`; needs `quotations:edit`). The next approval keeps the number (`wasQuotationApproved` = its workflow log left Approved before) and brings managers, vessel, IMO, type and broker of its register row up to date (`updateRegistryRow`, written only when something changed, in the sheet of the number's year). While reopened, the number and New / Renewal cannot be changed
- **A policy's own cover** is a hidden quotation row (`policy_cover = 1`, status `cover`, always with `deleted_at`): see policies.md, Edit Policy. A new quotation query that lists deleted rows must exclude `policy_cover`
- **Sent to the client** (user 2026-12-25, `src/main/mysql/quotationSent.ts`): taken from the Renewals page, no mark on the quotation. The mark sits on the ENDING POLICY (status "Quotation sent" + `quotation_sent_date`), and the first export fills an empty date, so it counts for a revision only when the date is on or after THIS revision's last approval. `markedOn` = with a "sent" status, `outOn` = that date, else the approval, else the quotation date. New business has no renewal row: Edit asks. Reopening an exported quotation clears the date its export filled, unless the status says sent (`clearUnsentDate`). `renewedPolicySql` is the one match quotation -> renewed policy
- **Validity** (Quotations page only, not Home: user): waiting + exported quotations show "Valid until / Validity ended" under the status (`outOn` + `validity_days`), amber in the last 3 days, red for 14 days after. The tab Validity ending (`viewFilter` `ending`, `validityEnding`) lists those two groups, without the ones answered (`UNANSWERED_SQL`, shared with Home). No validity, and no Ask for an answer on Home, once the renewal of every vessel is marked "Policy sent" (`policySent`)
- **DRAFT on the export**: an unapproved quotation that has its real number already (reopened, or a new revision) prints `Ref: Q/... - DRAFT`. A `DRAFT-` number prints as it is
- **Asking for approval** (user 2026-12-25): who cannot approve gets **Send for approval** = the step Under Review (still status draft, still editable). Approvers see it on Home ("To approve") and in the banner with Approve / Send back; sending back needs a note (checked in `moveQuotationLocked` too) and the asker is told of both. The asker can take it back. No columns: who asked is the last log row into Under Review
- **Compare with policy** (user 2026-12-30, `QuotationVsPolicy.tsx`, `utils/quotationVsPolicy.ts`): button beside Export; what differs from the policy each vessel has now. Only tells, never blocks. Figures, NCB / UPCC and insured come from the vessel's record (its endorsements update it), the wordings from the policy itself: one made in the app is written out (`policyWordBytes`), a Word one is read in the vessel's folder like Check before signing (`wordPolicy:list` / `read` / `text`, also open to who edits or approves quotations), else the user chooses the file. Clause by clause with `compareClauses`. Which policy: same type, not cancelled, begun 45+ days before the quotation's start (its own policy is not one; no start written = begun before the quotation's date), the renewed one first, then the active one. One alternative at a time (`quotationWord(q, { alternativeId })`), one vessel at a time. **`onlyRead: true` whenever a quotation is written out to be read: otherwise its wordings are frozen.** `PolicyDifferencesNote` shows the count by itself when a renewal is sent for approval, approved or exported as a draft; it says nothing when nothing differs. Subjectivities are not compared
- **What changed** (`src/main/mysql/quotationChanges.ts`, `components/QuotationChanges.tsx`, IPC `quotation:getChanges`): shown when asking for approval and when approving (step dialog, Approve & Export). A reopened quotation is compared with `quotations.approved_content` (JSON facts written at reopening, `keepApprovedContent`), a revision with the revision before it, read live. Facts are BY NAME, never by id (a revision has new ids). **A new quotation table or `QUOTATION_CONTENT_COLS` column must be added to `quotationFacts`**, or the approver is not told. A changed ORDER of items is not listed
- Before 2026-12-25 leaving Approved released the number, marked the row CANCELLED and the next approval took a new number; moving to Sent did that too (now it keeps number and status)
- **Year sheets**: Auto-created when year changes
- **Fallback**: DB counter used if no registry path configured
- **File locked**: Approval fails with error if Excel is open
- **Saved, then hung** (2026-12-22): Excel can save the row and then hang on closing until the PowerShell script times out (30 s). `assignRegistryNumber` then re-reads the year sheet (`registryHasReference`): when the row with its reference is there, the number is kept and the approval goes on; only a row that is really missing fails the approval. Before, the approval failed, the row stayed in the register with no quotation, and the retry took the next serial
- **Write method**: Uses Excel COM via PowerShell to preserve tables/formulas/formatting. Falls back to `xlsx-js-style` if Excel is not installed. Reads still use `xlsx-js-style`. Everything is async (Excel COM takes seconds and the file is on a share; a sync call froze the app), reads parse only the current year's sheet, and the CANCELLED mark takes the same named lock as approvals (`vc_quotation_registry`)
- **IPC**: `quotationRegistry:getPath`, `quotationRegistry:setPath`, `quotationRegistry:browse`
- **Service**: `src/main/services/QuotationRegistryService.ts`

### Quotation Outcome (accepted / lost, user 2026-12-24)

Apart from `status` and the workflow step. SQL and rules in `src/main/mysql/quotationOutcome.ts`.

- **Accepted** is never stored on the quotation: it is counted from its policies, per `revision_group_id` and distinct vessel. A policy counts through `vessel_dynamic_policies.accepted_quotation_id` (scanned or typed policy) or `policy_documents.quotation_id` (conversion). Deleting the policy or removing the link undoes it. All vessels = accepted; some = still waiting ("2 of 5 accepted")
- **Lost** = `quotations.lost_at` / `lost_by` / `lost_notes`: "Mark as lost" (list row, editor Actions) with a note only, no reasons list (user). Not copied to revisions and copies: a new revision is open again. Partly accepted + lost = accepted, "the rest lost"
- **Waiting** = approved / exported / sent without either. Older quotations were not matched (user: no backfill)
- **Which quotation a policy accepts** (`quotationCandidates`, `AcceptQuotation.tsx` in the policy form and the scan window): same vessel (id, else IMO, else the exact name), same type code, quotation dated from 90 days before to 15 days after the policy's start, one per revision group, without the groups that already have a policy for that vessel. One = ticked, several = the user chooses, none = nothing shown; it never stops the save. Correcting an older policy does not tick by itself. Policies sent by the local API are not linked: edit the policy
- **Editor**: `QuotationOutcomeBar` (policies, lost note, Remove link, Change), hook `utils/useQuotationOutcome.ts`

### Quotation Workflow Enforcement

- **Revising a converted quotation** (user 2026-11-03): New Revision lists the quotation's policies; the unsigned ones move to the revision so its changes reach them, signed ones stay (see policies.md, "Follows the quotation until signed"). Approving such a revision makes it converted at once
- **One move at a time** (user 2026-11-03: a double click on Confirm reserved two registry numbers): `workflow:moveQuotation` and `workflow:assignQuotationNumber` run under the DB named lock `vc_qmove_<quotationId>` (60 s wait), so a second call waits and then finds the new step and is refused ("Cannot transition"). The step dialog Confirm, Approve & Export and Create Policy are disabled with a spinner while working (ref guards against a fast double click)
- **Initial step**: New quotations auto-assigned the `isInitial` workflow step
- **canEdit**: Step constraint enforced — `canEdit=false` disables editing with blue banner
- **Approve & Export**: Gated by `hasPermission('quotations:approve')`, not by workflow step's `canExport` (dead column removed from workflow settings)
- **Create Revision**: Visible for approved quotations, gated by `hasPermission('quotations:edit')` not `canEdit`
- **isDraft**: Checks `q.status === 'draft'` — not reference number prefix. Draft quotations with real references (revisions) get registry numbers correctly.
- **isApproved**: Checks `status` field only — no longer checks reference number format
- **Step deletion**: Blocked when quotations exist on the step
- **Single initial**: Setting a step as initial unsets all others
- **Transaction**: Workflow move (update + log insert) wrapped in transaction, validates transition exists
- **Workflow log**: History button in editor shows transition log dropdown
- **Approved = read-only**: Green banner + pointer-events overlay blocks all interaction. "Create a new revision from the Actions menu"
- **Status flow**: `draft` → `approved` (on approval) → `exported` (on export) → `converted` (on policy conversion) - set by the conversion once every vessel has a policy, back to `exported` if a policy is deleted
- **Status badges**: Colored badges in QuotationList (draft=gray, approved=green, exported=teal, converted=purple)
- **Locked quotations**: Blocked from opening entirely (not read-only, error toast)

- **Every quotation has a step** (2026-10-31): revisions and copies start at the initial (Draft) step (`initialWorkflowStepId`; before, they had none). One-time `migration_quotation_steps_v1`: a quotation with a policy -> converted + Converted step; no step -> Draft (draft) / Approved (approved, exported) / Converted (converted); a draft sitting at Approved -> Draft
### Quotation Export Enhancements

- **Revision display**: Centered "Rev.N" below title (not in title text)
- **Reference**: Includes `/RN` suffix for revisions
- **Export date**: Always today (not quotation creation date)
- **Filename**: `{subject} - {type} Quote {year} - {broker}` — 1 vessel=name, 2=Name1 & Name2, 2+ same fleet=fleet, 3+ same manager=manager, else first and others
- **Draft export**: Users without `quotations:approve` get toast "Exporting as draft"; users with permission get Approve & Export modal
- **Exported status only from Approved** (user 2026-12-25): `doExport` looks at the status, not the number. A revision keeps the real number (`...-R1`), so its draft export used to set `exported` and lock it. One locked that way (exported, still at the initial step) shows a banner with **Back to draft**
- **TBA**: When no assureds defined, shows "TBA" as Registered Owners
- **IACS first**: Dual-classed vessels show IACS classification first in all displays/exports
- **Previous premium in red**: UPCC discount table shows "(previously USD X)" in red in DOCX

### Pro-Rata Premium

Sub-annual quotation premium with auto-detection:
- **Detection**: Parses `periodText` for "X months" / "X year(s) Y months" patterns
- **Fields**: `is_pro_rata`, `annual_premium_amount`, `pro_rata_months` on quotations
- **UI**: Annual Premium input (p.a.) + Pro-Rata Premium (calculated) + editable months + enable/disable toggle
- **Calculation**: `annualPremium / 12 × months`
- **Export** (2026-12-15, user): the charged (pro-rata) premium in bold WITHOUT "per annum", then "Annual premium {currency} {amount}" below it, not bold, with "(previously X)" in red after the ANNUAL figure (the Previous input sits beside Annual Premium; it is never compared with the pro-rata amount). Same in the discount table path (the annual line replaces "per annum"). The old `isProRata` branch further down is only reached by war excess. Note: on a renewal the Previous is auto-filled from the vessel's active policy (`fillRenewalPreviousPremiums`)
- **Non-refundable %** (2026-12-15): with several instalments the "{percent}% of premium is non-refundable" text prints BELOW the instalment list (as the policy export does); "first instalment" non-refundable stays beside the 1st instalment
- **Not for cargo**: Cargo has its own rate-based premium

### Outstanding Premium & Full Loss Notices

Two checkbox-based notices in PremiumTab (non-cargo):
- **Outstanding Premium**: Configurable text + bold/underline toggles. Default: "All outstanding premium to be settled prior inception". Enabled by default on new quotations.
- **Full Premium Loss**: Configurable text (no formatting). Default: "Full annual premium payable in case of loss."
- **Non-refundable default**: New quotations default to `nonRefundableType = 'first_instalment'`
- **Default texts**: `outstandingPremiumDefaultText` and `fullPremiumLossDefaultText` configurable in Quotation Settings → Standard Texts → Premium section of `PISectionTexts`
- **Settings**: Defaults in Policy Settings → Premium Intro
- **Export**: Rendered after instalments in quotation (PDF/DOCX) and policy exports

### FD&D Quotations (code F)

FD&D (Freight, Demurrage & Defence) quotations are built on P&I:
- **Same tabs and features**: Limit of Liability (incl. LOL alternatives), Conditions, Trading, Deductibles, Exclusions, P&I alternatives, section order (P&I default order, own `section_order_defaults_F`). `isPiLike(code)` in `src/shared/quotationTypes.ts` is the switch (P or F); keep blue cards and other P&I-only policy items on `=== 'P'`
- **Type scope**: the P&I settings lists carry `type_scope` (`pi`, `fdd`, `pi,fdd`/`all`): `pi_clauses`, `pi_deductibles`, `pi_text_deductibles` (default `pi`), `pi_exclusions`, `pi_additional_clauses` (default `all`). Edited with the P&I / FD&D chips on each row (`TypeScopeToggle`, IPC `pi:setItemTypeScope`); the editor tabs show only items in scope (`inTypeScope`). Warranties/subjectivities use the same `fdd` token (a one-time migration added it wherever `pi` was, since FD&D used to see the P&I items)
- **FD&D has no Section B clauses**: the Conditions tab's Clauses list holds only conditions tagged FD&D in settings (none by default, never auto-selected, P&I presets hidden); the export prints the clause name instead of "Section B Cl.N". Additional Clauses work as in P&I. Cargo exclusions and warranties are offered (no cargo clause to select) unless every vessel is a livestock carrier (`allLivestockCarriers` in quotation-tabs/sharedUtils: type MLV or "livestock" in the type's name/description); then they are hidden and any ticked ones are removed with a message (P&I does this through its cargo clauses)
- **Text deductibles** are exported line by line (`mp`), so multi-line ones (FD&D 25% / min / max) keep their breaks
- **Deductible values**: a text deductible's wording can hold `{percent}`, `{minimum}`, `{maximum}` (or any `{name}`); each gets an input on the deductible card (`quotation-tabs/DeductibleValueInputs`), defaults in Quotation Settings (`pi_text_deductibles.default_values`), the quotation's own in `quotation_text_deductibles.field_values` (copied with the quotation). `{currency}` has no input: it is the quotation's premium currency. Both exports fill them in where the deductibles load (`fillTextDeductibles` in `shared/deductibleValues.ts`). The FD&D default (25% / USD 10,000 / USD 30,000) was converted to these fields; removing a deductible asks first
- **Wording**: title "FREIGHT DEMURRAGE & DEFENCE QUOTATION FOR", standard texts `conditionsIntroFDD`, `limitOfLiabilityDefaultTextFDD` (applied over the P&I key by `textsForType`), `importantNoticeFDD`
- **One type**: a startup migration merges duplicate code-F types into one named "FD&D" (moves quotations, vessel policies, characteristics, commissions, document tags)
- **Policy**: the policy export treats F like P&I (alternatives, limit options, Limit of Liability, Conditions with the clause name instead of Section B, Deductibles), with the FD&D texts (`textsForType`, `importantNoticeFDD`), its own opening clause default and certificate title ("Freight, Demurrage and Defence Certificate"). Policy Settings has an FD&D category (`policy_text_F_openingClause` / `_closingText` / `_premiumIntro`) and FD&D in Header Titles, Cancel & Replace and Section Order. Blue cards and QR stay P&I only
- **Trading countries**: the excluded / DDQ type chips include FD&D (`F`); a one-time migration (`migration_fdd_trading_v1`) added F wherever P was
- **Migration order**: `migrateFddQuotations` runs after the warranty / subjectivity `type_scope` columns are created, widens them, and inserts its items only when missing

### Cargo Quotation Specifics

- **Rate-based premium**: Rate % input → calculated premium amount (no "p.a." suffix, no previous premium display)
- **TBA vessel**: "Any other vessel(s) to be agreed" checkbox (cargo-only, updates local state via `setQ`)
- **Cargo clause**: Cargo warranties and exclusions only visible when cargo quotation type OR cargo clause selected in P&I conditions

### Abandoned Draft Quotation Cleanup

- **QuotationEditor**: Tracks edits via `hasEdited` ref, set `true` on any `updateField` call
- **Back navigation**: If draft + no edits + created <60s ago + no vessels → auto-deleted
- **Applies to**: Renewal quotations from PolicyRenewals, new quotations — prevents orphaned empty drafts

### Quotation Recycle Bin

Soft-delete system for quotations with restore capability:

- **Schema**: `deleted_at DATETIME` + `deleted_by VARCHAR(36)` columns on `quotations` table
- **Soft delete**: `deleteQuotation` sets `deleted_at` timestamp instead of hard DELETE. Delete messages say "moved to recycle bin".
- **Restore**: `restoreQuotation` clears `deleted_at` and `deleted_by`
- **Permanent delete**: `permanentlyDeleteQuotation` requires `quotations:bulkDelete` permission
- **Filtered queries**: `getQuotations` filters `WHERE deleted_at IS NULL` — soft-deleted items hidden from normal views
- **Recycle Bin tab**: Right-aligned tab in QuotationList with trash icon. Shows soft-deleted quotations with Restore + Permanently Delete actions.
- **Error display**: Delete shows actual error from `safeHandle` instead of silent success
- **IPC**: `db:getDeletedQuotations`, `db:restoreQuotation`, `db:permanentlyDeleteQuotation`

### Subjectivity Days

Configurable subjectivity compliance period per quotation and policy:

- **Fields**: `subjectivity_days INT DEFAULT 0` on `quotations`, `subjectivity_days INT DEFAULT 7` on `policy_documents`
- **UI**: Number input in SubjectivitiesTab
- **Export**: Uses `{subjectivity_days}` placeholder in standard text intro. Handles both placeholder and old hardcoded text.
- **Rendering**: 0 = "prior inception", N = "within N days"
- **Assured documents** (fixed 2026-12-24): a master subjectivity links to them as `entity:coi` / `aoa` / `kyc` / `passport`, matched to the entity document types by name (`entityTypesOf`, `subjectivityDefaults.ts`) for the automatic fill and the vessel scope. No assured recorded = missing
- **Select All**: Button in master subjectivity list picker for bulk selection — skips subjectivities that are "optional". A subjectivity is optional when it has ≥1 linked doc types AND all of those doc types have `required = false` in Document Types settings. Subjectivities with no linked doc types are always included.
- **Sort order**: Items sorted by master list order from settings (`resortByMasterOrder`)

### Quotation Assured per Vessel

- **Multi-vessel**: Same entity can appear as assured on multiple vessels in a quotation
- **Dedup scope**: Only skips duplicates within the same vessel label (not across all vessels)
- **Renewal assureds** (`rebuildAssureds` in main/mysql/renewal.ts): rebuilt per vessel from the registry with `entityId:role` keys per vessel — NOT a global entity set, which would add a shared owner to the first vessel only.

### Conditions Sub-Tabs

- **P&I Conditions**: Split into "Clauses" and "Additional Clauses" sub-tabs with count badges
- **Hull Conditions**: Split into "Conditions", "Additional Conditions", and "Custom" sub-tabs with count badges

### Deductible MoneyInput

- **MoneyInput**: Shared component in `shared.tsx` — shows thousand separators when not focused, raw number while editing
- **Applied to**: All deductible amount fields (primary, secondary, previous, per-vessel)
- **Layout**: Previous amounts on dedicated second row below main amounts
