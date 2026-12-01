import Fuse, { type FuseResult } from 'fuse.js'
import { net } from 'electron'
import { readFileSync } from 'fs'
import { SanctionsDatabase, SanctionsEntity, DataUpdate } from './SanctionsDatabase'
import { parseOfacSdn } from './parsers/ofacParser'
import { parseEuSanctions } from './parsers/euParser'
import { parseUnSanctions } from './parsers/unParser'
import { parseIsfSanctions } from './parsers/isfParser'
import { parseSicExcel } from './parsers/sicParser'
import { parseUkSanctions } from './parsers/ukParser'
import { foldArabic } from './normalize'
import { matchEntity, nameTokens, type MatchField } from './matchScore'

const DATA_SOURCES = {
  OFAC: 'https://www.treasury.gov/ofac/downloads/sdn.xml',
  EU: 'https://data.opensanctions.org/datasets/latest/eu_fsf/targets.simple.csv',
  UN: 'https://scsanctions.un.org/resources/xml/en/consolidated.xml',
  UK: 'https://data.opensanctions.org/datasets/latest/gb_fcdo_sanctions/targets.simple.csv',
  ISF_PAGE: 'https://isf.gov.lb/national-terrorism-financial-list'
}

const FETCH_TIMEOUT = 300000 // 5 minutes

/**
 * Downloads go through Electron's network stack (net.fetch), like Chrome: it uses the Windows
 * proxy settings and certificate store. Node's own fetch ignores both, so behind an office proxy
 * or a firewall that inspects HTTPS every list failed with "fetch failed" (2026-12-01).
 */
async function download(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const doFetch = (u: string, init: RequestInit): Promise<Response> =>
    typeof net?.fetch === 'function' ? net.fetch(u, init) : fetch(u, init)
  try {
    return await doFetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'VesselCompliance/1.0' }
    })
  } catch (err) {
    // "fetch failed" alone says nothing: add the cause (ENOTFOUND, ECONNRESET, certificate...)
    const e = err as {
      name?: string
      message?: string
      cause?: { code?: string; message?: string }
    }
    if (e?.name === 'AbortError')
      throw new Error(`Timed out after ${timeoutMs / 1000} s (${url})`, { cause: err })
    const cause = e?.cause ? ` (${e.cause.code || e.cause.message || ''})` : ''
    throw new Error(`${e?.message || 'Download failed'}${cause}: ${new URL(url).host}`, {
      cause: err
    })
  } finally {
    clearTimeout(timer)
  }
}

const FUSE_OPTIONS = {
  keys: [
    { name: 'name', weight: 0.5 },
    { name: 'name_normalized', weight: 0.5 },
    { name: 'vessel_imo', weight: 0.8 },
    { name: 'aliasesFlat', weight: 0.3 },
    { name: 'mother_name', weight: 0.3 },
    { name: 'father_name', weight: 0.3 }
  ],
  threshold: 1.0,
  includeScore: true,
  ignoreLocation: true,
  minMatchCharLength: 2,
  shouldSort: true,
  findAllMatches: true
}

// Trigram candidate prefilter for fuzzy search. A full Fuse scan scores every one of ~34k
// entities per query (avg ~4 s, up to ~10 s on the main thread). Fuse scores each item
// independently, so scoring only the entities that share enough character trigrams with the
// query gives the same scores for those items. Measured on real data: with a minimum overlap
// of 15% of the query's trigrams, every match the full scan finds at >= 0.70 was kept (and all
// true matches of exact, typo'd and shortened names at >= 0.60) at ~6x the speed. Below 0.60
// similarity some weak matches share no trigram at all, so the prefilter is only used when the
// caller discards anything under PREFILTER_MIN_SCORE anyway (otherwise: full scan, as before).
// Overlap needed per caller minimum: 15% is exact from 0.70 up; between 0.60 and 0.70 a
// weak match can share a single trigram (e.g. "Emile Khlat" ~ "Esmail KHATIB" at 0.61), so
// that band uses 5% (= at least one shared trigram for normal-length names).
const PREFILTER_MIN_SCORE = 0.6
function prefilterOverlap(minScore: number): number {
  return minScore >= 0.7 ? 0.15 : 0.05
}
// When the prefilter would keep most of the list anyway, a plain full scan is cheaper
const PREFILTER_MAX_SHARE = 0.6

