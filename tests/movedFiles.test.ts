import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import {
  FolderFinder,
  identity,
  placesIn,
  traceMoves,
  type PathForms,
  type SavedId,
  type Traced
} from '../src/main/movedFiles'
import { chainOf, commonFolder, isWithin, movedPath, pathKey } from '../src/shared/movedFiles'

test('a path in a folder', () => {
  assert.equal(isWithin('C:\\Files\\ABC\\a.pdf', 'c:/files/abc/'), true)
  assert.equal(isWithin('C:\\Files\\ABC 2\\a.pdf', 'C:\\Files\\ABC'), false)
  assert.equal(pathKey('\\\\Server\\Share\\A\\'), '\\\\server\\share\\a')
  assert.equal(
    movedPath('C:/Files/ABC//2026/a_b.pdf', 'C:\\Files\\abc', 'C:\\Files\\New\\'),
    'C:\\Files\\New\\2026\\a_b.pdf'
  )
  assert.deepEqual(chainOf('C:\\Files\\A\\B\\c.pdf', 'C:\\Files'), [
    'C:\\Files\\A',
    'C:\\Files\\A\\B',
    'C:\\Files\\A\\B\\c.pdf'
  ])
  assert.deepEqual(chainOf('D:\\A\\c.pdf', 'C:\\Files'), [])
  assert.equal(commonFolder(['C:\\A\\B\\1.pdf', 'C:\\a\\C\\2.pdf']), 'C:\\A')
})

/** An office folder of its own; `look` = the vessel is opened, `save` = and its IDs are kept */
function office(files: string[]): {
  at: (p: string) => string
  saved: Map<string, SavedId>
  make: (...list: string[]) => void
  look: (list?: string[]) => Promise<Traced>
  save: () => Promise<void>
  forms: PathForms
  end: () => void
} {
  const root = mkdtempSync(join(tmpdir(), 'vc-moved-'))
  const at = (p: string): string => join(root, p)
  const forms: PathForms = { root, local: (p) => p, stored: (p) => p }
  const saved = new Map<string, SavedId>()
  const make = (...list: string[]): void => {
    for (const f of list) {
      mkdirSync(dirname(at(f)), { recursive: true })
      writeFileSync(at(f), f)
    }
  }
  make(...files)
  const look = (list = files): Promise<Traced> =>
    traceMoves(list.map(at), forms, saved, new FolderFinder())
  const save = async (): Promise<void> => {
    for (const t of (await look()).there) saved.set(pathKey(t.path), { id: t.id, lost: false })
  }
  return {
    at,
    saved,
    make,
    look,
    save,
    forms,
    end: () => rmSync(root, { recursive: true, force: true })
  }
}
const short = (o: { at: (p: string) => string }, r: Traced): string[] =>
  r.moves.map((m) => `${m.from.slice(o.at('').length + 1)}>${m.to.slice(o.at('').length + 1)}`)
