# Roadmap: making the app one cohesive application

Agreed 2026-10-29 as a list to DISCUSS point by point (starting with 1). Nothing here is
approved to build until the user says so for that point. Mock-up of point 1 (case page +
renewals board): https://claude.ai/artifact/TsPAEXa2Q6fMm8QbKUQeNc

Today the app is a set of strong modules (quotations, policies, compliance, vessels, surveys,
calculators, wiki) that hand work to each other by hand. The aim: organise it around the life
of a risk, so every screen is a view of the same story.

## Status per point (reviewed 2026-12-30)

| Point | Status |
|---|---|
| 1 Risk case | ON HOLD: the user is thinking about 4 questions (what is a case, renewals opening themselves, board columns, assignment). Home's to-do list and the Renewals page (2026-12-24) cover part of it |
| 2 Premium status | LATER, once policies are made in the app (the switch comes in 2027) |
| 3 Claims | WAITING for management |
| 4 Tracked tasks | NOT NEEDED now (more work for the team), kept as a note |
| 5 Compliance at every step | BUILT and deployed: compliance.md "Party Screening". Since 2026-12-30 only a confirmed match blocks |
| 6 Document store | BUILT as decided (rename on upload, filing, year folders): vessels.md. No central store |
| 7 Wording library | CORE BUILT and deployed: quotations.md "Settings Items in Use" |
| 8 Shared UI | COMPLETE: design-guide.md section 0 |
| 9 Server | ON HOLD. Revisit for a broker portal or a phone view |
| 10 Safety net | ON HOLD; the user picks the 10-15 cases |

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
- One source of truth for the customer / insured on the case.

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
BUILT 2026-10-30. Decisions (user): warn on quotation, approval and receipt; all parties are screened (vessel, owners,
managers, operators, customer / broker, payer), typed ones by name; a result is fresh for 30 days and until the lists
change; the screening PDF goes in the policy folder at conversion. Blocking at conversion and on endorsements was
softened on 2026-12-30: only a confirmed match blocks, the rest goes ahead with a reason.

## 6. One managed document store
Files stored in one managed place (or the DB) with versions, linked to case / vessel / entity /
claim. Exports land there automatically; Windows folders become a browsable mirror. Ends the
remap / missing-path problems.
DECISIONS (user, 2026-10-31):
- NO second copy of exports and no central store: the policy folder is the one home of a policy's files; signed ones are
  also kept byte for byte in the database.
- Vessel and company documents are renamed on upload, in place; new uploads only, no bulk rename of old files.
- Files are filed from anywhere (drop, Vessels page, Ctrl+K), the app proposes the type and the vessel.
BUILT 2026-10-31, year folders 2026-12-24: vessels.md. Still to try: a real drag out of Outlook.
Not built: a register of every file that warns when one goes missing.

## 7. One wording library, quotation to policy
Clause / warranty / standard-text library with versions; quotations and policies point to a
version and record any wording changed for that risk. "What changed since the quotation" before
issuing. Wording updates as "new version from 1 Jan" with the live policies affected.
BUILT 2026-10-31: items in use are hidden, never deleted; a wording changed on an item in sent quotations makes a new
version (sent ones keep the old one, drafts follow); no "correct everywhere" (user). Later, for the same purpose: the
review of a policy shows what differs from the quotation, and a quotation is compared with the policy in force (2026-12).
Not built: wording versions dated "from 1 Jan"; who may edit wordings.

## 8. Shared UI building blocks
COMPLETE 2026-11-04: pick-lists, drag to sort, money, dates, files and tick lists are shared components, with a lint
rule against hand-built copies. Not converted on purpose: rows that take a dropped file (vessel / company documents).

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
