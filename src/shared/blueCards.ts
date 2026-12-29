// The numbers of the blue cards: P26200001/BBC, then P26200001-2/BBC when it is replaced

export const BLUE_CARD_TYPES = ['BBC', 'WRC', 'MLC4.2', 'MLC2.5.2']

/** What a blue card prints of its vessel, kept as it was when the card was issued */
export interface BlueCardVessel {
  name?: string | null
  flag?: string | null
  callSign?: string | null
  grossTonnage?: number | string | null
}

/** The replacement a number carries: 1 for the first card. A draft number ends with digits too */
export function blueCardSuffix(
  cardNumber: string | null | undefined,
  policyNumber: string
): number {
  const n = cardNumber || ''
  if (!policyNumber || !n.startsWith(policyNumber)) return 1
  return Number(/^-(\d+)(?=\/|$)/.exec(n.slice(policyNumber.length))?.[1] || 1)
}

/** "P26200001" or "P26200001-2": what is before the type of the card */
export function blueCardPrefix(
  cardNumber: string | null | undefined,
  policyNumber: string
): string {
  const suffix = blueCardSuffix(cardNumber, policyNumber)
  return suffix > 1 ? `${policyNumber}-${suffix}` : policyNumber
}

/** The next card of a type, after all those there were (`numbers`), replaced ones too */
export function nextBlueCard(
  numbers: (string | null | undefined)[],
  policyNumber: string,
  cardType: string
): { cardNumber: string; revisionNumber: number } {
  const last = numbers.length ? Math.max(...numbers.map((n) => blueCardSuffix(n, policyNumber))) : 0
  return { cardNumber: blueCardNumber(policyNumber, last + 1, cardType), revisionNumber: last }
}

export const blueCardNumber = (policyNumber: string, suffix: number, cardType: string): string =>
  `${policyNumber}${suffix > 1 ? `-${suffix}` : ''}/${cardType}`

/** The number as the card prints it: P26200001-2/MLC REG 4.2 */
export function blueCardRef(
  cardNumber: string | null | undefined,
  policyNumber: string,
  cardType: string
): string {
  const type = cardType.replace(/^MLC(?=\d)/, 'MLC REG ')
  return `${blueCardPrefix(cardNumber, policyNumber)}/${type}`
}

/** The key of its stored signed file. The first card keeps the one it had before */
export const blueCardFileKey = (
  cardNumber: string | null | undefined,
  policyNumber: string,
  cardType: string
): string => `bc:${cardType}:${blueCardPrefix(cardNumber, policyNumber)}`

interface CardPeriod {
  inceptionDate?: string | null
  expiryDate?: string | null
}

/** Only one card of a type is valid at a time: one that starts the day the other ends is fine */
export const blueCardsOverlap = (a: CardPeriod, b: CardPeriod): boolean =>
  !!a.inceptionDate &&
  !!a.expiryDate &&
  !!b.inceptionDate &&
  !!b.expiryDate &&
  a.inceptionDate < b.expiryDate &&
  b.inceptionDate < a.expiryDate

/** `issuedOn` as it is to be read */
export const blueCardReplaces = (ref: string, issuedOn: string): string =>
  `This certificate cancels and replaces certificate ${ref} issued on ${issuedOn || 'N/A'}.`
