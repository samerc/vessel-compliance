# API for Claude (PST Reader)

Lets Claude, working in PST Reader, send **new vessels, condition surveys, survey files and vessel policies**, and **changes** to a
vessel's details, a survey's details and a defect's text, and **draft quotations**.
Nothing is saved until a user approves it in the app (Settings > Claude Requests; Home shows a card while one is waiting). Built 2026-12-23.

## How it is put together

| Part | Where |
|---|---|
| Server (plain Node, `127.0.0.1` only) | `src/main/api/server.ts`, built to `out-api/` (`vite.api.config.ts`) |
| Checks and saving, one copy for server and app | `src/main/api/requests.ts` |
| Survey files: check and filing | `src/main/api/files.ts` |
| Changes to existing records: check and saving | `src/main/api/edits.ts` |
| Draft quotations: check and saving | `src/main/api/quotations.ts` |
| Request table | `api_requests` (schema.sql) |
| Approval screen | `components/ApiRequests.tsx`, permission `api:review` (every admin account has it) |
| Database user | `scripts/api/create-db-user.ps1` |

Rules that must stay true:
- The server only calls `db.connect()`, **never `initSchema()`**: the schema fingerprint covers the
  adapter's source, so another build would re-run migrations.
- Its MySQL user reads the tables the checks need and INSERTs into `api_requests`, nothing else. A new
  lookup on another table needs adding to the script's table list (and running it again on the server).
- `requests.ts` and `server.ts` import nothing from Electron.
- Saving goes through the app's functions (`addVessel`, `importSurveyExcel`,
  `addVesselDynamicPolicy`). The check runs again at approval; if what it shows has changed since the
  user looked, approval is refused.
- The sanctions check of a new vessel's name runs in the app at approval, as for a vessel added by hand.
- A policy and its assureds are saved in one transaction. An approval that fails goes back to
  `pending`; an audit line failing after the save does not. A survey import is not one transaction,
  but approving it again matches what was already saved.
- Changes (user, 2026-12-25) are three narrow endpoints with a field list each, never a general write.
  No delete, quotation-change, policy-change or policy-document endpoint. A "policy" is a record on the
  vessel's Policies tab, never a converted or issued policy. Vessels, surveys and vessel policies have
  no editing lock (only quotations do).
- A change carries the old value of each field and is refused when the app has neither the old nor
  the new one. The new one already there passes, so a half-finished approval can be approved again.
- A withdrawal is a second `api_requests` row (kind `withdraw`, key `withdraw:<request id>`): the
  database user cannot update rows. `withdrawn` is worked out when reading (`apiRequests` in the
  adapter); approval looks for the row after claiming the request.
- A change to a new name asks the approver: rename (name history) or typo; the new name is
  sanctions checked. Approving does **not** prepare an endorsement: the card names the active policies.
- Server and app must be built from the same code: rebuild (`npm run api:build`) after a deploy.
- **The database never holds file bytes** (the app stores links only). A sent file waits in
  `_Claude pending` on the shared folder; the request holds its path, size and SHA-256. The app only
  opens, moves or removes a held file that is in that folder, has a random name and the same bytes.

## Setup (once)

1. Deploy the app update (creates `api_requests`): done 2026-12-23, build 102. Open the app once.
2. On the database server (no Windows administrator rights needed, a database administrator login
   is): copy `scripts/api/create-db-user.ps1` there and run
   `powershell -ExecutionPolicy Bypass -File create-db-user.ps1`. It writes `api-db-config.json`.
3. Copy that file to the laptop as `db/api-db-config.json` (git-ignored) and delete it on the server.
4. `npm run api:build`
5. `npm run api -- new-token "C:\Users\Samer\Documents\coding\PST Reader\data\vessel_api.json"`
6. Nothing to leave running (user, 2026-12-24): the PST Reader session starts `node out-api/server.cjs` itself when it sends and closes it after (`api_running()` in its instructions file). By hand: `npm run api`

