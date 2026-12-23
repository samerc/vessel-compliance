# API for Claude (PST Reader)

Lets Claude, working in PST Reader, send **new vessels, condition surveys and vessel policies**.
Nothing is saved until a user approves it in the app (Settings > Claude Requests; Home shows a card while one is waiting). Built 2026-12-23.

## How it is put together

| Part | Where |
|---|---|
| Server (plain Node, `127.0.0.1` only) | `src/main/api/server.ts`, built to `out-api/` (`vite.api.config.ts`) |
| Checks and saving, one copy for server and app | `src/main/api/requests.ts` |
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
- No delete, update-vessel, quotation or policy-document endpoint. A "policy" is a record on the
  vessel's Policies tab, never a converted or issued policy. Vessels, surveys and vessel policies have
  no editing lock (only quotations do).
- Server and app must be built from the same code: rebuild (`npm run api:build`) after a deploy.

## Setup (once)

1. Deploy the app update (creates `api_requests`): done 2026-12-23, build 102. Open the app once.
2. On the database server (no Windows administrator rights needed, a database administrator login
   is): copy `scripts/api/create-db-user.ps1` there and run
   `powershell -ExecutionPolicy Bypass -File create-db-user.ps1`. It writes `api-db-config.json`.
3. Copy that file to the laptop as `db/api-db-config.json` (git-ignored) and delete it on the server.
4. `npm run api:build`
5. `npm run api -- new-token "C:\Users\Samer\Documents\coding\PST Reader\data\vessel_api.json"`
6. `npm run api` (leave it running while sending)

`npm run api -- revoke` stops the token; `new-token` replaces it. Only its SHA-256 is kept
(`db/api-server.json`, git-ignored). Removing the database user revokes everything.

## Note for the PST Reader side

- `data/vessel_api.json` holds `{ "url", "token" }`. It must stay git-ignored; never print it or copy it
  anywhere else (the VPS included: the API answers on this laptop only).
- Every call: `Authorization: Bearer <token>`. Every write: `Content-Type: application/json` and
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
| `POST /v1/policies` | New record on a vessel's Policies tab |
| `GET /v1/requests/{key}` | `{ id, kind, summary, status, decidedAt, note }`, status `pending` / `approved` / `rejected` |

Answers to a write:

| Code | Meaning |
|---|---|
| 200 | `dry_run`: `{ dryRun, preview }`; a repeated key: `{ id, status, repeated: true, note }` |
| 201 | Stored: `{ id, status: "pending", preview }` |
| 400 | `{ error, errors: [{ field, message }] }` |
| 401 / 403 | Token missing or wrong / not a local, non-browser call |
| 409 | The key was used for a different request |
| 503 | Database not reachable, or the app not updated |

`preview` = `{ summary, fields: [{label, value}], additions, changes, warnings, waitsForVessel }`.
`waitsForVessel`: the vessel is itself still waiting; this one can be approved after it.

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
No files are attached.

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
