import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roleGroupsFor, roleGroupsOf } from '../src/shared/roleGroups'

test('a role typed freely falls in its group', () => {
  const is = (role: string, ...groups: string[]): void =>
    assert.deepEqual(roleGroupsOf(role), groups, role)
  is('Registered Owners', 'owner')
  is('Technical/ISM/Crew Managers', 'manager')
  is('Registered Management', 'manager')
  is('Operational Manager', 'manager')
  is('Operators Managers', 'manager', 'operator')
  is('Bareboat Charterers & Managers', 'manager', 'charterer')
  is('Charterer’s Brokers', 'other')
  is("Charterers' Brokers", 'other')
  is('Chartering Brokers', 'other')
  is('Co-Assured', 'coassured')
  is('Joint Assured', 'coassured')
  is('c/o', 'careof')
  is('Mortgagee', 'other')
  is('Beneficial Owners', 'other')
})

test('a company has its groups once, UBO last', () => {
  assert.deepEqual(roleGroupsFor(['Operators', 'Registered Owners', 'Operators'], true), [
    'owner',
    'operator',
    'ubo'
  ])
  assert.deepEqual(roleGroupsFor([], false), [])
})
