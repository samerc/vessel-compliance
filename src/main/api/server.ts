// The API Claude (from PST Reader) sends records to. Plain Node, run on the laptop:
//   npm run api:build, then  npm run api             (serve)
//                            npm run api -- new-token <file for PST Reader>
//                            npm run api -- revoke
//                            npm run api -- shared <shared folder>   (for survey files)
// It listens on 127.0.0.1 only, checks what arrives and puts it in api_requests. It never
// saves a record: a user approves it in the app. Its MySQL user can only read and add to that
// table (scripts/api/create-db-user.ps1). It only connects: it must NEVER call initSchema().

import { createServer, IncomingMessage, ServerResponse } from 'http'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { dirname, extname, join, resolve } from 'path'
import { db } from '../mysql/adapter'
import type { ApiRequestKind } from '../../shared/types'
import { checkRequest, type CheckResult } from './requests'
import { fileProblem, HOLDING_FOLDER, MAX_FILE, sha256Of, type FilePayload } from './files'

const ROOT = process.cwd()
const DB_CONFIG = resolve(process.env.VC_API_DB_CONFIG || `${ROOT}/db/api-db-config.json`)
const SERVER_CONFIG = resolve(process.env.VC_API_CONFIG || `${ROOT}/db/api-server.json`)
const MAX_BODY = 2 * 1024 * 1024

interface ServerConfig {
  port: number
  /** SHA-256 of the token; the token itself is not kept here */
  tokenHash: string
  /** The shared folder as this PC reaches it: sent files wait in a folder of it */
  sharedFolder: string
}

const readConfig = (): ServerConfig => {
  const c = existsSync(SERVER_CONFIG) ? JSON.parse(readFileSync(SERVER_CONFIG, 'utf8')) : {}
  return {
    port: Number(c.port) || 8765,
    tokenHash: String(c.tokenHash || ''),
    sharedFolder: String(c.sharedFolder || '')
  }
}

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2), { mode: 0o600 })
}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex')

/** The same body with its keys in another order is the same request */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return JSON.stringify(v) ?? 'null'
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

const fail = (res: ServerResponse, status: number, error: string): void =>
  reply(res, status, { error })

function authorised(req: IncomingMessage): boolean {
  // Read at each request, so revoking or replacing the token needs no restart
  const { tokenHash } = readConfig()
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1]
  if (!token || !/^[0-9a-f]{64}$/.test(tokenHash)) return false
  return timingSafeEqual(Buffer.from(sha256(token), 'hex'), Buffer.from(tokenHash, 'hex'))
}

async function readBytes(req: IncomingMessage, max: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    // Read to the end all the same: stopping half way drops the connection, not only the body
    if (size <= max) chunks.push(chunk as Buffer)
  }
  return size > max ? null : Buffer.concat(chunks)
}

const preview = (c: CheckResult): Record<string, unknown> => ({
  summary: c.summary,
  fields: c.fields,
  additions: c.additions,
  changes: c.changes,
  warnings: c.warnings,
  fromSettings: c.fromSettings,
  waitsForVessel: c.waitsForVessel,
  waitsForSurvey: c.waitsForSurvey,
  needsFolder: c.needsFolder
})

const ROUTES: Record<string, ApiRequestKind> = {
  '/v1/vessels': 'vessel',
  '/v1/surveys': 'survey',
  '/v1/policies': 'policy',
  '/v1/vessel-edits': 'vesselEdit',
  '/v1/survey-edits': 'surveyEdit',
  '/v1/defect-edits': 'defectEdit',
  '/v1/quotations': 'quotation'
}

/** Keys of this form are the app's own (a withdrawal row) */
const validKey = (key: string): boolean =>
  /^[\w.:-]{8,100}$/.test(key) && !key.startsWith('withdraw:')

// One write at a time: two requests for the same vessel must not both pass the duplicate check
let queue: Promise<unknown> = Promise.resolve()
const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

/** Answers a request already sent with this key; false when it is new */
async function repeated(res: ServerResponse, key: string, payloadHash: string): Promise<boolean> {
  const sent = await db.getApiRequestByKey(key)
  if (!sent) return false
  if (sent.payloadHash !== payloadHash)
    fail(res, 409, 'This Idempotency-Key was used for a different request')
  else
    reply(res, 200, { id: sent.id, status: sent.status, repeated: true, note: sent.decisionNote })
  return true
}

