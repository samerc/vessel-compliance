import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askedForVessel, docTypeApplies } from '../src/shared/entityTypes'
import { papersNameAsBroker } from '../src/shared/brokers'

test('the papers of a company, a person and a broker', () => {
  assert.equal(docTypeApplies('both', 'company'), true)
  assert.equal(docTypeApplies('both', 'person'), true)
  assert.equal(docTypeApplies('both', 'broker'), false)
  assert.equal(docTypeApplies('company', 'broker'), false)
  assert.equal(docTypeApplies('broker', 'broker'), true)
  assert.equal(docTypeApplies('broker', 'company'), false)
  assert.equal(docTypeApplies('person', 'company'), false)
  // An assured without a type counts as a company
  assert.equal(docTypeApplies('company', undefined), true)
})

test('a vessel never asks for the papers of its broker', () => {
  assert.equal(askedForVessel('broker', 'broker'), false)
  assert.equal(askedForVessel('both', 'broker'), false)
  assert.equal(askedForVessel('company', 'company'), true)
})

test('a policy names its customer as c/o unless its quotation says direct client', () => {
  const customer = { id: 'e1', name: 'Harbour Cover Ltd' }
  const q = { customerId: 'e1', coName: null, type: 'broker' }
  assert.equal(papersNameAsBroker(q, customer), true)
  assert.equal(papersNameAsBroker({ ...q, type: 'direct' }, customer), false)
  // Older quotations: a typed name, no type
  const typed = { customerId: null, coName: 'HARBOUR COVER LTD ', type: null }
  assert.equal(papersNameAsBroker(typed, customer), true)
  assert.equal(papersNameAsBroker({ ...typed, coName: 'Somebody else' }, customer), false)
  assert.equal(papersNameAsBroker({ ...q, customerId: 'e2' }, customer), false)
})