// Unicode-aware (keeps Arabic etc.), unlike normalizeText which keeps ASCII \w only
function gramNormalize(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function trigrams(s: string): Set<string> {
  const out = new Set<string>()
  for (const w of gramNormalize(s).split(' ')) {
    if (!w) continue
    const padded = ` ${w} `
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3))
  }
  return out
}

export interface SearchOptions {
  threshold?: number // 0-1 (Fuse scale)
  sources?: string[] // e.g. ['OFAC', 'UN']
  limit?: number
  mode?: 'exact' | 'fuzzy' | 'both'
  // Lowest similarity (0-1) the caller will keep. >= PREFILTER_MIN_SCORE enables the fast
  // trigram prefilter (same results above that score); omitted = full scan
  minScore?: number
}

export interface SearchResult {
  match_type: 'exact' | 'fuzzy'
  score: number // 0-1 (1 = perfect)
  entity: Omit<SanctionsEntity, 'id'>
  /** What matched: the entity's name, one of its aliases, its IMO or a parent's name */
  matched_on?: { field: MatchField; value: string }
}

// Candidates taken from each search before scoring (scoring decides; the caller's limit applies
// after it, so a strong match is never cut off by weaker candidates found first)
const CANDIDATES = 400

/** Entity as indexed by Fuse: aliases also flattened (and Arabic-folded) into one string. */
type SearchableEntity = SanctionsEntity & { aliasesFlat: string }

export class SanctionsService {
  private db = new SanctionsDatabase()
  private fuseIndex: Fuse<SearchableEntity> | null = null
  private entityCache: SanctionsEntity[] = []
  private searchable: SearchableEntity[] = []
  private gramIndex: Map<string, number[]> = new Map()
  private gramCounts: Uint16Array = new Uint16Array(0)
  // Slots of `searchable` replaced/removed by a SIC edit since the last full build (tombstones)
  private dead = new Set<number>()
  // How many listed entities use each word (name or alias): the scorer weights rare words
  private wordCounts = new Map<string, number>()
  private wordCount = (w: string): number => this.wordCounts.get(w) || 0
  public initialized = false
  // Folder of sanctions.db, and a counter bumped whenever the index changes: the search process
  // (searchProcess.ts) reloads the lists when its copy is older
  private dbDir = ''
  private dataVersion = 0
  private markReady: () => void = () => {}
  private readonly ready = new Promise<void>((resolve) => (this.markReady = resolve))

  /** Resolves once initialize() has run (whether or not the lists could be opened) */
  whenReady(): Promise<void> {
    return this.ready
  }

  getDbDir(): string {
    return this.initialized ? this.dbDir : ''
  }

  getDataVersion(): number {
    return this.dataVersion
  }

  initialize(dbDir: string): void {
    try {
      this.dbDir = dbDir
      this.db.open(dbDir)
      this.buildIndex()
      this.initialized = true
    } finally {
      this.markReady()
    }
  }

  close(): void {
    this.db.close()
    this.fuseIndex = null
    this.entityCache = []
    this.initialized = false
  }

  private static toSearchable(e: SanctionsEntity): SearchableEntity {
    // Aliases hold the Arabic spelling of SIC names: folded so spelling variants match
    return { ...e, aliasesFlat: Array.isArray(e.aliases) ? foldArabic(e.aliases.join(' ')) : '' }
  }

  // Inverted trigram index over every searched field (see prefilterOverlap)
  private indexGrams(e: SearchableEntity, idx: number): void {
    const text = [
      e.name,
      e.name_normalized,
      e.aliasesFlat,
      e.mother_name,
      e.father_name,
      e.vessel_imo
    ]
      .filter(Boolean)
      .join(' ')
    for (const g of trigrams(text)) {
      let list = this.gramIndex.get(g)
      if (!list) this.gramIndex.set(g, (list = []))
      list.push(idx)
    }
  }

  private buildIndex(): void {
    this.dataVersion++
    this.entityCache = this.db.getAllEntities()
    const searchable = this.entityCache.map(SanctionsService.toSearchable)
    // Fuse keeps (and Fuse.add pushes onto) the array it is given: hand it a copy so its slots
    // and `searchable`'s stay one-to-one when patchIndex appends to both
    this.fuseIndex = new Fuse([...searchable], FUSE_OPTIONS)
    this.searchable = searchable
    this.dead = new Set()
    this.gramIndex = new Map()
    searchable.forEach((e, idx) => this.indexGrams(e, idx))
    this.gramCounts = new Uint16Array(searchable.length)
    const counts = new Map<string, number>()
    for (const e of this.entityCache) {
      const words = new Set<string>()
      for (const n of [e.name, ...(e.aliases || [])]) for (const w of nameTokens(n)) words.add(w)
      for (const w of words) counts.set(w, (counts.get(w) || 0) + 1)
    }
    this.wordCounts = counts
  }