async function submit(
  req: IncomingMessage,
  res: ServerResponse,
  kind: ApiRequestKind,
  dryRun: boolean
): Promise<void> {
  if (!/^application\/json\b/.test(req.headers['content-type'] || ''))
    return fail(res, 415, 'Send Content-Type: application/json')
  const key = String(req.headers['idempotency-key'] || '')
  if (!dryRun && !validKey(key))
    return fail(res, 400, 'Give an Idempotency-Key header: 8-100 letters, digits, . _ : -')
  const text = (await readBytes(req, MAX_BODY))?.toString('utf8') ?? null
  if (text === null) return fail(res, 413, 'The body is larger than 2 MB')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return fail(res, 400, 'The body is not valid JSON')
  }
  const payloadHash = sha256(`${kind}\n${stable(body)}`)

  await oneAtATime(async () => {
    // Before the checks: a repeat after approval would otherwise fail on "already exists"
    if (!dryRun && (await repeated(res, key, payloadHash))) return
    const check = await checkRequest(db, kind, body)
    if (check.errors.length > 0)
      return reply(res, 400, { error: 'The request cannot be saved', errors: check.errors })
    if (dryRun) return reply(res, 200, { dryRun: true, preview: preview(check) })
    const id = await db.addApiRequest({
      idempotencyKey: key,
      kind,
      payload: JSON.stringify(body),
      payloadHash,
      summary: check.summary
    })
    reply(res, 201, { id, status: 'pending', preview: preview(check) })
  })
}

const FILE_PARAMS = [
  'imo',
  'code',
  'type',
  'date',
  'title',
  'items',
  'policyNumber',
  'endorsementNumber',
  'name',
  'dry_run'
]

/** A survey file: the bytes are the body, the fields are in the query string */
async function submitFile(
  req: IncomingMessage,
  res: ServerResponse,
  query: URLSearchParams,
  dryRun: boolean
): Promise<void> {
  // Not a type a web form can send: keeps pages in a browser out
  if (req.headers['content-type'] !== 'application/octet-stream')
    return fail(res, 415, 'Send Content-Type: application/octet-stream')
  const key = String(req.headers['idempotency-key'] || '')
  if (!dryRun && !validKey(key))
    return fail(res, 400, 'Give an Idempotency-Key header: 8-100 letters, digits, . _ : -')
  const unknown = [...query.keys()].find((k) => !FILE_PARAMS.includes(k))
  if (unknown) return fail(res, 400, `Unknown field "${unknown}"`)
  const data = await readBytes(req, MAX_FILE)
  if (data === null) return fail(res, 413, 'The file is larger than 25 MB')
  const get = (k: string): string => (query.get(k) || '').trim()
  const payload: FilePayload = {
    imo: get('imo'),
    code: get('code'),
    type: get('type'),
    date: get('date'),
    title: get('title'),
    items: [
      ...new Set(
        get('items')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ],
    policyNumber: get('policyNumber'),
    endorsementNumber: get('endorsementNumber'),
    // The last part only: a path in the name is dropped
    name: get('name').split(/[\\/]/).pop() || '',
    size: data.length,
    sha256: sha256Of(data),
    held: ''
  }
  const bad = fileProblem(payload.name, data)
  if (bad)
    return reply(res, 400, {
      error: 'The request cannot be saved',
      errors: [{ field: 'file', message: bad }]
    })
  const payloadHash = sha256(`file\n${stable({ ...payload, held: '' })}`)

  await oneAtATime(async () => {
    if (!dryRun && (await repeated(res, key, payloadHash))) return
    const check = await checkRequest(db, 'file', payload)
    if (check.errors.length > 0)
      return reply(res, 400, { error: 'The request cannot be saved', errors: check.errors })
    if (dryRun) return reply(res, 200, { dryRun: true, preview: preview(check) })

    const { sharedFolder } = readConfig()
    if (!sharedFolder) return fail(res, 503, 'The API has no shared folder set: files are refused')
    const holding = join(sharedFolder, HOLDING_FOLDER)
    const held = join(holding, `${randomUUID()}${extname(payload.name).toLowerCase()}`)
    try {
      if (!existsSync(holding)) mkdirSync(holding)
      writeFileSync(held, data, { flag: 'wx' })
    } catch {
      return fail(res, 503, 'The shared folder cannot be written to')
    }
    try {
      const id = await db.addApiRequest({
        idempotencyKey: key,
        kind: 'file',
        payload: JSON.stringify({ ...payload, held }),
        payloadHash,
        summary: check.summary
      })
      reply(res, 201, { id, status: 'pending', preview: preview(check) })
    } catch (err) {
      unlinkSync(held)
      throw err
    }
  })
}

/** Takes back a request that still waits; a file it held is removed at once */
async function withdraw(res: ServerResponse, key: string, dryRun: boolean): Promise<void> {
  await oneAtATime(async () => {
    const sent = await db.getApiRequestByKey(key)
    if (!sent) return fail(res, 404, 'Nothing was sent with this key')
    const answer = { id: sent.id, status: 'withdrawn' }
    const removeHeld = (): void => {
      if (sent.kind !== 'file') return
      try {
        const held = String((JSON.parse(sent.payload) as FilePayload).held)
        const { sharedFolder } = readConfig()
        // Only from the holding folder this server writes to
        if (
          sharedFolder &&
          dirname(resolve(held)) === resolve(sharedFolder, HOLDING_FOLDER) &&
          existsSync(held)
        )
          unlinkSync(held)
      } catch (err) {
        console.error('Held file not removed:', (err as NodeJS.ErrnoException).code)
      }
    }
    if (sent.status === 'withdrawn') {
      // Also one that became withdrawn after an approval of it failed
      if (!dryRun) removeHeld()
      return reply(res, 200, { ...answer, repeated: true })
    }
    const late =
      'It can no longer be withdrawn: it was decided or is being approved (see GET /v1/requests/{key})'
    if (sent.status !== 'pending') return fail(res, 409, late)
    if (dryRun) return reply(res, 200, { dryRun: true, id: sent.id, summary: sent.summary })
    if (!(await db.withdrawApiRequest(sent.id))) return fail(res, 409, late)
    removeHeld()
    reply(res, 200, answer)
  })
}

async function handle(req: IncomingMessage, res: ServerResponse, port: number): Promise<void> {
  // A web page in a browser must not reach this: no other host name, no cross-origin call
  const host = req.headers.host || ''
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) || req.headers.origin)
    return fail(res, 403, 'Not allowed')
  if (!authorised(req)) return fail(res, 401, 'Missing or wrong token')

  const url = new URL(req.url || '/', 'http://localhost')
  const kind = ROUTES[url.pathname]
  const status = /^\/v1\/requests\/([\w.:-]{8,100})$/.exec(url.pathname)
  const back = /^\/v1\/requests\/([\w.:-]{8,100})\/withdraw$/.exec(url.pathname)
  const health = url.pathname === '/v1/health'
  const file = url.pathname === '/v1/survey-files'
  const allowed = kind || file || back ? 'POST' : status || health ? 'GET' : null
  if (!allowed) return fail(res, 404, 'No such endpoint')
  if (req.method !== allowed) return fail(res, 405, `Use ${allowed}`)

  const dry = url.searchParams.get('dry_run')
  if (dry !== null && dry !== 'true' && dry !== 'false')
    return fail(res, 400, 'dry_run is true or false')

  if (!(await db.connect())) return fail(res, 503, 'The database cannot be reached')
  try {
    if (health) {
      await db.getApiRequestByKey('health-check')
      return reply(res, 200, { ok: true })
    }
    if (status) {
      const sent = await db.getApiRequestByKey(status[1])
      if (!sent) return fail(res, 404, 'Nothing was sent with this key')
      return reply(res, 200, {
        id: sent.id,
        kind: sent.kind,
        summary: sent.summary,
        status: sent.status,
        decidedAt: sent.decidedAt,
        note: sent.decisionNote
      })
    }
    if (back) await withdraw(res, back[1], dry === 'true')
    else if (file) await submitFile(req, res, url.searchParams, dry === 'true')
    else await submit(req, res, kind, dry === 'true')
  } catch (err) {
    const code = (err as { code?: string }).code || ''
    if (code === 'ER_NO_SUCH_TABLE')
      return fail(res, 503, 'The app is not updated yet: the request table does not exist')
    if (code === 'ER_TABLEACCESS_DENIED_ERROR' || code === 'ER_COLUMNACCESS_DENIED_ERROR')
      return fail(
        res,
        503,
        'The API may not read a table it needs: run create-db-user.ps1 -GrantsOnly on the database server'
      )
    if (code === 'ER_DUP_ENTRY') return fail(res, 409, 'This request is already being saved')
    // The code only: a database message can carry values, host or user names
    console.error(`${url.pathname} failed: ${code || (err as Error).name}`)
    fail(res, 500, 'The request failed on the server')
  }
}

