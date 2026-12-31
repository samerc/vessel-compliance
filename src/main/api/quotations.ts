// A new DRAFT quotation sent through the local API (P&I and Hull, new business). Checked by the
// server when it arrives and by the app again at approval; saved with the app's own functions, so
// it is a quotation like one made by hand: DRAFT number, the settings' defaults, nothing approved.
// The registry number comes only when a user approves the quotation itself.

import type { MySQLAdapter } from '../mysql/adapter'
import type { ApiCheck, Quotation } from '../../shared/types'
import { inTypeScope } from '../../shared/quotationTypes'
import { isOffered } from '../../shared/settingsItems'
import {
  amountIsMissing,
  defaultItems,
  instalmentDay,
  nonRefundableAfter,
  vesselTypeExclusions,
  type NonRefundable
} from '../../shared/quotationDefaults'
import { normalizeImo } from '../../shared/vesselNumbers'
import { parsePeriodMonths } from '../../shared/periodText'

export const QUOTATION_FIELDS = [
  'type',
  'title',
  'broker',
  'customerType',
  'period',
  'validityDays',
  'currency',
  'vessels',
  'assureds',
  'premium',
  'ivPremium',
  'instalments',
  'instalmentDays',
  'nonRefundable',
  'ncbPercent',
  'upccPercent',
  'limitOfLiability',
  'limitOfLiabilityText',
  'deductibles',
  'warranties',
  'customWarranties',
  'additionalClauses',
  'exclusions',
  'customExclusions',
  'subjectivities',
  'hullClause',
  'ivClause',
  'conditions',
  'additionalConditions'
]

const PI_ONLY = [
  'limitOfLiability',
  'limitOfLiabilityText',
  'deductibles',
  'additionalClauses',
  'exclusions',
  'customExclusions'
]
const HULL_ONLY = ['ivPremium', 'hullClause', 'ivClause', 'conditions', 'additionalConditions']

/** Typed on the quotation when the vessel is not in the app */
const PARTICULARS = ['flag', 'vesselType', 'classification', 'callSign'] as const
const VESSEL_NUMBERS = ['builtYear', 'rebuiltYear', 'grossTonnage'] as const
const VESSEL_AMOUNTS = ['premium', 'agreedValue', 'ivValue'] as const
const VESSEL_FIELDS = [
  'name',
  'imoNumber',
  'registryNumber',
  ...PARTICULARS,
  ...VESSEL_NUMBERS,
  ...VESSEL_AMOUNTS
]

export interface PlanVessel {
  vesselId?: string
  name: string
  imoNumber?: string
  registryNumber?: string
  flag?: string
  vesselType?: string
  classification?: string
  callSign?: string
  builtYear?: number
  rebuiltYear?: number
  grossTonnage?: number
  premium?: number
  agreedValue?: number
  ivValue?: number
}

export interface QuotationPlan {
  typeId: string
  typeCode: 'P' | 'H'
  fields: Partial<Quotation>
  vessels: PlanVessel[]
  assureds: { entityId?: string; name: string; role?: string; vesselLabel?: string }[]
  instalments: { instalmentNumber: number; daysFromInception: number }[]
  deductibles: {
    piDeductibleId?: string
    title?: string
    description: string
    amount: number
    secondaryAmount?: number
    secondaryDescription?: string
  }[]
  /** Settings warranties beyond the default ones */
  extraWarrantyIds: string[]
  customWarranties: string[]
  extraAdditionalClauseIds: string[]
  exclusionIds: string[]
  /** Offered by vessel type: recorded so one the user unticks stays off */
  offeredExclusionIds: string[]
  customExclusions: string[]
  subjectivities: string[]
  hull?: {
    clauseId?: string
    conditions: { id: string; section: string; amount?: number }[]
    additional: { id: string; amount?: number }[]
    agreedValueTexts: { hullTextId: string; text: string; section: string }[]
  }
}

export interface ResolvedQuotation {
  kind: 'quotation'
  summary: string
  plan: QuotationPlan
}

type Check = ApiCheck & { summary: string; resolved: unknown }
type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const low = (s: string): string => s.trim().toLowerCase()

/** Settings texts are HTML: compared and shown as plain text */
const plain = (s: string): string =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
const short = (s: string): string => (s.length > 90 ? `${s.slice(0, 87)}...` : s)

const money = (currency: string, n: number): string => `${currency} ${n.toLocaleString('en-US')}`

