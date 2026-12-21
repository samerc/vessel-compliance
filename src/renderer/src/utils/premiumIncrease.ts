// Renewal pricing: a premium as the previous one plus a % (user 2026-12-21). The new premium is
// rounded so that each payable instalment is a whole amount; moving it by up to a few hundred
// is fine (the office rounds by hand the same way).

/** The % `current` is over `previous` (2 decimals), or null when either is missing */
export function increasePercent(
  previous: number | null | undefined,
  current: number | null | undefined
): number | null {
  if (!previous || previous <= 0 || !current || current <= 0) return null
  return Math.round((current / previous - 1) * 10000) / 100
}

const isWhole = (n: number): boolean => Math.abs(n - Math.round(n)) < 0.005

/**
 * The premium for `target`, on a step of 50 (10 under 10,000, so a small premium such as an IV
 * one keeps its %), the nearest one whose instalment (`instalment` gives it for a premium:
 * payable / number of instalments) has no decimals, within 10 steps. None found: the nearest
 * step.
 */
export function roundPremium(target: number, instalment: (premium: number) => number): number {
  const step = target < 10000 ? 10 : 50
  const reach = step * 10
  const base = Math.round(target / step) * step
  const candidates: number[] = []
  for (let k = -reach / step; k <= reach / step; k++) {
    const c = base + k * step
    if (c > 0) candidates.push(c)
  }
  candidates.sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || b - a)
  return candidates.find((c) => isWhole(instalment(c))) ?? Math.max(base, step)
}

/** Reads "5", "+5", "-3", "5,43" or "5.43 %" as a number; null when it is not one */
export function parsePercent(raw: string): number | null {
  const t = raw.replace('%', '').replace(',', '.').trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n > -100 ? n : null
}

/** "+5.43" / "-3.00" / "0.00" */
export function formatPercent(p: number): string {
  return `${p > 0 ? '+' : ''}${p.toFixed(2)}`
}
