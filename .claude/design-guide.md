# Vessel Compliance — UI Design Standard

> **Purpose**: Reference for all new and existing components. Every UI element should follow these patterns exactly. Deviations require explicit justification.

---

## 0. Shared Primitives (use these first)

React components in `src/renderer/src/components/ui/` (import from `./ui`) and matching classes in `main.css`. New and touched UI should use them instead of hand-rolled inline styles.

| Need | Use |
|---|---|
| Page wrapper | `<div className="page">` (max-width 1400, centered; `page wide` = 1760 for list pages; `.main-content` already pads) |
| Page title row | `<PageHeader icon={<Icon size={26} />} title="..." subtitle="..." actions={...} />` |
| List / Settings switch in a header | `<SegmentedControl items value onChange />` (`.segmented`) |
| View tabs inside a page | `<Tabs items value onChange trailing? />` or `.tabs` + `.tab.active` + `.tab-count` |
| Status pill | `<Badge tone="success\|danger\|warning\|info\|accent\|violet\|neutral" dot?>` or `color="#hex/var"` for user-chosen colors |
| Sanctions status | `<SanctionsBadge status checking checkedAt onReview onRecheck />` |
| Filter toggle pill | `<button className="chip active">` + `.chip-count` |
| Empty list / no results | `<EmptyState icon title text action />` |
| Loading | `<Spinner size label? />` |
| Modal | `<Modal title icon onClose footer width guard>` (X, Escape and its buttons close it, never a click outside; `guard` for forms). Every dialog uses it, never a hand-built overlay |
| Dialog with fields | The same `<Modal guard>`: Escape and X ask before typed text is lost (leave `guard` out for a dialog that asks itself). Search and filter fields do not count; the footer's Cancel closes at once |
| Undo | `const { showUndo } = useToast()`; `showUndo('Policy cancelled', async () => {...})`: 10 seconds in the message. For what can really be put back; hard deletes, approvals and signing still ask first |
| Copy a number | `<CopyButton text what label? />` |
| Change one value in place | `<InlineEdit kind="text\|amount\|date" label value onSave>shown text</InlineEdit>`: Enter or the tick saves, Escape or the cross leaves it, leaving the field does nothing |
| Previous / next record | The list calls `startTrail(items, opened, { back, partial })` (`utils/recordTrail`) when a row is opened, the record's header holds `<RecordNav type id section? />` |
| Quick look | `<QuickLookButton type id vesselId? />` in a row's last cell; the panel is `components/QuickLook.tsx`, mounted once in App |
| Form | `.form-section` (+ `.form-section-title`) > `.form-grid` (auto columns, or `.cols-2`/`.cols-3`) > `<Field label hint error required span>` wrapping the control; buttons in `.form-actions` (or the Modal footer) |
| Buttons | `.btn-primary` / `.btn-secondary` / `.btn-danger` / `.btn-ghost` + size `.btn-sm`, icon-only `.btn-icon` (all inline-flex with 8px gap) |
| List table | `<TableWrap>` > `table.data-table`, `data-drop="1"`, `"2"`... on the `<th>` of the columns that can go first in a small window (never the name, amount, status or buttons), `data-label` when the header text is not the column name. No `minWidth` or px width on the table, no `maxHeight` or scrolling div around it; with `tableLayout: 'fixed'` give every column a px width |
| Small table inside a card | `.table-wrap` > `table.data-table` (sticky header, `.num` right-aligned, `.muted`, `tr.clickable`, `tr.selected`). Every list table uses it; inline styles only for column widths/alignment |
| Type-to-search pick-list | `<Combobox options getKey getLabel getDetail? onSelect value? onInputChange? />` (`.combo-list`, floats above dialogs, opens upward near the window bottom). Keys: Down/Up/Page, Enter picks, Escape closes only the list. Free-text fields: `autoHighlight={false}` (Enter keeps the typed text); `minChars` / `hideWhenEmpty` for "type first" fields; `clearOnSelect` for add-boxes; `footer` for "+ add new"; `onKeyDown` gets the keys the list did not use; `dir="auto"` for Arabic. Never a hand-built input + absolute list or a `<datalist>`; a native `<select>` is fine for short fixed lists |
| Reorderable list | `const sort = useDragSort(items.length, (from, to) => ...)`; row `{...sort.rowProps(i)}` (merge its `className`), `<DragHandle {...sort.handleProps(i, 'Move ...')} />` at the row start. Drag by the handle (drop line shows where), or Up/Down on the focused handle. `moveInArray` for the new order; filtered settings lists use `dragAmongVisible` (settings/SettingsItemUsage). Items side by side (chips): `useDragSort(n, move, { horizontal: true })`. No up/down arrow buttons (user 2026-11-03: drag everywhere). Never set `dataTransfer.effectAllowed` / `dropEffect` (the drop never arrives on Windows) |
| Amount field | `<MoneyInput value onChange onBlur? showZero? readOnly? />` (number state) or `<StrMoneyInput>` (string state), from `components/ui`. Shows `1,250,000` when not focused, the plain number while editing; accepts pasted `USD 1,250,000.00` and `250k` / `2.5m`. Never `type="number"` for money (no thousands separators). Percentages, days and counts stay plain number fields |
| Date field | `<DateInput value={iso} onChange={(e) => set(e.target.value)} />`: shows dd/mm/yyyy on every PC, value and `onBlur` value are yyyy-mm-dd. Typed with or without slashes, or picked in the calendar. Never `<input type="date">` (lint rule) |
| From / to date filter | `<DateRange from to onChange={(f, t) => ...} label? presets? inputStyle? />`: two date fields (the end cannot be before the start), a Quick pick (last 30 days, this / last month, this / last year) and a clear X. For filter bars; a period on a record (inception / expiry) keeps its own two `<Field>`s |
| Drop or choose files | `<FileDrop onFiles accept? multiple? variant="large" \| "bar" \| "chip" title? hint? busy? />`: click or Enter / Space browses, drop works with no flicker over the text inside, other file types are turned away with a note. `window.api.getFilePath(file)` gives the disk path. Large = empty import page, bar = strip above a list, chip = small attach button. Rows that take a dropped file onto themselves (vessel / entity document rows) are a different pattern and keep their own handlers |
| Tick several options | Dropdown: `<MultiSelect options getKey getLabel getDetail? selected onChange placeholder allNone? onToggle? summary? footer? />` (button shows the ticked labels + count, list floats above everything, opens upward near the window bottom). Inline: `<CheckList ...same />` (fleet "Add vessels"). Keys: Down opens, type to filter, Down/Up move, Enter (Space when the search is empty) ticks, Ctrl+A ticks every match, Escape closes and returns to the button. `onToggle` replaces the plain tick (vessel Class asks replace / add). Never a hand-built checkbox dropdown |
| Number fields | Up / Down and the mouse wheel never change an `<input type="number">` (capture-phase guard in main.tsx) |
| Lint guard | `eslint.config.mjs` fails `<datalist>`, `<input type="file">`, `draggable` (not `={false}`) and `window.confirm/alert/prompt` in renderer `.tsx` outside `components/ui`; a real exception gets `// eslint-disable-next-line no-restricted-syntax` with the reason above it |