`npm run api -- revoke` stops the token; `new-token` replaces it. Only its SHA-256 is kept
(`db/api-server.json`, git-ignored). Removing the database user revokes everything.

**Draft quotations** (added 2026-12-28): after the app release, run `create-db-user.ps1 -GrantsOnly` on the
server (read access to the quotation settings tables), then `npm run api:build`.

**Survey files, once more** (added 2026-12-24):
1. After deploying, run `create-db-user.ps1 -GrantsOnly` on the server (adds read access to
   `vessel_documents` and `defect_attachments`; the password and config file stay).
2. `npm run api:build`, then `npm run api -- shared "<the shared folder as the laptop reaches it>"`.
3. Videos: the app adds `.mp4` and `.mov` to its file types (Settings) by itself, once, at the first start of build 104.

## Note for the PST Reader side

- `data/vessel_api.json` holds `{ "url", "token" }`. It must stay git-ignored; never print it or copy it
  anywhere else (the VPS included: the API answers on this laptop only).
- Every call: `Authorization: Bearer <token>`. Every write: `Content-Type: application/json`
  (`application/octet-stream` for a file) and
  `Idempotency-Key` (8-100 of letters, digits, `. _ : -`). Make the key from the thing sent (e.g.
  `vessel-9123456`), and send it again after a failure or timeout: it never creates a second item.
- Try with `?dry_run=true` first. A sent item is `pending` until the user decides; ask
  `GET /v1/requests/{key}` for the outcome. A rejected key stays rejected: send a corrected request
  under a new key.
- Unknown fields are refused. Dates are `YYYY-MM-DD`.

```python
import json, requests
cfg = json.load(open("data/vessel_api.json", encoding="utf-8"))
r = requests.post(cfg["url"] + "/v1/vessels?dry_run=true",
                  headers={"Authorization": "Bearer " + cfg["token"]},
                  json={"name": "SEA EXAMPLE", "imoNumber": "9123456"}, timeout=60)
print(r.status_code, r.json())
```

## Endpoints

| Method and path | Does |
|---|---|
| `GET /v1/health` | `{"ok":true}` when the database and the request table answer |
| `POST /v1/vessels` | New vessel |
| `POST /v1/surveys` | Condition surveys and their defects (adds and updates) |
| `POST /v1/survey-files` | One survey file (report, follow-up, evidence, endorsement) |
| `POST /v1/policies` | New record on a vessel's Policies tab |
| `POST /v1/quotations` | New draft quotation (P&I, Hull) |
| `POST /v1/vessel-edits` | Change a vessel's details |
| `POST /v1/survey-edits` | Change a survey's details |
| `POST /v1/defect-edits` | Change a defect's text |
| `POST /v1/requests/{key}/withdraw` | Take back a request that is still waiting |
| `GET /v1/requests/{key}` | `{ id, kind, summary, status, decidedAt, note }`, status `pending` / `approved` / `rejected` / `withdrawn` |

Answers to a write:

| Code | Meaning |
|---|---|
| 200 | `dry_run`: `{ dryRun, preview }`; a repeated key: `{ id, status, repeated: true, note }` |
| 201 | Stored: `{ id, status: "pending", preview }` |
| 400 | `{ error, errors: [{ field, message }] }` |
| 401 / 403 | Token missing or wrong / not a local, non-browser call |
| 404 | Withdraw: nothing was sent with this key |
| 409 | The key was used for a different request; withdraw: already decided |
| 503 | Database not reachable, or the app not updated |

`preview` = `{ summary, fields: [{label, value}], additions, changes, warnings, waitsForVessel }`.
`waitsForVessel`: the vessel is itself still waiting; this one can be approved after it. A file also
has `waitsForSurvey` (same, for its survey or item) and `needsFolder` (the approver chooses it).

### POST /v1/vessels

`name` and (`imoNumber` or `registryNumber`) required. Optional: `flag` (name or 3-letter code),
`vesselType`, `classification` (`"NK / BV"`), `builtYear`, `rebuiltYear`, `grossTonnage`, `callSign`,
`fleet`. Flag, type, class and fleet must exist in the app's lists. A number already on a vessel, or
waiting, is refused.