const win = (s: string): string => s.replace(/\//g, '\\')
const FILES = ['Client/ABC/2026/Documents/class.pdf', 'Client/ABC/2026/Documents/reg.pdf']

test('a folder renamed or moved is found by its ID', async () => {
  const o = office([...FILES, 'Other/X/2026/x.pdf', 'Client/ABC 2/2026/y.pdf'])
  try {
    await o.save()
    renameSync(o.at('Client/ABC'), o.at('Client/MV ABC'))
    assert.deepEqual(short(o, await o.look()), [win('Client/ABC>Client/MV ABC')])
    renameSync(o.at('Client/MV ABC'), o.at('Other/ABC new'))
    const r = await o.look()
    assert.deepEqual(short(o, r), [win('Client/ABC>Other/ABC new')])
    assert.equal(r.moves[0].whole, true)
    // The client's own folder is gone too: the vessel's is still found
    rmSync(o.at('Client'), { recursive: true })
    assert.deepEqual(short(o, await o.look(FILES)), [win('Client/ABC>Other/ABC new')])
  } finally {
    o.end()
  }
})

test('a folder moved right after a search that found nothing', async () => {
  const o = office([...FILES, 'Other/X/2026/x.pdf'])
  const finder = new FolderFinder()
  const look = (): Promise<Traced> =>
    traceMoves([...FILES, 'Other/X/2026/x.pdf'].map(o.at), o.forms, o.saved, finder)
  try {
    await o.save()
    rmSync(o.at('Other/X'), { recursive: true })
    assert.ok((await look()).lost.includes(pathKey(o.at('Other/X'))))
    renameSync(o.at('Client'), o.at('Client Ltd'))
    assert.deepEqual(short(o, await look()), ['Client>Client Ltd'])
  } finally {
    o.end()
  }
})

test('the client above it renamed: one move for all in it', async () => {
  const o = office([...FILES, 'Client/Fleet/Z/2026/z.pdf'])
  try {
    await o.save()
    renameSync(o.at('Client'), o.at('Client Ltd'))
    assert.deepEqual(short(o, await o.look()), ['Client>Client Ltd'])
  } finally {
    o.end()
  }
})

test('the old folder was made again: only what went along', async () => {
  const o = office(FILES)
  try {
    await o.save()
    renameSync(o.at('Client/ABC'), o.at('Client/Old ABC'))
    o.make('Client/ABC/2026/Documents/reg.pdf')
    const r = await o.look()
    assert.deepEqual(short(o, r), [win('Client/ABC>Client/Old ABC')])
    assert.equal(r.moves[0].whole, false)
    assert.deepEqual(r.gone, [o.at(FILES[0])])
  } finally {
    o.end()
  }
})

test('a file moved or renamed inside the vessel folder', async () => {
  const o = office([...FILES, 'Client/ABC/2025/class.pdf'])
  try {
    await o.save()
    mkdirSync(o.at('Client/ABC/2026/Certificates'))
    renameSync(o.at(FILES[0]), o.at('Client/ABC/2026/Certificates/class 2026.pdf'))
    assert.deepEqual(short(o, await o.look()), [
      win(`${FILES[0]}>Client/ABC/2026/Certificates/class 2026.pdf`)
    ])
  } finally {
    o.end()
  }
})

test('a copy is another folder: not corrected by itself, but its files are found', async () => {
  const o = office(FILES)
  try {
    await o.save()
    cpSync(o.at('Client/ABC'), o.at('Client/Copy'), { recursive: true })
    rmSync(o.at('Client/ABC'), { recursive: true })
    const r = await o.look()
    assert.deepEqual(r.moves, [])
    assert.ok(r.lost.includes(pathKey(o.at('Client/ABC'))))
    assert.equal(r.gone.length, 2)
    const places = await placesIn(r.gone, o.at('Client/Copy'), o.forms, o.at('Client/ABC'))
    assert.deepEqual(places.map((p) => p.to).sort(), [
      o.at('Client/Copy/2026/Documents/class.pdf'),
      o.at('Client/Copy/2026/Documents/reg.pdf')
    ])
    // Two files with the name: nobody guesses
    o.make('Client/Else/a/class.pdf', 'Client/Else/b/class.pdf', 'Client/Else/b/reg.pdf')
    const other = await placesIn(r.gone, o.at('Client/Else'), o.forms)
    assert.deepEqual(
      other.map((p) => p.to),
      [o.at('Client/Else/b/reg.pdf')]
    )
  } finally {
    o.end()
  }
})

test('a folder closed to the user: nothing is taken as lost, and a pause before the next search', async () => {
  const o = office([...FILES, 'Closed/x.pdf'])
  const outside = mkdtempSync(join(tmpdir(), 'vc-outside-'))
  const finder = new FolderFinder()
  const user = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
  const look = (): Promise<Traced> => traceMoves(FILES.map(o.at), o.forms, o.saved, finder)
  try {
    await o.save()
    execFileSync('icacls', [o.at('Closed'), '/deny', `${user}:(RD)`])
    renameSync(o.at('Client/ABC'), join(outside, 'ABC'))
    assert.deepEqual((await look()).lost, [])
    renameSync(join(outside, 'ABC'), o.at('Back'))
    const paused = await look()
    assert.deepEqual([paused.moves, paused.lost], [[], []])
    finder.forget()
    assert.deepEqual(short(o, await look()), [win('Client/ABC>Back')])
  } finally {
    execFileSync('icacls', [o.at('Closed'), '/remove:d', user])
    rmSync(outside, { recursive: true, force: true })
    o.end()
  }
})

test('never seen before: nothing is searched, a folder that answers nothing is not gone', async () => {
  const o = office(FILES)
  try {
    rmSync(o.at('Client/ABC'), { recursive: true })
    const r = await o.look()
    assert.deepEqual([r.moves, r.lost], [[], []])
    assert.equal((await identity('\\\\localhost\\no-such-share-vc\\a')).state !== 'there', true)
  } finally {
    o.end()
  }
})

test('by the network name of the same folder', async () => {
  const o = office(FILES)
  const unc = (p: string): string => p.replace(/^([a-z]):/i, '\\\\localhost\\$1$')
  const forms: PathForms = {
    root: o.forms.root,
    local: unc,
    stored: (p) => p.replace(/^\\\\localhost\\([a-z])\$/i, '$1:')
  }
  try {
    if ((await identity(unc(o.at('Client')))).state !== 'there') return
    await o.save()
    renameSync(o.at('Client/ABC'), o.at('Client/MV ABC'))
    const r = await traceMoves(FILES.map(o.at), forms, o.saved, new FolderFinder())
    assert.deepEqual(short(o, r), [win('Client/ABC>Client/MV ABC')])
  } finally {
    o.end()
  }
})
