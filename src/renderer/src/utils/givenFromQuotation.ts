import { ncbPercentFor, upccPercentFor } from '../../../shared/premium'
import { asArray } from './ipc'
import type { GivenDiscount } from './premiumCalc'

/** The NCB / UPCC a policy made in the app was given, from its quotation */
export async function givenFromQuotation(
  quotationId: string,
  vesselId: string
): Promise<{ ncb: GivenDiscount | null; upcc: GivenDiscount | null } | null> {
  const [q, qvs] = await Promise.all([
    window.api.getQuotation(quotationId),
    window.api.getQuotationVessels(quotationId)
  ])
  if (!q || 'error' in q) return null
  const qv = asArray(qvs).find((v) => v.vesselId === vesselId) || null
  return {
    ncb:
      q.ncbEnabled && !qv?.ncbExcluded
        ? q.ncbDiscountType === 'amount'
          ? { type: 'amount', value: Number(q.ncbDiscountAmount) || 0 }
          : { type: 'pct', value: ncbPercentFor(q, qv) }
        : null,
    upcc:
      q.upccEnabled && !qv?.upccExcluded
        ? q.upccDiscountType === 'amount'
          ? { type: 'amount', value: Number(q.upccDiscountAmount) || 0 }
          : { type: 'pct', value: upccPercentFor(q, qv) }
        : null
  }
}