  // A single SIC add/edit/delete used to rebuild the whole index (every list, ~seconds on the
  // main process). Now: tombstone the old slot and append the new version; Fuse.add appends,
  // so Fuse refIndex stays equal to the `searchable` slot. Full rebuild after many edits.
  private patchIndex(id: number, replacement: SanctionsEntity | null): void {
    this.dataVersion++
    if (!this.fuseIndex) {
      this.buildIndex()
      return
    }
    for (let i = 0; i < this.searchable.length; i++) {
      if (this.searchable[i].id === id && !this.dead.has(i)) this.dead.add(i)
    }
    if (this.dead.size > 500) {
      this.buildIndex()
      return
    }
    this.entityCache = this.entityCache.filter((e) => e.id !== id)
    if (replacement) {
      const idx = this.searchable.length
      const doc = SanctionsService.toSearchable(replacement)
      this.searchable.push(doc)
      this.entityCache.push(replacement)
      this.fuseIndex.add(doc)
      this.indexGrams(doc, idx)
      this.gramCounts = new Uint16Array(this.searchable.length)
    }
  }

  // Fuse over the trigram candidates only; falls back to the full index when the query has no
  // usable trigrams or the candidates are most of the list anyway
  private fuzzyCandidatesSearch(query: string, minScore: number): FuseResult<SearchableEntity>[] {
    if (!this.fuseIndex) return []
    const full = (): FuseResult<SearchableEntity>[] => {
      const r = this.fuseIndex!.search(query)
      return this.dead.size ? r.filter((x) => !this.dead.has(x.refIndex)) : r
    }
    if (!(minScore >= PREFILTER_MIN_SCORE)) return full()
    const qGrams = trigrams(query)
    if (qGrams.size === 0) return full()
    const counts = this.gramCounts
    const touched: number[] = []
    for (const g of qGrams) {
      const list = this.gramIndex.get(g)
      if (!list) continue
      for (const i of list) {
        if (counts[i] === 0) touched.push(i)
        counts[i]++
      }
    }
    const need = Math.max(1, Math.ceil(qGrams.size * prefilterOverlap(minScore)))
    const candidates = touched.filter((i) => counts[i] >= need && !this.dead.has(i))
    for (const i of touched) counts[i] = 0
    if (candidates.length > this.searchable.length * PREFILTER_MAX_SHARE) return full()
    if (candidates.length === 0) return []
    const sub = new Fuse(
      candidates.map((i) => this.searchable[i]),
      FUSE_OPTIONS
    )
    return sub.search(query)
  }

  search(
    query: string,
    options: SearchOptions = {}
  ): { query: string; total: number; results: SearchResult[] } {
    const mode = options.mode || 'both'
    const limit = options.limit || 100
    // Candidates from the "contains" search and the fuzzy index; every one is then scored on
    // whole words (matchScore.ts): a few letters inside a longer word is not a match
    const candidates = new Map<string, SanctionsEntity>()
    // Name in the key: SIC entries from one letter share their source_id (the letter reference)
    const key = (e: SanctionsEntity): string => `${e.source}-${e.source_id}-${e.name}`
    const srcSet = options.sources?.length
      ? new Set(options.sources.map((s) => s.toUpperCase()))
      : null
    if (mode === 'exact' || mode === 'both') {
      const sourceFilter = options.sources?.length === 1 ? options.sources[0] : undefined
      for (const e of this.db.searchExact(query, { source: sourceFilter, limit: CANDIDATES }))
        if (!srcSet || srcSet.has(e.source)) candidates.set(key(e), e)
    }
    if ((mode === 'fuzzy' || mode === 'both') && this.fuseIndex) {
      let n = 0
      for (const r of this.fuzzyCandidatesSearch(foldArabic(query), options.minScore ?? 0)) {
        if (srcSet && !srcSet.has(r.item.source)) continue
        if (!candidates.has(key(r.item))) candidates.set(key(r.item), r.item)
        if (++n >= CANDIDATES) break
      }
    }

    const qTokens = nameTokens(query)
    const results: SearchResult[] = []
    for (const e of candidates.values()) {
      const m = matchEntity(query, e, qTokens, this.wordCount)
      if (m.score <= 0) continue
      results.push({
        match_type: m.score >= 0.999 ? 'exact' : 'fuzzy',
        score: m.score,
        entity: stripId(e),
        matched_on: { field: m.field, value: m.value }
      })
    }
    results.sort((a, b) => b.score - a.score)
    const top = results.slice(0, limit)
    return { query, total: top.length, results: top }
  }

