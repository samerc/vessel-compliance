// Signed scans: one scanned PDF holds a policy's signed documents. The user splits it by page,
// gives each part a document type and the app names, completes (T&C) and files them.
// Shared by the scanner window, its settings and the main process.

import type { EndorsementEffect } from './endorsementPage'
import { DEFAULT_SIGNED_MAIL_TEXTS, parseSignedMailTexts } from './signedMail'
import type { SignedMailTexts } from './signedMail'

/** What the app does with a part: add the T&C, ask an endorsement's number and subject, or only name it */
export type SignedScanKind = 'policy' | 'endorsement' | 'document'

export interface SignedScanType {
  id: string
  /** The {type} part of the file name; an endorsement's may hold {number} and {subject} */
  name: string
  kind: SignedScanKind
  /** Policy type codes it is offered for (H, P, W...); empty = every cover */
  covers: string[]
}

export interface SignedScanSettings {
  /** File name: {policy_number}, {vessel}, {cover}, {type} */
  pattern: string
  types: SignedScanType[]
  /** Texts of the email that goes out with the documents */
  mail: SignedMailTexts
}

/** A PDF waiting in the user's scan folder; size + time tell a file replaced under the same name */
export interface ScanFile {
  name: string
  size: number
  modified: number
}

/** A PDF added to an open scan (a policy that came by email): its pages follow the scan's */
export interface ScanAddedFile extends ScanFile {
  path: string
  /** Its first page (0-based) in the scan with everything added */
  start: number
  pages: number
}

/** The scan with the pages of the added PDFs behind its own, in that order */
export interface ScanJoined {
  data: Uint8Array
  added: ScanAddedFile[]
}

export interface SignedScanPart {
  typeId: string
  /** 0-based pages of the scan, in order */
  pages: number[]
  endorsementNumber?: string
  subject?: string
  /** Of an endorsement: yyyy-mm-dd */
  effectiveDate?: string
  /** Of a blue card that replaces another: 2 = P26200001-2/BBC */
  cardSuffix?: number
}

/** A scan with the documents of one policy of the vessel, or of several signed together */
export interface SignedScanRequest {
  scan: ScanFile
  /** PDFs added to it: `pages` and `leftOut` count through them */
  added?: ScanAddedFile[]
  policies: SignedScanPolicyRequest[]
  /** Pages the user chose to leave out: every page must be in a part or here */
  leftOut: number[]
  /** A folder chosen by the user instead of the suggested one */
  chosenFolder?: string | null
}

export interface SignedScanPolicyRequest {
  /** The vessel's policy record; without one the record in `create` is added */
  vesselPolicyId?: string
  create?: SignedScanNewPolicy
  when?: SignedScanWhen
  parts: SignedScanPart[]
  /** Read from the scan and checked by the user: written where the policy record has no value */
  fill?: SignedScanFill[]
  /** Yearly premium of a pro-rata policy, for an existing record that has none */
  annualPremium?: number
  /** Premium before NCB / UPCC, for an existing record that has none */
  premiumBeforeDiscount?: number
  /** The T&C to add, one of the target's; none given = the suggested one */
  tcId?: string
  /** The policy's pages hold the T&C already: none is added */
  tcInside?: boolean
  /** Due dates of the premium read from the scan, for the email */
  instalments?: string[]
  /** The quotation this policy accepts; null = none, undefined = leave as it is */
  acceptedQuotationId?: string | null
}

/** A policy record filled from the scan and checked by the user */
export interface SignedScanNewPolicy {
  vesselId: string
  policyTypeId: string
  policyNumber: string
  conditionId?: string
  status: 'active' | 'expired'
  currency: string
  customerEntityId?: string
  customerType?: 'broker' | 'direct'
  notes?: string
  annualPremium?: number | null
  premiumBeforeDiscount?: number | null
  values: {
    characteristicId: string
    valueText?: string
    valueAmount?: number
    valueDate?: string
    valueBoolean?: boolean
  }[]
}

export interface SignedScanSaveResult {
  policies: { vesselPolicyId: string; result: SignedScanResult }[]
  /** The scan could not be deleted (the files are saved) */
  scanDeleteError?: string
}

export interface SignedScanFill {
  characteristicId: string
  valueDate?: string
  valueAmount?: number
}

/** A value of the policy record the scan can fill */
export interface SignedScanField {
  key: 'inception' | 'end' | 'premium'
  characteristicId: string
  name: string
  /** ISO date or amount; null = empty */
  current: string | number | null
}

