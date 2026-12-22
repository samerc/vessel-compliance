# Roadmap: making the app one cohesive application

Agreed 2026-10-29 as a list to DISCUSS point by point (starting with 1). Nothing here is
approved to build until the user says so for that point. Mock-up of point 1 (case page +
renewals board): https://claude.ai/artifact/TsPAEXa2Q6fMm8QbKUQeNc

Today the app is a set of strong modules (quotations, policies, compliance, vessels, surveys,
calculators, wiki) that hand work to each other by hand. The aim: organise it around the life
of a risk, so every screen is a view of the same story.

## Status per point (user, 2026-10-30)
- 1 risk case: ON HOLD, the user is thinking about the 4 open questions (what is a case, renewals opening
  themselves, board columns, assignment).
- 2 premium status: LATER, works once quotations are converted to policies (today policies are still filled in
  by hand).
- 3 claims: WAITING for management feedback.
- 4 tracked tasks: NOT NEEDED now (more work for the team), kept as a note.
- 5 compliance at every step: BUILT 2026-10-30 (undeployed), see compliance.md Party Screening.
- 6 document store: PLANNED 2026-10-31 (steps 1 + revised 2, vessel/entity document renaming), see point 6.
- 7 wording library: to DISCUSS. Found 2026-10-30: quotation items point to the settings rows by id with ON
  DELETE CASCADE, and Delete in settings has no confirmation, so deleting a wording removes it from every
  quotation using it; editing a wording changes every quotation that uses it.
- 8 shared UI building blocks: BUILT (undeployed). Pick-list + drag-to-sort 2026-11-03 (user: drag everywhere, remove the arrows, pick-lists must work with the keyboard); money input, date range, file drop + lint rule, multi-select / check list 2026-11-04. Point 8 complete.
- 9 server: ON HOLD (user 2026-10-31; everyone works on the Windows server via RDP, see point 9). Revisit for a broker portal / phone view.
- 10 safety net: ON HOLD (user 2026-10-31), do later; detailed 2026-10-30, the user picks the 10-15 cases.

## 1. The risk case as the backbone (discussing first)
- One CASE per vessel + cover + year: quotation -> approval -> policy -> endorsements ->
  (payments, claims) -> renewal are stages of it, not separate objects.
- A case page: header with stage bar, timeline of everything that happened (quotation,
  approval, conversion, exports, signing, endorsements, claims, screenings), the risk facts,
  open items, documents (the policy folder), and the same vessel's other cases.
- Renewals open themselves (60-90 days before expiry) pre-filled from the current policy,
  premium history and claims. The Renewals page becomes a pipeline board (opening soon ->
  drafting -> quoted -> approved -> issued) instead of a list of dates.
- DECIDED 2026-10-29 (user): the case is CONTEXT, not a door. Clicking a quotation still opens the
  editor, a policy still opens Policy Detail. Both get a thin CASE BAR on top (vessel + cover +
  year, clickable stages quotation -> approved -> policy -> signed -> in force -> renewal, last
  year's premium / claims, open items) and a History side panel (timeline, open items,
  documents). NO full case page (user: "the bar is better than a whole page"): the Renewals
  board, the vessel's cases by year and Ctrl+K open the screen for the case's stage (draft
  quotation while quoting, policy once issued; a not-yet-started renewal opens last year's policy
  with History open and "Start renewal"). History panel = the only whole-story view.
- One source of truth for the customer / insured on the case (fixes the open
  project_policy_customer_source issue: policy detail uses the legacy vessel customer).

## 2. Premium status (adjusted: ACCOUNTING STAYS IN QUICKBOOKS)
User: QuickBooks handles accounting, not this app. What could still fit: show instalment due
dates and payment status on the case (read from QB or marked by hand), warn when premium is
overdue (premium payment is a condition precedent of cover), and make the QB hand-off a
smoother export/sync. To discuss.

## 3. Claims register
Claims per policy (event, reserve, payments, deductible), loss ratio per vessel / fleet /
broker / cover shown when pricing renewals, NCB eligibility from claims history.

## 4. Promises become tracked tasks
Subjectivities (documents within N days), survey warranties (within 30 days), surveyor
recommendations and document expiries become tasks with due date and owner, closed by uploading
the document or recording the survey. One "My work" inbox across modules.