  async refreshSource(
    source: string,
    onProgress?: (msg: string) => void
  ): Promise<{
    source: string
    count: number
    status: string
    releaseDate: string | null
    error?: string
  }> {
    const src = source.toUpperCase()
    try {
      console.log(`[Sanctions] Refreshing ${src}...`)
      onProgress?.(`Downloading ${src} data...`)
      let entities: SanctionsEntity[] = []
      let releaseDate: string | null = null

      if (src === 'OFAC') {
        console.log(`[Sanctions] Downloading OFAC from ${DATA_SOURCES.OFAC}...`)
        const xmlData = await this.fetchText(DATA_SOURCES.OFAC)
        console.log(
          `[Sanctions] Downloaded OFAC XML: ${(xmlData.length / 1024 / 1024).toFixed(1)}MB, parsing...`
        )
        const parsed = await parseOfacSdn(xmlData)
        console.log(`[Sanctions] Parsed ${parsed.entities.length} OFAC entities`)
        entities = parsed.entities
        releaseDate = parsed.releaseDate
      } else if (src === 'EU') {
        const csvData = await this.fetchText(DATA_SOURCES.EU)
        const parsed = parseEuSanctions(csvData)
        entities = parsed.entities
        releaseDate = parsed.releaseDate
      } else if (src === 'UN') {
        const xmlData = await this.fetchText(DATA_SOURCES.UN)
        const parsed = await parseUnSanctions(xmlData)
        entities = parsed.entities
        releaseDate = parsed.releaseDate
      } else if (src === 'UK') {
        const csvData = await this.fetchText(DATA_SOURCES.UK)
        const parsed = parseUkSanctions(csvData)
        entities = parsed.entities
        releaseDate = parsed.releaseDate
      } else if (src === 'ISF') {
        const downloadUrl = await this.getIsfDownloadUrl()
        if (!downloadUrl) throw new Error('Could not find Excel download link on ISF page')
        const buffer = await this.fetchBuffer(downloadUrl)
        const parsed = parseIsfSanctions(buffer)
        entities = parsed.entities
        releaseDate = parsed.releaseDate || this.extractDateFromUrl(downloadUrl)
      } else {
        throw new Error(`Unknown source: ${source}`)
      }

      console.log(`[Sanctions] Storing ${entities.length} ${src} entities...`)
      onProgress?.(`Storing ${entities.length} ${src} entities...`)
      this.db.clearEntitiesBySource(src)
      this.db.insertEntitiesBatch(entities)
      this.db.upsertDataUpdate(src, entities.length, 'success', releaseDate)

      console.log(`[Sanctions] Rebuilding search index...`)
      onProgress?.('Rebuilding search index...')
      this.buildIndex()

      console.log(`[Sanctions] ${src} refresh complete: ${entities.length} entities`)
      return { source: src, count: entities.length, status: 'success', releaseDate }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : '') || 'Unknown error'
      console.error(`[Sanctions] ${src} refresh failed:`, msg)
      this.db.upsertDataUpdate(src, 0, `error: ${msg}`, null)
      return { source: src, count: 0, status: 'error', releaseDate: null, error: msg }
    }
  }

  async refreshAll(
    onProgress?: (msg: string) => void
  ): Promise<
    { source: string; count: number; status: string; releaseDate: string | null; error?: string }[]
  > {
    const sources = ['OFAC', 'EU', 'UK', 'UN', 'ISF']
    const results: {
      source: string
      count: number
      status: string
      releaseDate: string | null
      error?: string
    }[] = []
    for (const src of sources) {
      onProgress?.(`Refreshing ${src}...`)
      results.push(await this.refreshSource(src, onProgress))
    }
    return results
  }

  /**
   * Downloaded lists that hold no entries on this PC (all of them when the database could not be
   * opened). A search over a missing list finds nothing, which must never read as "clear".
   * SIC is kept by hand and may legitimately be empty, so it is not required.
   */
  missingLists(sources?: string[]): string[] {
    const required = ['OFAC', 'EU', 'UK', 'UN', 'ISF']
    const wanted = sources?.length
      ? required.filter((s) => sources.some((x) => x.toUpperCase() === s))
      : required
    if (!this.initialized) return wanted.length ? wanted : required
    return wanted.filter((s) => this.db.getEntityCount(s) === 0)
  }

  /** Why a screening cannot be trusted right now, or null when every needed list is loaded */
  screeningProblem(sources?: string[]): string | null {
    if (!this.initialized)
      return 'The sanctions lists could not be opened on this PC, so nothing was checked. Restart the app; if it persists, use Update Lists in Sanctions Search.'
    const missing = this.missingLists(sources)
    if (missing.length === 0) return null
    return `The ${missing.join(', ')} sanctions list${missing.length > 1 ? 's are' : ' is'} not loaded on this PC, so nothing was checked. Use Update Lists in Sanctions Search, then check again.`
  }

  getStatus(): { sources: (DataUpdate & { entityCount: number })[]; totalEntities: number } {
    const updates = this.db.getDataUpdates()
    const allSources = ['OFAC', 'EU', 'UK', 'UN', 'ISF', 'SIC']
    const sources = allSources.map((src) => {
      const update = updates.find((u) => u.source === src)
      return {
        source: src,
        updated_at: update?.updated_at || '',
        record_count: update?.record_count || 0,
        status: update?.status || 'never',
        release_date: update?.release_date || null,
        entityCount: this.db.getEntityCount(src)
      }
    })
    return { sources, totalEntities: this.db.getEntityCount() }
  }

  getSicEntities(): SanctionsEntity[] {
    return this.db.getSicEntities()
  }

  getSicEntity(id: number): SanctionsEntity | null {
    return this.db.getSicEntity(id)
  }

  addSicEntity(entity: Omit<SanctionsEntity, 'id'>): number {
    const id = this.db.insertSicEntity(entity)
    this.patchIndex(id, this.db.getSicEntity(id))
    return id
  }

  updateSicEntity(id: number, entity: Partial<SanctionsEntity>): void {
    this.db.updateSicEntity(id, entity)
    this.patchIndex(id, this.db.getSicEntity(id))
  }

  deleteSicEntity(id: number): void {
    this.db.deleteSicEntity(id)
    this.patchIndex(id, null)
  }

  importSicFromFile(filePath: string): { count: number } {
    const buffer = readFileSync(filePath)
    const parsed = parseSicExcel(buffer)
    this.db.clearEntitiesBySource('SIC')
    this.db.insertEntitiesBatch(parsed.entities)
    this.db.upsertDataUpdate('SIC', parsed.entities.length, 'success', null)
    this.buildIndex()
    return { count: parsed.entities.length }
  }

  private async fetchText(url: string): Promise<string> {
    const res = await download(url, FETCH_TIMEOUT)
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
    return await res.text()
  }

  private async fetchBuffer(url: string): Promise<Buffer> {
    const res = await download(url, FETCH_TIMEOUT)
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
    return Buffer.from(await res.arrayBuffer())
  }

  private async getIsfDownloadUrl(): Promise<string | null> {
    {
      const res = await download(DATA_SOURCES.ISF_PAGE, 30000)
      if (!res.ok) return null
      const html = await res.text()
      const match =
        html.match(/href=["'](https?:\/\/[^"']*?\.xlsx?)["']/i) ||
        html.match(/href=["']([^"']*?\.xlsx?)["']/i)
      if (match) {
        let url = match[1]
        if (url.startsWith('/')) url = 'https://isf.gov.lb' + url
        return url
      }
      return null
    }
  }

  private extractDateFromUrl(url: string): string | null {
    const match = url.match(/(\d{4})[-/](\d{1,2})/)
    return match ? `${match[1]}-${match[2].padStart(2, '0')}` : null
  }
}

function stripId(entity: SanctionsEntity): Omit<SanctionsEntity, 'id'> {
  const rest: SanctionsEntity = { ...entity }
  delete rest.id
  return rest
}

// Singleton instance
export const sanctionsService = new SanctionsService()