/** What was filed for a policy record, kept on it for the email and for a later endorsement */
export interface SignedScanInfo {
  files: {
    name: string
    typeId: string
    /** Of an endorsement only, like the two below */
    endorsementNumber?: string
    subject?: string
    effectiveDate?: string
    batch: number
  }[]
  instalments: string[]
}

/** The saved files of a record, to write the email later */
export interface SignedScanSaved {
  target: SignedScanTarget
  result: SignedScanResult
  instalments: string[]
}

export interface SignedScanResult {
  folder: string
  files: {
    path: string
    name: string
    pages: number
    tcPages: number
    typeId: string
    endorsementNumber?: string
    /** Filed by an earlier scan: not attached to a new email unless ticked */
    earlier?: boolean
  }[]
  /** The policy record could not be completed (the files are saved) */
  fillError?: string
}

/** What decides the year folder of a policy's files */
export interface SignedScanWhen {
  /** Start date on the scan, for a record that has none (yyyy-mm-dd) */
  start?: string | null
  /** Start year -> the year folder the user chose for it */
  years?: Record<number, number>
}

/** Where the files of a vessel's policy record go, and its T&C */
export interface SignedScanTarget {
  vesselId: string
  policyNumber: string
  vesselName: string
  typeCode: string
  typeName: string
  /** null = the vessel has no policy folder yet: the user chooses one */
  folder: string | null
  /** false = the folder is created when saving */
  folderExists: boolean
  folderError?: string
  /** The year the policy starts in */
  startYear: number
  /** December and no folder for that year yet: the user chooses one of these */
  askYears: number[] | null
  /** No policy folder yet: the vessel's folder, found from its documents */
  suggestedFolder?: string | null
  currency: string
  /** Made in the app: only its endorsements are filed here */
  appPolicy?: { id: string; signed: boolean } | null
  fields: SignedScanField[]
  /** The T&C of this cover (Yacht, FR... beside the default), the suggested one first */
  tcs: SignedScanTc[]
}

export interface SignedScanTc {
  id: string
  name: string
  /** html = written in the app: cannot be added to a scan */
  kind: 'docx' | 'html'
}

/**
 * The T&C of a cover with the one for this policy first: R numbers are reinsurance (FR), Y numbers
 * yachts; the others get the default (`templates` come with the default first).
 */
export function orderTcs<T extends { name: string }>(templates: T[], policyNumber: string): T[] {
  const re = /^\s*R/i.test(policyNumber)
    ? /\bFR\b|reinsurance/i
    : /^\s*Y/i.test(policyNumber)
      ? /\byachts?\b/i
      : null
  const own = re && templates.find((t) => re.test(t.name))
  return own ? [own, ...templates.filter((t) => t !== own)] : templates
}

export const SIGNED_SCAN_SETTINGS_KEY = 'signed_scan_settings'

export const DEFAULT_SIGNED_SCAN_SETTINGS: SignedScanSettings = {
  pattern: '{policy_number} - {vessel} - {type}',
  types: [
    { id: 'policy', name: 'Policy + T&C', kind: 'policy', covers: [] },
    { id: 'debit', name: 'Debit Advice', kind: 'document', covers: [] },
    { id: 'credit', name: 'Credit Advice Commission', kind: 'document', covers: [] },
    { id: 'bbc', name: 'BBC', kind: 'document', covers: ['P'] },
    { id: 'wrc', name: 'WRC', kind: 'document', covers: ['P'] },
    { id: 'mlc42', name: 'MLC 4.2', kind: 'document', covers: ['P'] },
    { id: 'mlc252', name: 'MLC 2.5.2', kind: 'document', covers: ['P'] },
    {
      id: 'endorsement',
      name: 'End.{number} {subject}',
      kind: 'endorsement',
      covers: []
    }
  ],
  mail: DEFAULT_SIGNED_MAIL_TEXTS
}

