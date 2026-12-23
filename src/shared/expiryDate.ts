/**
 * Reads the expiry date out of a certificate's text. Careful on purpose: a date counts only when it
 * belongs to an expiry label ("valid until", "date of expiry"...); two different expiry dates, or a
 * layout where the date may belong to another label (issue, survey), give nothing. A wrong date is
 * worse than an empty field.
 */
export interface FoundExpiry {
  /** yyyy-mm-dd */
  date: string
  /** The words it was read from, shown to the user */
  words: string
}

const MONTHS: [string, number][] = [
  ['jan(?:uary|vier)?', 1],
  ['feb(?:ruary)?|f[ée]v(?:rier)?', 2],
  ['mar(?:ch|s)?', 3],
  ['apr(?:il)?|avr(?:il)?', 4],
  ['may|mai', 5],
  ['june?|juin', 6],
  ['july?|juil(?:let)?', 7],
  ['aug(?:ust)?|ao[uû]t', 8],
  ['sept?(?:ember|embre)?', 9],
  ['oct(?:ober|obre)?', 10],
  ['nov(?:ember|embre)?', 11],
  ['dec(?:ember)?|d[ée]c(?:embre)?', 12]
]
const MONTH = MONTHS.map(([m]) => m).join('|')
const monthNumber = (t: string): number =>
  MONTHS.find(([re]) => new RegExp(`^(?:${re})$`, 'i').test(t))?.[1] || 0

const DATE = new RegExp(
  [
    '(?<!\\d)(?<y1>\\d{4})[-/.](?<m1>\\d{1,2})[-/.](?<d1>\\d{1,2})(?!\\d)',
    '(?<![\\d/.-])(?<d2>\\d{1,2})\\s?[-/.]\\s?(?<m2>\\d{1,2})\\s?[-/.]\\s?(?<y2>\\d{4})(?!\\d)',
    `(?<!\\d)(?<d3>\\d{1,2})(?:st|nd|rd|th|er|["”°'])?(?:\\s+day)?(?:\\s*of)?[\\s.,/-]*(?<m3>${MONTH})(?![a-z])[\\s.,/-]*(?<y3>\\d{4}|\\d{2})(?!\\d)`,
    `(?<![a-z])(?<m4>${MONTH})(?![a-z])[\\s.]*(?<d4>\\d{1,2})(?:st|nd|rd|th)?[\\s,.]+(?<y4>\\d{4})(?!\\d)`
  ].join('|'),
  'gi'
)

/** Labels of the expiry date. "valid from X to Y" is a range: its second date counts */
const EXPIRY =
  /valid(?:ity)?\s+from|(?:date\s+of\s+)?expir(?:y|es?|ation|ing)(?:\s+date|\s+on)?|valid\s+(?:until|till|til|up\s*to|to|thru|through)|validity(?:\s+(?:date|until|till|to|period))?|not\s+valid\s+after|not?\s+later\s+than|valable\s+jusqu['’]?\s*(?:au|à)?|date\s+d['’]expiration|date\s+of\s+validity|for\s+a\s+period\s+of[^.\d]{0,40}?ending\s+on/gi
/**
 * "Not later than" is an expiry only in a sentence about validity ("the validity of class is
 * confirmed until ... and not later than"), not for a survey or repair to be done by then
 */
function aboutValidity(text: string, at: number): boolean {
  const sentence = text
    .slice(Math.max(0, at - 250), at)
    .split(/[.;]\s/)
    .pop() as string
  const from = sentence.search(/\bvalid/i)
  return (
    from >= 0 &&
    !/survey|audit|verif|inspect|recommend|complet|rectif|repair|dock/i.test(sentence.slice(from))
  )
}

/** Labels of any other date */
const OTHER =
  /(?:date\s+of\s+|date\s+)?(?:issue[d]?|issuance)(?:\s+(?:date(?!\s+(?:of|d['’]))|on|at))?|d[ée]livr[ée]e?|date\s+of\s+(?:first\s+)?[a-z]+|dated|(?:initial|last|annual|periodical|intermediate|renewal|special|completion|anniversary|survey|audit|verification|inspection|build|built|keel|birth|registration|registered|stamp|signature|signed|due|effective|commencement|inception|from)\b(?:\s+(?:of|the|on|date(?!\s+(?:of|d['’]))|survey|audit|verification|inspection|due))*/gi