function reader(r: Check): {
  text: (o: Obj, key: string, max?: number, at?: string) => string
  amount: (o: Obj, key: string, at?: string) => number | undefined
  list: (o: Obj, key: string, max?: number) => unknown[]
  texts: (o: Obj, key: string) => string[]
  error: (field: string, message: string) => void
} {
  const error = (field: string, message: string): void => {
    r.errors.push({ field, message })
  }
  const text = (o: Obj, key: string, max = 255, at = ''): string => {
    const v = o[key]
    if (v === undefined || v === null) return ''
    if (typeof v !== 'string' && typeof v !== 'number') {
      error(`${at}${key}`, `${at}${key} must be text`)
      return ''
    }
    const s = String(v).trim()
    if (s.length > max) error(`${at}${key}`, `${at}${key} is longer than ${max} characters`)
    return s
  }
  const amount = (o: Obj, key: string, at = ''): number | undefined => {
    const v = o[key]
    if (v === undefined || v === null || v === '') return undefined
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e12) {
      error(`${at}${key}`, `${at}${key} must be a number`)
      return undefined
    }
    return v
  }
  const list = (o: Obj, key: string, max = 200): unknown[] => {
    const v = o[key]
    if (v === undefined || v === null) return []
    if (!Array.isArray(v) || v.length > max) {
      error(key, `${key} must be a list (up to ${max})`)
      return []
    }
    return v
  }
  const texts = (o: Obj, key: string): string[] =>
    list(o, key).flatMap((v, i) => {
      if (typeof v !== 'string' || !v.trim() || v.length > 5000) {
        error(`${key}[${i}]`, `${key}[${i}] must be text (5000 characters at most)`)
        return []
      }
      return [v.trim()]
    })
  return { text, amount, list, texts, error }
}

/** A settings item by its id, or else by one of its names; a wrong one is answered with the list */
function findItem<T extends { id: string }>(
  items: T[],
  ref: string,
  names: (item: T) => (string | null | undefined)[],
  field: string,
  what: string,
  r: Check
): T | undefined {
  const byId = items.find((i) => i.id === ref)
  if (byId) return byId
  const found = items.filter((i) => names(i).some((n) => !!n && low(plain(n)) === low(plain(ref))))
  if (found.length === 1) return found[0]
  const listed = items
    .slice(0, 40)
    .map((i) => short(plain(names(i).find((n) => !!n) || i.id)))
    .join(' | ')
  r.errors.push({
    field,
    message: found.length
      ? `${found.length} ${what} items are called "${short(ref)}": give the id`
      : `No ${what} "${short(ref)}" in the settings for this type (${listed || 'none'})`
  })
  return undefined
}