export function parseSignedScanSettings(raw: string | null | undefined): SignedScanSettings {
  if (!raw) return DEFAULT_SIGNED_SCAN_SETTINGS
  try {
    const p = JSON.parse(raw) as Partial<SignedScanSettings>
    const types = (Array.isArray(p.types) ? p.types : [])
      .filter((t) => t && t.id && typeof t.name === 'string' && t.name.trim())
      .map((t) => ({
        id: String(t.id),
        name: t.name,
        kind: t.kind === 'policy' || t.kind === 'endorsement' ? t.kind : ('document' as const),
        covers: Array.isArray(t.covers) ? t.covers.map(String) : []
      }))
    return {
      pattern:
        typeof p.pattern === 'string' && p.pattern.includes('{type}')
          ? p.pattern
          : DEFAULT_SIGNED_SCAN_SETTINGS.pattern,
      types: types.length ? types : DEFAULT_SIGNED_SCAN_SETTINGS.types,
      mail: parseSignedMailTexts(p.mail)
    }
  } catch {
    return DEFAULT_SIGNED_SCAN_SETTINGS
  }
}

export function typesForCover(settings: SignedScanSettings, code: string): SignedScanType[] {
  return settings.types.filter((t) => !t.covers.length || t.covers.includes(code))
}

/** A type's name on screen: the endorsement's placeholders are not shown */
export function signedScanTypeLabel(t: SignedScanType): string {
  return t.kind === 'endorsement' ? 'Endorsement' : t.name
}

