import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressesIn } from '../src/shared/policyAddresses'
import type { WordFile } from '../src/shared/wordPolicy'
import { DEBIT, POLICY } from './papers'

const withAddresses = (street: string): string =>
  POLICY.replace(
    '\t“as Registered Owners”\n',
    `\t“as Registered Owners”\n\t${street}\n\tExample City, Panama\n`
  )
const file = (
  body: string,
  name = 'P26200001 - Example Star.doc',
  number = 'P26200001'
): WordFile => ({
  name,
  path: name,
  modified: '2026-07-07T10:00:00.000Z',
  headers: `CERTIFICATE ${number}`,
  body
})
const OWNER = { id: 'o', name: 'EXAMPLE SHIPPING CO.' }
const MANAGER = { id: 'm', name: 'Sample Marine Limited' }

test('the address under a company of the policy', () => {
  const found = addressesIn([file(withAddresses('12 Sample Street'))], 'Example Star', [
    OWNER,
    MANAGER
  ])
  assert.deepEqual(found, [
    {
      entityId: 'o',
      address: '12 Sample Street, Example City, Panama',
      paper: 'P26200001 - Example Star.doc'
    }
  ])
})

test('two policies that differ give both, the same one once', () => {
  const found = addressesIn(
    [
      file(withAddresses('12 Sample Street')),
      file(withAddresses('12, Sample Street')),
      file(withAddresses('99 Other Road'), 'older.doc')
    ],
    'EXAMPLE STAR',
    [OWNER]
  )
  assert.deepEqual(
    found.map((f) => f.address.split(',')[0]),
    ['12 Sample Street', '99 Other Road']
  )
})

test('nothing from another vessel, a draft, an advice or a name that looks like it', () => {
  const body = withAddresses('12 Sample Street')
  assert.deepEqual(addressesIn([file(body)], 'EXAMPLE STAR II', [OWNER]), [])
  assert.deepEqual(addressesIn([file(body, 'd.doc', 'P2620')], 'EXAMPLE STAR', [OWNER]), [])
  assert.deepEqual(addressesIn([file(DEBIT)], 'EXAMPLE STAR', [OWNER]), [])
  assert.deepEqual(
    addressesIn([file(body)], 'EXAMPLE STAR', [{ id: 'x', name: 'Examples Shipping Company' }]),
    []
  )
})
