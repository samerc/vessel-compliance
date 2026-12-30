// The vessel and its assureds as printed on the signed pages of a policy: the "INSURED VESSEL"
// line, the class warranty and the blue cards (call sign). As in scanReading, numbers count only
// when two readings agree.

import { agreed } from './scanReading'
import type { ScanPageKind, ScanPageReading } from './scanReading'

export const BLUE_CARDS: ScanPageKind[] = ['bbc', 'wrc', 'mlc42', 'mlc252']

export interface ScannedAssured {
  name: string
  /** As printed: "Registered Owners"; '' = none is printed */
  role: string
  address: string
}

export interface ScannedVessel {
  name: string
  imo: string
  registryNumber: string
  type: string
  flag: string
  builtYear: string
  rebuiltYear: string
  grossTonnage: string
  callSign: string
  /** "Bulgarian Register of Shipping (BRS)" */
  classText: string
  assureds: ScannedAssured[]
  /** What is printed of the assureds but was not read twice the same, in words for the user */
  unclear: string[]
}

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()

export function validImo(n: string): boolean {
  if (!/^\d{7}$/.test(n)) return false
  const sum = [...n.slice(0, 6)].reduce((s, d, i) => s + Number(d) * (7 - i), 0)
  return sum % 10 === Number(n[6])
}

/** IMO numbers on a page, each once. The colon of a blue card may be read as a digit ("5 9074729") */
export function imosOf(text: string): string[] {
  const found = [
    ...text.matchAll(/\bIMO\b[^\d]{0,14}?(?:\d\s)?(\d(?: ?\d){6})(?! ?\d)/gi),
    ...text.matchAll(/\bIMO\b[^\d]{0,14}?(\d(?: ?\d){6})(?! ?\d)/gi)
  ].map((m) => m[1].replace(/ /g, ''))
  return [...new Set(found.filter(validImo))]
}

/** What is written after "IMO" when it is no IMO number: a digit missing, or one mistyped */
export function wrongImoOf(text: string): string {
  if (imosOf(text).length) return ''
  const m = /\bIMO\b[^\d\n]{0,14}?(\d(?: ?\d){4,9})(?!\d)/i.exec(text)
  return m ? m[1].replace(/ /g, '') : ''
}

/** What stands behind a blue card's label, without the colon or what it was misread as */
function cardValue(text: string, label: RegExp): string | null {
  const m = new RegExp(`^\\W{0,3}${label.source}(.*)$`, 'im').exec(text)
  if (!m) return null
  const v = flat(m[1])
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/^\S\s+(?=\S)/, '')
    .replace(/^[^A-Za-z0-9]+/, '')
  return v || null
}

/** "16,418": a comma in another place is a misread */
function tonnageOf(s: string | null | undefined): string | null {
  const m = /^(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,2})?(?!\d|[.,/]\d)/.exec(s || '')
  const n = m ? Number(m[1].replace(/,/g, '')) : 0
  return n > 0 ? String(n) : null
}

const upper = (s: string | null | undefined): string | null =>
  s ? flat(s).toUpperCase() || null : null

