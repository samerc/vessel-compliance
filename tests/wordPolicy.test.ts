import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkPapers,
  checkStateOf,
  checkStateText,
  isPolicyPaper,
  lineKey,
  policiesOf,
  twoAreaLists,
  type CheckLine,
  type WordFile
} from '../src/shared/wordPolicy'
import { compareClauses, compareMoney } from '../src/shared/wordQuotation'
import { rolesIn, sameRole } from '../src/shared/assuredAddress'
import { DEBIT, POLICY, QUOTATION } from './papers'

const file = (name: string, body: string): WordFile => ({
  name,
  path: name,
  modified: '2026-07-07T10:00:00.000Z',
  headers: 'CERTIFICATE P26200001',
  body
})
/** What the check tells, of a policy and its debit advice with some words changed */
function told(policy: [string, string][] = [], debit: [string, string][] = []): CheckLine[] {
  const change = (text: string, list: [string, string][]): string =>
    list.reduce((t, [from, to]) => {
      assert.ok(t.includes(from), `"${from}" is not in the paper`)
      return t.replace(from, to)
    }, text)
  const [p, d] = [change(POLICY, policy), change(DEBIT, debit)]
  const [mine] = policiesOf([
    file('P26200001 - Example Star.docx', p),
    file('P26200001 - Example Star - Debit Advice.docx', d)
  ])
  return [
    ...checkPapers(mine, 'EXAMPLE STAR'),
    ...compareMoney(p, d, QUOTATION),
    ...compareClauses(p, QUOTATION)
  ].filter((l) => l.level !== 'ok')
}

test('a policy that is right says nothing', () => assert.deepEqual(told(), []))

/** One mistake each, and the line that must tell it */
const MISTAKES: [string, [string, string], RegExp][] = [
  ['premium', ['Premium of US$58,500', 'Premium of US$58,000'], /^Premium$/],
  ['limit', ['US$50,000,000', 'US$5,000,000'], /^Limit of liability$/],
  ['amount in words', ['Fifty Million', 'Fifteen Million'], /^Amount in words$/],
  ['start', ['From\tJuly 11, 2026', 'From\tJuly 12, 2026'], /^Start of the period$/],
  ['end a year late', ['July 11, 2027', 'July 11, 2028'], /^Period$/],
  ['instalment date', ['October 11, 2026', 'November 11, 2026'], /^Dates of the instalments$/],
  ['number of instalments', ['in four', 'in three'], /^Number of instalments$/],
  ['non-refundable percent', ['25% of premium', '20% of premium'], /^Non-refundable part$/],
  ['country left out', ['Syria and ', ''], /^Excluded countries$/],
  ['another vessel', ['M/V EXAMPLE STAR', 'M/V OTHER STAR'], /essel name$/],
  ['another role', ['“as Managers”', '“as Operators”'], /^Insured$/],
  ['4/4ths', ['4/4ths', '3/4ths'], /^Conditions: other figures$/],
  ['another risk', ['Pollution of the sea', 'Passengers'], /^Conditions: /],
  ['exclusion to extension', ['Barratry Exclusion', 'Barratry Extension'], /changes the meaning$/],
  ['a "no" left out', ['Warranted no hot', 'Warranted hot'], /changes the meaning$/],
  ['a "not" more', ['is ISM compliant', 'is not ISM compliant'], /changes the meaning$/],
  ['days of a warranty', ['within 30 days', 'within 60 days'], /^Warranties: other figures$/],
  ['deductible', ['US$17,500', 'US$7,500'], /^Deductibles: other figures$/],
  ['a word of a deductible', ['steel and bagged', 'steel'], /^Small differences/],
  [
    'clause left out',
    ['\tInstitute Cyber Attack Exclusion Clause LMA5403 dated 11/11/2019.\n', ''],
    /^Conditions: left out$/
  ],
  ['two lists of areas', ['Black Sea', 'JWLA033 JWLA035 Black Sea'], /^List of areas/]
]
for (const [name, change, label] of MISTAKES)
  test(`found on the policy: ${name}`, () => {
    const lines = told([change])
    assert.ok(
      lines.some((l) => label.test(l.label)),
      `told only: ${lines.map((l) => l.label).join(', ') || 'nothing'}`
    )
  })

