import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { documentsFolderFor, yearsToAsk } from '../src/main/documentsFolder'
import { findYearFolder, prepareYearFolder } from '../src/main/policyFolder'
import {
  folderNumbers,
  holdsPolicy,
  vesselFolderAbove,
  walkForVessels
} from '../src/main/vesselFolders'

const at = (...parts: string[]): string => join('C:\\Files', ...parts)

test('the folder of the vessel above its documents', () => {
  const above = (...parts: string[]): string | null => vesselFolderAbove(at(...parts), 'SAMPLE')
  assert.equal(above('Client', 'Sample', '2026', 'Documents'), at('Client', 'Sample'))
  // A folder with its name inside its year
  assert.equal(above('Client', 'Sample', '2026', 'Documents', 'Sample'), at('Client', 'Sample'))
  // A copy in the Documents folder of the vessel
  assert.equal(above('Client', 'Sample', 'Documents', 'Sample'), at('Client', 'Sample'))
  // A client with the vessel's name
  assert.equal(above('Sample', 'MV Sample', '2026', 'Documents'), at('Sample', 'MV Sample'))
  assert.equal(above('Client', 'Other', '2026'), null)
})

test('a folder is sure when the policy of today is in it', async () => {
  const policy = (number: string, code: string, end: string, active = true): never =>
    ({ number, code, end, active }) as never
  const numbers = folderNumbers([
    policy('P25990001', 'P', '2026-12-18'),
    policy('P 26990002', 'P', '2027-12-18'),
    policy('H26990003', 'H', '2028-01-01'),
    policy('P24990004', 'P', '2029-01-01', false)
  ])
  assert.deepEqual(numbers, ['P26990002'])
  // Without an active one, its last
  assert.deepEqual(folderNumbers([policy('H24990005', 'H', '2025-01-01', false)]), ['H24990005'])
  const root = mkdtempSync(join(tmpdir(), 'vc-proof-'))
  try {
    for (const d of ['Old/2025', 'New/2026/PDF', 'Deep/2026/a/b'])
      mkdirSync(join(root, d), { recursive: true })
    writeFileSync(join(root, 'Old/2025/P25990001 - Sample.doc'), '')
    // A longer number is another one
    writeFileSync(join(root, 'Old/2025/P269900021 - Sample.doc'), '')
    writeFileSync(join(root, 'New/2026/PDF/P-26990002 - Sample.pdf'), '')
    writeFileSync(join(root, 'Deep/2026/a/b/P26990002.pdf'), '')
    assert.equal(await holdsPolicy(join(root, 'Old'), numbers), false)
    assert.equal(await holdsPolicy(join(root, 'New'), numbers), true)
    assert.equal(await holdsPolicy(join(root, 'Deep'), numbers), false)
    assert.equal(await holdsPolicy(join(root, 'Gone'), numbers), false)
    assert.equal(await holdsPolicy(join(root, 'New'), []), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the share is looked through once for many vessels', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vc-folders-'))
  try {
    for (const d of [
      'Client A/Alpha/2026/Documents/Beta',
      'Client A/Fleet/MV Beta/2026',
      'Client B/Alpha/2024'
    ])
      mkdirSync(join(root, d), { recursive: true })
    const { found, complete } = await walkForVessels(['ALPHA', 'BETA', 'GAMMA'], root)
    assert.equal(complete, true)
    assert.deepEqual(found.get('ALPHA')?.sort(), [
      join(root, 'Client A', 'Alpha'),
      join(root, 'Client B', 'Alpha')
    ])
    // Not the one inside another vessel's folder
    assert.deepEqual(found.get('BETA'), [join(root, 'Client A', 'Fleet', 'MV Beta')])
    assert.equal(found.has('GAMMA'), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a client filed by year first keeps its layout', () => {
  const root = mkdtempSync(join(tmpdir(), 'vc-years-'))
  const dir = (...parts: string[]): string => join(root, ...parts)
  try {
    for (const d of ['First/2025/Alpha/2024', 'First/2026/Alpha/Documents', 'Usual/Beta/2026'])
      mkdirSync(dir(d), { recursive: true })
    const alpha = dir('First', '2026', 'Alpha')
    assert.deepEqual(findYearFolder(alpha, 2026), { folder: alpha, exists: true })
    assert.deepEqual(yearsToAsk(alpha, 2027, '2026-12-20'), [2026, 2027])
    assert.equal(prepareYearFolder(alpha, 2027), dir('First', '2027', 'Alpha'))
    assert.equal(findYearFolder(alpha, 2027).exists, true)
    assert.equal(yearsToAsk(alpha, 2027, '2026-12-20'), null)
    assert.equal(
      documentsFolderFor(join(alpha, 'Documents'), 2027),
      dir('First', '2027', 'Alpha', 'Documents')
    )
    // The usual layout, and a folder in a year folder with years of its own
    assert.equal(findYearFolder(dir('Usual', 'Beta'), 2027).folder, dir('Usual', 'Beta', '2027'))
    assert.equal(
      findYearFolder(dir('First', '2025', 'Alpha'), 2025).folder,
      dir('First', '2025', 'Alpha', '2025')
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
