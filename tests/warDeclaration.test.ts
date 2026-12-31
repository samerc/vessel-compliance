import assert from 'node:assert/strict'
import { test } from 'node:test'
import { earlierReferences, waitsForDeclaration } from '../src/shared/warDeclaration'

test('a war policy waits for the approval of its declaration', () => {
  assert.ok(waitsForDeclaration('POL-DRAFT-W-0001', null))
  assert.ok(waitsForDeclaration('POL-DRAFT-W-0001', { approvedOn: null }))
  assert.ok(waitsForDeclaration('W26210001', { approvedOn: null }))
  assert.ok(!waitsForDeclaration('POL-DRAFT-W-0001', { approvedOn: '2026-12-31' }))
  // Numbered before the app kept declarations
  assert.ok(!waitsForDeclaration('W26210001', null))
})

test('the references of the last year that has some are proposed', () => {
  const settings = { '2024': { umr: 'OLD' }, '2026': { umr: 'U26', amlinRef: 'A26' }, '2028': {} }
  assert.equal(earlierReferences(settings, '2027')?.umr, 'U26')
  assert.equal(earlierReferences(settings, '2029')?.year, '2026')
  assert.equal(earlierReferences(settings, '2026')?.year, '2024')
  assert.equal(earlierReferences(settings, '2023'), null)
  assert.equal(earlierReferences(settings, ''), null)
})