const ON_ADVICE: [string, [string, string], RegExp][] = [
  ['policy number', ['P26200001', 'P26200010'], /^Policy number$/],
  ['vessel', ['EXAMPLE STAR', 'EXAMPLE STAIR'], /^Vessel name$/],
  ['instalment amount', ['US$14,625', 'US$14,652'], /^Total of the instalments$/],
  ['period', ['July 11, 2027', 'July 11, 2028'], /^Period$/],
  ['non-refundable part', ['25% of premium is', '20% of premium is'], /^Non-refundable part$/]
]
for (const [name, change, label] of ON_ADVICE)
  test(`found on the debit advice: ${name}`, () =>
    assert.ok(told([], [change]).some((l) => label.test(l.label) && l.where === 'Debit Advice')))

test('roles written together or with another apostrophe', () => {
  assert.deepEqual(rolesIn('Financial and Commercial Managers'), [
    'Financial Managers',
    'Commercial Managers'
  ])
  assert.deepEqual(rolesIn('Managers / Operators'), ['Managers', 'Operators'])
  assert.deepEqual(rolesIn('Registered Owner and Manager'), ['Registered Owner', 'Manager'])
  assert.ok(sameRole('Charterer’s Brokers', "Charterer's Brokers"))
  assert.ok(!sameRole('Managers', 'Owners'))
})

test('one list of areas', () => {
  assert.equal(twoAreaLists('JWLA033 and again JWLA-033, JWLA 33'), '')
  assert.equal(twoAreaLists('JWLA035 ... JWLA033'), 'JWLA033 and JWLA035')
})

test('where a check stands', () => {
  const name = 'P26200001 - Example Star.docx'
  const wrong: CheckLine = {
    level: 'diff',
    group: 'money',
    label: 'Premium',
    where: 'Policy',
    says: '1',
    expected: '2'
  }
  const check = {
    policyNumber: 'P26200001',
    files: [{ name, modified: '2026-07-07T10:00:00.000Z' }],
    lines: [wrong],
    accepted: [] as string[],
    checkedBy: 'someone',
    checkedAt: '2026-07-07 13:00'
  }
  const paper = (modified: string): { name: string; modified: string }[] => [{ name, modified }]
  const same = paper('2026-07-07T10:00:00.000Z')
  const state = (...a: Parameters<typeof checkStateOf>): string => checkStateOf(...a).state
  assert.equal(state('P26200001', same, []), 'never')
  assert.equal(state('P26200001', same, [check]), 'open')
  assert.equal(state('P26200001', same, [{ ...check, accepted: [lineKey(wrong)] }]), 'ok')
  assert.equal(state('P26200001', paper('2026-07-08T10:00:00.000Z'), [check]), 'changed')
  assert.equal(state('P26200001', same, [{ ...check, policyNumber: 'P2621' }]), 'never')
  assert.equal(state('P26210001', same, [{ ...check, policyNumber: 'P2621' }]), 'changed')
  assert.equal(
    checkStateText(checkStateOf('P26200001', same, [check])),
    '1 thing left to correct from the check on 07/07/2026 by someone'
  )
})

test('the policy itself, by its file name', () => {
  assert.ok(isPolicyPaper('P26200001 - Example Star.docx'))
  for (const n of ['Debit Advice', 'End.1 New name', 'BBC', 'MLC 2.5.2', 'Endorsement 2'])
    assert.ok(!isPolicyPaper(`P26200001 - Example Star - ${n}.docx`), n)
  // A name that only begins like one
  assert.ok(isPolicyPaper('P26200001 - Endeavour.docx'))
})

test('the same clause written another way is not a difference', () => {
  const said = (policy: string, quotation: string): CheckLine[] =>
    compareClauses(`CONDITIONS\t${policy}`, `Conditions\t${quotation}`).filter(
      (l) => l.level !== 'ok'
    )
  const clause = 'General Average Absorption Clause up to US$200,000 any one accident'
  assert.deepEqual(said(clause, `Including ${clause.replace('US$', 'USD ')}:`), [])
  assert.match(said(clause, `Excluding ${clause}`)[0].label, /changes the meaning$/)
  const strikes = 'Claims arising from strikes, labour disputes and organised riots of the crew'
  assert.deepEqual(
    said(strikes, strikes.replace('labour', 'labor').replace('organised', 'organized')),
    []
  )
  const [small] = said(strikes, strikes.replace('riots', 'protests'))
  assert.equal(small.label, 'Small differences in the words')
  assert.match(small.says, /“riots”$/)
  assert.equal(small.expected, '“protests”')
})