## 5. Compliance at every step
Screening runs automatically at quotation creation, conversion, endorsements that change
owners / managers, and receipts. One compliance badge (result, date, trigger) on every vessel,
entity and case. Conversion blocked on an unresolved hit, with a recorded override.
PLAN (2026-10-30, proposed, waiting for the user's answers):
TODAY: screening runs only weekly (all vessels + entities) and by hand (Sanctions Search, Check Report,
badge Recheck). The quotation export only READS the stored status (warnings: match / potential match /
not screened / assured typed without an entity). Conversion, endorsements and receipts check nothing;
a typed assured or receipt payer name is never screened.
A. One screening step + log: a shared screenParties(parties, trigger, context) using the existing
   search process and threshold; every run stored in a new screening log (subject, trigger, quotation /
   policy / endorsement / receipt id, result, hits, who, when). Same rules as the weekly run: cleared
   hits remembered, never auto-clears MATCH / pending. "Fresh" = screened after the last list update
   and within N days; fresh parties are not screened again.
B. Badge: vessel, entity, quotation header, Policy Detail: Clear (date, trigger) / To review / Match /
   Not screened. A quotation's or policy's badge = the worst of its parties; a click lists them.
C. Triggers: quotation (vessel / assured / customer added: screen in the background, warn); approval
   (warn, or block - user to choose); CONVERSION (new Compliance check in the converter: fresh screening
   of every party, Create Policy blocked on an unresolved hit unless overridden with a reason by a
   permitted user; the screening report PDF saved in the policy folder); endorsements adding or changing
   owners / managers / assureds / vessel (same gate as conversion); receipts (payer screened on save,
   warn and record).
D. Overrides: permission-based, reason required, shown on the policy and in the activity log.
Order: A+B, then quotation + conversion, then endorsements + receipts.
DECIDED (user 2026-10-30): warn on quotation / approval / receipt, BLOCK at conversion and on endorsements
changing parties; override by admin and a compliance role; screen ALL parties (vessel, owners, managers,
operators, customer / broker, payer); fresh = 30 days (and after the last list update); save the screening
report PDF in the policy folder at conversion; typed assureds are screened by the typed name, no linking
needed. APPROVED TO BUILD.

## 6. One managed document store
Files stored in one managed place (or the DB) with versions, linked to case / vessel / entity /
claim. Exports land there automatically; Windows folders become a browsable mirror. Ends the
remap / missing-path problems.
PROPOSED PLAN (2026-10-30, not approved): users keep working in their Windows folders; the app takes
over the files gradually, 4 phases, each reversible and piloted with one user first:
1. Track, don't move: one register of every file the app knows (vessel docs, exports, attachments)
   with path, size, fingerprint; a check warns when a file goes missing / changes and re-finds moved
   files. Invisible to users.
2. Safe copy of exports: exports still go to the policy folder, the app also keeps its own copy (as
   signed policies already do in policy_export_files).
3. Copy uploads in, optional per area: on upload a copy goes to the app's store (a server folder only
   the app writes to); the original stays.
4. Store becomes the main copy only when everyone is comfortable; Windows folders become a mirror the
   app keeps up to date.
