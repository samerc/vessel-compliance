// Why a policy is cancelled (user 2026-12-29): chosen from a list or typed; one typed is offered
// the next time. Kept on the policy, not printed on its endorsement.

export const SOLD_REASON = 'Vessel sold'
export const UNPAID_REASON = 'Non-payment of premium'
export const CANCEL_REASONS = [
  SOLD_REASON,
  UNPAID_REASON,
  'At the client’s request',
  'Breach of policy terms',
  'Sanctions',
  'Moved to another insurer',
  'Vessel scrapped',
  'Total loss',
  'Issued by mistake'
]

/** The usual ones and those typed before, each once */
export function cancelReasons(used: (string | null | undefined)[]): string[] {
  const out = [...CANCEL_REASONS]
  for (const u of used) {
    const r = u?.trim()
    if (r && !out.some((x) => x.toLowerCase() === r.toLowerCase())) out.push(r)
  }
  return out
}

/** The insurer still claims the balance of the premium: the closing sentence says it */
export const isUnpaid = (reason: string | null | undefined): boolean =>
  /\b(non|un)[- ]?(pay|paid)|not (been )?paid|no payment|(not|n['’]t) pay|overdue|outstanding/i.test(
    reason || ''
  )
