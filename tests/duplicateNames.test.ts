import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wholeNameKey } from '../src/shared/duplicateNames'

const same = (a: string, b: string): boolean => wholeNameKey(a) === wholeNameKey(b)

test('one name written two ways is the same name', () => {
  assert.ok(same('Blue Sample Co. Ltd.', 'BLUE  SAMPLE COMPANY LIMITED'))
  assert.ok(same('Sample Shipping S.A.', 'Sample Shipping S.A'))
  assert.ok(same('Far Sample Inc.', 'Farsample Inc\t'))
})

test('look-alikes are not', () => {
  assert.ok(!same('Sample Group Ltd.', 'Sample Maritime Shipping Ltd.'))
  assert.ok(!same('Sample Maritime Co', 'Sample Marine Co.'))
})