**Discoverability**: a new page, sub-tab or notable action gets an entry in `src/renderer/src/features.ts` (it then shows in Ctrl+K and on the Features page). Keep the one or two main actions of a screen as visible buttons; only secondary ones go in an Actions menu. Bulk-select toggles read "Bulk select" / "Done" with a tooltip saying what the selection is for. Empty lists use `EmptyState` with the next step as its action.

**Accent tokens** (theme-aware - never hardcode `#00aac8` / `rgba(0,170,200,x)`): `var(--accent-primary)` for accent text/icons, `rgba(var(--accent-primary-rgb), x)` for a custom tint, or `--accent-tint` (0.1) / `--accent-tint-strong` (0.18) / `--accent-border` (0.35) / `--row-hover` / `--row-selected`. Semantic text colors: `--success`, `--danger`, `--warning`, `--info`, `--violet` (all have readable light-theme values). Sticky table headers: `var(--bg-sticky-header)`.

Fixed hex is still right for **identity colors** that must not follow the theme: alternative colors (`ALT_COLORS`), sanctions source colors, user-chosen group/workflow/renewal-status colors.

**Greyed-out buttons**: `disabled={x}` always comes with `title={x ? 'why, and what to do' : undefined}` (busy states and paging excepted). See "No dead ends" in `.claude/docs/app.md`.

---

## 1. CSS Variables (Theme Tokens)

Always use CSS variables — never hardcode colors for themeable surfaces.