```json
{ "name": "SEA EXAMPLE", "imoNumber": "9123456", "flag": "Panama", "builtYear": 2001, "grossTonnage": 4500 }
```
```json
{ "id": "…", "status": "pending", "preview": { "summary": "New vessel SEA EXAMPLE",
  "fields": [{ "label": "Name", "value": "SEA EXAMPLE" }, { "label": "IMO number", "value": "9123456" }],
  "additions": [], "changes": [], "warnings": [], "waitsForVessel": false } }
```

### POST /v1/surveys

The content of the defects Excel as JSON. Survey: `imo` (or registry number), `code` (S1...), `date`,
`surveyor` required; `vesselName`, `kind`, `place`, `line`, `reference` optional; `defects` list.

Defect: `item` (D1...), `text`, `status` (`OPEN` / `CLOSED`), `due`, `lastUpdate`, `lastUpdateBy`,
`lastNote`, `history` are **all required keys** (null or "" when empty), because on a defect already in
the app they replace what is there. Optional: `reportRef`, `area`, `notSurveyed`, `generated`,
`reservation`, `dueCondition`.

A survey is matched by vessel + `code`, a defect by vessel + `item` (the text of an existing defect is
not changed). Matches are listed under `changes`. A surveyor not found by name is created (shown in
`warnings`). Optional `notes`: `[{ "type": "Deadlines" | "Alerts", "imo", "lines": ["Deadline T1 ..."] }]`.
Files are sent one by one to `/v1/survey-files`.

```json
{ "surveys": [ { "imo": "9123456", "code": "S1", "date": "2026-12-01", "surveyor": "Example Surveyors",
  "defects": [ { "item": "D1", "text": "Hatch seal deformed", "status": "OPEN", "due": "2027-01-15",
    "lastUpdate": null, "lastUpdateBy": "", "lastNote": "", "history": "" } ] } ] }
```
```json
{ "id": "…", "status": "pending", "preview": { "summary": "Survey for SEA EXAMPLE", "fields": [],
  "additions": ["SEA EXAMPLE: survey S1 of 2026-12-01 (new)", "D1 OPEN, due 2027-01-15: Hatch seal deformed"],
  "changes": [], "warnings": [], "waitsForVessel": false } }
```

### POST /v1/survey-files

The body is the file itself (25 MB at most); the fields are in the query string, percent-encoded
UTF-8. `Content-Type: application/octet-stream`.

| Field | |
|---|---|
| `imo`, `code` | the survey (in the app or waiting for approval) |
| `type` | `report`, `followup`, `evidence`, `endorsement` |
| `date` | the document's date, else the email's |
| `name` | the file's own name; only its extension is used: pdf, jpg, jpeg, png, doc, docx, xls, xlsx, txt, zip, mp4, mov |
| `title` | evidence: required, short ("Hatch 1 seal") |
| `items` | evidence: optional, `D1,D4`. The file is stored once and linked to each |
| `policyNumber`, `endorsementNumber` | endorsement: both or neither. Without them the approver picks the folder and it is named `VESSEL - Survey Endorsement - date` |

Filed as `<vessel folder>\<survey year>\Survey\` (evidence: `...\Survey\Rectification\`), named
`VESSEL - Condition Survey Report - date`, `VESSEL - Follow-up Report - date`,
`VESSEL - D1 D4 Title - date`; an endorsement goes into the folder holding that policy (PDFs into its
`PDF` subfolder), named `P26200001 - VESSEL - End 1`. Never overwritten: `(2)`. The same bytes are
refused twice on one survey. The vessel folder is taken from the vessel's documents; when that does
not give exactly one, the approver chooses. Filing never closes or changes a defect.

**Already saved by the office** (2026-12-24): when the same bytes (same type of file) are already in the
target folder, the policy's folder, or a year folder of the vessel (itself, `PDF`, `Survey`,
`Survey\Rectification`), the card says so and approving links **that file, under its own name**; nothing is
copied or renamed, and `needsFolder` is not asked. A folder the approver chooses wins: then only that folder
is looked at. The server does not see the shared folder, so a dry run or the send's answer never says it.

```python
r = requests.post(cfg["url"] + "/v1/survey-files?dry_run=true",
    params={"imo": "9123456", "code": "S1", "type": "evidence", "date": "2026-12-20",
            "title": "Hatch 1 seal", "items": "D5", "name": "IMG_1234.jpg"},
    data=open(path, "rb").read(), timeout=120,
    headers={"Authorization": "Bearer " + cfg["token"], "Content-Type": "application/octet-stream"})
