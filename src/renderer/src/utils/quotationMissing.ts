import type { Quotation } from '../../../shared/types'
import { deductiblePlaceholders, placeholderKind } from '../../../shared/deductibleValues'
import { isPiLike } from '../../../shared/quotationTypes'
import { masterData } from '../components/quotation-tabs/masterDataCache'
import { hullConditionsMissingAmount } from './hullConditionAmounts'
import { asArray } from './ipc'

const names = (list: string[]): string => list.map((n) => `"${n}"`).join(', ')

/**
 * What a quotation would print empty, or leave out, without saying so (user 2026-12-29). Asked
 * before the export; the first words of each say which section gets the orange dot.
 */
export async function quotationMissing(q: Quotation): Promise<string[]> {
  const code = q.quotationTypeCode || ''
  const out: string[] = []
  if (code !== 'C') {
    if (!q.periodText?.trim()) out.push('Period is not filled')
    // War has its sanctions clause within the conditions
    if (code !== 'W' && !q.sanctionsClauseVersion && !q.sanctionsTextOverride?.trim())
      out.push('Sanctions clause is not chosen')
  }

  // The standard ones are chosen when the section is opened: never opened, there are none
  if (code === 'P' || code === 'H' || code === 'W') {
    const [conditions, warranties, own] = await Promise.all([
      code === 'P'
        ? window.api.getQuotationClauses(q.id)
        : code === 'W'
          ? window.api.warGetQuotationWarConditions(q.id)
          : Promise.all([
              window.api.hullGetQuotationHullConditions(q.id),
              window.api.hullGetQuotationCustomConditions(q.id)
            ]).then((both) => (both.every(Array.isArray) ? both.flat() : null)),
      window.api.getQuotationWarranties(q.id),
      window.api.getQuotationCustomWarranties(q.id)
    ])
    // Not read is not the same as none
    if (Array.isArray(conditions) && !conditions.length)
      out.push('Conditions: none is chosen, open Conditions to get the standard ones')
    if (Array.isArray(warranties) && Array.isArray(own) && !warranties.length && !own.length)
      out.push(
        code === 'W'
          ? 'Warranties: none is chosen'
          : 'Warranties: none is chosen, open Warranties to get the standard ones'
      )
  }

  if (code === 'H') {
    if (q.ivEnabled) {
      const vessels = q.ivValue ? [] : asArray(await window.api.getQuotationVessels(q.id))
      if (!q.ivValue && !vessels.some((v) => v.ivValue))
        out.push('Increased Value amount is not set')
      if (!q.ivPremiumAmount) out.push('Premium of the Increased Value is not set')
    }
    const missing = await hullConditionsMissingAmount(q)
    if (missing.length) out.push(`Conditions without their amount: ${missing.join(', ')}`)
  }

  if (code === 'W' && q.warExcessEnabled) {
    const [vessels, war] = await Promise.all([
      window.api.getQuotationVessels(q.id),
      masterData('warGetSettings')
    ])
    const list = asArray(vessels)
    const rate1 = q.premiumRate ?? war?.defaultRate
    const rate2 = q.warExcessRate ?? war?.defaultExcessRate
    const first = (v: (typeof list)[number]): number => v.agreedValue ?? q.agreedValue ?? 0
    const second = (v: (typeof list)[number]): number => v.warExcessAmount ?? q.warExcessAmount ?? 0
    if (list.some((v) => !first(v))) out.push('Sum Insured of Section 1 is not set')
    if (!q.warSection2Only && !rate1 && list.some((v) => v.warSection1Premium == null))
      out.push('Sum Insured: the rate of Section 1 is not set, its premium would be 0')
    if (list.some((v) => !second(v))) out.push('Sum Insured of Section 2 is not set')
    else if (list.some((v) => second(v) <= first(v)))
      out.push('Sum Insured of Section 2 is not above Section 1')
    if (!rate2 && list.some((v) => v.warSection2Premium == null))
      out.push('Sum Insured: the rate of Section 2 is not set, its premium would be 0')
  }

  if (isPiLike(code)) {
    const [rows, texts, vessels] = await Promise.all([
      window.api.getQuotationDeductibles(q.id),
      window.api.getQuotationTextDeductibles(q.id),
      window.api.getQuotationVessels(q.id)
    ])
    const deductibles = asArray(rows)
    const worded = asArray(texts)
    const fleet = asArray(vessels)
    if (!deductibles.length && !worded.length) out.push('Deductibles: none is chosen')
    const empty = deductibles.filter((d) => {
      const scope = fleet.filter((v) => !d.vesselScope?.length || d.vesselScope.includes(v.id))
      // No amount of its own and none on the deductible
      const without = (
        base: number | null | undefined,
        own: Record<string, number> | null | undefined
      ): boolean => !base && (!scope.length || scope.some((v) => !own?.[v.id]))
      const text = `${d.description || ''} ${d.secondaryDescription || ''}`
      return (
        without(d.amount, d.vesselAmounts) ||
        ((!!d.secondaryDescription?.trim() || text.includes('{amount}')) &&
          without(d.secondaryAmount, d.vesselSecondaryAmounts))
      )
    })
    if (empty.length)
      out.push(
        `Deductibles without an amount: ${names(empty.map((d) => d.title || d.description))}`
      )
    const open = worded.filter((d) =>
      deductiblePlaceholders(d.text).some(
        (p) => placeholderKind(p) !== 'currency' && !d.fieldValues?.[p]
      )
    )
    if (open.length)
      out.push(`Deductibles with a figure missing: ${names(open.map((d) => d.title || d.text))}`)
  }
  return out
}
