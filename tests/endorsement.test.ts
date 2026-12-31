import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changesAdvice, type EndorsementPage } from '../src/shared/endorsementPage'

const page = (p: Partial<EndorsementPage>): EndorsementPage =>
  ({ fields: {}, ends: [], starts: [], ...p }) as EndorsementPage
const company = { name: 'Example Shipping Ltd', role: 'Owners', address: '' }

test('the relative Debit Advice is named only when what is printed on it changes', () => {
  assert.ok(changesAdvice(page({ fields: { name: 'NEW STAR' } })))
  assert.ok(changesAdvice(page({ starts: [company] })))
  assert.ok(changesAdvice(page({ ends: [company] })))
  assert.ok(changesAdvice(page({ cancel: 'cover' })))
  assert.ok(changesAdvice(page({ fields: { name: 'NEW STAR', flag: 'Panama' } })))
  for (const key of ['flag', 'grossTonnage', 'builtYear', 'classification', 'callSign'] as const)
    assert.ok(!changesAdvice(page({ fields: { [key]: '1' } })), key)
  assert.ok(!changesAdvice(page({ fields: { name: ' ' }, sections: { conditions: '<p>x</p>' } })))
})