```
```json
{ "dryRun": true, "preview": { "summary": "SEA EXAMPLE S1: SEA EXAMPLE - D5 Hatch 1 seal - 2026-12-20.jpg",
  "fields": [{ "label": "Folder", "value": "C:\\…\\SEA EXAMPLE\\2026\\Survey\\Rectification" },
    { "label": "File name", "value": "SEA EXAMPLE - D5 Hatch 1 seal - 2026-12-20.jpg" }],
  "waitsForVessel": false, "waitsForSurvey": false } }
```

(With `params=` given to `requests`, keep `dry_run` in the URL or in `params`, and add the
`Idempotency-Key` header on a real send.)

### POST /v1/policies

`imoNumber` (or `registryNumber`) and `policyType` (name or code) required. Optional: `policyNumber`
(never generated), `condition`, `status` (`active` default, or `expired`), `currency` (default USD),
`broker` (exact Directory name, never created), `customerType` (`broker` / `direct`), `notes`,
`values`: the policy type's own fields by name (a wrong name is answered with the list). The same
number on the same vessel and type is refused. An active policy copies the vessel's assureds.

```json
{ "imoNumber": "9123456", "policyType": "P&I", "policyNumber": "P26200001",
  "values": { "Inception Date": "2026-01-01", "End Date": "2027-01-01", "Premium": 1000 } }
```
```json
{ "id": "…", "status": "pending", "preview": { "summary": "P&I policy for SEA EXAMPLE",
  "fields": [{ "label": "Vessel", "value": "SEA EXAMPLE" }, { "label": "Policy type", "value": "P&I" }],
  "additions": [], "changes": [], "warnings": ["SEA EXAMPLE has no assureds: the policy will have none"],
  "waitsForVessel": false } }
