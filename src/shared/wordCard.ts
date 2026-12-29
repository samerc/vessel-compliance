// A blue card typed in Word, read so the card that replaces it says the same. See wordPolicy.ts.

import { cardRef, DATE, flat, isoDate, partsOf, toNumber, type WordFile } from './wordPolicy'

export interface WordCard {
  file: string
  path: string
  cardType: string
  /** 1 = the first card, 2 = the one with -2 */
  suffix: number
  /** '' = not read, as all the texts below */
  vessel: string
  callSign: string
  grossTonnage: number | null
  /** "PORT VILA" and "VANUATU" */
  port: string
  country: string
  ownerName: string
  ownerAddress: string
  /** Of BBC and WRC: whom it is addressed to */
  authorityName: string
  authorityAddress: string
  from: string
  to: string
  /** "Noon Lebanon Local Standard Time" */
  time: string
  issuedOn: string
}

/** null = no blue card, or one whose reference line does not say which */
export function readWordCard(file: WordFile): WordCard | null {
  const part = partsOf(file).find((p) => p.kind === 'card')
  if (!part) return null
  const text = part.text.replace(/\r/g, '\n')
  const ref = cardRef(text) || cardRef(file.headers)
  if (!ref) return null
  const field = (label: string): string =>
    flat(new RegExp(`^[ \\t]*${label}[^\\n:]*:([^\\n]*)`, 'im').exec(text)?.[1] || '')
  const block = (start: RegExp, end: RegExp): string[] => {
    const from = start.exec(text)
    if (!from) return []
    const rest = text.slice(from.index + from[0].length)
    const to = rest.search(end)
    return (to < 0 ? '' : rest.slice(0, to)).split('\n').map(flat).filter(Boolean)
  }
  const [authorityName = '', ...authority] = block(
    /^[ \t]*To[ \t]*:/im,
    /^[ \t]*certificate\s+(?:furnished|of)\b/im
  )
  const [ownerName = '', ...owner] = block(
    /(?:business\s+of\s+the\s+registered\s+owner|SECURITY\s+HAS\s+BEEN\s+PROVIDED)[ \t]*:?/i,
    /^[ \t]*(?:This\s+is\s+to\s+certify|NAME,?\s+(?:AND\s+)?FULL\s+ADDRESS)/im
  )
  const place = field('Port\\s+of\\s+registry')
  const slash = place.lastIndexOf('/')
  const period = new RegExp(
    `\\bFrom\\W*(${DATE})([^\\n]*)[\\s\\S]{0,40}?\\bTo\\W*(${DATE})`,
    'i'
  ).exec(text)
  const time = flat((period?.[2] || '').replace(/\bto\b.*$/i, ''))
  const issued = new RegExp(`\\bPLACE\\s*(?:&|AND)\\s*DATE\\b[^\\n]*?(${DATE})`, 'i').exec(text)
  return {
    file: file.name,
    path: file.path,
    ...ref,
    vessel: field('Name\\s+of\\s+Ship').toUpperCase(),
    callSign: field('Distinctive\\s+Number').toUpperCase(),
    grossTonnage: toNumber(field('Gross\\s+tonnage').replace(/[^\d.,]/g, '')) || null,
    port: (slash < 0 ? place : place.slice(0, slash)).trim().toUpperCase(),
    country:
      slash < 0
        ? ''
        : place
            .slice(slash + 1)
            .trim()
            .toUpperCase(),
    ownerName: ownerName.toUpperCase(),
    ownerAddress: owner.join('\n'),
    authorityName,
    authorityAddress: authority.join('\n'),
    from: period ? isoDate(period[1]) : '',
    to: period ? isoDate(period[3]) : '',
    time: /\d|noon|midnight/i.test(time) ? time : '',
    issuedOn: issued ? isoDate(issued[1]) : ''
  }
}

/** The last card of each type among the policy's files */
export function lastWordCards(files: WordFile[]): WordCard[] {
  const last = new Map<string, WordCard>()
  for (const f of files) {
    const c = readWordCard(f)
    const other = c && last.get(c.cardType)
    // `files` come with the last saved first: of two with the same number, that one
    if (c && (!other || c.suffix > other.suffix)) last.set(c.cardType, c)
  }
  return [...last.values()]
}
