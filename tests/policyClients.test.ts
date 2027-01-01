import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clientFolderNames, firstOfEach, plainName } from '../src/shared/policyClients'

test('the client folders above the folder of a vessel', () => {
  const names = (folder: string | null): string[] => clientFolderNames(folder, 'C:\\Files')
  assert.deepEqual(names('C:\\Files\\Client\\Sample'), ['Client'])
  assert.deepEqual(names('c:\\files\\Client\\Fleet\\Sample'), ['Fleet', 'Client'])
  // A client that files by year first
  assert.deepEqual(names('C:\\Files\\Client\\2026\\Sample'), ['Client'])
  assert.deepEqual(names('C:\\Files\\Sample'), [])
  assert.deepEqual(names('D:\\Other\\Client\\Sample'), [])
  assert.deepEqual(names(null), [])
  assert.deepEqual(clientFolderNames('C:\\Files\\Client\\Sample', null), [])
})

test('a company is suggested once, whatever its punctuation', () => {
  assert.equal(plainName('Sample Shipping Co. Ltd.'), plainName('SAMPLE SHIPPING CO LTD'))
  assert.equal(plainName('.-'), '')
  const s = (entityId: string, why: string): never =>
    ({ entityId, name: entityId, type: 'direct', why }) as never
  assert.deepEqual(
    firstOfEach([s('a', 'policy'), s('a', 'folder'), s('b', 'owner'), s('c', ''), s('d', '')]).map(
      (x: { entityId: string; why: string }) => x.entityId + x.why
    ),
    ['apolicy', 'bowner', 'c']
  )
})