Redesign (2026-10): two themes, dark (`:root`) and light (`.light`); the retired Frost (`.premium`) and Aurora (`.aurora`) map to them. Solid surfaces, no glass blur or background gradients. Font IBM Plex Sans (`--font-family`), IBM Plex Mono (`--font-mono`) for references / IMO / codes; both bundled via @fontsource (latin + latin-ext). The accent is chosen per user (`users.accent_color`): `utils/accent.ts` `applyAccent` sets `--accent-primary`, `--accent-primary-rgb`, `--accent-secondary` and `--accent-contrast` on `<body>`, lightened in dark mode. Text on an accent fill uses `var(--accent-contrast)`, not `white`. Status colors never follow the accent.

| Variable | Dark | Light | Usage |
|---|---|---|---|
| `--bg-dark` | `#0f141b` | `#f4f6f8` | Page background |
| `--bg-primary` | `#18202b` | `#ffffff` | Solid surface: dropdowns, popovers, modals |
| `--bg-card` | `#161d27` | `#ffffff` | Card/section surface |
| `--bg-card-hover` | `#1b2430` | `#fbfcfd` | Hover state |
| `--bg-sidebar` | `#121922` | `#ffffff` | Sidebar background |
| `--accent-primary` | user accent, lightened | user accent (default `#1f4e9c`) | CTA, active nav/tab, focus ring, links |
| `--accent-secondary` | lighter variant | darker variant | Hover of an accent fill |
| `--accent-contrast` | auto | `#ffffff` | Text/icons on an accent fill |
| `--text-primary` | `#e6ebf1` | `#0f1e2e` | Body text, labels |
| `--text-secondary` | `#9aa8b8` | `#5f6f82` | Hints, metadata |
| `--input-bg` | `#111821` | `#ffffff` | Input backgrounds |
| `--input-border` | `rgba(255,255,255,0.14)` | `#cbd4dd` | Input default border |
| `--table-header-bg` | `rgba(255,255,255,0.03)` | `#f8fafb` | Table header fill |
| `--table-border` | `rgba(255,255,255,0.08)` | `#e3e8ee` | Table row dividers |
| `--btn-bg` / `--btn-bg-hover` / `--btn-border` | `#263345` / `#2f3f55` / `rgba(255,255,255,0.22)` | `#f1f4f8` / `#e6ebf2` / `#b4c0cc` | `.btn-secondary`: it must look like a button beside a coloured one |
| `--glass-border` | `1px solid rgba(255,255,255,0.08)` | `1px solid #e3e8ee` | Card/modal borders (full shorthand) |
| `--danger` | `#f97066` | `#b42318` | Destructive actions, expired |
| `--success` | `#4cc38a` | `#17663f` | Positive, valid |
| `--warning` | `#f2b44c` | `#a15c07` | Caution, due soon |

There are no hardcoded surface colours any more: modals use `--bg-primary`, sticky table headers `--bg-sticky-header`. Do not write `isLight ? ... : ...` for a surface, border or text colour; some older components still do, replace it when you touch them.

`--border-color`, `--bg-secondary`, `--glass-bg`, `--accent` and `--bg-input` are aliases kept for old components: do not use them in new code.

---

## 2. Buttons

Classes only, no inline background, border or colour. All are inline-flex with an 8px gap: icon first, then the label.

| Class | Use |
|---|---|
| `.btn-primary` | The one main action of a page or dialog (Save, Export, Add) |
| `.btn-secondary` | Other actions, Cancel, navigation |
| `.btn-danger` | Delete, remove, cancel a policy. Ask first (`confirmDialog`, `confirmDelete`) or offer Undo (`showUndo`) when it can be put back |
| `.btn-ghost` | Actions inside a row or a card |
| `.btn-sm` | Small: table rows, card headers |
| `.btn-icon` | Icon only: always with a `title` |

- One primary button per dialog or page section.
- Buttons of one row look the same: icon-only ghost buttons with a `title`, no labels in table rows.
- Text on an accent fill is `var(--accent-contrast)`, never `white`.
- While working: `disabled` + `<Spinner size={16} />` before the label.
- `type="button"` for every button inside a `<form>` that does not submit it.

---

## 3. Inputs

`main.css` styles every `input`, `select` and `textarea` (background, border, 10px padding, radius 8, accent focus ring). Only add inline styles for a width or the monospace font.

