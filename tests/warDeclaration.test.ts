import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  declarationOfPeriod,
  earlierReferences,
  waitsForDeclaration,
  type WarDeclaration
} from '../src/shared/warDeclaration'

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

test('a policy of the vessel shows the declaration of its own period', () => {
  const made = (id: string, fromDate: string, toDate: string): WarDeclaration =>
    ({ id, status: 'active', content: { fromDate, toDate } }) as WarDeclaration
  const list = [made('old', '2025-06-01', '2026-06-01'), made('new', '2026-06-01', '2027-06-01')]
  const of = (from: string, to: string, cancelled = false): string | undefined =>
    declarationOfPeriod(list, { from, to, cancelled })?.id
  assert.equal(of('2026-06-01', '2027-06-01'), 'new')
  assert.equal(of('2025-06-02', '2026-06-01'), 'old')
  assert.equal(of('2027-06-01', '2028-06-01'), undefined)
  // Cancelled: the declaration of the policy that follows is not its own
  assert.equal(of('2026-05-20', '2027-05-20', true), undefined)
})