export async function checkQuotation(
  db: MySQLAdapter,
  r: Check,
  body: Obj,
  selfId?: string
): Promise<void> {
  const { text, amount, list, texts, error } = reader(r)
  const unknown = (o: Obj, allowed: string[], at = ''): void => {
    for (const key of Object.keys(o))
      if (!allowed.includes(key)) error(`${at}${key}`, `Unknown field "${at}${key}"`)
  }
  unknown(body, QUOTATION_FIELDS)

  const typeText = text(body, 'type')
  const types = await db.getPolicyTypes()
  const type = types.find(
    (t) =>
      (t.code === 'P' || t.code === 'H') &&
      (low(t.name) === low(typeText) || low(t.code) === low(typeText))
  )
  r.summary = `New quotation (${type?.name || typeText || 'no type'})`
  if (!type) {
    const offered = types.filter((t) => t.code === 'P' || t.code === 'H').map((t) => t.name)
    error('type', `type is one of: ${offered.join(', ')} (other types cannot be sent)`)
    return
  }
  const code = type.code as 'P' | 'H'
  for (const key of code === 'P' ? HULL_ONLY : PI_ONLY)
    if (body[key] !== undefined) error(key, `${key} is not used by a ${type.name} quotation`)

  const currency = text(body, 'currency', 10).toUpperCase() || 'USD'
  if (!/^[A-Z]{3}$/.test(currency)) error('currency', 'currency is a 3-letter code (USD, EUR...)')

  const sent: { label: string; value: string }[] = []
  const show = (label: string, value: string | number | undefined): void => {
    if (value !== undefined && value !== '') sent.push({ label, value: String(value) })
  }
  const fields: Partial<Quotation> = {
    premiumCurrency: currency,
    agreedValueCurrency: currency,
    ivCurrency: currency,
    limitOfLiabilityCurrency: currency
  }
  show('Type', type.name)
  show('Currency', currency)

  const title = text(body, 'title')
  if (title) fields.title = title
  show('Name', title)
  const period = text(body, 'period', 500)
  if (period) fields.periodText = period
  // A shorter period is priced pro-rata, which is not taken here: it would print as per annum
  const months = parsePeriodMonths(period)
  if (months === null ? /\d\s*(day|week)s?\b/i.test(period) : months < 12)
    error('period', 'A period under 12 months is priced pro-rata: enter that quotation in the app')
  show('Period', period)
  const validity = amount(body, 'validityDays')
  if (validity !== undefined) {
    if (!Number.isInteger(validity) || validity < 1 || validity > 365)
      error('validityDays', 'validityDays is 1 to 365')
    fields.validityDays = validity
    show('Valid for (days)', validity)
  }

  const entities = await db.getEntities()
  const entitiesNamed = (name: string): typeof entities =>
    entities.filter((e) => low(e.name) === low(name))

  const broker = text(body, 'broker')
  let customerType = low(text(body, 'customerType', 10))
  if (customerType && customerType !== 'broker' && customerType !== 'direct')
    error('customerType', 'customerType must be broker or direct')
  if (broker) {
    const found = entitiesNamed(broker)
    if (found.length !== 1)
      error(
        'broker',
        found.length
          ? `The Directory has ${found.length} entries named "${broker}"`
          : `"${broker}" is not in the Directory (it is not created automatically)`
      )
    else {
      // Not said: a company that is not one of the brokers is the client itself
      if (!customerType)
        customerType =
          found[0].type === 'broker' || !entities.some((e) => e.type === 'broker')
            ? 'broker'
            : 'direct'
      fields.coName = found[0].name
      fields.customerEntityId = found[0].id
      fields.customerType = customerType as 'broker' | 'direct'
      show(customerType === 'direct' ? 'Customer' : 'Broker', found[0].name)
    }
  } else if (body.customerType !== undefined)
    error('broker', 'customerType needs broker (the customer name)')

  // --- Vessels ----------------------------------------------------------------------
  const rawVessels = list(body, 'vessels', 50)
  if (rawVessels.length === 0) error('vessels', 'Give at least one vessel')
  const vessels: PlanVessel[] = []
  const vesselTypes = await db.getVesselTypes()
  const flags = await db.getFlagStates()
  const societies = await db.getClassificationSocieties()
  const pending = (await db.listApiRequests()).filter(
    (x) => x.status === 'pending' && x.id !== selfId
  )
  const pendingVessel = (imo: string, registry: string): boolean =>
    pending.some((x) => {
      if (x.kind !== 'vessel') return false
      const p = JSON.parse(x.payload) as Obj
      return (
        (!!imo && normalizeImo(String(p.imoNumber ?? '')) === imo) ||
        (!!registry && low(String(p.registryNumber ?? '')) === low(registry))
      )
    })
  for (const [i, raw] of rawVessels.entries()) {
    const at = `vessels[${i}].`
    if (!isObj(raw)) {
      error(`vessels[${i}]`, 'A vessel must be an object')
      continue
    }
    unknown(raw, VESSEL_FIELDS, at)
    const imo = normalizeImo(text(raw, 'imoNumber', 20, at))
    const registry = text(raw, 'registryNumber', 50, at)
    const name = text(raw, 'name', 255, at).toUpperCase()
    const given = {
      premium: amount(raw, 'premium', at),
      agreedValue: amount(raw, 'agreedValue', at),
      ivValue: amount(raw, 'ivValue', at)
    }
    if (code !== 'H' && (given.agreedValue !== undefined || given.ivValue !== undefined))
      error(`${at}agreedValue`, 'agreedValue and ivValue are for Hull quotations')
    const found = imo || registry ? await db.findVesselByNumber(imo, registry) : null
    if (found) {
      const [v] = await db.getVessels([found.id])
      if (name && name !== v.name.toUpperCase())
        r.warnings.push(`Sent as ${name}: this number is ${v.name} in the app`)
      if ([...PARTICULARS, ...VESSEL_NUMBERS].some((k) => raw[k] !== undefined))
        r.warnings.push(`${v.name} is in the app: its own details are used, not the ones sent`)
      if (!found.isActive) r.warnings.push(`${v.name} is inactive`)
      const classes = (await db.getVesselClassifications(v.id))
        .map(
          (c) =>
            c.classificationSocietyName ||
            societies.find((s) => s.id === c.classificationSocietyId)?.name
        )
        .filter(Boolean)
        .join(', ')
      vessels.push({
        ...given,
        vesselId: v.id,
        name: v.name,
        imoNumber: v.imoNumber || undefined,
        registryNumber: v.registryNumber || undefined,
        flag: flags.find((f) => f.id === v.flagStateId)?.name || undefined,
        vesselType: v.vesselType || undefined,
        classification: classes || v.classificationSociety || undefined,
        callSign: v.callSign || undefined,
        builtYear: v.builtYear,
        rebuiltYear: v.rebuiltYear ?? undefined,
        grossTonnage: v.grossTonnage
      })
      const active = (await db.getVesselDynamicPolicies(v.id)).filter(
        (p) => p.policyTypeId === type.id && p.status === 'active'
      )
      if (active.length > 0)
        r.warnings.push(
          `${v.name} has an active ${type.name} policy: for a renewal, use Renew in the app (it copies last year's terms). This draft is new business`
        )
    } else if (pendingVessel(imo, registry)) {
      r.waitsForVessel = true
      vessels.push({ ...given, name: name || imo || registry })
    } else if (name && !imo && !registry && (await db.findVesselNamesakes(name)) > 0) {
      error(`${at}name`, `${name} is in the app: give its imoNumber or registryNumber`)
    } else if (name) {
      if ((await db.findVesselNamesakes(name)) > 0)
        r.warnings.push(`A vessel named ${name} is in the app under another number`)
      const v: PlanVessel = { ...given, name }
      if (imo) v.imoNumber = imo
      if (registry) v.registryNumber = registry
      for (const key of PARTICULARS) {
        const value = text(raw, key, 255, at)
        if (value) v[key] = value
      }
      for (const key of VESSEL_NUMBERS) {
        const n = amount(raw, key, at)
        const year = key !== 'grossTonnage'
        if (n !== undefined && (year ? !Number.isInteger(n) || n < 1800 || n > 2100 : n > 1e7))
          error(`${at}${key}`, `${key} is not a ${year ? 'year' : 'tonnage'}`)
        v[key] = n
      }
      vessels.push(v)
      r.warnings.push(`${name} is not in the app: typed on the quotation only`)
    } else
      error(
        `${at}name`,
        imo || registry
          ? `No vessel with ${imo ? `IMO ${imo}` : `registry number ${registry}`}: give its name to type it on the quotation`
          : 'Give imoNumber, registryNumber or name'
      )
  }
  const ids = vessels.map((v) => v.vesselId || v.imoNumber || v.name)
  if (new Set(ids).size !== ids.length) error('vessels', 'A vessel is given twice')
  const names = vessels.map((v) => v.name)
  r.summary =
    `New ${type.name} quotation for ${names.slice(0, 3).join(', ') || '?'}${names.length > 3 ? ` +${names.length - 3}` : ''}`.slice(
      0,
      255
    )
  const fleet = vessels.length > 1

  // --- Premium ----------------------------------------------------------------------
  let premium = amount(body, 'premium')
  const perVessel = vessels.filter((v) => v.premium !== undefined)
  if (premium !== undefined && perVessel.length > 0)
    error('premium', 'Give premium once, or per vessel, not both')
  else if (premium !== undefined && fleet)
    error('premium', 'With several vessels give the premium of each (vessels[].premium)')
  if (perVessel.length > 0) {
    premium = perVessel.reduce((sum, v) => sum + (v.premium || 0), 0)
    if (perVessel.length < vessels.length) r.warnings.push('Some vessels have no premium')
  }
  if (premium !== undefined) fields.premiumAmount = premium

  if (code === 'H') {
    const total = (key: 'agreedValue' | 'ivValue'): number | undefined =>
      vessels.some((v) => v[key] !== undefined)
        ? vessels.reduce((sum, v) => sum + (v[key] || 0), 0)
        : undefined
    const agreed = total('agreedValue')
    if (agreed !== undefined) fields.agreedValue = agreed
    const iv = total('ivValue')
    const ivPremium = amount(body, 'ivPremium')
    if (iv !== undefined || ivPremium !== undefined) {
      fields.ivEnabled = true
      if (iv !== undefined) fields.ivValue = iv
    }
    if (ivPremium !== undefined) {
      if (fleet) error('ivPremium', 'ivPremium is for a single vessel: enter it in the app')
      fields.ivPremiumAmount = ivPremium
      show('IV premium', money(currency, ivPremium))
    }
  }
  for (const v of vessels) {
    const parts = [
      v.premium !== undefined ? `premium ${money(currency, v.premium)}` : '',
      v.agreedValue !== undefined ? `agreed value ${money(currency, v.agreedValue)}` : '',
      v.ivValue !== undefined ? `IV ${money(currency, v.ivValue)}` : ''
    ].filter(Boolean)
    const id = v.imoNumber ? `IMO ${v.imoNumber}` : v.registryNumber || ''
    show('Vessel', [`${v.name}${id ? ` (${id})` : ''}`, ...parts].join(', '))
  }
  if (premium !== undefined) show('Premium', money(currency, premium))

  const limit = amount(body, 'limitOfLiability')
  if (limit !== undefined) {
    fields.limitOfLiabilityAmount = limit
    show('Limit of liability', money(currency, limit))
  }
  const limitText = text(body, 'limitOfLiabilityText', 5000)
  if (limitText) fields.limitOfLiabilityText = limitText
  show('Limit of liability wording', limitText)

  // --- Instalments, NCB, UPCC -------------------------------------------------------
  const instalments: QuotationPlan['instalments'] = []
  const count = amount(body, 'instalments')
  const days = list(body, 'instalmentDays', 12)
  let nonRefundable: NonRefundable | null = null
  if (count !== undefined) {
    if (!Number.isInteger(count) || count < 1 || count > 12)
      error('instalments', 'instalments is 1 to 12')
    else {
      if (days.length > 0 && days.length !== count)
        error('instalmentDays', 'instalmentDays has one number per instalment')
      if (days.some((d) => typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 730))
        error('instalmentDays', 'instalmentDays are whole days from inception')
      const defaults = await db.getInstalmentDefaults()
      for (let i = 0; i < count; i++)
        instalments.push({
          instalmentNumber: i + 1,
          daysFromInception: (days[i] as number | undefined) ?? instalmentDay(count, i, defaults)
        })
      fields.numInstalments = count
      // A new quotation starts at "first instalment": the count can change that
      nonRefundable = nonRefundableAfter('first_instalment', count)
      show(
        'Instalments',
        `${count} (days ${instalments.map((x) => x.daysFromInception).join(', ')})`
      )
    }
  } else if (days.length > 0) error('instalmentDays', 'Give instalments too')
  const nr = body.nonRefundable
  if (nr !== undefined && nr !== null) {
    if (nr === 'first_instalment') nonRefundable = { type: 'first_instalment', percent: null }
    else if (typeof nr === 'number' && nr > 0 && nr <= 100)
      nonRefundable = { type: 'percentage', percent: nr }
    else error('nonRefundable', 'nonRefundable is "first_instalment" or a percentage')
  }
  if (nonRefundable) {
    fields.nonRefundableType = nonRefundable.type
    if (nonRefundable.percent !== null) fields.nonRefundablePercent = nonRefundable.percent
    show(
      'Non-refundable',
      nonRefundable.type === 'first_instalment' ? 'First instalment' : `${nonRefundable.percent}%`
    )
  }
  for (const kind of ['ncb', 'upcc'] as const) {
    const percent = amount(body, `${kind}Percent`)
    if (percent === undefined) continue
    if (percent <= 0 || percent >= 100) error(`${kind}Percent`, `${kind}Percent is 0 to 100`)
    const template = (await db.getPremiumTextTemplates(kind)).find((t) => t.isDefault)?.text
    if (kind === 'ncb') {
      fields.ncbEnabled = true
      fields.ncbDiscountType = 'percentage'
      fields.ncbDiscountPercent = percent
      if (template) fields.ncbText = template
    } else {
      fields.upccEnabled = true
      fields.upccDiscountType = 'percentage'
      fields.upccDiscountPercent = percent
      if (template) fields.upccText = template
    }
    show(kind.toUpperCase(), `${percent}%`)
    if (template) r.fromSettings!.push(`${kind.toUpperCase()} wording: ${short(plain(template))}`)
    else
      r.warnings.push(
        `No default ${kind.toUpperCase()} wording in Quotation Settings: add it in the app before exporting`
      )
  }

  // --- Assureds ---------------------------------------------------------------------
  const assureds: QuotationPlan['assureds'] = []
  const roles = await db.getAssuredRoles()
  const rawAssureds = list(body, 'assureds', 100)
  for (const [i, raw] of rawAssureds.entries()) {
    const at = `assureds[${i}].`
    if (!isObj(raw)) {
      error(`assureds[${i}]`, 'An assured must be an object')
      continue
    }
    unknown(raw, ['name', 'role', 'vessel'], at)
    const name = text(raw, 'name', 255, at)
    if (!name) error(`${at}name`, 'Give the assured name')
    const roleText = text(raw, 'role', 100, at)
    const role = roles.find((x) => low(x.name) === low(roleText))?.name
    if (roleText && !role)
      error(`${at}role`, `No role "${roleText}" (${roles.map((x) => x.name).join(', ') || 'none'})`)
    const no = amount(raw, 'vessel', at)
    if (no !== undefined && (!Number.isInteger(no) || no < 1 || no > vessels.length))
      error(`${at}vessel`, `vessel is the vessel's place in the list, 1 to ${vessels.length}`)
    const known = entitiesNamed(name)
    if (name && known.length !== 1)
      r.warnings.push(
        known.length
          ? `${name}: ${known.length} Directory entries have this name, so it is typed only`
          : `${name} is not in the Directory: typed on the quotation only`
      )
    const vesselLabel = no ? `V${no}` : vessels.length === 1 ? 'V1' : undefined
    assureds.push({
      entityId: known.length === 1 ? known[0].id : undefined,
      name: known.length === 1 ? known[0].name : name,
      role,
      vesselLabel
    })
    show('Assured', `${name}${role ? ` (${role})` : ''}${no && fleet ? `, vessel ${no}` : ''}`)
  }
  // None sent: copied from the vessels, as when a vessel is added in the app
  if (rawAssureds.length === 0) {
    const order = new Map(roles.map((x, i) => [low(x.name), x.order ?? i]))
    for (const [i, v] of vessels.entries()) {
      if (!v.vesselId) continue
      const own = (await db.getVesselAssureds(v.vesselId)).sort(
        (a, b) => (order.get(low(a.role || '')) ?? 999) - (order.get(low(b.role || '')) ?? 999)
      )
      for (const a of own) {
        const entity = entities.find((e) => e.id === a.entityId)
        if (!entity) continue
        // A c/o is the broker, not an assured
        if (low(a.role || '').replace(/[^a-z]/g, '') === 'co') {
          if (!fields.coName) {
            fields.coName = entity.name
            r.fromSettings!.push(`c/o from the vessel: ${entity.name}`)
          }
          continue
        }
        assureds.push({
          entityId: entity.id,
          name: entity.name,
          role: a.role || undefined,
          vesselLabel: `V${i + 1}`
        })
        r.fromSettings!.push(
          `Assured from ${v.name}: ${entity.name}${a.role ? ` (${a.role})` : ''}`
        )
      }
    }
  }

  // --- Wording from the settings ----------------------------------------------------
  const warranties = await db.getPIWarranties()
  const defaultWarranties = await db.defaultWarrantyIds(code)
  const extraWarrantyIds: string[] = []
  const offeredWarranties = warranties.filter((w) => inTypeScope(w.typeScope, code) && isOffered(w))
  for (const [i, ref] of texts(body, 'warranties').entries()) {
    const w = findItem(offeredWarranties, ref, (x) => [x.text], `warranties[${i}]`, 'warranty', r)
    if (!w) continue
    if (!defaultWarranties.includes(w.id) && !extraWarrantyIds.includes(w.id))
      extraWarrantyIds.push(w.id)
    r.additions.push(`Warranty: ${plain(w.text)}`)
  }
  for (const id of defaultWarranties)
    r.fromSettings!.push(
      `Warranty: ${short(plain(warranties.find((w) => w.id === id)?.text || ''))}`
    )
  const customWarranties = texts(body, 'customWarranties')
  for (const t of customWarranties) r.additions.push(`Own warranty: ${t}`)

  if (code === 'P' || code === 'H')
    for (const c of await db.defaultExcludedCountries(code))
      r.fromSettings!.push(`Trading, ${c.listType === 'ddq' ? 'DDQ' : 'excluded'}: ${c.name}`)

  const extraAdditionalClauseIds: string[] = []
  const exclusionIds: string[] = []
  const offeredExclusionIds: string[] = []
  const deductibles: QuotationPlan['deductibles'] = []
  if (code === 'P') {
    for (const c of await db.defaultPIClauses(code))
      r.fromSettings!.push(`Condition: ${c.clauseNumber} ${c.name}`)

    const additional = await db.getPIAdditionalClauses()
    const defaults = await db.defaultAdditionalClauseIds(code)
    const offered = additional.filter((c) => inTypeScope(c.typeScope, code) && isOffered(c))
    for (const [i, ref] of texts(body, 'additionalClauses').entries()) {
      const c = findItem(
        offered,
        ref,
        (x) => [x.title, x.code, x.text],
        `additionalClauses[${i}]`,
        'additional clause',
        r
      )
      if (!c) continue
      if (!defaults.includes(c.id) && !extraAdditionalClauseIds.includes(c.id))
        extraAdditionalClauseIds.push(c.id)
      r.additions.push(`Additional clause: ${short(plain(c.title || c.code || c.text))}`)
    }
    for (const id of defaults) {
      const c = additional.find((x) => x.id === id)
      if (c) r.fromSettings!.push(`Additional clause: ${short(plain(c.title || c.code || c.text))}`)
    }
    for (const t of await db.defaultTextDeductibles(code))
      r.fromSettings!.push(`Deductible: ${t.title || short(plain(t.text))}`)

    const masters = await db.getPIDeductibles()
    const mine = masters.filter((m) => inTypeScope(m.typeScope, code))
    for (const [i, raw] of list(body, 'deductibles', 50).entries()) {
      const at = `deductibles[${i}].`
      if (!isObj(raw)) {
        error(`deductibles[${i}]`, 'A deductible must be an object')
        continue
      }
      unknown(raw, ['name', 'description', 'amount', 'secondaryAmount'], at)
      const name = text(raw, 'name', 255, at)
      const description = text(raw, 'description', 5000, at)
      const value = amount(raw, 'amount', at)
      const second = amount(raw, 'secondaryAmount', at)
      if (!name === !description)
        error(`${at}name`, 'Give name (from the settings) or description (own wording)')
      if (value === undefined) error(`${at}amount`, 'Give the amount')
      const m = name
        ? findItem(mine, name, (x) => [x.title, x.letterCode], `${at}name`, 'deductible', r)
        : undefined
      if (name && !m) continue
      if (second !== undefined && !m?.hasSecondary)
        error(`${at}secondaryAmount`, 'This deductible has no second amount')
      deductibles.push({
        piDeductibleId: m?.id,
        title: m?.title,
        description: m ? m.description : description,
        amount: value || 0,
        secondaryAmount: second,
        secondaryDescription: m?.hasSecondary ? m.secondaryDescription : undefined
      })
      r.additions.push(
        `Deductible: ${m ? m.title : description}, ${money(currency, value || 0)}${second !== undefined ? ` / ${money(currency, second)}` : ''}`
      )
    }

    const exclusions = await db.getPIExclusions()
    // Only those offered for this quotation type, as on the Exclusions tab
    const offeredExclusions = exclusions.filter(
      (e) => isOffered(e) && inTypeScope(e.typeScope, code)
    )
    const byType = vesselTypeExclusions(
      offeredExclusions,
      vessels.map((v) => v.vesselType || ''),
      vesselTypes
    )
    for (const e of byType) {
      offeredExclusionIds.push(e.id)
      exclusionIds.push(e.id)
      r.fromSettings!.push(`Exclusion (vessel type): ${short(plain(e.text))}`)
    }
    for (const [i, ref] of texts(body, 'exclusions').entries()) {
      const e = findItem(
        offeredExclusions,
        ref,
        (x) => [x.text],
        `exclusions[${i}]`,
        'exclusion',
        r
      )
      if (!e) continue
      if (!exclusionIds.includes(e.id)) exclusionIds.push(e.id)
      r.additions.push(`Exclusion: ${plain(e.text)}`)
    }
  }
  const customExclusions = code === 'P' ? texts(body, 'customExclusions') : []
  for (const t of customExclusions) r.additions.push(`Own exclusion: ${t}`)
  const subjectivities = texts(body, 'subjectivities')
  for (const t of subjectivities) r.additions.push(`Own subjectivity: ${t}`)
  r.fromSettings!.push('Standard subjectivities: added at approval from the missing documents')

  // --- Hull -------------------------------------------------------------------------
  let hull: QuotationPlan['hull']
  if (code === 'H') {
    const clauses = await db.getHullClauses()
    const conditions = await db.getHullClauseConditions()
    const additional = await db.getHullAdditionalConditions()
    const offered = clauses.filter((c) => isOffered(c))
    const pick = (field: 'hullClause' | 'ivClause', iv: boolean): string | undefined => {
      const ref = text(body, field, 5000)
      if (!ref) return undefined
      return findItem(
        offered.filter((c) => (c.conditionSection === 'iv') === iv),
        ref,
        (x) => [x.name, x.code],
        field,
        iv ? 'IV clause' : 'hull clause',
        r
      )?.id
    }
    const clauseId = pick('hullClause', false)
    let ivClauseId = pick('ivClause', true)
    if (!ivClauseId && fields.ivEnabled)
      ivClauseId = offered.find((c) => c.conditionSection === 'iv')?.id
    if (clauseId) fields.hullClauseId = clauseId
    if (ivClauseId) fields.ivClauseId = ivClauseId
    const clauseName = (id?: string): string => clauses.find((c) => c.id === id)?.name || ''
    show('Hull clause', clauseName(clauseId))
    if (body.ivClause !== undefined) show('IV clause', clauseName(ivClauseId))
    else if (ivClauseId) r.fromSettings!.push(`IV clause: ${clauseName(ivClauseId)}`)
    if (!clauseId && (body.conditions !== undefined || body.additionalConditions !== undefined))
      error('hullClause', 'Give hullClause with conditions')

    const chosen: NonNullable<QuotationPlan['hull']>['conditions'] = []
    const added: NonNullable<QuotationPlan['hull']>['additional'] = []
    // As when a clause is added in the editor: its ticked-by-default conditions come with it
    // (and the IV clause's); the export prints a condition under its own clause only
    if (clauseId) {
      for (const c of defaultItems(conditions)) {
        if (c.hullClauseId !== clauseId && c.hullClauseId !== ivClauseId) continue
        chosen.push({ id: c.id, section: c.conditionSection || 'both' })
        r.fromSettings!.push(`Condition: ${c.conditionNumber} ${short(plain(c.text))}`)
      }
      for (const a of defaultItems(additional)) {
        if (a.hullClauseIds?.length && !a.hullClauseIds.includes(clauseId)) continue
        added.push({ id: a.id })
        r.fromSettings!.push(`Additional condition: ${short(plain(a.title || a.text))}`)
      }
    }
    const items = (
      key: 'conditions' | 'additionalConditions'
    ): { ref: string; amount?: number; at: string }[] =>
      list(body, key, 100).flatMap((raw, i) => {
        const at = `${key}[${i}].`
        if (!isObj(raw)) {
          error(`${key}[${i}]`, 'Each one is { "condition": ..., "amount": ... }')
          return []
        }
        unknown(raw, ['condition', 'amount'], at)
        const ref = text(raw, 'condition', 5000, at)
        if (!ref) error(`${at}condition`, 'Give the condition')
        return ref ? [{ ref, amount: amount(raw, 'amount', at), at }] : []
      })
    if (clauseId) {
      const ofClause = conditions.filter(
        (c) => isOffered(c) && (c.hullClauseId === clauseId || c.hullClauseId === ivClauseId)
      )
      for (const item of items('conditions')) {
        const c = findItem(
          ofClause,
          item.ref,
          (x) => [x.conditionNumber, x.text],
          `${item.at}condition`,
          'condition',
          r
        )
        if (!c) continue
        const have = chosen.find((x) => x.id === c.id)
        if (have) have.amount = item.amount
        else chosen.push({ id: c.id, section: c.conditionSection || 'both', amount: item.amount })
        r.additions.push(
          `Condition: ${c.conditionNumber} ${short(plain(c.text))}${item.amount !== undefined ? `, ${money(currency, item.amount)}` : ''}`
        )
      }
      const forClause = additional.filter(
        (a) => isOffered(a) && (!a.hullClauseIds?.length || a.hullClauseIds.includes(clauseId))
      )
      for (const item of items('additionalConditions')) {
        const a = findItem(
          forClause,
          item.ref,
          (x) => [x.title, x.text],
          `${item.at}condition`,
          'additional condition',
          r
        )
        if (!a) continue
        const have = added.find((x) => x.id === a.id)
        if (have) have.amount = item.amount
        else added.push({ id: a.id, amount: item.amount })
        r.additions.push(
          `Additional condition: ${short(plain(a.title || a.text))}${item.amount !== undefined ? `, ${money(currency, item.amount)}` : ''}`
        )
      }
    }
    // The export stops on a wording that still needs its amount: said before it is approved
    const needed = [
      ...chosen.flatMap((x) => {
        const def = conditions.find((c) => c.id === x.id)
        return def && amountIsMissing(def, [x]) ? [`Cl. ${def.conditionNumber}`] : []
      }),
      ...added.flatMap((x) => {
        const def = additional.find((a) => a.id === x.id)
        return def && amountIsMissing(def, [x]) ? [short(plain(def.title || def.text))] : []
      })
    ]
    if (needed.length > 0)
      r.warnings.push(
        `Needs an amount before the quotation can be exported: ${needed.join(', ')} (send it in conditions, or enter it in the app)`
      )
    const agreedValueTexts = defaultItems(await db.getHullAgreedValueTexts()).map((t) => ({
      hullTextId: t.id,
      text: t.text,
      section: t.section || 'hm'
    }))
    for (const t of agreedValueTexts) r.fromSettings!.push(`Agreed value: ${short(plain(t.text))}`)
    hull = { clauseId, conditions: chosen, additional: added, agreedValueTexts }
  }

  if (pending.some((x) => x.kind === 'quotation' && x.summary === r.summary))
    r.warnings.push('A quotation with the same type and vessel(s) is already waiting for approval')

  r.fields = sent
  if (r.errors.length === 0 && !r.waitsForVessel)
    r.resolved = {
      kind: 'quotation',
      summary: r.summary,
      plan: {
        typeId: type.id,
        typeCode: code,
        fields,
        vessels,
        assureds,
        instalments,
        deductibles,
        extraWarrantyIds,
        customWarranties,
        extraAdditionalClauseIds,
        exclusionIds,
        offeredExclusionIds,
        customExclusions,
        subjectivities,
        hull
      }
    } satisfies ResolvedQuotation
}