/** Stands among the date labels of a table without being a date ("Place of issue") */
const NO_DATE = /place\s+of\s+(?:issue|issuance)/gi

/** Words that may stand between a label and its date */
const FILLER =
  /\b(?:date|on|of|for|this|the|is|at|to|until|till|up|midnight|noon|gmt|utc|lt|local|time|certificate|document|interim|dd|mm|yyyy|yy|day|month|year|le|au|du|and|including|inclusive|expiry|validity)\b/gi

interface Token {
  /** Expiry label, other date label, date, label of something that is no date */
  kind: 'E' | 'X' | 'D' | 'N'
  at: number
  end: number
  text: string
  date?: string
  range?: boolean
}

function readDate(m: RegExpMatchArray): string {
  const g = m.groups || {}
  const y = g.y1 || g.y2 || g.y3 || g.y4
  let mo = g.m1 || g.m2 ? Number(g.m1 || g.m2) : monthNumber(g.m3 || g.m4 || '')
  let d = Number(g.d1 || g.d2 || g.d3 || g.d4)
  // Day first, unless only month/day/year is possible (05/13/2027)
  if (g.m2 && mo > 12 && d <= 12) [d, mo] = [mo, d]
  const year = Number(y) < 100 ? 2000 + Number(y) : Number(y)
  const real = new Date(year, mo - 1, d)
  if (real.getFullYear() !== year || real.getMonth() !== mo - 1 || real.getDate() !== d) return ''
  if (year < 1950 || year > 2100) return ''
  return `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function findExpiryDate(input: string): FoundExpiry | null {
  const text = String(input || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t]/g, ' ')
    // Panama: everything twice, "Expiration Date / Fecha de Expiración", "MAY 17, 2026 / 17 DE MAYO DE 2026"
    .replace(/ ?\/ ?fecha de \p{L}+/giu, '')
    .replace(/ ?\/ ?\d{1,2} de \p{L}+ de \d{4}/giu, '')
  const tokens: Token[] = []
  const free = (at: number, end: number): boolean => !tokens.some((t) => at < t.end && end > t.at)
  for (const m of text.matchAll(DATE)) {
    const date = readDate(m)
    tokens.push({ kind: 'D', at: m.index, end: m.index + m[0].length, text: m[0], date })
  }
  for (const m of text.matchAll(NO_DATE))
    tokens.push({ kind: 'N', at: m.index, end: m.index + m[0].length, text: m[0] })
  for (const m of text.matchAll(EXPIRY)) {
    const end = m.index + m[0].length
    if (/[a-z]/i.test(text[m.index - 1] || '') || !free(m.index, end)) continue
    if (/later/i.test(m[0]) && !aboutValidity(text, m.index)) continue
    tokens.push({ kind: 'E', at: m.index, end, text: m[0], range: /from$/i.test(m[0]) })
  }
  for (const m of text.matchAll(OTHER)) {
    const end = m.index + m[0].length
    if (/[a-z]/i.test(text[m.index - 1] || '') || !free(m.index, end)) continue
    tokens.push({ kind: 'X', at: m.index, end, text: m[0] })
  }
  tokens.sort((a, b) => a.at - b.at)

  /** Only filler between two tokens; `max` characters at most */
  const near = (a: Token | undefined, b: Token | undefined, max = 90): boolean => {
    if (!a || !b || b.at - a.end > max) return false
    return !/[a-z]/i.test(text.slice(a.end, b.at).replace(FILLER, ' '))
  }
  const sameLine = (a: Token, b: Token): boolean => !text.slice(a.end, b.at).includes('\n')

  const found: { date: string; at: number; end: number }[] = []
  let doubt = false
  tokens.forEach((e, i) => {
    if (e.kind !== 'E') return
    // The labels standing together with this one (a table's header), then the dates after them
    let first = i
    while (first > 0 && tokens[first - 1].kind !== 'D' && near(tokens[first - 1], tokens[first]))
      first--
    let next = i + 1
    while (
      next < tokens.length &&
      tokens[next].kind !== 'D' &&
      near(tokens[next - 1], tokens[next])
    )
      next++
    const isDate = (t: Token): boolean => t.kind !== 'N'
    const labels = tokens.slice(first, next).filter(isDate).length
    const index = tokens.slice(first, i).filter(isDate).length
    const lastLabel = tokens[next - 1]
    const dates: Token[] = []
    while (tokens[next]?.kind === 'D' && near(tokens[next - 1], tokens[next]))
      dates.push(tokens[next++])
    // A table row with something else between its dates ("14 OCTOBER 2025 London 13 APRIL 2026"):
    // as many dates as labels, close together, and no other label before the next text
    if (dates.length > 0 && labels > 1 && dates.length < labels) {
      const row = [...dates]
      let k = next
      while (
        row.length < labels &&
        tokens[k]?.kind === 'D' &&
        tokens[k].at - row[row.length - 1].end <= 40
      )
        row.push(tokens[k++])
      const [from, to] = [row[0]?.date, row[index]?.date]
      const days = from && to ? (Date.parse(to) - Date.parse(from)) / 86400000 : 0
      if (row.length === labels && near(lastLabel, row[0]) && index > 0 && days >= 28) {
        found.push({ date: to as string, at: e.at, end: row[index].end })
        return
      }
    }
    if (dates.length === 0) return

    let hit: Token | undefined
    if (e.range) {
      // From X to Y
      if (next - dates.length === i + 1) hit = dates[1]
    } else if (labels === 1) {
      // "Validity: 01/01/2026 - 31/12/2026" is a range too
      const range =
        dates[1] &&
        /^\s*(?:-|–|—|to|until|till|au)\s*$/i.test(text.slice(dates[0].end, dates[1].at))
      hit = range ? dates[1] : dates[0]
      // A column of dates under one label (a crew list)
      if (!range && dates.length > 1 && !sameLine(e, dates[0])) {
        doubt = true
        return
      }
    } else if (dates.length >= labels) hit = dates[index]
    else if (next - dates.length === i + 1 && sameLine(e, dates[0])) hit = dates[0]
    if (!hit) return

    // Captions written under their dates: the date after this label belongs to the next caption
    if (labels === 1 && !e.range && !sameLine(e, hit)) {
      const before = tokens[i - 1]
      const beforeThat = tokens[i - 2]
      const after = tokens[tokens.indexOf(hit) + 1]
      if (
        before?.kind === 'D' &&
        near(before, e) &&
        !(beforeThat && beforeThat.kind !== 'D' && near(beforeThat, before)) &&
        after &&
        near(hit, after)
      ) {
        doubt = true
        return
      }
    }
    if (hit.date) found.push({ date: hit.date, at: e.at, end: hit.end })
    else doubt = true
  })

  const dates = new Set(found.map((f) => f.date))
  if (doubt || dates.size !== 1) return null
  const { date, at, end } = found[0]
  const year = Number(date.slice(0, 4))
  if (year < 2000 || year > 2060) return null
  // An expiry not after the date of issue was misread
  const issued = tokens.filter(
    (t, i) =>
      t.kind === 'D' &&
      t.date &&
      tokens[i - 1]?.kind === 'X' &&
      /issu|livr/i.test(tokens[i - 1].text) &&
      near(tokens[i - 1], t)
  )
  if (issued.some((t) => (t.date as string) >= date)) return null
  // Other dates in between (a table) are left out
  const label = tokens.find((t) => t.at === at) as Token
  const between = tokens.some((t) => t.at > at && t.end < end)
  const words = (
    between ? `${label.text} ... ${tokens.find((t) => t.end === end)?.text}` : text.slice(at, end)
  )
    .replace(/\s+/g, ' ')
    .trim()
  return { date, words: words.length > 90 ? `${words.slice(0, 40)}...${words.slice(-40)}` : words }
}

/** Whether a page read by OCR speaks of an expiry at all */
export const mentionsExpiry = (text: string): boolean =>
  /expir|valid|later than|valable|ending\s+on/i.test(text)

/**
 * The same for a page read by OCR. "15 day September" without st / nd / rd / th is refused: the raised
 * letters are easily read as a digit (1st -> 15).
 */
export function findScannedExpiry(text: string): FoundExpiry | null {
  return findExpiryDate(String(text || '').replace(/(?<!\d)\d{1,2}(?=\s+day\b)/gi, '?'))
}

/** Every readable date of a text, in order */
export function findDates(text: string): { date: string; at: number; end: number }[] {
  return [...text.matchAll(DATE)]
    .map((m) => ({ date: readDate(m), at: m.index, end: m.index + m[0].length }))
    .filter((d) => d.date)
}
