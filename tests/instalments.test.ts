import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SalePolicy } from '../src/shared/types'
import { commissionOf, premiumProblem } from '../src/shared/endorsementPage'
import {
  creditFor,
  creditInNotes,
  instalmentsOf,
  returnFor,
  returnNote,
  type PolicyChoice
} from '../src/renderer/src/utils/cancellationChoice'
import {
  creditPayments,
  newPremium,
  premiumDraftOf,
  premiumOf
} from '../src/renderer/src/utils/endorsementPremium'
import { calcProRataPremium } from '../src/renderer/src/utils/premiumCalc'

const policy = {
  vesselPolicyId: 'x',
  policyDocId: null,
  inceptionDate: '2026-03-01',
  expiryDate: '2027-03-01',
  premium: 36500,
  commissionRates: []
} as unknown as SalePolicy
const choice = (n: number, p = policy): PolicyChoice => ({
  action: 'quiet',
  reclaim: false,
  refundNR: false,
  reclaimBasis: 'onRisk',
  commission: '15',
  ncb: { type: 'pct', value: '' },
  upcc: { type: 'pct', value: '' },
  premiumIsBefore: false,
  instalments: instalmentsOf(p, n)
})
const start = {
  currency: 'USD',
  commission: 15,
  broker: null,
  direct: false,
  ncb: null,
  dueDates: [],
  bankId: null,
  bank: ''
}

test('a return premium is credited as the Pro-Rata calculator splits it', () => {
  const c = choice(4)
  const res = returnFor(policy, c, '2026-10-18', '12:00')!
  const back = creditFor(policy, c, res)!
  assert.deepEqual(back.instalments, [
    { date: '', amount: 4225 },
    { date: '', amount: 9125 }
  ])
  const calc = calcProRataPremium(133.5, 36500, 365, 4, 15)
  assert.deepEqual(
    back.instalments.map((i) => i.amount),
    calc.rows.map((r) => r.premium)
  )
  const draft = {
    ...newPremium(start),
    isReturn: true,
    amount: back.amount,
    payments: back.instalments,
    of: back.of
  }
  const p = premiumOf(draft, null, '')
  assert.deepEqual(
    p.instalments.map((i) => i.no),
    [3, 4]
  )
  assert.equal(premiumProblem(p), '')
  assert.deepEqual(
    commissionOf(p).parts,
    calc.rows.map((r) => r.commission)
  )
  // Opened again
  assert.deepEqual(premiumOf(premiumDraftOf(p, null), null, ''), p)
})

test('without the number of instalments it is credited as a whole', () => {
  const c = choice(0)
  const back = creditFor(policy, c, returnFor(policy, c, '2026-10-18', '12:00'))!
  assert.deepEqual(back.instalments, [])
  assert.equal(back.amount, 13350)
  const p = premiumOf({ ...newPremium(start), isReturn: true, amount: 13350 }, null, '')
  assert.deepEqual(p.instalments, [])
})

test('the notes keep the instalments, for an endorsement written later', () => {
  const dated = {
    ...policy,
    dueDates: ['2026-03-01', '2026-06-01', '2026-09-01', '2026-12-01']
  } as SalePolicy
  for (const p of [policy, dated]) {
    const c = choice(4, p)
    const res = returnFor(p, c, '2026-10-18', '12:00')
    const line = `Cancelled 18/10/2026 12:00: Vessel sold.${returnNote(res, c, 'USD')} Typed by hand.`
    const read = creditInNotes(line)!
    const back = creditFor(p, c, res)!
    assert.deepEqual(read.instalments, back.instalments)
    assert.equal(read.of, 4)
    assert.equal(read.amount, 13350)
    assert.equal(read.commission, 15)
  }
  assert.deepEqual(
    creditInNotes('Cancelled 18/10/2026: x. Return premium USD 100.00 (50.00/365 days).')
      ?.instalments,
    []
  )
})

test('the whole premium back loses no cents', () => {
  const parts = creditPayments(10000, 10000, 3, [])
  assert.equal(parts.length, 3)
  assert.equal(Math.round(parts.reduce((s, x) => s + (x.amount || 0), 0) * 100), 1000000)
})
