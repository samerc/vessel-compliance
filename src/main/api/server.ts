// The API Claude (from PST Reader) sends records to. Plain Node, run on the laptop:
//   npm run api:build, then  npm run api             (serve)
//                            npm run api -- new-token <file for PST Reader>
//                            npm run api -- revoke
// It listens on 127.0.0.1 only, checks what arrives and puts it in api_requests. It never
// saves a record: a user approves it in the app. Its MySQL user can only read and add to that
// table (scripts/api/create-db-user.ps1). It only connects: it must NEVER call initSchema().

import { createServer, IncomingMessage, ServerResponse } from 'http'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { db } from '../mysql/adapter'
import type { ApiRequestKind } from '../../shared/types'
import { checkRequest, type CheckResult } from './requests'

const ROOT = process.cwd()
const DB_CONFIG = resolve(process.env.VC_API_DB_CONFIG || `${ROOT}/db/api-db-config.json`)
const SERVER_CONFIG = resolve(process.env.VC_API_CONFIG || `${ROOT}/db/api-server.json`)
const MAX_BODY = 2 * 1024 * 1024

interface ServerConfig {
  port: number
  /** SHA-256 of the token; the token itself is not kept here */
  tokenHash: string
}

const readConfig = (): ServerConfig => {
  const c = existsSync(SERVER_CONFIG) ? JSON.parse(readFileSync(SERVER_CONFIG, 'utf8')) : {}
  return { port: Number(c.port) || 8765, tokenHash: String(c.tokenHash || '') }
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

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) return null
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const preview = (c: CheckResult): Record<string, unknown> => ({
  summary: c.summary,
  fields: c.fields,
  additions: c.additions,
  changes: c.changes,
  warnings: c.warnings,
  waitsForVessel: c.waitsForVessel
})

const ROUTES: Record<string, ApiRequestKind> = {
  '/v1/vessels': 'vessel',
  '/v1/surveys': 'survey',
  '/v1/policies': 'policy'
}

// One write at a time: two requests for the same vessel must not both pass the duplicate check
let queue: Promise<unknown> = Promise.resolve()
const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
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
  if (!dryRun && !/^[\w.:-]{8,100}$/.test(key))
    return fail(res, 400, 'Give an Idempotency-Key header: 8-100 letters, digits, . _ : -')
  const text = await readBody(req)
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
    if (!dryRun) {
      const sent = await db.getApiRequestByKey(key)
      if (sent) {
        if (sent.payloadHash !== payloadHash)
          return fail(res, 409, 'This Idempotency-Key was used for a different request')
        return reply(res, 200, {
          id: sent.id,
          status: sent.status,
          repeated: true,
          note: sent.decisionNote
        })
      }
    }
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

async function handle(req: IncomingMessage, res: ServerResponse, port: number): Promise<void> {
  // A web page in a browser must not reach this: no other host name, no cross-origin call
  const host = req.headers.host || ''
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) || req.headers.origin)
    return fail(res, 403, 'Not allowed')
  if (!authorised(req)) return fail(res, 401, 'Missing or wrong token')

  const url = new URL(req.url || '/', 'http://localhost')
  const kind = ROUTES[url.pathname]
  const status = /^\/v1\/requests\/([\w.:-]{8,100})$/.exec(url.pathname)
  const health = url.pathname === '/v1/health'
  const allowed = kind ? 'POST' : status || health ? 'GET' : null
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
    await submit(req, res, kind, dry === 'true')
  } catch (err) {
    const code = (err as { code?: string }).code || ''
    if (code === 'ER_NO_SUCH_TABLE')
      return fail(res, 503, 'The app is not updated yet: the request table does not exist')
    if (code === 'ER_DUP_ENTRY') return fail(res, 409, 'This request is already being saved')
    // The code only: a database message can carry values, host or user names
    console.error(`${url.pathname} failed: ${code || (err as Error).name}`)
    fail(res, 500, 'The request failed on the server')
  }
}

function newToken(target: string): void {
  const token = randomBytes(32).toString('hex')
  const { port } = readConfig()
  writeJson(resolve(target), { url: `http://127.0.0.1:${port}`, token })
  writeJson(SERVER_CONFIG, { port, tokenHash: sha256(token) })
  console.log(`New token written to ${resolve(target)}. Any earlier token no longer works.`)
}

const [command, arg] = process.argv.slice(2)
if (command === 'new-token') {
  if (!arg) throw new Error('Give the file to write the token to')
  newToken(arg)
} else if (command === 'revoke') {
  writeJson(SERVER_CONFIG, { port: readConfig().port, tokenHash: '' })
  console.log('Token revoked.')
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
