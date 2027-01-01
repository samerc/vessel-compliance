import { access, readdir, stat } from 'fs/promises'
import { join, normalize, parse } from 'path'
import type { WordFile, WordPaper, WordPolicyFolder } from '../shared/wordPolicy'
import { isDraftNumber, isWordFile, numberInName } from '../shared/wordPolicy'
import { yearFoldersOf } from './policyFolder'
import { forkWorker } from './workerProcess'
import type { WordText } from './workers/wordReader'

/**
 * The policies written by hand in Word, where the office keeps them: {vessel}\{year}, beside the
 * PDF and Documents folders. They are only read, never changed.
 */

/** Older years are signed long ago */
const YEARS = 2
const MAX_FILES = 40

/** Servers and drives that gave no answer, until when they are not asked again */
const away = new Map<string, number>()
const asked = new Map<string, Promise<boolean>>()

/**
 * Whether the folder is there, without waiting long: a server that is off answers after half a
 * minute, and existsSync would stop the whole app for that time. It is left alone for a minute then.
 */
export async function folderAnswers(folder: string, ms = 3000): Promise<boolean> {
  const root = parse(folder).root.toLowerCase()
  if ((away.get(root) || 0) > Date.now()) return false
  // One question at a time for a folder: each one holds a thread until the server answers
  const question =
    asked.get(folder) ||
    access(folder)
      .then(
        () => true,
        () => false
      )
      .finally(() => asked.delete(folder))
  asked.set(folder, question)
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), ms)
  })
  const answer = await Promise.race([question, late])
  clearTimeout(timer)
  if (answer === null) away.set(root, Date.now() + 60_000)
  return answer === true
}

/** The papers in the vessel's two newest years, the last saved first */
export async function listWordPapers(
  vesselFolder: string
): Promise<Required<Pick<WordPolicyFolder, 'papers' | 'looked' | 'others'>>> {
  const entries = await readdir(vesselFolder, { withFileTypes: true })
  const years = yearFoldersOf(vesselFolder)
  const newest = [...new Set(years.map((y) => y.year))].slice(0, YEARS)
  const folders = years.filter((y) => newest.includes(y.year))
  // Filed by year first ({client}\2026\{vessel}): the vessel's folder is one of them already
  if (!years.some((y) => y.dir === normalize(vesselFolder)))
    folders.unshift({ name: '', year: 0, dir: vesselFolder })
  const found = await Promise.all(
    folders.map(async ({ name: folder, dir }) => {
      const files = folder ? await readdir(dir, { withFileTypes: true }) : entries
      return Promise.all(
        files
          .filter((f) => f.isFile() && isWordFile(f.name))
          .map(async (f) => {
            const path = join(dir, f.name)
            const modified = (await stat(path)).mtime.toISOString()
            return { name: f.name, path, folder, modified, number: numberInName(f.name) }
          })
      )
    })
  )
  const all = found.flat().sort((a, b) => b.modified.localeCompare(a.modified))
  // Drafts share their unfinished number: an older year's are another policy
  const own = (p: WordPaper): boolean =>
    !isDraftNumber(p.number) || p.folder === all.find((x) => x.number === p.number)!.folder
  return {
    papers: all.filter((p) => p.number && own(p)),
    looked: folders.map((f) => f.name),
    others: all.filter((p) => !p.number).map((p) => p.name)
  }
}

export function readWordTexts(sources: (string | Uint8Array)[]): Promise<WordText[]> {
  return new Promise((resolve, reject) => {
    const child = forkWorker('wordReader.js', 'Word reader')
    const end = (run: () => void): void => {
      clearTimeout(timer)
      run()
      child.kill()
    }
    const timer = setTimeout(
      () => end(() => reject(new Error('Reading the Word files took too long'))),
      40_000
    )
    child.stderr?.on('data', (d: Buffer) => console.error('[word reader]', d.toString()))
    child.once('message', (texts: WordText[]) => end(() => resolve(texts)))
    child.once('exit', () => end(() => reject(new Error('The Word files could not be read'))))
    child.postMessage({ sources })
  })
}

/** What a policy's papers say, and the ones that could not be read */
export async function readWordPapers(
  papers: WordPaper[]
): Promise<{ files: WordFile[]; failed: string[] }> {
  if (papers.length > MAX_FILES) throw new Error('There are too many files with this number')
  const texts = await readWordTexts(papers.map((p) => p.path))
  const files: WordFile[] = []
  const failed: string[] = []
  papers.forEach((p, i) => {
    const t = texts[i]
    if ('error' in t) failed.push(p.name)
    else files.push({ name: p.name, path: p.path, modified: p.modified, ...t })
  })
  return { files, failed }
}