/**
 * Creates the draft. All or nothing: it is many separate saves, so a failure removes what was
 * made and the request can be approved again without leaving a second half quotation.
 */
export async function applyQuotation(
  db: MySQLAdapter,
  resolved: ResolvedQuotation,
  createdBy: string
): Promise<{ id: string; reference: string }> {
  const p = resolved.plan
  const created = await db.addQuotation({ quotationTypeId: p.typeId, createdBy })
  const id = created.id
  try {
    await db.updateQuotation(id, p.fields)
    for (const [i, v] of p.vessels.entries()) {
      const { premium, ...data } = v
      const qv = await db.addQuotationVessel({
        ...data,
        quotationId: id,
        vesselLabel: `V${i + 1}`,
        order: i
      })
      const own: Parameters<MySQLAdapter['updateQuotationVessel']>[1] = {}
      if (premium !== undefined && p.vessels.length > 1) own.premiumAmount = premium
      if (p.typeCode === 'H') own.agreedValueCurrency = p.fields.agreedValueCurrency
      if (Object.keys(own).length > 0) await db.updateQuotationVessel(qv.id, own)
    }
    for (const [order, a] of p.assureds.entries())
      await db.addQuotationAssured({ ...a, quotationId: id, order })
    if (p.instalments.length > 0) await db.setQuotationInstalments(id, p.instalments)
    for (const [order, d] of p.deductibles.entries())
      await db.addQuotationDeductible({
        ...d,
        quotationId: id,
        currency: p.fields.premiumCurrency || 'USD',
        order
      })
    if (p.extraWarrantyIds.length > 0)
      await db.setQuotationWarranties(id, [
        ...(await db.defaultWarrantyIds(p.typeCode)),
        ...p.extraWarrantyIds
      ])
    for (const [order, t] of p.customWarranties.entries())
      await db.addQuotationCustomWarranty({ quotationId: id, text: t, order })
    const clausesBefore =
      p.typeCode === 'P' ? (await db.defaultAdditionalClauseIds(p.typeCode)).length : 0
    for (const [i, clauseId] of p.extraAdditionalClauseIds.entries())
      await db.addQuotationAdditionalClause({
        quotationId: id,
        piAdditionalClauseId: clauseId,
        order: clausesBefore + i
      })
    if (p.offeredExclusionIds.length > 0)
      await db.updateQuotation(id, {
        autoExclusionsOffered: JSON.stringify(p.offeredExclusionIds)
      })
    for (const exclusionId of p.exclusionIds) await db.addQuotationExclusion(id, exclusionId, null)
    for (const [order, t] of p.customExclusions.entries())
      await db.addQuotationCustomExclusion({ quotationId: id, text: t, order })

    if (p.hull) {
      const h = p.hull
      if (h.clauseId) {
        const alt = await db.addQuotationHullAlternative(id, h.clauseId)
        if (h.conditions.length > 0)
          await db.setQuotationHullConditions(
            id,
            h.conditions.map((c) => ({
              hullConditionId: c.id,
              conditionSection: c.section,
              amount: c.amount,
              alternativeId: alt?.id
            }))
          )
        if (h.additional.length > 0)
          await db.setQuotationHullAdditionalConditions(
            id,
            h.additional.map((a) => ({ hullAdditionalConditionId: a.id, amount: a.amount }))
          )
      }
      if (h.agreedValueTexts.length > 0)
        await db.setQuotationAgreedValueItems(id, h.agreedValueTexts)
    }

    // Own wording only, and after the standard ones (added when the request is approved, or
    // at the latest before the first export)
    for (const [i, t] of p.subjectivities.entries())
      await db.addQuotationSubjectivity({
        quotationId: id,
        text: t,
        isCustom: true,
        order: 1000 + i
      })
    if (p.subjectivities.length > 0) await db.resetSubjectivitiesFilled(id)
  } catch (err) {
    await db
      .permanentlyDeleteQuotation(id)
      .catch((e) => console.error('Half-made draft not removed:', (e as Error).name))
    throw err
  }
  return { id, reference: created.referenceNumber }
}
