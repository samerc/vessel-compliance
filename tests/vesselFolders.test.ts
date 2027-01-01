import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { vesselFolderAbove, walkForVessels } from '../src/main/vesselFolders'

const at = (...parts: string[]): string => join('C:\\Files', ...parts)

test('the folder of the vessel above its documents', () => {
  const above = (...parts: string[]): string | null => vesselFolderAbove(at(...parts), 'SAMPLE')
  assert.equal(above('Client', 'Sample', '2026', 'Documents'), at('Client', 'Sample'))
  // A folder with its name inside its year
  assert.equal(above('Client', 'Sample', '2026', 'Documents', 'Sample'), at('Client', 'Sample'))
  // A client with the vessel's name
  assert.equal(above('Sample', 'MV Sample', '2026', 'Documents'), at('Sample', 'MV Sample'))
  assert.equal(above('Client', 'Other', '2026'), null)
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