```

### POST /v1/quotations

A **new-business draft** of a P&I or Hull quotation (user, 2026-12-28). Approving it (needs `api:review`
and `quotations:create`) creates a `DRAFT-P-` / `DRAFT-H-` quotation in the approver's name; the registry
number and row come only when the user approves the quotation itself. Never changes or deletes one.
Code: `api/quotations.ts`; default rules shared with the editor tabs in `shared/quotationDefaults.ts`.

A vessel that is in the app must be sent with its IMO or registry number (a name alone is refused).
Only `type` (`"P&I"` / `"Hull"`) and `vessels` are required. What is not given stays empty.

| Field | |
|---|---|
| `vessels` | 1-50 of `{ imoNumber \| registryNumber \| name, premium, agreedValue, ivValue }`. A vessel in the app is linked and its own details are used. Otherwise give `name` (+ `flag`, `vesselType`, `classification`, `builtYear`, `rebuiltYear`, `grossTonnage`, `callSign`): typed on the quotation only |
| `broker`, `customerType` | exact Directory name; `broker` or `direct`. Left out: `broker` when the company is one of the brokers of the Directory (or none is chosen yet), else `direct` |
| `title`, `period`, `validityDays`, `currency` | currency default USD |
| `premium` | one vessel only; a fleet gives it per vessel. Never calculated |
| `instalments`, `instalmentDays`, `nonRefundable` | 1-12; days default from settings; `"first_instalment"` or a percentage |
| `ncbPercent`, `upccPercent` | the default wording of the settings goes with it |
| `assureds` | `[{ name, role, vessel }]` (`vessel` = place in the list). Left out: copied from the vessels |
| `warranties`, `customWarranties` | settings items (id or exact text) beyond the defaults; own wording |
| `subjectivities` | own wording; the standard ones are added at approval from the missing documents |
| P&I: `limitOfLiability`, `limitOfLiabilityText` | |
| P&I: `deductibles` | `{ name \| description, amount, secondaryAmount }` (`name` = settings title) |
| P&I: `additionalClauses`, `exclusions`, `customExclusions` | settings items (id / title / code / text); own wording |
| Hull: `hullClause`, `ivClause` | id, name or code. `ivClause` defaults to the first one when IV is given |
| Hull: `conditions`, `additionalConditions` | `[{ condition, amount }]` (`condition` = id, number or text), need `hullClause`. The clause's default ones come by themselves |
| Hull: `ivPremium` | one vessel only |

Not taken: other types, renewals, alternatives, limit options, war excess, pro-rata (a `period` under 12 months is refused), and any number,
status or approval field. `preview.fromSettings` lists what the settings add; `preview.warnings` names a
condition that still needs an amount (the export stops without it).

**To read with the SELECT-only user**: `policy_types`, `vessels`, `entities`, `assured_roles`,
`pi_warranties`, `pi_deductibles`, `pi_additional_clauses`, `pi_exclusions`, `hull_clauses`,
`hull_clause_conditions`, `hull_additional_conditions` (skip rows with `is_hidden`; `type_scope` says
which types an item is for).

```json
{ "type": "P&I", "broker": "Example Brokers", "period": "12 months",
  "vessels": [{ "imoNumber": "9123456", "premium": 12000 }],
  "instalments": 4, "limitOfLiability": 500000000,
  "deductibles": [{ "name": "Crew Claims", "amount": 5000 }] }
```

### Changes: /v1/vessel-edits, /v1/survey-edits, /v1/defect-edits

`{ "id": "<record id>", "changes": { "<field>": { "from": <value now>, "to": <new value> } } }`.
`id` is `vessels.id`, `condition_surveys.id` or `survey_defects.id` (read with the SELECT-only user).
Empty is `null` or `""`. Dates `YYYY-MM-DD`. A change that changes nothing is refused.

| Endpoint | Fields |
|---|---|
| vessel-edits | `name`, `imoNumber`, `registryNumber`, `flag` (name or code), `vesselType`, `classification` (`"NK / BV"`), `builtYear`, `grossTonnage`, `callSign` |
| survey-edits | `code` (unique per vessel), `date`, `surveyor` (by name; unknown = created), `place`, `line`, `reference`, `endorsementIssued` (true / false; false brings the reminder back in 2 days) |
| defect-edits | `text` |

`code`, `date`, `surveyor`, `name` and a defect's `text` cannot be emptied; a vessel keeps an IMO or a
registry number. `from` of a text must be the app's exact text. defect-edits also takes
`"surveyorWording": true`: the text is now the surveyor's, so the note "Text auto-generated, not the
surveyor's wording" is removed. Status, due dates and closing are not changed here.

**A survey entered in the app without a code**: give it one with survey-edits and wait for approval,
then send `/v1/surveys` with that code; its defects are added to that survey. Sending the survey first
makes a second one (the card warns). That later `/v1/surveys` also updates the survey's date, type,
surveyor, line, and reference / place when given; the card lists them.

```json
{ "id": "…", "changes": { "code": { "from": null, "to": "S1" } } }
```
```json
{ "id": "…", "changes": { "text": { "from": "Hatch summary", "to": "No. 1 hatch cover seal found deformed." } },
  "surveyorWording": true }
```

### POST /v1/requests/{key}/withdraw

No body, no `Idempotency-Key`. For a request that is still `pending`; a waiting survey file is removed
at once. Answers `{ id, status: "withdrawn" }` (sent again: also `repeated`). A withdrawn key stays
withdrawn: send again under a new key.
