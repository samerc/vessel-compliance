import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askedForVessel, docTypeApplies } from '../src/shared/entityTypes'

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