Storage: a server FOLDER, not the database (DB, backups and dumps would balloon).
Needed from the user: size of today's document folders, how the server is backed up, how many VPN users.
DECISIONS (user, 2026-10-31):
- Step 1 (track, don't move): OK.
- Step 2 revised: NO second copy of exports. The policy folder (built 2026-10-23) is the one home of a
  policy's exports; unsigned exports can be recreated from the frozen snapshot and signed ones are stored
  byte for byte, so tracking + "restore" replaces a copy. Steps 3-4 dropped for now.
- Quotation exports keep the Save dialog, but it must REMEMBER the last folder (today only in memory,
  lost on restart, shared by every export kind).
- Policies without a folder: nothing to do now (all exported policies are test data, to be deleted).
- MAIN CONCERN = vessel / entity documents (COR, class, ...). Rename on upload, IN PLACE (no move):
  vessel `BARON - COR - 2026-10-31.pdf`, entity `Safe Sea Services - Incorporation - 2026-10-31.pdf`
  (company suffixes Ltd / Co / SA / SAL / SARL / LLC / ... removed); date = UPLOAD date; type = a new
  optional SHORT CODE per document type, edited in Settings next to the doc types (falls back to the
  name); existing name -> " (2)", never overwrite; other records linking the same file are updated.
  NEW uploads only (no bulk rename of existing files). History then keeps real earlier files.
- BUILT 2026-10-31 (undeployed): A = renaming on upload + file codes + Save dialog folder; B = filing several files on a vessel's Documents tab (vessels.md). C = drop anywhere / Vessels page button / Ctrl+K, vessel guessed too (IMO / name): BUILT 2026-10-31. To test after deploy: a real Outlook drag. Entities: rename in place only (their files are spread across vessel folders, user).
- Idea (agreed, A then B then C): drag files IN from Outlook / Downloads; the app matches vessel + type, moves,
  renames and links; unmatched ones are flagged for the user to complete.

## 7. One wording library, quotation to policy
Clause / warranty / standard-text library with versions; quotations and policies point to a
version and record any wording changed for that risk. "What changed since the quotation" before
issuing. Wording updates as "new version from 1 Jan" with the live policies affected.
TODAY (checked 2026-10-30): quotation items point to settings rows by id (e.g. quotation_warranties.
pi_warranty_id, quotation_clauses.pi_clause_id) with ON DELETE CASCADE. Editing a wording in settings
changes every quotation using it, approved ones included; policies freeze only on first export; no
"where used". URGENT side finding: Delete on a settings warranty (QuotationSettings piDeleteWarranty)
has NO confirmation and the cascade removes it from every quotation. Proposed quick fix (asked, not yet
answered): confirm, and when in use show "used by N quotations" and offer RETIRE (hidden from new
quotations, kept in old ones).
PROPOSAL: editing makes a new version; a quotation keeps its version; drafts show "newer wording
available" with a diff and one-click update; conversion carries exact versions; "what changed since the
quotation" before issuing; where-used per wording incl. live policies.
Open questions: drafts follow changes automatically or ask? Who may edit wordings?
BUILT 2026-10-31 (undeployed), the core of this point, see quotations.md "Settings Items in Use": items in use are hidden, never deleted; a wording change to an item in sent quotations makes a new version (sent keep the old one, DRAFTS FOLLOW - user), no "correct everywhere" option (user). Not built: "what changed since the quotation" before issuing, wording versions dated "from 1 Jan", who may edit wordings.

## 8. Shared UI building blocks
One combobox, sortable list, document picker, money input, date range used everywhere (the
flag-field and arrows-vs-drag fixes of 2026-10-29 came from tabs building their own), with a
lint rule against hand-built copies.
Mostly code: users see the same keyboard behaviour everywhere, drag-to-sort instead of arrows,
fewer "works on my screen" bugs.
DONE 2026-11-03: `ui/Combobox` on every hand-built search dropdown and datalist (quotation tabs, Copy
from Quotation, vessel page, receipts, sea transit, assured report, roles, defects, flag directory,
policy wizard, endorsement parties, wiki category/tags, Add from settings); `ui/useDragSort` on every
reorderable list (all quotation tabs, Quotation Settings ~25 lists, Settings hub lists, Policy
Settings, document templates, endorsement sections, statement titles/columns), arrows removed.
DONE 2026-11-04: `ui/MoneyInput` (moved from quotation-tabs/shared, which re-exports it; 250k / 2.5m,
pasted amounts) also on the hull condition amounts, cargo clause amount, alternative per-vessel premium,
policy wizard instalments, policy cancellation NCB/UPCC amount, and replaces SumInsuredTab's copy;
`ui/DateRange` on Activity Log, Condition Surveys list and Receipts (quick picks + clear);
`ui/FileDrop` on Loss Record, Statement of Account, document filing (vessel tab + drop dialog), survey
attachments (could only drag before, now also browse) and defect attachments; lint rule in
eslint.config.mjs (datalist, file input, draggable, native dialogs outside components/ui).
Also 2026-11-04: `ui/MultiSelect` + `ui/CheckList` replace both MultiSelectDropdown copies (Vessels
more filters, Fleet Analytics), the vessel Class dropdown and the fleet "Add vessels" list (keyboard,
All / None, search); number fields ignore Up / Down and the wheel everywhere (user: arrows changed
amounts). Not converted on purpose: row drop targets on vessel / entity document rows.

## 9. A small server between the app and the database
Holds the DB login, enforces permissions server-side, runs migrations once. Opens the door to
a broker portal (policies, documents, subjectivity uploads), email in/out linked to cases, a
phone view.
TODAY: every PC connects straight to MySQL with the DB password stored on the PC; permissions are
checked inside the app, so anyone with the password can bypass them.
With a server: users never hold a DB password, permissions checked server-side, migrations once.
Base for point 6 over VPN, broker portal, email linked to quotations/policies, phone view.
Cost: the biggest technical change (~820 adapter methods go through the server), movable area by area.
Needed from the user: what the server runs (Windows? always on?), do remote users reach it only via VPN.
ANSWERS (user, 2026-10-31): one Windows Server 2019 machine, always on, backed up, holds all company
files, the registers, Excel and Word. ~10 users all work ON that machine (in the office or VPN + RDP);
only the CEO runs the app on a laptop. The user has no admin rights and Claude gets no access:
anything needing admin goes through IT.
ASSESSMENT: with everyone on the server, most gains disappear: no speed gain (the DB is local),
background jobs already run once (DB named locks: vc_daily_alerts, weekly check, migrations), files
are already local. What is left: security (the DB password sits in db-config.json on that machine)
and the base for a broker portal / phone view / the CEO laptop. Cost: a Windows service (admin, IT
once) + a firewall port for the CEO, plus the biggest code change on the roadmap.
DECISION (user 2026-10-31): ON HOLD. Recommendation was: park point 9; revisit when a broker portal or phone view
becomes a goal. Meanwhile a no-admin hardening check: where db-config.json lives and which MariaDB
account the app uses (a limited app account instead of root).

## 10. Quality safety net
Golden copies of every export type compared on each change (with Word renders of differences),
and a recorded end-to-end test run before each deploy.
DETAIL (given 2026-10-30):
A. Reference copies: a fixed set of real cases (P&I quotation, Hull fleet quotation, War policy,
   endorsement, DA, ...). On every change every export is regenerated, text + layout compared with the
   approved copy, differences rendered in Word page by page before/after. Intended changes: approve the
   new copy as the reference.
B. Pre-deploy run: a script drives the real app on a DB copy (temp test user): every page, create / edit
   / export quotations, calculators, error check. Approval, registry numbering, Create Policy stay
   manual. One-page report; a failure stops the deploy.
Effort ~2-3 days (Word on the dev PC). User's part: pick 10-15 real quotations/policies covering every
cover type and the awkward cases.

## To-do outside the plan

- **Signing when policies launch** (user 2026-12-22, decide before the policy module goes live): policies will be signed outside the app, so `policy_documents.signed_at` may never be set. Today the signature is what (a) locks Edit Policy and Assign Number and shows New Revision instead (PolicyDetail `isSigned`), (b) freezes the exports (snapshot taken at Sign, `PolicyExportService` reads it when signed), (c) lets a re-converted quotation replace only UNSIGNED policies (adapter, `signed_at IS NULL` in the conversion paths), (d) shows "Signed policy" vs "Draft policy" on the vessel's Policies tab, (e) is required before an endorsement is signed (`main/index.ts`, `policy:sign` refuses a second sign). Signing by hand with the T&C takes about 60 s with only "Signing..." on screen. Options to discuss: a "Mark as issued" step (or uploading the signed copy) that sets the same lock without a signature image; whether the backend should then refuse edits / deletes (see the signed-policy lock proposal, open point 5 of the 2026-12-22 test). Note: "Signed by hand..." (Policy Detail sign modal, `policy:signByHand`) already records a policy signed outside the app from its scan (T&C appended, saved in the folder, `signed_method = 'hand'`, locks and freezes like an app signature); what is missing is issuing with no scan, if wanted.
- **Signed-policy lock** (point 5 of the 2026-12-22 test, APPROVED by the user 2026-12-22, ON HOLD until signing above is settled): the backend refuses edits and deletes of a signed policy (changes through an endorsement or a new revision; Delete hidden), an admin can unlock with a reason (activity log). Today only the UI hides Edit / Assign Number; `policy:update`, `policy:setInstalments`, `policy:setAddresses` and `policy:delete` do not check `signed_at`. `policy:update` must keep accepting the bookkeeping writes made after signing: `exportedAt`, `exportSnapshot` (blue-card edits reset it, the next export re-captures), `signingPages` / `signingTotal`, `quotationBaseline`. Unlock = clear signed_by / signed_at / signed_method + export_snapshot + stored export files.