/** Characters Windows refuses in a file name become "-"; no double spaces, no dot at the end */
export function safeFileName(s: string): string {
  return (
    s
      .replace(/["<>|?*]+/g, '')
      .replace(/\s*:\s*/g, ' - ')
      // eslint-disable-next-line no-control-regex
      .replace(/[/\\\u0000-\u001f]+/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/, '')
      .trim()
  )
}

/**
 * A vessel name as the office writes it in file names: GOLDEN HIND -> Golden Hind. Initials
 * (MF, MSC), Roman numerals and words with a digit stay in capitals.
 */
export function vesselFileName(name: string): string {
  return name.replace(/[\p{L}\p{N}'’.]+/gu, (w) => {
    const plain = w.replace(/[.'’]/g, '')
    const keep =
      /\p{N}/u.test(w) ||
      /^[IVX]+$/i.test(plain) ||
      /^(?:\p{L}\.){2,}\p{L}?$/u.test(w) ||
      (/^[A-Z]+$/i.test(plain) && !/[AEIOUY]/i.test(plain) && !/^(?:ST|MR|MRS|DR)$/i.test(plain))
    return keep ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  })
}

/** What a new folder of the vessel is called (no dot at its end: Windows drops it) */
export const vesselFolderName = (name: string): string =>
  vesselFileName(name.replace(/[<>:"/\\|?*]/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')

/** The file name (with .pdf) of one part. A cover without T&C drops "+ T&C" from the policy's */
export function signedScanFileName(
  settings: SignedScanSettings,
  type: SignedScanType,
  v: { policyNumber: string; vesselName: string; typeName: string; tc?: 'none' | 'docx' },
  part: { endorsementNumber?: string; subject?: string; cardSuffix?: number } = {},
  ext = 'pdf'
): string {
  // Function replacers: a "$" in a subject is not a replacement pattern
  const typeName =
    type.kind === 'policy' && v.tc === 'none'
      ? type.name.replace(/\s*(?:\+|&|and)\s*T\s*&\s*C\s*$/i, '')
      : type.name
  const typeText = typeName
    .replace(/\{number\}/gi, () => (part.endorsementNumber || '').trim())
    .replace(/\{subject\}/gi, () => (part.subject || '').trim())
  const values: Record<string, string> = {
    policy_number:
      Number(part.cardSuffix) > 1 ? `${v.policyNumber}-${part.cardSuffix}` : v.policyNumber,
    vessel: vesselFileName(v.vesselName),
    cover: v.typeName,
    type: typeText
  }
  const name = settings.pattern.replace(
    /\{(policy_number|vessel|cover|type)\}/gi,
    (_m, k: string) => values[k.toLowerCase()] || ''
  )
  return `${safeFileName(name)}.${ext}`
}

/** A record with no real number yet cannot name its files */
export function hasRealPolicyNumber(n: string | null | undefined): boolean {
  const s = String(n || '').trim()
  return !!s && !/^POL-DRAFT-/i.test(s) && !/RENEWED - PLEASE VERIFY/i.test(s)
}

/** Type name for a T&C footer that has none of its own */
export function tcTypeTitle(typeCode: string, typeName?: string | null): string {
  const map: Record<string, string> = {
    P: 'P&I',
    H: 'Hull',
    W: 'War Risk',
    F: 'FD&D',
    L: 'Loss of Hire',
    C: 'Cargo'
  }
  return map[typeCode] || typeName || 'Insurance'
}

/**
 * The period and premium fields of a policy type. With two premiums (Hull: H&M and IV) the scan's
 * single total is the H&M one, unless the record has an increased value.
 */
export function signedScanFields(
  characteristics: { id: string; name: string; fieldType: string }[],
  values: {
    characteristicId: string
    valueDate?: string | null
    valueAmount?: number | string | null
  }[]
): SignedScanField[] {
  const out: SignedScanField[] = []
  const isIv = (name: string): boolean => /\bIV\b|increased/i.test(name)
  const hasIv = characteristics.some(
    (x) =>
      isIv(x.name) && values.some((v) => v.characteristicId === x.id && Number(v.valueAmount) > 0)
  )
  const add = (key: SignedScanField['key'], type: string, re: RegExp): void => {
    const c = characteristics.filter(
      (x) => x.fieldType === type && re.test(x.name) && (hasIv || !isIv(x.name))
    )
    if (c.length !== 1) return
    const v = values.find((x) => x.characteristicId === c[0].id)
    out.push({
      key,
      characteristicId: c[0].id,
      name: c[0].name,
      current:
        type === 'date'
          ? v?.valueDate
            ? String(v.valueDate).slice(0, 10)
            : null
          : v?.valueAmount == null || v.valueAmount === ''
            ? null
            : Number(v.valueAmount)
    })
  }
  add('inception', 'date', /inception|start/i)
  add('end', 'date', /\b(?:end|expiry|expiration)\b/i)
  add('premium', 'amount', /premium/i)
  return out
}

/** A signed endorsement filed for a policy */
export interface SignedEndorsement {
  /** The signed PDF in the policy's folder, '' = none yet */
  name: string
  /** Its row when it was issued in the app, or typed as an earlier one */
  id?: string
  /** Not given = signed */
  state?: 'signed' | 'issued' | 'draft' | 'earlier'
  /** Written in the endorsement window: it can be opened there again */
  own?: boolean
  /** Its Word file was made */
  file?: boolean
  /** Titles of the advices made with it: "Debit Advice" */
  advices?: string[]
  number: string
  subject: string
  /** Effective date (yyyy-mm-dd), '' = not known */
  date: string
  /** What it changes of the premium and the insured values */
  effect?: EndorsementEffect | null
}

/** The endorsements filed for a policy, by number. Older entries have their subject in the name */
export const endorsementsOf = (info: SignedScanInfo): SignedEndorsement[] =>
  info.files
    .filter((f) => f.endorsementNumber?.trim())
    .map((f) => ({
      name: f.name,
      number: (f.endorsementNumber || '').trim(),
      subject: f.subject?.trim() || /\bEnd\.?\s*\S+\s+(.+)\.pdf$/i.exec(f.name)?.[1]?.trim() || '',
      date: f.effectiveDate || ''
    }))
    .sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }))

/** The signed ones and those of the app as one list: a scan completes the line of its number */
export function withIssued(
  signed: SignedEndorsement[],
  issued: {
    id: string
    number: number
    subject: string
    date: string
    status: string
    signed: boolean
    own: boolean
    file: boolean
    advices?: string[]
    effect?: EndorsementEffect | null
  }[]
): SignedEndorsement[] {
  const byNumber = new Map(issued.map((e) => [e.number, e]))
  const out = signed.map((s): SignedEndorsement => {
    const own = byNumber.get(parseInt(s.number, 10))
    if (!own) return s
    byNumber.delete(own.number)
    return {
      ...s,
      id: own.id,
      subject: s.subject || own.subject,
      date: s.date || own.date,
      effect: own.effect
    }
  })
  for (const e of byNumber.values())
    out.push({
      name: '',
      id: e.id,
      number: String(e.number),
      subject: e.subject,
      date: e.date,
      own: e.own,
      file: e.file,
      advices: e.advices,
      effect: e.effect,
      state: e.signed
        ? 'signed'
        : e.status === 'earlier'
          ? 'earlier'
          : e.status === 'draft'
            ? 'draft'
            : 'issued'
    })
  return out.sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }))
}

export function parseSignedScanInfo(raw: string | null | undefined): SignedScanInfo {
  try {
    const p = JSON.parse(raw || '{}') as Partial<SignedScanInfo>
    return {
      files: Array.isArray(p.files) ? p.files.filter((f) => f && typeof f.name === 'string') : [],
      instalments: Array.isArray(p.instalments) ? p.instalments.map(String) : []
    }
  } catch {
    return { files: [], instalments: [] }
  }
}