/** The readings that say the same but for spaces and signs, two at least; their usual spelling */
function sameText(values: (string | null)[]): string | null {
  const key = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const all = values.filter((v): v is string => !!v && !!key(v))
  const k = agreed(all.map(key))
  if (!k) return null
  const n = new Map<string, number>()
  for (const v of all.filter((x) => key(x) === k)) n.set(v, (n.get(v) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0][0]
}

/** "M/V OCEAN STAR, Bulk Carrier, Panama Flag, Built 1998, GT 9,815, IMO N° ..." in one line */
function vesselLine(text: string): string | null {
  const m = /^\W{0,3}(?:INSURED\s+VESSEL|VESSEL\s*\/\s*CONVEYANCE)\b[\s:]*([\s\S]{5,320})/m.exec(
    text
  )
  if (!m) return null
  // Up to its IMO number, else to the next heading
  const line = m[1].split(
    /\n\W{0,3}(?=(?:AGREED|LIMIT|INSURED|INCREASED|SUM|CONDITIONS|PERIOD|PREMIUM|TRADING|VOYAGE)\b)/
  )[0]
  return flat(line)
}

// "M/V", also as OCR reads it: MV, MN, MNV, M/NV
const PREFIX = /^M(?:\s?\/\s?N?|N)?[VTYN]\.?\s+(?=\S)/

const nameOnLine = (line: string): string | null =>
  upper(
    line
      .replace(PREFIX, '')
      .split(/,|\s[-–—]+\s|\s\(?ex[\s.-]/i)[0]
      .replace(/\s*\bIMO\b.*$/i, '')
  )

/** A company's legal form at the end of its name */
const LEGAL_FORM =
  /\b(?:ltd|limited|inc|incorporated|corp(?:oration)?|co|company|s\.?\s?a\.?(?:\s?[lr]\.?(?:\s?l\.?)?)?|l\.?l\.?c|w\.?l\.?l|dmcc|fz\w{0,3}|gmbh|plc|as|sirketi)\W*$/i
/** "35-39 Example Street, 3rd Floor": a role can be printed behind the address */
const isAddress = (s: string): boolean => /\d/.test(s) && s.includes(',') && !LEGAL_FORM.test(s)

/** The assureds of a page: name and role on a line, the address on those under it */
function assuredsOf(text: string): ScannedAssured[] {
  const at = /^\W{0,3}(?:ORIGINAL\s+)?INSURED\b[ :]*(?!\s*(?:VESSEL|VALUE)\b)/m.exec(text)
  if (!at) return []
  return assuredLines(
    text
      .slice(at.index + at[0].length)
      .split('\n')
      .slice(0, 40)
      .map(flat)
      .filter(Boolean),
    true
  )
}

/** `closed` = the block must have its end ("For their respective rights...") */
export function assuredLines(lines: string[], closed = false): ScannedAssured[] {
  const end = lines.findIndex((l) =>
    /^\W{0,3}(?:for\s+(?:their|its|his|the)\b|c\/o\b|(?:AGREED|INSURED|INCREASED|LIMIT|PREMIUM|CREDIT|CONDITIONS|PERIOD|TYPE|DETAILS|REINSURED|SUM)\b)/i.test(
      l
    )
  )
  // No end found: it is not the block of the insured
  if (closed && end < 1) return []
  const out: ScannedAssured[] = []
  const address: string[][] = []
  for (const l of end < 0 ? lines : lines.slice(0, end)) {
    const m =
      /^(.*?)[\s,]*["“”„'‘’«*]{1,2}\s*as\s+(.{4,60}?)["“”'‘’»*.,;\s]*$/i.exec(l) ||
      /^(.*?)[\s,]+as\s+((?:\S+\s+){0,5}(?:Owners?|Managers?|Operators?|Co-?Assured|Assured|Charterers?|Mortgagees?))\W*$/i.exec(
        l
      )
    if (m) {
      // The role alone on its line: its name is the line above
      // The first company has no role yet: its line is in `out`, not among the lines above
      const lone = out.length === 1 && !out[0].role
      const before = lone ? [out[0].name, ...address[0]] : address[address.length - 1] || []
      const above = m[1].trim() || before[before.length - 1] || ''
      const at = isAddress(above) ? before.findLastIndex((x) => LEGAL_FORM.test(x)) : -1
      const name = at >= 0 ? before[at] : m[1].trim() || before.pop() || ''
      if (!name) continue
      if (lone && (at >= 0 || !m[1].trim())) {
        out.pop()
        address.pop()
      }
      const own = at >= 0 ? [...before.splice(at).slice(1), m[1].trim()].filter(Boolean) : []
      out.push({ name, role: m[2].trim(), address: '' })
      address.push(own)
    } else if (out.length) address[address.length - 1].push(l)
    else {
      out.push({ name: l, role: '', address: '' })
      address.push([])
    }
  }
  // A first line without a role is the start of the name behind it, or the only assured
  if (out.length > 1 && !out[0].role) {
    out.shift()
    address.shift()
  }
  return out.map((a, i) => ({
    ...a,
    name: a.name.replace(/[\s,;:]+$/, ''),
    address: address[i].map((x) => x.replace(/[\s,;]+$/, '')).join(', ')
  }))
}

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export function readScannedVessel(pages: ScanPageReading[]): ScannedVessel {
  const textsOf = (kinds: ScanPageKind[]): string[] =>
    pages.filter((p) => p.kind && kinds.includes(p.kind)).flatMap((p) => p.texts)
  // The warranties are on the policy's later pages, which carry its text without a title
  const body = pages.filter((p) => p.kind !== 'credit').flatMap((p) => p.texts)
  const cards = textsOf(BLUE_CARDS)
  const lines = body.map(vesselLine).filter((l): l is string => !!l)
  const onLine = (re: RegExp): (string | null)[] => lines.map((l) => re.exec(l)?.[1].trim() || null)
  const onCard = (re: RegExp): (string | null)[] => cards.map((t) => cardValue(t, re))

  // Each page counts for each of its readings
  const imo = agreed([...body, ...cards].flatMap(imosOf)) || ''
  const callSign = agreed(
    onCard(/DISTINCTIVE\s+NUMBER\s+OR\s*LETTERS/).map((v) => {
      const s = (v || '').toUpperCase().replace(/[\s.]/g, '')
      return /^(?=.*[A-Z])[A-Z0-9-]{3,9}$/.test(s) ? s : null
    })
  )
  const classes = body.flatMap((t) => {
    const m =
      /\bCLASSIFICATION\b[\s\S]{0,60}?\bclassed\s+(?:with\s+|by\s+)?([\s\S]{2,110}?)[\s,]+and\s+that\b/i.exec(
        t
      )
    return m ? [flat(m[1])] : []
  })

  // A cargo policy's assured is the owner of the cargo
  const own = pages.filter(
    (p) => (p.kind === 'policy' || p.kind === 'debit') && p.policyNumber?.[0] !== 'C'
  )
  const blocks = own.flatMap((p) => p.texts).map(assuredsOf)
  const seen: { name: string; role: string }[] = []
  for (const a of blocks.flat())
    if (!seen.some((s) => plain(s.name) === plain(a.name) && plain(s.role) === plain(a.role)))
      seen.push(a)
  const assureds = seen.flatMap((s): ScannedAssured[] => {
    const all = blocks
      .flat()
      .filter((a) => plain(a.name) === plain(s.name) && plain(a.role) === plain(s.role))
    if (all.length < 2) return []
    return [
      {
        name: sameText(all.map((a) => a.name)) || s.name,
        role: sameText(all.map((a) => a.role)) || s.role,
        address: sameText(all.map((a) => a.address)) || ''
      }
    ]
  })

  const printed = Math.max(0, ...blocks.map((b) => b.length))
  const unclear = [
    ...(printed > assureds.length
      ? [
          `The policy shows ${printed} ${printed === 1 ? 'assured' : 'assureds'}, ${assureds.length || 'none'} could be read clearly.`
        ]
      : []),
    ...assureds
      .filter(
        (a) => !a.address && blocks.flat().some((x) => plain(x.name) === plain(a.name) && x.address)
      )
      .map((a) => `The address of ${a.name} could not be read clearly.`)
  ]

  return {
    name: sameText([...lines.map(nameOnLine), ...onCard(/NAME\s+OF\s+SHIP/).map(upper)]) || '',
    imo,
    registryNumber:
      agreed(
        [...lines, ...cards].map((t) =>
          upper(
            /\b(?:REGISTRY|REGISTRATION|OFFICIAL)\s+(?:N[°ºo]\.?|NUMBER)\W{0,4}([A-Z0-9][A-Z0-9/-]{2,20})/i.exec(
              t
            )?.[1]
          )
        )
      ) || '',
    type:
      sameText(
        lines.map((l) => {
          const part = l.replace(PREFIX, '').split(/\s*,\s*/)[1] || ''
          return /\bflag\b|\bbuilt\b|\bGT\b|\bIMO\b|\d/i.test(part) ? null : part
        })
      ) || '',
    flag: sameText(onLine(/([^,]{3,50}?)\s+Flag\b/i)) || '',
    builtYear: agreed(onLine(/(?<!Re-?)\bBuilt\s+(?:in\s+)?((?:19|20)\d\d)(?!\d)/i)) || '',
    rebuiltYear:
      agreed(onLine(/\b(?:Re-?built|Converted)\s+(?:in\s+)?((?:19|20)\d\d)(?!\d)/i)) ||
      agreed(onLine(/\bBuilt\s+(?:in\s+)?(?:19|20)\d\d\s?\/\s?((?:19|20)\d\d)(?!\d)/i)) ||
      '',
    grossTonnage:
      agreed([
        ...onLine(/\bG\.?R?\.?T\.?\s+([\d][\d.,/]*)/).map(tonnageOf),
        ...onCard(/GROSS\s+TONNAGE/).map(tonnageOf)
      ]) || '',
    callSign: callSign || '',
    // Read once is enough: it is matched to the list of societies by its name and its letters
    classText:
      sameText(classes) ||
      classes[0] ||
      onLine(/\bCLASS\s+([A-Z]{2,8})\b/).find((x): x is string => !!x) ||
      '',
    assureds,
    unclear
  }
}