- Label, hint and error come from `<Field>`; the grid from `.form-grid`.
- Border: `var(--input-border)`. Never `var(--glass-border)` (a full shorthand, for cards).
- Money, dates, date ranges, pick-lists, tick lists and files each have their component: section 0.
- A native `<select>` is fine for a short fixed list.

---

## 4. Cards and Figures

- **Section of a page**: `.glass-card` with `padding: '24px'` (the name is old: it is a solid card with a thin border).
- **Figures above a list**: `.stat-strip` > `.stat` > `<strong>` + `<span>`, one line. No row of big count cards.
- **Highlighted result** (calculators): `background: 'var(--accent-tint)'`, `border: '1px solid var(--accent-border)'`, radius 10. Status figures use the status colour, mixed: `color-mix(in srgb, var(--success) 12%, transparent)`.

---

## 5. Dialogs

`<Modal>` draws the overlay, header, close button, body and footer: never build them by hand.

```tsx
<Modal
  title="Add address"
  icon={<MapPin size={18} />}
  onClose={onClose}
  width={560}
  guard
  footer={
    <>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={() => void save()}>Save</button>
    </>
  }
>
  ...
</Modal>
```

- A click outside never closes a dialog. Its X, Escape and buttons do.
- `guard` asks before typed text is lost. A long form keeps its work instead (`utils/keptWork.ts`) and sets `guard={false}`.
- Questions: `confirmDialog`, `alertDialog`, `promptDialog`, `choiceDialog` (`DialogHost.tsx`). Never the browser's own.

---

## 6. Tables

`<TableWrap>` > `table.data-table` for a list page, `.table-wrap` > `table.data-table` for a small table inside a card. No inline `th` / `td` styles except width and alignment.

- Numbers and amounts: `.num` (right-aligned). Secondary text: `.muted`.
- References, IMO, policy numbers: `fontFamily: 'var(--font-mono)'`.
- A row that opens something: `tr.clickable`; the open one `tr.selected`.
- Status, renewal and group colours chosen by users: `<Badge color="#hex">`.

---

## 7. Page Structure

```tsx
<div className="page fade-in">
  <PageHeader icon={<Ship size={26} />} title="Vessels" subtitle="..." actions={...} />
  {/* tabs, then the filters, then the content */}
</div>
```

`page wide` for list pages. Layout changes for narrow windows use `@container main (max-width: ...)`, not `@media` (see "Window sizes" in `.claude/docs/app.md`).

List with a panel beside it: see "Table + Slide-in Panel" in `.claude/docs/app.md`.

---

## 8. Typography

| Use | Size | Weight | Color |
|---|---|---|---|
| Page title | set by `PageHeader` | 700 | `--text-primary` |
| Section title | `1.05rem-1.1rem` | 700 | `--text-primary` |
| Form section title | `0.95rem` | 600 | `--text-primary` |
| Body, table cells | `0.88-0.9rem` | 400 | `--text-primary` |
| Label, hint, metadata | `0.85rem` | 500 | `--text-secondary` |
| Caption | `0.75-0.8rem` | 400-500 | `--text-secondary` |

Never smaller than `0.7rem`.

---

## 9. Spacing

| Value | Usage |
|---|---|
| `4px` | Inside a small control |
| `8px` | Icon and label, buttons beside each other |
| `12px` | Row padding, gap between fields |
| `16px` | Gap between cards |
| `24px` | Padding of a card, between page sections |

---

## 10. Status

- `<Badge tone>` for a status, `<SanctionsBadge>` for sanctions. Never a hand-made pill or coloured text alone.
- Tones: success = valid / cleared, warning = due soon / to review, danger = expired / match, neutral = nothing yet.
- Lucide icons take a colour from `style={{ color: 'var(--danger)' }}`, not from the `color` prop, and `'var(--x)' + '22'` does not work: use `color-mix`.

---

## 11. Empty and Loading

- Empty: `<EmptyState icon title text action />`, with the next step as its action. "Nothing yet" and "Nothing matches the filters" are two different messages.
- Loading: `<Spinner label="..." />`. Something that takes more than a few seconds says what it is doing.
- An error is not an empty list: say that it could not be read.

---

## 12. Words on the Screen

- Short and plain. Say what happens, not how the app does it.
- A block explains itself and offers the way out (No dead ends, `.claude/docs/app.md`).
- Dates dd/mm/yyyy, amounts with thousands separators and their currency.
- Vessel names in capitals.