function newToken(target: string): void {
  const token = randomBytes(32).toString('hex')
  const config = readConfig()
  writeJson(resolve(target), { url: `http://127.0.0.1:${config.port}`, token })
  writeJson(SERVER_CONFIG, { ...config, tokenHash: sha256(token) })
  console.log(`New token written to ${resolve(target)}. Any earlier token no longer works.`)
}

const [command, arg] = process.argv.slice(2)
if (command === 'new-token') {
  if (!arg) throw new Error('Give the file to write the token to')
  newToken(arg)
} else if (command === 'revoke') {
  writeJson(SERVER_CONFIG, { ...readConfig(), tokenHash: '' })
  console.log('Token revoked.')
} else if (command === 'shared') {
  if (!arg || !existsSync(arg)) throw new Error('Give a shared folder that exists')
  writeJson(SERVER_CONFIG, { ...readConfig(), sharedFolder: resolve(arg) })
  console.log(`Sent files will wait in ${join(resolve(arg), HOLDING_FOLDER)}`)
} else {
  const { port, tokenHash } = readConfig()
  if (!tokenHash) console.warn('No token yet: every request is refused (see new-token)')
  if (!existsSync(DB_CONFIG)) throw new Error(`No database settings file: ${DB_CONFIG}`)
  db.setConfigPath(DB_CONFIG)
  createServer((req, res) => {
    res.on('finish', () => console.log(`${req.method} ${req.url?.split('?')[0]} ${res.statusCode}`))
    handle(req, res, port).catch((err) => {
      console.error(`Request failed: ${(err as Error).name}`)
      if (!res.headersSent) fail(res, 500, 'The request failed on the server')
    })
  }).listen(port, '127.0.0.1', () => console.log(`API on http://127.0.0.1:${port}`))
}
